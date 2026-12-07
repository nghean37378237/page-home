import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeStoryTitle,
  isGenericOrWeakStoryTitle,
  hasDanglingIncompleteEnding,
  deriveFallbackStoryTitle,
  buildFullStoryDigestForSummary,
} from './storyTitleHelper';

test('isGenericOrWeakStoryTitle catches placeholders, generic video labels, and dangling cut-off headlines', () => {
  assert.equal(isGenericOrWeakStoryTitle('A Story Worth Remembering'), true);
  assert.equal(isGenericOrWeakStoryTitle('Câu chuyện đặc biệt hôm nay'), true);
  assert.equal(isGenericOrWeakStoryTitle('TikTok @dramarush197 (7716252671753194774)'), true);
  assert.equal(isGenericOrWeakStoryTitle('Chapter 1: Where Everything Began'), true);
  assert.equal(isGenericOrWeakStoryTitle(''), true);
  // Real broken cut-off titles seen on movieshd4k.com:
  assert.equal(isGenericOrWeakStoryTitle('The Millionaire’s Fiancée Kicked the Wrong Maid in Front'), true);
  assert.equal(isGenericOrWeakStoryTitle('He Came Home Early And Found His Children Locked Inside An Old Doghouse—Then He Opened The'), true);
  assert.equal(isGenericOrWeakStoryTitle('A Luxury Wedding Turned Into Chaos...'), true);
  assert.equal(hasDanglingIncompleteEnding('Cô gái bước vào phòng trước mặt'), true);

  assert.equal(
    isGenericOrWeakStoryTitle('She Knocked the Poisoned Champagne From the Groom’s Hand and Exposed the Bride'),
    false
  );
  assert.equal(
    isGenericOrWeakStoryTitle('Người Cha Bảo Vệ Suốt 20 Năm Và Sự Thật Khiến Cả Hội Trường Bật Khóc'),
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

test('deriveFallbackStoryTitle skips dangling video captions and extracts a complete story-specific title', () => {
  const titleFromDanglingVideo = deriveFallbackStoryTitle({
    videoTitle: 'The Millionaire’s Fiancée Kicked the Wrong Maid in Front',
    plotSummary:
      'A millionaire’s fiancée humiliates a quiet housemaid at a gala until the host reveals the maid is his own mother.',
    language: 'en',
  });
  assert.equal(hasDanglingIncompleteEnding(titleFromDanglingVideo), false);
  assert.ok(titleFromDanglingVideo.includes('mother'));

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

  assert.notEqual(titleA, titleB);
  assert.equal(isGenericOrWeakStoryTitle(titleA), false);
  assert.equal(isGenericOrWeakStoryTitle(titleB), false);
});

test('buildFullStoryDigestForSummary captures opening, middle, and ending across chapters', () => {
  const digest = buildFullStoryDigestForSummary([
    { chapterNumber: 1, heading: 'Chapter 1: Opening', contentHtml: '<p>Marcus began his shift at midnight.</p>' },
    { chapterNumber: 2, heading: 'Chapter 2: Climax', contentHtml: '<p>The hospital director bowed to Marcus on stage.</p>' },
  ]);
  assert.ok(digest.includes('Chapter 1: Opening'));
  assert.ok(digest.includes('Marcus began his shift'));
  assert.ok(digest.includes('Chapter 2: Climax'));
  assert.ok(digest.includes('bowed to Marcus'));
});
