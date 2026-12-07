import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseShortVideoUrl,
  parseTikTokVideoUrl,
  isShortVideoUrl,
  isTikTokUrl,
  isAllowedTikTokMediaUrl,
} from './shortVideoUrl';

test('parses user sample YouTube Shorts URL cleanly', () => {
  const res = parseShortVideoUrl('https://www.youtube.com/shorts/1x9QGIsLy8o');
  assert.ok(res);
  assert.equal(res.platform, 'youtube');
  if (res.platform === 'youtube') {
    assert.equal(res.videoId, '1x9QGIsLy8o');
    assert.equal(res.isShorts, true);
    assert.equal(res.canonicalWatchUrl, 'https://www.youtube.com/watch?v=1x9QGIsLy8o');
  }
});

test('parses user sample TikTok URL and mobile/short TikTok formats', () => {
  const sample = parseShortVideoUrl('https://www.tiktok.com/@dramarush197/video/7716252671753194774?is_from_webapp=1');
  assert.ok(sample);
  assert.equal(sample.platform, 'tiktok');
  if (sample.platform === 'tiktok') {
    assert.equal(sample.videoId, '7716252671753194774');
    assert.equal(sample.authorHandle, 'dramarush197');
    assert.equal(sample.isShortRedirect, false);
    assert.equal(sample.canonicalUrl, 'https://www.tiktok.com/@dramarush197/video/7716252671753194774');
  }

  const shortVm = parseTikTokVideoUrl('https://vm.tiktok.com/ZM8abc123/');
  assert.ok(shortVm);
  assert.equal(shortVm.isShortRedirect, true);
  assert.equal(shortVm.canonicalUrl, 'https://vm.tiktok.com/ZM8abc123/');

  const shortVt = parseTikTokVideoUrl('vt.tiktok.com/ZS9xyz789/');
  assert.ok(shortVt);
  assert.equal(shortVt.isShortRedirect, true);
  assert.equal(shortVt.canonicalUrl, 'https://vt.tiktok.com/ZS9xyz789/');

  const tShort = parseTikTokVideoUrl('https://www.tiktok.com/t/ZP8abcdef/');
  assert.ok(tShort);
  assert.equal(tShort.isShortRedirect, true);

  const mobile = parseTikTokVideoUrl('https://m.tiktok.com/v/7716252671753194774.html');
  assert.ok(mobile);
  assert.equal(mobile.videoId, '7716252671753194774');
});

test('rejects spoofed TikTok/YouTube domains, private IPs, and non-video profiles', () => {
  const invalidUrls = [
    '',
    'https://evil-tiktok.com/@dramarush197/video/7716252671753194774',
    'https://tiktok.com.evil.com/@dramarush197/video/7716252671753194774',
    'https://tiktok.com@127.0.0.1/@dramarush197/video/7716252671753194774',
    'http://127.0.0.1/@dramarush197/video/7716252671753194774',
    'javascript:alert(1)',
    'https://www.tiktok.com/@dramarush197',
    'https://www.tiktok.com/@dramarush197/video/123',
    'https://vimeo.com/123456789',
  ];

  for (const url of invalidUrls) {
    assert.equal(parseShortVideoUrl(url), null, `Expected rejection for: ${url}`);
    assert.equal(isShortVideoUrl(url), false);
    assert.equal(isTikTokUrl(url), false);
  }
});

test('validates TikTok CDN media URLs strictly', () => {
  assert.equal(
    isAllowedTikTokMediaUrl('https://v19.tiktokcdn-us.com/abc/video/tos/no1a/foo.mp4'),
    true
  );
  assert.equal(
    isAllowedTikTokMediaUrl('https://p16-common-sign.tiktokcdn-us.com/tos-no1a/cover.jpeg'),
    true
  );
  assert.equal(isAllowedTikTokMediaUrl('https://www.tikwm.com/video/media/play/123.mp4'), true);

  assert.equal(isAllowedTikTokMediaUrl('http://v19.tiktokcdn-us.com/insecure.mp4'), false);
  assert.equal(isAllowedTikTokMediaUrl('https://127.0.0.1/video.mp4'), false);
  assert.equal(isAllowedTikTokMediaUrl('https://evil.com/tiktokcdn.com/video.mp4'), false);
  assert.equal(isAllowedTikTokMediaUrl('https://v19.tiktokcdn-us.com@evil.com/video.mp4'), false);
});
