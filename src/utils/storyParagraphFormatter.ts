/**
 * Automatic serialized-story paragraph & line-break formatter modeled on airy
 * web-novel reading cadence (e.g. testimony.treeiq.biz):
 * - Every spoken dialogue line (with its direct speaker tag) gets its own <p>.
 * - Short dramatic beats, pauses, questions, and reveals stand alone on their own <p>.
 * - Narrative paragraphs stay airy (1-2 sentences, max ~28 words) separated by clean blank lines.
 */

const ABBREV_MARKER = '\uE000';

const ABBREVIATION_PATTERNS: RegExp[] = [
  /\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Capt|Lt|Sgt|Det|Gen|Gov|Rev|Hon|Pres|vs|etc|No|Fig|Ch)\./gi,
  /\b([ap])\.(m)\./gi,
  /\b(U)\.(S)\.(A)?\./g,
  /\b([A-Z])\.(?=\s+[A-Z])/g,
];

function protectAbbreviations(text: string): string {
  let out = text;
  out = out.replace(ABBREVIATION_PATTERNS[0], `$1${ABBREV_MARKER}`);
  out = out.replace(ABBREVIATION_PATTERNS[1], `$1${ABBREV_MARKER}$2${ABBREV_MARKER}`);
  out = out.replace(ABBREVIATION_PATTERNS[2], (_, a, b, c) =>
    c ? `${a}${ABBREV_MARKER}${b}${ABBREV_MARKER}${c}${ABBREV_MARKER}` : `${a}${ABBREV_MARKER}${b}${ABBREV_MARKER}`
  );
  out = out.replace(ABBREVIATION_PATTERNS[3], `$1${ABBREV_MARKER}`);
  return out;
}

function restoreAbbreviations(text: string): string {
  return text.replace(new RegExp(ABBREV_MARKER, 'g'), '.');
}

function countWordsSimple(text: string): number {
  const clean = text.trim();
  return clean ? clean.split(/\s+/).filter(Boolean).length : 0;
}

function isDialogueQuoteStart(ch: string): boolean {
  return ch === '"' || ch === '“';
}

function isDialogueQuoteEnd(ch: string): boolean {
  return ch === '"' || ch === '”';
}

function isDialogueParagraph(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  return (
    t.startsWith('"') ||
    t.startsWith('“') ||
    /^[-–—]\s+\S/.test(t) ||
    /[“"][^”"]{2,}[”"]/.test(t)
  );
}

/**
 * Checks whether a trailing sentence after a closing quote is a dialogue
 * attribution tag (e.g. `she whispered.`, `Evelyn said quickly, stepping closer.`,
 * `Julian announced, his voice steady...`, `cô thì thầm.`).
 */
function isSpeakerAttributionSentence(sentence: string, quoteEndedWithComma: boolean): boolean {
  const s = sentence.trim();
  if (!s) return false;
  const words = countWordsSimple(s);

  // If the quote itself ended with a comma ("This wedding is over," ...), the immediate
  // following sentence is grammatically the continuation of that dialogue sentence.
  if (quoteEndedWithComma && words <= 28) {
    return true;
  }

  if (words > 18) return false;

  // Lowercase continuation right after closing quote ("He knew," she whispered.)
  if (/^[a-zà-ỹ]/u.test(s)) {
    return true;
  }

  // Capitalized Name / Pronoun + speech verb ("What was in it?" Amanda asked. / Julian announced...)
  return /^(?:[A-ZÀ-Ỹ][a-zà-ỹ'-]+(?:\s+[A-ZÀ-Ỹ][a-zà-ỹ'-]+)?|The\s+[a-z]+)\s+(?:said|asked|whispered|replied|answered|murmured|muttered|shouted|yelled|called|added|continued|snapped|sighed|groaned|laughed|cried|stammered|pleaded|demanded|insisted|announced|declared|instructed|told|sobbed|warned|hissed|gasped|breathed|begged|protested|blurted|explained|mumbled|snarled|spat|stuttered|choked|interrupted|nói|hỏi|đáp|thì thầm|khẽ nói|gọi|hét|nhắc|cười|thở dài|bảo|quát|gào|nức nở|cầu xin|tuyên bố|ra lệnh|cắt ngang|giải thích|lẩm bẩm|thốt lên)\b/u.test(
    s
  );
}

/**
 * Splits a block of plain prose into atomic sentence/dialogue segments while
 * keeping quoted dialogue intact (never breaking mid-quote).
 */
