/**
 * Pure utilities for validating, sanitizing, and deriving unique, complete,
 * story-specific titles & summaries so no two stories share a generic placeholder
 * or end mid-clause (e.g. "...in Front", "...Opened The").
 */

const GENERIC_TITLE_PATTERNS: RegExp[] = [
  /^a\s+story\s+worth\s+remembering$/i,
  /^câu\s+chuyện\s+đặc\s+biệt\s+hôm\s+nay$/i,
  /^truyện\s+chưa\s+đặt\s+tên$/i,
  /^untitled(?:\s+story)?$/i,
  /^(?:my\s+|a\s+|the\s+)?(?:short\s+)?story$/i,
  /^(?:youtube(?:\s+shorts?)?|tiktok)\s*(?:video|story|short)?(?:\s*\([^)]+\))?$/i,
  /^tiktok\s+@[\w.-]+(?:\s*\([^)]+\))?$/i,
  /^video\s+(?:youtube|tiktok)\s*\([^)]+\)$/i,
  /^(?:chapter|chương)\s*\d+(?:\s*[:\-–—].*)?$/i,
  /^https?:\/\/\S+$/i,
];

const DANGLING_END_WORDS = new Set([
  // English articles, prepositions, conjunctions, auxiliaries & dangling modifiers
  'a', 'an', 'the', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'without', 'by',
  'from', 'into', 'onto', 'over', 'under', 'about', 'after', 'before', 'until',
  'while', 'when', 'where', 'and', 'but', 'or', 'nor', 'so', 'yet', 'because',
  'that', 'which', 'who', 'whom', 'whose', 'as', 'than', 'if', 'unless',
  'my', 'your', 'his', 'her', 'its', 'our', 'their', 'this', 'these', 'those',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had',
  'did', 'does', 'will', 'would', 'could', 'should', 'can', 'may', 'might',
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
 * a raw URL, a social-handle placeholder, or ends mid-clause on a dangling word.
 */
export function isGenericOrWeakStoryTitle(rawTitle: string): boolean {
  const raw = String(rawTitle || '').trim();
  if (!raw) return true;
  if (/(?:\.{2,}|…)$/.test(raw)) return true;

  const cleaned = sanitizeStoryTitle(raw, 160);
  if (!cleaned || cleaned.length < 8) return true;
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

/**
 * Derives a clean, complete, story-specific fallback summary from actual story content.
 */
export function deriveFallbackStorySummary(params: {
  plotSummary?: string;
  sourceText?: string;
  topic?: string;
  language: 'en' | 'vi';
}): string {
  const candidates = [params.plotSummary, params.sourceText, params.topic]
    .map((s) => stripHtmlSimple(s || ''))
    .filter(Boolean);

  for (const text of candidates) {
    const sentences = text
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 18);
    if (sentences.length >= 2) {
      return sentences.slice(0, 3).join(' ').slice(0, 320).trim();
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
 * Never returns a single hardcoded title for all stories and never cuts mid-clause.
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

  // 2. Otherwise extract the strongest complete sentence/clause from plotSummary, topic, or sourceText
  const candidates = [params.plotSummary, params.topic, params.sourceText]
    .map((s) => stripHtmlSimple(s || ''))
    .filter(Boolean);

  for (const text of candidates) {
    const sentences = text
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 18);

    for (const rawCandidate of sentences.slice(0, 4)) {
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

  // 3. Absolute last resort: unique timestamped label instead of identical title collisions
  const stamp = new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '');
  return isVi ? `Bước Ngoặt Định Mệnh #${stamp}` : `An Unforgettable Turning Point #${stamp}`;
}
