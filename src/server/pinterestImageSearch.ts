/**
 * Pinterest-first external image search helper.
 * Prioritizes high-resolution photos from pinterest.com (i.pinimg.com),
 * with DuckDuckGo site:pinterest.com secondary lookup and safe URL validation.
 */

export interface PinterestCandidateImage {
  url: string;
  alt: string;
  score: number;
  purl: string;
  source: 'pinterest' | 'web';
  width?: number;
  height?: number;
}

const PINTEREST_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

const STOCK_OR_WATERMARK_BLOCK_RE =
  /gettyimages\.|alamy\.|shutterstock\.|istockphoto\.|dreamstime\.|depositphotos\.|123rf\.|pond5\.|prettylittlething\.|shein\.|ido\.org\.tw|tiktok\.com\/api|pexels\.com|pixabay\.com|unsplash\.com|wallpaperaccess\.com|wallpapercave\.com|hdwallpapers|freepik\.com|vecteezy\.com|burst\.shopify\.com|kaboompics\.com|coloring|clipart|[?&](Expires|Signature|AWSAccessKeyId|X-Amz-Signature)=/i;

const PRIVATE_OR_LOCAL_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?|\[?fe80:.*\]?|\[?fc[0-9a-f]{2}:.*\]?|\[?fd[0-9a-f]{2}:.*\]?)$/i;

/**
 * Validates that an external image URL uses http(s) and does not target local/private/internal hosts.
 */
export function isSafeExternalImageUrl(rawUrl: string): boolean {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned || cleaned.length > 2048) return false;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (!host || !host.includes('.')) return false;
    if (PRIVATE_OR_LOCAL_HOST_RE.test(host)) return false;
    if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
      return false;
    }
    if (/\.(svg|gif|ico|html?|php|js|css|json)(\?|$)/i.test(parsed.pathname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks whether a URL belongs to Pinterest or Pinterest's image CDN (pinimg.com).
 */
export function isPinterestImageUrl(rawUrl: string): boolean {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return false;
  try {
    const host = new URL(cleaned).hostname.toLowerCase();
    return (
      host === 'pinimg.com' ||
      host.endsWith('.pinimg.com') ||
      host === 'pinterest.com' ||
      host.endsWith('.pinterest.com') ||
      /^(?:[a-z0-9-]+\.)?pinterest\.[a-z]{2,3}(?:\.[a-z]{2})?$/i.test(host)
    );
  } catch {
    return false;
  }
}

/**
 * Safely upgrades small Pinterest CDN thumbnails (236x, 474x, 564x, etc.) to 736x.
 * Preserves /originals/ URLs intact (Pinterest API provides exact verified extension for /originals/).
 */
export function upgradePinterestImageUrl(rawUrl: string): string {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'pinimg.com' && !host.endsWith('.pinimg.com')) {
      return cleaned;
    }
    // Keep /originals/ and /736x/ and /1200x/ untouched
    if (/^\/(originals|736x|1200x)\//i.test(parsed.pathname)) {
      return parsed.href;
    }
    // Upgrade small/medium thumbnails to /736x/
    const upgradedPath = parsed.pathname.replace(
      /^\/(?:75x75_RS|140x140_RS|170x|236x|474x|564x|600x315)\//i,
      '/736x/'
    );
    if (upgradedPath !== parsed.pathname) {
      parsed.pathname = upgradedPath;
      return parsed.href;
    }
    return parsed.href;
  } catch {
    return cleaned;
  }
}

/**
 * Produces a canonical deduplication key so different size variants of the same Pinterest pin
 * (/236x/, /736x/, /originals/) collapse to a single key.
 */
