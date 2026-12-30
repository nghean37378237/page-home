import { PageRecord } from '../types';

export const MAX_VIA_ADMIN_NOTE_LENGTH = 500;

/**
 * Normalizes a Via UID key by stripping credentials after `|`, trimming, and lowercasing.
 */
export function normalizeViaAdminNoteKey(rawUid?: string | null): string {
  const firstSegment = String(rawUid ?? '').split('|')[0] ?? '';
  return firstSegment.trim().toLowerCase();
}

/**
 * Sanitizes and bounds the Admin shared note per Via to match `firebase-blueprint.json`
 * and `firestore.rules` (`maxLength: 500`).
 */
export function sanitizeViaAdminNote(raw?: string | null): string {
  const normalized = String(raw ?? '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!normalized) return '';
  return normalized.slice(0, MAX_VIA_ADMIN_NOTE_LENGTH);
}

/**
 * Builds a lookup map of normalized Via UID -> active Admin shared note across records.
 */
export function buildViaAdminNoteMap(
  records: readonly Pick<PageRecord, 'viaUid' | 'viaAdminNote'>[]
): Map<string, string> {
  const map = new Map<string, string>();
  for (const record of records) {
    const key = normalizeViaAdminNoteKey(record.viaUid);
    if (!key || map.has(key)) continue;
    const note = sanitizeViaAdminNote(record.viaAdminNote);
    if (note) {
      map.set(key, note);
    }
  }
  return map;
}

/**
 * Resolves the active Admin shared note for a given Via UID.
 */
export function resolveViaAdminNote(
  records: readonly Pick<PageRecord, 'viaUid' | 'viaAdminNote'>[],
  viaUid?: string | null
): string {
  const targetKey = normalizeViaAdminNoteKey(viaUid);
  if (!targetKey) return '';
  for (const record of records) {
    if (normalizeViaAdminNoteKey(record.viaUid) !== targetKey) continue;
    const note = sanitizeViaAdminNote(record.viaAdminNote);
    if (note) return note;
  }
  return '';
}

/**
 * Applies an Admin shared note to all PageRecords sharing the same normalized Via UID.
 * Returns only records whose `viaAdminNote` value actually changed so callers skip no-op writes.
 */
export function applyViaAdminNoteToRecords(
  allRecords: readonly PageRecord[],
  viaUid: string,
  rawNote: string
): {
  updatedRecords: PageRecord[];
  changed: boolean;
  sanitizedNote: string;
  matchedCount: number;
} {
  const targetKey = normalizeViaAdminNoteKey(viaUid);
  const sanitizedNote = sanitizeViaAdminNote(rawNote);

  if (!targetKey) {
    return {
      updatedRecords: [],
      changed: false,
      sanitizedNote,
      matchedCount: 0,
    };
  }

  let matchedCount = 0;
  const updatedRecords: PageRecord[] = [];

  for (const rec of allRecords) {
    if (normalizeViaAdminNoteKey(rec.viaUid) !== targetKey) continue;
    matchedCount += 1;
    const currentNote = sanitizeViaAdminNote(rec.viaAdminNote);
    if (currentNote === sanitizedNote) continue;
    updatedRecords.push({
      ...rec,
      viaAdminNote: sanitizedNote,
    });
  }

  return {
    updatedRecords,
    changed: updatedRecords.length > 0,
    sanitizedNote,
    matchedCount,
  };
}

export type NoteGroupSource = 'admin' | 'shared';

export const EMPTY_NOTE_GROUP_KEY = '__empty__';

export interface ViaNoteGroupSummary {
  key: string;
  label: string;
  isEmpty: boolean;
  viaCount: number;
  pageCount: number;
  staffNames: string[];
}

/**
 * Normalizes a note string for grouping so minor case or extra-space differences
 * (e.g. "PAGE CB1" vs "page  cb1") always collapse into the same group.
 */
export function normalizeNoteGroupKey(raw?: string | null): string {
  const collapsed = String(raw ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return collapsed || EMPTY_NOTE_GROUP_KEY;
}

/**
 * Builds a lookup map of normalized Via UID -> active `viaSharedNote` across records.
 */
export function buildViaSharedNoteMap(
  records: readonly Pick<PageRecord, 'viaUid' | 'viaSharedNote'>[]
): Map<string, string> {
  const map = new Map<string, string>();
  for (const record of records) {
    const key = normalizeViaAdminNoteKey(record.viaUid);
    if (!key || map.has(key)) continue;
    const note = sanitizeViaAdminNote(record.viaSharedNote);
    if (note) {
      map.set(key, note);
    }
  }
  return map;
}

/**
 * Resolves the effective note label used to group a record's Via.
 */
export function getEffectiveGroupNoteForRecord(
  record: Pick<PageRecord, 'viaUid' | 'viaAdminNote' | 'viaSharedNote'>,
  source: NoteGroupSource,
  adminNotesMap?: Map<string, string>,
  sharedNotesMap?: Map<string, string>
): string {
  const viaKey = normalizeViaAdminNoteKey(record.viaUid);
  if (source === 'admin') {
    const direct = sanitizeViaAdminNote(record.viaAdminNote);
    if (direct) return direct;
    return viaKey ? adminNotesMap?.get(viaKey) ?? '' : '';
  }
  const direct = sanitizeViaAdminNote(record.viaSharedNote);
  if (direct) return direct;
  return viaKey ? sharedNotesMap?.get(viaKey) ?? '' : '';
}

function getRecordViaBucketKey(record: Pick<PageRecord, 'id' | 'viaUid' | 'staffName'>): string {
  const uidKey = normalizeViaAdminNoteKey(record.viaUid);
  const staffKey = (record.staffName || '').trim().toLowerCase();
  return uidKey ? `via:${uidKey}::${staffKey}` : `unassigned:${record.id}`;
}

/**
 * Summarizes PageRecords into sorted note groups so notes shared by multiple Vias
 * surface at the top and records without notes stay last.
 */
export function summarizeViaNoteGroups(
  records: readonly PageRecord[],
  source: NoteGroupSource,
  adminNotesMap?: Map<string, string>,
  sharedNotesMap?: Map<string, string>
): ViaNoteGroupSummary[] {
  const resolvedAdminMap = adminNotesMap ?? buildViaAdminNoteMap(records);
  const resolvedSharedMap = sharedNotesMap ?? buildViaSharedNoteMap(records);

  const buckets = new Map<
    string,
    {
      key: string;
      label: string;
      isEmpty: boolean;
      viaKeys: Set<string>;
      pageCount: number;
      staffSet: Set<string>;
    }
  >();

  for (const rec of records) {
    const noteText = getEffectiveGroupNoteForRecord(rec, source, resolvedAdminMap, resolvedSharedMap);
    const key = normalizeNoteGroupKey(noteText);
    const isEmpty = key === EMPTY_NOTE_GROUP_KEY;
    const displayLabel = isEmpty
      ? source === 'admin'
        ? 'Chưa có ghi chú Admin'
        : 'Chưa có ghi chú Via'
      : noteText.replace(/\s+/g, ' ').trim();

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        label: displayLabel,
        isEmpty,
        viaKeys: new Set<string>(),
        pageCount: 0,
        staffSet: new Set<string>(),
      };
      buckets.set(key, bucket);
    }
    bucket.pageCount += 1;
    bucket.viaKeys.add(getRecordViaBucketKey(rec));
    if (rec.staffName?.trim()) {
      bucket.staffSet.add(rec.staffName.trim());
    }
  }

  return Array.from(buckets.values())
    .map((b) => ({
      key: b.key,
      label: b.label,
      isEmpty: b.isEmpty,
      viaCount: b.viaKeys.size,
      pageCount: b.pageCount,
      staffNames: Array.from(b.staffSet),
    }))
    .sort((a, b) => {
      if (a.isEmpty !== b.isEmpty) return a.isEmpty ? 1 : -1;
      const cmp = a.label.localeCompare(b.label, 'vi', { numeric: true, sensitivity: 'base' });
      if (cmp !== 0) return cmp;
      if (b.viaCount !== a.viaCount) return b.viaCount - a.viaCount;
      return b.pageCount - a.pageCount;
    });
}

