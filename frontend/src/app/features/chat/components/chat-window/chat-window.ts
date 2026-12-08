
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  effect,
  inject,
  input,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { MessageInput } from '../message-input/message-input';
import { ChatService, LoadingStage } from '../../services/chat';
import { Markdown } from '../../../../shared/components/markdown/markdown';

/** Distance from the bottom (px) still treated as "following the conversation". */
export const NEAR_BOTTOM_THRESHOLD = 120;

export function isNearBottom(
  el: Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>,
  threshold = NEAR_BOTTOM_THRESHOLD,
): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
}

@Component({
  selector: 'app-chat-window',
  standalone: true,
  imports: [MessageInput, Markdown],
  templateUrl: './chat-window.html',
  styleUrl: './chat-window.scss',
})
export class ChatWindow {
  readonly chatService = inject(ChatService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly messageInput = viewChild.required(MessageInput);

  /** Mobile drawer state, for the menu button's aria-expanded. */
  readonly menuOpen = input(false);
  readonly menuClicked = output<void>();

  private readonly scrollContainer =
    viewChild<ElementRef<HTMLElement>>('scrollContainer');

  /** The user's intent: false once they scroll up to read older messages. Plain field, no change detection. */
  private followLatest = true;

  /** scrollTop we set ourselves; the scroll event it triggers must not change followLatest. */
  private programmaticScrollTop: number | null = null;

  private lastSeenMessageId: number | undefined;

  private readonly waitingBubble = viewChild<ElementRef<HTMLElement>>('waitingBubble');

  constructor() {
    // Native passive listener: scroll intent is a plain field, so scrolling never triggers change detection.
    afterNextRender(() => {
      const el = this.scrollContainer()?.nativeElement;
      if (!el) {
        return;
      }
      const onScroll = () => this.onScroll();
      el.addEventListener('scroll', onScroll, { passive: true });
      this.destroyRef.onDestroy(() => el.removeEventListener('scroll', onScroll));
    });

    afterRenderEffect(() => {
      const messages = this.chatService.messages();
      this.chatService.isLoading();
      this.chatService.loadingStage(); // the waiting bubble grows at each stage
      const el = this.scrollContainer()?.nativeElement;
      if (!el) {
        return;
      }

      const last = messages.at(-1);
      const isNewUserMessage =
        last?.role === 'user' && last.id !== this.lastSeenMessageId;
      this.lastSeenMessageId = last?.id;

      // The user's own new turn always follows; replies/loading only if they were already following.
      if (isNewUserMessage) {
        this.followLatest = true;
      }
      if (this.followLatest) {
        this.scrollToBottom(el);
      }
    });

    // A reply or error removes the waiting bubble, including a focused Stop/Cancel button.
    // A component effect runs in its parent view's change detection, before this component's
    // template is refreshed, so the old bubble (and viewChild) is still in the DOM here.
    effect(() => {
      if (this.chatService.loadingStage() !== null) {
        return;
      }
      const bubble = untracked(this.waitingBubble)?.nativeElement;
      if (bubble?.contains(document.activeElement)) {
        this.refocusIfLost();
      }
    });
  }

  onScroll(): void {
    const el = this.scrollContainer()?.nativeElement;
    if (!el) {
      return;
    }
    if (this.programmaticScrollTop !== null && el.scrollTop === this.programmaticScrollTop) {
      this.programmaticScrollTop = null;
      return;
    }
    this.programmaticScrollTop = null;
    this.followLatest = isNearBottom(el);
  }

  private scrollToBottom(el: HTMLElement): void {
    el.scrollTop = el.scrollHeight;
    // Read back: the browser clamps (and may round) the value it actually applied.
    this.programmaticScrollTop = el.scrollTop;
  }

  stop(): void {
    this.chatService.stop();
    this.refocusIfLost();
  }

  stopAndRetry(): void {
    this.chatService.stopAndRetry();
    this.refocusIfLost();
  }

  retry(): void {
    this.chatService.retry();
    this.refocusIfLost();
  }

  /**
   * The clicked button may be removed by the next render, dropping keyboard focus to <body>.
   * Send it to the message box then, but leave it alone if it is still (or now) somewhere else.
   * Safe to request twice in one render: the second check finds focus already in place.
   */
  private refocusIfLost(): void {
    afterNextRender(
      () => {
        const active = document.activeElement;
        if (!active || active === document.body || !active.isConnected) {
          this.messageInput().focus();
        }
      },
      { injector: this.injector },
    );
  }

  selectedMode = 'Auto';

  readonly stageText: Record<LoadingStage, string> = {
    thinking: 'AI is thinking...',
    slow: 'This is taking longer than usual...',
    'very-slow': 'Still waiting for a response. You can keep waiting or try again.',
  };

  suggestions = [
    'Explain RAG architecture',
    'How does document search work?',
    'Help me write code',
    'Summarize a document',
  ];
}