function tokenizeProseUnits(block: string): { text: string; isDialogue: boolean }[] {
  const protectedBlock = protectAbbreviations(block.replace(/\s+/g, ' ').trim());
  if (!protectedBlock) return [];

  // First extract quoted spans and plain spans without splitting inside quotes
  const rawPieces: { text: string; isQuote: boolean }[] = [];
  let i = 0;
  let plainBuf = '';

  while (i < protectedBlock.length) {
    const ch = protectedBlock[i];
    if (isDialogueQuoteStart(ch)) {
      // Find matching closing quote
      let j = i + 1;
      while (j < protectedBlock.length && !isDialogueQuoteEnd(protectedBlock[j])) {
        j++;
      }
      if (j < protectedBlock.length) {
        if (plainBuf.trim()) {
          rawPieces.push({ text: plainBuf.trim(), isQuote: false });
          plainBuf = '';
        }
        rawPieces.push({
          text: protectedBlock.slice(i, j + 1).trim(),
          isQuote: true,
        });
        i = j + 1;
        continue;
      }
    }
    plainBuf += ch;
    i++;
  }
  if (plainBuf.trim()) {
    rawPieces.push({ text: plainBuf.trim(), isQuote: false });
  }

  // Split plain pieces into individual sentences while preserving quotes intact
  const flatTokens: { text: string; isQuote: boolean }[] = [];
  for (const piece of rawPieces) {
    if (piece.isQuote) {
      flatTokens.push(piece);
    } else {
      const sents = piece.text
        .split(/(?<=[.!?…])\s+(?=[A-ZÀ-Ỹa-zà-ỹ\d])/u)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const s of sents) {
        flatTokens.push({ text: s, isQuote: false });
      }
    }
  }

  // Merge quotes with their direct speaker attribution tag (and split-quote continuations by the same speaker)
  const units: { text: string; isDialogue: boolean }[] = [];
  let idx = 0;
  while (idx < flatTokens.length) {
    const tok = flatTokens[idx];
    if (tok.isQuote) {
      let combined = tok.text;
      const quoteEndedWithComma = /,\s*["”]\s*$/.test(tok.text);
      idx++;
      // Attach immediate speaker tag if present ("He knew," she whispered. / "This wedding is over," Julian announced...)
      if (
        idx < flatTokens.length &&
        !flatTokens[idx].isQuote &&
        isSpeakerAttributionSentence(flatTokens[idx].text, quoteEndedWithComma)
      ) {
        const tagText = flatTokens[idx].text;
        combined = `${combined} ${tagText}`;
        idx++;
        // If the speaker immediately continues talking ("I'm a nurse," she said. "I should have known better."), keep together
        if (idx < flatTokens.length && flatTokens[idx].isQuote && /[,;:]\s*$/.test(tagText) === false) {
          // Only attach continuation quote when tag ends cleanly after mid-turn beat (like `Tessa said.` or `she said,`)
          if (countWordsSimple(combined) + countWordsSimple(flatTokens[idx].text) <= 46) {
            combined = `${combined} ${flatTokens[idx].text}`;
            idx++;
          }
        } else if (idx < flatTokens.length && flatTokens[idx].isQuote) {
          // Comma/colon tag ("Amanda," he said quietly, "where did your father work?")
          combined = `${combined} ${flatTokens[idx].text}`;
          idx++;
        }
      }
      units.push({ text: restoreAbbreviations(combined), isDialogue: true });
    } else {
      // Check if plain token ends with a colon introducing an immediate quote (e.g. `Cô nói nhỏ:` + `"Em không sao."`)
      if (
        /:\s*$/.test(tok.text) &&
        countWordsSimple(tok.text) <= 7 &&
        idx + 1 < flatTokens.length &&
        flatTokens[idx + 1].isQuote
      ) {
        const merged = `${tok.text} ${flatTokens[idx + 1].text}`;
        units.push({ text: restoreAbbreviations(merged), isDialogue: true });
        idx += 2;
      } else {
        units.push({
          text: restoreAbbreviations(tok.text),
          isDialogue: /^[-–—]\s+\S/.test(tok.text),
        });
        idx++;
      }
    }
  }

  return units;
}

