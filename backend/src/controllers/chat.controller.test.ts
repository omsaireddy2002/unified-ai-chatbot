import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { HANG, geminiError, geminiOk, mockGeminiFetch } from '../test-helpers.js';
import { sendMessage } from './chat.controller.js';

/** Minimal Express response: records status/body and emits 'close' like a real socket. */
function fakeRes() {
  const res = Object.assign(new EventEmitter(), {
    statusCode: 0,
    body: undefined as unknown,
    writableFinished: false,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      res.writableFinished = true;
      res.emit('close');
      return res;
    },
  });
  return res;
}

function post(message: unknown, res = fakeRes()) {
  return sendMessage({ body: { message } } as Request, res as unknown as Response).then(() => res);
}

function assertSafe(body: unknown): void {
  const text = JSON.stringify(body);
  assert.doesNotMatch(text, /test-secret-key|provider detail|UNAVAILABLE|RESOURCE_EXHAUSTED|stack/i);
}

describe('POST /api/chat controller', () => {
  beforeEach(() => {
    mock.method(console, 'error', () => undefined);
    mock.method(console, 'info', () => undefined);
  });
  afterEach(() => {
    mock.restoreAll();
    delete process.env.GEMINI_TIMEOUT_MS;
  });

  it('returns the reply in the existing success format', async () => {
    mockGeminiFetch(geminiOk('**Hello**'));

    const res = await post('Hi');

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { success: true, reply: '**Hello**' });
  });

  it('returns 503 with a safe message when Gemini stays overloaded', async () => {
    mockGeminiFetch(...Array.from({ length: 4 }, () => geminiError(503, 'UNAVAILABLE')));

    const res = await post('Hi');

    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.body, {
      success: false,
      message: 'The AI service is temporarily busy. Please try again shortly.',
    });
    assertSafe(res.body);
  });

  it('returns 429 with a safe message when Gemini keeps rate limiting', async () => {
    mockGeminiFetch(...Array.from({ length: 4 }, () => geminiError(429, 'RESOURCE_EXHAUSTED')));

    const res = await post('Hi');

    assert.equal(res.statusCode, 429);
    assert.equal((res.body as { success: boolean }).success, false);
    assertSafe(res.body);
  });

  it('returns 500 with a generic message for permanent provider errors', async () => {
    mockGeminiFetch(geminiError(401, 'UNAUTHENTICATED'));

    const res = await post('Hi');

    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { success: false, message: 'Failed to generate AI response' });
    assertSafe(res.body);
  });

  it('rejects an empty message with 400 without calling Gemini', async () => {
    const fetch = mockGeminiFetch();

    const res = await post('   ');

    assert.equal(res.statusCode, 400);
    assert.equal(fetch.mock.callCount(), 0);
  });

  it('returns 504 with a safe message when Gemini does not answer in time', async () => {
    process.env.GEMINI_TIMEOUT_MS = '50';
    mockGeminiFetch(HANG);

    const res = await post('Hi');

    assert.equal(res.statusCode, 504);
    assert.deepEqual(res.body, {
      success: false,
      message: 'The AI took too long to respond. Please try again.',
    });
    assertSafe(res.body);
  });

  it('stops waiting for Gemini when the client disconnects, and sends nothing', async () => {
    const fetch = mockGeminiFetch(HANG);
    const res = fakeRes();

    const pending = post('Hi', res);
    await new Promise((resolve) => setTimeout(resolve, 10));
    res.emit('close'); // user pressed Stop / closed the tab

    await pending;
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(res.statusCode, 0);
    assert.equal(res.body, undefined);
  });
});
