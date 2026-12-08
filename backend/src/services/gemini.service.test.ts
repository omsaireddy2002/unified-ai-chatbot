import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@google/genai';
import { geminiError, geminiOk, mockGeminiFetch } from '../test-helpers.js';
import { MAX_ATTEMPTS, generateGeminiResponse } from './gemini.service.js';

describe('generateGeminiResponse', () => {
  afterEach(() => mock.restoreAll());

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
});
