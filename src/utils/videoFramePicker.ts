export interface VideoFrameCandidate {
  url: string;
  alt: string;
  label?: string;
  timestampSec?: number;
  isInVideoFrame: boolean;
}

const DEFAULT_FRAME_RATIOS = [0.18, 0.42, 0.66, 0.84];
const FALLBACK_TIMESTAMPS = [1.5, 4, 7, 10];

/**
 * Computes evenly distributed timestamps well inside a video (avoiding intro/outro fades)
 * for extracting real scene frames with ffmpeg.
 */
export function computeVideoFrameTimestamps(
  durationSeconds?: number,
  count = 4
): number[] {
  const safeCount = Math.max(1, Math.min(8, Math.round(count)));

  if (
    typeof durationSeconds !== 'number' ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    return FALLBACK_TIMESTAMPS.slice(0, safeCount);
  }

  if (durationSeconds <= 2) {
    const mid = Math.max(0.2, Number((durationSeconds * 0.5).toFixed(2)));
    return [mid];
  }

  const ratios =
    safeCount === 4
      ? DEFAULT_FRAME_RATIOS
      : Array.from({ length: safeCount }, (_, idx) => {
          if (safeCount === 1) return 0.5;
          const start = 0.16;
          const end = 0.86;
          return start + ((end - start) * idx) / (safeCount - 1);
        });

  const minSec = Math.min(0.6, durationSeconds * 0.1);
  const maxSec = Math.max(minSec, durationSeconds - Math.min(0.8, durationSeconds * 0.1));

  const seen = new Set<number>();
  const result: number[] = [];

  for (const r of ratios) {
    const raw = durationSeconds * r;
    const clamped = Math.max(minSec, Math.min(maxSec, raw));
    const rounded = Number(clamped.toFixed(2));
    if (!seen.has(rounded)) {
      seen.add(rounded);
      result.push(rounded);
    }
  }

  return result.length > 0 ? result : [Number((durationSeconds * 0.5).toFixed(2))];
}

/**
 * Picks a random item from a list of extracted video frames.
 * When `excludeIndex` is provided and there are at least 2 items, guarantees picking
 * a different index so "Random frame" actions always visibly change the image.
 */
export function pickRandomVideoFrame<T>(
  frames: T[],
  excludeIndex?: number,
  rng: () => number = Math.random
): { item: T; index: number } | null {
  if (!Array.isArray(frames) || frames.length === 0) return null;
  if (frames.length === 1) {
    return { item: frames[0], index: 0 };
  }

  const normalizedExclude =
    typeof excludeIndex === 'number' &&
    Number.isInteger(excludeIndex) &&
    excludeIndex >= 0 &&
    excludeIndex < frames.length
      ? excludeIndex
      : -1;

  const candidateIndices: number[] = [];
  for (let i = 0; i < frames.length; i++) {
    if (i !== normalizedExclude) {
      candidateIndices.push(i);
    }
  }

  const safeRand = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
  const chosenIdx = candidateIndices[Math.floor(safeRand * candidateIndices.length)];
  return {
    item: frames[chosenIdx],
    index: chosenIdx,
  };
}

/**
 * Builds ordered quality tiers of YouTube's auto-extracted in-video scene frames
 * (slots 1, 2, 3 captured inside the actual video timeline, distinct from the static poster).
 */
export function buildYouTubeInVideoFrameCandidates(videoId: string): {
  highRes: string[];
  mediumRes: string[];
  fallbackRes: string[];
} {
  const cleanId = String(videoId || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(cleanId)) {
    return { highRes: [], mediumRes: [], fallbackRes: [] };
  }
  return {
    highRes: [
      `https://i.ytimg.com/vi/${cleanId}/maxres1.jpg`,
      `https://i.ytimg.com/vi/${cleanId}/maxres2.jpg`,
      `https://i.ytimg.com/vi/${cleanId}/maxres3.jpg`,
    ],
    mediumRes: [
      `https://i.ytimg.com/vi/${cleanId}/sd1.jpg`,
      `https://i.ytimg.com/vi/${cleanId}/sd2.jpg`,
      `https://i.ytimg.com/vi/${cleanId}/sd3.jpg`,
    ],
    fallbackRes: [
      `https://i.ytimg.com/vi/${cleanId}/hq1.jpg`,
      `https://i.ytimg.com/vi/${cleanId}/hq2.jpg`,
      `https://i.ytimg.com/vi/${cleanId}/hq3.jpg`,
    ],
  };
}

/**
 * Returns true if the URL is a base64-encoded image data URI (e.g. extracted MP4 frame).
 */
export function isImageDataUrl(url: string): boolean {
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(String(url || '').trim());
}

/**
 * Formats a timestamp in seconds into a compact Vietnamese scene label (e.g. "0:08").
 */
export function formatFrameTimestamp(seconds?: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '';
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
