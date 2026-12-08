
export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  createdAt: Date;
  /** Set on an assistant message that reports a failed, timed-out or stopped reply. */
  failed?: boolean;
  /** The question to resend when the user clicks "Try again" on a failed message. */
  retryContent?: string;
}
