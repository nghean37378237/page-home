import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEdgeMask,
  computeSkinWeight,
  computeTargetDimensions,
  deconvolveLuma,
  enhanceRgbaPixels,
  estimateNeutralWbGains,
  getCollageSlotPolishParams,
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
  assert.ok(mask[8 * w + 2] < 0.05);
  assert.ok(mask[8 * w + 13] < 0.05);
  assert.ok(mask[8 * w + 7] > 0.85);
  assert.ok(mask[8 * w + 8] > 0.85);
});

test('computeSkinWeight isolates natural human skin tones cleanly from ocean blue, foliage, and neutral gray', () => {
  // Fair-warm natural skin
  assert.ok(computeSkinWeight(212, 165, 134) > 0.7);
  // Sun-kissed Mediterranean bronze skin (like reference photos)
  assert.ok(computeSkinWeight(195, 138, 102) > 0.7);
  // Ocean water blue
  assert.equal(computeSkinWeight(55, 110, 165), 0);
  // Neutral concrete / gray deck
  assert.equal(computeSkinWeight(142, 142, 140), 0);
  // Green foliage
  assert.equal(computeSkinWeight(70, 155, 78), 0);
});

test('estimateNeutralWbGains removes greenish outdoor haze cast while staying strictly bounded', () => {
  const count = 200;
  const buf = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    // Slightly green-cast neutral concrete/deck
    buf[p] = 148;
    buf[p + 1] = 168;
    buf[p + 2] = 152;
    buf[p + 3] = 255;
  }
  const { wbR, wbG, wbB } = estimateNeutralWbGains(buf, count, 1.0);
  assert.ok(wbG < 1.0, 'green gain should decrease to remove green cast');
  assert.ok(wbR > 1.0, 'red gain should gently lift to neutralize green cast');
  assert.ok(wbR >= 0.91 && wbR <= 1.09);
  assert.ok(wbG >= 0.91 && wbG <= 1.09);
  assert.ok(wbB >= 0.91 && wbB <= 1.09);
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
  assert.equal(out[edgeRightIdx], out[edgeRightIdx + 1]);
  assert.equal(out[edgeRightIdx + 1], out[edgeRightIdx + 2]);
});

test('original_sharp keeps flat lighting & hue 100% faithful without shifting color mood', () => {
  const w = 12;
  const h = 12;
  const buf = new Uint8ClampedArray(w * h * 4);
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

test('natural_pro warms and cleans skin tones without clipping highlights or destroying blue ocean depth', () => {
  const w = 16;
  const h = 16;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (x < 8) {
        // Slightly flat/dull outdoor skin tone
        buf[p] = 178;
        buf[p + 1] = 136;
        buf[p + 2] = 114;
      } else {
        // Clean ocean blue background
        buf[p] = 58;
        buf[p + 1] = 96;
        buf[p + 2] = 138;
      }
      buf[p + 3] = 255;
    }
  }

  const out = enhanceRgbaPixels(buf, w, h, getPresetParams('natural_pro'));
  const skinIdx = (8 * w + 2) * 4;
  const seaIdx = (8 * w + 13) * 4;

  // Skin gets healthy luminous peach-warm lift without blowing out or clipping
  assert.ok(out[skinIdx] > buf[skinIdx], 'skin red channel should gain healthy sunlit warmth');
  assert.ok(out[skinIdx] < 245, 'skin must not blow out or clip');
  assert.ok(out[skinIdx] > out[skinIdx + 1] && out[skinIdx + 1] > out[skinIdx + 2]);

  // Blue ocean stays cleanly blue (B > G > R) rather than turning muddy yellow
  assert.ok(out[seaIdx + 2] > out[seaIdx + 1] && out[seaIdx + 1] > out[seaIdx]);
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
    naturalColor: 0,
    warmth: 0,
    upscaleMinLongSide: 0,
  });

  assert.equal(out[3], 0);
  const origDiff = buf[4] - buf[6];
  const newDiff = out[4] - out[6];
  assert.ok(newDiff > origDiff);
});

test('ENHANCE_PRESETS exposes all 5 pixel-faithful studio presets with natural_pro first', () => {
  assert.equal(ENHANCE_PRESETS.length, 5);
  const ids = ENHANCE_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, [
    'natural_pro',
    'net_cang_hd',
    'studio_beauty',
    'rescue_blur',
    'original_sharp',
  ]);
});

