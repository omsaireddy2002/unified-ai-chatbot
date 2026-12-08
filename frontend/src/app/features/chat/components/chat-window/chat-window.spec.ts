import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ChatWindow, NEAR_BOTTOM_THRESHOLD, isNearBottom } from './chat-window';
import { ChatService } from '../../services/chat';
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
    TestBed.inject(HttpTestingController)
      .match(() => true)
      .forEach((req) => req.flush({ success: true, message: 'OK', timestamp: '' }));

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

    return { el, add, scrollTo, bottom, setHeight: (h: number) => (scrollHeight = h) };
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
});
