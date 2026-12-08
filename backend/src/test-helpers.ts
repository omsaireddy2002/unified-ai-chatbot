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

/** Replaces global fetch (used by @google/genai) with queued responses. */
export function mockGeminiFetch(...responses: Response[]) {
  return mock.method(globalThis, 'fetch', async () => {
    const next = responses.shift();
    if (!next) {
      throw new Error('Unexpected extra Gemini request');
    }
    return next;
  });
}
