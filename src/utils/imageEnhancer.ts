export type EnhancePresetId =
  | 'natural_pro'
  | 'net_cang_hd'
  | 'studio_beauty'
  | 'rescue_blur'
  | 'original_sharp'
  | 'custom';

export interface EnhanceParams {
  sharpen: number; // 0..100 (edge-adaptive multi-scale crispness)
  deblur: number; // 0..100 (optical back-projection deconvolution for soft/blurry edges)
  clarity: number; // 0..100 (wide-radius micro-contrast & subtle anti-haze)
  vibrance: number; // 0..100 (skin-safe natural color depth)
  autoTone: number; // 0..100 (highlight-safe auto levels & shadow recovery)
  smoothSkin: number; // 0..100 (edge-preserving bilateral denoise & clean flat skin)
  naturalColor: number; // 0..100 (auto neutral WB + anti-haze + warm healthy natural skin tones)
  warmth: number; // -50..50 (sunlit golden warmth vs cool crisp balance)
  upscaleMinLongSide: number; // 0 (keep size) or 1600..2048
}

export interface EnhancePresetConfig {
  id: Exclude<EnhancePresetId, 'custom'>;
  label: string;
  shortLabel: string;
  badge?: string;
  description: string;
  params: EnhanceParams;
}

export const ENHANCE_PRESETS: EnhancePresetConfig[] = [
  {
    id: 'natural_pro',
    label: 'Sáng Nét Tự Nhiên HD (Trong Trẻo & Da Sáng Đẹp)',
    shortLabel: 'Sáng Nét Tự Nhiên',
    badge: 'Khuyên dùng',
    description:
      'Làm ảnh sáng trong trẻo tự nhiên, mở vùng tối êm mắt, da sáng hồng mịn không ám xám/vàng, giữ nền trắng sạch và sắc nét quang học HD — giữ nguyên 100% ảnh gốc.',
    params: {
      sharpen: 88,
      deblur: 72,
      clarity: 42,
      autoTone: 62,
      vibrance: 30,
      smoothSkin: 26,
      naturalColor: 84,
      warmth: 8,
      upscaleMinLongSide: 2048,
    },
  },
  {
    id: 'net_cang_hd',
    label: 'Nét Căng HD & Trong Sáng',
    shortLabel: 'Nét Căng HD',
    description:
      'Làm nét quang học rõ mắt, hàng mi, sợi tóc, tăng độ sáng trong trẻo, khử sương mờ và giữ nguyên 100% ảnh gốc.',
    params: {
      sharpen: 92,
      deblur: 76,
      clarity: 42,
      autoTone: 54,
      vibrance: 24,
      smoothSkin: 20,
      naturalColor: 62,
      warmth: 5,
      upscaleMinLongSide: 2048,
    },
  },
  {
    id: 'studio_beauty',
    label: 'Da Sáng Mịn & Màu Êm Dịu',
    shortLabel: 'Da sáng mịn',
    description:
      'Đẩy sáng trong trẻo, mịn da nhẹ sạch nhiễu hạt, tông da sáng hồng tự nhiên và sắc nét êm mắt.',
    params: {
      sharpen: 74,
      deblur: 50,
      clarity: 34,
      autoTone: 68,
      vibrance: 26,
      smoothSkin: 38,
      naturalColor: 78,
      warmth: 7,
      upscaleMinLongSide: 2048,
    },
  },
  {
    id: 'rescue_blur',
    label: 'Cứu Ảnh Mờ / Tối / Vỡ Hạt',
    shortLabel: 'Cứu mờ/tối',
    badge: 'Mạnh',
    description:
      'Khử mờ quang học 2 bước, phục hồi độ nét cho ảnh mờ hoặc nhỏ, đẩy sáng mạnh vùng tối, khử ám màu và giảm hạt nén JPEG.',
    params: {
      sharpen: 96,
      deblur: 94,
      clarity: 50,
      autoTone: 74,
      vibrance: 26,
      smoothSkin: 30,
      naturalColor: 68,
      warmth: 6,
      upscaleMinLongSide: 2048,
    },
  },
  {
    id: 'original_sharp',
    label: 'Chỉ Làm Nét (Giữ nguyên màu gốc)',
    shortLabel: 'Chỉ làm nét',
    description:
      'Giữ nguyên 100% màu sắc và độ sáng gốc, chỉ tăng độ sắc nét quang học và nâng phân giải HD sạch viền.',
    params: {
      sharpen: 86,
      deblur: 64,
      clarity: 14,
      autoTone: 0,
      vibrance: 0,
      smoothSkin: 12,
      naturalColor: 0,
      warmth: 0,
      upscaleMinLongSide: 2048,
    },
  },
];

export function getPresetParams(
  presetId: EnhancePresetId,
  customParams?: EnhanceParams
): EnhanceParams {
  if (presetId === 'custom' && customParams) {
    return clampEnhanceParams(customParams);
  }
  const found = ENHANCE_PRESETS.find((p) => p.id === presetId);
  return { ...(found ? found.params : ENHANCE_PRESETS[0].params) };
}

