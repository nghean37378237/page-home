import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeStoryTitle,
  isGenericOrWeakStoryTitle,
  deriveFallbackStoryTitle,
} from './storyTitleHelper';

test('isGenericOrWeakStoryTitle catches hardcoded placeholders and generic video labels', () => {
  assert.equal(isGenericOrWeakStoryTitle('A Story Worth Remembering'), true);
  assert.equal(isGenericOrWeakStoryTitle('Câu chuyện đặc biệt hôm nay'), true);
  assert.equal(isGenericOrWeakStoryTitle('TikTok @dramarush197 (7716252671753194774)'), true);
  assert.equal(isGenericOrWeakStoryTitle('Chapter 1: Where Everything Began'), true);
  assert.equal(isGenericOrWeakStoryTitle(''), true);
  assert.equal(
    isGenericOrWeakStoryTitle('She Knocked the Poisoned Champagne From the Groom’s Hand—Then Showed the Video'),
    false
  );
});

test('sanitizeStoryTitle strips emojis, hashtags, Title prefixes, fixes ALL CAPS, and never chops mid-word', () => {
  assert.equal(
    sanitizeStoryTitle('😳 A Luxury Wedding Turned Into Chaos #emotionalstory #shorts'),
    'A Luxury Wedding Turned Into Chaos'
  );
  assert.equal(
    sanitizeStoryTitle('Title: "HIS WIFE THOUGHT HER BLIND HUSBAND WAS HELPLESS UNTIL THE MAID SAVED HIM"'),
    'His Wife Thought Her Blind Husband Was Helpless Until the Maid Saved Him'
  );
  const longText =
    'He Came Home Early And Found His Children Locked Inside An Old Doghouse Before Discovering What His Wife Had Hidden Inside The Garage';
  const trimmed = sanitizeStoryTitle(longText, 90);
  assert.ok(trimmed.length <= 90);
  assert.ok(!trimmed.endsWith(' '));
  assert.ok(!/\b[A-Za-z]$/.test(trimmed), `should not cut mid-word: "${trimmed}"`);
});

test('deriveFallbackStoryTitle produces distinct story-specific titles from plot or source text', () => {
  const titleA = deriveFallbackStoryTitle({
    plotSummary:
      'At a lavish wedding reception, a crying maid slaps a poisoned champagne glass from the groom’s hand and reveals video proof on her phone.',
    language: 'en',
  });
  const titleB = deriveFallbackStoryTitle({
    sourceText:
      '<p>For twenty years, Marcus worked nights as a quiet hospital janitor so his daughter Clara could graduate from medical school.</p>',
    language: 'en',
  });
  const titleVi = deriveFallbackStoryTitle({
    topic: 'Người cha câm lặng làm bảo vệ suốt 20 năm nuôi con gái thành bác sĩ và bí mật chiếc áo cũ.',
    language: 'vi',
  });

  assert.notEqual(titleA, titleB);
  assert.equal(isGenericOrWeakStoryTitle(titleA), false);
  assert.equal(isGenericOrWeakStoryTitle(titleB), false);
  assert.equal(isGenericOrWeakStoryTitle(titleVi), false);
  assert.notEqual(titleA, 'A Story Worth Remembering');
  assert.notEqual(titleB, 'A Story Worth Remembering');
});
