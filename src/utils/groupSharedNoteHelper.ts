import { GroupRecord } from '../types';

export const MAX_GROUP_SHARED_NOTE_LENGTH = 500;

/**
 * Sanitizes and bounds the group shared admin note to match Firestore rules
 * (`maxLength: 500`).
 */
export function sanitizeGroupSharedNote(raw?: string | null): string {
  const normalized = String(raw ?? '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!normalized) return '';
  return normalized.slice(0, MAX_GROUP_SHARED_NOTE_LENGTH);
}

/**
 * Computes a stable normalized matching key for rows belonging to the same Facebook group.
 */
export function getGroupMatchKey(record: Pick<GroupRecord, 'groupId' | 'groupName'>): string {
  const gid = (record.groupId || '').trim().toLowerCase();
  if (gid) return `id:${gid}`;
  const gname = (record.groupName || '').trim().toLowerCase();
  return gname ? `name:${gname}` : '';
}

/**
 * Resolves the active shared admin note across all rows of a group.
 */
export function resolveGroupSharedNote(
  rows: Array<Pick<GroupRecord, 'groupSharedNote'>>
): string {
  for (const row of rows) {
    const val = (row.groupSharedNote || '').trim();
    if (val) return val;
  }
  return '';
}

/**
 * Applies a shared admin note across all records belonging to the target group(s),
 * returning ONLY records whose note actually changed so callers skip no-op Firestore writes.
 */
export function applyGroupSharedNoteToRecords(
  allRecords: GroupRecord[],
  target: {
    groupId?: string;
    groupName?: string;
    rowIds?: string[];
  },
  rawNote: string,
  nowIso: string = new Date().toISOString()
): { updatedRecords: GroupRecord[]; changed: boolean; sanitizedNote: string } {
  const sanitizedNote = sanitizeGroupSharedNote(rawNote);
  const targetIdSet = new Set((target.rowIds || []).filter(Boolean));
  const targetGidLower = (target.groupId || '').trim().toLowerCase();
  const targetGnameLower = (target.groupName || '').trim().toLowerCase();

  // Also expand any selected rowIds to include all sibling rows in the same group(s)
  const matchedGroupKeys = new Set<string>();
  if (targetGidLower) matchedGroupKeys.add(`id:${targetGidLower}`);
  if (targetGnameLower) matchedGroupKeys.add(`name:${targetGnameLower}`);

  if (targetIdSet.size > 0) {
    for (const rec of allRecords) {
      if (targetIdSet.has(rec.id)) {
        const key = getGroupMatchKey(rec);
        if (key) matchedGroupKeys.add(key);
        const nameLower = (rec.groupName || '').trim().toLowerCase();
        if (nameLower) matchedGroupKeys.add(`name:${nameLower}`);
      }
    }
  }

  const updatedRecords: GroupRecord[] = [];
  for (const rec of allRecords) {
    const recGidLower = (rec.groupId || '').trim().toLowerCase();
    const recGnameLower = (rec.groupName || '').trim().toLowerCase();
    const isMatch =
      targetIdSet.has(rec.id) ||
      (recGidLower !== '' && matchedGroupKeys.has(`id:${recGidLower}`)) ||
      (recGnameLower !== '' && matchedGroupKeys.has(`name:${recGnameLower}`));

    if (!isMatch) continue;

    const currentNote = sanitizeGroupSharedNote(rec.groupSharedNote);
    if (currentNote === sanitizedNote) continue;

    updatedRecords.push({
      ...rec,
      groupSharedNote: sanitizedNote,
      updatedAt: nowIso,
    });
  }

  return {
    updatedRecords,
    changed: updatedRecords.length > 0,
    sanitizedNote,
  };
}
