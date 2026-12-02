import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEdgeMask,
  computeTargetDimensions,
  deconvolveLuma,
  enhanceRgbaPixels,
  getPresetParams,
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

test('computeEdgeMask separates smooth skin patches from crisp edges', () => {
  const w = 16;
  const h = 16;
  const src = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      src[y * w + x] = x < 8 ? 100 : 180;
    }
  }
  const mask = computeEdgeMask(src, w, h);
  // Flat patch far from edge stays near 0 (protects flat skin)
  assert.ok(mask[8 * w + 2] < 0.05);
  assert.ok(mask[8 * w + 13] < 0.05);
  // Crisp edge transition gets strong detail weight near 1
  assert.ok(mask[8 * w + 7] > 0.85);
  assert.ok(mask[8 * w + 8] > 0.85);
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

  const out = deconvolveLuma(src, w, h, 1.0, 2);
  const row = 8 * w;
  assert.ok(out[row + 7] < src[row + 7]);
  assert.ok(out[row + 8] > src[row + 8]);
  assert.ok(out[row + 7] >= 52 && out[row + 8] <= 208);
});

test('enhanceRgbaPixels sharpens edges cleanly with anti-halo clamping and preserves neutral grayscale', () => {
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

  const params = getPresetParams('original_sharp');
  const out = enhanceRgbaPixels(buf, w, h, params);
  const edgeLeftIdx = (8 * w + 7) * 4;
  const edgeRightIdx = (8 * w + 8) * 4;
  const farLeftIdx = (8 * w + 1) * 4;
  const farRightIdx = (8 * w + 14) * 4;

  assert.ok(out[edgeLeftIdx] < out[farLeftIdx]);
  assert.ok(out[edgeRightIdx] > out[farRightIdx]);
  assert.ok(out[edgeLeftIdx] >= 65);
  assert.ok(out[edgeRightIdx] <= 195);
  // Neutral grayscale stays strictly neutral (zero color cast)
  assert.equal(out[edgeRightIdx], out[edgeRightIdx + 1]);
  assert.equal(out[edgeRightIdx + 1], out[edgeRightIdx + 2]);
});

test('original_sharp keeps flat lighting & hue 100% faithful without shifting color mood', () => {
  const w = 12;
  const h = 12;
  const buf = new Uint8ClampedArray(w * h * 4);
  // Simulate intentional cool-blue studio rim lighting (R=90, G=120, B=210)
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    buf[p] = 90;
    buf[p + 1] = 120;
    buf[p + 2] = 210;
    buf[p + 3] = 255;
  }

  const out = enhanceRgbaPixels(buf, w, h, getPresetParams('original_sharp'));
  const mid = (6 * w + 6) * 4;
  assert.ok(Math.abs(out[mid] - 90) <= 2);
  assert.ok(Math.abs(out[mid + 1] - 120) <= 2);
  assert.ok(Math.abs(out[mid + 2] - 210) <= 2);
});

test('enhanceRgbaPixels boosts muted colors gently with vibrance while preserving transparency', () => {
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
    deblur: 0,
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

test('ENHANCE_PRESETS exposes all 4 pixel-faithful studio presets', () => {
  assert.equal(ENHANCE_PRESETS.length, 4);
  const ids = ENHANCE_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ['net_cang_hd', 'studio_beauty', 'rescue_blur', 'original_sharp']);
});
