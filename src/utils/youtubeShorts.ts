export interface ParsedYouTubeVideo {
  videoId: string;
  isShorts: boolean;
  canonicalWatchUrl: string;
  canonicalShortsUrl: string;
  oEmbedUrl: string;
  thumbnailUrl: string;
  maxResThumbnailUrl: string;
  sdThumbnailUrl: string;
}

export interface ExtractedYouTubeWatchMetadata {
  title: string;
  description: string;
  authorName: string;
  isUnavailable?: boolean;
  unavailableReason?: string;
}

const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const BARE_YOUTUBE_PREFIX_REGEX = /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i;

const YOUTUBE_GENERIC_DESCRIPTION_REGEX =
  /^enjoy the videos and music you love,\s*upload original content,\s*and share it all with friends,\s*family,\s*and the world on youtube\.?$/i;

function isGenericYouTubeDescription(text: string): boolean {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return true;
  return YOUTUBE_GENERIC_DESCRIPTION_REGEX.test(cleaned);
}

/**
 * Strictly parses and validates a YouTube Shorts / YouTube Video URL.
 * Enforces an explicit hostname allowlist and 11-character ID format so all
 * downstream outbound URLs are reconstructed solely from the validated ID.
 */
export function parseYouTubeVideoUrl(rawUrl: string): ParsedYouTubeVideo | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) return null;

  const normalizedInput = BARE_YOUTUBE_PREFIX_REGEX.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(normalizedInput);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  // Reject credential-in-URL tricks (e.g. https://youtube.com@evil.com/...)
  if (parsed.username || parsed.password) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  const pathSegments = parsed.pathname
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean);

  let videoId = '';
  let isShorts = false;

  if (host === 'youtu.be') {
    videoId = pathSegments[0] || '';
  } else {
    const first = (pathSegments[0] || '').toLowerCase();
    if (first === 'shorts') {
      videoId = pathSegments[1] || '';
      isShorts = true;
    } else if (first === 'watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else if (first === 'embed' || first === 'live' || first === 'v') {
      videoId = pathSegments[1] || '';
    }
  }

  if (!YOUTUBE_VIDEO_ID_REGEX.test(videoId)) {
    return null;
  }

  const canonicalWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const canonicalShortsUrl = `https://www.youtube.com/shorts/${videoId}`;

  return {
    videoId,
    isShorts,
    canonicalWatchUrl,
    canonicalShortsUrl,
    oEmbedUrl: `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalWatchUrl)}&format=json`,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    maxResThumbnailUrl: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    sdThumbnailUrl: `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
  };
}

export function isYouTubeUrl(rawUrl: string): boolean {
  return parseYouTubeVideoUrl(rawUrl) !== null;
}

function decodeBasicHtmlEntities(value: string): string {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\u0026/g, '&')
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .trim();
}

/**
 * Extracts basic title, description, channel name, and playability status from a YouTube
 * watch/shorts page HTML as supplementary text context (never relies on unsafe evaluation).
 */
export function extractYouTubeWatchMetadataFromHtml(html: string): ExtractedYouTubeWatchMetadata {
  const source = String(html || '');
  if (!source) {
    return { title: '', description: '', authorName: '' };
  }

  let title = '';
  let description = '';
  let authorName = '';
  let isUnavailable = false;
  let unavailableReason = '';

  const playabilityMatch = source.match(
    /"playabilityStatus"\s*:\s*\{\s*"status"\s*:\s*"([^"]+)"(?:[^}]*"reason"\s*:\s*"((?:[^"\\]|\\.)*)")?/
  );
  if (playabilityMatch?.[1]) {
    const status = playabilityMatch[1].toUpperCase();
    if (status === 'ERROR' || status === 'LOGIN_REQUIRED' || status === 'UNPLAYABLE') {
      isUnavailable = true;
      if (playabilityMatch[2]) {
        try {
          unavailableReason = JSON.parse(`"${playabilityMatch[2]}"`);
        } catch {
          unavailableReason = decodeBasicHtmlEntities(playabilityMatch[2]);
        }
      }
    }
  }

  const videoDetailsTitleMatch = source.match(
    /"videoDetails"\s*:\s*\{[^}]*"title"\s*:\s*"((?:[^"\\]|\\.)*)"/
  );
  if (videoDetailsTitleMatch?.[1]) {
    try {
      title = JSON.parse(`"${videoDetailsTitleMatch[1]}"`);
    } catch {
      title = decodeBasicHtmlEntities(videoDetailsTitleMatch[1]);
    }
  }

  const shortDescMatch = source.match(/"shortDescription"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (shortDescMatch?.[1]) {
    try {
      description = JSON.parse(`"${shortDescMatch[1]}"`);
    } catch {
      description = decodeBasicHtmlEntities(shortDescMatch[1]);
    }
  }

  const authorMatch = source.match(/"author"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (authorMatch?.[1]) {
    try {
      authorName = JSON.parse(`"${authorMatch[1]}"`);
    } catch {
      authorName = decodeBasicHtmlEntities(authorMatch[1]);
    }
  }

  if (!title) {
    const ogTitleMatch =
      source.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      source.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    if (ogTitleMatch?.[1]) {
      const candidate = decodeBasicHtmlEntities(ogTitleMatch[1]);
      if (candidate && !/^youtube$/i.test(candidate.trim())) {
        title = candidate;
      }
    }
  }

  if (!description) {
    const metaDescMatch =
      source.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
      source.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
    if (metaDescMatch?.[1]) {
      const candidate = decodeBasicHtmlEntities(metaDescMatch[1]);
      if (!isGenericYouTubeDescription(candidate)) {
        description = candidate;
      }
    }
  }

  if (isGenericYouTubeDescription(description)) {
    description = '';
  }

  return {
    title: title.trim().slice(0, 240),
    description: description.trim().slice(0, 3500),
    authorName: authorName.trim().slice(0, 120),
    isUnavailable,
    ...(isUnavailable && unavailableReason.trim() ? { unavailableReason: unavailableReason.trim() } : {}),
  };
}