/**
 * Splits an array of raw story paragraphs or plain prose lines into airy,
 * testimony.treeiq.biz-style web-novel paragraphs:
 * - Dialogue always starts on its own paragraph.
 * - Short dramatic beats (<= 8 words), questions, and standalone revelations break onto their own paragraph.
 * - Longer narrative sentences stay 1 sentence per paragraph; only short-medium related narrative sentences
 *   (9-15 words) combine up to 28 words max so every paragraph stays crisp (1-3 lines).
 */
export function splitStoryIntoAiryParagraphs(paragraphs: string[]): string[] {
  const result: string[] = [];

  for (const raw of paragraphs) {
    const lineBlocks = String(raw || '')
      .split(/\r?\n+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    for (const block of lineBlocks) {
      const units = tokenizeProseUnits(block);
      let buffer = '';
      let bufferSentCount = 0;

      const flush = () => {
        if (buffer) {
          result.push(buffer);
          buffer = '';
          bufferSentCount = 0;
        }
      };

      for (const unit of units) {
        const text = unit.text.trim();
        if (!text) continue;

        const words = countWordsSimple(text);
        const isPunchyBeat = words <= 8 || /[?!]$/.test(text);

        // Dialogue ALWAYS gets its own paragraph
        if (unit.isDialogue || isDialogueParagraph(text)) {
          flush();
          result.push(text);
          continue;
        }

        // Punchy dramatic beats / questions ALWAYS stand alone for pacing impact
        if (isPunchyBeat) {
          flush();
          result.push(text);
          continue;
        }

        // Handle ultra-long single run-on sentences (> 42 words) by splitting gently at a clause boundary
        if (words > 42) {
          flush();
          const clauseParts = text.split(/(?<=[;—–]|,\s+(?:and|but|yet|while|because|nhưng|và|khi|trước khi|rồi))\s+/i);
          if (clauseParts.length > 1) {
            let chunk = '';
            for (const part of clauseParts) {
              const cand = chunk ? `${chunk} ${part}` : part;
              if (chunk && countWordsSimple(cand) > 30) {
                result.push(chunk.trim());
                chunk = part;
              } else {
                chunk = cand;
              }
            }
            if (chunk.trim()) result.push(chunk.trim());
          } else {
            result.push(text);
          }
          continue;
        }

        // Medium-long standalone sentence (>= 16 words) stands cleanly on its own line
        if (words >= 16) {
          flush();
          result.push(text);
          continue;
        }

        // Pair at most 2 short-medium narrative sentences (9-15 words) when combined <= 28 words
        if (buffer && bufferSentCount < 2 && countWordsSimple(buffer) + words <= 28) {
          buffer = `${buffer} ${text}`;
          bufferSentCount += 1;
          flush();
        } else {
          flush();
          buffer = text;
          bufferSentCount = 1;
        }
      }

      flush();
    }
  }

  return result;
}

function escapeHtmlText(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Automatically formats either plain text or HTML chapter content into clean,
 * airy <p>...</p>\n\n<p>...</p> story paragraphs matching testimony.treeiq.biz pacing.
 * Preserves headings (<h2>, <h3>), figures/images, horizontal dividers, and centered scene breaks.
 */
export function formatStoryHtmlWithAiryBreaks(htmlOrText: string): string {
  const raw = String(htmlOrText || '').trim();
  if (!raw) return '';

  // Plain text input (no HTML tags)
  if (!/<[a-z][\s\S]*>/i.test(raw)) {
    return splitStoryIntoAiryParagraphs([raw])
      .map((line) => `<p>${escapeHtmlText(line)}</p>`)
      .join('\n\n');
  }

  // Convert bare <br> line breaks inside paragraphs and split dense <p> blocks cleanly
  const normalized = raw
    .replace(/<p(\b[^>]*)>([\s\S]*?)<\/p>/gi, (fullMatch, attrs, inner) => {
      if (
        /<(img|figure|iframe|video|table|ul|ol|h[1-6])/i.test(inner) ||
        /text-align:\s*center/i.test(attrs || '') ||
        /^\s*\*\s*\*\s*\*\s*$/.test(inner.replace(/<[^>]*>/g, '').trim())
      ) {
        return fullMatch;
      }

      const plain = inner
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&quot;/gi, '"')
        .replace(/&#039;|&#39;/gi, "'")
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .trim();

      if (!plain) return '';

      const chunks = splitStoryIntoAiryParagraphs([plain]);
      if (chunks.length === 0) return '';
      return chunks.map((line) => `<p${attrs || ''}>${escapeHtmlText(line)}</p>`).join('\n\n');
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return normalized;
}
