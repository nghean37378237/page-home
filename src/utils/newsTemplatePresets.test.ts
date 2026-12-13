import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NEWS_TEMPLATE_PRESETS,
  getNewsTemplatePreset,
  resolveNewsDimensions,
  normalizeBannerLabel,
  wrapNewsHeadlineLines,
  matchesHighlightToken,
  createDefaultNewsPhotoTransform,
} from './newsTemplatePresets';

test('NEWS_TEMPLATE_PRESETS defines all 3 exact user breaking news templates', () => {
  assert.equal(NEWS_TEMPLATE_PRESETS.length, 3);
  const ids = NEWS_TEMPLATE_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ['breaking_siren_flag', 'breaking_split_two', 'breaking_inset_box']);

  assert.equal(getNewsTemplatePreset('breaking_siren_flag').photoSlots, 1);
  assert.equal(getNewsTemplatePreset('breaking_siren_flag').defaultRibbon, 'us_flag');
  assert.equal(getNewsTemplatePreset('breaking_split_two').photoSlots, 2);
  assert.equal(getNewsTemplatePreset('breaking_split_two').defaultAspectRatio, '1:1');
  assert.equal(getNewsTemplatePreset('breaking_inset_box').photoSlots, 2);
  assert.equal(getNewsTemplatePreset('breaking_inset_box').defaultAspectRatio, '4:5');
});

test('resolveNewsDimensions returns exact 2K sizes for 4:5, 1:1, 3:4, and 9:16', () => {
  assert.deepEqual(resolveNewsDimensions('4:5'), { width: 1600, height: 2000 });
  assert.deepEqual(resolveNewsDimensions('1:1'), { width: 1600, height: 1600 });
  assert.deepEqual(resolveNewsDimensions('3:4'), { width: 1620, height: 2160 });
  assert.deepEqual(resolveNewsDimensions('9:16'), { width: 1080, height: 1920 });
});

test('normalizeBannerLabel uppercases, trims, collapses whitespace, and falls back when blank', () => {
  assert.equal(normalizeBannerLabel('  breaking   news  '), 'BREAKING NEWS');
  assert.equal(normalizeBannerLabel('   '), 'BREAKING');
  assert.equal(normalizeBannerLabel('', 'TIN NÓNG'), 'TIN NÓNG');
  assert.equal(normalizeBannerLabel('A'.repeat(45)).length, 28);
});

test('wrapNewsHeadlineLines wraps headlines into clean bounded lines without dropping words', () => {
  const lines = wrapNewsHeadlineLines('SHOCKING ANNOUNCEMENT SPARKS NATIONWIDE REACTION TODAY', 22, 3);
  assert.equal(lines.length, 3);
  assert.equal(lines.join(' '), 'SHOCKING ANNOUNCEMENT SPARKS NATIONWIDE REACTION TODAY');
  assert.deepEqual(wrapNewsHeadlineLines('   '), []);
});

test('matchesHighlightToken matches accent words ignoring punctuation and case', () => {
  assert.equal(matchesHighlightToken('SHOCKING!', 'shocking'), true);
  assert.equal(matchesHighlightToken('KHẨN,', 'khẩn'), true);
  assert.equal(matchesHighlightToken('NEWS', 'BREAKING'), false);
  assert.equal(matchesHighlightToken('BREAKING', ''), false);
});

test('createDefaultNewsPhotoTransform returns centered neutral photo transform', () => {
  assert.deepEqual(createDefaultNewsPhotoTransform(), {
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    flipX: false,
  });
});
