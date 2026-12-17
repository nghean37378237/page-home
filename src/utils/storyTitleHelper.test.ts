import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeStoryTitle,
  isGenericOrWeakStoryTitle,
  isBoilerplateStoryText,
  hasDanglingIncompleteEnding,
  deriveFallbackStoryTitle,
  deriveFallbackStorySummary,
  buildFullStoryDigestForSummary,
  stripChapterHeadingPrefix,
  normalizeAndDeduplicateChapterHeadings,
  buildDistinctChapterWpTitle,
} from './storyTitleHelper';

test('isGenericOrWeakStoryTitle catches placeholders, boilerplate, generic video labels, and dangling cut-off headlines', () => {
  assert.equal(isGenericOrWeakStoryTitle('A Story Worth Remembering'), true);
  assert.equal(isGenericOrWeakStoryTitle('An Unforgettable Turning Point'), true);
  assert.equal(isGenericOrWeakStoryTitle('Bước Ngoặt Định Mệnh'), true);
  assert.equal(isGenericOrWeakStoryTitle('Câu chuyện đặc biệt hôm nay'), true);
  assert.equal(isGenericOrWeakStoryTitle('TikTok @dramarush197 (7716252671753194774)'), true);
  assert.equal(isGenericOrWeakStoryTitle('Chapter 1: Where Everything Began'), true);
  assert.equal(isGenericOrWeakStoryTitle('Chapter 1 (Main Story): Where Everything Began'), true);
  assert.equal(isGenericOrWeakStoryTitle('Where Everything Began'), true);
  assert.equal(isGenericOrWeakStoryTitle('Khởi nguồn câu chuyện'), true);
  assert.equal(
    isGenericOrWeakStoryTitle('The room fell completely silent, save for the steady ticking of the wall clock in the corner.'),
    true
  );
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

test('isBoilerplateStoryText flags old static fallback prose and YouTube default descriptions', () => {
  assert.equal(
    isBoilerplateStoryText('<p>The room fell completely silent, save for the steady ticking of the wall clock in the corner.</p>'),
    true
  );
  assert.equal(
    isBoilerplateStoryText('<p>Căn phòng bỗng lặng đi hoàn toàn, chỉ còn tiếng đồng hồ tích tắc đều đặn.</p>'),
    true
  );
  assert.equal(
    isBoilerplateStoryText('Enjoy the videos and music you love, upload original content, and share it all with friends, family, and the world on YouTube.'),
    true
  );
  assert.equal(
    isBoilerplateStoryText('<p>Detective Hannah opened the brass locket and recognized the serial number from the 1998 ferry fire.</p>'),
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

test('deriveFallbackStoryTitle and deriveFallbackStorySummary skip dangling captions, boilerplate, and digest labels', () => {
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
      '[Chapter 1: Opening]\n<p>For twenty years, Marcus worked nights as a quiet hospital janitor so his daughter Clara could graduate from medical school.</p>',
    language: 'en',
  });

  assert.notEqual(titleA, titleB);
  assert.equal(isGenericOrWeakStoryTitle(titleA), false);
  assert.equal(isGenericOrWeakStoryTitle(titleB), false);
  assert.ok(!titleB.includes('[Chapter 1'));

  const titleFromSt = deriveFallbackStoryTitle({
    sourceText:
      '<p>For twenty years, Marcus swept the corridors of St. Jude Hospital every night while his daughter Clara studied surgery.</p>',
    language: 'en',
  });
  assert.ok(titleFromSt.includes('St. Jude Hospital'), `should not split at St.: "${titleFromSt}"`);
  assert.equal(hasDanglingIncompleteEnding(titleFromSt), false);

  const summary = deriveFallbackStorySummary({
    sourceText:
      '[Chapter 1: Where Everything Began]\n<p>The room fell completely silent, save for the steady ticking of the wall clock in the corner.</p>',
    language: 'en',
  });
  assert.equal(summary, '');
});

test('normalizeAndDeduplicateChapterHeadings prevents Chapters 2..20 from reusing Chapter 1 or the Story Title', () => {
  const storyTitle = 'The Night Janitor Who Secretly Funded the Hospital Wing';
  const duplicatedChapters = Array.from({ length: 20 }, (_, idx) => ({
    chapterNumber: idx + 1,
    heading:
      idx === 0
        ? 'Chapter 1 (Main Story): The Forgotten Locker Key'
        : idx === 1
          ? 'Chapter 1: The Forgotten Locker Key'
          : idx === 2
            ? storyTitle
            : idx === 3
              ? 'Chapter 4: Where Everything Began'
              : 'Chapter 1: The Forgotten Locker Key',
    contentHtml:
      idx === 1
        ? '<p>Dr. Elena inspected the donor ledger inside the basement vault.</p>'
        : idx === 2
          ? '<p>Security cameras captured the board chairman shredding the original contract.</p>'
          : `<p>Scene ${idx + 1} unfolded quietly across the surgical corridor.</p>`,
  }));

  const normalized = normalizeAndDeduplicateChapterHeadings(duplicatedChapters, {
    storyTitle,
    language: 'en',
  });

  assert.equal(normalized.length, 20);
  assert.equal(normalized[0].heading, 'Chapter 1: The Forgotten Locker Key');

  const seenHeadings = new Set<string>();
  const seenSubtitles = new Set<string>();
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    assert.equal(ch.chapterNumber, i + 1);
    assert.ok(ch.heading.startsWith(`Chapter ${i + 1}: `), `bad prefix: ${ch.heading}`);
    const sub = stripChapterHeadingPrefix(ch.heading);
    assert.ok(sub.length >= 3, `empty subtitle for ch ${i + 1}`);
    assert.notEqual(sub.toLowerCase(), storyTitle.toLowerCase());
    assert.notEqual(sub.toLowerCase(), 'where everything began');
    if (i > 0) {
      assert.notEqual(sub.toLowerCase(), 'the forgotten locker key');
    }
    assert.equal(seenHeadings.has(ch.heading.toLowerCase()), false, `duplicate heading: ${ch.heading}`);
    assert.equal(seenSubtitles.has(sub.toLowerCase()), false, `duplicate subtitle: ${sub}`);
    seenHeadings.add(ch.heading.toLowerCase());
    seenSubtitles.add(sub.toLowerCase());
  }
});

test('normalizeAndDeduplicateChapterHeadings works in Vietnamese and preserves unique Chương N titles', () => {
  const storyTitle = 'Người Cha Giấu Nghề Suốt Hai Mươi Năm Trước Ngày Con Gái Nhận Bằng';
  const normalized = normalizeAndDeduplicateChapterHeadings(
    [
      { chapterNumber: 1, heading: 'Chương 1 (Nội dung chính): Bức Ảnh Cũ Trong Ví', contentHtml: '<p>Ông Minh mở chiếc ví sờn cũ.</p>' },
      { chapterNumber: 2, heading: 'Chương 1: Bức Ảnh Cũ Trong Ví', contentHtml: '<p>Lễ tốt nghiệp bắt đầu dưới ánh đèn sân khấu rực rỡ.</p>' },
      { chapterNumber: 3, heading: storyTitle, contentHtml: '<p>Vị hiệu trưởng bất ngờ bước xuống hàng ghế cuối.</p>' },
    ],
    { storyTitle, language: 'vi' }
  );

  assert.equal(normalized[0].heading, 'Chương 1: Bức Ảnh Cũ Trong Ví');
  assert.ok(normalized[1].heading.startsWith('Chương 2: '));
  assert.ok(normalized[2].heading.startsWith('Chương 3: '));
  assert.notEqual(stripChapterHeadingPrefix(normalized[1].heading), 'Bức Ảnh Cũ Trong Ví');
  assert.notEqual(stripChapterHeadingPrefix(normalized[2].heading), storyTitle);
});

test('buildDistinctChapterWpTitle strips wrong Chapter 1 prefixes and avoids copying Story Title', () => {
  assert.equal(
    buildDistinctChapterWpTitle({
      chapterNumber: 4,
      chapterHeading: 'Chapter 1: The Secret Witness',
      storyTitle: 'The Bride Who Stopped Her Own Wedding',
      language: 'en',
    }),
    'Chapter 4: The Secret Witness'
  );

  const fallbackFromStoryDup = buildDistinctChapterWpTitle({
    chapterNumber: 3,
    chapterHeading: 'The Bride Who Stopped Her Own Wedding',
    storyTitle: 'The Bride Who Stopped Her Own Wedding',
    language: 'en',
  });
  assert.ok(fallbackFromStoryDup.startsWith('Chapter 3: '));
  assert.ok(!fallbackFromStoryDup.includes('The Bride Who Stopped Her Own Wedding'));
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
