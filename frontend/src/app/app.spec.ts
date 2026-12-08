import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { App } from './app';

const HEALTH_URL = 'http://localhost:3000/api/health';

/** jsdom has no matchMedia: a controllable stub for the drawer breakpoint. */
let mediaListeners: ((event: MediaQueryListEvent) => void)[] = [];
let mobile = false;

function setViewport(isMobile: boolean): void {
  mobile = isMobile;
  mediaListeners.forEach((listener) => listener({ matches: isMobile } as MediaQueryListEvent));
}

describe('App', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    mediaListeners = [];
    mobile = false;
    window.matchMedia = ((media: string) => ({
      media,
      get matches() {
        return mobile;
      },
      addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) =>
        mediaListeners.push(listener),
      removeEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) =>
        (mediaListeners = mediaListeners.filter((l) => l !== listener)),
    })) as unknown as typeof window.matchMedia;

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function render() {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    return fixture;
  }

  /** App and ChatWindow each run a health check on init. */
  function flushHealth(ok: boolean): void {
    for (const req of httpMock.match(HEALTH_URL)) {
      if (ok) {
        req.flush({ success: true, message: 'OK', timestamp: '' });
      } else {
        req.flush('down', { status: 503, statusText: 'Service Unavailable' });
      }
    }
  }

  it('should create the app', () => {
    const fixture = render();
    flushHealth(true);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('renders the sidebar, chat window, welcome screen and message input', async () => {
    const fixture = render();
    flushHealth(true);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('app-sidebar')).not.toBeNull();
    expect(el.querySelector('app-chat-window')).not.toBeNull();
    expect(el.querySelector('app-message-input textarea')).not.toBeNull();
    expect(el.querySelector('h1')?.textContent).toContain('How can I help you today?');
    expect(el.querySelectorAll('.suggestion-card').length).toBe(4);
  });

  it('shows the backend status from the health check', async () => {
    const fixture = render();
    flushHealth(true);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.backendStatus()).toBe('OK');
    expect(el.querySelector('.backend-status')?.textContent).toContain('Backend connected');
    expect(el.querySelector('.status-dot.connected')).not.toBeNull();
  });

  it('reports a failed health check', async () => {
    const fixture = render();
    flushHealth(false);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.backendStatus()).toBe('Backend connection failed');
    expect(el.querySelector('.backend-status')?.textContent).toContain('Backend disconnected');
    expect(el.querySelector('.status-dot.disconnected')).not.toBeNull();
  });

  describe('mobile sidebar drawer', () => {
    let mobileStyle: HTMLStyleElement;

    beforeEach(() => {
      setViewport(true);
      // jsdom ignores @media rules, so render the mobile-only buttons like a <=650px browser would.
      mobileStyle = document.createElement('style');
      mobileStyle.textContent = '.menu-button, .sidebar-close { display: flex !important; }';
      document.head.append(mobileStyle);
    });
    afterEach(() => mobileStyle.remove());

    async function setup() {
      const fixture = render();
      flushHealth(true);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      const q = <T extends HTMLElement>(selector: string) => el.querySelector<T>(selector)!;
      const drawerItems = () => Array.from(el.querySelectorAll<HTMLElement>('app-sidebar button'));
      return {
        fixture,
        el,
        menu: q<HTMLButtonElement>('.menu-button'),
        sidebar: q('app-sidebar'),
        main: q('main.main-content'),
        drawerItems,
      };
    }

    async function openDrawer() {
      const ctx = await setup();
      ctx.menu.focus();
      ctx.menu.click();
      await ctx.fixture.whenStable();
      return ctx;
    }

    /** Dispatches from the focused element so it bubbles to the document like a real key press. */
    function press(key: string, shiftKey = false): KeyboardEvent {
      const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
      (document.activeElement ?? document.body).dispatchEvent(event);
      return event;
    }

    it('is closed by default, inert, and not exposed as a dialog', async () => {
      const { menu, sidebar, main } = await setup();

      expect(menu.getAttribute('aria-label')).toBe('Open sidebar');
      expect(menu.getAttribute('aria-expanded')).toBe('false');
      expect(menu.getAttribute('aria-controls')).toBe('app-sidebar');
      // inert removes every drawer control from the tab order and from focus().
      expect(sidebar.hasAttribute('inert')).toBe(true);
      expect(sidebar.hasAttribute('role')).toBe(false);
      expect(main.hasAttribute('inert')).toBe(false);
    });

    it('opens as a modal dialog and moves focus to the close button', async () => {
      const { el, menu, sidebar, main } = await openDrawer();

      expect(document.activeElement).toBe(el.querySelector('.sidebar-close'));
      expect(sidebar.getAttribute('role')).toBe('dialog');
      expect(sidebar.getAttribute('aria-modal')).toBe('true');
      expect(sidebar.getAttribute('aria-label')).toBe('Sidebar');
      expect(sidebar.hasAttribute('inert')).toBe(false);
      expect(main.hasAttribute('inert')).toBe(true);
      expect(el.querySelector('.sidebar-backdrop')).not.toBeNull();
      expect(menu.getAttribute('aria-expanded')).toBe('true');
      expect(menu.getAttribute('aria-label')).toBe('Close sidebar');
    });

    it('wraps Tab from the last drawer element to the first', async () => {
      const { drawerItems } = await openDrawer();
      const items = drawerItems();
      items.at(-1)!.focus();

      const event = press('Tab');

      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items[0]);
    });

    it('wraps Shift+Tab from the first drawer element to the last', async () => {
      const { drawerItems } = await openDrawer();
      const items = drawerItems();
      expect(document.activeElement).toBe(items[0]);

      const event = press('Tab', true);

      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items.at(-1));
    });

    it('leaves Tab between inner drawer elements to the browser', async () => {
      const { drawerItems } = await openDrawer();
      drawerItems()[1].focus();

      expect(press('Tab').defaultPrevented).toBe(false);
      expect(press('Tab', true).defaultPrevented).toBe(false);
    });

    for (const [how, close] of [
      ['Escape key', () => press('Escape')],
      ['backdrop click', (el: HTMLElement) => el.querySelector<HTMLElement>('.sidebar-backdrop')!.click()],
      ['close button', (el: HTMLElement) => el.querySelector<HTMLElement>('.sidebar-close')!.click()],
    ] as const) {
      it(`closes on ${how} and restores focus to the hamburger`, async () => {
        const { fixture, el, menu, sidebar, main } = await openDrawer();

        close(el);
        await fixture.whenStable();

        expect(fixture.componentInstance.sidebarOpen()).toBe(false);
        expect(document.activeElement).toBe(menu);
        expect(menu.getAttribute('aria-label')).toBe('Open sidebar');
        expect(menu.getAttribute('aria-expanded')).toBe('false');
        expect(el.querySelector('.sidebar-backdrop')).toBeNull();
        expect(sidebar.hasAttribute('inert')).toBe(true);
        expect(sidebar.hasAttribute('role')).toBe(false);
        expect(main.hasAttribute('inert')).toBe(false);
      });
    }

    it('closes and drops the modal state when resized to desktop', async () => {
      const { fixture, sidebar, main } = await openDrawer();

      setViewport(false);
      await fixture.whenStable();

      expect(fixture.componentInstance.sidebarOpen()).toBe(false);
      expect(sidebar.hasAttribute('inert')).toBe(false);
      expect(sidebar.hasAttribute('role')).toBe(false);
      expect(main.hasAttribute('inert')).toBe(false);
    });
  });

  describe('desktop layout (651px and up)', () => {
    it('keeps the sidebar as a normal, reachable, non-modal region', async () => {
      setViewport(false);
      const fixture = render();
      flushHealth(true);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      const sidebar = el.querySelector('app-sidebar')!;
      const newChat = el.querySelector<HTMLButtonElement>('.new-chat-button')!;

      expect(sidebar.hasAttribute('inert')).toBe(false);
      expect(sidebar.hasAttribute('role')).toBe(false);
      expect(sidebar.hasAttribute('aria-modal')).toBe(false);
      expect(el.querySelector('main')!.hasAttribute('inert')).toBe(false);
      expect(el.querySelector('.sidebar-backdrop')).toBeNull();

      newChat.focus();
      expect(document.activeElement).toBe(newChat);

      // No focus trap on desktop.
      const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      newChat.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(false);
    });
  });
});
