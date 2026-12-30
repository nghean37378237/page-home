import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PAGE_NOTE_PRESETS,
  buildPageNoteTooltip,
  countPageNoteStatuses,
  formatPageNoteTimestamp,
  getPageNotePreset,
  hasAnyPageNote,
  matchesPageNoteFilter,
  normalizePageNoteStatus,
  sanitizePageNoteText,
} from './pageNoteHelper';

test('normalizePageNoteStatus handles canonical keys, Vietnamese labels, and unknown values', () => {
  assert.equal(normalizePageNoteStatus('posted'), 'posted');
  assert.equal(normalizePageNoteStatus('Lên bài'), 'posted');
  assert.equal(normalizePageNoteStatus('not_posted'), 'not_posted');
  assert.equal(normalizePageNoteStatus('không lên bài'), 'not_posted');
  assert.equal(normalizePageNoteStatus('story_error'), 'story_error');
  assert.equal(normalizePageNoteStatus('lỗi không lên story'), 'story_error');
  assert.equal(normalizePageNoteStatus('story_posted'), 'story_posted');
  assert.equal(normalizePageNoteStatus('Lên Story'), 'story_posted');
  assert.equal(normalizePageNoteStatus('unknown'), 'none');
  assert.equal(normalizePageNoteStatus(undefined), 'none');
});

test('getPageNotePreset returns semantic colors matching each status', () => {
  assert.equal(getPageNotePreset('posted').label, 'Lên bài');
  assert.match(PAGE_NOTE_PRESETS.posted.selectClass, /emerald-600/);
  assert.match(PAGE_NOTE_PRESETS.story_posted.selectClass, /blue-600/);
  assert.match(PAGE_NOTE_PRESETS.not_posted.selectClass, /amber-500/);
  assert.match(PAGE_NOTE_PRESETS.story_error.selectClass, /rose-600/);
});

test('sanitizePageNoteText flattens newlines, trims, and caps at 500 chars', () => {
  assert.equal(sanitizePageNoteText('  lỗi\r\nstory  '), 'lỗi story');
  assert.equal(sanitizePageNoteText('a'.repeat(600)).length, 500);
});

test('formatPageNoteTimestamp formats dd/mm hh:mm reliably', () => {
  const sample = new Date(2026, 11, 29, 8, 5);
  assert.equal(formatPageNoteTimestamp(sample), '29/12 08:05');
});

test('hasAnyPageNote, matchesPageNoteFilter, and countPageNoteStatuses work accurately', () => {
  const rows = [
    { pageNoteStatus: 'posted', pageNoteText: '' },
    { pageNoteStatus: 'story_posted', pageNoteText: 'done' },
    { pageNoteStatus: 'not_posted', pageNoteText: '' },
    { pageNoteStatus: 'story_error', pageNoteText: 'fail' },
    { pageNoteStatus: 'none', pageNoteText: 'ghi chú riêng' },
    { pageNoteStatus: 'none', pageNoteText: '' },
  ];

  assert.equal(hasAnyPageNote(rows[0]), true);
  assert.equal(hasAnyPageNote(rows[4]), true);
  assert.equal(hasAnyPageNote(rows[5]), false);

  assert.equal(rows.filter((r) => matchesPageNoteFilter(r, 'all')).length, 6);
  assert.equal(rows.filter((r) => matchesPageNoteFilter(r, 'posted')).length, 1);
  assert.equal(rows.filter((r) => matchesPageNoteFilter(r, 'story_error')).length, 1);
  assert.equal(rows.filter((r) => matchesPageNoteFilter(r, 'has_note')).length, 5);
  assert.equal(rows.filter((r) => matchesPageNoteFilter(r, 'empty')).length, 1);

  const counts = countPageNoteStatuses(rows);
  assert.equal(counts.posted, 1);
  assert.equal(counts.story_posted, 1);
  assert.equal(counts.not_posted, 1);
  assert.equal(counts.story_error, 1);
  assert.equal(counts.none, 2);
  assert.equal(counts.hasNote, 5);
});

test('buildPageNoteTooltip surfaces legacy viaTransferNote hint only when page note is empty', () => {
  assert.match(
    buildPageNoteTooltip({
      pageNoteStatus: 'none',
      pageNoteText: '',
      legacyViaTransferNote: 'Chuyển nhóm PGAE CB1',
    }),
    /Lịch sử đổi Via cũ: Chuyển nhóm PGAE CB1/
  );
  assert.doesNotMatch(
    buildPageNoteTooltip({
      pageNoteStatus: 'posted',
      pageNoteText: 'ổn định',
      pageNoteUpdatedAt: '29/12 10:15',
      legacyViaTransferNote: 'Chuyển nhóm PGAE CB1',
    }),
    /Lịch sử đổi Via cũ/
  );
});