test('getCollageSlotPolishParams avoids double color grading on enhanced slots while polishing raw slots fully', () => {
  const enhancedSlot = getCollageSlotPolishParams(true, getPresetParams('natural_pro'));
  assert.ok(enhancedSlot.sharpen >= 32 && enhancedSlot.sharpen <= 48);
  assert.ok(enhancedSlot.deblur >= 12 && enhancedSlot.deblur <= 24);
  assert.equal(enhancedSlot.naturalColor, 0);
  assert.equal(enhancedSlot.autoTone, 0);
  assert.equal(enhancedSlot.vibrance, 0);
  assert.equal(enhancedSlot.warmth, 0);
  assert.equal(enhancedSlot.upscaleMinLongSide, 0);

  const rawSlot = getCollageSlotPolishParams(false, getPresetParams('natural_pro'));
  assert.ok(rawSlot.sharpen >= 84);
  assert.ok(rawSlot.deblur >= 64);
  assert.ok(rawSlot.autoTone >= 58);
  assert.ok(rawSlot.naturalColor >= 80);
  assert.equal(rawSlot.upscaleMinLongSide, 0);
});

test('natural_pro adaptively brightens dim/overcast portraits with luminous skin while keeping blacks crisp', () => {
  const w = 24;
  const h = 24;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (x < 4) {
        // Deep black hair / sunglasses
        buf[p] = 10;
        buf[p + 1] = 10;
        buf[p + 2] = 12;
      } else if (x < 16) {
        // Dim/overcast outdoor skin (L ~ 120)
        buf[p] = 148;
        buf[p + 1] = 112;
        buf[p + 2] = 92;
      } else {
        // Slightly dull overcast gray-white sky (L ~ 168)
        buf[p] = 166;
        buf[p + 1] = 170;
        buf[p + 2] = 172;
      }
      buf[p + 3] = 255;
    }
  }

  const out = enhanceRgbaPixels(buf, w, h, getPresetParams('natural_pro'));
  const blackIdx = (12 * w + 1) * 4;
  const skinIdx = (12 * w + 10) * 4;
  const skyIdx = (12 * w + 20) * 4;

  const origSkinL = 0.299 * buf[skinIdx] + 0.587 * buf[skinIdx + 1] + 0.114 * buf[skinIdx + 2];
  const outSkinL = 0.299 * out[skinIdx] + 0.587 * out[skinIdx + 1] + 0.114 * out[skinIdx + 2];

  // Dim portrait skin gains clean luminous brightness (+18..+45) without clipping
  assert.ok(
    outSkinL - origSkinL >= 16 && outSkinL - origSkinL <= 48,
    `expected natural bright skin lift, got delta=${(outSkinL - origSkinL).toFixed(1)}`
  );
  assert.ok(out[skinIdx] > out[skinIdx + 1] && out[skinIdx + 1] > out[skinIdx + 2]);
  assert.ok(out[skinIdx] < 245);

  // Deep black stays rich black (not washed-out milky gray)
  assert.ok(out[blackIdx] <= 20, `deep black washed out: ${out[blackIdx]}`);

  // Overcast sky lifts bright and stays clean neutral (no yellow tint)
  assert.ok(out[skyIdx] > buf[skyIdx] + 10);
  assert.ok(Math.abs(out[skyIdx] - out[skyIdx + 2]) <= 8, 'overcast white sky should stay clean neutral');
});

test('natural_pro protects already-bright high-key beach photos from highlight clipping and yellowing whites', () => {
  const w = 24;
  const h = 24;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (x < 8) {
        // Already bright sunlit skin (matching user reference collages RGB ~ 232,180,144)
        buf[p] = 232;
        buf[p + 1] = 180;
        buf[p + 2] = 144;
      } else {
        // Bright clean high-key beach sky / white sand
        buf[p] = 236;
        buf[p + 1] = 238;
        buf[p + 2] = 240;
      }
      buf[p + 3] = 255;
    }
  }

  const out = enhanceRgbaPixels(buf, w, h, getPresetParams('natural_pro'));
  const skinIdx = (12 * w + 3) * 4;
  const whiteIdx = (12 * w + 18) * 4;

  // Already bright skin stays creamy & natural (never blows out to 255 flat white)
  assert.ok(out[skinIdx] <= 248, `bright skin clipped: R=${out[skinIdx]}`);
  assert.ok(out[skinIdx + 1] <= 215, `bright skin washed out: G=${out[skinIdx + 1]}`);

  // High-key white background stays pure neutral airy white (zero yellow cast)
  assert.ok(out[whiteIdx] >= 232 && out[whiteIdx] <= 253);
  assert.ok(
    Math.abs(out[whiteIdx] - out[whiteIdx + 2]) <= 6,
    `bright neutral white yellowed: RGB=(${out[whiteIdx]},${out[whiteIdx + 1]},${out[whiteIdx + 2]})`
  );
});