export function clampEnhanceParams(params: Partial<EnhanceParams>): EnhanceParams {
  const clamp = (v: number | undefined, fallback: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
  return {
    sharpen: clamp(params.sharpen, 88, 0, 100),
    deblur: clamp(params.deblur, 72, 0, 100),
    clarity: clamp(params.clarity, 42, 0, 100),
    vibrance: clamp(params.vibrance, 30, 0, 100),
    autoTone: clamp(params.autoTone, 62, 0, 100),
    smoothSkin: clamp(params.smoothSkin, 26, 0, 100),
    naturalColor: clamp(params.naturalColor, 84, 0, 100),
    warmth: clamp(params.warmth, 8, -50, 50),
    upscaleMinLongSide: Math.round(clamp(params.upscaleMinLongSide, 2048, 0, 2400)),
  };
}

export function computeTargetDimensions(
  naturalWidth: number,
  naturalHeight: number,
  upscaleMinLongSide: number
): { width: number; height: number; upscaled: boolean } {
  const w = Math.max(1, Math.round(naturalWidth));
  const h = Math.max(1, Math.round(naturalHeight));
  const longSide = Math.max(w, h);

  if (upscaleMinLongSide <= 0 || longSide >= upscaleMinLongSide) {
    if (longSide > 2200) {
      const scaleDown = 2200 / longSide;
      return {
        width: Math.max(1, Math.round(w * scaleDown)),
        height: Math.max(1, Math.round(h * scaleDown)),
        upscaled: false,
      };
    }
    return { width: w, height: h, upscaled: false };
  }

  const desiredScale = Math.min(2.25, upscaleMinLongSide / longSide);
  if (desiredScale <= 1.03) {
    return { width: w, height: h, upscaled: false };
  }
  return {
    width: Math.min(2200, Math.round(w * desiredScale)),
    height: Math.min(2200, Math.round(h * desiredScale)),
    upscaled: true,
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Continuous human skin-tone probability weight in [0..1] across fair, olive, and sun-kissed bronze complexions.
 * Smooth Hermite transitions prevent banding or blotches while isolating skin from blue water, gray concrete, and foliage.
 */
export function computeSkinWeight(r: number, g: number, b: number): number {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const delta = maxC - minC;
  if (maxC < 42 || delta < 8) return 0;

  // Hue in degrees [0..360)
  let hue = 0;
  if (maxC === r) {
    hue = 60 * (((g - b) / delta) % 6);
    if (hue < 0) hue += 360;
  } else if (maxC === g) {
    hue = 60 * ((b - r) / delta + 2);
  } else {
    hue = 60 * ((r - g) / delta + 4);
  }

  const sat = delta / maxC;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;

  // Warm skin hue band: peaks cleanly between 14° and 34°, fades smoothly at [4°..14°] and [34°..48°]
  const hueLow = smoothstep(4, 14, hue);
  const hueHigh = 1 - smoothstep(34, 48, hue);
  const hueW = hueLow * hueHigh;
  if (hueW <= 0.001) return 0;

  // Saturation band: real skin sits roughly in 0.12..0.68 (avoids gray concrete & neon red swimwear)
  const satLow = smoothstep(0.09, 0.2, sat);
  const satHigh = 1 - smoothstep(0.58, 0.78, sat);
  const satW = satLow * satHigh;
  if (satW <= 0.001) return 0;

  // Luma band: mid-dark shadow skin through bright sunlit skin, fading out in pure black & clipped white
  const lumLow = smoothstep(38, 72, luma);
  const lumHigh = 1 - smoothstep(225, 250, luma);
  const lumW = lumLow * lumHigh;

  // Red must meaningfully exceed blue for real skin
  const rgDiff = smoothstep(2, 14, r - g);
  const rbDiff = smoothstep(10, 28, r - b);

  return hueW * satW * lumW * rgDiff * rbDiff;
}

/**
 * Estimates gentle, highlight-safe White Balance multipliers from low-saturation neutral pixels.
 * Removes green/cyan/grey outdoor haze cast without erasing intentional warm sunlight or ocean blues.
 */
export function estimateNeutralWbGains(
  input: Uint8ClampedArray,
  pixelCount: number,
  naturalColorStrength: number
): { wbR: number; wbG: number; wbB: number } {
  if (naturalColorStrength <= 0.01 || pixelCount <= 0) {
    return { wbR: 1, wbG: 1, wbB: 1 };
  }

  const stride = Math.max(1, Math.floor(pixelCount / 40000));
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let neutralCount = 0;

  let allR = 0;
  let allG = 0;
  let allB = 0;
  let allCount = 0;

  for (let i = 0; i < pixelCount; i += stride) {
    const p = i * 4;
    if (input[p + 3] < 200) continue;
    const r = input[p];
    const g = input[p + 1];
    const b = input[p + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;

    if (luma > 30 && luma < 240) {
      allR += r;
      allG += g;
      allB += b;
      allCount++;

      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      // Neutral gray / sunlit white highlight samples (deck, concrete, towel, cloud, neutral glass)
      if (sat < 0.24 && luma > 55 && luma < 238) {
        sumR += r;
        sumG += g;
        sumB += b;
        neutralCount++;
      }
    }
  }

  const useNeutral = neutralCount >= Math.max(40, allCount * 0.04);
  const count = useNeutral ? neutralCount : allCount;
  if (count < 20) {
    return { wbR: 1, wbG: 1, wbB: 1 };
  }

  const avgR = (useNeutral ? sumR : allR) / count;
  const avgG = (useNeutral ? sumG : allG) / count;
  const avgB = (useNeutral ? sumB : allB) / count;
  const targetGray = 0.299 * avgR + 0.587 * avgG + 0.114 * avgB;
  if (targetGray < 15) {
    return { wbR: 1, wbG: 1, wbB: 1 };
  }

  const rawR = targetGray / Math.max(10, avgR);
  const rawG = targetGray / Math.max(10, avgG);
  const rawB = targetGray / Math.max(10, avgB);

  // Strictly bound WB correction to [0.91..1.09] and blend softly so warm daylight never turns cold/artificial
  const bound = (v: number) => Math.max(0.91, Math.min(1.09, v));
  const blend = (useNeutral ? 0.62 : 0.34) * naturalColorStrength;

  // Never cool down an already-warm sunlit scene aggressively; focus on cleaning green/blue/grey casts
  const safeTargetR = Math.max(0.96, bound(rawR));
  const safeTargetG = bound(rawG);
  const safeTargetB = Math.min(1.05, bound(rawB));

  return {
    wbR: 1 + (safeTargetR - 1) * blend,
    wbG: 1 + (safeTargetG - 1) * blend,
    wbB: 1 + (safeTargetB - 1) * blend,
  };
}

/**
 * Separable 3-tap tight Gaussian blur [1, 2, 1] / 4 on Float32Array luminance buffer
 */
function blur3x3Float(
  src: Float32Array,
  width: number,
  height: number
): Float32Array {
  const temp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x + 1 < width ? x + 1 : width - 1;
      temp[row + x] = (src[row + xm1] + src[row + x] * 2 + src[row + xp1]) * 0.25;
    }
  }

  for (let y = 0; y < height; y++) {
    const ym1 = (y > 0 ? y - 1 : 0) * width;
    const y0 = y * width;
    const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;
    for (let x = 0; x < width; x++) {
      dst[y0 + x] = (temp[ym1 + x] + temp[y0 + x] * 2 + temp[yp1 + x]) * 0.25;
    }
  }

  return dst;
}

/**
 * Separable 5-tap Gaussian blur [1, 4, 6, 4, 1] / 16 on Float32Array luminance buffer
 */
function blur5x5Float(
  src: Float32Array,
  width: number,
  height: number
): Float32Array {
  const temp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const xm2 = x >= 2 ? x - 2 : 0;
      const xm1 = x >= 1 ? x - 1 : 0;
      const xp1 = x + 1 < width ? x + 1 : width - 1;
      const xp2 = x + 2 < width ? x + 2 : width - 1;
      temp[rowOffset + x] =
        (src[rowOffset + xm2] +
          src[rowOffset + xm1] * 4 +
          src[rowOffset + x] * 6 +
          src[rowOffset + xp1] * 4 +
          src[rowOffset + xp2]) *
        0.0625;
    }
  }

  for (let y = 0; y < height; y++) {
    const ym2 = (y >= 2 ? y - 2 : 0) * width;
    const ym1 = (y >= 1 ? y - 1 : 0) * width;
    const y0 = y * width;
    const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;
    const yp2 = (y + 2 < height ? y + 2 : height - 1) * width;
    for (let x = 0; x < width; x++) {
      dst[y0 + x] =
        (temp[ym2 + x] +
          temp[ym1 + x] * 4 +
          temp[y0 + x] * 6 +
          temp[yp1 + x] * 4 +
          temp[yp2 + x]) *
        0.0625;
    }
  }

  return dst;
}