export function getCanonicalImageDedupKey(rawUrl: string): string {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    const host = parsed.hostname.toLowerCase();
    if (host === 'pinimg.com' || host.endsWith('.pinimg.com')) {
      const hashMatch = parsed.pathname.match(/\/([a-f0-9]{16,40})\.[a-z0-9]+$/i);
      if (hashMatch) {
        return `pinimg:${hashMatch[1].toLowerCase()}`;
      }
    }
  } catch {
    // fallback below
  }
  return cleaned
    .split('?')[0]
    .replace(/_thumbnail(?=\.[a-z]+$)/i, '')
    .replace(/-\d{2,4}x\d{2,4}(?=\.[a-z]+$)/i, '')
    .toLowerCase();
}

export function buildPinterestSearchQueries(params: {
  primaryPerson: string;
  secondaryPerson?: string;
  projectOrMovie?: string;
  characterOrRole?: string;
  outfitKeywords?: string[];
  eventKeywords?: string[];
  explicitQuery?: string;
}): string[] {
  const primary = String(params.primaryPerson || '').trim();
  const secondary = String(params.secondaryPerson || '').trim();
  const project = String(params.projectOrMovie || '').trim();
  const character = String(params.characterOrRole || '').trim();
  const outfit = (params.outfitKeywords || []).filter(Boolean)[0] || '';
  const eventKw = (params.eventKeywords || []).filter(Boolean)[0] || '';
  const explicit = String(params.explicitQuery || '').trim();

  const rawQueries = [
    explicit && primary && !explicit.toLowerCase().includes(primary.toLowerCase())
      ? `${primary} ${explicit}`
      : explicit,
    [primary, secondary, project].filter(Boolean).join(' ').trim(),
    [primary, outfit, eventKw].filter(Boolean).join(' ').trim(),
    [primary, character, project].filter(Boolean).join(' ').trim(),
    [primary, eventKw || outfit].filter(Boolean).join(' ').trim(),
    primary ? `${primary} photoshoot` : '',
    primary ? `${primary} candid` : '',
    primary,
  ]
    .map((q) => q.replace(/\s+/g, ' ').trim())
    .filter((q) => q.length >= 2);

  return [...new Set(rawQueries)].slice(0, 6);
}

/**
 * Ranks Pinterest-sourced candidates strictly before non-Pinterest web candidates,
 * while preserving descending relevance score within each tier and deduplicating variants.
 */
export function prioritizePinterestResults<
  T extends { url: string; score: number; purl?: string; source?: 'pinterest' | 'web' }
>(candidates: T[], limit: number, excludeKeys?: Set<string>): T[] {
  const canonicalExcluded = new Set<string>();
  if (excludeKeys) {
    for (const k of excludeKeys) {
      if (!k) continue;
      canonicalExcluded.add(k.toLowerCase());
      canonicalExcluded.add(getCanonicalImageDedupKey(k));
    }
  }

  const deduped: (T & { isPin: boolean })[] = [];
  const seen = new Set<string>();

  // Sort first so if duplicate pins exist, higher-resolution / higher-score one wins
  const sortedInput = [...candidates].sort((a, b) => {
    const aPin = a.source === 'pinterest' || isPinterestImageUrl(a.url) || isPinterestImageUrl(a.purl || '');
    const bPin = b.source === 'pinterest' || isPinterestImageUrl(b.url) || isPinterestImageUrl(b.purl || '');
    if (aPin !== bPin) return aPin ? -1 : 1;
    const aOrig = /\/originals\//i.test(a.url) ? 1 : 0;
    const bOrig = /\/originals\//i.test(b.url) ? 1 : 0;
    if (aOrig !== bOrig && Math.abs(b.score - a.score) < 15) return bOrig - aOrig;
    return b.score - a.score;
  });

  for (const item of sortedInput) {
    if (!isSafeExternalImageUrl(item.url)) continue;
    const key = getCanonicalImageDedupKey(item.url);
    const rawKey = item.url.split('?')[0].toLowerCase();
    if (!key || seen.has(key) || canonicalExcluded.has(key) || canonicalExcluded.has(rawKey)) {
      continue;
    }
    seen.add(key);
    const isPin =
      item.source === 'pinterest' ||
      isPinterestImageUrl(item.url) ||
      isPinterestImageUrl(item.purl || '');
    deduped.push({
      ...item,
      source: isPin ? 'pinterest' : 'web',
      isPin,
    });
  }

  deduped.sort((a, b) => {
    if (a.isPin !== b.isPin) return a.isPin ? -1 : 1;
    return b.score - a.score;
  });

  return deduped.slice(0, Math.max(1, limit)).map(({ isPin: _isPin, ...rest }) => rest as unknown as T);
}

