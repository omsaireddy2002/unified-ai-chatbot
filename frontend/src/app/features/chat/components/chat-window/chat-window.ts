
import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  afterNextRender,
  afterRenderEffect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MessageInput } from '../message-input/message-input';
import { ChatService } from '../../services/chat';
import { Api } from '../../../../core/services/api';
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
export class ChatWindow implements OnInit {
  readonly chatService = inject(ChatService);
  private readonly api = inject(Api);
  private readonly destroyRef = inject(DestroyRef);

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

  selectedMode = 'Auto';

  backendStatus = signal('Checking...');
  backendConnected = signal(false);

  suggestions = [
    'Explain RAG architecture',
    'How does document search work?',
    'Help me write code',
    'Summarize a document',
  ];

  ngOnInit(): void {
    this.api.checkHealth().subscribe({
      next: () => {
        this.backendStatus.set('Backend connected');
        this.backendConnected.set(true);
      },
      error: () => {
        this.backendStatus.set('Backend disconnected');
        this.backendConnected.set(false);
      },
    });
  }
}