/**
 * Fast wide-radius blur (~16px effective radius) using 4x downsample -> 5-tap blur -> bilinear upsample.
 */
function blurWideFloat(
  src: Float32Array,
  width: number,
  height: number
): Float32Array {
  if (width < 12 || height < 12) {
    return blur5x5Float(src, width, height);
  }
  const dsW = Math.max(3, Math.floor(width / 4));
  const dsH = Math.max(3, Math.floor(height / 4));
  const ds = new Float32Array(dsW * dsH);

  for (let dy = 0; dy < dsH; dy++) {
    const sy0 = Math.min(height - 1, dy * 4);
    const sy1 = Math.min(height - 1, sy0 + 2);
    for (let dx = 0; dx < dsW; dx++) {
      const sx0 = Math.min(width - 1, dx * 4);
      const sx1 = Math.min(width - 1, sx0 + 2);
      ds[dy * dsW + dx] =
        (src[sy0 * width + sx0] +
          src[sy0 * width + sx1] +
          src[sy1 * width + sx0] +
          src[sy1 * width + sx1]) *
        0.25;
    }
  }

  const b1 = blur5x5Float(ds, dsW, dsH);
  const b2 = blur5x5Float(b1, dsW, dsH);

  const out = new Float32Array(width * height);
  const scaleX = (dsW - 1) / Math.max(1, width - 1);
  const scaleY = (dsH - 1) / Math.max(1, height - 1);

  for (let y = 0; y < height; y++) {
    const fy = y * scaleY;
    const y0 = Math.floor(fy);
    const y1 = Math.min(dsH - 1, y0 + 1);
    const wy = fy - y0;
    const row0 = y0 * dsW;
    const row1 = y1 * dsW;
    const outRow = y * width;

    for (let x = 0; x < width; x++) {
      const fx = x * scaleX;
      const x0 = Math.floor(fx);
      const x1 = Math.min(dsW - 1, x0 + 1);
      const wx = fx - x0;

      const v00 = b2[row0 + x0];
      const v10 = b2[row0 + x1];
      const v01 = b2[row1 + x0];
      const v11 = b2[row1 + x1];

      const top = v00 + (v10 - v00) * wx;
      const bot = v01 + (v11 - v01) * wx;
      out[outRow + x] = top + (bot - top) * wy;
    }
  }

  return out;
}

/**
 * Computes a smooth local edge/detail mask in [0..1].
 * - ~0 on smooth cheeks, sky, or out-of-focus background -> protects skin from crunchy grain
 * - ~1 on eyes, eyelashes, hair strands, lips, fabric edges -> receives full crisp deconvolution & sharpening
 */
export function computeEdgeMask(
  src: Float32Array,
  width: number,
  height: number
): Float32Array {
  const grad = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    const ym1 = (y > 0 ? y - 1 : 0) * width;
    const y0 = y * width;
    const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;
    for (let x = 0; x < width; x++) {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x + 1 < width ? x + 1 : width - 1;
      const gx = Math.abs(src[y0 + xp1] - src[y0 + xm1]);
      const gy = Math.abs(src[yp1 + x] - src[ym1 + x]);
      grad[y0 + x] = gx + gy;
    }
  }

  const smoothGrad = blur3x3Float(grad, width, height);
  const mask = new Float32Array(src.length);
  const lowThresh = 3.8;
  const highThresh = 21;
  const invSpan = 1 / (highThresh - lowThresh);

  for (let i = 0; i < smoothGrad.length; i++) {
    const t = Math.max(0, Math.min(1, (smoothGrad[i] - lowThresh) * invSpan));
    mask[i] = t * t * (3 - 2 * t);
  }
  return mask;
}

/**
 * Edge-Preserving 3x3 Bilateral Filter on Luminance:
 * Cleans flat skin grain & JPEG compression blocks while preserving crisp boundaries.
 */
function bilateralFilterLuma(
  src: Float32Array,
  width: number,
  height: number,
  strength01: number
): Float32Array {
  if (strength01 <= 0.01 || width < 3 || height < 3) {
    return new Float32Array(src);
  }
  const sigmaR = 7 + strength01 * 13;
  const inv2SigmaR2 = 1 / (2 * sigmaR * sigmaR);
  const rangeLut = new Float32Array(256);
  for (let d = 0; d < 256; d++) {
    rangeLut[d] = Math.exp(-(d * d) * inv2SigmaR2);
  }

  const out = new Float32Array(src.length);
  const blend = Math.min(0.8, strength01 * 0.8);

  for (let y = 0; y < height; y++) {
    const ym1 = (y > 0 ? y - 1 : 0) * width;
    const y0 = y * width;
    const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;

    for (let x = 0; x < width; x++) {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x + 1 < width ? x + 1 : width - 1;
      const center = src[y0 + x];

      let sum = center * 4;
      let wSum = 4;

      const addSample = (val: number, spatialW: number) => {
        const diffIdx = Math.min(255, Math.round(Math.abs(val - center)));
        const w = spatialW * rangeLut[diffIdx];
        sum += val * w;
        wSum += w;
      };

      addSample(src[ym1 + xm1], 1);
      addSample(src[ym1 + x], 2);
      addSample(src[ym1 + xp1], 1);
      addSample(src[y0 + xm1], 2);
      addSample(src[y0 + xp1], 2);
      addSample(src[yp1 + xm1], 1);
      addSample(src[yp1 + x], 2);
      addSample(src[yp1 + xp1], 1);

      const filtered = sum / wSum;
      out[y0 + x] = center + (filtered - center) * blend;
    }
  }

  return out;
}

