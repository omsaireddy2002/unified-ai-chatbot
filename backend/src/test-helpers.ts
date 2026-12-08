import { mock } from 'node:test';

process.env.GEMINI_API_KEY = 'test-secret-key';
process.env.GEMINI_RETRY_BASE_DELAY_MS = '0';

export function geminiOk(text: string): Response {
  return Response.json({
    candidates: [{ content: { role: 'model', parts: [{ text }] } }],
  });
}

export function geminiError(code: number, status: string): Response {
  return Response.json(
    { error: { code, status, message: `internal provider detail ${code}` } },
    { status: code }
  );
}

/** A Gemini request that never answers, like a stuck upstream; it only ends when aborted. */
export const HANG = 'hang' as const;

/** Replaces global fetch (used by @google/genai) with queued responses. */
export function mockGeminiFetch(...responses: (Response | typeof HANG)[]) {
  return mock.method(
    globalThis,
    'fetch',
    async (_url: unknown, init?: RequestInit): Promise<Response> => {
      const next = responses.shift();
      if (!next) {
        throw new Error('Unexpected extra Gemini request');
      }
      if (next === HANG) {
        return new Promise<Response>((_, reject) => {
          // A real pending request holds an open socket that keeps Node alive; emulate that,
          // since AbortSignal.timeout() alone uses an unref'd timer.
          const openSocket = setInterval(() => undefined, 1_000);
          init?.signal?.addEventListener('abort', () => {
            clearInterval(openSocket);
            reject(new DOMException('This operation was aborted', 'AbortError'));
          });
        });
      }
      return next;
    }
  );
}
