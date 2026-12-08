
import { GoogleGenAI } from '@google/genai';

/**
 * Transient statuses worth retrying: rate limit (429) and overload/gateway
 * errors (502, 503, 504). 500 is excluded because it is not reliably transient.
 * Anything else (400 invalid request, 401/403 bad key, 404 model) fails at once.
 */
export const RETRYABLE_STATUS_CODES = [429, 502, 503, 504];

/** Initial attempt + 3 retries. */
export const MAX_ATTEMPTS = 4;

/** First backoff delay; doubles per retry (300 → 600 → 1200 ms, plus jitter). */
function retryBaseDelayMs(): number {
  const value = Number(process.env.GEMINI_RETRY_BASE_DELAY_MS);
  return Number.isFinite(value) && value >= 0 ? value : 300;
}

/**
 * Errors keep the SDK's `ApiError` (with its HTTP `status`) so the controller
 * can tell provider overload / rate limiting apart from internal errors.
 */
export async function generateGeminiResponse(
  prompt: string
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const baseDelaySeconds = retryBaseDelayMs() / 1000;

  // Retries use the SDK's built-in backoff (off unless retryOptions is set).
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      retryOptions: {
        attempts: MAX_ATTEMPTS,
        initialDelay: baseDelaySeconds,
        maxDelay: baseDelaySeconds * 8,
        expBase: 2,
        httpStatusCodes: RETRYABLE_STATUS_CODES,
      },
    },
  });

  const response = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    contents: prompt,
  });

  const answer = response.text;

  if (!answer) {
    throw new Error('Gemini returned an empty response');
  }

  return answer;
}