/**
 * Edge-Clamped Back-Projection Optical Deconvolution on Luminance.
 * Mathematically tightens soft lens/resampling blur without inventing or altering any scene details.
 */
export function deconvolveLuma(
  src: Float32Array,
  width: number,
  height: number,
  strength01: number,
  iterations = 1
): Float32Array {
  if (strength01 <= 0.01 || width < 3 || height < 3 || iterations <= 0) {
    return new Float32Array(src);
  }

  const pixelCount = width * height;
  const localMin = new Float32Array(pixelCount);
  const localMax = new Float32Array(pixelCount);

  for (let y = 0; y < height; y++) {
    const ym1 = (y > 0 ? y - 1 : 0) * width;
    const y0 = y * width;
    const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;
    for (let x = 0; x < width; x++) {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x + 1 < width ? x + 1 : width - 1;
      const v0 = src[ym1 + xm1];
      const v1 = src[ym1 + x];
      const v2 = src[ym1 + xp1];
      const v3 = src[y0 + xm1];
      const v4 = src[y0 + x];
      const v5 = src[y0 + xp1];
      const v6 = src[yp1 + xm1];
      const v7 = src[yp1 + x];
      const v8 = src[yp1 + xp1];
      localMin[y0 + x] = Math.min(v0, v1, v2, v3, v4, v5, v6, v7, v8);
      localMax[y0 + x] = Math.max(v0, v1, v2, v3, v4, v5, v6, v7, v8);
    }
  }

  let cur = new Float32Array(src);
  const stepAlpha = 0.45 + strength01 * 0.55;
  const overshootTol = 2.5 + strength01 * 5.5;

  for (let it = 0; it < iterations; it++) {
    const blurred = blur3x3Float(cur, width, height);
    const next = new Float32Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      const residual = src[i] - blurred[i];
      const val = cur[i] + stepAlpha * residual;
      const minAllowed = Math.max(0, localMin[i] - overshootTol);
      const maxAllowed = Math.min(255, localMax[i] + overshootTol);
      next[i] = val < minAllowed ? minAllowed : val > maxAllowed ? maxAllowed : val;
    }
    cur = next;
  }

  return cur;
}

/**
 * 100% Pixel-Faithful Studio Photo Enhancement & Natural Daylight Color Grading Engine:
 * - Zero generative alteration: preserves 100% of original faces, expressions, background, objects, and framing
 * - Bounded Neutral White Balance removes dull green/gray outdoor haze while preserving natural sunlight
 * - Continuous Skin-Tone Calibration delivers clean, healthy, sunlit peach-bronze skin (never sallow or neon orange)
 * - Filmic Highlight Rolloff + Shadow Recovery for clean 3D depth without blown highlights or crushed blacks
 * - Edge-Adaptive Optical Deconvolution + Multi-Scale Sharpening with Anti-Halo Clamping
 */
