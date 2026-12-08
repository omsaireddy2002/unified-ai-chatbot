import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { MessageInput } from './message-input';
import { ChatService } from '../../services/chat';

async function render() {
  const fixture = TestBed.createComponent(MessageInput);
  await fixture.whenStable();

  const el = fixture.nativeElement as HTMLElement;
  const textarea = el.querySelector('textarea')!;
  const button = el.querySelector<HTMLButtonElement>('.send-button')!;

  /** Browser-like typing: value change + input event, with NO change detection afterwards. */
  const typeFast = (value: string) => {
    textarea.value = value;
    textarea.dispatchEvent(new Event('input'));
  };

  /** Typing slowly enough for change detection to run before the next key. */
  const type = async (value: string) => {
    typeFast(value);
    await fixture.whenStable();
  };

  const enter = (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...init });
    textarea.dispatchEvent(event);
    return event;
  };

  return { fixture, textarea, button, type, typeFast, enter };
}

describe('MessageInput', () => {
  let isLoading: ReturnType<typeof signal<boolean>>;
  let addUserMessage: ReturnType<typeof vi.fn<(content: string) => boolean>>;

  beforeEach(() => {
    isLoading = signal(false);
    // Mirrors ChatService's contract: refuse empty text and anything while loading.
    addUserMessage = vi.fn((content: string) => !!content.trim() && !isLoading());

    TestBed.configureTestingModule({
      imports: [MessageInput],
      providers: [{ provide: ChatService, useValue: { isLoading, addUserMessage } }],
    });
  });

  it('clears after normal typing followed by Enter', async () => {
    const { fixture, textarea, type, enter } = await render();

    await type('hello');
    enter();
    await fixture.whenStable();

    expect(addUserMessage).toHaveBeenCalledExactlyOnceWith('hello');
    expect(textarea.value).toBe('');
    expect(fixture.componentInstance.message()).toBe('');
  });

  it('clears when Enter follows typing before any change detection (fast-input race)', async () => {
    const { fixture, textarea, button, typeFast, enter } = await render();

    // Regression: with a [value] binding, the signal went '' -> 'hello' -> '' before any render,
    // so Angular saw no change and never cleared the DOM.
    typeFast('hello');
    enter();

    // Cleared synchronously, before change detection runs at all...
    expect(textarea.value).toBe('');
    await fixture.whenStable();

    // ...and still consistent afterwards.
    expect(addUserMessage).toHaveBeenCalledExactlyOnceWith('hello');
    expect(textarea.value).toBe('');
    expect(fixture.componentInstance.message()).toBe('');
    expect(button.disabled).toBe(true);
  });

  it('never concatenates rapid consecutive submissions', async () => {
    const { fixture, textarea, typeFast, enter } = await render();

    typeFast('one');
    enter();
    typeFast(textarea.value + 'two');
    enter();
    typeFast(textarea.value + 'three');
    enter();
    await fixture.whenStable();

    expect(addUserMessage.mock.calls).toEqual([['one'], ['two'], ['three']]);
    expect(textarea.value).toBe('');
  });

  it('submits the textarea’s actual current text', async () => {
    const { fixture, textarea, enter } = await render();

    textarea.value = 'latest text'; // no input event processed yet
    enter();
    await fixture.whenStable();

    expect(addUserMessage).toHaveBeenCalledExactlyOnceWith('latest text');
    expect(textarea.value).toBe('');
  });

  it('clears after an accepted Send-button submission', async () => {
    const { fixture, textarea, button, type } = await render();

    await type('via button');
    expect(button.disabled).toBe(false);
    button.click();
    await fixture.whenStable();

    expect(addUserMessage).toHaveBeenCalledExactlyOnceWith('via button');
    expect(textarea.value).toBe('');
    expect(button.disabled).toBe(true);
  });

  it('uses the same submission path for Enter and the Send button', async () => {
    const { fixture, button, type, enter } = await render();
    const send = vi.spyOn(fixture.componentInstance, 'sendMessage');

    await type('a');
    enter();
    await type('b');
    button.click();
    await fixture.whenStable();

    expect(send).toHaveBeenCalledTimes(2);
    expect(addUserMessage.mock.calls).toEqual([['a'], ['b']]);
  });

  it('keeps the text when the submission is rejected (reply pending)', async () => {
    const { fixture, textarea, button, typeFast, enter } = await render();
    isLoading.set(true);

    typeFast('wait for me');
    enter();
    await fixture.whenStable();

    expect(addUserMessage).toHaveBeenCalledExactlyOnceWith('wait for me');
    expect(addUserMessage.mock.results[0].value).toBe(false);
    expect(textarea.value).toBe('wait for me');
    expect(fixture.componentInstance.message()).toBe('wait for me');
    expect(button.disabled).toBe(true);
  });

  it('does not submit an empty message', async () => {
    const { fixture, textarea, button, type, enter } = await render();

    await type('   ');
    enter();
    await fixture.whenStable();

    expect(addUserMessage).not.toHaveBeenCalled();
    expect(button.disabled).toBe(true);
    expect(textarea.value).toBe('   ');
  });

  it('lets Shift+Enter insert a newline without submitting', async () => {
    const { fixture, textarea, type, enter } = await render();

    await type('line 1');
    const shiftEnter = enter({ shiftKey: true });
    expect(shiftEnter.defaultPrevented).toBe(false);
    expect(addUserMessage).not.toHaveBeenCalled();

    // The browser's default action for the unprevented key: insert the newline.
    await type(textarea.value + '\nline 2');
    enter();
    await fixture.whenStable();

    expect(addUserMessage).toHaveBeenCalledExactlyOnceWith('line 1\nline 2');
  });

  it('does not submit on Enter during IME composition', async () => {
    const { typeFast, enter, textarea } = await render();

    typeFast('こんにち');
    const event = enter({ isComposing: true });

    expect(event.defaultPrevented).toBe(false);
    expect(addUserMessage).not.toHaveBeenCalled();
    expect(textarea.value).toBe('こんにち');
  });
});

describe('MessageInput with the real ChatService', () => {
  it('sends exactly one API request for rapid duplicate submissions', async () => {
    TestBed.configureTestingModule({
      imports: [MessageInput],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { fixture, textarea, button, typeFast, enter } = await render();

    typeFast('first');
    enter();
    enter(); // repeat Enter: textarea already empty
    typeFast('second');
    enter(); // reply still pending: rejected, text kept
    button.click();
    await fixture.whenStable();

    const req = httpMock.expectOne('http://localhost:3000/api/chat');
    expect(req.request.body).toEqual({ message: 'first' });
    expect(textarea.value).toBe('second');

    req.flush({ success: true, reply: 'ok' });
    await fixture.whenStable();
    httpMock.verify();
  });
});
