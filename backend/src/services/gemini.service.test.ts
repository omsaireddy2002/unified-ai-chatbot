import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@google/genai';
import { HANG, geminiError, geminiOk, mockGeminiFetch } from '../test-helpers.js';
import { GeminiTimeoutError, MAX_ATTEMPTS, generateGeminiResponse } from './gemini.service.js';

describe('generateGeminiResponse', () => {
  afterEach(() => {
    mock.restoreAll();
    delete process.env.GEMINI_TIMEOUT_MS;
  });

  it('returns the reply on the first attempt', async () => {
    const fetch = mockGeminiFetch(geminiOk('Hello'));

    assert.equal(await generateGeminiResponse('Hi'), 'Hello');
    assert.equal(fetch.mock.callCount(), 1);
  });

  it('retries a temporary 503 and then succeeds', async () => {
    const fetch = mockGeminiFetch(geminiError(503, 'UNAVAILABLE'), geminiOk('Recovered'));

    assert.equal(await generateGeminiResponse('Hi'), 'Recovered');
    assert.equal(fetch.mock.callCount(), 2);
  });

  it('retries a temporary 429 and then succeeds', async () => {
    const fetch = mockGeminiFetch(geminiError(429, 'RESOURCE_EXHAUSTED'), geminiOk('Recovered'));

    assert.equal(await generateGeminiResponse('Hi'), 'Recovered');
    assert.equal(fetch.mock.callCount(), 2);
  });

  it('gives up after the initial attempt + 3 retries, keeping the status', async () => {
    const fetch = mockGeminiFetch(
      ...Array.from({ length: MAX_ATTEMPTS }, () => geminiError(503, 'UNAVAILABLE'))
    );

    await assert.rejects(generateGeminiResponse('Hi'), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 503);
      return true;
    });
    assert.equal(fetch.mock.callCount(), 4);
  });

  for (const [code, status] of [
    [400, 'INVALID_ARGUMENT'],
    [401, 'UNAUTHENTICATED'],
    [403, 'PERMISSION_DENIED'],
    [500, 'INTERNAL'],
  ] as const) {
    it(`does not retry a permanent ${code} error`, async () => {
      const fetch = mockGeminiFetch(geminiError(code, status));

      await assert.rejects(generateGeminiResponse('Hi'), (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, code);
        return true;
      });
      assert.equal(fetch.mock.callCount(), 1);
    });
  }

  it('stops with a GeminiTimeoutError at the deadline, without retrying a slow answer', async () => {
    process.env.GEMINI_TIMEOUT_MS = '50';
    const fetch = mockGeminiFetch(HANG);

    await assert.rejects(generateGeminiResponse('Hi'), GeminiTimeoutError);
    assert.equal(fetch.mock.callCount(), 1);
  });

  it('stops immediately when the caller cancels (not reported as a timeout)', async () => {
    const fetch = mockGeminiFetch(HANG);
    const caller = new AbortController();

    const pending = generateGeminiResponse('Hi', caller.signal);
    setTimeout(() => caller.abort(), 10);

    await assert.rejects(pending, (error: unknown) => {
      assert.ok(!(error instanceof GeminiTimeoutError));
      return true;
    });
    assert.equal(fetch.mock.callCount(), 1);
  });
});