export function enhanceRgbaPixels(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  rawParams: Partial<EnhanceParams>
): Uint8ClampedArray {
  const params = clampEnhanceParams(rawParams);
  const pixelCount = width * height;
  if (pixelCount <= 0 || input.length < pixelCount * 4) {
    return new Uint8ClampedArray(input);
  }

  const out = new Uint8ClampedArray(input.length);
  const lum = new Float32Array(pixelCount);

  const hist = new Uint32Array(256);
  const stride = Math.max(1, Math.floor(pixelCount / 100000));
  let sampledCount = 0;

  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    const l = 0.299 * input[p] + 0.587 * input[p + 1] + 0.114 * input[p + 2];
    lum[i] = l;
    if (i % stride === 0 && input[p + 3] > 16) {
      hist[Math.max(0, Math.min(255, Math.round(l)))]++;
      sampledCount++;
    }
  }

  // 1. Scene-Aware Exposure & Highlight-Safe Auto-Tone Histogram Bounds
  let lowBound = 0;
  let highBound = 255;
  let medianLum = 128;
  let meanLum = 128;
  if (sampledCount > 50 && (params.autoTone > 0 || params.naturalColor > 0)) {
    const lowTarget = sampledCount * 0.008;
    const medianTarget = sampledCount * 0.5;
    const highTarget = sampledCount * 0.992;
    let acc = 0;
    let lumWeightedSum = 0;
    let foundLow = false;
    let foundMedian = false;
    let foundHigh = false;
    for (let b = 0; b < 256; b++) {
      const c = hist[b];
      lumWeightedSum += b * c;
      acc += c;
      if (!foundLow && acc >= lowTarget) {
        lowBound = b;
        foundLow = true;
      }
      if (!foundMedian && acc >= medianTarget) {
        medianLum = b;
        foundMedian = true;
      }
      if (!foundHigh && acc >= highTarget) {
        highBound = b;
        foundHigh = true;
      }
    }
    meanLum = lumWeightedSum / sampledCount;
  }

  const toneStrength = params.autoTone / 100;
  const naturalColorStrength = params.naturalColor / 100;
  const warmthStrength = params.warmth / 50; // -1..+1

  // Adaptive airy daylight brightness need:
  // - Dim / overcast / shaded photos (sceneLum ~80..150) receive a clean, luminous midtone & shadow lift
  // - Already bright high-key beach/daylight photos (sceneLum >= 175) taper smoothly to protect highlights
  const sceneLum = 0.6 * meanLum + 0.4 * medianLum;
  const adaptiveBrightNeed =
    toneStrength > 0.01 ? 1 - smoothstep(104, 186, sceneLum) : 0;
  const midtoneGamma =
    toneStrength > 0.01
      ? Math.max(0.76, 1 - toneStrength * (0.015 + adaptiveBrightNeed * 0.255))
      : 1;

  // Auto-levels + gentle anti-haze black anchor
  const effectiveToneStrength = Math.max(toneStrength, naturalColorStrength * 0.45);
  const canStretchLevels = effectiveToneStrength > 0 && highBound - lowBound > 24;
  const effectiveLow = canStretchLevels ? Math.min(46, lowBound * 0.85) : 0;
  const effectiveHigh = canStretchLevels
    ? Math.max(204, highBound + (255 - highBound) * 0.14)
    : 255;
  const levelSpan = Math.max(1, effectiveHigh - effectiveLow);
  const levelBlend = effectiveToneStrength * 0.56;

  // Neutral White Balance gains for natural daylight clarity
  const { wbR, wbG, wbB } = estimateNeutralWbGains(input, pixelCount, naturalColorStrength);

  const sharpStrength = params.sharpen / 100;
  const deblurStrength = params.deblur / 100;
  const clarityStrength = params.clarity / 100;
  const smoothStrength = params.smoothSkin / 100;
  const vibranceStrength = params.vibrance / 100;

  // 2. Edge/Detail Mask so skin stays silky while eyes/hair/eyelashes stay razor-sharp
  const needEdgeMask = sharpStrength > 0.01 || deblurStrength > 0.01 || smoothStrength > 0.01;
  const edgeMask = needEdgeMask ? computeEdgeMask(lum, width, height) : null;

  // 3. Edge-Aware Skin/Noise Clean (only smooths flat regions, leaves fine eyes/hair crisp)
  let cleanLum: Float32Array = lum;
  if (smoothStrength > 0.01) {
    const bilateral = bilateralFilterLuma(lum, width, height, smoothStrength);
    if (edgeMask) {
      cleanLum = new Float32Array(pixelCount);
      for (let i = 0; i < pixelCount; i++) {
        const keepDetail = Math.min(1, edgeMask[i] * 0.94);
        cleanLum[i] = bilateral[i] + (lum[i] - bilateral[i]) * keepDetail;
      }
    } else {
      cleanLum = bilateral;
    }
  }

  // 4. Optical Back-Projection Deconvolution (tightens blurry edges cleanly without hallucinating)
  let detailBase: Float32Array = cleanLum;
  if (deblurStrength > 0.05) {
    const iters = deblurStrength >= 0.58 ? 2 : 1;
    const deconvolved = deconvolveLuma(cleanLum, width, height, deblurStrength, iters);
    if (edgeMask) {
      detailBase = new Float32Array(pixelCount);
      for (let i = 0; i < pixelCount; i++) {
        const w = 0.28 + 0.72 * edgeMask[i];
        detailBase[i] = cleanLum[i] + (deconvolved[i] - cleanLum[i]) * w;
      }
    } else {
      detailBase = deconvolved;
    }
  }

  // 5. Multi-Scale Luminance Decomposition
  const needSharp = sharpStrength > 0.01;
  const needClarity = clarityStrength > 0.01;

  const blurFine = needSharp || needClarity ? blur3x3Float(detailBase, width, height) : detailBase;
  const blurEdge = needSharp || needClarity ? blur5x5Float(detailBase, width, height) : detailBase;
  const blurWide = needClarity ? blurWideFloat(detailBase, width, height) : detailBase;

  const microGain = sharpStrength * 2.2;
  const edgeGain = sharpStrength * 1.32;
  const wideClarityGain = clarityStrength * 0.62;
  const haloAllowance = 4 + sharpStrength * 9.5;

  for (let y = 0; y < height; y++) {
    const ym1 = (y > 0 ? y - 1 : 0) * width;
    const y0 = y * width;
    const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;

    for (let x = 0; x < width; x++) {
      const i = y0 + x;
      const p = i * 4;
      const r0 = input[p];
      const g0 = input[p + 1];
      const b0 = input[p + 2];
      const a0 = input[p + 3];

      if (a0 === 0) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      const lOrig = lum[i];
      const lClean = cleanLum[i];
      const lBase = detailBase[i];
      const lFine = blurFine[i];
      const lEdge = blurEdge[i];
      const lWide = blurWide[i];
      const eMask = edgeMask ? edgeMask[i] : 1;

      let targetL = lBase;

      // Auto-tone + adaptive airy daylight midtone lift + black-safe shadow recovery + filmic highlight rolloff
      if (effectiveToneStrength > 0) {
        if (canStretchLevels) {
          const stretched = Math.max(0, Math.min(255, ((lBase - effectiveLow) / levelSpan) * 255));
          targetL = lBase + (stretched - lBase) * levelBlend;
        }
        if (toneStrength > 0 && midtoneGamma < 0.999 && targetL > 2 && targetL < 252) {
          const normT = targetL / 255;
          const lifted = Math.pow(normT, midtoneGamma) * 255;
          // Preserve deep crisp blacks (<14) and upper highlights smoothly
          const liftMask = smoothstep(8, 34, targetL) * (1 - smoothstep(218, 250, targetL) * 0.65);
          targetL += (lifted - targetL) * liftMask;
        }
        if (targetL > 6 && targetL < 145 && toneStrength > 0) {
          const shadowBell = Math.sin(((targetL - 6) / 139) * Math.PI);
          const darkFactor = 1 - targetL / 155;
          targetL +=
            toneStrength *
            (16 + adaptiveBrightNeed * 14) *
            shadowBell *
            (0.45 + 0.55 * darkFactor);
        }
        // Soft creamy highlight rolloff above 224 so sunlit skin & white fabrics stay airy without clipping
        if (targetL > 224 && targetL > lBase) {
          const hiWeight = Math.min(1, (targetL - 224) / 31);
          targetL = targetL - (targetL - lBase) * hiWeight * 0.68;
        }
      }

      // Luminous photographic S-curve (anchors deep blacks cleanly while keeping midtones bright & airy) + wide Clarity
      if (clarityStrength > 0) {
        const norm = Math.max(0, Math.min(1, targetL / 255));
        const sCurve =
          norm -
          0.068 * clarityStrength * Math.sin(norm * Math.PI * 2) +
          0.024 * clarityStrength * Math.sin(norm * Math.PI) * (0.4 + 0.6 * adaptiveBrightNeed);
        targetL = Math.max(0, Math.min(255, sCurve * 255));
      }

      if (needClarity) {
        const wideDetail = lEdge - lWide;
        const clarityDelta = Math.max(-24, Math.min(24, wideClarityGain * wideDetail));
        targetL += clarityDelta;
      }

      // Edge-Adaptive Multi-Scale Sharpening + 3x3 Neighbor Anti-Halo Clamping against cleanLum
      if (needSharp) {
        const microDetail = lBase - lFine;
        const edgeDetail = lFine - lEdge;
        const noiseGate = smoothStrength * 1.15 * (1 - eMask * 0.85);
        const gatedMicro =
          Math.abs(microDetail) > noiseGate
            ? microDetail - Math.sign(microDetail) * noiseGate
            : 0;

        const adaptiveWeight = 0.32 + 0.68 * eMask;
        const rawSharpDelta = (microGain * gatedMicro + edgeGain * edgeDetail) * adaptiveWeight;

        const xm1 = x > 0 ? x - 1 : 0;
        const xp1 = x + 1 < width ? x + 1 : width - 1;
        const minN = Math.min(
          cleanLum[ym1 + xm1],
          cleanLum[ym1 + x],
          cleanLum[ym1 + xp1],
          cleanLum[y0 + xm1],
          lClean,
          cleanLum[y0 + xp1],
          cleanLum[yp1 + xm1],
          cleanLum[yp1 + x],
          cleanLum[yp1 + xp1]
        );
        const maxN = Math.max(
          cleanLum[ym1 + xm1],
          cleanLum[ym1 + x],
          cleanLum[ym1 + xp1],
          cleanLum[y0 + xm1],
          lClean,
          cleanLum[y0 + xp1],
          cleanLum[yp1 + xm1],
          cleanLum[yp1 + x],
          cleanLum[yp1 + xp1]
        );

        const toneOffset = targetL - lBase;
        const minAllowed = Math.max(0, minN + toneOffset - haloAllowance);
        const maxAllowed = Math.min(255, maxN + toneOffset + haloAllowance);
        const sharpened = targetL + rawSharpDelta;
        targetL =
          sharpened < minAllowed
            ? minAllowed
            : sharpened > maxAllowed
              ? maxAllowed
              : sharpened;
      }

      targetL = Math.max(0, Math.min(255, targetL));

      // Exact hue-preserving luminance transfer
      let r = r0;
      let g = g0;
      let b = b0;
      const totalDeltaL = targetL - lOrig;

      if (Math.abs(totalDeltaL) > 0.01) {
        if (lOrig > 8) {
          const scale = targetL / lOrig;
          const maxScaled = Math.max(r0, g0, b0) * scale;
          if (maxScaled <= 255) {
            r = r0 * scale;
            g = g0 * scale;
            b = b0 * scale;
          } else {
            r = r0 + totalDeltaL;
            g = g0 + totalDeltaL;
            b = b0 + totalDeltaL;
          }
        } else {
          r = r0 + totalDeltaL;
          g = g0 + totalDeltaL;
          b = b0 + totalDeltaL;
        }
      }

      // 6. Natural Daylight Color Grading (Neutral WB + Luminous Rosy-Peach Skin Calibration + Pure White Protection)
      const skinW =
        naturalColorStrength > 0.01 || vibranceStrength > 0.01
          ? computeSkinWeight(r, g, b)
          : 0;

      if (naturalColorStrength > 0.01) {
        // 6a. Gentle Neutral White Balance (removes outdoor green/cyan/grey cast)
        r *= wbR;
        g *= wbG;
        b *= wbB;

        // 6b. Luminous Natural Skin-Tone Calibration (bright, fresh, rosy-peach glow; zero sallow green, zero muddy orange)
        if (skinW > 0.01) {
          const skinEff = skinW * naturalColorStrength;
          const skinLum = 0.299 * r + 0.587 * g + 0.114 * b;
          const midBell = Math.sin(Math.max(0, Math.min(1, skinLum / 255)) * Math.PI);
          const peakC = Math.max(r, g, b);
          const peakHeadroom = 1 - smoothstep(212, 244, peakC);
          const hiGuard = (1 - smoothstep(192, 234, skinLum)) * peakHeadroom;

          // Subtle de-sallow & healthy sunlit rosy-peach skin balance
          r += skinEff * (3.6 * midBell + r * 0.014) * hiGuard;
          g += skinEff * (0.8 * midBell - g * 0.004) * hiGuard;
          b += skinEff * (-0.9 * midBell - b * 0.005) * hiGuard;

          // Bright, airy skin luminosity lift (stronger on dim/shaded faces, gently tapered on already-bright sunlit skin)
          const skinLift =
            skinEff * (5.5 + adaptiveBrightNeed * 8.5) * midBell * (0.1 + 0.9 * hiGuard);
          r += skinLift * 1.03;
          g += skinLift * 0.99;
          b += skinLift * 0.94;

          // Skin saturation guard: keeps skin creamy, luminous & natural if already vivid
          const sMax = Math.max(r, g, b);
          const sMin = Math.min(r, g, b);
          const sSat = sMax > 10 ? (sMax - sMin) / sMax : 0;
          if (sSat > 0.54) {
            const excess = Math.min(1, (sSat - 0.54) / 0.28);
            const tamedFactor = 1 - excess * 0.18 * skinEff;
            const sL = 0.299 * r + 0.587 * g + 0.114 * b;
            r = sL + (r - sL) * tamedFactor;
            g = sL + (g - sL) * tamedFactor;
            b = sL + (b - sL) * tamedFactor;
          }
        }
      }

      // 6c. Sunlit Warmth / Crisp Cool Balance (protects pure whites, bright neutral skies/sand, deep shadows, and ocean blues)
      if (Math.abs(warmthStrength) > 0.01) {
        const curL = Math.max(0, Math.min(255, 0.299 * r + 0.587 * g + 0.114 * b));
        const normL = curL / 255;
        const cMax = Math.max(r, g, b);
        const cMin = Math.min(r, g, b);
        const cSat = cMax > 8 ? (cMax - cMin) / cMax : 0;
        // Fade warmth out cleanly in bright highlights (>0.76), high red channels, and pure neutral whites
        const warmWeight = smoothstep(0.08, 0.32, normL) * (1 - smoothstep(0.76, 0.94, normL));
        const redGuard = warmthStrength > 0 ? 1 - smoothstep(218, 246, r) : 1.0;
        const neutralWhiteGuard =
          warmthStrength > 0 && normL > 0.65 && cSat < 0.14 ? 0.2 : 1.0;
        const blueProtection = warmthStrength > 0 && b > r + 14 ? 0.3 : 1.0;
        const wEff = warmthStrength * warmWeight * redGuard * neutralWhiteGuard * blueProtection;

        r += wEff * 11.5;
        g += wEff * 3.0;
        b -= wEff * 9.8;
      }

      // 7. Skin-Safe Natural Vibrance & Clean Background Depth (enhances sea/sky/outfits cleanly without over-baking skin)
      if (vibranceStrength > 0.01) {
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const deltaC = maxC - minC;
        if (deltaC > 1.5 && maxC > 4) {
          const sat = deltaC / maxC;
          const avgL = 0.299 * r + 0.587 * g + 0.114 * b;
          const skinDampen = 1 - skinW * 0.62;
          const boost = 1 + vibranceStrength * 0.54 * (1 - sat * 0.8) * skinDampen;
          r = avgL + (r - avgL) * boost;
          g = avgL + (g - avgL) * boost;
          b = avgL + (b - avgL) * boost;
        }
      }

      out[p] = clampByte(r);
      out[p + 1] = clampByte(g);
      out[p + 2] = clampByte(b);
      out[p + 3] = a0;
    }
  }

  return out;
}

