import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCenterCropForAspect,
  computeTargetDimensions,
  deconvolveLuma,
  enhanceRgbaPixels,
  getPresetParams,
  isAiEnhancePreset,
  ENHANCE_PRESETS,
} from './imageEnhancer';

test('computeTargetDimensions upscales small images cleanly up to 2.25x cap without breaking aspect', () => {
  const res = computeTargetDimensions(600, 800, 1800);
  assert.equal(res.upscaled, true);
  assert.equal(res.width, 1350);
  assert.equal(res.height, 1800);

  const alreadyHd = computeTargetDimensions(1920, 1080, 1800);
  assert.equal(alreadyHd.upscaled, false);
  assert.equal(alreadyHd.width, 1920);
  assert.equal(alreadyHd.height, 1080);

  const capped4k = computeTargetDimensions(4400, 2200, 1800);
  assert.equal(capped4k.upscaled, false);
  assert.equal(capped4k.width, 2200);
  assert.equal(capped4k.height, 1100);
});

test('deconvolveLuma tightens a blurred edge transition while clamping overshoot', () => {
  const w = 16;
  const h = 16;
  const src = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const val = x <= 6 ? 60 : x === 7 ? 95 : x === 8 ? 165 : 200;
      src[y * w + x] = val;
    }
  }

  const out = deconvolveLuma(src, w, h, 1.0, 1);
  const row = 8 * w;
  assert.ok(out[row + 7] < src[row + 7]);
  assert.ok(out[row + 8] > src[row + 8]);
  assert.ok(out[row + 7] >= 54 && out[row + 8] <= 206);
});

test('enhanceRgbaPixels sharpens edges cleanly with anti-halo clamping and neutral grayscale', () => {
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

  const params = getPresetParams('studio_beauty');
  params.autoTone = 0;
  params.vibrance = 0;
  params.smoothSkin = 0;
  params.clarity = 0;

  const out = enhanceRgbaPixels(buf, w, h, params);
  const edgeLeftIdx = (8 * w + 7) * 4;
  const edgeRightIdx = (8 * w + 8) * 4;
  const farLeftIdx = (8 * w + 1) * 4;
  const farRightIdx = (8 * w + 14) * 4;

  assert.ok(out[edgeLeftIdx] < out[farLeftIdx]);
  assert.ok(out[edgeRightIdx] > out[farRightIdx]);
  assert.ok(out[edgeLeftIdx] >= 65);
  assert.ok(out[edgeRightIdx] <= 195);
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
  assert.ok(newDiff > origDiff);
});

test('ENHANCE_PRESETS exposes both AI photo restoration modes and fast local studio modes', () => {
  assert.equal(ENHANCE_PRESETS.length, 4);
  assert.equal(isAiEnhancePreset('ai_restore_pro'), true);
  assert.equal(isAiEnhancePreset('ai_restore_fast'), true);
  assert.equal(isAiEnhancePreset('studio_beauty'), false);
  assert.equal(isAiEnhancePreset('rescue_blur'), false);
  assert.equal(isAiEnhancePreset('custom'), false);
});

test('computeCenterCropForAspect aligns 3:4 AI output cleanly to 4:5 original aspect without distorting framing', () => {
  const crop = computeCenterCropForAspect(1792, 2400, 800, 1000);
  assert.equal(crop.needsCrop, true);
  assert.equal(crop.sw, 1792);
  assert.equal(crop.sh, 2240);
  assert.equal(crop.sx, 0);
  assert.equal(crop.sy, 80);

  const exactMatch = computeCenterCropForAspect(1600, 2000, 800, 1000);
  assert.equal(exactMatch.needsCrop, false);
});
