/**
 * Pure utilities for validating, sanitizing, and deriving unique, complete,
 * story-specific titles so no two stories share a generic placeholder title
 * (e.g. "A Story Worth Remembering") or get chopped mid-word.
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
 * a raw URL, or a social-handle placeholder.
 */
export function isGenericOrWeakStoryTitle(rawTitle: string): boolean {
  const cleaned = sanitizeStoryTitle(rawTitle, 140);
  if (!cleaned || cleaned.length < 6) return true;
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  if (wordCount < 2) return true;
  return GENERIC_TITLE_PATTERNS.some((pattern) => pattern.test(cleaned));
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
 * Derives a clean, complete, story-specific fallback title from actual story content,
 * video plot summary, video title, or topic whenever AI is unavailable.
 * Never returns a single hardcoded title for all stories and never cuts mid-word.
 */
export function deriveFallbackStoryTitle(params: {
  plotSummary?: string;
  sourceText?: string;
  videoTitle?: string;
  topic?: string;
  language: 'en' | 'vi';
}): string {
  const isVi = params.language === 'vi';

  // 1. Prefer a clean, non-generic video title if it looks like a real story headline
  const cleanedVideo = sanitizeStoryTitle(params.videoTitle || '', 110);
  if (cleanedVideo && !isGenericOrWeakStoryTitle(cleanedVideo) && cleanedVideo.length >= 12) {
    return cleanedVideo;
  }

  // 2. Otherwise extract the strongest opening sentence/clause from plotSummary, topic, or sourceText
  const candidates = [params.plotSummary, params.topic, params.sourceText]
    .map((s) => stripHtmlSimple(s || ''))
    .filter(Boolean);

  for (const text of candidates) {
    const firstSentence = text
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .find((s) => s.length >= 16);

    const rawCandidate = firstSentence || text;
    // Drop leading quoted speech if it makes an awkward headline, or clean it nicely
    let headline = sanitizeStoryTitle(rawCandidate.replace(/^[“"][^”"]+[”"]\s*/, ''), 95);
    if (!headline || isGenericOrWeakStoryTitle(headline)) {
      headline = sanitizeStoryTitle(rawCandidate, 95);
    }

    // Remove trailing period for headline style
    headline = headline.replace(/\.+$/, '').trim();

    if (headline && !isGenericOrWeakStoryTitle(headline)) {
      return headline;
    }
  }

  // 3. Absolute last resort: unique timestamped label instead of identical title collisions
  const stamp = new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '');
  return isVi ? `Câu Chuyện Kịch Tính #${stamp}` : `Untold Turning Point #${stamp}`;
}