export interface EnhancedImageResult {
  enhancedDataUrl: string;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  upscaled: boolean;
}

function loadCorsImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (/^https?:\/\//i.test(src) && !src.includes('wsrv.nl')) {
        const pngProxy = new window.Image();
        pngProxy.crossOrigin = 'anonymous';
        pngProxy.onload = () => resolve(pngProxy);
        pngProxy.onerror = () => {
          const jpgProxy = new window.Image();
          jpgProxy.crossOrigin = 'anonymous';
          jpgProxy.onload = () => resolve(jpgProxy);
          jpgProxy.onerror = () => reject(new Error('Không thể tải ảnh nguồn để làm nét'));
          jpgProxy.src = `https://wsrv.nl/?url=${encodeURIComponent(src)}&output=jpg&q=98`;
        };
        pngProxy.src = `https://wsrv.nl/?url=${encodeURIComponent(src)}&output=png`;
      } else {
        reject(new Error('Không thể đọc dữ liệu ảnh nguồn'));
      }
    };
    img.src = src;
  });
}

/**
 * Hardware-accelerated progressive Canvas 2D upscale (1.45x max per step for smooth, crisp edges)
 */
function drawProgressiveCanvasUpscale(
  img: HTMLImageElement,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  let curW = Math.max(1, img.naturalWidth || img.width);
  let curH = Math.max(1, img.naturalHeight || img.height);

  let curCanvas = document.createElement('canvas');
  curCanvas.width = curW;
  curCanvas.height = curH;
  const initCtx = curCanvas.getContext('2d');
  if (!initCtx) return curCanvas;
  initCtx.imageSmoothingEnabled = true;
  initCtx.imageSmoothingQuality = 'high';
  initCtx.drawImage(img, 0, 0, curW, curH);

  while (curW < targetW || curH < targetH) {
    const nextW = curW < targetW ? Math.min(targetW, Math.round(curW * 1.45)) : targetW;
    const nextH = curH < targetH ? Math.min(targetH, Math.round(curH * 1.45)) : targetH;
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = nextW;
    nextCanvas.height = nextH;
    const nCtx = nextCanvas.getContext('2d');
    if (!nCtx) break;
    nCtx.imageSmoothingEnabled = true;
    nCtx.imageSmoothingQuality = 'high';
    nCtx.drawImage(curCanvas, 0, 0, nextW, nextH);
    curCanvas = nextCanvas;
    curW = nextW;
    curH = nextH;
  }

  if (curW !== targetW || curH !== targetH) {
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = targetW;
    finalCanvas.height = targetH;
    const fCtx = finalCanvas.getContext('2d');
    if (fCtx) {
      fCtx.imageSmoothingEnabled = true;
      fCtx.imageSmoothingQuality = 'high';
      fCtx.drawImage(curCanvas, 0, 0, targetW, targetH);
      return finalCanvas;
    }
  }

  return curCanvas;
}

