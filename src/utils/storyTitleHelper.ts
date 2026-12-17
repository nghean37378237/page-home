/**
 * Pure utilities for validating, sanitizing, and deriving unique, complete,
 * story-specific titles & summaries so no two stories share a generic placeholder
 * or end mid-clause (e.g. "...in Front", "...Opened The").
 */

const GENERIC_TITLE_PATTERNS: RegExp[] = [
  /^a\s+story\s+worth\s+remembering$/i,
  /^an\s+unforgettable\s+turning\s+point(?:\s*#[\w-]+)?$/i,
  /^bước\s+ngoặt\s+định\s+mệnh(?:\s*#[\w-]+)?$/i,
  /^câu\s+chuyện\s+đặc\s+biệt\s+hôm\s+nay$/i,
  /^truyện\s+chưa\s+đặt\s+tên$/i,
  /^untitled(?:\s+story)?$/i,
  /^(?:my\s+|a\s+|the\s+)?(?:short\s+)?story$/i,
  /^(?:youtube(?:\s+shorts?)?|tiktok)\s*(?:video|story|short)?(?:\s*\([^)]+\))?$/i,
  /^tiktok\s+@[\w.-]+(?:\s*\([^)]+\))?$/i,
  /^video\s+(?:youtube|tiktok)\s*\([^)]+\)$/i,
  /^(?:chapter|chương)\s*\d+(?:\s*\([^)]*\))?(?:\s*[:\-–—].*)?$/i,
  /^where\s+everything\s+began$/i,
  /^khởi\s+nguồn\s+câu\s+chuyện$/i,
  /^the\s+room\s+fell\s+completely\s+silent\b/i,
  /^his\s+fingers\s+tightened\s+slightly\b/i,
  /^outside,\s*the\s+fading\s+afternoon\s+light\b/i,
  /^căn\s+phòng\s+bỗng\s+lặng\s+đi\s+hoàn\s+toàn\b/i,
  /^bàn\s+tay\s+anh\s+khẽ\s+siết\s+chặt\b/i,
  /^enjoy\s+the\s+videos\s+and\s+music\s+you\s+love\b/i,
  /^https?:\/\/\S+$/i,
];

const BOILERPLATE_TEXT_PATTERNS: RegExp[] = [
  /the room fell completely silent,\s*save for the steady ticking of the wall clock/i,
  /his fingers tightened slightly against the edge of the table as his eyes drifted/i,
  /căn phòng bỗng lặng đi hoàn toàn,\s*chỉ còn tiếng đồng hồ tích tắc/i,
  /bàn tay anh khẽ siết chặt lại bên mép bàn,\s*ánh mắt hướng về phía khung cửa sổ/i,
  /enjoy the videos and music you love,\s*upload original content,\s*and share it all with friends/i,
];

/**
 * Returns true if the supplied text/HTML is known static fallback boilerplate
 * or YouTube's default placeholder description rather than real story content.
 */
export function isBoilerplateStoryText(input: string): boolean {
  const plain = stripHtmlSimple(input);
  if (!plain) return false;
  return BOILERPLATE_TEXT_PATTERNS.some((rx) => rx.test(plain));
}

const DANGLING_END_WORDS = new Set([
  // English articles, prepositions, conjunctions, auxiliaries & dangling modifiers
  'a', 'an', 'the', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'without', 'by',
  'from', 'into', 'onto', 'over', 'under', 'about', 'after', 'before', 'until',
  'while', 'when', 'where', 'and', 'but', 'or', 'nor', 'so', 'yet', 'because',
  'that', 'which', 'who', 'whom', 'whose', 'as', 'than', 'if', 'unless',
  'my', 'your', 'his', 'her', 'its', 'our', 'their', 'this', 'these', 'those',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had',
  'did', 'does', 'will', 'would', 'could', 'should', 'can', 'may', 'might',
  // Abbreviations that must never end a headline
  'mr', 'mrs', 'ms', 'dr', 'st', 'prof', 'sr', 'jr',
  // Vietnamese dangling function words
  'của', 'và', 'nhưng', 'hoặc', 'khi', 'trước', 'sau', 'với', 'cho', 'trong',
  'tại', 'về', 'để', 'là', 'bị', 'được', 'mà', 'thì', 'rồi', 'những', 'các',
  'một', 'như', 'nếu', 'vì', 'bởi', 'từ', 'đến', 'vào', 'ra', 'lên', 'xuống',
]);

