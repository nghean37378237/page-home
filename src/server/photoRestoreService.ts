import { GoogleGenAI } from '@google/genai';

export type AiRestoreMode = 'ai_restore_pro' | 'ai_restore_fast';
export type AiRestoreAspectRatio = '1:1' | '3:4' | '4:3' | '9:16' | '16:9';

export interface RestorePhotoRequest {
  imageDataUrl?: string;
  imageUrl?: string;
  mode?: AiRestoreMode;
  naturalWidth?: number;
  naturalHeight?: number;
}

export interface RestorePhotoResponse {
  ok: true;
  restoredDataUrl: string;
  mimeType: string;
  model: string;
  aspectRatio: AiRestoreAspectRatio;
  mode: AiRestoreMode;
}

const SUPPORTED_ASPECT_RATIOS: { label: AiRestoreAspectRatio; ratio: number }[] = [
  { label: '1:1', ratio: 1 },
  { label: '3:4', ratio: 3 / 4 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '9:16', ratio: 9 / 16 },
  { label: '16:9', ratio: 16 / 9 },
];

export function pickClosestGeminiAspectRatio(
  width?: number,
  height?: number
): AiRestoreAspectRatio {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '3:4';
  }
  const actual = width / height;
  let best = SUPPORTED_ASPECT_RATIOS[0];
  let bestDiff = Math.abs(Math.log(actual / best.ratio));
  for (let i = 1; i < SUPPORTED_ASPECT_RATIOS.length; i++) {
    const candidate = SUPPORTED_ASPECT_RATIOS[i];
    const diff = Math.abs(Math.log(actual / candidate.ratio));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidate;
    }
  }
  return best.label;
}

export function parseImageDataUrl(
  dataUrl: string
): { mimeType: string; base64Data: string } | null {
  const trimmed = String(dataUrl || '').trim();
  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const base64Data = match[2].replace(/\s+/g, '');
  if (!base64Data) return null;
  return { mimeType, base64Data };
}

export function isSafePublicImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function buildPhotoRestorationPrompt(mode: AiRestoreMode): string {
  const baseLock =
    'Restore and professionally enhance this original photograph so it looks dramatically sharper, cleaner, and higher resolution—like a crisp full-frame DSLR magazine portrait.';

  const identityRule =
    'STRICT IDENTITY & FRAMING LOCK: Keep 100% of the exact person(s), facial structure, eyes, nose, mouth, expression, age, hairstyle, pose, clothing, background, and exact framing/crop identical to the original photo. Do NOT change faces, do NOT add or remove objects, do NOT alter text or composition.';

  const detailRule =
    mode === 'ai_restore_pro'
      ? 'RESTORATION TARGET (2K ULTRA-CRISP): Completely remove blur, out-of-focus softness, pixelation, JPEG compression artifacts, noise, and hazy dullness. Reconstruct razor-sharp natural detail in the eyes, eyelashes, eyebrows, individual hair strands, fabric textures, and natural realistic skin texture (clean and flattering without plastic/waxy over-smoothing). Balance studio lighting, gently lift dark shadows, remove color casts, and give clean vibrant true-to-life color depth.'
      : 'RESTORATION TARGET (FAST HD): Remove blur, JPEG artifacts, noise, and haziness. Sharpen eyes, hair, facial details, and clothing edges cleanly while keeping realistic natural skin, balanced exposure, and rich natural colors.';

  return `${baseLock}\n\n${identityRule}\n\n${detailRule}`;
}

async function fetchRemoteImageAsBase64(
  imageUrl: string
): Promise<{ mimeType: string; base64Data: string }> {
  if (!isSafePublicImageUrl(imageUrl)) {
    throw new Error('URL ảnh không hợp lệ hoặc không được phép truy cập.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(imageUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
      },
    });
    if (!resp.ok) {
      throw new Error(`Không thể tải ảnh nguồn từ web (HTTP ${resp.status}).`);
    }
    const contentType = (resp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const mimeType = contentType.startsWith('image/') ? contentType : 'image/jpeg';
    const arrBuf = await resp.arrayBuffer();
    if (arrBuf.byteLength === 0) {
      throw new Error('Ảnh nguồn trống, không có dữ liệu pixel.');
    }
    if (arrBuf.byteLength > 18 * 1024 * 1024) {
      throw new Error('Ảnh nguồn quá lớn (>18MB). Vui lòng dùng ảnh nhẹ hơn.');
    }
    const base64Data = Buffer.from(arrBuf).toString('base64');
    return { mimeType, base64Data };
  } finally {
    clearTimeout(timer);
  }
}