/**
 * Groups and sorts records by normalized Via note while keeping each Via's pages
 * strictly contiguous (so rowSpan merging remains accurate).
 */
export function groupAndSortRecordsByViaNote(
  records: readonly PageRecord[],
  source: NoteGroupSource,
  adminNotesMap?: Map<string, string>,
  sharedNotesMap?: Map<string, string>,
  options?: { selectedGroupKey?: string; multiViaFirst?: boolean }
): PageRecord[] {
  const resolvedAdminMap = adminNotesMap ?? buildViaAdminNoteMap(records);
  const resolvedSharedMap = sharedNotesMap ?? buildViaSharedNoteMap(records);
  const summaries = summarizeViaNoteGroups(records, source, resolvedAdminMap, resolvedSharedMap);
  const selectedKey = options?.selectedGroupKey || 'all';
  const multiViaFirst = options?.multiViaFirst ?? true;

  const groupOrder = new Map<string, number>();
  summaries.forEach((s, idx) => groupOrder.set(s.key, idx));

  const groupViaBuckets = new Map<string, Map<string, PageRecord[]>>();

  for (const rec of records) {
    const noteText = getEffectiveGroupNoteForRecord(rec, source, resolvedAdminMap, resolvedSharedMap);
    const noteKey = normalizeNoteGroupKey(noteText);
    if (selectedKey !== 'all' && noteKey !== selectedKey) continue;

    let viaMap = groupViaBuckets.get(noteKey);
    if (!viaMap) {
      viaMap = new Map<string, PageRecord[]>();
      groupViaBuckets.set(noteKey, viaMap);
    }
    const viaBucketKey = getRecordViaBucketKey(rec);
    const bucket = viaMap.get(viaBucketKey);
    if (bucket) {
      bucket.push(rec);
    } else {
      viaMap.set(viaBucketKey, [rec]);
    }
  }

  const orderedKeys = Array.from(groupViaBuckets.keys()).sort(
    (a, b) => (groupOrder.get(a) ?? 9999) - (groupOrder.get(b) ?? 9999)
  );

  const result: PageRecord[] = [];
  for (const noteKey of orderedKeys) {
    const viaMap = groupViaBuckets.get(noteKey)!;
    const viaGroups = Array.from(viaMap.values());
    if (multiViaFirst) {
      viaGroups.sort((a, b) => {
        const aHasVia = Boolean(normalizeViaAdminNoteKey(a[0]?.viaUid));
        const bHasVia = Boolean(normalizeViaAdminNoteKey(b[0]?.viaUid));
        if (aHasVia !== bHasVia) return aHasVia ? -1 : 1;
        return b.length - a.length;
      });
    }
    for (const grp of viaGroups) {
      result.push(...grp);
    }
  }

  return result;
}

