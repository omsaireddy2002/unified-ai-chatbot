import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ChatWindow, NEAR_BOTTOM_THRESHOLD, isNearBottom } from './chat-window';
import { ChatService, VERY_SLOW_AFTER_MS } from '../../services/chat';
import { ChatMessage } from '../../models/chat-message.model';

describe('isNearBottom', () => {
  const at = (scrollTop: number) => ({ scrollHeight: 1000, clientHeight: 400, scrollTop });

  it('uses a 120px threshold', () => {
    expect(NEAR_BOTTOM_THRESHOLD).toBe(120);
    expect(isNearBottom(at(600))).toBe(true); // exactly at the bottom
    expect(isNearBottom(at(480))).toBe(true); // 120px away
    expect(isNearBottom(at(479))).toBe(false); // 121px away
    expect(isNearBottom(at(0))).toBe(false);
  });
});

describe('ChatWindow smart scrolling', () => {
  const CLIENT_HEIGHT = 400;
  let nextId = 1;

  const msg = (role: ChatMessage['role']): ChatMessage => ({
    id: nextId++,
    role,
    content: `${role} message`,
    createdAt: new Date(),
  });

  async function setup() {
    TestBed.configureTestingModule({
      imports: [ChatWindow],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    const chat = TestBed.inject(ChatService);
    const fixture = TestBed.createComponent(ChatWindow);
    await fixture.whenStable();

    // jsdom has no layout: give the scroll container fake geometry with browser-like clamping.
    const el = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.chat-content')!;
    let scrollHeight = 1000;
    let scrollTop = 0;
    Object.defineProperties(el, {
      clientHeight: { get: () => CLIENT_HEIGHT },
      scrollHeight: { get: () => scrollHeight },
      scrollTop: {
        get: () => scrollTop,
        set: (v: number) => (scrollTop = Math.max(0, Math.min(v, scrollHeight - CLIENT_HEIGHT))),
      },
    });

    const bottom = () => scrollHeight - CLIENT_HEIGHT;

    /** Simulates content arriving: taller container, then render. */
    const add = async (message: ChatMessage, height: number) => {
      scrollHeight = height;
      chat.messages.update((list) => [...list, message]);
      await fixture.whenStable();
    };

    /** Simulates the user (or the browser) scrolling. */
    const scrollTo = (top: number) => {
      el.scrollTop = top;
      el.dispatchEvent(new Event('scroll'));
    };

    return { chat, fixture, el, add, scrollTo, bottom, setHeight: (h: number) => (scrollHeight = h) };
  }

  it('follows a new assistant response when the user is near the bottom', async () => {
    const { el, add, scrollTo, bottom } = await setup();
    await add(msg('user'), 1000);
    expect(el.scrollTop).toBe(bottom());

    scrollTo(bottom() - 100); // still within 120px
    await add(msg('assistant'), 1800);

    expect(el.scrollTop).toBe(bottom());
  });

  it('keeps the reading position when the user has scrolled up', async () => {
    const { el, add, scrollTo } = await setup();
    await add(msg('user'), 1000);

    scrollTo(100);
    await add(msg('assistant'), 1800);

    expect(el.scrollTop).toBe(100);
  });

  it('follows the latest message when the user sends a new one', async () => {
    const { el, add, scrollTo, bottom } = await setup();
    await add(msg('user'), 1000);
    await add(msg('assistant'), 1800);

    scrollTo(100);
    await add(msg('user'), 2000);

    expect(el.scrollTop).toBe(bottom());
  });

  it('ignores scroll events caused by its own auto-scroll', async () => {
    const { el, add, bottom, setHeight } = await setup();
    await add(msg('user'), 1000);

    // Content grows (e.g. code-block headers) before the auto-scroll's event is delivered.
    setHeight(1600);
    el.dispatchEvent(new Event('scroll'));
    await add(msg('assistant'), 2400);

    expect(el.scrollTop).toBe(bottom());
  });

  describe('when the waiting bubble grows at a new stage', () => {
    async function waitingAtBottom() {
      const ctx = await setup();
      await ctx.add(msg('user'), 1000);
      ctx.setHeight(1100);
      ctx.chat.isLoading.set(true);
      ctx.chat.loadingStage.set('thinking');
      await ctx.fixture.whenStable();
      return ctx;
    }

    it('follows it when the user is near the bottom', async () => {
      const { chat, fixture, el, bottom, setHeight } = await waitingAtBottom();
      expect(el.scrollTop).toBe(bottom());

      setHeight(1200); // longer text + Cancel / Try again
      chat.loadingStage.set('very-slow');
      await fixture.whenStable();

      expect(el.scrollTop).toBe(bottom());
    });

    it('keeps the reading position when the user has scrolled up', async () => {
      const { chat, fixture, el, scrollTo, setHeight } = await waitingAtBottom();
      scrollTo(100);

      setHeight(1200);
      chat.loadingStage.set('very-slow');
      await fixture.whenStable();

      expect(el.scrollTop).toBe(100);
    });
  });
});

describe('ChatWindow waiting and retry UI', () => {
  async function setup() {
    TestBed.configureTestingModule({
      imports: [ChatWindow],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const chat = TestBed.inject(ChatService);
    const fixture = TestBed.createComponent(ChatWindow);
    const el = fixture.nativeElement as HTMLElement;
    chat.messages.set([{ id: 1, role: 'user', content: 'Hi', createdAt: new Date() }]);
    await fixture.whenStable();
    const buttons = () =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('.bubble-button')).map((b) => b.textContent!.trim());
    const click = (label: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('.bubble-button'))
        .find((b) => b.textContent!.trim() === label)!
        .click();
    return { chat, fixture, el, buttons, click };
  }

  for (const [stage, text, labels] of [
    ['thinking', 'AI is thinking...', ['Stop']],
    ['slow', 'This is taking longer than usual...', ['Stop']],
    ['very-slow', 'Still waiting for a response. You can keep waiting or try again.', ['Cancel', 'Try again']],
  ] as const) {
    it(`shows "${text}" with ${labels.join(' + ')} while ${stage}`, async () => {
      const { chat, fixture, el, buttons } = await setup();
      chat.isLoading.set(true);
      chat.loadingStage.set(stage);
      await fixture.whenStable();

      expect(el.querySelector('.typing-text')?.textContent?.trim()).toBe(text);
      expect(el.querySelector('.typing-indicator')?.getAttribute('role')).toBe('status');
      expect(buttons()).toEqual([...labels]);
    });
  }

  it('wires Stop, Cancel and Try again to the service', async () => {
    const { chat, fixture, click } = await setup();
    const stop = vi.spyOn(chat, 'stop').mockImplementation(() => undefined);
    const stopAndRetry = vi.spyOn(chat, 'stopAndRetry').mockImplementation(() => undefined);
    chat.isLoading.set(true);

    chat.loadingStage.set('thinking');
    await fixture.whenStable();
    click('Stop');

    chat.loadingStage.set('very-slow');
    await fixture.whenStable();
    click('Cancel');
    click('Try again');

    expect(stop).toHaveBeenCalledTimes(2);
    expect(stopAndRetry).toHaveBeenCalledOnce();
  });

  it('shows Try again on the last failed message only, and only when idle', async () => {
    const { chat, fixture, el, buttons, click } = await setup();
    const retry = vi.spyOn(chat, 'retry').mockImplementation(() => undefined);
    const failed = (id: number) => ({
      id,
      role: 'assistant' as const,
      content: 'The AI took too long to respond. Please try again.',
      createdAt: new Date(),
      failed: true,
      retryContent: 'Hi',
    });
    chat.messages.update((m) => [...m, failed(2), { id: 3, role: 'user', content: 'Again', createdAt: new Date() }, failed(4)]);
    await fixture.whenStable();

    expect(el.querySelectorAll('.failed-message').length).toBe(2);
    expect(el.querySelector('.failed-message')?.getAttribute('role')).toBe('alert');
    expect(buttons()).toEqual(['Try again']);
    click('Try again');
    expect(retry).toHaveBeenCalledOnce();

    chat.isLoading.set(true);
    await fixture.whenStable();
    expect(buttons()).toEqual([]);
  });
});

describe('ChatWindow keyboard focus', () => {
  async function setup() {
    TestBed.configureTestingModule({
      imports: [ChatWindow],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const chat = TestBed.inject(ChatService);
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ChatWindow);
    const el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const button = (label: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('.bubble-button')).find(
        (b) => b.textContent!.trim() === label,
      )!;
    const textarea = el.querySelector('textarea')!;
    /** Keyboard activation: the button has focus when it is clicked. */
    const press = (label: string) => {
      const b = button(label);
      b.focus();
      expect(document.activeElement).toBe(b);
      b.click();
    };
    return { chat, httpMock, fixture, el, button, textarea, press };
  }

  afterEach(() => vi.useRealTimers());

  it('moves focus to the message box after Stop', async () => {
    const { chat, fixture, textarea, press } = await setup();
    chat.addUserMessage('Hi');
    await fixture.whenStable();

    press('Stop');
    await fixture.whenStable();

    expect(chat.isLoading()).toBe(false);
    expect(document.activeElement).toBe(textarea);
  });

  it('moves focus to the message box after Try again on a failed reply', async () => {
    const { chat, httpMock, fixture, textarea, press } = await setup();
    chat.addUserMessage('Hi');
    httpMock.expectOne(() => true).flush('busy', { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();

    press('Try again');
    await fixture.whenStable();

    expect(chat.isLoading()).toBe(true);
    expect(document.activeElement).toBe(textarea);
    httpMock.expectOne(() => true).flush({ success: true, reply: 'ok' });
  });

  it('keeps focus on the Stop button when it turns into Cancel at 30 seconds', async () => {
    const { chat, fixture, el, button, textarea, press } = await setup();
    vi.useFakeTimers(); // after the first render; the stage timers start with the request
    chat.addUserMessage('Hi');
    fixture.detectChanges();
    const stopButton = button('Stop');
    stopButton.focus();

    vi.advanceTimersByTime(VERY_SLOW_AFTER_MS);
    fixture.detectChanges();

    expect(chat.loadingStage()).toBe('very-slow');
    expect(stopButton.isConnected).toBe(true);
    expect(stopButton.textContent!.trim()).toBe('Cancel');
    expect(document.activeElement).toBe(stopButton);

    // Try again (from the very-slow bubble) is removed by the restart: focus goes to the message box.
    press('Try again');
    fixture.detectChanges();
    expect(el.querySelector('.typing-text')?.textContent?.trim()).toBe('AI is thinking...');
    expect(document.activeElement).toBe(textarea);
  });

  for (const [outcome, respond] of [
    ['a successful reply', (req: TestRequest) => req.flush({ success: true, reply: 'Hello' })],
    ['a failed request', (req: TestRequest) => req.flush('busy', { status: 503, statusText: 'Unavailable' })],
  ] as const) {
    it(`moves focus from Stop to the message box when ${outcome} removes the waiting bubble`, async () => {
      const { chat, httpMock, fixture, el, button, textarea } = await setup();
      chat.addUserMessage('Hi');
      await fixture.whenStable();
      button('Stop').focus();

      respond(httpMock.expectOne(() => true));
      await fixture.whenStable();

      expect(el.querySelector('.typing-indicator')).toBeNull();
      expect(document.activeElement).toBe(textarea);
    });
  }

  it('focuses the message box only once when Stop is pressed from the keyboard', async () => {
    const { chat, fixture, textarea, press } = await setup();
    chat.addUserMessage('Hi');
    await fixture.whenStable();
    const focus = vi.spyOn(textarea, 'focus');

    press('Stop'); // both the click handler and the bubble-removal effect ask for a refocus
    await fixture.whenStable();

    expect(document.activeElement).toBe(textarea);
    expect(focus).toHaveBeenCalledOnce();
  });

  it('does not steal focus the user has deliberately put elsewhere', async () => {
    const { chat, fixture, button } = await setup();
    chat.addUserMessage('Hi');
    await fixture.whenStable();
    // Any other focusable control (jsdom will not focus the desktop-hidden menu button).
    const elsewhere = document.body.appendChild(document.createElement('button'));
    elsewhere.focus();

    button('Stop').click(); // e.g. a mouse click that does not move focus

    await fixture.whenStable();
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it('does not move focus when a reply arrives while the user is elsewhere', async () => {
    const { chat, httpMock, fixture } = await setup();
    chat.addUserMessage('Hi');
    await fixture.whenStable();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    elsewhere.focus();

    httpMock.expectOne(() => true).flush({ success: true, reply: 'Hello' });
    await fixture.whenStable();

    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });
});
