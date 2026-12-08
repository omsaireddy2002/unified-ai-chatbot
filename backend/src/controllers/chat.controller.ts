
import { Request, Response } from 'express';
import { ApiError } from '@google/genai';
import { GeminiTimeoutError, generateGeminiResponse } from '../services/gemini.service.js';

export const sendMessage = async (
  req: Request,
  res: Response
): Promise<void> => {
  // If the browser goes away (user pressed Stop / closed the tab) before we answer,
  // stop waiting for Gemini. 'close' also fires after a normal response, so check that first.
  const clientGone = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) {
      clientGone.abort();
    }
  });

  try {
    const { message } = req.body;

    if (!message || typeof message !== 'string' || !message.trim()) {
      res.status(400).json({
        success: false,
        message: 'Message is required',
      });
      return;
    }

    const reply = await generateGeminiResponse(message.trim(), clientGone.signal);

    res.status(200).json({
      success: true,
      reply,
    });
  } catch (error) {
    if (clientGone.signal.aborted) {
      console.info('Chat request cancelled by the client');
      return; // nobody is listening any more
    }

    const { status, message } = toClientError(error);

    // Server-side only: status + provider message, never the request payload.
    console.error(
      'Chat controller error:',
      error instanceof ApiError ? `Gemini ${error.status}: ${error.message}` : error
    );

    res.status(status).json({
      success: false,
      message,
    });
  }
};

/** Maps provider errors to a safe client response; details stay in server logs. */
function toClientError(error: unknown): { status: number; message: string } {
  if (error instanceof GeminiTimeoutError) {
    return {
      status: 504,
      message: 'The AI took too long to respond. Please try again.',
    };
  }

  if (error instanceof ApiError) {
    if (error.status === 429) {
      return {
        status: 429,
        message: 'The AI service is receiving too many requests. Please wait a moment and try again.',
      };
    }

    if ([502, 503, 504].includes(error.status)) {
      return {
        status: 503,
        message: 'The AI service is temporarily busy. Please try again shortly.',
      };
    }
  }

  return { status: 500, message: 'Failed to generate AI response' };
}
