import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVideoFrameTimestamps,
  pickRandomVideoFrame,
  buildYouTubeInVideoFrameCandidates,
  isImageDataUrl,
  formatFrameTimestamp,
} from './videoFramePicker';

test('computeVideoFrameTimestamps spaces 4 frames inside a 30s video avoiding edges', () => {
  const ts = computeVideoFrameTimestamps(30, 4);
  assert.equal(ts.length, 4);
  assert.deepEqual(ts, [5.4, 12.6, 19.8, 25.2]);
  assert.ok(ts[0] > 0.5 && ts[ts.length - 1] < 29.5);
});

test('computeVideoFrameTimestamps handles very short and unknown durations safely', () => {
  const shortTs = computeVideoFrameTimestamps(1.4, 4);
  assert.equal(shortTs.length, 1);
  assert.equal(shortTs[0], 0.7);

  const fallbackTs = computeVideoFrameTimestamps(undefined, 4);
  assert.equal(fallbackTs.length, 4);
  assert.deepEqual(fallbackTs, [1.5, 4, 7, 10]);
});

test('pickRandomVideoFrame guarantees selecting a different index when excludeIndex is passed', () => {
  const frames = ['frame-0', 'frame-1', 'frame-2', 'frame-3'];
  for (let exclude = 0; exclude < frames.length; exclude++) {
    for (const r of [0, 0.25, 0.5, 0.75, 0.99]) {
      const picked = pickRandomVideoFrame(frames, exclude, () => r);
      assert.ok(picked !== null);
      assert.notEqual(picked.index, exclude);
      assert.equal(picked.item, frames[picked.index]);
    }
  }
  assert.equal(pickRandomVideoFrame([]), null);
  assert.deepEqual(pickRandomVideoFrame(['only']), { item: 'only', index: 0 });
});

test('buildYouTubeInVideoFrameCandidates builds strict canonical YouTube frame URLs', () => {
  const valid = buildYouTubeInVideoFrameCandidates('1x9QGIsLy8o');
  assert.deepEqual(valid.highRes, [
    'https://i.ytimg.com/vi/1x9QGIsLy8o/maxres1.jpg',
    'https://i.ytimg.com/vi/1x9QGIsLy8o/maxres2.jpg',
    'https://i.ytimg.com/vi/1x9QGIsLy8o/maxres3.jpg',
  ]);
  assert.equal(valid.mediumRes[1], 'https://i.ytimg.com/vi/1x9QGIsLy8o/sd2.jpg');
  assert.equal(valid.fallbackRes[2], 'https://i.ytimg.com/vi/1x9QGIsLy8o/hq3.jpg');

  const invalid = buildYouTubeInVideoFrameCandidates('bad/id?x=1');
  assert.deepEqual(invalid.highRes, []);
});

test('isImageDataUrl and formatFrameTimestamp behave accurately', () => {
  assert.equal(isImageDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isImageDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isImageDataUrl('https://i.ytimg.com/vi/1x9QGIsLy8o/maxres1.jpg'), false);
  assert.equal(isImageDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);

  assert.equal(formatFrameTimestamp(8.2), '0:08');
  assert.equal(formatFrameTimestamp(75), '1:15');
  assert.equal(formatFrameTimestamp(undefined), '');
});