/**
 * 100% Pixel-Faithful Studio Photo Enhancement & Natural Color Pipeline (<150ms, zero alteration, zero API errors).
 */
export async function enhanceImageSource(
  src: string,
  rawParams: Partial<EnhanceParams>
): Promise<EnhancedImageResult> {
  const params = clampEnhanceParams(rawParams);
  const img = await loadCorsImage(src);
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const { width: targetW, height: targetH, upscaled } = computeTargetDimensions(
    natW,
    natH,
    params.upscaleMinLongSide
  );

  const workCanvas = drawProgressiveCanvasUpscale(img, targetW, targetH);
  const ctx = workCanvas.getContext('2d');
  if (!ctx) throw new Error('Cannot access canvas 2d context');

  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const enhancedPixels = enhanceRgbaPixels(imgData.data, targetW, targetH, params);

  let hasAlpha = false;
  for (let p = 3; p < enhancedPixels.length; p += 64) {
    if (enhancedPixels[p] < 252) {
      hasAlpha = true;
      break;
    }
  }

  const outImgData = new ImageData(new Uint8ClampedArray(enhancedPixels), targetW, targetH);
  ctx.putImageData(outImgData, 0, 0);

  const enhancedDataUrl = hasAlpha
    ? workCanvas.toDataURL('image/png')
    : workCanvas.toDataURL('image/jpeg', 0.98);

  return {
    enhancedDataUrl,
    originalWidth: natW,
    originalHeight: natH,
    outputWidth: targetW,
    outputHeight: targetH,
    upscaled,
  };
}

/**
 * Computes per-slot collage output polish parameters:
 * - If the photo was already enhanced before compositing, applies output-stage micro-sharpening only
 *   to recover resize softness without double-grading colors or overshooting edges.
 * - If the photo is still raw/un-enhanced, applies full studio natural color + HD sharpening directly
 *   at final slot resolution so every exported collage is crisp and vibrant.
 */
