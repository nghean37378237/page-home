import test from 'node:test';
import assert from 'node:assert/strict';
import type { PageRecord } from '../types';
import {
  MAX_VIA_ADMIN_NOTE_LENGTH,
  normalizeViaAdminNoteKey,
  sanitizeViaAdminNote,
  buildViaAdminNoteMap,
  resolveViaAdminNote,
  applyViaAdminNoteToRecords,
  EMPTY_NOTE_GROUP_KEY,
  normalizeNoteGroupKey,
  summarizeViaNoteGroups,
  groupAndSortRecordsByViaNote,
  NOTE_GROUP_COLOR_COUNT,
  buildNoteGroupThemeIndexMap,
  collectNoteGroupTransferPayload,
} from './viaAdminNoteHelper';

function makePage(overrides: Partial<PageRecord>): PageRecord {
  return {
    id: overrides.id ?? 'p1',
    staffName: overrides.staffName ?? 'MS.LY',
    viaUid: overrides.viaUid ?? '100058675316160',
    pageName: overrides.pageName ?? 'Action Overload',
    pageLink: overrides.pageLink ?? 'https://facebook.com/p1',
    status: overrides.status ?? 'Đề Xuất',
    date: overrides.date ?? '7/12',
    blockStatus: overrides.blockStatus ?? 'Không Chặn',
    postingMethod: overrides.postingMethod ?? 'Đăng Tay',
    interaction: overrides.interaction ?? 'TỐT',
    bmNote: overrides.bmNote ?? '',
    targetPosts: overrides.targetPosts ?? 3,
    actualPosts: overrides.actualPosts ?? 1,
    isCompleted: overrides.isCompleted ?? false,
    viaSharedNote: overrides.viaSharedNote,
    viaAdminNote: overrides.viaAdminNote,
  };
}

test('normalizeViaAdminNoteKey trims, lowercases, and strips full-via suffix', () => {
  assert.equal(normalizeViaAdminNoteKey('  100058675316160|PASS|2FA  '), '100058675316160');
  assert.equal(normalizeViaAdminNoteKey('ABC-Uid'), 'abc-uid');
  assert.equal(normalizeViaAdminNoteKey('   '), '');
  assert.equal(normalizeViaAdminNoteKey(undefined), '');
});

test('sanitizeViaAdminNote normalizes CRLF, trims, and enforces 500-char limit', () => {
  assert.equal(sanitizeViaAdminNote('  Line 1\r\nLine 2  '), 'Line 1\nLine 2');
  assert.equal(sanitizeViaAdminNote('   \n  '), '');
  const longText = 'A'.repeat(MAX_VIA_ADMIN_NOTE_LENGTH + 45);
  const sanitized = sanitizeViaAdminNote(longText);
  assert.equal(sanitized.length, MAX_VIA_ADMIN_NOTE_LENGTH);
});

test('buildViaAdminNoteMap and resolveViaAdminNote pick non-empty note across sibling pages', () => {
  const records = [
    makePage({ id: 'p1', viaUid: '100058675316160', viaAdminNote: '' }),
    makePage({ id: 'p2', viaUid: '100058675316160', viaAdminNote: 'Via ưu tiên giữ đề xuất' }),
    makePage({ id: 'p3', viaUid: '100058675316160' }),
    makePage({ id: 'p4', viaUid: '999999', viaAdminNote: 'Via khác' }),
  ];

  const map = buildViaAdminNoteMap(records);
  assert.equal(map.get('100058675316160'), 'Via ưu tiên giữ đề xuất');
  assert.equal(map.get('999999'), 'Via khác');
  assert.equal(resolveViaAdminNote(records, '100058675316160|pass|2fa'), 'Via ưu tiên giữ đề xuất');
  assert.equal(resolveViaAdminNote(records, '111111'), '');
});

test('applyViaAdminNoteToRecords syncs all pages under the same Via and skips no-op writes', () => {
  const records = [
    makePage({ id: 'p1', viaUid: '100058675316160', viaSharedNote: 'PGAE CB1', viaAdminNote: '' }),
    makePage({ id: 'p2', viaUid: '100058675316160|pass|2fa', viaSharedNote: 'PGAE CB1', viaAdminNote: 'Cũ' }),
    makePage({ id: 'p3', viaUid: '100058675316160', viaAdminNote: 'Ghi chú mới' }),
    makePage({ id: 'p4', viaUid: '222222', viaAdminNote: 'Giữ nguyên' }),
  ];

  const result = applyViaAdminNoteToRecords(records, '100058675316160', '  Ghi chú mới  ');
  assert.equal(result.changed, true);
  assert.equal(result.matchedCount, 3);
  assert.equal(result.sanitizedNote, 'Ghi chú mới');
  assert.deepEqual(
    result.updatedRecords.map((r) => r.id),
    ['p1', 'p2']
  );
  // Does not clobber existing viaSharedNote
  assert.equal(result.updatedRecords[0].viaSharedNote, 'PGAE CB1');
  assert.equal(result.updatedRecords[0].viaAdminNote, 'Ghi chú mới');

  // Re-applying identical note produces zero writes
  const updatedAll = records.map((r) => result.updatedRecords.find((u) => u.id === r.id) ?? r);
  const noopResult = applyViaAdminNoteToRecords(updatedAll, '100058675316160', 'Ghi chú mới');
  assert.equal(noopResult.changed, false);
  assert.equal(noopResult.updatedRecords.length, 0);
});

