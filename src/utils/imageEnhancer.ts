export type EnhancePresetId =
  | 'ai_restore_pro'
  | 'ai_restore_fast'
  | 'studio_beauty'
  | 'rescue_blur'
  | 'custom';

export type EnhanceEngineType = 'ai' | 'local';

export interface EnhanceParams {
  sharpen: number; // 0..100
  clarity: number; // 0..100 (wide-radius micro-contrast & anti-haze)
  vibrance: number; // 0..100 (skin-safe natural color pop)
  autoTone: number; // 0..100 (auto levels + shadow recovery)
  smoothSkin: number; // 0..100 (edge-preserving bilateral denoise & skin clean)
  upscaleMinLongSide: number; // 0 (keep size) or e.g. 1600..2400
}

export interface EnhancePresetConfig {
  id: Exclude<EnhancePresetId, 'custom'>;
  engine: EnhanceEngineType;
  label: string;
  shortLabel: string;
  badge?: string;
  description: string;
  params: EnhanceParams;
}

export const ENHANCE_PRESETS: EnhancePresetConfig[] = [
  {
    id: 'ai_restore_pro',
    engine: 'ai',
    label: 'AI Phục Chế 2K (Đẹp & Nét nhất)',
    shortLabel: 'AI Phục Chế 2K',
    badge: 'Khuyên dùng',
    description:
      'Phục chế ảnh gốc bằng AI 2K: tái tạo rõ từng sợi tóc, ánh mắt, làn da tự nhiên, xóa mờ/nhiễu và giữ nguyên 100% khuôn mặt gốc.',
    params: {
      sharpen: 90,
      clarity: 45,
      vibrance: 24,
      autoTone: 50,
      smoothSkin: 22,
      upscaleMinLongSide: 2048,
    },
  },
  {
    id: 'ai_restore_fast',
    engine: 'ai',
    label: 'AI Phục Chế Nhanh HD',
    shortLabel: 'AI Nhanh',
    badge: 'Nhanh',
    description:
      'Phục chế & khử mờ ảnh gốc tốc độ cao bằng AI: làm nét mặt, mắt, tóc và làm trong màu ảnh chỉ trong vài giây.',
    params: {
      sharpen: 82,
      clarity: 38,
      vibrance: 20,
      autoTone: 44,
      smoothSkin: 20,
      upscaleMinLongSide: 1800,
    },
  },
  {
    id: 'studio_beauty',
    engine: 'local',
    label: 'Nét Studio (Tại máy - Tức thì)',
    shortLabel: 'Studio nhanh',
    description:
      'Xử lý tức thì ngay trên máy không tốn API: tăng nét sạch, cân sáng, trong ảnh và mịn da nhẹ tự nhiên.',
    params: {
      sharpen: 76,
      clarity: 34,
      vibrance: 22,
      autoTone: 45,
      smoothSkin: 24,
      upscaleMinLongSide: 1600,
    },
  },
  {
    id: 'rescue_blur',
    engine: 'local',
    label: 'Cứu Ảnh Mờ / Tối (Tại máy)',
    shortLabel: 'Cứu mờ nhanh',
    description:
      'Xử lý tức thì tại máy cho ảnh thiếu sáng hoặc mờ nhẹ: đẩy sáng vùng tối, khử nhiễu hạt và tăng độ nổi khối.',
    params: {
      sharpen: 94,
      clarity: 48,
      vibrance: 26,
      autoTone: 68,
      smoothSkin: 32,
      upscaleMinLongSide: 1800,
    },
  },
];

export function isAiEnhancePreset(presetId: EnhancePresetId): presetId is 'ai_restore_pro' | 'ai_restore_fast' {
  return presetId === 'ai_restore_pro' || presetId === 'ai_restore_fast';
}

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

