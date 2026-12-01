import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTargetDimensions,
  deconvolveLuma,
  enhanceRgbaPixels,
  getPresetParams,
  preSharpenNativeRgba,
  resampleBicubicCatmullRom,
  ENHANCE_PRESETS,
} from './imageEnhancer';

test('computeTargetDimensions upscales small images smoothly up to 2.5x cap without breaking aspect', () => {
  const res = computeTargetDimensions(600, 800, 2048);
  assert.equal(res.upscaled, true);
  // 2.5x cap -> 600*2.5=1500, 800*2.5=2000
  assert.equal(res.width, 1500);
  assert.equal(res.height, 2000);

  const alreadyHd = computeTargetDimensions(1920, 1080, 1800);
  assert.equal(alreadyHd.upscaled, false);
  assert.equal(alreadyHd.width, 1920);
  assert.equal(alreadyHd.height, 1080);

  const capped4k = computeTargetDimensions(4800, 3200, 1800);
  assert.equal(capped4k.upscaled, false);
  assert.equal(capped4k.width, 2400);
  assert.equal(capped4k.height, 1600);
});

test('deconvolveLuma tightens a blurred ramp transition without exploding bounds', () => {
  const w = 16;
  const h = 16;
  const src = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Genuine 3x3-blurred step edge from 60 -> 95 -> 165 -> 200 across x=6..9
      const val = x <= 6 ? 60 : x === 7 ? 95 : x === 8 ? 165 : 200;
      src[y * w + x] = val;
    }
  }

  const out = deconvolveLuma(src, w, h, 1.0, 3);
  const row = 8 * w;
  // Ramp tightens back toward crisp step: x=7 gets darker (<95), x=8 gets brighter (>165)
  assert.ok(out[row + 7] < src[row + 7], `Dark slope side should tighten darker (${out[row + 7]} < ${src[row + 7]})`);
  assert.ok(out[row + 8] > src[row + 8], `Bright slope side should tighten brighter (${out[row + 8]} > ${src[row + 8]})`);
  // Clamped safely inside neighborhood bounds
  assert.ok(out[row + 7] >= 54 && out[row + 8] <= 206);
});

test('resampleBicubicCatmullRom enlarges cleanly with sharp edges and alpha integrity', () => {
  const srcW = 8;
  const srcH = 8;
  const src = new Uint8ClampedArray(srcW * srcH * 4);
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      const p = (y * srcW + x) * 4;
      const v = x < 4 ? 70 : 190;
      src[p] = v;
      src[p + 1] = v;
      src[p + 2] = v;
      src[p + 3] = y === 0 && x === 0 ? 0 : 255;
    }
  }

  const dst = resampleBicubicCatmullRom(src, srcW, srcH, 16, 16);
  assert.equal(dst.length, 16 * 16 * 4);
  const leftSample = dst[(8 * 16 + 2) * 4];
  const rightSample = dst[(8 * 16 + 13) * 4];
  assert.ok(Math.abs(leftSample - 70) <= 3);
  assert.ok(Math.abs(rightSample - 190) <= 3);
  assert.ok(dst[3] < 80);
});

test('enhanceRgbaPixels sharpens step edges crisply while anti-halo clamp bounds overshoot', () => {
  const w = 16;
  const h = 16;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const val = x < 8 ? 90 : 170;
      buf[idx] = val;
      buf[idx + 1] = val;
      buf[idx + 2] = val;
      buf[idx + 3] = 255;
    }
  }

  const params = getPresetParams('ultra_crisp');
  params.autoTone = 0;
  params.vibrance = 0;
  params.smoothSkin = 0;
  params.clarity = 0;

  const pre = preSharpenNativeRgba(buf, w, h, params);
  const out = enhanceRgbaPixels(pre, w, h, params);

  const edgeLeftIdx = (8 * w + 7) * 4;
  const edgeRightIdx = (8 * w + 8) * 4;
  const farLeftIdx = (8 * w + 1) * 4;
  const farRightIdx = (8 * w + 14) * 4;

  assert.ok(out[edgeLeftIdx] < out[farLeftIdx], 'Dark edge side should sharpen darker');
  assert.ok(out[edgeRightIdx] > out[farRightIdx], 'Bright edge side should sharpen brighter');
  // Anti-halo bound prevents wild clipping on a 90/170 edge
  assert.ok(out[edgeLeftIdx] >= 60, `Anti-halo dark bound respected (${out[edgeLeftIdx]})`);
  assert.ok(out[edgeRightIdx] <= 200, `Anti-halo bright bound respected (${out[edgeRightIdx]})`);
  assert.equal(out[edgeRightIdx], out[edgeRightIdx + 1]);
  assert.equal(out[edgeRightIdx + 1], out[edgeRightIdx + 2]);
});

test('enhanceRgbaPixels boosts muted colors with vibrance while preserving transparency', () => {
  const w = 8;
  const h = 8;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    if (i === 0) {
      buf[p] = 120;
      buf[p + 1] = 80;
      buf[p + 2] = 70;
      buf[p + 3] = 0;
    } else {
      buf[p] = 150;
      buf[p + 1] = 130;
      buf[p + 2] = 120;
      buf[p + 3] = 255;
    }
  }

  const out = enhanceRgbaPixels(buf, w, h, {
    sharpen: 0,
    clarity: 0,
    vibrance: 80,
    autoTone: 0,
    smoothSkin: 0,
    upscaleMinLongSide: 0,
  });

  assert.equal(out[3], 0);
  const origDiff = buf[4] - buf[6];
  const newDiff = out[4] - out[6];
  assert.ok(newDiff > origDiff, `Expected color diff ${newDiff} > ${origDiff}`);
});

test('all enhance presets including ultra_crisp have valid crispness bounds', () => {
  assert.equal(ENHANCE_PRESETS.length, 4);
  const ultra = ENHANCE_PRESETS.find((p) => p.id === 'ultra_crisp');
  assert.ok(ultra, 'ultra_crisp preset must exist');
  assert.equal(ultra.params.sharpen, 100);
  for (const preset of ENHANCE_PRESETS) {
    assert.ok(preset.params.sharpen >= 60 && preset.params.sharpen <= 100);
    assert.ok(preset.params.upscaleMinLongSide >= 1600);
  }
});
