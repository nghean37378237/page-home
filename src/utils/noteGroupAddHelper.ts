import {
  BlockStatus,
  InteractionQuality,
  LikeCountStatus,
  PageRecord,
  PageStatus,
  PostingMethod,
} from '../types';
import {
  buildFullViaString,
  getCleanBmName,
  parseSupplementalViaInput,
} from './helpers';
import {
  NoteGroupSource,
  normalizeNoteGroupKey,
  normalizeViaAdminNoteKey,
  sanitizeViaAdminNote,
} from './viaAdminNoteHelper';

export interface ParsedQuickPageLine {
  pageName: string;
  pageLink: string;
}

export interface ParsedQuickViaInput {
  viaUid: string;
  fullVia: string;
  pass: string;
  twoFa: string;
  email: string;
  emailPass: string;
  hasCredentials: boolean;
}

const MAX_PAGE_NAME_LENGTH = 200;
const MAX_PAGE_LINK_LENGTH = 500;

function isLikelyUrl(value: string): boolean {
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) || /^(www\.)?(facebook|fb)\.com\//i.test(trimmed);
}

function normalizePageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withScheme.slice(0, MAX_PAGE_LINK_LENGTH);
}

function derivePageNameFromUrl(url: string, fallbackIndex: number): string {
  try {
    const parsed = new URL(url);
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^\d+$/.test(idParam)) {
      return `Page ${idParam}`.slice(0, MAX_PAGE_NAME_LENGTH);
    }
    const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (cleanPath && cleanPath.toLowerCase() !== 'profile.php') {
      const slug = decodeURIComponent(cleanPath.split('/')[0] || '').replace(/[._-]+/g, ' ').trim();
      if (slug) {
        return slug.slice(0, MAX_PAGE_NAME_LENGTH);
      }
    }
  } catch {
    // Fallback below
  }
  return `Page ${fallbackIndex}`.slice(0, MAX_PAGE_NAME_LENGTH);
}

/**
 * Parses multi-line quick page input into clean `{ pageName, pageLink }` entries.
 * Supports:
 * - `Page Name`
 * - `Page Name | https://facebook.com/...` (or tab-separated)
 * - `https://facebook.com/... | Page Name`
 * - `https://facebook.com/...`
 */