export const NOTE_GROUP_COLOR_COUNT = 8;
export const NOTE_GROUP_COLORS_STORAGE_KEY = 'fanpage_via_note_group_colors_v1';

/**
 * Assigns a unified color index (0..colorCount-1) to each non-empty note group.
 * Empty groups always map to -1 (neutral).
 * Valid custom overrides from Admin take priority, and remaining groups pick
 * unused colors first so adjacent groups like "PGAE CB1" and "PGAE CB2" stand apart.
 */
export function buildNoteGroupThemeIndexMap(
  summaries: readonly ViaNoteGroupSummary[],
  customColorMap?: Record<string, number>,
  colorCount: number = NOTE_GROUP_COLOR_COUNT
): Map<string, number> {
  const result = new Map<string, number>();
  const safeCount = Math.max(1, Math.floor(colorCount));
  const usedIndices = new Set<number>();

  // Pass 1: honor valid custom overrides first
  for (const summary of summaries) {
    if (summary.isEmpty || summary.key === EMPTY_NOTE_GROUP_KEY) {
      result.set(summary.key, -1);
      continue;
    }
    const override = customColorMap?.[summary.key];
    if (
      typeof override === 'number' &&
      Number.isInteger(override) &&
      override >= 0 &&
      override < safeCount
    ) {
      result.set(summary.key, override);
      usedIndices.add(override);
    }
  }

  // Pass 2: assign distinct unused colors to remaining non-empty groups
  let nextCandidate = 0;
  let overflowCursor = 0;
  for (const summary of summaries) {
    if (result.has(summary.key)) continue;

    let assigned = -1;
    for (let step = 0; step < safeCount; step++) {
      const idx = (nextCandidate + step) % safeCount;
      if (!usedIndices.has(idx)) {
        assigned = idx;
        usedIndices.add(idx);
        nextCandidate = (idx + 1) % safeCount;
        break;
      }
    }

    if (assigned === -1) {
      assigned = overflowCursor % safeCount;
      overflowCursor++;
    }
    result.set(summary.key, assigned);
  }

  return result;
}

