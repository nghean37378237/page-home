import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPhotoRestorationPrompt,
  isSafePublicImageUrl,
  parseImageDataUrl,
  pickClosestGeminiAspectRatio,
} from './photoRestoreService';

test('pickClosestGeminiAspectRatio maps image dimensions to nearest supported ratio', () => {
  assert.equal(pickClosestGeminiAspectRatio(1000, 1000), '1:1');
  assert.equal(pickClosestGeminiAspectRatio(800, 1000), '3:4');
  assert.equal(pickClosestGeminiAspectRatio(1200, 900), '4:3');
  assert.equal(pickClosestGeminiAspectRatio(1080, 1920), '9:16');
  assert.equal(pickClosestGeminiAspectRatio(1920, 1080), '16:9');
  assert.equal(pickClosestGeminiAspectRatio(undefined, undefined), '3:4');
});

test('parseImageDataUrl parses valid base64 image payloads and rejects malformed strings', () => {
  const ok = parseImageDataUrl('data:image/jpeg;base64,aGVsbG8=');
  assert.deepEqual(ok, { mimeType: 'image/jpeg', base64Data: 'aGVsbG8=' });
  assert.equal(parseImageDataUrl('https://example.com/a.jpg'), null);
  assert.equal(parseImageDataUrl('data:text/plain;base64,aGVsbG8='), null);
});

test('isSafePublicImageUrl blocks SSRF private/loopback targets and allows public HTTPS URLs', () => {
  assert.equal(isSafePublicImageUrl('https://images.unsplash.com/photo-123'), true);
  assert.equal(isSafePublicImageUrl('http://localhost:3000/secret'), false);
  assert.equal(isSafePublicImageUrl('http://127.0.0.1/admin'), false);
  assert.equal(isSafePublicImageUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafePublicImageUrl('http://192.168.1.10/img.png'), false);
  assert.equal(isSafePublicImageUrl('file:///etc/passwd'), false);
});

test('buildPhotoRestorationPrompt enforces strict identity preservation for both modes', () => {
  const pro = buildPhotoRestorationPrompt('ai_restore_pro');
  const fast = buildPhotoRestorationPrompt('ai_restore_fast');
  assert.ok(pro.includes('STRICT IDENTITY & FRAMING LOCK'));
  assert.ok(pro.includes('2K ULTRA-CRISP'));
  assert.ok(fast.includes('STRICT IDENTITY & FRAMING LOCK'));
  assert.ok(fast.includes('FAST HD'));
});
