import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafeExternalImageUrl,
  isPinterestImageUrl,
  upgradePinterestImageUrl,
  getCanonicalImageDedupKey,
  buildPinterestSearchQueries,
  prioritizePinterestResults,
} from './pinterestImageSearch';

test('isSafeExternalImageUrl accepts public image URLs and rejects private/local/non-http URLs', () => {
  assert.equal(
    isSafeExternalImageUrl('https://i.pinimg.com/originals/eb/16/a6/eb16a67ccae90e91c11a69a66d862d14.jpg'),
    true
  );
  assert.equal(isSafeExternalImageUrl('https://example.com/photo.webp'), true);
  assert.equal(isSafeExternalImageUrl('http://localhost:3000/img.jpg'), false);
  assert.equal(isSafeExternalImageUrl('http://127.0.0.1/secret.jpg'), false);
  assert.equal(isSafeExternalImageUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafeExternalImageUrl('http://10.0.0.5/internal.png'), false);
  assert.equal(isSafeExternalImageUrl('http://192.168.1.10/cam.jpg'), false);
  assert.equal(isSafeExternalImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalImageUrl('file:///etc/passwd'), false);
  assert.equal(isSafeExternalImageUrl('https://i.pinimg.com/anim.gif'), false);
});

test('isPinterestImageUrl accurately matches pinterest and pinimg domains only', () => {
  assert.equal(isPinterestImageUrl('https://i.pinimg.com/736x/ab/cd/ef/abcdef1234567890.jpg'), true);
  assert.equal(isPinterestImageUrl('https://www.pinterest.com/pin/123456/'), true);
  assert.equal(isPinterestImageUrl('https://vn.pinterest.com/pin/123456/'), true);
  assert.equal(isPinterestImageUrl('https://notpinterest.com/photo.jpg'), false);
  assert.equal(isPinterestImageUrl('https://evil-pinimg.com/photo.jpg'), false);
});

test('upgradePinterestImageUrl upgrades small thumbnails to 736x and keeps originals untouched', () => {
  assert.equal(
    upgradePinterestImageUrl('https://i.pinimg.com/236x/c7/dd/b8/c7ddb8d7c7f51fd94a2e164648e5ce1e.jpg'),
    'https://i.pinimg.com/736x/c7/dd/b8/c7ddb8d7c7f51fd94a2e164648e5ce1e.jpg'
  );
  assert.equal(
    upgradePinterestImageUrl('https://i.pinimg.com/474x/c7/dd/b8/c7ddb8d7c7f51fd94a2e164648e5ce1e.jpg'),
    'https://i.pinimg.com/736x/c7/dd/b8/c7ddb8d7c7f51fd94a2e164648e5ce1e.jpg'
  );
  assert.equal(
    upgradePinterestImageUrl('https://i.pinimg.com/originals/c7/dd/b8/c7ddb8d7c7f51fd94a2e164648e5ce1e.png'),
    'https://i.pinimg.com/originals/c7/dd/b8/c7ddb8d7c7f51fd94a2e164648e5ce1e.png'
  );
  assert.equal(
    upgradePinterestImageUrl('https://cdn.example.com/236x/photo.jpg'),
    'https://cdn.example.com/236x/photo.jpg'
  );
});

test('getCanonicalImageDedupKey collapses different Pinterest sizes to the same hash key', () => {
  const k236 = getCanonicalImageDedupKey('https://i.pinimg.com/236x/eb/16/a6/eb16a67ccae90e91c11a69a66d862d14.jpg');
  const k736 = getCanonicalImageDedupKey('https://i.pinimg.com/736x/eb/16/a6/eb16a67ccae90e91c11a69a66d862d14.jpg');
  const kOrig = getCanonicalImageDedupKey('https://i.pinimg.com/originals/eb/16/a6/eb16a67ccae90e91c11a69a66d862d14.jpg');
  assert.equal(k236, k736);
  assert.equal(k736, kOrig);
  assert.equal(kOrig, 'pinimg:eb16a67ccae90e91c11a69a66d862d14');
});

test('prioritizePinterestResults puts Pinterest results strictly first and deduplicates pin sizes', () => {
  const results = prioritizePinterestResults(
    [
      { url: 'https://cdn.dailymail.co.uk/a.jpg', score: 250, source: 'web' as const },
      {
        url: 'https://i.pinimg.com/736x/eb/16/a6/eb16a67ccae90e91c11a69a66d862d14.jpg',
        score: 110,
        source: 'pinterest' as const,
      },
      {
        url: 'https://i.pinimg.com/originals/eb/16/a6/eb16a67ccae90e91c11a69a66d862d14.jpg',
        score: 115,
        source: 'pinterest' as const,
      },
      {
        url: 'https://i.pinimg.com/originals/8c/1f/82/8c1f8228c4bd1c0dc7d57aedbd6391ab.jpg',
        score: 140,
        source: 'pinterest' as const,
      },
      { url: 'http://127.0.0.1/bad.jpg', score: 999, source: 'pinterest' as const },
    ],
    5
  );

  assert.equal(results.length, 3);
  assert.equal(results[0].url, 'https://i.pinimg.com/originals/8c/1f/82/8c1f8228c4bd1c0dc7d57aedbd6391ab.jpg');
  assert.equal(results[1].url, 'https://i.pinimg.com/originals/eb/16/a6/eb16a67ccae90e91c11a69a66d862d14.jpg');
  assert.equal(results[2].url, 'https://cdn.dailymail.co.uk/a.jpg');
  assert.equal(results[0].source, 'pinterest');
  assert.equal(results[2].source, 'web');
});

test('buildPinterestSearchQueries creates focused deduplicated queries', () => {
  const queries = buildPinterestSearchQueries({
    primaryPerson: 'Sydney Sweeney',
    outfitKeywords: ['red bikini'],
    eventKeywords: ['beach'],
    explicitQuery: 'Sydney Sweeney',
  });
  assert.ok(queries.length >= 3);
  assert.equal(queries[0], 'Sydney Sweeney');
  assert.ok(queries.some((q) => q.includes('red bikini')));
});