export function formatGeminiRestoreError(err: any): { status: number; message: string } {
  const raw = String(err?.message || err || '');
  const lower = raw.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('api key not valid') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      message:
        'API key Gemini chưa hợp lệ hoặc chưa có quyền dùng model phục chế ảnh. Vui lòng kiểm tra lại API key trong Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Đã chạm hạn mức gọi AI phục chế ảnh (429). Hãy chờ vài giây hoặc kiểm tra API key có bật thanh toán trong Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'Model AI phục chế ảnh không khả dụng với API key hiện tại. Hãy thử chuyển sang chế độ AI Nhanh hoặc kiểm tra API key.',
    };
  }
  if (lower.includes('không trả về dữ liệu ảnh') || lower.includes('không trả về ảnh')) {
    return {
      status: 422,
      message: raw,
    };
  }
  return {
    status: 500,
    message: raw || 'Lỗi máy chủ khi chạy AI phục chế ảnh.',
  };
}

export async function restorePhotoWithGemini(
  req: RestorePhotoRequest
): Promise<RestorePhotoResponse> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Hãy chọn API key trong Settings > Secrets để dùng AI Phục Chế ảnh.'
    );
  }

  const mode: AiRestoreMode = req.mode === 'ai_restore_fast' ? 'ai_restore_fast' : 'ai_restore_pro';
  let imagePayload: { mimeType: string; base64Data: string } | null = null;

  if (req.imageDataUrl) {
    imagePayload = parseImageDataUrl(req.imageDataUrl);
    if (!imagePayload) {
      throw new Error('Định dạng dữ liệu ảnh gửi lên không hợp lệ.');
    }
  } else if (req.imageUrl) {
    imagePayload = await fetchRemoteImageAsBase64(req.imageUrl);
  } else {
    throw new Error('Thiếu dữ liệu ảnh nguồn để phục chế.');
  }

  // Gemini supports jpeg, png, webp cleanly; coerce exotic types if needed
  const safeMime =
    imagePayload.mimeType === 'image/png' ||
    imagePayload.mimeType === 'image/jpeg' ||
    imagePayload.mimeType === 'image/webp'
      ? imagePayload.mimeType
      : 'image/jpeg';

  const aspectRatio = pickClosestGeminiAspectRatio(req.naturalWidth, req.naturalHeight);
  const prompt = buildPhotoRestorationPrompt(mode);

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  // Resilient attempt plan: retry once if Nano Banana occasionally returns empty candidate,
  // and fall back to fast Gemini 3.1 Flash Lite Image before failing.
  const attemptPlan: { model: string; imageConfig: { aspectRatio: AiRestoreAspectRatio; imageSize?: string } }[] =
    mode === 'ai_restore_pro'
      ? [
          { model: 'gemini-nano-banana-2.1', imageConfig: { aspectRatio, imageSize: '2K' } },
          { model: 'gemini-nano-banana-2.1', imageConfig: { aspectRatio, imageSize: '2K' } },
          { model: 'gemini-3.1-flash-lite-image', imageConfig: { aspectRatio } },
        ]
      : [
          { model: 'gemini-3.1-flash-lite-image', imageConfig: { aspectRatio } },
          { model: 'gemini-3.1-flash-lite-image', imageConfig: { aspectRatio } },
        ];

  let lastError: any = null;
  for (let i = 0; i < attemptPlan.length; i++) {
    const plan = attemptPlan[i];
    try {
      const response = await ai.models.generateContent({
        model: plan.model,
        contents: {
          parts: [
            {
              inlineData: {
                data: imagePayload.base64Data,
                mimeType: safeMime,
              },
            },
            {
              text: prompt,
            },
          ],
        },
        config: {
          imageConfig: plan.imageConfig,
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data) {
          const outMime = part.inlineData.mimeType || 'image/png';
          return {
            ok: true,
            restoredDataUrl: `data:${outMime};base64,${part.inlineData.data}`,
            mimeType: outMime,
            model: plan.model,
            aspectRatio,
            mode,
          };
        }
      }

      const textFallback = parts
        .map((p) => p.text)
        .filter(Boolean)
        .join(' ')
        .trim();
      lastError = new Error(
        textFallback
          ? `AI không trả về ảnh phục chế: ${textFallback.slice(0, 180)}`
          : 'AI không trả về dữ liệu ảnh phục chế (có thể ảnh bị chặn bởi bộ lọc an toàn).'
      );
      if (i < attemptPlan.length - 1) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '').toLowerCase();
      const isHardAuthOrQuota =
        msg.includes('api_key') ||
        msg.includes('permission_denied') ||
        msg.includes('403') ||
        msg.includes('401') ||
        msg.includes('resource_exhausted') ||
        msg.includes('429') ||
        msg.includes('quota');
      if (isHardAuthOrQuota) {
        break;
      }
      if (i < attemptPlan.length - 1) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
    }
  }

  throw lastError || new Error('Không thể phục chế ảnh bằng AI.');
}