/**
 * Loads saved Admin note-group color overrides from localStorage safely.
 */
export function loadNoteGroupColorOverrides(
  colorCount: number = NOTE_GROUP_COLOR_COUNT
): Record<string, number> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(NOTE_GROUP_COLORS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        typeof v === 'number' &&
        Number.isInteger(v) &&
        v >= 0 &&
        v < colorCount &&
        k !== EMPTY_NOTE_GROUP_KEY
      ) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

/**
 * Saves Admin note-group color overrides to localStorage safely.
 */
export function saveNoteGroupColorOverrides(map: Record<string, number>): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(NOTE_GROUP_COLORS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota/privacy errors gracefully
  }
}

export interface NoteGroupTransferPayload {
  targetStaffName: string;
  viaUids: string[];
  unassignedPageIds: string[];
  totalPagesToMove: number;
  totalViasToMove: number;
  alreadyOwnedCount: number;
  sourceStaffNames: string[];
}

/**
 * Collects unique clean Via UIDs and unassigned Page IDs from a note group's records
 * that need to move to `targetStaffName`. Records already owned by `targetStaffName`
 * are skipped to avoid no-op cloud writes.
 */
export function collectNoteGroupTransferPayload(
  groupRecords: readonly Pick<PageRecord, 'id' | 'viaUid' | 'staffName'>[],
  targetStaffName: string
): NoteGroupTransferPayload {
  const cleanTarget = String(targetStaffName ?? '').trim();
  const targetLower = cleanTarget.toLowerCase();

  if (!cleanTarget) {
    return {
      targetStaffName: '',
      viaUids: [],
      unassignedPageIds: [],
      totalPagesToMove: 0,
      totalViasToMove: 0,
      alreadyOwnedCount: 0,
      sourceStaffNames: [],
    };
  }

  const viaUidByKey = new Map<string, string>();
  const unassignedPageIds: string[] = [];
  const sourceStaffSet = new Set<string>();
  let totalPagesToMove = 0;
  let alreadyOwnedCount = 0;

  for (const rec of groupRecords) {
    const staffTrim = String(rec.staffName ?? '').trim();
    if (staffTrim.toLowerCase() === targetLower) {
      alreadyOwnedCount += 1;
      continue;
    }

    totalPagesToMove += 1;
    if (staffTrim) {
      sourceStaffSet.add(staffTrim);
    }

    const cleanUid = String(rec.viaUid ?? '').split('|')[0].trim();
    const uidKey = normalizeViaAdminNoteKey(cleanUid);
    if (uidKey) {
      if (!viaUidByKey.has(uidKey)) {
        viaUidByKey.set(uidKey, cleanUid);
      }
    } else if (rec.id) {
      unassignedPageIds.push(rec.id);
    }
  }

  return {
    targetStaffName: cleanTarget,
    viaUids: Array.from(viaUidByKey.values()),
    unassignedPageIds,
    totalPagesToMove,
    totalViasToMove: viaUidByKey.size,
    alreadyOwnedCount,
    sourceStaffNames: Array.from(sourceStaffSet),
  };
}

