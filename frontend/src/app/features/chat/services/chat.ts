
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Subscription, TimeoutError, finalize, timeout } from 'rxjs';
import { ChatMessage } from '../models/chat-message.model';

interface ChatApiResponse {
  success: boolean;
  reply: string;
}

/** What the "waiting for the AI" bubble shows, as the wait gets longer. */
export type LoadingStage = 'thinking' | 'slow' | 'very-slow';

export const SLOW_AFTER_MS = 10_000;
export const VERY_SLOW_AFTER_MS = 30_000;

/** Safety net: a little longer than the backend's 90s Gemini deadline, so the UI can never hang. */
export const REQUEST_TIMEOUT_MS = 95_000;

export const STOPPED_MESSAGE = 'You stopped this response.';

@Injectable({
  providedIn: 'root',
})
export class ChatService {
  private readonly http = inject(HttpClient);

  private readonly apiUrl = 'http://localhost:3000/api/chat';

  messages = signal<ChatMessage[]>([]);
  isLoading = signal(false);

  /** null when idle; otherwise how long the current reply has been pending. */
  readonly loadingStage = signal<LoadingStage | null>(null);

  private pending?: PendingRequest;

  /** Monotonic ids: several messages can be created in the same millisecond (e.g. stop + retry). */
  private nextId = Date.now();

  /** Returns false (and sends nothing) if empty or a reply is still pending. */
  addUserMessage(content: string): boolean {
    if (!content.trim() || this.isLoading()) {
      return false;
    }

    this.append({ role: 'user', content });
    this.request(content);
    return true;
  }

  /** Stops waiting for the current reply. Unsubscribing aborts the HTTP call, so the backend stops too. */
  stop(): void {
    const content = this.abortPending();
    if (content !== undefined) {
      this.append({ role: 'assistant', content: STOPPED_MESSAGE, failed: true, retryContent: content });
    }
  }

  /** Abandons a slow reply and immediately asks the same question again. */
  stopAndRetry(): void {
    const content = this.abortPending();
    if (content !== undefined) {
      this.request(content);
    }
  }

  /** Resends the question behind the last failed message, replacing that message. */
  retry(): void {
    const last = this.messages().at(-1);
    if (this.isLoading() || !last?.failed || last.retryContent === undefined) {
      return;
    }

    this.messages.update((messages) => messages.slice(0, -1));
    this.request(last.retryContent);
  }

  private request(content: string): void {
    this.isLoading.set(true);
    this.loadingStage.set('thinking');

    const entry: PendingRequest = {
      content,
      timers: [
        setTimeout(() => this.loadingStage.set('slow'), SLOW_AFTER_MS),
        setTimeout(() => this.loadingStage.set('very-slow'), VERY_SLOW_AFTER_MS),
      ],
    };
    this.pending = entry;

    entry.request = this.http
      .post<ChatApiResponse>(this.apiUrl, { message: content })
      .pipe(
        timeout(REQUEST_TIMEOUT_MS),
        finalize(() => this.settle(entry)),
      )
      .subscribe({
        next: (response) => this.append({ role: 'assistant', content: response.reply }),
        error: (error: unknown) => {
          console.error('Chat request failed:', error instanceof HttpErrorResponse ? error.status : error);
          this.append({ role: 'assistant', content: errorText(error), failed: true, retryContent: content });
        },
      });
  }

  /** Cancels the in-flight request; returns its question, or undefined if nothing was pending. */
  private abortPending(): string | undefined {
    const pending = this.pending;
    if (!pending) {
      return undefined;
    }
    pending.request?.unsubscribe(); // aborts the HTTP call and runs finalize → settle
    return pending.content;
  }

  /** Resets the loading state once a request ends (reply, error, timeout or stop). */
  private settle(entry: PendingRequest): void {
    entry.timers.forEach(clearTimeout);
    if (this.pending !== entry) {
      return; // already replaced by a newer request
    }
    this.pending = undefined;
    this.isLoading.set(false);
    this.loadingStage.set(null);
  }

  private append(message: Omit<ChatMessage, 'id' | 'createdAt'>): void {
    this.messages.update((messages) => [
      ...messages,
      { ...message, id: ++this.nextId, createdAt: new Date() },
    ]);
  }
}

interface PendingRequest {
  content: string;
  timers: ReturnType<typeof setTimeout>[];
  request?: Subscription;
}

/** User-facing text only: never exposes backend or provider details. */
function errorText(error: unknown): string {
  if (error instanceof TimeoutError) {
    return 'The AI took too long to respond. Please try again.';
  }

  if (error instanceof HttpErrorResponse) {
    switch (error.status) {
      case 0:
        return "Couldn't reach the server. Check that the backend is running and try again.";
      case 429:
        return 'The AI service is receiving too many requests. Please wait a moment and try again.';
      case 503:
        return 'The AI service is temporarily busy. Please try again shortly.';
      case 504:
        return 'The AI took too long to respond. Please try again.';
    }
  }

  return 'Sorry, I could not generate a response. Please try again.';
}
