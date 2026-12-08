import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ChatService } from './chat';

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

  afterEach(() => httpMock.verify());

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
});
