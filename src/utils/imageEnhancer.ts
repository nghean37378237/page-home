export type EnhancePresetId =
  | 'natural_sharp'
  | 'studio_beauty'
  | 'ultra_crisp'
  | 'rescue_blur'
  | 'custom';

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
  label: string;
  shortLabel: string;
  description: string;
  params: EnhanceParams;
}

export const ENHANCE_PRESETS: EnhancePresetConfig[] = [
  {
    id: 'natural_sharp',
    label: 'Nét Tự Nhiên',
    shortLabel: 'Nét tự nhiên',
    description:
      'Tăng độ sắc nét chi tiết (mắt, tóc, viền) bằng giải mờ & Catmull-Rom HD mà giữ nguyên màu gốc.',
    params: {
      sharpen: 66,
      clarity: 26,
      vibrance: 14,
      autoTone: 26,
      smoothSkin: 14,
      upscaleMinLongSide: 1600,
    },
  },
  {
    id: 'studio_beauty',
    label: 'Siêu Nét & Đẹp Studio',
    shortLabel: 'Siêu nét Studio',
    description:
      'Cân bằng hoàn hảo: Phóng nét Catmull-Rom HD, làm trong ảnh, cân sáng & mịn da nhẹ chuẩn tạp chí.',
    params: {
      sharpen: 86,
      clarity: 42,
      vibrance: 26,
      autoTone: 48,
      smoothSkin: 20,
      upscaleMinLongSide: 1800,
    },
  },
  {
    id: 'ultra_crisp',
    label: 'Nét Căng 4K (Khuyên dùng)',
    shortLabel: 'Nét Căng ⚡',
    description:
      'Khuyên dùng để ảnh nét căng tối đa: Khử mờ đa tầng (Deconvolution), xóa sương mù, sắc nét mắt/tóc/chữ chuẩn 2K.',
    params: {
      sharpen: 100,
      clarity: 60,
      vibrance: 24,
      autoTone: 55,
      smoothSkin: 16,
      upscaleMinLongSide: 2048,
    },
  },
  {
    id: 'rescue_blur',
    label: 'Cứu Ảnh Mờ / Tối',
    shortLabel: 'Cứu ảnh mờ',
    description:
      'Phục hồi ảnh mờ, tối hoặc bị nén khi tải từ web/MXH: tái tạo viền nét sâu, kéo sáng vùng tối và giảm nhiễu.',
    params: {
      sharpen: 100,
      clarity: 55,
      vibrance: 28,
      autoTone: 76,
      smoothSkin: 30,
      upscaleMinLongSide: 2200,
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
  return { ...(found ? found.params : ENHANCE_PRESETS[2].params) };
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
    // Cap huge 6K+ uploads to 2400px long side for crispness + speed
    if (longSide > 2400) {
      const scaleDown = 2400 / longSide;
      return {
        width: Math.max(1, Math.round(w * scaleDown)),
        height: Math.max(1, Math.round(h * scaleDown)),
        upscaled: false,
      };
    }
    return { width: w, height: h, upscaled: false };
  }

  // Cap upscale factor at 2.5x to avoid magnifying extreme low-res artifacts
  const desiredScale = Math.min(2.5, upscaleMinLongSide / longSide);
  if (desiredScale <= 1.03) {
    return { width: w, height: h, upscaled: false };
  }
  return {
    width: Math.min(2400, Math.round(w * desiredScale)),
    height: Math.min(2400, Math.round(h * desiredScale)),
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
 * Fast wide-radius blur (~16px effective radius) using 4x downsample -> 2x 5-tap blur -> bilinear upsample.
 * Powers DSLR-grade 3D Clarity & Anti-Haze ("Trong veo") in < 5ms.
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
 * Smooths JPEG artifacts & flat skin grain while keeping eyelashes, hair, and eyes 100% sharp.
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
  const sigmaR = 7 + strength01 * 15;
  const inv2SigmaR2 = 1 / (2 * sigmaR * sigmaR);
  const rangeLut = new Float32Array(256);
  for (let d = 0; d < 256; d++) {
    rangeLut[d] = Math.exp(-(d * d) * inv2SigmaR2);
  }

  const out = new Float32Array(src.length);
  const blend = Math.min(0.85, strength01 * 0.85);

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

      // 8 neighbors with spatial weights [1,2,1; 2,4,2; 1,2,1]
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
 * Iterative Edge-Clamped Back-Projection Deconvolution on Luminance:
 * Reverses lens/resampling/JPEG softness by pulling blurred edge slopes tight toward crisp edges
 * while clamping inside local 3x3 neighbor bounds to avoid harsh ringing halos.
 */
export function deconvolveLuma(
  src: Float32Array,
  width: number,
  height: number,
  strength01: number,
  iterations = 2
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
  // Keep native deconvolution tightly within local neighborhood to prevent double-ringing before Catmull-Rom upscale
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
 * Pure-JS Crisp Catmull-Rom Bicubic Resampler (a = -0.65, Photoshop "Bicubic Sharper" curve).
 * Unlike browser bilinear canvas scaling, negative cubic lobes actively preserve crisp edges
 * when enlarging photos to HD/2K.
 */
export function resampleBicubicCatmullRom(
  input: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) {
    return new Uint8ClampedArray(0);
  }
  if (srcW === dstW && srcH === dstH) {
    return new Uint8ClampedArray(input);
  }

  const a = -0.65; // Crisp bicubic spline coefficient
  const cubicWeight = (x: number): number => {
    const ax = x < 0 ? -x : x;
    if (ax < 1) {
      return ((a + 2) * ax - (a + 3)) * ax * ax + 1;
    }
    if (ax < 2) {
      return ((a * ax - 5 * a) * ax + 8 * a) * ax - 4 * a;
    }
    return 0;
  };

  // Precompute horizontal tap indices and normalized weights
  const xIndices = new Int32Array(dstW * 4);
  const xWeights = new Float32Array(dstW * 4);
  const scaleX = srcW / dstW;

  for (let dx = 0; dx < dstW; dx++) {
    const sx = (dx + 0.5) * scaleX - 0.5;
    const base = Math.floor(sx);
    let wSum = 0;
    for (let k = 0; k < 4; k++) {
      const tap = base + k - 1;
      const clampedTap = tap < 0 ? 0 : tap >= srcW ? srcW - 1 : tap;
      const w = cubicWeight(sx - tap);
      xIndices[dx * 4 + k] = clampedTap;
      xWeights[dx * 4 + k] = w;
      wSum += w;
    }
    if (Math.abs(wSum) > 1e-6) {
      const inv = 1 / wSum;
      xWeights[dx * 4] *= inv;
      xWeights[dx * 4 + 1] *= inv;
      xWeights[dx * 4 + 2] *= inv;
      xWeights[dx * 4 + 3] *= inv;
    }
  }

  // Horizontal pass -> Float32 buffer (dstW x srcH x 4)
  const temp = new Float32Array(dstW * srcH * 4);
  for (let sy = 0; sy < srcH; sy++) {
    const srcRow = sy * srcW * 4;
    const dstRow = sy * dstW * 4;
    for (let dx = 0; dx < dstW; dx++) {
      const kOff = dx * 4;
      const i0 = srcRow + xIndices[kOff] * 4;
      const i1 = srcRow + xIndices[kOff + 1] * 4;
      const i2 = srcRow + xIndices[kOff + 2] * 4;
      const i3 = srcRow + xIndices[kOff + 3] * 4;

      const w0 = xWeights[kOff];
      const w1 = xWeights[kOff + 1];
      const w2 = xWeights[kOff + 2];
      const w3 = xWeights[kOff + 3];

      const outIdx = dstRow + dx * 4;
      temp[outIdx] = input[i0] * w0 + input[i1] * w1 + input[i2] * w2 + input[i3] * w3;
      temp[outIdx + 1] =
        input[i0 + 1] * w0 + input[i1 + 1] * w1 + input[i2 + 1] * w2 + input[i3 + 1] * w3;
      temp[outIdx + 2] =
        input[i0 + 2] * w0 + input[i1 + 2] * w1 + input[i2 + 2] * w2 + input[i3 + 2] * w3;
      temp[outIdx + 3] =
        input[i0 + 3] * w0 + input[i1 + 3] * w1 + input[i2 + 3] * w2 + input[i3 + 3] * w3;
    }
  }

  // Precompute vertical tap indices and normalized weights
  const yIndices = new Int32Array(dstH * 4);
  const yWeights = new Float32Array(dstH * 4);
  const scaleY = srcH / dstH;

  for (let dy = 0; dy < dstH; dy++) {
    const sy = (dy + 0.5) * scaleY - 0.5;
    const base = Math.floor(sy);
    let wSum = 0;
    for (let k = 0; k < 4; k++) {
      const tap = base + k - 1;
      const clampedTap = tap < 0 ? 0 : tap >= srcH ? srcH - 1 : tap;
      const w = cubicWeight(sy - tap);
      yIndices[dy * 4 + k] = clampedTap;
      yWeights[dy * 4 + k] = w;
      wSum += w;
    }
    if (Math.abs(wSum) > 1e-6) {
      const inv = 1 / wSum;
      yWeights[dy * 4] *= inv;
      yWeights[dy * 4 + 1] *= inv;
      yWeights[dy * 4 + 2] *= inv;
      yWeights[dy * 4 + 3] *= inv;
    }
  }

  // Vertical pass -> Uint8ClampedArray (dstW x dstH x 4)
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const rowStride = dstW * 4;
  for (let dy = 0; dy < dstH; dy++) {
    const kOff = dy * 4;
    const r0 = yIndices[kOff] * rowStride;
    const r1 = yIndices[kOff + 1] * rowStride;
    const r2 = yIndices[kOff + 2] * rowStride;
    const r3 = yIndices[kOff + 3] * rowStride;

    const w0 = yWeights[kOff];
    const w1 = yWeights[kOff + 1];
    const w2 = yWeights[kOff + 2];
    const w3 = yWeights[kOff + 3];

    const outRow = dy * rowStride;
    for (let dx = 0; dx < dstW; dx++) {
      const col = dx * 4;
      const p0 = r0 + col;
      const p1 = r1 + col;
      const p2 = r2 + col;
      const p3 = r3 + col;
      const o = outRow + col;

      out[o] = clampByte(temp[p0] * w0 + temp[p1] * w1 + temp[p2] * w2 + temp[p3] * w3);
      out[o + 1] = clampByte(
        temp[p0 + 1] * w0 + temp[p1 + 1] * w1 + temp[p2 + 1] * w2 + temp[p3 + 1] * w3
      );
      out[o + 2] = clampByte(
        temp[p0 + 2] * w0 + temp[p1 + 2] * w1 + temp[p2 + 2] * w2 + temp[p3 + 2] * w3
      );
      out[o + 3] = clampByte(
        temp[p0 + 3] * w0 + temp[p1 + 3] * w1 + temp[p2 + 3] * w2 + temp[p3 + 3] * w3
      );
    }
  }

  return out;
}

/**
 * Applies native-resolution bilateral noise cleaning + iterative back-projection deconvolution
 * directly onto an RGBA buffer BEFORE upscaling, so blurry web photos recover crisp edge slopes
 * before Catmull-Rom enlargement.
 */
export function preSharpenNativeRgba(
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

  const sharpStrength = params.sharpen / 100;
  const smoothStrength = params.smoothSkin / 100;
  if (sharpStrength <= 0.01 && smoothStrength <= 0.01) {
    return new Uint8ClampedArray(input);
  }

  const lum = new Float32Array(pixelCount);
  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    lum[i] = 0.299 * input[p] + 0.587 * input[p + 1] + 0.114 * input[p + 2];
  }

  const denoisedLum =
    smoothStrength > 0.02
      ? bilateralFilterLuma(lum, width, height, smoothStrength * 0.72)
      : lum;

  const iterations = sharpStrength >= 0.85 ? 3 : sharpStrength >= 0.4 ? 2 : 1;
  const targetLum =
    sharpStrength > 0.05
      ? deconvolveLuma(denoisedLum, width, height, sharpStrength, iterations)
      : denoisedLum;

  const out = new Uint8ClampedArray(input.length);
  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    const a0 = input[p + 3];
    if (a0 === 0) {
      out[p] = 0;
      out[p + 1] = 0;
      out[p + 2] = 0;
      out[p + 3] = 0;
      continue;
    }
    const l0 = lum[i];
    const lNew = targetLum[i];
    if (l0 > 6) {
      const ratio = lNew / l0;
      out[p] = clampByte(input[p] * ratio);
      out[p + 1] = clampByte(input[p + 1] * ratio);
      out[p + 2] = clampByte(input[p + 2] * ratio);
    } else {
      const delta = lNew - l0;
      out[p] = clampByte(input[p] + delta);
      out[p + 1] = clampByte(input[p + 1] + delta);
      out[p + 2] = clampByte(input[p + 2] + delta);
    }
    out[p + 3] = a0;
  }

  return out;
}

/**
 * Pure pixel-level Ultra-Crisp Studio Enhancement Engine:
 * - Edge-Preserving Bilateral Skin/Noise Clean
 * - Multi-Scale Luminance Razor Unsharp (1px Micro-Detail + 2.5px Edge Acutance)
 * - 3x3 Neighbor Anti-Halo Overshoot Clamping (allows high sharpening without white halos)
 * - Wide-Radius Local Clarity & Anti-Haze ("Trong veo")
 * - Auto-Levels + Shadow Recovery + Skin-Safe Natural Vibrance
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

  // Build luminance & histogram in one pass
  const hist = new Uint32Array(256);
  const stride = Math.max(1, Math.floor(pixelCount / 120000));
  let sampledCount = 0;

  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    const l = 0.299 * input[p] + 0.587 * input[p + 1] + 0.114 * input[p + 2];
    lum[i] = l;
    if (i % stride === 0 && input[p + 3] > 16) {
      hist[Math.max(0, Math.min(255, Math.round(l)))]++;
      sampledCount++;
    }
  }

  // 1. Histogram percentile bounds for crisp Auto-Tone & Anti-Haze Black Anchor
  let lowBound = 0;
  let highBound = 255;
  if (sampledCount > 50 && params.autoTone > 0) {
    const lowTarget = sampledCount * 0.005;
    const highTarget = sampledCount * 0.995;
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
  const effectiveLow = canStretchLevels ? Math.min(54, lowBound * 0.9) : 0;
  const effectiveHigh = canStretchLevels
    ? Math.max(202, highBound + (255 - highBound) * 0.12)
    : 255;
  const levelSpan = Math.max(1, effectiveHigh - effectiveLow);
  const levelBlend = toneStrength * 0.72;

  const sharpStrength = params.sharpen / 100;
  const clarityStrength = params.clarity / 100;
  const smoothStrength = params.smoothSkin / 100;
  const vibranceStrength = params.vibrance / 100;

  // 2. Edge-preserving bilateral clean FIRST (never smears real edges)
  const cleanLum =
    smoothStrength > 0.01 ? bilateralFilterLuma(lum, width, height, smoothStrength) : lum;

  // 3. Multi-Scale Decomposition:
  //    blurFine (1px 3x3) -> micro texture (eyelashes, hair, eyes)
  //    blurEdge (2.5px 2x 5x5) -> edge acutance
  //    blurWide (~16px downsampled) -> wide local clarity / dehaze
  const needSharp = sharpStrength > 0.01;
  const needClarity = clarityStrength > 0.01;

  const blurFine = needSharp || needClarity ? blur3x3Float(cleanLum, width, height) : cleanLum;
  const blurEdge =
    needSharp || needClarity
      ? blur5x5Float(blur5x5Float(cleanLum, width, height), width, height)
      : cleanLum;
  const blurWide = needClarity ? blurWideFloat(cleanLum, width, height) : cleanLum;

  // High-impact razor sharpening gains (safely bounded by 3x3 neighbor anti-halo clamp)
  const microGain = sharpStrength * 2.55;
  const edgeGain = sharpStrength * 1.85;
  const wideClarityGain = clarityStrength * 0.78;
  const haloAllowance = 4 + sharpStrength * 16;

  // 4. Per-pixel Studio Pipeline with 3x3 Anti-Halo Overshoot Clamping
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

      // A. Tone + Shadow Recovery + Studio S-curve
      let targetL = lClean;
      if (toneStrength > 0) {
        if (canStretchLevels) {
          const stretched = Math.max(0, Math.min(255, ((lClean - effectiveLow) / levelSpan) * 255));
          targetL = lClean + (stretched - lClean) * levelBlend;
        }
        if (targetL < 115) {
          const shadowWeight = 1 - targetL / 115;
          targetL += toneStrength * 15 * shadowWeight * (targetL / 115 + 0.22);
        }
      }

      if (clarityStrength > 0) {
        const norm = targetL / 255;
        const sCurve = norm - 0.16 * clarityStrength * Math.sin(norm * Math.PI * 2);
        targetL = Math.max(0, Math.min(255, sCurve * 255));
      }

      // B. Wide-Radius Local Clarity / Anti-Haze ("Trong veo")
      if (needClarity) {
        const wideDetail = lEdge - lWide;
        const clarityDelta = Math.max(-36, Math.min(36, wideClarityGain * wideDetail));
        targetL += clarityDelta;
      }

      // C. Multi-Scale Razor Sharpening with 3x3 Neighbor Anti-Halo Clamping
      if (needSharp) {
        const microDetail = lClean - lFine;
        const edgeDetail = lFine - lEdge;
        // Soft noise gate only on tiny sub-0.6 ripples when smoothSkin is active
        const noiseGate = smoothStrength * 0.65;
        const gatedMicro =
          Math.abs(microDetail) > noiseGate
            ? microDetail - Math.sign(microDetail) * noiseGate
            : 0;

        const rawSharpDelta = microGain * gatedMicro + edgeGain * edgeDetail;

        // Compute local 3x3 min/max bounds around pixel (x, y) to prevent ugly ringing halos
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

      // D. Apply Luminance Change Proportionally to RGB (preserves hue cleanly)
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

      // E. Skin-Safe Natural Vibrance
      if (vibranceStrength > 0) {
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const deltaC = maxC - minC;
        if (deltaC > 1.5 && maxC > 4) {
          const sat = deltaC / maxC;
          const avgL = 0.299 * r + 0.587 * g + 0.114 * b;
          const isWarmSkin = r > g && g > b && r - b < 110;
          const skinDampen = isWarmSkin ? 0.62 : 1.0;
          const boost = 1 + vibranceStrength * 0.58 * (1 - sat * 0.85) * skinDampen;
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

/**
 * Full Browser Pipeline:
 * 1. Extract native pixel buffer
 * 2. Run native-scale Bilateral Clean + Iterative Deconvolution (if upscaling or high sharp)
 * 3. Upscale/Resample using Pure-JS Crisp Catmull-Rom Bicubic (a = -0.65)
 * 4. Run Multi-Scale Razor Sharpening + Wide Clarity + Anti-Halo + Studio Tone
 * 5. Output crisp JPEG (q=0.97) or lossless PNG when transparent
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

  let workingPixels: Uint8ClampedArray;
  let workW = targetW;
  let workH = targetH;

  if (targetW >= natW && targetH >= natH) {
    // Extract exact native pixels first so pre-deconvolution & Catmull-Rom preserve 100% sharpness
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = natW;
    srcCanvas.height = natH;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh 2D Canvas.');
    srcCtx.drawImage(img, 0, 0, natW, natH);
    const nativeData = srcCtx.getImageData(0, 0, natW, natH).data;

    const preSharpened = preSharpenNativeRgba(nativeData, natW, natH, params);
    workingPixels =
      targetW !== natW || targetH !== natH
        ? resampleBicubicCatmullRom(preSharpened, natW, natH, targetW, targetH)
        : preSharpened;
  } else {
    // Source is ultra-high-res (>2400px); downsample smoothly first, then sharpen at target HD
    const downCanvas = document.createElement('canvas');
    downCanvas.width = targetW;
    downCanvas.height = targetH;
    const dCtx = downCanvas.getContext('2d');
    if (!dCtx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh 2D Canvas.');
    dCtx.imageSmoothingEnabled = true;
    dCtx.imageSmoothingQuality = 'high';
    dCtx.drawImage(img, 0, 0, targetW, targetH);
    workingPixels = dCtx.getImageData(0, 0, targetW, targetH).data;
  }

  const enhancedPixels = enhanceRgbaPixels(workingPixels, workW, workH, params);

  let hasAlpha = false;
  for (let p = 3; p < enhancedPixels.length; p += 64) {
    if (enhancedPixels[p] < 252) {
      hasAlpha = true;
      break;
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = workW;
  outCanvas.height = workH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Cannot access canvas 2d context');

  const outImgData = new ImageData(new Uint8ClampedArray(enhancedPixels), workW, workH);
  outCtx.putImageData(outImgData, 0, 0);

  const enhancedDataUrl = hasAlpha
    ? outCanvas.toDataURL('image/png')
    : outCanvas.toDataURL('image/jpeg', 0.97);

  return {
    enhancedDataUrl,
    originalWidth: natW,
    originalHeight: natH,
    outputWidth: workW,
    outputHeight: workH,
    upscaled,
  };
}