const DANGLING_MULTIWORD_ENDINGS: RegExp[] = [
  /\bin\s+front$/i,
  /\bin\s+the\s+middle$/i,
  /\bon\s+the\s+verge$/i,
  /\bin\s+spite$/i,
  /\binstead$/i,
  /\bbecause$/i,
  /\baccording$/i,
  /\bout$/i,
  /\btrước\s+mặt$/i,
  /\bở\s+giữa$/i,
];

/**
 * Returns true if a title ends mid-clause on a dangling preposition, article,
 * conjunction, possessive, or unfinished phrase (e.g. "...Kicked the Wrong Maid in Front",
 * "...Then He Opened The", "...With Video of Who Slipped").
 */
export function hasDanglingIncompleteEnding(rawTitle: string): boolean {
  const cleaned = String(rawTitle || '')
    .replace(/["”'’)\]]+$/g, '')
    .trim();
  if (!cleaned) return true;
  if (/(?:\.{2,}|…|[,;:\-–—])$/.test(cleaned)) return true;

  if (DANGLING_MULTIWORD_ENDINGS.some((rx) => rx.test(cleaned))) {
    return true;
  }

  const words = cleaned
    .replace(/[.!?]+$/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return true;
  const lastWord = words[words.length - 1].toLowerCase().replace(/^[^a-zà-ỹ0-9]+|[^a-zà-ỹ0-9]+$/giu, '');
  if (DANGLING_END_WORDS.has(lastWord)) {
    return true;
  }

  return false;
}

/**
 * Removes emojis, hashtags, enclosing quotes, and "Title:" prefixes, then trims
 * cleanly on a word boundary so titles are never cut mid-word.
 */
export function sanitizeStoryTitle(rawTitle: string, maxChars = 155): string {
  let text = String(rawTitle || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^(?:title|story\s*title|tiêu\s*đề(?:\s*truyện)?)\s*[:\-–—]\s*/i, '')
    .replace(/(?:^|\s)#[\p{L}\p{N}_-]+/gu, ' ')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip matching outer quotes
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith('“') && text.endsWith('”')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }

  // Strip trailing stray punctuation that looks unfinished (keep ? and !)
  text = text.replace(/[\s,;:–—-]+$/g, '').trim();

  // Convert full ALL-CAPS shouting titles into natural Title Case
  const lettersOnly = text.replace(/[^\p{L}]/gu, '');
  if (lettersOnly.length >= 12 && lettersOnly === lettersOnly.toUpperCase()) {
    text = toNaturalTitleCase(text);
  }

  if (text.length > maxChars) {
    const slice = text.slice(0, maxChars);
    const lastSpace = slice.lastIndexOf(' ');
    text = (lastSpace >= Math.floor(maxChars * 0.55) ? slice.slice(0, lastSpace) : slice)
      .replace(/[\s,;:–—-]+$/g, '')
      .trim();
  }

  return text;
}

function toNaturalTitleCase(input: string): string {
  const minorWords = new Set([
    'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'into',
    'nor', 'of', 'on', 'or', 'over', 'per', 'the', 'to', 'up', 'via', 'with',
  ]);
  const words = input.toLowerCase().split(/\s+/);
  return words
    .map((word, idx) => {
      if (!word) return '';
      if (idx > 0 && idx < words.length - 1 && minorWords.has(word)) {
        return word;
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

/**
 * Returns true if the title is blank, too short, a known generic placeholder,
 * a raw URL, a social-handle placeholder, boilerplate text, or ends mid-clause on a dangling word.
 */
export function isGenericOrWeakStoryTitle(rawTitle: string): boolean {
  const raw = String(rawTitle || '').trim();
  if (!raw) return true;
  if (/(?:\.{2,}|…)$/.test(raw)) return true;

  const cleaned = sanitizeStoryTitle(raw, 160);
  if (!cleaned || cleaned.length < 8) return true;
  if (isBoilerplateStoryText(cleaned)) return true;
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  if (wordCount < 3) return true;
  if (GENERIC_TITLE_PATTERNS.some((pattern) => pattern.test(cleaned))) return true;
  if (hasDanglingIncompleteEnding(cleaned)) return true;
  return false;
}

function stripHtmlSimple(input: string): string {
  return String(input || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeComparisonKey(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Removes leading "Chapter N (Main Story):" / "Chương N (Nội dung chính):" prefixes
 * to inspect the actual chapter scene subtitle.
 */
export function stripChapterHeadingPrefix(rawHeading: string): string {
  return String(rawHeading || '')
    .replace(
      /^(?:chapter|chương|part|phần)\s*\d+\s*(?:\([^)]*\))?\s*(?:[:\-–—.|]\s*)?/i,
      ''
    )
    .replace(/^\((?:main\s*story|nội\s*dung\s*chính)\)\s*(?:[:\-–—.|]\s*)?/i, '')
    .trim();
}

const GENERIC_CHAPTER_SUBTITLES = new Set([
  'main story',
  'noi dung chinh',
  'continuation',
  'dien bien tiep theo',
  'the next turning point',
  'next chapter',
  'chuong tiep theo',
  'opening',
  'intro',
  'introduction',
  'where everything began',
  'khoi nguon cau chuyen',
]);

const DISTINCT_EN_SUBTITLE_FALLBACKS = [
  'The First Spark',
  'Shadows in the Hallway',
  'A Quiet Warning',
  'The Unspoken Clue',
  'Behind Closed Doors',
  'Cracks in the Facade',
  'A Sudden Witness',
  'The Forgotten Letter',
  'Breaking the Silence',
  'An Unexpected Ally',
  'Crossing the Line',
  'The Hidden Recording',
  'When Masks Fall',
  'The Midnight Call',
  'A Hard Choice',
  'No Way Back',
  'The Room Goes Still',
  'The Full Confession',
  'After the Reckoning',
  'A New Beginning',
];

const DISTINCT_VI_SUBTITLE_FALLBACKS = [
  'Khởi Đầu Biến Cố',
  'Dấu Hiệu Lạ Thường',
  'Lời Nhắc Nhở Âm Thầm',
  'Manh Mối Bị Bỏ Quên',
  'Bí Mật Sau Cánh Cửa',
  'Vết Nứt Đầu Tiên',
  'Nhân Chứng Bất Ngờ',
  'Tờ Giấy Bị Giấu Kín',
  'Phá Vỡ Sự Im Lặng',
  'Đồng Minh Không Ngờ',
  'Giới Hạn Bị Vượt Qua',
  'Bằng Chứng Phơi Bày',
  'Khi Lớp Mặt Nạ Rơi Xuống',
  'Cuộc Gọi Lúc Nửa Đêm',
  'Lựa Chọn Khó Khăn',
  'Không Thể Quay Đầu',
  'Khoảnh Khắc Đối Mặt',
  'Lời Thú Nhận Muộn Màng',
  'Cái Giá Phải Trả',
  'Bình Yên Sau Giông Bão',
];

function splitStorySentences(plain: string): string[] {
  const placeholder = '\u0000';
  const protectedText = String(plain || '').replace(
    /\b(Mr|Mrs|Ms|Dr|St|Prof|Sr|Jr|Capt|Lt|Sgt|Gen)\.(?=\s)/gi,
    `$1${placeholder}`
  );
  return protectedText
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.replaceAll(placeholder, '.').trim())
    .filter(Boolean);
}

function deriveSubtitleFromChapterHtml(
  contentHtml: string,
  language: 'en' | 'vi'
): string {
  const plain = stripHtmlSimple(contentHtml);
  if (!plain || isBoilerplateStoryText(plain)) return '';

  const sentences = splitStorySentences(plain)
    .map((s) => s.replace(/^[“"']+|[”"']+$/g, '').trim())
    .filter((s) => s.length >= 16 && !isBoilerplateStoryText(s));

  for (const sentence of sentences.slice(0, 5)) {
    const firstClause = sentence.split(/[,;—–:]/)[0]?.trim() || sentence;
    const clauseWords = firstClause.replace(/[.!?…]+$/g, '').split(/\s+/).filter(Boolean);
    const chosenWords =
      clauseWords.length >= 3 && clauseWords.length <= 7
        ? clauseWords
        : sentence.replace(/[.!?…]+$/g, '').split(/\s+/).filter(Boolean).slice(0, 6);
    if (chosenWords.length < 3) continue;
    const candidate = sanitizeStoryTitle(chosenWords.join(' '), 54);
    if (
      candidate.length >= 10 &&
      !hasDanglingIncompleteEnding(candidate) &&
      !isBoilerplateStoryText(candidate)
    ) {
      return language === 'en' ? toNaturalTitleCase(candidate) : candidate;
    }
  }
  return '';
}

export interface ChapterHeadingInput {
  chapterNumber: number;
  heading: string;
  contentHtml?: string;
}

/**
 * Ensures EVERY chapter (1..N) has a clean, properly numbered, UNIQUE heading:
 * - Never lets Chapter 2..N reuse Chapter 1's heading/subtitle or copy the Story Title.
 * - Strips mistaken "Chapter 1" prefixes from later chapters.
 * - Guarantees no two chapters in the same story share the same title.
 */
export function normalizeAndDeduplicateChapterHeadings<T extends ChapterHeadingInput>(
  chapters: T[],
  options: {
    storyTitle?: string;
    language: 'en' | 'vi';
  }
): T[] {
  const isVi = options.language === 'vi';
  const storyTitleKey = normalizeComparisonKey(stripChapterHeadingPrefix(options.storyTitle || ''));
  const usedSubtitleKeys = new Set<string>();
  const fallbackPool = isVi ? DISTINCT_VI_SUBTITLE_FALLBACKS : DISTINCT_EN_SUBTITLE_FALLBACKS;

  return chapters.map((ch, idx) => {
    const chNum = Math.max(1, Number(ch.chapterNumber || idx + 1));
    const rawHeading = String(ch.heading || '').trim();
    const cleanedSub = sanitizeStoryTitle(stripChapterHeadingPrefix(rawHeading), 72);
    const cleanedKey = normalizeComparisonKey(cleanedSub);

    const isInvalidSubtitle =
      !cleanedSub ||
      cleanedSub.length < 3 ||
      GENERIC_CHAPTER_SUBTITLES.has(cleanedKey) ||
      isBoilerplateStoryText(cleanedSub) ||
      (storyTitleKey.length >= 10 && cleanedKey === storyTitleKey) ||
      usedSubtitleKeys.has(cleanedKey);

    let chosenSubtitle = isInvalidSubtitle ? '' : cleanedSub;

    if (!chosenSubtitle && ch.contentHtml) {
      const fromBody = deriveSubtitleFromChapterHtml(ch.contentHtml, options.language);
      const fromBodyKey = normalizeComparisonKey(fromBody);
      if (
        fromBody &&
        fromBodyKey &&
        fromBodyKey !== storyTitleKey &&
        !usedSubtitleKeys.has(fromBodyKey)
      ) {
        chosenSubtitle = fromBody;
      }
    }

    if (!chosenSubtitle) {
      for (let offset = 0; offset < fallbackPool.length; offset++) {
        const candidate = fallbackPool[(chNum - 1 + offset) % fallbackPool.length];
        const candidateKey = normalizeComparisonKey(candidate);
        if (!usedSubtitleKeys.has(candidateKey) && candidateKey !== storyTitleKey) {
          chosenSubtitle = candidate;
          break;
        }
      }
      if (!chosenSubtitle) {
        chosenSubtitle = isVi ? `Diễn Biến Phần ${chNum}` : `Part ${chNum}`;
      }
    }

    usedSubtitleKeys.add(normalizeComparisonKey(chosenSubtitle));

    const formattedHeading = isVi
      ? `Chương ${chNum}: ${chosenSubtitle}`
      : `Chapter ${chNum}: ${chosenSubtitle}`;

    return {
      ...ch,
      chapterNumber: chNum,
      heading: formattedHeading,
    };
  });
}

/**
 * Formats the final WordPress post_title for a linked chapter (np_chapter, Chapter 2..N),
 * guaranteeing it NEVER duplicates Chapter 1's title or omits the chapter number.
 */
export function buildDistinctChapterWpTitle(params: {
  chapterNumber: number;
  chapterHeading?: string;
  storyTitle?: string;
  language?: 'en' | 'vi';
}): string {
  const chNum = Math.max(1, Number(params.chapterNumber || 2));
  const isVi = params.language === 'vi';
  const rawHeading = String(params.chapterHeading || '').trim();
  const storyKey = normalizeComparisonKey(params.storyTitle || '');
  const sub = sanitizeStoryTitle(stripChapterHeadingPrefix(rawHeading), 85);
  const subKey = normalizeComparisonKey(sub);

  const validSub =
    sub &&
    sub.length >= 3 &&
    !GENERIC_CHAPTER_SUBTITLES.has(subKey) &&
    !isBoilerplateStoryText(sub) &&
    (storyKey.length < 10 || subKey !== storyKey)
      ? sub
      : '';

  if (validSub) {
    return isVi ? `Chương ${chNum}: ${validSub}` : `Chapter ${chNum}: ${validSub}`;
  }

  const fallbackPool = isVi ? DISTINCT_VI_SUBTITLE_FALLBACKS : DISTINCT_EN_SUBTITLE_FALLBACKS;
  const fallbackSub = fallbackPool[(chNum - 1) % fallbackPool.length];
  return isVi ? `Chương ${chNum}: ${fallbackSub}` : `Chapter ${chNum}: ${fallbackSub}`;
}

/**
 * Extracts a balanced multi-part excerpt (beginning + middle + ending) from a full
 * multi-chapter story so the final title & summary AI step sees the complete arc.
 */
export function buildFullStoryDigestForSummary(
  chaptersOrHtml: { chapterNumber?: number; heading?: string; contentHtml: string }[] | string,
  maxTotalChars = 5200
): string {
  if (typeof chaptersOrHtml === 'string') {
    const plain = stripHtmlSimple(chaptersOrHtml);
    if (plain.length <= maxTotalChars) return plain;
    const head = Math.floor(maxTotalChars * 0.45);
    const mid = Math.floor(maxTotalChars * 0.25);
    const tail = maxTotalChars - head - mid;
    const midStart = Math.max(head, Math.floor((plain.length - mid) / 2));
    return [
      plain.slice(0, head).trim(),
      '...',
      plain.slice(midStart, midStart + mid).trim(),
      '...',
      plain.slice(-tail).trim(),
    ].join('\n\n');
  }

  const list = chaptersOrHtml.filter((c) => stripHtmlSimple(c.contentHtml).length > 0);
  if (list.length === 0) return '';

  const perChapterBudget = Math.max(360, Math.floor(maxTotalChars / list.length));
  return list
    .map((ch, idx) => {
      const plain = stripHtmlSimple(ch.contentHtml);
      const label = ch.heading ? `${ch.heading}` : `Chapter ${ch.chapterNumber || idx + 1}`;
      if (plain.length <= perChapterBudget) {
        return `[${label}]\n${plain}`;
      }
      const half = Math.floor(perChapterBudget / 2);
      return `[${label}]\n${plain.slice(0, half).trim()} ... ${plain.slice(-half).trim()}`;
    })
    .join('\n\n')
    .slice(0, maxTotalChars);
}

function stripDigestHeaders(text: string): string {
  return String(text || '')
    .replace(/\[(?:chapter|chương)[^\]]*\]\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Derives a clean, complete, story-specific fallback summary from actual story content,
 * skipping any boilerplate sentences or "[Chapter N]" labels.
 */
export function deriveFallbackStorySummary(params: {
  plotSummary?: string;
  sourceText?: string;
  topic?: string;
  language: 'en' | 'vi';
}): string {
  const candidates = [params.plotSummary, params.sourceText, params.topic]
    .map((s) => stripDigestHeaders(stripHtmlSimple(s || '')))
    .filter((s) => Boolean(s) && !isBoilerplateStoryText(s));

  for (const text of candidates) {
    const sentences = splitStorySentences(text)
      .filter((s) => s.length >= 18 && !isBoilerplateStoryText(s));
    if (sentences.length >= 2) {
      return sentences.slice(0, 3).join(' ').slice(0, 320).trim();
    }
    if (sentences.length === 1) {
      return sentences[0].slice(0, 260).trim();
    }
    if (text.length >= 30) {
      return text.slice(0, 260).trim();
    }
  }
  return '';
}

/**
 * Derives a clean, complete, story-specific fallback title from actual story content,
 * video plot summary, video title, or topic whenever AI is unavailable.
 * Never returns a single hardcoded title, never copies Chapter 1's heading label,
 * never picks boilerplate filler, and never cuts mid-clause.
 */
export function deriveFallbackStoryTitle(params: {
  plotSummary?: string;
  sourceText?: string;
  videoTitle?: string;
  topic?: string;
  language: 'en' | 'vi';
}): string {
  const isVi = params.language === 'vi';

  // 1. Prefer a clean, complete, non-generic video title ONLY if it is NOT truncated/dangling
  const cleanedVideo = sanitizeStoryTitle(params.videoTitle || '', 130);
  if (
    cleanedVideo &&
    !isGenericOrWeakStoryTitle(cleanedVideo) &&
    cleanedVideo.length >= 16
  ) {
    return cleanedVideo;
  }

  // 2. Otherwise extract the strongest complete sentence/clause from plotSummary, topic, or real story body
  const candidates = [params.plotSummary, params.topic, params.sourceText]
    .map((s) => stripDigestHeaders(stripHtmlSimple(s || '')))
    .filter((s) => Boolean(s) && !isBoilerplateStoryText(s));

  for (const text of candidates) {
    const sentences = splitStorySentences(text)
      .filter((s) => s.length >= 18 && !isBoilerplateStoryText(s));

    for (const rawCandidate of sentences.slice(0, 5)) {
      let headline = sanitizeStoryTitle(rawCandidate.replace(/^[“"][^”"]+[”"]\s*/, ''), 120);
      if (!headline || isGenericOrWeakStoryTitle(headline)) {
        headline = sanitizeStoryTitle(rawCandidate, 120);
      }
      headline = headline.replace(/\.+$/, '').trim();
      if (headline && !isGenericOrWeakStoryTitle(headline)) {
        return headline;
      }
    }
  }

  // 3. Last resort: unique timestamped title (never a static colliding string)
  const stamp = new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '');
  return isVi ? `Hồ Sơ Câu Chuyện #${stamp}` : `Untold Story Archive #${stamp}`;
}
