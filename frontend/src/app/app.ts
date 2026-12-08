
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  inject,
  signal,
} from '@angular/core';
import { Sidebar } from './features/chat/components/sidebar/sidebar';
import { ChatWindow } from './features/chat/components/chat-window/chat-window';
import { Api } from './core/services/api';

/** Must match the drawer breakpoint in app.scss. */
export const MOBILE_QUERY = '(max-width: 650px)';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
  'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [Sidebar, ChatWindow],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: {
    '(document:keydown)': 'onDocumentKeydown($event)',
  },
})
export class App implements OnInit {
  private readonly api = inject(Api);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  backendStatus = signal('Checking backend...');

  /** True below the drawer breakpoint; the drawer, its dialog semantics and inert only apply then. */
  readonly isMobile = signal(false);

  /** Mobile drawer state; always false on desktop. */
  readonly sidebarOpen = signal(false);

  constructor() {
    const query = window.matchMedia(MOBILE_QUERY);
    this.isMobile.set(query.matches);

    const onChange = (event: MediaQueryListEvent) => {
      this.isMobile.set(event.matches);
      if (!event.matches) {
        this.sidebarOpen.set(false); // resized to desktop: no modal drawer left behind
      }
    };
    query.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => query.removeEventListener('change', onChange));
  }

  ngOnInit(): void {
    this.api.checkHealth().subscribe({
      next: (response) => {
        this.backendStatus.set(response.message);
      },
      error: (error) => {
        this.backendStatus.set('Backend connection failed');
        console.error('Backend health check failed:', error?.status ?? error);
      },
    });
  }

  toggleSidebar(): void {
    if (this.sidebarOpen()) {
      this.closeSidebar();
    } else {
      this.openSidebar();
    }
  }

  openSidebar(): void {
    this.sidebarOpen.set(true);
    this.focusAfterRender('.sidebar-close');
  }

  closeSidebar(): void {
    if (!this.sidebarOpen()) {
      return;
    }
    this.sidebarOpen.set(false);
    this.focusAfterRender('.menu-button');
  }

  onDocumentKeydown(event: KeyboardEvent): void {
    if (!this.sidebarOpen()) {
      return;
    }
    if (event.key === 'Escape') {
      this.closeSidebar();
    } else if (event.key === 'Tab') {
      this.trapFocus(event);
    }
  }

  /** Keeps Tab / Shift+Tab cycling inside the open drawer. */
  private trapFocus(event: KeyboardEvent): void {
    const drawer = this.host.nativeElement.querySelector<HTMLElement>('app-sidebar');
    const items = Array.from(drawer?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(isVisible);
    if (!drawer || items.length === 0) {
      return;
    }

    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const outside = !drawer.contains(active);

    if (event.shiftKey && (active === first || outside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || outside)) {
      event.preventDefault();
      first.focus();
    }
  }

  /**
   * afterNextRender runs once Angular has written this change to the DOM (the `sidebar-open`
   * class applied, `inert` removed), so the target is in its final state before focus().
   * If it is still not visible (e.g. a CSS transition still holds it hidden), focus once it ends.
   */
  private focusAfterRender(selector: string): void {
    afterNextRender(
      () => {
        const target = this.host.nativeElement.querySelector<HTMLElement>(selector);
        if (!target) {
          return;
        }
        if (isVisible(target)) {
          target.focus();
        } else {
          target
            .closest('app-sidebar')
            ?.addEventListener('transitionend', () => target.focus(), { once: true });
        }
      },
      { injector: this.injector },
    );
  }
}

/** checkVisibility() also catches visibility:hidden; environments without it are treated as visible. */
function isVisible(el: HTMLElement): boolean {
  return el.checkVisibility?.({ visibilityProperty: true }) ?? true;
}