test('applyViaAdminNoteToRecords ignores empty Via UID safely', () => {
  const records = [makePage({ id: 'p1', viaUid: '' })];
  const result = applyViaAdminNoteToRecords(records, '   ', 'Admin note');
  assert.equal(result.changed, false);
  assert.equal(result.matchedCount, 0);
  assert.equal(result.updatedRecords.length, 0);
});

test('normalizeNoteGroupKey collapses whitespace/case, NFC-normalizes Vietnamese, and maps blank notes to empty bucket', () => {
  assert.equal(normalizeNoteGroupKey('  PAGE   CB1\n '), 'page cb1');
  assert.equal(normalizeNoteGroupKey('page cb1'), 'page cb1');
  assert.equal(normalizeNoteGroupKey('đình chỉ'.normalize('NFD')), normalizeNoteGroupKey('đình chỉ'.normalize('NFC')));
  assert.equal(normalizeNoteGroupKey('   '), EMPTY_NOTE_GROUP_KEY);
  assert.equal(normalizeNoteGroupKey(undefined), EMPTY_NOTE_GROUP_KEY);
});

test('summarizeViaNoteGroups sorts notes in natural numeric order and keeps empty notes last', () => {
  const records = [
    makePage({ id: 'p1', viaUid: '1001', staffName: 'MS.HUYEN', viaAdminNote: '' }),
    makePage({ id: 'p2', viaUid: '2001', staffName: 'MS.HUYEN', viaAdminNote: 'PGAE CB10' }),
    makePage({ id: 'p3', viaUid: '3001', staffName: 'MS.HUYEN', viaAdminNote: 'PGAE CB7' }),
    makePage({ id: 'p4', viaUid: '3002', staffName: 'MS.HUYEN', viaAdminNote: 'PGAE CB7' }),
    makePage({ id: 'p5', viaUid: '4001', staffName: 'MS.HUYEN', viaAdminNote: 'PGAE CB2' }),
    makePage({ id: 'p6', viaUid: '5001', staffName: 'MS.LY', viaAdminNote: 'PGAE CB1' }),
    makePage({ id: 'p7', viaUid: '5001', staffName: 'MS.LY', viaAdminNote: '' }),
    makePage({ id: 'p8', viaUid: '6001', staffName: 'MS.HUYEN', viaAdminNote: 'pgae   cb1' }),
  ];

  const summaries = summarizeViaNoteGroups(records, 'admin');
  assert.deepEqual(
    summaries.map((s) => ({ key: s.key, viaCount: s.viaCount, pageCount: s.pageCount, isEmpty: s.isEmpty })),
    [
      { key: 'pgae cb1', viaCount: 2, pageCount: 3, isEmpty: false },
      { key: 'pgae cb2', viaCount: 1, pageCount: 1, isEmpty: false },
      { key: 'pgae cb7', viaCount: 2, pageCount: 2, isEmpty: false },
      { key: 'pgae cb10', viaCount: 1, pageCount: 1, isEmpty: false },
      { key: EMPTY_NOTE_GROUP_KEY, viaCount: 1, pageCount: 1, isEmpty: true },
    ]
  );
  assert.deepEqual(summaries[0].staffNames.sort(), ['MS.HUYEN', 'MS.LY']);
});

test('groupAndSortRecordsByViaNote keeps sibling Via pages contiguous and filters by selectedGroupKey', () => {
  const records = [
    makePage({ id: 'p1', viaUid: '1001', staffName: 'MS.LY', viaAdminNote: '' }),
    makePage({ id: 'p2', viaUid: '3001', staffName: 'MS.LY', viaAdminNote: 'PAGE CB1' }),
    makePage({ id: 'p3', viaUid: '4001', staffName: 'MS.HUYEN', viaAdminNote: 'page cb1' }),
    makePage({ id: 'p4', viaUid: '3001', staffName: 'MS.LY', viaAdminNote: '' }),
    makePage({ id: 'p5', viaUid: '2001', staffName: 'MS.LY', viaSharedNote: 'PGAE CB1' }),
  ];

  const groupedAdmin = groupAndSortRecordsByViaNote(records, 'admin');
  assert.deepEqual(
    groupedAdmin.map((r) => r.id),
    ['p2', 'p4', 'p3', 'p1', 'p5']
  );

  const onlyPageCb1 = groupAndSortRecordsByViaNote(records, 'admin', undefined, undefined, {
    selectedGroupKey: 'page cb1',
  });
  assert.deepEqual(
    onlyPageCb1.map((r) => r.id),
    ['p2', 'p4', 'p3']
  );

  const groupedShared = groupAndSortRecordsByViaNote(records, 'shared');
  assert.equal(groupedShared[0].id, 'p5');
});

