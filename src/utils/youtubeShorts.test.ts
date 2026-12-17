import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseYouTubeVideoUrl,
  isYouTubeUrl,
  extractYouTubeWatchMetadataFromHtml,
} from './youtubeShorts';

test('parses standard YouTube Shorts URL with query parameters', () => {
  const res = parseYouTubeVideoUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share&si=abc123');
  assert.ok(res);
  assert.equal(res.videoId, 'dQw4w9WgXcQ');
  assert.equal(res.isShorts, true);
  assert.equal(res.canonicalWatchUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(res.canonicalShortsUrl, 'https://www.youtube.com/shorts/dQw4w9WgXcQ');
  assert.equal(res.thumbnailUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.equal(res.maxResThumbnailUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg');
});

test('parses mobile, bare-domain, youtu.be, and watch URLs', () => {
  const mobile = parseYouTubeVideoUrl('https://m.youtube.com/shorts/abcDEF_12-9/');
  assert.ok(mobile);
  assert.equal(mobile.videoId, 'abcDEF_12-9');
  assert.equal(mobile.isShorts, true);

  const bare = parseYouTubeVideoUrl('youtube.com/shorts/abcDEF_12-9');
  assert.ok(bare);
  assert.equal(bare.videoId, 'abcDEF_12-9');
  assert.equal(bare.isShorts, true);

  const shortLink = parseYouTubeVideoUrl('https://youtu.be/abcDEF_12-9?t=12');
  assert.ok(shortLink);
  assert.equal(shortLink.videoId, 'abcDEF_12-9');
  assert.equal(shortLink.isShorts, false);

  const watch = parseYouTubeVideoUrl('https://www.youtube.com/watch?v=abcDEF_12-9&list=PL123');
  assert.ok(watch);
  assert.equal(watch.videoId, 'abcDEF_12-9');
  assert.equal(watch.isShorts, false);
});

test('rejects invalid hosts, private IPs, credential tricks, and malformed video IDs', () => {
  const badUrls = [
    '',
    'not a url',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'https://evil-youtube.com/shorts/dQw4w9WgXcQ',
    'https://youtube.com.evil.com/shorts/dQw4w9WgXcQ',
    'https://youtube.com@127.0.0.1/shorts/dQw4w9WgXcQ',
    'http://127.0.0.1/shorts/dQw4w9WgXcQ',
    'http://169.254.169.254/latest/meta-data/',
    'https://www.youtube.com/shorts/tooShort',
    'https://www.youtube.com/shorts/wayTooLongVideoId123',
    'https://www.youtube.com/shorts/bad$char123',
    'https://www.youtube.com/@somechannel',
    'https://vimeo.com/123456789',
  ];

  for (const url of badUrls) {
    assert.equal(parseYouTubeVideoUrl(url), null, `Expected rejection for: ${url}`);
    assert.equal(isYouTubeUrl(url), false, `Expected isYouTubeUrl=false for: ${url}`);
  }
});

test('extracts watch page title, description, and author safely', () => {
  const mockHtml = `
    <html>
      <head>
        <meta property="og:title" content="The Quiet Janitor&#39;s Secret &amp; Legacy" />
        <meta name="description" content="Fallback meta desc" />
      </head>
      <body>
        <script>
          var ytInitialPlayerResponse = {"videoDetails":{"author":"Story Shorts HQ","shortDescription":"He worked for 20 years in silence.\\nThen the envelope opened."}};
        </script>
      </body>
    </html>
  `;
  const meta = extractYouTubeWatchMetadataFromHtml(mockHtml);
  assert.equal(meta.title, "The Quiet Janitor's Secret & Legacy");
  assert.equal(meta.authorName, 'Story Shorts HQ');
  assert.equal(meta.description, 'He worked for 20 years in silence.\nThen the envelope opened.');
  assert.equal(meta.isUnavailable, false);
});

test('detects unavailable YouTube videos and strips default homepage meta description', () => {
  const unavailableHtml = `
    <html>
      <head>
        <meta name="description" content="Enjoy the videos and music you love, upload original content, and share it all with friends, family, and the world on YouTube." />
      </head>
      <body>
        <script>
          var ytInitialPlayerResponse = {"playabilityStatus":{"status":"ERROR","reason":"This video is unavailable"}};
        </script>
      </body>
    </html>
  `;
  const meta = extractYouTubeWatchMetadataFromHtml(unavailableHtml);
  assert.equal(meta.isUnavailable, true);
  assert.equal(meta.unavailableReason, 'This video is unavailable');
  assert.equal(meta.description, '');
  assert.equal(meta.title, '');
});
