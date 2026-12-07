import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBatchEntryFilename,
  buildBatchZipFilename,
  buildZipBytes,
  computeCrc32,
  sanitizeZipEntryPath,
} from './zipBuilder';

test('computeCrc32 matches standard IEEE 802.3 CRC-32 test vector', () => {
  const vector = new TextEncoder().encode('123456789');
  assert.equal(computeCrc32(vector), 0xcbf43926);
});

test('sanitizeZipEntryPath strips unsafe characters and parent directory traversal', () => {
  assert.equal(sanitizeZipEntryPath('../folder\\a:b*c?.png'), 'folder/a_b_c_.png');
  assert.equal(sanitizeZipEntryPath('Bai_Viet_3x4/01_mau.png'), 'Bai_Viet_3x4/01_mau.png');
  assert.equal(sanitizeZipEntryPath(''), 'image.png');
});

test('buildBatchEntryFilename and buildBatchZipFilename produce ordered clean names', () => {
  assert.equal(
    buildBatchEntryFilename(1, '3-right-hero-60-40', '2026-12-06', 'Bai_Viet_3x4'),
    'Bai_Viet_3x4/01_3-right-hero-60-40_2026-12-06.png'
  );
  assert.equal(
    buildBatchEntryFilename(10, '3-top-big', '2026-12-06'),
    '10_3-top-big_2026-12-06.png'
  );
  assert.equal(buildBatchZipFilename('post', 10, '2026-12-06'), 'Bo_10_Anh_Bai_Viet_2026-12-06.zip');
  assert.equal(buildBatchZipFilename('story', 5, '2026-12-06'), 'Bo_5_Anh_Story_2026-12-06.zip');
  assert.equal(buildBatchZipFilename('all', 15, '2026-12-06'), 'Bo_Tat_Ca_15_Mau_Anh_2026-12-06.zip');
});

test('buildZipBytes encodes valid PKZIP headers, deduplicates names, and preserves binary payloads', () => {
  const payloadA = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const payloadB = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 10, 20, 30, 40, 50]);

  const zip = buildZipBytes([
    { name: 'Bai_Viet_3x4/01_sample.png', data: payloadA, lastModified: new Date('2026-12-06T10:00:00Z') },
    { name: 'Bai_Viet_3x4/01_sample.png', data: payloadB, lastModified: new Date('2026-12-06T10:00:00Z') },
  ]);

  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // Starts with Local File Header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);

  // Ends with EOCD signature PK\x05\x06 and entry count = 2
  const eocdOffset = zip.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 2);
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);

  // Verify first entry payload bytes appear intact right after its local header
  const nameLen1 = view.getUint16(26, true);
  const data1Start = 30 + nameLen1;
  assert.deepEqual(zip.slice(data1Start, data1Start + payloadA.length), payloadA);

  // Verify second entry deduplicated name contains "_2.png"
  const local2Start = data1Start + payloadA.length;
  assert.equal(view.getUint32(local2Start, true), 0x04034b50);
  const nameLen2 = view.getUint16(local2Start + 26, true);
  const name2 = new TextDecoder().decode(zip.slice(local2Start + 30, local2Start + 30 + nameLen2));
  assert.equal(name2, 'Bai_Viet_3x4/01_sample_2.png');
  const data2Start = local2Start + 30 + nameLen2;
  assert.deepEqual(zip.slice(data2Start, data2Start + payloadB.length), payloadB);
});
