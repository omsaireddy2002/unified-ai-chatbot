import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import {
  ChatService,
  REQUEST_TIMEOUT_MS,
  SLOW_AFTER_MS,
  STOPPED_MESSAGE,
  VERY_SLOW_AFTER_MS,
} from './chat';

const CHAT_URL = 'http://localhost:3000/api/chat';

describe('ChatService', () => {
  let service: ChatService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ChatService);
    httpMock = TestBed.inject(HttpTestingController);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    httpMock.verify();
    vi.useRealTimers();
  });

  const contents = () => service.messages().map((m) => m.content);

  it('appends the reply and resets loading on success', () => {
    expect(service.addUserMessage('Hi')).toBe(true);
    expect(service.isLoading()).toBe(true);

    httpMock.expectOne(CHAT_URL).flush({ success: true, reply: '**Hello**' });

    expect(service.isLoading()).toBe(false);
    expect(service.messages().map((m) => [m.role, m.content])).toEqual([
      ['user', 'Hi'],
      ['assistant', '**Hello**'],
    ]);
  });

  it('shows a generic error without backend details and resets loading on failure', () => {
    service.addUserMessage('Hi');

    httpMock
      .expectOne(CHAT_URL)
      .flush({ error: 'GEMINI_API_KEY invalid' }, { status: 500, statusText: 'Server Error' });

    expect(service.isLoading()).toBe(false);
    const reply = service.messages().at(-1)!;
    expect(reply.role).toBe('assistant');
    expect(reply.content).toBe('Sorry, I could not generate a response. Please try again.');
    expect(reply.content).not.toContain('GEMINI_API_KEY');
  });

  it('refuses a second message while a reply is pending', () => {
    service.addUserMessage('first');

    expect(service.addUserMessage('second')).toBe(false);
    httpMock.expectOne(CHAT_URL).flush({ success: true, reply: 'ok' });

    expect(service.messages().map((m) => m.content)).toEqual(['first', 'ok']);
    expect(service.addUserMessage('third')).toBe(true);
    httpMock.expectOne(CHAT_URL).flush({ success: true, reply: 'ok' });
  });

  it('refuses empty messages', () => {
    expect(service.addUserMessage('   ')).toBe(false);
    expect(service.messages()).toEqual([]);
    httpMock.expectNone(CHAT_URL);
  });

  describe('slow replies', () => {
    beforeEach(() => vi.useFakeTimers());

    it('moves through thinking → slow → very-slow while waiting', () => {
      service.addUserMessage('Hi');
      expect(service.loadingStage()).toBe('thinking');

      vi.advanceTimersByTime(SLOW_AFTER_MS);
      expect(service.loadingStage()).toBe('slow');

      vi.advanceTimersByTime(VERY_SLOW_AFTER_MS - SLOW_AFTER_MS);
      expect(service.loadingStage()).toBe('very-slow');

      httpMock.expectOne(CHAT_URL).flush({ success: true, reply: 'finally' });
      expect(service.loadingStage()).toBeNull();
      expect(service.isLoading()).toBe(false);

      // Stage timers are cleared: nothing changes later.
      vi.advanceTimersByTime(REQUEST_TIMEOUT_MS);
      expect(service.loadingStage()).toBeNull();
    });

    it('gives up at the safety timeout with a retryable message', () => {
      service.addUserMessage('Hi');
      const req = httpMock.expectOne(CHAT_URL);

      vi.advanceTimersByTime(REQUEST_TIMEOUT_MS);

      expect(req.cancelled).toBe(true);
      expect(service.isLoading()).toBe(false);
      const last = service.messages().at(-1)!;
      expect(last).toMatchObject({
        failed: true,
        retryContent: 'Hi',
        content: 'The AI took too long to respond. Please try again.',
      });
    });
  });

  describe('stop and try again', () => {
    it('stop() cancels the request, resets loading and offers a retry', () => {
      service.addUserMessage('Hi');
      const req = httpMock.expectOne(CHAT_URL);

      service.stop();

      expect(req.cancelled).toBe(true);
      expect(service.isLoading()).toBe(false);
      expect(service.loadingStage()).toBeNull();
      expect(service.messages().at(-1)).toMatchObject({
        content: STOPPED_MESSAGE,
        failed: true,
        retryContent: 'Hi',
      });
    });

    it('stop() does nothing when no reply is pending', () => {
      service.stop();
      expect(service.messages()).toEqual([]);
    });

    it('stopAndRetry() abandons the slow request and resends the same question', () => {
      service.addUserMessage('Hi');
      const first = httpMock.expectOne(CHAT_URL);

      service.stopAndRetry();

      expect(first.cancelled).toBe(true);
      const second = httpMock.expectOne(CHAT_URL);
      expect(second.request.body).toEqual({ message: 'Hi' });
      expect(service.isLoading()).toBe(true);

      second.flush({ success: true, reply: 'Hello' });
      expect(contents()).toEqual(['Hi', 'Hello']); // no duplicate question, no "stopped" note
      expect(service.isLoading()).toBe(false);
    });

    it('retry() replaces the failed message and resends without duplicating the question', () => {
      service.addUserMessage('Hi');
      httpMock.expectOne(CHAT_URL).flush('down', { status: 503, statusText: 'Unavailable' });
      expect(service.messages().at(-1)?.failed).toBe(true);

      service.retry();

      const req = httpMock.expectOne(CHAT_URL);
      expect(req.request.body).toEqual({ message: 'Hi' });
      expect(contents()).toEqual(['Hi']);
      req.flush({ success: true, reply: 'Hello' });
      expect(contents()).toEqual(['Hi', 'Hello']);
    });

    it('retry() does nothing unless the last message is a failed one', () => {
      service.addUserMessage('Hi');
      httpMock.expectOne(CHAT_URL).flush({ success: true, reply: 'Hello' });

      service.retry();

      httpMock.expectNone(CHAT_URL);
      expect(contents()).toEqual(['Hi', 'Hello']);
    });

    it('gives every message a unique id, even when created in the same millisecond', () => {
      service.addUserMessage('a');
      service.stopAndRetry();
      service.stop();
      service.retry();
      service.stop();

      const ids = service.messages().map((m) => m.id);
      expect(new Set(ids).size).toBe(ids.length);
      httpMock.match(CHAT_URL);
    });
  });

  describe('error messages', () => {
    for (const [status, text] of [
      [0, "Couldn't reach the server. Check that the backend is running and try again."],
      [429, 'The AI service is receiving too many requests. Please wait a moment and try again.'],
      [503, 'The AI service is temporarily busy. Please try again shortly.'],
      [504, 'The AI took too long to respond. Please try again.'],
      [500, 'Sorry, I could not generate a response. Please try again.'],
    ] as const) {
      it(`shows a safe, retryable message for HTTP ${status}`, () => {
        service.addUserMessage('Hi');
        httpMock
          .expectOne(CHAT_URL)
          .flush({ message: 'internal detail' }, { status, statusText: 'x' });

        expect(service.messages().at(-1)).toMatchObject({ content: text, failed: true, retryContent: 'Hi' });
        expect(service.isLoading()).toBe(false);
      });
    }
  });
});
