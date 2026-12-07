import {
  parseYouTubeVideoUrl,
  ParsedYouTubeVideo,
} from './youtubeShorts';

export type ShortVideoPlatform = 'youtube' | 'tiktok';

export interface ParsedTikTokVideo {
  platform: 'tiktok';
  videoId: string; // Numeric ID for canonical links, or short code for vm/vt/t links
  isShortRedirect: boolean;
  authorHandle: string;
  canonicalUrl: string;
  oEmbedUrl: string;
}

export interface ParsedShortVideoYouTube extends ParsedYouTubeVideo {
  platform: 'youtube';
  canonicalUrl: string;
}

export type ParsedShortVideoUrl = ParsedShortVideoYouTube | ParsedTikTokVideo;

const TIKTOK_NUMERIC_ID_REGEX = /^\d{15,22}$/;
const TIKTOK_SHORT_CODE_REGEX = /^[A-Za-z0-9_-]{6,24}$/;
const TIKTOK_HANDLE_REGEX = /^@?[A-Za-z0-9._-]{1,40}$/;

const ALLOWED_TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
]);

const BARE_TIKTOK_PREFIX_REGEX = /^(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\//i;

const ALLOWED_TIKTOK_MEDIA_SUFFIXES = [
  '.tiktokcdn.com',
  '.tiktokcdn-us.com',
  '.tiktokcdn-eu.com',
  '.tiktokcdn-in.com',
  '.tiktokv.com',
  '.tiktok.com',
  '.tikwm.com',
  '.muscdn.com',
  '.byteoversea.com',
  '.ibytedtos.com',
  '.ttwstatic.com',
];

const IPV4_OR_IPV6_HOST_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$|^\[.*\]$|:/;

/**
 * Strictly parses and validates a TikTok video URL (standard @user/video/ID, mobile /v/ID.html,
 * or official short links vm.tiktok.com/CODE, vt.tiktok.com/CODE, tiktok.com/t/CODE).
 */
export function parseTikTokVideoUrl(rawUrl: string): ParsedTikTokVideo | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) return null;

  const normalizedInput = BARE_TIKTOK_PREFIX_REGEX.test(trimmed)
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
  if (parsed.username || parsed.password) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_TIKTOK_HOSTS.has(host)) {
    return null;
  }

  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  // 1. Short redirect hosts: https://vm.tiktok.com/<CODE>/ or https://vt.tiktok.com/<CODE>/
  if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    const code = segments[0] || '';
    if (!TIKTOK_SHORT_CODE_REGEX.test(code)) return null;
    const canonicalUrl = `https://${host}/${code}/`;
    return {
      platform: 'tiktok',
      videoId: code,
      isShortRedirect: true,
      authorHandle: '',
      canonicalUrl,
      oEmbedUrl: `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
    };
  }

  // 2. https://www.tiktok.com/t/<CODE>/
  if ((segments[0] || '').toLowerCase() === 't') {
    const code = segments[1] || '';
    if (!TIKTOK_SHORT_CODE_REGEX.test(code)) return null;
    const canonicalUrl = `https://www.tiktok.com/t/${code}/`;
    return {
      platform: 'tiktok',
      videoId: code,
      isShortRedirect: true,
      authorHandle: '',
      canonicalUrl,
      oEmbedUrl: `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
    };
  }

  // 3. Mobile link: https://m.tiktok.com/v/<ID>.html or /v/<ID>
  if ((segments[0] || '').toLowerCase() === 'v') {
    const rawId = (segments[1] || '').replace(/\.html$/i, '');
    if (!TIKTOK_NUMERIC_ID_REGEX.test(rawId)) return null;
    const canonicalUrl = `https://www.tiktok.com/@tiktok/video/${rawId}`;
    return {
      platform: 'tiktok',
      videoId: rawId,
      isShortRedirect: false,
      authorHandle: '',
      canonicalUrl,
      oEmbedUrl: `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
    };
  }

  // 4. Standard web link: https://www.tiktok.com/@username/video/<ID> (or /photo/<ID>)
  if (segments.length >= 3 && segments[0].startsWith('@')) {
    const handle = segments[0].slice(1);
    const kind = segments[1].toLowerCase();
    const id = segments[2];
    if (
      (kind === 'video' || kind === 'photo') &&
      TIKTOK_HANDLE_REGEX.test(handle) &&
      TIKTOK_NUMERIC_ID_REGEX.test(id)
    ) {
      const canonicalUrl = `https://www.tiktok.com/@${handle}/video/${id}`;
      return {
        platform: 'tiktok',
        videoId: id,
        isShortRedirect: false,
        authorHandle: handle,
        canonicalUrl,
        oEmbedUrl: `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
      };
    }
  }

  return null;
}

export function isTikTokUrl(rawUrl: string): boolean {
  return parseTikTokVideoUrl(rawUrl) !== null;
}

/**
 * Parses either a YouTube Shorts/Video URL or a TikTok Video URL into a strictly validated structure.
 */
export function parseShortVideoUrl(rawUrl: string): ParsedShortVideoUrl | null {
  const yt = parseYouTubeVideoUrl(rawUrl);
  if (yt) {
    return {
      ...yt,
      platform: 'youtube',
      canonicalUrl: yt.isShorts ? yt.canonicalShortsUrl : yt.canonicalWatchUrl,
    };
  }

  const tt = parseTikTokVideoUrl(rawUrl);
  if (tt) {
    return tt;
  }

  return null;
}

export function isShortVideoUrl(rawUrl: string): boolean {
  return parseShortVideoUrl(rawUrl) !== null;
}

/**
 * Strict CDN host allowlist for downloading TikTok MP4/thumbnail assets server-side.
 * Blocks non-HTTPS protocols, credentials, private IPs, and untrusted third-party domains.
 */
export function isAllowedTikTokMediaUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 4096) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || IPV4_OR_IPV6_HOST_REGEX.test(host)) {
    return false;
  }

  if (host === 'tikwm.com' || host === 'www.tikwm.com') {
    return true;
  }

  return ALLOWED_TIKTOK_MEDIA_SUFFIXES.some((suffix) => host.endsWith(suffix));
}