// Lightweight in-memory cache for anonymous Pinterest CSRF session (no user secrets)
let cachedPinterestSession: { csrf: string; cookieHeader: string; fetchedAt: number } | null = null;
const PINTEREST_SESSION_TTL_MS = 10 * 60 * 1000;

async function getPinterestAnonymousSession(
  forceRefresh = false
): Promise<{ csrf: string; cookieHeader: string } | null> {
  if (
    !forceRefresh &&
    cachedPinterestSession &&
    Date.now() - cachedPinterestSession.fetchedAt < PINTEREST_SESSION_TTL_MS
  ) {
    return {
      csrf: cachedPinterestSession.csrf,
      cookieHeader: cachedPinterestSession.cookieHeader,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch('https://www.pinterest.com/search/pins/?q=celebrity', {
      headers: {
        'User-Agent': PINTEREST_USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    const getSetCookie = (res.headers as any).getSetCookie;
    const rawCookies: string[] =
      typeof getSetCookie === 'function'
        ? getSetCookie.call(res.headers)
        : (res.headers.get('set-cookie') || '')
            .split(/,(?=[^;]+=[^;]+)/)
            .filter(Boolean);

    const cookiePairs = rawCookies.map((c) => c.split(';')[0].trim()).filter(Boolean);
    const csrfCookie = cookiePairs.find((c) => c.startsWith('csrftoken='));
    const csrf = csrfCookie ? csrfCookie.split('=')[1] : '';
    const cookieHeader = cookiePairs.join('; ');

    if (!csrf || !cookieHeader) return null;
    cachedPinterestSession = { csrf, cookieHeader, fetchedAt: Date.now() };
    return { csrf, cookieHeader };
  } catch {
    return null;
  }
}

/**
 * Searches pins directly from pinterest.com's public BaseSearchResource endpoint,
 * returning high-resolution i.pinimg.com images.
 */
export async function searchPinterestDirect(
  query: string,
  options?: {
    pageSize?: number;
    maxPages?: number;
    excludeKeys?: Set<string>;
    minWidth?: number;
  }
): Promise<PinterestCandidateImage[]> {
  const cleanQ = String(query || '').trim().slice(0, 140);
  if (!cleanQ) return [];

  const pageSize = Math.min(40, Math.max(12, options?.pageSize ?? 25));
  const maxPages = Math.min(3, Math.max(1, options?.maxPages ?? 1));
  const minWidth = options?.minWidth ?? 280;

  const canonicalExcluded = new Set<string>();
  if (options?.excludeKeys) {
    for (const k of options.excludeKeys) {
      if (!k) continue;
      canonicalExcluded.add(k.toLowerCase());
      canonicalExcluded.add(getCanonicalImageDedupKey(k));
    }
  }

  let session = await getPinterestAnonymousSession(false);
  if (!session) return [];

  const collected: PinterestCandidateImage[] = [];
  const localSeen = new Set<string>();
  let bookmark = '';

  for (let page = 0; page < maxPages; page++) {
    const sourceUrl = `/search/pins/?q=${encodeURIComponent(cleanQ)}`;
    const dataObj: Record<string, any> = {
      options: {
        query: cleanQ,
        scope: 'pins',
        page_size: pageSize,
        rs: 'typed',
        ...(bookmark ? { bookmarks: [bookmark] } : {}),
      },
      context: {},
    };
    const apiUrl =
      `https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=${encodeURIComponent(
        sourceUrl
      )}&data=${encodeURIComponent(JSON.stringify(dataObj))}`;

    const fetchPage = async (sess: { csrf: string; cookieHeader: string }) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      return fetch(apiUrl, {
        headers: {
          'User-Agent': PINTEREST_USER_AGENT,
          Accept: 'application/json, text/javascript, */*; q=0.01',
          'Accept-Language': 'en-US,en;q=0.9',
          'X-Requested-With': 'XMLHttpRequest',
          'X-CSRFToken': sess.csrf,
          'X-Pinterest-AppState': 'active',
          'X-Pinterest-PWS-Handler': 'www/search/[scope].js',
          'X-Pinterest-Source-Url': sourceUrl,
          Referer: 'https://www.pinterest.com/',
          Cookie: sess.cookieHeader,
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
    };

    try {
      let res = await fetchPage(session);
      if ((res.status === 401 || res.status === 403) && page === 0) {
        const refreshed = await getPinterestAnonymousSession(true);
        if (!refreshed) break;
        session = refreshed;
        res = await fetchPage(session);
      }
      if (!res.ok) break;

      const json: any = await res.json();
      const results: any[] = json?.resource_response?.data?.results || [];
      const nextBookmark = String(json?.resource_response?.bookmark || '').trim();

      for (let idx = 0; idx < results.length; idx++) {
        const pin = results[idx];
        if (!pin || typeof pin !== 'object') continue;
        // Skip promoted ads if flagged
        if (pin.is_promoted) continue;

        const orig = pin.images?.orig;
        const x736 = pin.images?.['736x'];
        const x564 = pin.images?.['564x'];
        const chosen =
          orig?.url && (Number(orig.width) || 0) >= minWidth
            ? orig
            : x736?.url
            ? x736
            : x564?.url
            ? x564
            : orig;

        const rawUrl = String(chosen?.url || '').trim();
        if (!rawUrl) continue;
        const imgUrl = upgradePinterestImageUrl(rawUrl);
        if (!isSafeExternalImageUrl(imgUrl)) continue;
        if (STOCK_OR_WATERMARK_BLOCK_RE.test(imgUrl)) continue;

        const width = Number(chosen?.width) || 0;
        const height = Number(chosen?.height) || 0;
        if (width > 0 && width < minWidth) continue;
        if (height > 0 && height < 240) continue;

        const key = getCanonicalImageDedupKey(imgUrl);
        if (!key || localSeen.has(key) || canonicalExcluded.has(key)) continue;
        localSeen.add(key);

        const rawTitle = String(
          pin.grid_title || pin.title || pin.auto_alt_text || pin.description || ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 180);

        const pinId = String(pin.id || '').trim();
        const purl = pinId
          ? `https://www.pinterest.com/pin/${encodeURIComponent(pinId)}/`
          : `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(cleanQ)}`;

        // Earlier Pinterest search ranks are more relevant; higher resolution gets a gentle boost
        const rankBonus = Math.max(0, 35 - idx);
        const resBonus = width >= 700 ? 18 : width >= 500 ? 10 : 0;

        collected.push({
          url: imgUrl,
          alt: rawTitle || cleanQ,
          score: 120 + rankBonus + resBonus,
          purl,
          source: 'pinterest',
          width: width || undefined,
          height: height || undefined,
        });
      }

      if (!nextBookmark || nextBookmark === '-end-') break;
      bookmark = nextBookmark;
    } catch {
      break;
    }
  }

  return collected;
}

/**
 * DuckDuckGo Images search (supports pinterestOnly mode via site:pinterest.com,
 * and general web fallback mode when Pinterest returns fewer results than requested).
 */
export async function searchDuckDuckGoImages(
  query: string,
  options?: {
    pinterestOnly?: boolean;
    maxResults?: number;
    excludeKeys?: Set<string>;
  }
): Promise<PinterestCandidateImage[]> {
  const cleanQ = String(query || '').trim().slice(0, 140);
  if (!cleanQ) return [];

  const pinterestOnly = Boolean(options?.pinterestOnly);
  const fullQuery = pinterestOnly
    ? cleanQ.toLowerCase().includes('site:pinterest')
      ? cleanQ
      : `${cleanQ} site:pinterest.com`
    : cleanQ;
  const maxResults = Math.min(40, Math.max(8, options?.maxResults ?? 20));

  const canonicalExcluded = new Set<string>();
  if (options?.excludeKeys) {
    for (const k of options.excludeKeys) {
      if (!k) continue;
      canonicalExcluded.add(k.toLowerCase());
      canonicalExcluded.add(getCanonicalImageDedupKey(k));
    }
  }

  try {
    const c1 = new AbortController();
    const t1 = setTimeout(() => c1.abort(), 4000);
    const pageRes = await fetch(
      `https://duckduckgo.com/?q=${encodeURIComponent(fullQuery)}&iax=images&ia=images`,
      {
        headers: {
          'User-Agent': PINTEREST_USER_AGENT,
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: c1.signal,
      }
    ).finally(() => clearTimeout(t1));

    if (!pageRes.ok) return [];
    const html = await pageRes.text();
    const vqd =
      html.match(/vqd=["']?([0-9-]+)["']?/)?.[1] ||
      html.match(/vqd=([0-9-]+)/)?.[1] ||
      '';
    if (!vqd) return [];

    const c2 = new AbortController();
    const t2 = setTimeout(() => c2.abort(), 4500);
    const imgRes = await fetch(
      `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(
        fullQuery
      )}&vqd=${encodeURIComponent(vqd)}&f=,,,,,&p=1`,
      {
        headers: {
          'User-Agent': PINTEREST_USER_AGENT,
          'Accept-Language': 'en-US,en;q=0.9',
          Referer: 'https://duckduckgo.com/',
        },
        signal: c2.signal,
      }
    ).finally(() => clearTimeout(t2));

    if (!imgRes.ok) return [];
    const json: any = await imgRes.json();
    const results: any[] = Array.isArray(json?.results) ? json.results : [];

    const collected: PinterestCandidateImage[] = [];
    const localSeen = new Set<string>();

    for (let idx = 0; idx < results.length; idx++) {
      if (collected.length >= maxResults) break;
      const item = results[idx];
      const rawUrl = String(item?.image || '').trim();
      const purl = String(item?.url || '').trim();
      if (!rawUrl) continue;

      const isPin = isPinterestImageUrl(rawUrl) || isPinterestImageUrl(purl);
      if (pinterestOnly && !isPin) continue;

      const imgUrl = isPin ? upgradePinterestImageUrl(rawUrl) : rawUrl;
      if (!isSafeExternalImageUrl(imgUrl)) continue;
      if (STOCK_OR_WATERMARK_BLOCK_RE.test(imgUrl) || STOCK_OR_WATERMARK_BLOCK_RE.test(purl)) {
        continue;
      }

      const width = Number(item?.width) || 0;
      const height = Number(item?.height) || 0;
      if (width > 0 && width < 280) continue;
      if (height > 0 && height < 240) continue;

      const key = getCanonicalImageDedupKey(imgUrl);
      if (!key || localSeen.has(key) || canonicalExcluded.has(key)) continue;
      localSeen.add(key);

      const title = String(item?.title || cleanQ)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);

      const rankBonus = Math.max(0, 28 - idx);
      const resBonus = width >= 700 ? 15 : width >= 500 ? 8 : 0;

      collected.push({
        url: imgUrl,
        alt: title || cleanQ,
        score: (isPin ? 105 : 65) + rankBonus + resBonus,
        purl: purl || imgUrl,
        source: isPin ? 'pinterest' : 'web',
        width: width || undefined,
        height: height || undefined,
      });
    }

    return collected;
  } catch {
    return [];
  }
}