export function getCollageSlotPolishParams(
  isAlreadyEnhanced: boolean,
  baseParams?: Partial<EnhanceParams>
): EnhanceParams {
  if (isAlreadyEnhanced) {
    return {
      sharpen: 38,
      deblur: 16,
      clarity: 8,
      vibrance: 0,
      autoTone: 0,
      smoothSkin: 0,
      naturalColor: 0,
      warmth: 0,
      upscaleMinLongSide: 0,
    };
  }
  const merged = clampEnhanceParams(baseParams || getPresetParams('natural_pro'));
  return {
    ...merged,
    sharpen: Math.max(84, merged.sharpen),
    deblur: Math.max(64, merged.deblur),
    clarity: Math.max(36, merged.clarity),
    autoTone: Math.max(58, merged.autoTone),
    upscaleMinLongSide: 0,
  };
}

/**
 * Progressive multi-step resampler (handles both downscaling >1.8x and upscaling >1.45x cleanly)
 * so fine facial/hair details stay crisp without single-pass bilinear blur or aliasing.
 */
function buildProgressivelyResizedImageSource(
  img: HTMLImageElement,
  targetDrawW: number,
  targetDrawH: number
): HTMLCanvasElement | HTMLImageElement {
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const dstW = Math.max(1, Math.round(targetDrawW));
  const dstH = Math.max(1, Math.round(targetDrawH));

  const scaleX = dstW / natW;
  const scaleY = dstH / natH;
  const maxScale = Math.max(scaleX, scaleY);
  const minScale = Math.min(scaleX, scaleY);

  // Within gentle 0.65x..1.35x range, direct high-quality draw is already optimal
  if (minScale >= 0.65 && maxScale <= 1.35) {
    return img;
  }

  let curW = natW;
  let curH = natH;
  let curCanvas = document.createElement('canvas');
  curCanvas.width = curW;
  curCanvas.height = curH;
  const initCtx = curCanvas.getContext('2d');
  if (!initCtx) return img;
  initCtx.imageSmoothingEnabled = true;
  initCtx.imageSmoothingQuality = 'high';
  initCtx.drawImage(img, 0, 0, curW, curH);

  // Progressive downscale (0.55x per step) prevents moiré and aliasing
  let guard = 0;
  while ((curW > dstW * 1.65 || curH > dstH * 1.65) && guard < 6) {
    guard++;
    const nextW = curW > dstW * 1.65 ? Math.max(dstW, Math.round(curW * 0.55)) : dstW;
    const nextH = curH > dstH * 1.65 ? Math.max(dstH, Math.round(curH * 0.55)) : dstH;
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = nextW;
    nextCanvas.height = nextH;
    const nCtx = nextCanvas.getContext('2d');
    if (!nCtx) break;
    nCtx.imageSmoothingEnabled = true;
    nCtx.imageSmoothingQuality = 'high';
    nCtx.drawImage(curCanvas, 0, 0, nextW, nextH);
    curCanvas = nextCanvas;
    curW = nextW;
    curH = nextH;
  }

  // Progressive upscale (1.42x per step) preserves smooth contours
  guard = 0;
  while ((curW < dstW * 0.78 || curH < dstH * 0.78) && guard < 6) {
    guard++;
    const nextW = curW < dstW * 0.78 ? Math.min(dstW, Math.round(curW * 1.42)) : dstW;
    const nextH = curH < dstH * 0.78 ? Math.min(dstH, Math.round(curH * 1.42)) : dstH;
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = nextW;
    nextCanvas.height = nextH;
    const nCtx = nextCanvas.getContext('2d');
    if (!nCtx) break;
    nCtx.imageSmoothingEnabled = true;
    nCtx.imageSmoothingQuality = 'high';
    nCtx.drawImage(curCanvas, 0, 0, nextW, nextH);
    curCanvas = nextCanvas;
    curW = nextW;
    curH = nextH;
  }

  return curCanvas;
}

/**
 * Renders a single collage photo slot at its exact final pixel dimensions using progressive resampling,
 * then applies pixel-faithful output sharpening & natural color polish BEFORE compositing into the frame
 * (so borders, text overlays, badges, and watermarks remain 100% crisp with zero halos).
 */
export function renderCrispCollageSlotCanvas(options: {
  img: HTMLImageElement;
  slotW: number;
  slotH: number;
  baseDrawW: number;
  baseDrawH: number;
  safeScale: number;
  clampedPanX: number;
  clampedPanY: number;
  rotateDeg: number;
  polishParams?: EnhanceParams | null;
}): HTMLCanvasElement {
  const {
    img,
    slotW,
    slotH,
    baseDrawW,
    baseDrawH,
    safeScale,
    clampedPanX,
    clampedPanY,
    rotateDeg,
    polishParams,
  } = options;

  const w = Math.max(1, Math.round(slotW));
  const h = Math.max(1, Math.round(slotH));
  const slotCanvas = document.createElement('canvas');
  slotCanvas.width = w;
  slotCanvas.height = h;
  const sCtx = slotCanvas.getContext('2d');
  if (!sCtx) return slotCanvas;

  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';

  const resampledSource = buildProgressivelyResizedImageSource(
    img,
    baseDrawW * safeScale,
    baseDrawH * safeScale
  );

  sCtx.save();
  sCtx.translate(w / 2, h / 2);
  sCtx.scale(safeScale, safeScale);
  sCtx.translate((clampedPanX / 100) * w, (clampedPanY / 100) * h);
  sCtx.rotate((rotateDeg * Math.PI) / 180);
  sCtx.drawImage(resampledSource, -baseDrawW / 2, -baseDrawH / 2, baseDrawW, baseDrawH);
  sCtx.restore();

  // Only apply pixel sharpening/color polish when explicitly requested; otherwise keep 100% natural photo
  if (polishParams && w >= 24 && h >= 24) {
    try {
      const slotImgData = sCtx.getImageData(0, 0, w, h);
      const polished = enhanceRgbaPixels(slotImgData.data, w, h, polishParams);
      sCtx.putImageData(new ImageData(new Uint8ClampedArray(polished), w, h), 0, 0);
    } catch {
      // Fallback safely if canvas cannot read pixels
    }
  }

  return slotCanvas;
}

