
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ChatMessage } from '../models/chat-message.model';
import { finalize } from 'rxjs';

interface ChatApiResponse {
  success: boolean;
  reply: string;
}

@Injectable({
  providedIn: 'root',
})
export class ChatService {
  private readonly http = inject(HttpClient);

  private readonly apiUrl = 'http://localhost:3000/api/chat';

  messages = signal<ChatMessage[]>([]);
  isLoading = signal(false);

  /** Returns false (and sends nothing) if empty or a reply is still pending. */
  addUserMessage(content: string): boolean {
    if (!content.trim() || this.isLoading()) {
      return false;
    }

    const newMessage: ChatMessage = {
      id: Date.now(),
      role: 'user',
      content,
      createdAt: new Date(),
    };

    this.messages.update((currentMessages) => [
      ...currentMessages,
      newMessage,
    ]);

    this.sendToGemini(content);
    return true;
  }

  private sendToGemini(content: string): void {
    this.isLoading.set(true);

    this.http
      .post<ChatApiResponse>(this.apiUrl, {
        message: content,
      })
      .pipe(
        finalize(() => this.isLoading.set(false))
      )
      .subscribe({
        next: (response) => {
          const assistantMessage: ChatMessage = {
            id: Date.now() + 1,
            role: 'assistant',
            content: response.reply,
            createdAt: new Date(),
          };

          this.messages.update((currentMessages) => [
            ...currentMessages,
            assistantMessage,
          ]);
        },
        error: (error) => {
          console.error('Gemini API error:', error);

          const errorMessage: ChatMessage = {
            id: Date.now() + 1,
            role: 'assistant',
            content: 'Sorry, I could not generate a response. Please try again.',
            createdAt: new Date(),
          };

          this.messages.update((currentMessages) => [
            ...currentMessages,
            errorMessage,
          ]);
        },
      });
  }
}