test('buildNoteGroupThemeIndexMap assigns distinct colors per note group and keeps empty neutral', () => {
  const records = [
    makePage({ id: 'p1', viaUid: '1001', viaAdminNote: 'PGAE CB1' }),
    makePage({ id: 'p2', viaUid: '1002', viaAdminNote: 'PGAE CB1' }),
    makePage({ id: 'p3', viaUid: '1003', viaAdminNote: 'PGAE CB2' }),
    makePage({ id: 'p4', viaUid: '1004', viaAdminNote: 'PGAE CB3' }),
    makePage({ id: 'p5', viaUid: '1005', viaAdminNote: '' }),
  ];

  const summaries = summarizeViaNoteGroups(records, 'admin');
  const map = buildNoteGroupThemeIndexMap(summaries);

  const cb1 = map.get('pgae cb1');
  const cb2 = map.get('pgae cb2');
  const cb3 = map.get('pgae cb3');
  const empty = map.get(EMPTY_NOTE_GROUP_KEY);

  assert.equal(empty, -1);
  assert.ok(typeof cb1 === 'number' && cb1 >= 0 && cb1 < NOTE_GROUP_COLOR_COUNT);
  assert.ok(typeof cb2 === 'number' && cb2 >= 0 && cb2 < NOTE_GROUP_COLOR_COUNT);
  assert.ok(typeof cb3 === 'number' && cb3 >= 0 && cb3 < NOTE_GROUP_COLOR_COUNT);
  assert.equal(new Set([cb1, cb2, cb3]).size, 3);
});

test('buildNoteGroupThemeIndexMap respects custom overrides and avoids collisions for other groups', () => {
  const records = [
    makePage({ id: 'p1', viaUid: '1001', viaAdminNote: 'PGAE CB1' }),
    makePage({ id: 'p2', viaUid: '1002', viaAdminNote: 'PGAE CB2' }),
    makePage({ id: 'p3', viaUid: '1003', viaAdminNote: 'PGAE CB3' }),
  ];
  const summaries = summarizeViaNoteGroups(records, 'admin');
  const map = buildNoteGroupThemeIndexMap(summaries, {
    'pgae cb1': 5,
    'pgae cb2': 0,
    [EMPTY_NOTE_GROUP_KEY]: 2,
    'invalid': 99,
  });

  assert.equal(map.get('pgae cb1'), 5);
  assert.equal(map.get('pgae cb2'), 0);
  const cb3 = map.get('pgae cb3');
  assert.ok(typeof cb3 === 'number' && cb3 >= 0 && cb3 < NOTE_GROUP_COLOR_COUNT);
  assert.notEqual(cb3, 5);
  assert.notEqual(cb3, 0);
});

test('collectNoteGroupTransferPayload deduplicates Via UIDs, strips credentials, handles unassigned rows, and skips target staff', () => {
  const groupRecords = [
    makePage({ id: 'p1', viaUid: '1001|pass|2fa', staffName: 'MS.LY' }),
    makePage({ id: 'p2', viaUid: '1001', staffName: 'MS.LY' }),
    makePage({ id: 'p3', viaUid: '1002', staffName: 'MS.LY' }),
    makePage({ id: 'p4', viaUid: '1003', staffName: 'MS.HUYEN' }),
    makePage({ id: 'p5', viaUid: '   ', staffName: 'MS.LY' }),
  ];

  const payload = collectNoteGroupTransferPayload(groupRecords, '  MS.HUYEN  ');
  assert.equal(payload.targetStaffName, 'MS.HUYEN');
  assert.deepEqual(payload.viaUids, ['1001', '1002']);
  assert.deepEqual(payload.unassignedPageIds, ['p5']);
  assert.equal(payload.totalViasToMove, 2);
  assert.equal(payload.totalPagesToMove, 4);
  assert.equal(payload.alreadyOwnedCount, 1);
  assert.deepEqual(payload.sourceStaffNames, ['MS.LY']);

  const emptyTarget = collectNoteGroupTransferPayload(groupRecords, '   ');
  assert.equal(emptyTarget.totalPagesToMove, 0);
  assert.deepEqual(emptyTarget.viaUids, []);
  assert.deepEqual(emptyTarget.unassignedPageIds, []);
});

