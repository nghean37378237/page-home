export type PageNoteStatus =
  | 'none'
  | 'posted'
  | 'not_posted'
  | 'story_error'
  | 'story_posted';

export interface PageNotePreset {
  key: PageNoteStatus;
  label: string;
  shortLabel: string;
  cellBgClass: string;
  selectClass: string;
  chipActiveClass: string;
  chipIdleClass: string;
  dotColor: string;
}

export const PAGE_NOTE_STATUS_ORDER: PageNoteStatus[] = [
  'posted',
  'story_posted',
  'not_posted',
  'story_error',
];

export const PAGE_NOTE_PRESETS: Record<PageNoteStatus, PageNotePreset> = {
  none: {
    key: 'none',
    label: '— Trống —',
    shortLabel: 'Trống',
    cellBgClass: 'bg-white',
    selectClass: 'bg-white text-slate-600 border-slate-300',
    chipActiveClass: 'bg-slate-700 text-white border-slate-800',
    chipIdleClass: 'bg-white text-slate-500 border-slate-200 hover:bg-slate-100',
    dotColor: 'bg-slate-300',
  },
  posted: {
    key: 'posted',
    label: 'Lên bài',
    shortLabel: 'Lên bài',
    cellBgClass: 'bg-emerald-50/80',
    selectClass: 'bg-emerald-600 text-white border-emerald-700 font-black',
    chipActiveClass: 'bg-emerald-600 text-white border-emerald-700',
    chipIdleClass: 'bg-emerald-50/80 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
    dotColor: 'bg-emerald-500',
  },
  not_posted: {
    key: 'not_posted',
    label: 'Không lên bài',
    shortLabel: 'Không lên bài',
    cellBgClass: 'bg-amber-50/80',
    selectClass: 'bg-amber-500 text-amber-950 border-amber-600 font-black',
    chipActiveClass: 'bg-amber-500 text-amber-950 border-amber-600',
    chipIdleClass: 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100',
    dotColor: 'bg-amber-500',
  },
  story_error: {
    key: 'story_error',
    label: 'Lỗi không lên story',
    shortLabel: 'Lỗi story',
    cellBgClass: 'bg-rose-50/85',
    selectClass: 'bg-rose-600 text-white border-rose-700 font-black',
    chipActiveClass: 'bg-rose-600 text-white border-rose-700',
    chipIdleClass: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100',
    dotColor: 'bg-rose-500',
  },
  story_posted: {
    key: 'story_posted',
    label: 'Lên Story',
    shortLabel: 'Lên Story',
    cellBgClass: 'bg-blue-50/80',
    selectClass: 'bg-blue-600 text-white border-blue-700 font-black',
    chipActiveClass: 'bg-blue-600 text-white border-blue-700',
    chipIdleClass: 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100',
    dotColor: 'bg-blue-500',
  },
};

export function normalizePageNoteStatus(raw?: string | null): PageNoteStatus {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'posted' || clean === 'lên bài' || clean === 'len bai') return 'posted';
  if (clean === 'not_posted' || clean === 'không lên bài' || clean === 'khong len bai') {
    return 'not_posted';
  }
  if (
    clean === 'story_error' ||
    clean === 'lỗi không lên story' ||
    clean === 'loi khong len story'
  ) {
    return 'story_error';
  }
  if (clean === 'story_posted' || clean === 'lên story' || clean === 'len story') {
    return 'story_posted';
  }
  return 'none';
}

export function getPageNotePreset(raw?: string | null): PageNotePreset {
  return PAGE_NOTE_PRESETS[normalizePageNoteStatus(raw)];
}

export function sanitizePageNoteText(raw?: string | null, maxLen = 500): string {
  return String(raw || '')
    .replace(/\r\n/g, ' ')
    .replace(/[\r\n]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function formatPageNoteTimestamp(date: Date = new Date()): string {
  const dd = date.getDate();
  const mm = date.getMonth() + 1;
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

export interface PageNoteRecordLike {
  pageNoteStatus?: string | null;
  pageNoteText?: string | null;
}

export function hasAnyPageNote(record: PageNoteRecordLike): boolean {
  const status = normalizePageNoteStatus(record.pageNoteStatus);
  return status !== 'none' || Boolean(record.pageNoteText && record.pageNoteText.trim());
}

export function matchesPageNoteFilter(
  record: PageNoteRecordLike,
  filterValue?: string | null
): boolean {
  const f = String(filterValue || '').trim();
  if (!f || f === 'all') return true;
  if (f === 'has_note') return hasAnyPageNote(record);
  if (f === 'empty') return !hasAnyPageNote(record);
  return normalizePageNoteStatus(record.pageNoteStatus) === normalizePageNoteStatus(f);
}

export function countPageNoteStatuses(
  records: PageNoteRecordLike[]
): Record<PageNoteStatus, number> & { hasNote: number } {
  const counts: Record<PageNoteStatus, number> & { hasNote: number } = {
    none: 0,
    posted: 0,
    not_posted: 0,
    story_error: 0,
    story_posted: 0,
    hasNote: 0,
  };
  for (const r of records) {
    const st = normalizePageNoteStatus(r.pageNoteStatus);
    counts[st] += 1;
    if (hasAnyPageNote(r)) counts.hasNote += 1;
  }
  return counts;
}

export function buildPageNoteTooltip(params: {
  pageNoteStatus?: string | null;
  pageNoteText?: string | null;
  pageNoteUpdatedAt?: string | null;
  legacyViaTransferNote?: string | null;
}): string {
  const st = normalizePageNoteStatus(params.pageNoteStatus);
  const parts: string[] = [];
  if (st !== 'none') {
    parts.push(`Trạng thái: ${PAGE_NOTE_PRESETS[st].label}`);
  }
  const text = sanitizePageNoteText(params.pageNoteText);
  if (text) {
    parts.push(`Ghi chú: ${text}`);
  }
  if (params.pageNoteUpdatedAt) {
    parts.push(`Cập nhật: ${params.pageNoteUpdatedAt}`);
  }
  const legacy = sanitizePageNoteText(params.legacyViaTransferNote);
  if (st === 'none' && !text && legacy) {
    parts.push(`(Lịch sử đổi Via cũ: ${legacy})`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Chọn trạng thái GHI CHÚ PAGE';
}
