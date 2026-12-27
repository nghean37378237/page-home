import { GoogleGenAI } from '@google/genai';

export const GEMINI_PRIMARY_TEXT_MODEL = 'gemini-helium';
export const GEMINI_SECONDARY_TEXT_MODEL = 'gemini-4-hydrogen';
export const GEMINI_FALLBACK_TEXT_MODEL = 'gemini-3.5-flash-lite';

export const DEFAULT_GEMINI_TEXT_MODELS = [
  GEMINI_PRIMARY_TEXT_MODEL,
  GEMINI_SECONDARY_TEXT_MODEL,
  GEMINI_FALLBACK_TEXT_MODEL,
] as const;

export type GeminiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export interface GeminiHttpError extends Error {
  statusCode?: number;
  code?: string;
}

export function createGeminiHttpError(
  message: string,
  statusCode: number,
  code?: string
): GeminiHttpError {
  const err = new Error(message) as GeminiHttpError;
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

export function getConfiguredGeminiApiKey(): string {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_GENAI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.API_KEY,
  ];
  for (const candidate of candidates) {
    const raw = String(candidate || '').trim();
    if (
      raw &&
      raw !== 'MY_GEMINI_API_KEY' &&
      raw !== 'YOUR_GEMINI_API_KEY' &&
      raw !== 'YOUR_API_KEY'
    ) {
      return raw;
    }
  }
  return '';
}

export function isGeminiApiConfigured(): boolean {
  return getConfiguredGeminiApiKey().length > 0;
}

export function createServerGeminiClient(): GoogleGenAI | null {
  const apiKey = getConfiguredGeminiApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isFatalGeminiBillingOrAuthError(err: unknown): boolean {
  const anyErr = err as any;
  const status = Number(anyErr?.status || anyErr?.statusCode || anyErr?.code || 0);
  const lower = String(anyErr?.message || err || '').toLowerCase();
  return (
    status === 402 ||
    status === 403 ||
    lower.includes('prepayment credits are depleted') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid api key')
  );
}

export function classifyGeminiApiError(err: unknown): GeminiHttpError {
  const anyErr = err as any;
  const status = Number(anyErr?.status || anyErr?.statusCode || anyErr?.code || 0);
  const rawMsg = String(anyErr?.message || err || '');
  const lower = rawMsg.toLowerCase();

  if (
    status === 402 ||
    lower.includes('prepayment credits are depleted') ||
    lower.includes('billing')
  ) {
    return createGeminiHttpError(
      'Tài khoản Gemini API hiện đang hết tín dụng/hạn mức (lỗi 402). Vui lòng đổi sang GEMINI_API_KEY khác hoặc kiểm tra thanh toán tại Google AI Studio rồi cập nhật trong Settings > Secrets.',
      402,
      'CREDITS_DEPLETED'
    );
  }
  if (
    status === 403 ||
    status === 401 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key')
  ) {
    return createGeminiHttpError(
      'GEMINI_API_KEY không hợp lệ hoặc chưa có quyền truy cập (lỗi 403). Vui lòng kiểm tra lại API key trong Settings > Secrets.',
      403,
      'API_KEY_INVALID'
    );
  }
  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return createGeminiHttpError(
      'Gemini API đang chạm giới hạn lượt gọi tạm thời (lỗi 429). Vui lòng chờ vài giây rồi thử lại hoặc chọn API key có gói trả phí trong Settings > Secrets.',
      429,
      'RESOURCE_EXHAUSTED'
    );
  }
  if (status === 404 || lower.includes('not_found')) {
    return createGeminiHttpError(
      'Model Gemini được yêu cầu hiện không khả dụng (lỗi 404). Vui lòng thử lại sau.',
      404,
      'MODEL_NOT_FOUND'
    );
  }
  return createGeminiHttpError(
    `Không thể kết nối Gemini AI (${rawMsg.slice(0, 140) || 'Lỗi không xác định'}). Vui lòng thử lại.`,
    502,
    'UPSTREAM_ERROR'
  );
}

export async function runGeminiJsonInteraction(
  ai: GoogleGenAI,
  params: {
    input: string | any[];
    systemInstruction?: string;
    schema?: Record<string, any>;
    models?: readonly string[];
    thinkingLevel?: GeminiThinkingLevel;
    timeoutMs?: number;
  }
): Promise<{ text: string; model: string }> {
  const modelsToTry =
    params.models && params.models.length > 0
      ? [...params.models]
      : [...DEFAULT_GEMINI_TEXT_MODELS];

  let lastError: unknown = null;

  for (let i = 0; i < modelsToTry.length; i++) {
    const modelName = modelsToTry[i];
    try {
      const payload: Record<string, any> = {
        model: modelName,
        input: params.input,
        response_format: params.schema
          ? {
              type: 'text',
              mime_type: 'application/json',
              schema: params.schema,
            }
          : {
              type: 'text',
              mime_type: 'application/json',
            },
        store: false,
      };
      if (params.systemInstruction) {
        payload.system_instruction = params.systemInstruction;
      }
      if (params.thinkingLevel) {
        // gemini-4-hydrogen does not support 'minimal'; coerce safely to 'low'
        const effectiveThinking =
          params.thinkingLevel === 'minimal' && modelName === 'gemini-4-hydrogen'
            ? 'low'
            : params.thinkingLevel;
        payload.generation_config = { thinking_level: effectiveThinking };
      }

      const callPromise = ai.interactions.create(payload as any);
      const interaction: any =
        params.timeoutMs && params.timeoutMs > 0
          ? await Promise.race([
              callPromise,
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error(`Gemini timeout (${params.timeoutMs}ms)`)), params.timeoutMs)
              ),
            ])
          : await callPromise;

      const outText = String(interaction?.output_text || '').trim();
      if (outText) {
        return { text: outText, model: modelName };
      }
      lastError = new Error(`Gemini (${modelName}) trả về nội dung trống.`);
    } catch (err: unknown) {
      lastError = err;
      if (isFatalGeminiBillingOrAuthError(err)) {
        throw err;
      }
      if (i < modelsToTry.length - 1) {
        await new Promise((r) => setTimeout(r, 250 * (i + 1)));
      }
    }
  }

  throw lastError || new Error('Gemini không phản hồi.');
}