export function clampEnhanceParams(params: EnhanceParams): EnhanceParams {
  const clamp = (v: number, min: number, max: number) =>
    Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
  return {
    sharpen: clamp(params.sharpen, 0, 100),
    clarity: clamp(params.clarity, 0, 100),
    vibrance: clamp(params.vibrance, 0, 100),
    autoTone: clamp(params.autoTone, 0, 100),
    smoothSkin: clamp(params.smoothSkin, 0, 100),
    upscaleMinLongSide: clamp(Math.round(params.upscaleMinLongSide), 0, 2400),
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
 * Edge-Preserving 3x3 Bilateral Filter on Luminance:
 * Smooths flat skin grain & JPEG noise while keeping eyelashes, hair, and eyes crisp.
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
  const sigmaR = 8 + strength01 * 14;
  const inv2SigmaR2 = 1 / (2 * sigmaR * sigmaR);
  const rangeLut = new Float32Array(256);
  for (let d = 0; d < 256; d++) {
    rangeLut[d] = Math.exp(-(d * d) * inv2SigmaR2);
  }

  const out = new Float32Array(src.length);
  const blend = Math.min(0.75, strength01 * 0.75);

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
 * Edge-Clamped Back-Projection Deconvolution on Luminance.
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
  const stepAlpha = 0.4 + strength01 * 0.45;
  const overshootTol = 2 + strength01 * 4;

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
 * Fast, Natural Studio Local Pixel Enhancement Engine:
 * - Edge-Preserving Bilateral Skin/Noise Clean
 * - Natural Multi-Scale Luminance Sharpening (clean micro-detail without harsh JPEG crunch)
 * - 3x3 Neighbor Anti-Halo Overshoot Clamping
 * - Wide-Radius Local Clarity & Anti-Haze
 * - Auto-Levels + Shadow Recovery + Skin-Safe Vibrance
 */
export function enhanceRgbaPixels(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  rawParams: EnhanceParams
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

  // 1. Auto-Tone Histogram Bounds
  let lowBound = 0;
  let highBound = 255;
  if (sampledCount > 50 && params.autoTone > 0) {
    const lowTarget = sampledCount * 0.006;
    const highTarget = sampledCount * 0.994;
    let acc = 0;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= lowTarget) {
        lowBound = b;
        break;
      }
    }
    acc = 0;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= highTarget) {
        highBound = b;
        break;
      }
    }
  }

  const toneStrength = params.autoTone / 100;
  const canStretchLevels = toneStrength > 0 && highBound - lowBound > 24;
  const effectiveLow = canStretchLevels ? Math.min(50, lowBound * 0.88) : 0;
  const effectiveHigh = canStretchLevels
    ? Math.max(204, highBound + (255 - highBound) * 0.14)
    : 255;
  const levelSpan = Math.max(1, effectiveHigh - effectiveLow);
  const levelBlend = toneStrength * 0.68;

  const sharpStrength = params.sharpen / 100;
  const clarityStrength = params.clarity / 100;
  const smoothStrength = params.smoothSkin / 100;
  const vibranceStrength = params.vibrance / 100;

  // 2. Bilateral Skin/Noise Clean first
  const cleanLum =
    smoothStrength > 0.01 ? bilateralFilterLuma(lum, width, height, smoothStrength) : lum;

  // 3. Multi-Scale Decomposition
  const needSharp = sharpStrength > 0.01;
  const needClarity = clarityStrength > 0.01;

  const blurFine = needSharp || needClarity ? blur3x3Float(cleanLum, width, height) : cleanLum;
  const blurEdge = needSharp || needClarity ? blur5x5Float(cleanLum, width, height) : cleanLum;
  const blurWide = needClarity ? blurWideFloat(cleanLum, width, height) : cleanLum;

  // Refined natural studio sharpening (crisp without crunchy skin halos)
  const microGain = sharpStrength * 1.65;
  const edgeGain = sharpStrength * 1.15;
  const wideClarityGain = clarityStrength * 0.65;
  const haloAllowance = 4 + sharpStrength * 12;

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
      const lFine = blurFine[i];
      const lEdge = blurEdge[i];
      const lWide = blurWide[i];

      let targetL = lClean;
      if (toneStrength > 0) {
        if (canStretchLevels) {
          const stretched = Math.max(0, Math.min(255, ((lClean - effectiveLow) / levelSpan) * 255));
          targetL = lClean + (stretched - lClean) * levelBlend;
        }
        if (targetL < 115) {
          const shadowWeight = 1 - targetL / 115;
          targetL += toneStrength * 14 * shadowWeight * (targetL / 115 + 0.22);
        }
      }

      if (clarityStrength > 0) {
        const norm = targetL / 255;
        const sCurve = norm - 0.13 * clarityStrength * Math.sin(norm * Math.PI * 2);
        targetL = Math.max(0, Math.min(255, sCurve * 255));
      }

      if (needClarity) {
        const wideDetail = lEdge - lWide;
        const clarityDelta = Math.max(-30, Math.min(30, wideClarityGain * wideDetail));
        targetL += clarityDelta;
      }

      if (needSharp) {
        const microDetail = lClean - lFine;
        const edgeDetail = lFine - lEdge;
        const noiseGate = smoothStrength * 1.1;
        const gatedMicro =
          Math.abs(microDetail) > noiseGate
            ? microDetail - Math.sign(microDetail) * noiseGate
            : 0;

        const rawSharpDelta = microGain * gatedMicro + edgeGain * edgeDetail;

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

        const toneOffset = targetL - lClean;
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

      let r = r0;
      let g = g0;
      let b = b0;
      const totalDeltaL = targetL - lOrig;

      if (Math.abs(totalDeltaL) > 0.01) {
        if (lOrig > 6) {
          const scale = targetL / lOrig;
          r = r0 * scale;
          g = g0 * scale;
          b = b0 * scale;
        } else {
          r = r0 + totalDeltaL;
          g = g0 + totalDeltaL;
          b = b0 + totalDeltaL;
        }
      }

      if (vibranceStrength > 0) {
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const deltaC = maxC - minC;
        if (deltaC > 1.5 && maxC > 4) {
          const sat = deltaC / maxC;
          const avgL = 0.299 * r + 0.587 * g + 0.114 * b;
          const isWarmSkin = r > g && g > b && r - b < 110;
          const skinDampen = isWarmSkin ? 0.6 : 1.0;
          const boost = 1 + vibranceStrength * 0.55 * (1 - sat * 0.85) * skinDampen;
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
  engine: EnhanceEngineType;
  modelUsed?: string;
}

function loadCorsImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (!src.startsWith('data:') && !src.startsWith('blob:') && !src.includes('wsrv.nl')) {
        const proxyImg = new window.Image();
        proxyImg.crossOrigin = 'anonymous';
        proxyImg.onload = () => resolve(proxyImg);
        proxyImg.onerror = () =>
          reject(new Error('Không thể đọc dữ liệu pixel của ảnh (CORS).'));
        proxyImg.src = `https://wsrv.nl/?url=${encodeURIComponent(src)}&output=png`;
      } else {
        reject(new Error('Không thể tải ảnh để làm nét.'));
      }
    };
    img.src = src;
  });
}

function loadImageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () =>
      resolve({
        width: Math.max(1, img.naturalWidth || img.width || 1),
        height: Math.max(1, img.naturalHeight || img.height || 1),
      });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = src;
  });
}

function drawProgressiveCanvasUpscale(
  img: HTMLImageElement,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);

  let currentCanvas: HTMLCanvasElement | null = null;
  let curW = natW;
  let curH = natH;

  if (targetW > curW * 1.45) {
    const midW = Math.round((curW + targetW) * 0.52);
    const midH = Math.round((curH + targetH) * 0.52);
    const stepCanvas = document.createElement('canvas');
    stepCanvas.width = midW;
    stepCanvas.height = midH;
    const sCtx = stepCanvas.getContext('2d');
    if (sCtx) {
      sCtx.imageSmoothingEnabled = true;
      sCtx.imageSmoothingQuality = 'high';
      sCtx.drawImage(img, 0, 0, midW, midH);
      currentCanvas = stepCanvas;
      curW = midW;
      curH = midH;
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh 2D Canvas.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (currentCanvas) {
    ctx.drawImage(currentCanvas, 0, 0, curW, curH, 0, 0, targetW, targetH);
  } else {
    ctx.drawImage(img, 0, 0, targetW, targetH);
  }
  return outCanvas;
}

/**
 * Prepares a compact upload data URL (max 1536px long side, JPEG q=0.92) for local/blob files
 * before calling /api/restore-photo so uploads are fast and well within request limits.
 */
async function prepareCompactDataUrlForAi(
  src: string
): Promise<{ imageDataUrl: string; width: number; height: number }> {
  const img = await loadCorsImage(src);
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const longSide = Math.max(natW, natH);
  const maxSendSide = 1536;
  const scale = longSide > maxSendSide ? maxSendSide / longSide : 1;
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không thể khởi tạo 2D Canvas để gửi ảnh lên AI.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  return {
    imageDataUrl: canvas.toDataURL('image/jpeg', 0.92),
    width: natW,
    height: natH,
  };
}

export function computeCenterCropForAspect(
  outW: number,
  outH: number,
  origW: number,
  origH: number
): { sx: number; sy: number; sw: number; sh: number; needsCrop: boolean } {
  if (origW <= 0 || origH <= 0 || outW <= 0 || outH <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(1, outW), sh: Math.max(1, outH), needsCrop: false };
  }
  const origAspect = origW / origH;
  const outAspect = outW / outH;
  if (Math.abs(origAspect - outAspect) / origAspect <= 0.012) {
    return { sx: 0, sy: 0, sw: outW, sh: outH, needsCrop: false };
  }
  if (outAspect < origAspect) {
    const sw = outW;
    const sh = Math.max(1, Math.min(outH, Math.round(outW / origAspect)));
    const sy = Math.floor((outH - sh) / 2);
    return { sx: 0, sy, sw, sh, needsCrop: true };
  } else {
    const sh = outH;
    const sw = Math.max(1, Math.min(outW, Math.round(outH * origAspect)));
    const sx = Math.floor((outW - sw) / 2);
    return { sx, sy: 0, sw, sh, needsCrop: true };
  }
}

