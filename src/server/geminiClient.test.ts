import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GEMINI_TEXT_MODELS,
  classifyGeminiApiError,
  getConfiguredGeminiApiKey,
  isFatalGeminiBillingOrAuthError,
  runGeminiJsonInteraction,
} from './geminiClient';

test('getConfiguredGeminiApiKey ignores blank and placeholder values and supports GOOGLE_GENAI_API_KEY / GOOGLE_API_KEY fallbacks', () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGenai = process.env.GOOGLE_GENAI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;
  const prevApi = process.env.API_KEY;
  try {
    process.env.GEMINI_API_KEY = '';
    delete process.env.GOOGLE_GENAI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.API_KEY;
    assert.equal(getConfiguredGeminiApiKey(), '');

    process.env.GEMINI_API_KEY = 'MY_GEMINI_API_KEY';
    assert.equal(getConfiguredGeminiApiKey(), '');

    process.env.GOOGLE_API_KEY = '  AIzaFallbackKey999  ';
    assert.equal(getConfiguredGeminiApiKey(), 'AIzaFallbackKey999');

    process.env.GOOGLE_GENAI_API_KEY = '  AIzaGenaiKey888  ';
    assert.equal(getConfiguredGeminiApiKey(), 'AIzaGenaiKey888');

    process.env.GEMINI_API_KEY = '  AIzaTestKey12345  ';
    assert.equal(getConfiguredGeminiApiKey(), 'AIzaTestKey12345');
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGenai === undefined) delete process.env.GOOGLE_GENAI_API_KEY;
    else process.env.GOOGLE_GENAI_API_KEY = prevGenai;
    if (prevGoogle === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogle;
    if (prevApi === undefined) delete process.env.API_KEY;
    else process.env.API_KEY = prevApi;
  }
});

test('classifyGeminiApiError classifies 402, 403, 429, and 404 cleanly', () => {
  const err402 = classifyGeminiApiError({
    status: 402,
    message: '402 Your prepayment credits are depleted.',
  });
  assert.equal(err402.statusCode, 402);
  assert.equal(err402.code, 'CREDITS_DEPLETED');
  assert.equal(isFatalGeminiBillingOrAuthError(err402), true);

  const err403 = classifyGeminiApiError({
    status: 403,
    message: 'PERMISSION_DENIED: API_KEY_INVALID',
  });
  assert.equal(err403.statusCode, 403);
  assert.equal(err403.code, 'API_KEY_INVALID');
  assert.equal(isFatalGeminiBillingOrAuthError(err403), true);

  const err429 = classifyGeminiApiError({
    status: 429,
    message: 'RESOURCE_EXHAUSTED quota exceeded',
  });
  assert.equal(err429.statusCode, 429);
  assert.equal(err429.code, 'RESOURCE_EXHAUSTED');
  assert.equal(isFatalGeminiBillingOrAuthError(err429), false);

  const err404 = classifyGeminiApiError({
    status: 404,
    message: 'NOT_FOUND model',
  });
  assert.equal(err404.statusCode, 404);
  assert.equal(err404.code, 'MODEL_NOT_FOUND');
});

test('runGeminiJsonInteraction falls back across models on transient failure and stops immediately on 402', async () => {
  const seenModels: string[] = [];
  const mockAi: any = {
    interactions: {
      create: async (req: any) => {
        seenModels.push(req.model);
        if (req.model === DEFAULT_GEMINI_TEXT_MODELS[0]) {
          throw new Error('503 temporary backend unavailable');
        }
        return { output_text: '{"ok":true}' };
      },
    },
  };

  const res = await runGeminiJsonInteraction(mockAi, {
    input: 'hello',
    systemInstruction: 'return json',
    thinkingLevel: 'minimal',
  });
  assert.equal(res.text, '{"ok":true}');
  assert.deepEqual(seenModels, [DEFAULT_GEMINI_TEXT_MODELS[0], DEFAULT_GEMINI_TEXT_MODELS[1]]);

  const fatalCalls: string[] = [];
  const billingFailAi: any = {
    interactions: {
      create: async (req: any) => {
        fatalCalls.push(req.model);
        const e: any = new Error('Your prepayment credits are depleted');
        e.status = 402;
        throw e;
      },
    },
  };

  await assert.rejects(
    () =>
      runGeminiJsonInteraction(billingFailAi, {
        input: 'hello',
      }),
    /prepayment credits are depleted/i
  );
  assert.deepEqual(fatalCalls, [DEFAULT_GEMINI_TEXT_MODELS[0]]);
});
