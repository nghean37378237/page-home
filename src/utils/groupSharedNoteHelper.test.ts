import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_GROUP_SHARED_NOTE_LENGTH,
  sanitizeGroupSharedNote,
  resolveGroupSharedNote,
  applyGroupSharedNoteToRecords,
} from './groupSharedNoteHelper';
import { GroupRecord } from '../types';

function makeRecord(overrides: Partial<GroupRecord> = {}): GroupRecord {
  return {
    id: 'r1',
    groupId: 'grp-movies-world',
    groupName: 'MOVIES WORLD',
    groupLink: 'https://www.facebook.com/groups/12345',
    uid: '100067615337605',
    viaName: 'Baxolele Nolali',
    note: '',
    staffName: 'MS.HIEN -GROUP',
    ...overrides,
  };
}

test('sanitizeGroupSharedNote trims whitespace, normalizes line breaks, and enforces 500-char limit', () => {
  assert.equal(sanitizeGroupSharedNote('  Nhóm đăng 2 bài/ngày  \r\n  Ưu tiên video ngắn  '), 'Nhóm đăng 2 bài/ngày  \n  Ưu tiên video ngắn');
  assert.equal(sanitizeGroupSharedNote('   '), '');
  const overlong = 'A'.repeat(650);
  assert.equal(sanitizeGroupSharedNote(overlong).length, MAX_GROUP_SHARED_NOTE_LENGTH);
});

test('resolveGroupSharedNote returns the first non-empty shared note in a group', () => {
  assert.equal(
    resolveGroupSharedNote([
      { groupSharedNote: '' },
      { groupSharedNote: '  Admin ưu tiên đẩy tương tác tuần này  ' },
      { groupSharedNote: 'Ghi chú khác' },
    ]),
    'Admin ưu tiên đẩy tương tác tuần này'
  );
  assert.equal(resolveGroupSharedNote([{ groupSharedNote: '' }, {}]), '');
});

test('applyGroupSharedNoteToRecords updates all rows in target group and skips no-op writes', () => {
  const records: GroupRecord[] = [
    makeRecord({ id: 'r1', groupId: 'grp-1', groupName: 'MOVIES WORLD', uid: '111' }),
    makeRecord({ id: 'r2', groupId: 'grp-1', groupName: 'MOVIES WORLD', uid: '222' }),
    makeRecord({ id: 'r3', groupId: 'grp-2', groupName: 'NETFLIX HIGHLIGHT', uid: '333', groupSharedNote: 'Giữ nguyên nhóm 2' }),
  ];

  const first = applyGroupSharedNoteToRecords(
    records,
    { groupId: 'grp-1', groupName: 'MOVIES WORLD' },
    '  Đăng 3 bài/ngày, không gắn link ngoài  ',
    '2026-12-17T08:00:00.000Z'
  );
  assert.equal(first.changed, true);
  assert.equal(first.updatedRecords.length, 2);
  assert.deepEqual(
    first.updatedRecords.map((r) => r.id),
    ['r1', 'r2']
  );
  assert.equal(first.updatedRecords[0].groupSharedNote, 'Đăng 3 bài/ngày, không gắn link ngoài');
  assert.equal(first.updatedRecords[1].groupSharedNote, 'Đăng 3 bài/ngày, không gắn link ngoài');

  // Re-applying identical note produces a no-op (0 Firestore writes)
  const merged = records.map((r) => first.updatedRecords.find((u) => u.id === r.id) || r);
  const noop = applyGroupSharedNoteToRecords(
    merged,
    { groupId: 'grp-1', groupName: 'MOVIES WORLD' },
    'Đăng 3 bài/ngày, không gắn link ngoài'
  );
  assert.equal(noop.changed, false);
  assert.equal(noop.updatedRecords.length, 0);

  // Clearing note updates both rows back to empty string without touching group 2
  const cleared = applyGroupSharedNoteToRecords(
    merged,
    { groupId: 'grp-1', groupName: 'MOVIES WORLD' },
    '   '
  );
  assert.equal(cleared.changed, true);
  assert.equal(cleared.updatedRecords.length, 2);
  assert.equal(cleared.updatedRecords[0].groupSharedNote, '');
});

test('applyGroupSharedNoteToRecords expands selected rowIds to all sibling rows in those groups', () => {
  const records: GroupRecord[] = [
    makeRecord({ id: 'r1', groupId: 'grp-1', groupName: 'MOVIES WORLD', uid: '111' }),
    makeRecord({ id: 'r2', groupId: 'grp-1', groupName: 'MOVIES WORLD', uid: '222' }),
    makeRecord({ id: 'r3', groupId: 'grp-2', groupName: 'NETFLIX HIGHLIGHT', uid: '333' }),
  ];

  const res = applyGroupSharedNoteToRecords(records, { rowIds: ['r1'] }, 'Kiểm tra lại lịch đăng');
  assert.equal(res.changed, true);
  assert.deepEqual(
    res.updatedRecords.map((r) => r.id),
    ['r1', 'r2']
  );
});
