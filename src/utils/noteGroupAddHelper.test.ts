import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNoteGroupPageRecords,
  findConflictingNoteForVia,
  parseQuickPageLines,
  parseQuickViaInput,
} from './noteGroupAddHelper';

test('parseQuickPageLines parses plain names, Name|Link, Link|Name, bare URLs, and skips blanks', () => {
  const input = [
    '',
    '  Movie Fan Active  ',
    'Cinema Hub | https://www.facebook.com/cinemahub',
    'https://www.facebook.com/profile.php?id=1000999888777 | Viral Clips',
    'fb.com/profile.php?id=1000111222333',
    '   ',
  ].join('\r\n');

  const result = parseQuickPageLines(input);
  assert.equal(result.length, 4);
  assert.equal(result[0].pageName, 'Movie Fan Active');
  assert.match(result[0].pageLink, /facebook\.com\/search\/top\?q=Movie%20Fan%20Active/);

  assert.equal(result[1].pageName, 'Cinema Hub');
  assert.equal(result[1].pageLink, 'https://www.facebook.com/cinemahub');

  assert.equal(result[2].pageName, 'Viral Clips');
  assert.equal(result[2].pageLink, 'https://www.facebook.com/profile.php?id=1000999888777');

  assert.equal(result[3].pageName, 'Page 1000111222333');
  assert.equal(result[3].pageLink, 'https://fb.com/profile.php?id=1000111222333');
});

test('parseQuickViaInput handles plain UID and full piped Via credentials', () => {
  const plain = parseQuickViaInput('  10005881174355  ');
  assert.equal(plain.viaUid, '10005881174355');
  assert.equal(plain.fullVia, '');
  assert.equal(plain.hasCredentials, false);

  const full = parseQuickViaInput('10005881174355|SecretPass123|JBSWY3DPEHPK3PXP|abc@gmail.com|MailPass');
  assert.equal(full.viaUid, '10005881174355');
  assert.equal(full.pass, 'SecretPass123');
  assert.equal(full.twoFa, 'JBSWY3DPEHPK3PXP');
  assert.equal(full.email, 'abc@gmail.com');
  assert.equal(full.emailPass, 'MailPass');
  assert.equal(full.hasCredentials, true);
  assert.equal(
    full.fullVia,
    '10005881174355|SecretPass123|JBSWY3DPEHPK3PXP|abc@gmail.com|MailPass'
  );
});

test('buildNoteGroupPageRecords assigns viaAdminNote or viaSharedNote cleanly and keeps defaults', () => {
  const pages = parseQuickPageLines('Page A\nPage B');
  const adminRecords = buildNoteGroupPageRecords({
    staffName: 'MS.HUYEN',
    viaUid: '10005881174355|pass|2fa',
    fullVia: '10005881174355|pass|2fa',
    pageLines: pages,
    noteGroupSource: 'admin',
    groupNoteLabel: '  PAGE CM5  ',
    bmNote: '  BM Bao 1  ',
    dateStr: '30/12',
  });

  assert.equal(adminRecords.length, 2);
  assert.equal(adminRecords[0].viaUid, '10005881174355');
  assert.equal(adminRecords[0].staffName, 'MS.HUYEN');
  assert.equal(adminRecords[0].viaAdminNote, 'PAGE CM5');
  assert.equal(adminRecords[0].viaSharedNote, undefined);
  assert.equal(adminRecords[0].bmNote, 'BM Bao 1');
  assert.equal(adminRecords[0].progressStatus, 'Đang làm');
  assert.equal(adminRecords[0].isCompleted, true);
  assert.equal(adminRecords[0].date, '30/12');
  assert.equal(adminRecords[0].postingDate, '30/12');

  const sharedRecords = buildNoteGroupPageRecords({
    staffName: 'MS.LY',
    viaUid: '1000999',
    pageLines: pages,
    noteGroupSource: 'shared',
    groupNoteLabel: 'VIP 1',
    dateStr: '30/12',
  });
  assert.equal(sharedRecords[0].viaSharedNote, 'VIP 1');
  assert.equal(sharedRecords[0].viaAdminNote, undefined);

  const emptyNoteRecords = buildNoteGroupPageRecords({
    staffName: 'MS.LY',
    viaUid: '1000999',
    pageLines: pages,
    noteGroupSource: 'admin',
    groupNoteLabel: '',
  });
  assert.equal(emptyNoteRecords[0].viaAdminNote, undefined);
});

test('findConflictingNoteForVia detects different group note on same Via UID', () => {
  const sample = [
    { viaUid: '1000111', viaAdminNote: 'PAGE CM5', viaSharedNote: '' },
    { viaUid: '1000222', viaAdminNote: 'PGAE CB1', viaSharedNote: 'Note A' },
  ];

  assert.equal(findConflictingNoteForVia(sample, '1000111', 'admin', 'page cm5'), null);
  assert.equal(findConflictingNoteForVia(sample, '1000222', 'admin', 'PAGE CM5'), 'PGAE CB1');
  assert.equal(findConflictingNoteForVia(sample, '1000333', 'admin', 'PAGE CM5'), null);
  assert.equal(findConflictingNoteForVia(sample, '1000222', 'shared', 'Note B'), 'Note A');
});
