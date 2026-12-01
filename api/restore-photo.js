import { GoogleGenAI } from '@google/genai';

const SUPPORTED_ASPECT_RATIOS = [
  { label: '1:1', ratio: 1 },
  { label: '3:4', ratio: 3 / 4 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '9:16', ratio: 9 / 16 },
  { label: '16:9', ratio: 16 / 9 },
];

function pickClosestGeminiAspectRatio(width, height) {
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

function parseImageDataUrl(dataUrl) {
  const trimmed = String(dataUrl || '').trim();
  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const base64Data = match[2].replace(/\s+/g, '');
  if (!base64Data) return null;
  return { mimeType, base64Data };
}

function isSafePublicImageUrl(rawUrl) {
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

function buildPhotoRestorationPrompt(mode) {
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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return res.status(403).json({
        ok: false,
        error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ để dùng AI Phục Chế ảnh.',
      });
    }

    const body = req.body || {};
    const mode = body.mode === 'ai_restore_fast' ? 'ai_restore_fast' : 'ai_restore_pro';
    let imagePayload = null;

    if (body.imageDataUrl) {
      imagePayload = parseImageDataUrl(body.imageDataUrl);
      if (!imagePayload) {
        return res.status(400).json({ ok: false, error: 'Định dạng dữ liệu ảnh gửi lên không hợp lệ.' });
      }
    } else if (body.imageUrl) {
      if (!isSafePublicImageUrl(String(body.imageUrl))) {
        return res.status(400).json({ ok: false, error: 'URL ảnh không hợp lệ.' });
      }
      const resp = await fetch(String(body.imageUrl), {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
        },
      });
      if (!resp.ok) {
        return res.status(400).json({ ok: false, error: `Không thể tải ảnh nguồn (HTTP ${resp.status}).` });
      }
      const contentType = (resp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
      const arrBuf = await resp.arrayBuffer();
      imagePayload = {
        mimeType: contentType.startsWith('image/') ? contentType : 'image/jpeg',
        base64Data: Buffer.from(arrBuf).toString('base64'),
      };
    } else {
      return res.status(400).json({ ok: false, error: 'Thiếu dữ liệu ảnh nguồn để phục chế.' });
    }

    const safeMime =
      imagePayload.mimeType === 'image/png' ||
      imagePayload.mimeType === 'image/jpeg' ||
      imagePayload.mimeType === 'image/webp'
        ? imagePayload.mimeType
        : 'image/jpeg';

    const aspectRatio = pickClosestGeminiAspectRatio(
      Number(body.naturalWidth),
      Number(body.naturalHeight)
    );
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const prompt = buildPhotoRestorationPrompt(mode);
    const attemptPlan =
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

    let lastErrMsg = 'AI không trả về dữ liệu ảnh phục chế (có thể ảnh bị chặn bởi bộ lọc an toàn).';
    for (let i = 0; i < attemptPlan.length; i++) {
      const plan = attemptPlan[i];
      try {
        const response = await ai.models.generateContent({
          model: plan.model,
          contents: {
            parts: [
              { inlineData: { data: imagePayload.base64Data, mimeType: safeMime } },
              { text: prompt },
            ],
          },
          config: { imageConfig: plan.imageConfig },
        });

        const parts = response.candidates?.[0]?.content?.parts ?? [];
        for (const part of parts) {
          if (part.inlineData?.data) {
            const outMime = part.inlineData.mimeType || 'image/png';
            return res.status(200).json({
              ok: true,
              restoredDataUrl: `data:${outMime};base64,${part.inlineData.data}`,
              mimeType: outMime,
              model: plan.model,
              aspectRatio,
              mode,
            });
          }
        }
      } catch (err) {
        const msg = String(err?.message || err || '');
        const lower = msg.toLowerCase();
        if (
          lower.includes('403') ||
          lower.includes('401') ||
          lower.includes('api_key') ||
          lower.includes('429') ||
          lower.includes('quota')
        ) {
          throw err;
        }
        lastErrMsg = msg || lastErrMsg;
      }
      if (i < attemptPlan.length - 1) {
        await new Promise((r) => setTimeout(r, 600));
      }
    }

    return res.status(422).json({
      ok: false,
      error: lastErrMsg,
    });
  } catch (error) {
    const raw = String(error?.message || error || '');
    const lower = raw.toLowerCase();
    const status =
      lower.includes('403') || lower.includes('api_key')
        ? 403
        : lower.includes('429') || lower.includes('quota')
          ? 429
          : 500;
    return res.status(status).json({
      ok: false,
      error: raw || 'Lỗi máy chủ khi phục chế ảnh bằng AI.',
    });
  }
}
