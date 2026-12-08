
import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { ChatService } from '../../services/chat';

@Component({
  selector: 'app-message-input',
  standalone: true,
  templateUrl: './message-input.html',
  styleUrl: './message-input.scss',
})
export class MessageInput {
  private readonly chatService = inject(ChatService);

  /**
   * The textarea's own value is the single source of truth. A `[value]` binding is not used:
   * Angular only writes it when the bound value differs from the last *rendered* one, so with
   * zoneless change detection a fast "type + Enter" (signal '' -> 'text' -> '' before any render)
   * never cleared the DOM, leaving stale text that the next message was appended to.
   */
  private readonly textarea = viewChild.required<ElementRef<HTMLTextAreaElement>>('textarea');

  /** Mirror of the textarea value, for the Send button's disabled state only. */
  readonly message = signal('');

  readonly isLoading = this.chatService.isLoading;

  focus(): void {
    this.textarea().nativeElement.focus();
  }

  onInput(): void {
    this.message.set(this.textarea().nativeElement.value);
  }

  /** Shared by the Send button and Enter. */
  sendMessage(): void {
    const textarea = this.textarea().nativeElement;
    const text = textarea.value.trim();

    // Clear only once the service accepted it; a rejected draft (empty / reply pending) is kept.
    if (text && this.chatService.addUserMessage(text)) {
      textarea.value = '';
    }

    this.message.set(textarea.value);
  }

  onKeyDown(event: KeyboardEvent): void {
    // Shift+Enter inserts a newline; Enter while an IME is composing confirms the composition.
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) {
      return;
    }

    event.preventDefault();
    this.sendMessage();
  }
}