async function alignRestoredToOriginalAspect(
  restoredDataUrl: string,
  origW: number,
  origH: number
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadCorsImage(restoredDataUrl);
  const outW = Math.max(1, img.naturalWidth || img.width);
  const outH = Math.max(1, img.naturalHeight || img.height);
  const crop = computeCenterCropForAspect(outW, outH, origW, origH);
  if (!crop.needsCrop) {
    return { dataUrl: restoredDataUrl, width: outW, height: outH };
  }
  const canvas = document.createElement('canvas');
  canvas.width = crop.sw;
  canvas.height = crop.sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: restoredDataUrl, width: outW, height: outH };
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.sw, crop.sh);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.96),
    width: crop.sw,
    height: crop.sh,
  };
}

/**
 * Real AI Photo Restoration via server-side /api/restore-photo (Gemini Nano Banana 2.1 2K / 3.1 Flash Lite Image).
 * Restores eyes, eyelashes, hair strands, natural skin texture, clothing & studio lighting while locking identity & framing.
 */
export async function restoreImageWithAi(
  src: string,
  mode: 'ai_restore_pro' | 'ai_restore_fast' = 'ai_restore_pro'
): Promise<EnhancedImageResult> {
  const isRemoteHttp = /^https?:\/\//i.test(src);
  let payload: Record<string, any> = { mode };
  let origW = 0;
  let origH = 0;

  if (isRemoteHttp) {
    const dims = await loadImageDimensions(src);
    origW = dims.width;
    origH = dims.height;
    payload.imageUrl = src;
    if (origW > 0 && origH > 0) {
      payload.naturalWidth = origW;
      payload.naturalHeight = origH;
    }
  } else {
    const prepared = await prepareCompactDataUrlForAi(src);
    origW = prepared.width;
    origH = prepared.height;
    payload.imageDataUrl = prepared.imageDataUrl;
    payload.naturalWidth = origW;
    payload.naturalHeight = origH;
  }

  const response = await fetch('/api/restore-photo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.ok || !data?.restoredDataUrl) {
    throw new Error(data?.error || `Lỗi AI phục chế ảnh (HTTP ${response.status}).`);
  }

  const aligned = await alignRestoredToOriginalAspect(data.restoredDataUrl, origW, origH);
  const finalOutW = aligned.width || origW;
  const finalOutH = aligned.height || origH;

  return {
    enhancedDataUrl: aligned.dataUrl,
    originalWidth: origW || finalOutW,
    originalHeight: origH || finalOutH,
    outputWidth: finalOutW,
    outputHeight: finalOutH,
    upscaled: finalOutW > origW || finalOutH > origH,
    engine: 'ai',
    modelUsed: data.model,
  };
}

/**
 * Fast Browser-Local Studio Enhancement Pipeline (<120ms, zero API cost).
 */
export async function enhanceImageSource(
  src: string,
  rawParams: EnhanceParams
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
    : workCanvas.toDataURL('image/jpeg', 0.96);

  return {
    enhancedDataUrl,
    originalWidth: natW,
    originalHeight: natH,
    outputWidth: targetW,
    outputHeight: targetH,
    upscaled,
    engine: 'local',
  };
}

/**
 * Unified dispatcher: routes AI presets to /api/restore-photo and local/custom presets to fast local Studio engine.
 */
export async function enhanceOrRestoreImage(
  src: string,
  presetId: EnhancePresetId,
  params: EnhanceParams
): Promise<EnhancedImageResult> {
  if (isAiEnhancePreset(presetId)) {
    return restoreImageWithAi(src, presetId);
  }
  return enhanceImageSource(src, params);
}