export function parseQuickPageLines(rawText: string): ParsedQuickPageLine[] {
  const lines = String(rawText ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n');

  const results: ParsedQuickPageLine[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const parts = trimmed
      .split(/\||\t/)
      .map((p) => p.trim())
      .filter(Boolean);

    let pageName = '';
    let pageLink = '';

    if (parts.length >= 2) {
      const firstIsUrl = isLikelyUrl(parts[0]);
      const secondIsUrl = isLikelyUrl(parts[1]);
      if (firstIsUrl && !secondIsUrl) {
        pageLink = normalizePageUrl(parts[0]);
        pageName = parts[1];
      } else if (secondIsUrl) {
        pageName = parts[0];
        pageLink = normalizePageUrl(parts[1]);
      } else {
        pageName = parts[0];
        pageLink = '';
      }
    } else if (isLikelyUrl(trimmed)) {
      pageLink = normalizePageUrl(trimmed);
      pageName = derivePageNameFromUrl(pageLink, results.length + 1);
    } else {
      pageName = trimmed;
    }

    const safeName = pageName.trim().slice(0, MAX_PAGE_NAME_LENGTH);
    if (!safeName) continue;

    const safeLink = (
      pageLink || `https://www.facebook.com/search/top?q=${encodeURIComponent(safeName)}`
    ).slice(0, MAX_PAGE_LINK_LENGTH);

    results.push({
      pageName: safeName,
      pageLink: safeLink,
    });
  }

  return results;
}

/**
 * Parses either a plain Via UID or a full piped string (`UID|Pass|2FA|Mail|PassMail`).
 */
export function parseQuickViaInput(rawVia: string): ParsedQuickViaInput {
  const trimmed = String(rawVia ?? '').trim();
  if (!trimmed) {
    return {
      viaUid: '',
      fullVia: '',
      pass: '',
      twoFa: '',
      email: '',
      emailPass: '',
      hasCredentials: false,
    };
  }

  if (!trimmed.includes('|') && !trimmed.includes('\t')) {
    const cleanUid = trimmed.slice(0, 100);
    return {
      viaUid: cleanUid,
      fullVia: '',
      pass: '',
      twoFa: '',
      email: '',
      emailPass: '',
      hasCredentials: false,
    };
  }

  const parsed = parseSupplementalViaInput(trimmed);
  const cleanUid = (parsed.uid || trimmed.split(/\||\t/)[0] || '').trim().slice(0, 100);
  const hasCredentials = Boolean(
    parsed.pass || parsed.twoFa || parsed.email || parsed.emailPass || parsed.extra.length > 0
  );
  const fullVia =
    cleanUid && hasCredentials
      ? buildFullViaString({
          uid: cleanUid,
          pass: parsed.pass,
          twoFa: parsed.twoFa,
          email: parsed.email,
          emailPass: parsed.emailPass,
          extra: parsed.extra,
        })
      : '';

  return {
    viaUid: cleanUid,
    fullVia,
    pass: parsed.pass,
    twoFa: parsed.twoFa,
    email: parsed.email,
    emailPass: parsed.emailPass,
    hasCredentials,
  };
}

export function formatShortDate(date: Date = new Date()): string {
  return `${date.getDate()}/${date.getMonth() + 1}`;
}

export function buildNoteGroupPageRecords(params: {
  staffName: string;
  viaUid: string;
  fullVia?: string;
  pageLines: readonly ParsedQuickPageLine[];
  noteGroupSource: NoteGroupSource;
  groupNoteLabel: string;
  bmNote?: string;
  status?: PageStatus;
  blockStatus?: BlockStatus;
  likeCountStatus?: LikeCountStatus;
  postingMethod?: PostingMethod;
  interaction?: InteractionQuality;
  isDoing?: boolean;
  dateStr?: string;
}): Omit<PageRecord, 'id'>[] {
  const safeStaff = params.staffName.trim().slice(0, 100);
  const safeViaUid = params.viaUid.split('|')[0].trim().slice(0, 100);
  const safeNote = sanitizeViaAdminNote(params.groupNoteLabel);
  const safeBm = getCleanBmName(params.bmNote);
  const todayStr = params.dateStr?.trim() || formatShortDate();
  const isDoing = params.isDoing ?? true;
  const postingMethod = params.postingMethod ?? 'Đăng Tay';

  return params.pageLines
    .filter((line) => line.pageName.trim().length > 0)
    .map((line) => {
      const record: Omit<PageRecord, 'id'> = {
        staffName: safeStaff,
        viaUid: safeViaUid,
        ...(params.fullVia?.trim() ? { fullVia: params.fullVia.trim().slice(0, 2000) } : {}),
        pageName: line.pageName.trim().slice(0, MAX_PAGE_NAME_LENGTH),
        pageLink: line.pageLink.trim().slice(0, MAX_PAGE_LINK_LENGTH),
        status: params.status ?? 'Đề Xuất',
        date: todayStr,
        blockStatus: params.blockStatus ?? 'Không Chặn',
        likeCountStatus: params.likeCountStatus ?? 'Đếm Like',
        postingMethod,
        ...(postingMethod === 'Đăng Tay' ? { postingDate: todayStr } : {}),
        interaction: params.interaction ?? 'TỐT',
        interactionDate: todayStr,
        bmNote: safeBm,
        ...(params.noteGroupSource === 'admin' && safeNote
          ? { viaAdminNote: safeNote }
          : {}),
        ...(params.noteGroupSource === 'shared' && safeNote
          ? { viaSharedNote: safeNote }
          : {}),
        targetPosts: 3,
        actualPosts: 0,
        progressStatus: isDoing ? 'Đang làm' : 'Không làm',
        isCompleted: isDoing,
      };
      return record;
    });
}

/**
 * Checks if a Via UID already holds pages assigned to a different non-empty note group.
 */
export function findConflictingNoteForVia(
  records: readonly Pick<PageRecord, 'viaUid' | 'viaAdminNote' | 'viaSharedNote'>[],
  viaUid: string,
  noteGroupSource: NoteGroupSource,
  targetGroupLabel: string
): string | null {
  const uidKey = normalizeViaAdminNoteKey(viaUid);
  if (!uidKey) return null;
  const targetKey = normalizeNoteGroupKey(targetGroupLabel);

  for (const r of records) {
    if (normalizeViaAdminNoteKey(r.viaUid) !== uidKey) continue;
    const existingRaw =
      noteGroupSource === 'admin' ? r.viaAdminNote : r.viaSharedNote;
    const existingNote = sanitizeViaAdminNote(existingRaw);
    if (!existingNote) continue;
    const existingKey = normalizeNoteGroupKey(existingNote);
    if (existingKey !== targetKey) {
      return existingNote;
    }
  }
  return null;
}
