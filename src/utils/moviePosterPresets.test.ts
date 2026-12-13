import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOVIE_POSTER_PRESETS,
  getMoviePosterPreset,
  resolvePosterDimensions,
  parseCastNamesInput,
  buildPosterAiArtPrompt,
  sanitizePosterDirectorPayload,
} from './moviePosterPresets';

test('MOVIE_POSTER_PRESETS provides all 4 user-referenced Hollywood poster styles with valid geometry', () => {
  assert.equal(MOVIE_POSTER_PRESETS.length, 4);
  const ids = MOVIE_POSTER_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, [
    'action_thriller',
    'gothic_horror',
    'epic_fantasy',
    'scifi_cyber',
  ]);

  for (const preset of MOVIE_POSTER_PRESETS) {
    assert.ok(preset.referenceImage.startsWith('/assets/aistudio/'));
    assert.ok(preset.slots.length >= 5);
    assert.ok(preset.slots.some((s) => s.key === 'backdrop'));
    assert.ok(preset.slots.some((s) => s.key === 'hero'));
    for (const slot of preset.slots) {
      assert.ok(slot.cx >= 0 && slot.cx <= 1);
      assert.ok(slot.cy >= 0 && slot.cy <= 1);
      assert.ok(slot.w > 0 && slot.w <= 1);
      assert.ok(slot.h > 0 && slot.h <= 1);
    }
  }
});

test('resolvePosterDimensions returns exact 2K dimensions for 2:3, 3:4, and 9:16', () => {
  assert.deepEqual(resolvePosterDimensions('2:3'), { width: 1600, height: 2400 });
  assert.deepEqual(resolvePosterDimensions('3:4'), { width: 1620, height: 2160 });
  assert.deepEqual(resolvePosterDimensions('9:16'), { width: 1080, height: 1920 });
});

test('parseCastNamesInput normalizes separators, uppercases names, and caps at 5 cast members', () => {
  const parsed = parseCastNamesInput(
    'Eddie Redmayne, Úrsula Corberó | Matt Bomer\nPablo Schreiber • Weruche Opia, Extra Actor'
  );
  assert.deepEqual(parsed, [
    'EDDIE REDMAYNE',
    'ÚRSULA CORBERÓ',
    'MATT BOMER',
    'PABLO SCHREIBER',
    'WERUCHE OPIA',
  ]);
});

test('buildPosterAiArtPrompt produces style-matched cinema art prompt with title and cast', () => {
  const preset = getMoviePosterPreset('epic_fantasy');
  const prompt = buildPosterAiArtPrompt({
    styleId: 'epic_fantasy',
    text: {
      ...preset.defaults,
      titleTop: 'HOUSE OF THE',
      titleMain: 'DRAGON',
      sequelNumber: '3',
      castNames: ['MATT SMITH', 'EMMA DARCY'],
    },
    extraNotes: 'Snow falling over burning castle',
  });
  assert.ok(prompt.includes('HOUSE OF THE DRAGON 3'));
  assert.ok(prompt.includes('MATT SMITH, EMMA DARCY'));
  assert.ok(prompt.includes('fire-and-ice'));
  assert.ok(prompt.includes('Snow falling over burning castle'));
});

test('sanitizePosterDirectorPayload safely cleans malformed fields and supplies fallbacks', () => {
  const sanitized = sanitizePosterDirectorPayload(
    {
      titleTop: '  the   return of ',
      titleMain: 'john wick\n\t',
      sequelNumber: '5',
      castNames: ['Keanu Reeves', 'Donnie Yen', '  '],
      imageSearchQueries: ['  Keanu Reeves John Wick portrait ', 'a'],
    },
    'action_thriller',
    'John Wick 5'
  );
  assert.equal(sanitized.titleTop, 'THE RETURN OF');
  assert.equal(sanitized.titleMain, 'JOHN WICK');
  assert.equal(sanitized.sequelNumber, '5');
  assert.deepEqual(sanitized.castNames, ['KEANU REEVES', 'DONNIE YEN']);
  assert.deepEqual(sanitized.imageSearchQueries, ['Keanu Reeves John Wick portrait']);
  assert.ok(sanitized.aiArtPrompt.length > 40);
});
