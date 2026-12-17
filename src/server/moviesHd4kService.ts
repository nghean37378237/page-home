import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  scrapeWebArticleForSeoRewrite,
  searchExternalRelatedImages,
  analyzeArticleSubjectAndContext,
  tryDiscoverSourceArticleImagesFromText,
  WpCategoryItem,
  WpRemotePostItem,
  WP_EMPLOYEE_AUTHOR_MAP,
} from './wpPublishService';
import {
  parseYouTubeVideoUrl,
  extractYouTubeWatchMetadataFromHtml,
  ParsedYouTubeVideo,
} from '../utils/youtubeShorts';
import {
  parseShortVideoUrl,
  parseTikTokVideoUrl,
  isShortVideoUrl,
  isAllowedTikTokMediaUrl,
  ParsedShortVideoUrl,
  ShortVideoPlatform,
} from '../utils/shortVideoUrl';
import {
  VideoFrameCandidate,
  computeVideoFrameTimestamps,
  pickRandomVideoFrame,
  buildYouTubeInVideoFrameCandidates,
  formatFrameTimestamp,
} from '../utils/videoFramePicker';
import { splitStoryIntoAiryParagraphs } from '../utils/storyParagraphFormatter';
import {
  sanitizeStoryTitle,
  isGenericOrWeakStoryTitle,
  isBoilerplateStoryText,
  deriveFallbackStoryTitle,
  deriveFallbackStorySummary,
  buildFullStoryDigestForSummary,
  normalizeAndDeduplicateChapterHeadings,
  buildDistinctChapterWpTitle,
} from '../utils/storyTitleHelper';

const execFileAsync = promisify(execFile);

const DEFAULT_MOVIES_SITE = (process.env.MOVIESHD4K_SITE_URL || 'https://movieshd4k.com').replace(/\/+$/, '');
const DEFAULT_MOVIES_LOGIN_URL =
  (process.env.MOVIESHD4K_LOGIN_URL || `${DEFAULT_MOVIES_SITE}/nghean3737`).replace(/\/+$/, '');
const DEFAULT_MOVIES_USER = process.env.MOVIESHD4K_USERNAME || 'admin';
const DEFAULT_MOVIES_PASS = process.env.MOVIESHD4K_PASSWORD || 'Biencualo8282$$';

const STORY_AI_MODEL = 'gemini-4-hydrogen'; // Primary Free-tier Gemini Interactions API model
const STORY_AI_BACKUP_MODEL = 'gemini-3.5-flash-lite'; // Free-tier backup model if primary hits transient error

interface MoviesWpAuthSession {
  cookieHeader: string;
  restNonce: string;
  restRoot: string;
  expiresAt: number;
}

let cachedMoviesSession: MoviesWpAuthSession | null = null;

function decodeHtmlEntities(text: string): string {
  if (!text) return '';
  return text
    .replace(/&#8211;/g, '–')
    .replace(/&#8212;/g, '—')
    .replace(/&#8216;/g, '‘')
    .replace(/&#8217;/g, '’')
    .replace(/&#8220;/g, '“')
    .replace(/&#8221;/g, '”')
    .replace(/&#8230;/g, '…')
    .replace(/&#038;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function stripHtmlTags(html: string): string {
  if (!html) return '';
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function countWords(textOrHtml: string): number {
  const plain = stripHtmlTags(textOrHtml);
  return plain ? plain.split(/\s+/).filter(Boolean).length : 0;
}

function slugifyStory(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 85);
}

function createFreeGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function classifyGeminiApiError(err: any): Error & { statusCode?: number } {
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  const rawMsg = String(err?.message || err || '');
  const lower = rawMsg.toLowerCase();

  if (status === 402 || lower.includes('prepayment credits are depleted') || lower.includes('billing')) {
    return createHttpError(
      'Tài khoản Gemini API hiện đã hết hạn mức/tín dụng (lỗi 402). Vui lòng kiểm tra hoặc cập nhật GEMINI_API_KEY trong phần Settings > Secrets rồi thử lại — hệ thống sẽ không tự sinh văn mẫu lặp lại.',
      402
    );
  }
  if (
    status === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key')
  ) {
    return createHttpError(
      'GEMINI_API_KEY không hợp lệ hoặc không có quyền truy cập (lỗi 403). Vui lòng kiểm tra lại API key trong Settings > Secrets.',
      403
    );
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('rate limit')) {
    return createHttpError(
      'Gemini API đang chạm giới hạn lượt gọi tạm thời (lỗi 429). Vui lòng chờ vài giây rồi thử lại.',
      429
    );
  }
  return createHttpError(
    `Không thể kết nối Gemini AI (${rawMsg.slice(0, 140) || 'Lỗi không xác định'}). Vui lòng thử lại.`,
    502
  );
}

function isFatalGeminiBillingOrAuthError(err: any): boolean {
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  const lower = String(err?.message || err || '').toLowerCase();
  return (
    status === 402 ||
    status === 403 ||
    lower.includes('prepayment credits are depleted') ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied')
  );
}

async function runGeminiJsonInteraction(
  ai: GoogleGenAI,
  params: {
    input: string | any[];
    systemInstruction: string;
    schema: Record<string, any>;
    models?: string[];
  }
): Promise<{ text: string; model: string }> {
  const modelsToTry = params.models && params.models.length > 0
    ? params.models
    : [STORY_AI_MODEL, STORY_AI_BACKUP_MODEL];
  let lastError: any = null;

  for (const modelName of modelsToTry) {
    try {
      const interaction: any = await ai.interactions.create({
        model: modelName,
        input: params.input as any,
        system_instruction: params.systemInstruction,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema,
        } as any,
        store: false,
      });
      const outText = String(interaction?.output_text || '').trim();
      if (outText) {
        return { text: outText, model: modelName };
      }
      lastError = new Error(`Gemini (${modelName}) trả về nội dung trống.`);
    } catch (err: any) {
      lastError = err;
      if (isFatalGeminiBillingOrAuthError(err)) {
        throw err;
      }
    }
  }

  throw lastError || new Error('Gemini không phản hồi.');
}

async function attemptWpCookieLogin(
  loginEndpoint: string,
  siteUrl: string,
  username: string,
  password: string
): Promise<string> {
  let seedCookie = 'wordpress_test_cookie=WP%20Cookie%20check';
  let formActionUrl = loginEndpoint;
  let effectiveReferer = loginEndpoint;
  try {
    const preRes = await fetch(loginEndpoint, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
      },
      redirect: 'follow',
    });
    if (preRes.url) {
      effectiveReferer = preRes.url;
      formActionUrl = preRes.url;
    }
    const preCookies = preRes.headers.getSetCookie ? preRes.headers.getSetCookie() : [];
    const prePairs = preCookies.map((c) => c.split(';')[0]).filter(Boolean);
    if (prePairs.length > 0) {
      seedCookie = prePairs.join('; ');
    }
    if (preRes.ok) {
      const preHtml = await preRes.text();
      const actionMatch = preHtml.match(/<form[^>]*name=["']loginform["'][^>]*action=["']([^"']+)["']/i);
      if (actionMatch && actionMatch[1]) {
        try {
          formActionUrl = new URL(actionMatch[1], preRes.url || loginEndpoint).href;
        } catch {
          formActionUrl = actionMatch[1];
        }
      }
    }
  } catch {
    // Use defaults
  }

  const body = new URLSearchParams({
    log: username,
    pwd: password,
    rememberme: 'forever',
    'wp-submit': 'Log In',
    redirect_to: `${siteUrl}/wp-admin/`,
    testcookie: '1',
  });

  let loginRes = await fetch(formActionUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: seedCookie,
      Origin: siteUrl,
      Referer: effectiveReferer,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
    },
    body: body.toString(),
    redirect: 'manual',
  });

  if (loginRes.status >= 300 && loginRes.status < 400) {
    const redirectCookies = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : [];
    const hasAuthCookie = redirectCookies.some((c) => c.startsWith('wordpress_logged_in_'));
    const loc = loginRes.headers.get('location') || '';
    if (!hasAuthCookie && loc && !loc.includes('wp-admin')) {
      let resolvedLoc = loc;
      try {
        resolvedLoc = new URL(loc, formActionUrl).href;
      } catch {}
      loginRes = await fetch(resolvedLoc, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: seedCookie,
          Origin: siteUrl,
          Referer: resolvedLoc,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
        },
        body: body.toString(),
        redirect: 'manual',
      });
    }
  }

  const rawCookies = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : [];
  return rawCookies
    .map((c) => c.split(';')[0])
    .filter(
      (c) =>
        c.startsWith('wordpress_logged_in_') ||
        c.startsWith('wordpress_sec_') ||
        c.startsWith('wordpress_') ||
        c.startsWith('wp-settings-')
    )
    .join('; ');
}

export async function getMoviesHd4kSession(forceRefresh = false): Promise<MoviesWpAuthSession> {
  if (!forceRefresh && cachedMoviesSession && cachedMoviesSession.expiresAt > Date.now()) {
    return cachedMoviesSession;
  }

  const slashLogin =
    DEFAULT_MOVIES_LOGIN_URL.endsWith('/') || DEFAULT_MOVIES_LOGIN_URL.endsWith('.php')
      ? DEFAULT_MOVIES_LOGIN_URL
      : `${DEFAULT_MOVIES_LOGIN_URL}/`;
  const candidates = Array.from(
    new Set([slashLogin, DEFAULT_MOVIES_LOGIN_URL, `${DEFAULT_MOVIES_SITE}/wp-login.php`])
  );
  let cookieHeader = '';
  for (const endpoint of candidates) {
    try {
      cookieHeader = await attemptWpCookieLogin(
        endpoint,
        DEFAULT_MOVIES_SITE,
        DEFAULT_MOVIES_USER,
        DEFAULT_MOVIES_PASS
      );
      if (cookieHeader.includes('wordpress_logged_in_')) {
        break;
      }
    } catch {}
  }

  if (!cookieHeader.includes('wordpress_logged_in_')) {
    throw new Error(
      `Không thể đăng nhập vào WordPress ${DEFAULT_MOVIES_SITE} (cổng ${DEFAULT_MOVIES_LOGIN_URL}). Kiểm tra lại tài khoản hoặc bật Application Password trong Cài đặt.`
    );
  }

  const postNewRes = await fetch(`${DEFAULT_MOVIES_SITE}/wp-admin/post-new.php`, {
    headers: {
      Cookie: cookieHeader,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
    },
  });
  const html = await postNewRes.text();
  let restNonce = '';
  let restRoot = `${DEFAULT_MOVIES_SITE}/wp-json/`;

  const nonceMatch = html.match(/wpApiSettings\s*=\s*(\{[^;]+\})/);
  if (nonceMatch && nonceMatch[1]) {
    try {
      const parsed = JSON.parse(nonceMatch[1]);
      restNonce = parsed.nonce || '';
      restRoot = parsed.root || restRoot;
    } catch {
      const rMatch = html.match(/"nonce":"([^"]+)"/);
      if (rMatch) restNonce = rMatch[1];
    }
  } else {
    const rMatch = html.match(/"nonce":"([^"]+)"/);
    if (rMatch) restNonce = rMatch[1];
  }

  if (!restNonce) {
    throw new Error(`Đã đăng nhập ${DEFAULT_MOVIES_SITE} nhưng không lấy được X-WP-Nonce từ wp-admin.`);
  }

  cachedMoviesSession = {
    cookieHeader,
    restNonce,
    restRoot,
    expiresAt: Date.now() + 20 * 60 * 1000,
  };
  return cachedMoviesSession;
}

export async function fetchMoviesHd4kInitData(): Promise<{
  ok: boolean;
  siteUrl: string;
  loginUrl: string;
  authConnected: boolean;
  authWarning?: string;
  categories: WpCategoryItem[];
  genres: WpCategoryItem[];
  posts: (WpRemotePostItem & { postType?: 'posts' | 'np_story' })[];
  chapters: (WpRemotePostItem & { postType: 'np_chapter' })[];
  wpUsers: { id: number; name: string; slug: string }[];
  employeeOptions: typeof WP_EMPLOYEE_AUTHOR_MAP;
}> {
  const catPromise = fetch(`${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/categories?per_page=50`, {
    headers: { Accept: 'application/json' },
  })
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);

  const genrePromise = fetch(`${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/np_genre?per_page=50`, {
    headers: { Accept: 'application/json' },
  })
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);

  let session: MoviesWpAuthSession | null = null;
  let authWarning = '';
  try {
    session = await getMoviesHd4kSession();
  } catch (err: any) {
    authWarning = err?.message || 'Chưa kết nối được phiên đăng nhập quản trị';
  }

  const [rawCats, rawGenres] = (await Promise.all([catPromise, genrePromise])) as [any[], any[]];
  const categories: WpCategoryItem[] = Array.isArray(rawCats)
    ? rawCats
        .map((c) => ({
          id: Number(c.id),
          name: decodeHtmlEntities(String(c.name || '')),
          slug: String(c.slug || ''),
          count: Number(c.count || 0),
        }))
        .sort((a, b) => {
          const score = (c: WpCategoryItem) =>
            c.slug === 'story' ? 3 : c.slug === 'film' ? 2 : c.count > 0 ? 1 : 0;
          return score(b) - score(a) || b.count - a.count;
        })
    : [];

  const genres: WpCategoryItem[] = Array.isArray(rawGenres)
    ? rawGenres.map((g) => ({
        id: Number(g.id),
        name: decodeHtmlEntities(String(g.name || '')),
        slug: String(g.slug || ''),
        count: Number(g.count || 0),
      }))
    : [];

  let wpUsers: { id: number; name: string; slug: string }[] = [];
  const rawPosts: { item: any; postType: 'posts' | 'np_story' }[] = [];
  const rawChapters: any[] = [];

  if (session) {
    const authHeaders = {
      Accept: 'application/json',
      Cookie: session.cookieHeader,
      'X-WP-Nonce': session.restNonce,
    };
    const [postsRes, storiesRes, chaptersRes, usersRes] = await Promise.all([
      fetch(
        `${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/posts?per_page=30&status=publish,draft,pending,future&_embed=1`,
        { headers: authHeaders }
      ).catch(() => null),
      fetch(
        `${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/np_story?per_page=30&status=publish,draft,pending,future&_embed=1`,
        { headers: authHeaders }
      ).catch(() => null),
      fetch(
        `${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/np_chapter?per_page=50&status=publish,draft,pending,future&_embed=1`,
        { headers: authHeaders }
      ).catch(() => null),
      fetch(`${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/users?per_page=50`, {
        headers: authHeaders,
      }).catch(() => null),
    ]);

    if (storiesRes && storiesRes.ok) {
      const sJson = await storiesRes.json();
      if (Array.isArray(sJson)) {
        rawPosts.push(...sJson.map((item: any) => ({ item, postType: 'np_story' as const })));
      }
    }
    if (postsRes && postsRes.ok) {
      const pJson = await postsRes.json();
      if (Array.isArray(pJson)) {
        rawPosts.push(...pJson.map((item: any) => ({ item, postType: 'posts' as const })));
      }
    }
    if (chaptersRes && chaptersRes.ok) {
      const cJson = await chaptersRes.json();
      if (Array.isArray(cJson)) {
        rawChapters.push(...cJson);
      }
    }
    if (usersRes && usersRes.ok) {
      const uJson = await usersRes.json();
      if (Array.isArray(uJson)) {
        wpUsers = uJson.map((u: any) => ({
          id: Number(u.id),
          name: String(u.name || u.slug || `User #${u.id}`),
          slug: String(u.slug || ''),
        }));
      }
    }
  } else {
    try {
      const [pubPostsRes, pubStoriesRes, pubChaptersRes] = await Promise.all([
        fetch(`${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/posts?per_page=20&_embed=1`, {
          headers: { Accept: 'application/json' },
        }).catch(() => null),
        fetch(`${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/np_story?per_page=20&_embed=1`, {
          headers: { Accept: 'application/json' },
        }).catch(() => null),
        fetch(`${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/np_chapter?per_page=50&_embed=1`, {
          headers: { Accept: 'application/json' },
        }).catch(() => null),
      ]);
      if (pubStoriesRes && pubStoriesRes.ok) {
        const sJson = await pubStoriesRes.json();
        if (Array.isArray(sJson)) {
          rawPosts.push(...sJson.map((item: any) => ({ item, postType: 'np_story' as const })));
        }
      }
      if (pubPostsRes && pubPostsRes.ok) {
        const pubJson = await pubPostsRes.json();
        if (Array.isArray(pubJson)) {
          rawPosts.push(...pubJson.map((item: any) => ({ item, postType: 'posts' as const })));
        }
      }
      if (pubChaptersRes && pubChaptersRes.ok) {
        const chJson = await pubChaptersRes.json();
        if (Array.isArray(chJson)) {
          rawChapters.push(...chJson);
        }
      }
    } catch {}
  }

  const catNameById = new Map<number, string>();
  categories.forEach((c) => catNameById.set(c.id, c.name));
  const genreNameById = new Map<number, string>();
  genres.forEach((g) => genreNameById.set(g.id, g.name));
  const userNameById = new Map<number, string>();
  wpUsers.forEach((u) => userNameById.set(u.id, u.name));

  const posts: (WpRemotePostItem & { postType?: 'posts' | 'np_story' })[] = rawPosts
    .map(({ item: p, postType }) => {
      const catIds: number[] =
        postType === 'np_story'
          ? Array.isArray(p.np_genre)
            ? p.np_genre.map(Number)
            : []
          : Array.isArray(p.categories)
          ? p.categories.map(Number)
          : [];
      const authorId = Number(p.author || 1);
      const embeddedAuthor = p?._embedded?.author?.[0];
      const embeddedFeatured = p?._embedded?.['wp:featuredmedia']?.[0];
      const authorDisplay =
        userNameById.get(authorId) ||
        embeddedAuthor?.name ||
        (authorId === 1 ? 'admin' : `User #${authorId}`);

      const matchedEmp = WP_EMPLOYEE_AUTHOR_MAP.find(
        (m) => m.wpUsername.toLowerCase() === String(embeddedAuthor?.slug || authorDisplay).toLowerCase()
      );

      return {
        id: Number(p.id),
        postType,
        title: decodeHtmlEntities(stripHtmlTags(String(p.title?.rendered || ''))),
        content: String(p.content?.rendered || ''),
        excerpt: decodeHtmlEntities(stripHtmlTags(String(p.excerpt?.rendered || ''))),
        slug: String(p.slug || ''),
        status: (p.status || 'publish') as WpRemotePostItem['status'],
        date: String(p.date || ''),
        modified: String(p.modified || ''),
        link: String(p.link || `${DEFAULT_MOVIES_SITE}/?p=${p.id}`),
        authorId,
        authorName: authorDisplay,
        employeeCode: matchedEmp?.code || 'H0082',
        categories: catIds,
        categoryNames:
          postType === 'np_story'
            ? catIds.length > 0
              ? catIds.map((gid) => genreNameById.get(gid) || `Thể loại #${gid}`)
              : ['Truyện (/truyen/)']
            : catIds.map((cid) => catNameById.get(cid) || `Cat #${cid}`),
        featuredMediaId: Number(p.featured_media || 0),
        featuredImageUrl: String(embeddedFeatured?.source_url || ''),
      };
    })
    .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

  const chapters: (WpRemotePostItem & { postType: 'np_chapter' })[] = rawChapters
    .map((p: any) => {
      const authorId = Number(p.author || 1);
      const embeddedAuthor = p?._embedded?.author?.[0];
      const embeddedFeatured = p?._embedded?.['wp:featuredmedia']?.[0];
      const authorDisplay =
        userNameById.get(authorId) ||
        embeddedAuthor?.name ||
        (authorId === 1 ? 'admin' : `User #${authorId}`);
      return {
        id: Number(p.id),
        postType: 'np_chapter' as const,
        title: decodeHtmlEntities(stripHtmlTags(String(p.title?.rendered || ''))),
        content: String(p.content?.rendered || ''),
        excerpt: decodeHtmlEntities(stripHtmlTags(String(p.excerpt?.rendered || ''))),
        slug: String(p.slug || ''),
        status: (p.status || 'publish') as WpRemotePostItem['status'],
        date: String(p.date || ''),
        modified: String(p.modified || ''),
        link: String(p.link || `${DEFAULT_MOVIES_SITE}/?post_type=np_chapter&p=${p.id}`),
        authorId,
        authorName: authorDisplay,
        employeeCode: 'H0082',
        categories: [],
        categoryNames: ['Chapters (np_chapter)'],
        featuredMediaId: Number(p.featured_media || 0),
        featuredImageUrl: String(embeddedFeatured?.source_url || ''),
      };
    })
    .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

  return {
    ok: true,
    siteUrl: DEFAULT_MOVIES_SITE,
    loginUrl: DEFAULT_MOVIES_LOGIN_URL,
    authConnected: Boolean(session),
    ...(authWarning ? { authWarning } : {}),
    categories,
    genres,
    posts,
    chapters,
    wpUsers,
    employeeOptions: WP_EMPLOYEE_AUTHOR_MAP,
  };
}

export async function uploadMediaToMoviesHd4k(params: {
  base64Data?: string;
  imageUrl?: string;
  fileName?: string;
  altText?: string;
  customWpUrl?: string;
  customWpUser?: string;
  customWpAppPassword?: string;
}): Promise<{
  mediaId: number;
  mediaUrl: string;
  fileName: string;
}> {
  let buffer: Buffer;
  let mimeType = 'image/jpeg';
  let finalFileName =
    (params.fileName || `story-cover-${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '-');

  if (params.base64Data) {
    const match = params.base64Data.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (match) {
      mimeType = match[1];
      buffer = Buffer.from(match[2], 'base64');
      const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
      if (!finalFileName.includes('.')) finalFileName = `${finalFileName}.${ext}`;
    } else {
      buffer = Buffer.from(params.base64Data, 'base64');
    }
  } else if (params.imageUrl) {
    let parsedOrigin = DEFAULT_MOVIES_SITE;
    try {
      parsedOrigin = new URL(params.imageUrl).origin;
    } catch {}
    const imgRes = await fetch(params.imageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: `${parsedOrigin}/`,
      },
    });
    if (!imgRes.ok) {
      throw new Error(`Không thể tải ảnh từ URL (${imgRes.status}): ${params.imageUrl}`);
    }
    const ct = imgRes.headers.get('content-type') || 'image/jpeg';
    if (!ct.startsWith('image/')) {
      throw new Error(`Link ảnh không trả về file ảnh hợp lệ (${ct})`);
    }
    mimeType = ct.split(';')[0].trim();
    const arrBuf = await imgRes.arrayBuffer();
    buffer = Buffer.from(arrBuf);
    const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
    if (!finalFileName.includes('.')) finalFileName = `${finalFileName}.${ext}`;
  } else {
    throw new Error('Cần cung cấp dữ liệu ảnh Base64 hoặc URL ảnh');
  }

  const useCustomBasic =
    Boolean(params.customWpUrl?.trim()) &&
    Boolean(params.customWpUser?.trim()) &&
    Boolean(params.customWpAppPassword?.trim());

  const targetSite = useCustomBasic
    ? params.customWpUrl!.trim().replace(/\/+$/, '')
    : DEFAULT_MOVIES_SITE;

  const headers: Record<string, string> = {
    'Content-Disposition': `attachment; filename="${finalFileName}"`,
    'Content-Type': mimeType,
    Accept: 'application/json',
  };

  if (useCustomBasic) {
    const token = Buffer.from(
      `${params.customWpUser!.trim()}:${params.customWpAppPassword!.trim()}`
    ).toString('base64');
    headers.Authorization = `Basic ${token}`;
  } else {
    const session = await getMoviesHd4kSession();
    headers.Cookie = session.cookieHeader;
    headers['X-WP-Nonce'] = session.restNonce;
  }

  let uploadRes = await fetch(`${targetSite}/wp-json/wp/v2/media`, {
    method: 'POST',
    headers,
    body: new Uint8Array(buffer),
  });

  if (uploadRes.status === 401 || uploadRes.status === 403) {
    if (!useCustomBasic) {
      const freshSession = await getMoviesHd4kSession(true);
      headers.Cookie = freshSession.cookieHeader;
      headers['X-WP-Nonce'] = freshSession.restNonce;
      uploadRes = await fetch(`${targetSite}/wp-json/wp/v2/media`, {
        method: 'POST',
        headers,
        body: new Uint8Array(buffer),
      });
    }
  }

  const uploadText = await uploadRes.text();
  if (!uploadRes.ok) {
    throw new Error(`Lỗi upload ảnh lên ${targetSite} (${uploadRes.status}): ${uploadText.slice(0, 220)}`);
  }

  const uploadedJson = JSON.parse(uploadText);
  const mediaId = Number(uploadedJson.id || 0);
  const mediaUrl = String(uploadedJson.source_url || '');

  if (mediaId > 0 && params.altText) {
    fetch(`${targetSite}/wp-json/wp/v2/media/${mediaId}`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ alt_text: params.altText }),
    }).catch(() => {});
  }

  return {
    mediaId,
    mediaUrl,
    fileName: finalFileName,
  };
}

export type StoryStyleKey =
  | 'emotional_drama'
  | 'movie_story'
  | 'mystery_twist'
  | 'romance_life'
  | 'celebrity_chronicle';

export type StoryPovKey = 'third_person' | 'first_person';

export interface StoryChapterPayload {
  chapterNumber: number;
  heading: string;
  slug: string;
  contentHtml: string;
  excerpt: string;
  wordCount: number;
  isMainContent: boolean;
}

export interface YouTubeVideoContext extends ParsedYouTubeVideo {
  title: string;
  authorName: string;
  description: string;
  bestThumbnailUrl: string;
  pickedFrameUrl: string;
  videoFrames: VideoFrameCandidate[];
  oEmbedAvailable: boolean;
  isUnavailable?: boolean;
  unavailableReason?: string;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function createHttpError(message: string, statusCode: number): Error {
  const err = new Error(message) as Error & { statusCode?: number };
  err.statusCode = statusCode;
  return err;
}

/**
 * Probes YouTube's auto-extracted in-video scene frames (slots 1, 2, 3 captured inside
 * the actual video timeline) preferring full-resolution 1280x720 frames before sd/hq fallbacks.
 */
async function probeYouTubeInVideoFrames(
  videoId: string,
  title: string,
  posterUrl?: string
): Promise<VideoFrameCandidate[]> {
  const tiers = buildYouTubeInVideoFrameCandidates(videoId);
  const checkBatch = async (urls: string[]): Promise<string[]> => {
    const checks = await Promise.all(
      urls.map(async (u) => {
        try {
          const res = await fetchWithTimeout(u, { method: 'HEAD' }, 3200);
          return res.ok ? u : '';
        } catch {
          return '';
        }
      })
    );
    return checks.filter(Boolean);
  };

  let inVideoUrls = await checkBatch(tiers.highRes);
  if (inVideoUrls.length === 0) {
    inVideoUrls = await checkBatch(tiers.mediumRes);
  }
  if (inVideoUrls.length === 0) {
    inVideoUrls = tiers.fallbackRes;
  }

  const altBase = title || 'Khung hình trong video YouTube';
  const frames: VideoFrameCandidate[] = inVideoUrls.map((url, idx) => ({
    url,
    alt: `${altBase} - Cảnh ${idx + 1}`,
    label: `Cảnh ${idx + 1}/${inVideoUrls.length} trong video`,
    isInVideoFrame: true,
  }));

  if (posterUrl && !frames.some((f) => f.url === posterUrl)) {
    frames.push({
      url: posterUrl,
      alt: altBase,
      label: 'Ảnh bìa gốc video',
      isInVideoFrame: false,
    });
  }

  return frames;
}

const FFMPEG_BIN = '/usr/bin/ffmpeg';
const MAX_EXTRACTED_FRAME_BYTES = 450_000;

/**
 * Extracts real JPEG scene frames directly from an MP4 video buffer using ffmpeg
 * via parameterized execFile (no shell interpolation) with guaranteed temp-dir cleanup.
 */
async function extractFramesFromMp4Buffer(
  mp4Buffer: Buffer,
  options: { durationSeconds?: number; title?: string; count?: number } = {}
): Promise<VideoFrameCandidate[]> {
  if (!mp4Buffer || mp4Buffer.length < 1024) return [];

  let tmpDir = '';
  try {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'story-vidframes-'));
    const inputPath = path.join(tmpDir, 'source.mp4');
    fs.writeFileSync(inputPath, mp4Buffer);

    const timestamps = computeVideoFrameTimestamps(options.durationSeconds, options.count ?? 4);
    const altBase = options.title || 'Khung hình trong video TikTok';
    const frames: VideoFrameCandidate[] = [];

    for (let i = 0; i < timestamps.length; i++) {
      const sec = timestamps[i];
      const outPath = path.join(tmpDir, `frame_${i}.jpg`);
      try {
        await execFileAsync(
          FFMPEG_BIN,
          [
            '-y',
            '-loglevel',
            'error',
            '-ss',
            String(sec),
            '-i',
            inputPath,
            '-frames:v',
            '1',
            '-q:v',
            '3',
            '-vf',
            "scale='min(960,iw)':-2",
            outPath,
          ],
          { timeout: 10000 }
        );
        if (fs.existsSync(outPath)) {
          const jpgBuf = fs.readFileSync(outPath);
          if (jpgBuf.length >= 1024 && jpgBuf.length <= MAX_EXTRACTED_FRAME_BYTES) {
            const tsText = formatFrameTimestamp(sec);
            frames.push({
              url: `data:image/jpeg;base64,${jpgBuf.toString('base64')}`,
              alt: `${altBase} (${tsText || `Cảnh ${i + 1}`})`,
              label: tsText ? `Cảnh ${tsText}` : `Cảnh ${i + 1}`,
              timestampSec: sec,
              isInVideoFrame: true,
            });
          }
        }
      } catch {
        // Skip single failed seek; other timestamps still succeed
      }
    }

    return frames;
  } catch {
    return [];
  } finally {
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {}
    }
  }
}

/**
 * Safely fetches public YouTube Shorts/Video metadata & real in-video scene frames
 * using strictly canonicalized URLs constructed solely from the validated 11-char video ID.
 */
export async function fetchYouTubeVideoContext(rawUrl: string): Promise<YouTubeVideoContext> {
  const parsed = parseYouTubeVideoUrl(rawUrl);
  if (!parsed) {
    throw createHttpError(
      'Link YouTube Shorts không hợp lệ. Vui lòng dán link dạng https://www.youtube.com/shorts/... hoặc https://youtu.be/...',
      400
    );
  }

  let title = '';
  let authorName = '';
  let description = '';
  let oEmbedThumb = '';
  let oEmbedAvailable = false;

  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

  const [oEmbedRes, watchRes, maxResThumbOk, sdThumbOk, probedInVideoFrames] = await Promise.all([
    fetchWithTimeout(
      parsed.oEmbedUrl,
      { headers: { 'User-Agent': ua, Accept: 'application/json' } },
      7000
    ).catch(() => null),
    fetchWithTimeout(
      parsed.canonicalWatchUrl,
      {
        headers: {
          'User-Agent': ua,
          'Accept-Language': 'en-US,en;q=0.9,vi;q=0.8',
        },
      },
      8000
    ).catch(() => null),
    fetchWithTimeout(parsed.maxResThumbnailUrl, { method: 'HEAD' }, 3500)
      .then((r) => r.ok)
      .catch(() => false),
    fetchWithTimeout(parsed.sdThumbnailUrl, { method: 'HEAD' }, 3500)
      .then((r) => r.ok)
      .catch(() => false),
    probeYouTubeInVideoFrames(parsed.videoId, ''),
  ]);

  if (oEmbedRes && oEmbedRes.ok) {
    try {
      const json: any = await oEmbedRes.json();
      if (json && typeof json === 'object') {
        oEmbedAvailable = true;
        if (typeof json.title === 'string') title = json.title.trim();
        if (typeof json.author_name === 'string') authorName = json.author_name.trim();
        if (typeof json.thumbnail_url === 'string' && json.thumbnail_url.startsWith('https://i.ytimg.com/')) {
          oEmbedThumb = json.thumbnail_url.trim();
        }
      }
    } catch {}
  }

  let isUnavailable = false;
  let unavailableReason = '';

  if (watchRes && watchRes.ok) {
    try {
      const html = await watchRes.text();
      const extracted = extractYouTubeWatchMetadataFromHtml(html);
      if (!title && extracted.title) title = extracted.title;
      if (!authorName && extracted.authorName) authorName = extracted.authorName;
      if (extracted.description) description = extracted.description;
      if (extracted.isUnavailable) {
        isUnavailable = true;
        unavailableReason = extracted.unavailableReason || 'This video is unavailable';
      }
    } catch {}
  }

  const posterUrl = maxResThumbOk
    ? parsed.maxResThumbnailUrl
    : sdThumbOk
    ? parsed.sdThumbnailUrl
    : oEmbedThumb || parsed.thumbnailUrl;

  const altBase = title || 'Khung hình trong video YouTube';
  const videoFrames: VideoFrameCandidate[] = probedInVideoFrames.map((f, idx) => ({
    ...f,
    alt: `${altBase} - Cảnh ${idx + 1}`,
  }));
  if (posterUrl && !videoFrames.some((f) => f.url === posterUrl)) {
    videoFrames.push({
      url: posterUrl,
      alt: altBase,
      label: 'Ảnh bìa gốc video',
      isInVideoFrame: false,
    });
  }

  const inVideoOnly = videoFrames.filter((f) => f.isInVideoFrame);
  const picked = pickRandomVideoFrame(inVideoOnly.length > 0 ? inVideoOnly : videoFrames);
  const pickedFrameUrl = picked?.item.url || posterUrl;

  return {
    ...parsed,
    title,
    authorName,
    description,
    bestThumbnailUrl: pickedFrameUrl,
    pickedFrameUrl,
    videoFrames,
    oEmbedAvailable,
    ...(isUnavailable ? { isUnavailable: true, unavailableReason } : {}),
  };
}

export interface DownloadedMp4Asset {
  buffer: Buffer;
  base64: string;
  mimeType: string;
  byteLength: number;
}

export interface ShortVideoContext {
  platform: ShortVideoPlatform;
  videoId: string;
  isShorts: boolean;
  canonicalUrl: string;
  canonicalWatchUrl?: string;
  canonicalShortsUrl?: string;
  title: string;
  authorName: string;
  authorHandle: string;
  description: string;
  durationSeconds?: number;
  thumbnailUrl: string;
  bestThumbnailUrl: string;
  pickedFrameUrl: string;
  videoFrames: VideoFrameCandidate[];
  videoDownloadUrl?: string;
  downloadedMp4?: DownloadedMp4Asset;
  oEmbedAvailable: boolean;
  isUnavailable?: boolean;
  unavailableReason?: string;
}

const MAX_TIKTOK_VIDEO_BYTES = 18 * 1024 * 1024; // 18 MB ceiling for safe inline multimodal transfer

/**
 * Downloads TikTok MP4 video bytes from an explicitly allowlisted TikTok CDN URL
 * with strict redirect host validation, timeout, and hard byte ceiling.
 */
async function downloadTikTokVideoBytesForGemini(
  mediaUrl: string
): Promise<DownloadedMp4Asset | null> {
  if (!isAllowedTikTokMediaUrl(mediaUrl)) {
    return null;
  }

  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16000);

  try {
    const res = await fetch(mediaUrl, {
      headers: {
        'User-Agent': ua,
        Accept: 'video/mp4,video/*,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!res.ok) return null;
    if (res.url && !isAllowedTikTokMediaUrl(res.url)) {
      return null;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.startsWith('video/') &&
      !contentType.includes('octet-stream')
    ) {
      return null;
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_TIKTOK_VIDEO_BYTES) {
      return null;
    }

    if (!res.body) {
      const ab = await res.arrayBuffer();
      if (ab.byteLength === 0 || ab.byteLength > MAX_TIKTOK_VIDEO_BYTES) return null;
      const buf = Buffer.from(ab);
      return {
        buffer: buf,
        base64: buf.toString('base64'),
        mimeType: 'video/mp4',
        byteLength: ab.byteLength,
      };
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_TIKTOK_VIDEO_BYTES) {
        try {
          await reader.cancel();
        } catch {}
        return null;
      }
      chunks.push(value);
    }

    if (totalBytes < 1024) return null;

    const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return {
      buffer: merged,
      base64: merged.toString('base64'),
      mimeType: 'video/mp4',
      byteLength: totalBytes,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Safely fetches public TikTok video metadata, cover thumbnail, and real in-video frames
 * extracted directly from the downloaded MP4 stream using strictly allowlisted endpoints.
 */
export async function fetchTikTokVideoContext(
  rawUrl: string,
  options: { extractFrames?: boolean } = {}
): Promise<ShortVideoContext> {
  const parsed = parseTikTokVideoUrl(rawUrl);
  if (!parsed) {
    throw createHttpError(
      'Link TikTok không hợp lệ. Vui lòng dán link dạng https://www.tiktok.com/@tenkenh/video/... hoặc https://vm.tiktok.com/...',
      400
    );
  }

  let videoId = parsed.videoId;
  let title = '';
  let authorName = '';
  let authorHandle = parsed.authorHandle;
  let description = '';
  let durationSeconds: number | undefined;
  let oEmbedThumb = '';
  let coverThumb = '';
  let originCoverThumb = '';
  let videoDownloadUrl = '';
  let oEmbedAvailable = false;

  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  const tikwmUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(parsed.canonicalUrl)}`;

  const [oEmbedRes, tikwmRes] = await Promise.all([
    fetchWithTimeout(
      parsed.oEmbedUrl,
      { headers: { 'User-Agent': ua, Accept: 'application/json' } },
      7000
    ).catch(() => null),
    fetchWithTimeout(
      tikwmUrl,
      { headers: { 'User-Agent': ua, Accept: 'application/json' } },
      10000
    ).catch(() => null),
  ]);

  if (oEmbedRes && oEmbedRes.ok) {
    try {
      const json: any = await oEmbedRes.json();
      if (json && typeof json === 'object') {
        oEmbedAvailable = true;
        if (typeof json.title === 'string') title = json.title.trim();
        if (typeof json.author_name === 'string') authorName = json.author_name.trim();
        if (typeof json.author_unique_id === 'string' && !authorHandle) {
          authorHandle = json.author_unique_id.trim();
        }
        if (typeof json.thumbnail_url === 'string' && isAllowedTikTokMediaUrl(json.thumbnail_url)) {
          oEmbedThumb = json.thumbnail_url.trim();
        }
      }
    } catch {}
  }

  if (tikwmRes && tikwmRes.ok) {
    try {
      const json: any = await tikwmRes.json();
      const d = json?.code === 0 && json?.data && typeof json.data === 'object' ? json.data : null;
      if (d) {
        if (typeof d.id === 'string' && /^\d{15,22}$/.test(d.id)) {
          videoId = d.id;
        }
        if (typeof d.title === 'string' && d.title.trim()) {
          if (!title) title = d.title.trim();
          description = d.title.trim();
        }
        if (d.author && typeof d.author === 'object') {
          if (typeof d.author.nickname === 'string' && d.author.nickname.trim()) {
            authorName = d.author.nickname.trim();
          }
          if (typeof d.author.unique_id === 'string' && d.author.unique_id.trim()) {
            authorHandle = d.author.unique_id.trim();
          }
        }
        if (typeof d.duration === 'number' && Number.isFinite(d.duration) && d.duration > 0) {
          durationSeconds = Math.round(d.duration);
        }
        if (typeof d.cover === 'string' && isAllowedTikTokMediaUrl(d.cover)) {
          coverThumb = d.cover.trim();
        }
        if (typeof d.origin_cover === 'string' && isAllowedTikTokMediaUrl(d.origin_cover)) {
          originCoverThumb = d.origin_cover.trim();
        }
        const rawPlay = typeof d.play === 'string' ? d.play.trim() : '';
        const reportedSize = typeof d.size === 'number' ? d.size : 0;
        if (
          rawPlay &&
          isAllowedTikTokMediaUrl(rawPlay) &&
          (!reportedSize || reportedSize <= MAX_TIKTOK_VIDEO_BYTES)
        ) {
          videoDownloadUrl = rawPlay;
        }
      }
    } catch {}
  }

  const resolvedTitle =
    title || (authorHandle ? `TikTok @${authorHandle} (${videoId})` : `TikTok Video (${videoId})`);
  const fallbackPoster = coverThumb || originCoverThumb || oEmbedThumb || '';

  let downloadedMp4: DownloadedMp4Asset | undefined;
  let videoFrames: VideoFrameCandidate[] = [];

  if (options.extractFrames !== false && videoDownloadUrl) {
    const dl = await downloadTikTokVideoBytesForGemini(videoDownloadUrl);
    if (dl) {
      downloadedMp4 = dl;
      videoFrames = await extractFramesFromMp4Buffer(dl.buffer, {
        durationSeconds,
        title: resolvedTitle,
        count: 4,
      });
    }
  }

  if (videoFrames.length === 0 && fallbackPoster) {
    videoFrames = [
      {
        url: fallbackPoster,
        alt: resolvedTitle,
        label: 'Ảnh bìa video TikTok',
        isInVideoFrame: false,
      },
    ];
  }

  const picked = pickRandomVideoFrame(videoFrames);
  const pickedFrameUrl = picked?.item.url || fallbackPoster;
  const resolvedCanonical =
    authorHandle && /^\d{15,22}$/.test(videoId)
      ? `https://www.tiktok.com/@${authorHandle}/video/${videoId}`
      : parsed.canonicalUrl;

  return {
    platform: 'tiktok',
    videoId,
    isShorts: true,
    canonicalUrl: resolvedCanonical,
    title: resolvedTitle,
    authorName: authorName || (authorHandle ? `@${authorHandle}` : ''),
    authorHandle,
    description: description || title,
    durationSeconds,
    thumbnailUrl: fallbackPoster || pickedFrameUrl,
    bestThumbnailUrl: pickedFrameUrl,
    pickedFrameUrl,
    videoFrames,
    videoDownloadUrl: videoDownloadUrl || undefined,
    downloadedMp4,
    oEmbedAvailable,
  };
}

/**
 * Unified fetcher for either a YouTube Shorts/Video URL or a TikTok Video URL,
 * automatically extracting real in-video scene frames and picking one random cover frame.
 */
export async function fetchShortVideoContext(
  rawUrl: string,
  options: { extractFrames?: boolean } = {}
): Promise<ShortVideoContext> {
  const parsed = parseShortVideoUrl(rawUrl);
  if (!parsed) {
    throw createHttpError(
      'Link video ngắn không hợp lệ. Vui lòng dán link YouTube Shorts (youtube.com/shorts/...) hoặc TikTok (tiktok.com/@.../video/..., vm.tiktok.com/...).',
      400
    );
  }

  if (parsed.platform === 'tiktok') {
    return fetchTikTokVideoContext(rawUrl, options);
  }

  const yt = await fetchYouTubeVideoContext(rawUrl);
  return {
    platform: 'youtube',
    videoId: yt.videoId,
    isShorts: yt.isShorts,
    canonicalUrl: yt.isShorts ? yt.canonicalShortsUrl : yt.canonicalWatchUrl,
    canonicalWatchUrl: yt.canonicalWatchUrl,
    canonicalShortsUrl: yt.canonicalShortsUrl,
    title: yt.title,
    authorName: yt.authorName,
    authorHandle: '',
    description: yt.description,
    thumbnailUrl: yt.thumbnailUrl,
    bestThumbnailUrl: yt.bestThumbnailUrl,
    pickedFrameUrl: yt.pickedFrameUrl,
    videoFrames: yt.videoFrames,
    oEmbedAvailable: yt.oEmbedAvailable,
    ...(yt.isUnavailable ? { isUnavailable: true, unavailableReason: yt.unavailableReason } : {}),
  };
}

export interface StoryGenerateParams {
  topic: string;
  sourceUrl?: string;
  videoUrl?: string;
  youtubeUrl?: string;
  videoPlotSummary?: string;
  mode?: 'from_idea' | 'from_url' | 'from_youtube' | 'from_short_video' | 'rewrite_draft';
  storyStyle?: StoryStyleKey;
  storyPov?: StoryPovKey;
  chapterCount?: number;
  batchStartChapter?: number;
  batchEndChapter?: number;
  previousStoryContext?: string;
  existingChapterHeadings?: string[];
  sharedCoverImageUrl?: string;
  existingSlug?: string;
  language?: 'en' | 'vi';
  categoryName?: string;
  keyword?: string;
  existingTitle?: string;
  avoidTitle?: string;
  existingContent?: string;
  existingImages?: { url: string; alt?: string; isFeatured?: boolean; isExternal?: boolean }[];
}

const STORY_STYLE_DESCRIPTIONS: Record<StoryStyleKey, { vi: string; en: string }> = {
  emotional_drama: {
    vi: 'Truyện tâm lý cảm động, sâu sắc, giàu cảm xúc nhân văn, đẩy cao trào chạm tới trái tim người đọc',
    en: 'Deeply emotional human drama story with vivid character feelings, poignant turning points, and a moving climax',
  },
  movie_story: {
    vi: 'Kể chuyện phim điện ảnh lôi cuốn theo từng phân cảnh, giữ nhịp căng thẳng và nút thắt mở như đang xem phim',
    en: 'Cinematic movie-narrative storytelling told scene-by-scene with atmospheric tension and dramatic pacing',
  },
  mystery_twist: {
    vi: 'Truyện kịch tính, bí ẩn, cài cắm manh mối và cú bẻ lái (Plot Twist) bất ngờ ở hồi cuối',
    en: 'Suspenseful mystery narrative with layered clues, rising tension, and an unforgettable final twist',
  },
  romance_life: {
    vi: 'Truyện tình cảm, gia đình, đời thường chân thật, ấm áp nhưng nhiều thử thách và lựa chọn khó khăn',
    en: 'Heartfelt romance and family life story filled with relatable choices, quiet sacrifices, and warm resolution',
  },
  celebrity_chronicle: {
    vi: 'Truyện hậu trường ngôi sao / nhân vật nổi tiếng kể theo lối văn học điện ảnh, sống động như hồi ký',
    en: 'Intimate behind-the-scenes chronicle written like literary nonfiction with vivid dialogue and cinematic scenes',
  },
};

function splitIntoShortReadingParagraphs(paragraphs: string[]): string[] {
  return splitStoryIntoAiryParagraphs(paragraphs);
}

function buildSingleChapterHtml(params: {
  heading: string;
  paragraphs: string[];
  sharedCoverImageUrl: string;
  storyTitle: string;
}): string {
  const parts: string[] = [];
  const rawParas = params.paragraphs.map((p) => String(p || '').trim()).filter(Boolean);
  const cleanParas = splitIntoShortReadingParagraphs(rawParas);
  cleanParas.forEach((p) => {
    parts.push(`<p>${escapeHtml(p)}</p>`);
  });
  return parts.join('\n\n');
}

function buildFallbackChapterParagraphs(params: {
  title: string;
  sourceText: string;
  language: 'en' | 'vi';
  chapterIndex: number;
  totalChapters: number;
  baseSlice: string[];
}): string[] {
  const isVi = params.language === 'vi';
  const chNum = params.chapterIndex + 1;
  const result: string[] = [];

  if (params.baseSlice.length > 0) {
    for (const s of params.baseSlice) {
      if (s.trim()) result.push(s.trim());
    }
  }

  // Mỗi đoạn chỉ 1–3 dòng ngắn (18–34 từ), xuống dòng liên tục để kéo dài mạch truyện mượt mà
  const expansionPool = isVi
    ? [
        `Căn phòng bỗng lặng đi hoàn toàn, chỉ còn tiếng đồng hồ tích tắc vang đều giữa khoảng không tĩnh mịch.`,
        `Bàn tay anh khẽ siết chặt lại bên mép bàn, ánh mắt hướng về phía khung cửa sổ cuối hành lang.`,
        `Ngoài kia, vệt nắng cuối chiều hắt lên từng đường nét căng thẳng trên gương mặt vốn trầm lặng bấy lâu.`,
        `“Nếu ngay lúc này không nói ra sự thật, có lẽ cả đời sau chúng ta cũng không còn cơ hội nữa.”`,
        `Giọng nói trầm thấp nhưng dứt khoát vang lên, cắt ngang sự im lặng kéo dài suốt nhiều năm qua.`,
        `Những ký ức cũ bất chợt ùa về, nối tiếp nhau chậm rãi như từng thước phim quay chậm trước mắt.`,
        `Không ai trong số những người có mặt lúc ấy ngờ rằng mọi chuyện lại bắt đầu từ một chi tiết nhỏ bé đến thế.`,
        `Tờ giấy gấp tư nằm yên dưới đáy hộp gỗ bỗng trở thành mảnh ghép quan trọng nhất của cả câu chuyện.`,
        `Những người từng hiểu lầm giờ đây chỉ biết đứng lặng, nhìn lại từng hy sinh âm thầm suốt bao năm trời.`,
        `Họ nhận ra vẻ ngoài bình thản trước nay thực chất chỉ là lớp vỏ bọc che giấu biết bao tổn thương.`,
        `Ngoài hành lang, tiếng bước chân vội vã vọng lại mỗi lúc một gần hơn sau cánh cửa khép hờ.`,
        `Một cuộc đối mặt không thể né tránh sắp sửa diễn ra ngay trước mắt tất cả mọi người.`,
        `Khoảnh khắc ấy, ranh giới giữa danh dự, tình thân và sự thật bị chôn giấu trở nên mong manh hơn bao giờ hết.`,
        `Một ánh nhìn trao vội trong giây lát cũng đủ thay cho hàng trăm lời giải thích muộn màng.`,
        `Khi cánh cửa bật mở, bí mật tưởng chừng đã ngủ yên suốt hai thập kỷ cuối cùng cũng chuẩn bị bước ra ánh sáng.`,
        `Dư âm của lời thú nhận vừa rồi vẫn còn đọng lại nặng trĩu, mở đường cho bước ngoặt lớn ngay phía trước.`,
      ]
    : [
        `The room fell completely silent, save for the steady ticking of the wall clock in the corner.`,
        `His fingers tightened slightly against the edge of the table as his eyes drifted toward the narrow window.`,
        `Outside, the fading afternoon light traced deep lines of quiet exhaustion across his otherwise calm face.`,
        `“If we walk out of here without telling the whole truth, none of us will ever find peace again.”`,
        `The voice was low yet unshakable, cutting straight through years of heavy, unspoken tension.`,
        `In that single heartbeat, forgotten memories began rushing back like slow-motion scenes from another life.`,
        `No one standing in that room had ever imagined the secret began with something so small and ordinary.`,
        `Folded carefully at the bottom of the old wooden box, a faded note finally connected every missing piece.`,
        `Those who had doubted him for years stood frozen, replaying every quiet sacrifice they had overlooked.`,
        `They realized now that his calm silence had never been indifference—it had been protection all along.`,
        `Out in the hallway, hurried footsteps echoed closer toward the half-open door.`,
        `The confrontation everyone had tried to avoid for so long was suddenly only seconds away.`,
        `In that breathless pause, pride, family loyalty, and buried truth hung in delicate balance.`,
        `One steady glance across the room spoke louder than a hundred late apologies ever could.`,
        `As the latch finally clicked open, twenty years of hidden history stood ready to step into the light.`,
        `Yet one unanswered question still lingered in the air, pulling everyone straight into the next turning point.`,
      ];

  let loopGuard = 0;
  while (countWords(result.join(' ')) < 470 && loopGuard < 26) {
    result.push(expansionPool[(loopGuard + chNum - 1) % expansionPool.length]);
    loopGuard++;
  }

  return splitIntoShortReadingParagraphs(result);
}

function buildFallbackMultiChapterStory(params: {
  title: string;
  sourceText: string;
  language: 'en' | 'vi';
  chapterCount: number;
  batchStartChapter?: number;
  batchEndChapter?: number;
  existingSlug?: string;
  sharedCoverImageUrl: string;
}): {
  title: string;
  slug: string;
  excerpt: string;
  tags: string[];
  chapters: StoryChapterPayload[];
} {
  const isVi = params.language === 'vi';
  const cleanText = (params.sourceText || '').replace(/\s+/g, ' ').trim();
  const sentences = cleanText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 10);

  const count = Math.max(2, Math.min(30, params.chapterCount || 4));
  const startCh = Math.max(1, Math.min(count, params.batchStartChapter || 1));
  const endCh = Math.max(startCh, Math.min(count, params.batchEndChapter || count));
  const chunkSize = Math.max(1, Math.ceil(sentences.length / count));
  const cleanedIncomingTitle = sanitizeStoryTitle(params.title || '', 110);
  const finalTitle =
    cleanedIncomingTitle && !isGenericOrWeakStoryTitle(cleanedIncomingTitle)
      ? cleanedIncomingTitle
      : deriveFallbackStoryTitle({
          sourceText: cleanText,
          videoTitle: params.title,
          language: params.language,
        });
  const baseSlug = params.existingSlug || slugifyStory(finalTitle) || `story-${Date.now()}`;

  const viArcLabels = [
    'Khởi nguồn câu chuyện',
    'Những dấu hiệu bất thường',
    'Mảnh ghép bị che giấu',
    'Cuộc gặp gỡ không ngờ',
    'Bí mật trong quá khứ',
    'Sóng gió âm thầm nổi lên',
    'Khoảnh khắc nghi ngờ dâng cao',
    'Lời hứa bị thử thách',
    'Những chứng cứ đầu tiên',
    'Bước ngoặt thay đổi tất cả',
    'Khi sự thật chạm giới hạn',
    'Ánh mắt nói thay lời',
    'Cuộc đối thoại định mệnh',
    'Màn sương dần được vén mở',
    'Cái giá của sự im lặng',
    'Lựa chọn không thể quay đầu',
    'Cao trào giữa tâm bão',
    'Sự thật lộ diện hoàn toàn',
    'Khoảnh khắc vỡ òa cảm xúc',
    'Cái kết lắng đọng & dư âm',
  ];

  const enArcLabels = [
    'Where Everything Began',
    'Unspoken Signs Beneath the Surface',
    'Fragments of a Hidden Past',
    'An Unexpected Encounter',
    'Whispers Behind Closed Doors',
    'Quiet Storms Gathering',
    'Shadows of Doubt',
    'A Promise Put to the Test',
    'The First Clue Emerges',
    'The Turning Point Arrives',
    'When Patience Reaches Its Limit',
    'Words Left Unsaid',
    'A Fateful Confrontation',
    'Lifting the Veil of Secrets',
    'The Weight of Silent Years',
    'A Choice with No Return',
    'At the Heart of the Storm',
    'The Whole Truth Unfolds',
    'A Heartbreaking Reckoning',
    'Peace After the Storm',
  ];

  const chapters: StoryChapterPayload[] = [];
  for (let chNum = startCh; chNum <= endCh; chNum++) {
    const i = chNum - 1;
    const isMainContent = chNum === 1;
    const slice = sentences.slice(i * chunkSize, (i + 1) * chunkSize);
    const arcVi = chNum === count ? viArcLabels[viArcLabels.length - 1] : viArcLabels[i % (viArcLabels.length - 1)];
    const arcEn = chNum === count ? enArcLabels[enArcLabels.length - 1] : enArcLabels[i % (enArcLabels.length - 1)];

    const heading = isVi
      ? isMainContent
        ? `Chương 1 (Nội dung chính): ${arcVi}`
        : `Chương ${chNum}: ${arcVi}`
      : isMainContent
      ? `Chapter 1 (Main Story): ${arcEn}`
      : `Chapter ${chNum}: ${arcEn}`;

    const paragraphs = buildFallbackChapterParagraphs({
      title: finalTitle,
      sourceText: cleanText,
      language: params.language,
      chapterIndex: i,
      totalChapters: count,
      baseSlice: slice,
    });

    const contentHtml = buildSingleChapterHtml({
      heading,
      paragraphs,
      sharedCoverImageUrl: params.sharedCoverImageUrl,
      storyTitle: finalTitle,
    });

    chapters.push({
      chapterNumber: chNum,
      heading,
      slug: isMainContent ? baseSlug : `${baseSlug}-chuong-${chNum}`,
      contentHtml,
      excerpt: paragraphs[0]?.slice(0, 155) || finalTitle,
      wordCount: countWords(contentHtml),
      isMainContent,
    });
  }

  return {
    title: finalTitle,
    slug: baseSlug,
    excerpt: cleanText.slice(0, 155) || chapters[0]?.excerpt || finalTitle,
    tags: isVi ? ['Truyện hay', 'Truyện nhiều chương', 'MoviesHD4K'] : ['Story', 'Serial Story', 'MoviesHD4K'],
    chapters,
  };
}

export async function generateStoryArticleWithAi(params: StoryGenerateParams): Promise<{
  ok: boolean;
  usedGemini: boolean;
  model: string;
  warning?: string;
  title: string;
  slug: string;
  excerpt: string;
  tags: string[];
  content: string;
  chapters: StoryChapterPayload[];
  wordCount: number;
  chapterCount: number;
  readingMinutes: number;
  featuredImageUrl: string;
  images: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[];
  sourceUrl?: string;
  videoPlotSummary?: string;
  shortVideoMeta?: {
    platform: ShortVideoPlatform;
    videoId: string;
    isShorts: boolean;
    title: string;
    authorName: string;
    authorHandle?: string;
    durationSeconds?: number;
    thumbnailUrl: string;
    pickedFrameUrl?: string;
    videoFrames?: VideoFrameCandidate[];
    canonicalUrl: string;
  };
  youtubeMeta?: {
    videoId: string;
    isShorts: boolean;
    title: string;
    authorName: string;
    thumbnailUrl: string;
    canonicalWatchUrl: string;
    canonicalShortsUrl: string;
  };
}> {
  const language: 'en' | 'vi' = params.language === 'vi' ? 'vi' : 'en';
  const storyStyle: StoryStyleKey = params.storyStyle || 'emotional_drama';
  const storyPov: StoryPovKey = params.storyPov || 'third_person';
  const chapterCount = Math.max(2, Math.min(30, Number(params.chapterCount) || 4));
  const batchStart = Math.max(1, Math.min(chapterCount, Number(params.batchStartChapter) || 1));
  const batchEnd = Math.max(batchStart, Math.min(chapterCount, Number(params.batchEndChapter) || chapterCount));
  const batchTotal = batchEnd - batchStart + 1;
  const isContinuationBatch = batchStart > 1;

  const rawIncomingTitle = (params.existingTitle || '').trim();
  const canReuseExistingTitle =
    isContinuationBatch ||
    (params.mode === 'rewrite_draft' && Boolean(rawIncomingTitle) && !isGenericOrWeakStoryTitle(rawIncomingTitle));
  let sourceTitle = canReuseExistingTitle ? rawIncomingTitle : '';
  let sourceText = stripHtmlTags(params.existingContent || '');
  let candidateImages: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[] =
    Array.isArray(params.existingImages)
      ? params.existingImages.map((im, idx) => ({
          url: String(im.url || ''),
          alt: String(im.alt || sourceTitle || params.topic || 'Story cover'),
          isFeatured: Boolean(im.isFeatured || idx === 0),
          isExternal: Boolean(im.isExternal),
        }))
      : [];

  const cleanSourceUrl = (params.sourceUrl || '').trim();
  const rawShortVideoUrl =
    (params.videoUrl || '').trim() ||
    (params.youtubeUrl || '').trim() ||
    (cleanSourceUrl && isShortVideoUrl(cleanSourceUrl) ? cleanSourceUrl : '');
  const isShortVideoMode =
    params.mode === 'from_youtube' ||
    params.mode === 'from_short_video' ||
    Boolean(rawShortVideoUrl);

  let parsedShortVideo: ParsedShortVideoUrl | null = null;
  let shortVideoContext: ShortVideoContext | null = null;

  if (isShortVideoMode) {
    parsedShortVideo = parseShortVideoUrl(rawShortVideoUrl);
    if (!parsedShortVideo) {
      throw createHttpError(
        'Link video ngắn không hợp lệ. Vui lòng dán link YouTube Shorts (youtube.com/shorts/...) hoặc TikTok (tiktok.com/@.../video/..., vm.tiktok.com/...).',
        400
      );
    }

    if (!isContinuationBatch) {
      shortVideoContext = await fetchShortVideoContext(parsedShortVideo.canonicalUrl, {
        extractFrames: true,
      });
      if (shortVideoContext.isUnavailable && !params.topic.trim() && !sourceText) {
        throw createHttpError(
          `Video ${parsedShortVideo.platform === 'tiktok' ? 'TikTok' : 'YouTube'} này hiện không khả dụng (${
            shortVideoContext.unavailableReason || 'video đã bị xóa, để riêng tư hoặc giới hạn'
          }). Vui lòng dán link video công khai khác hoặc nhập tóm tắt cốt truyện vào ô Ghi chú.`,
          422
        );
      }
      if (shortVideoContext.title && !sourceTitle) {
        sourceTitle = shortVideoContext.title;
      }
      if (shortVideoContext.description && !sourceText && !isBoilerplateStoryText(shortVideoContext.description)) {
        sourceText = shortVideoContext.description;
      }
      if (!params.sharedCoverImageUrl && candidateImages.length === 0) {
        const pickedUrl = shortVideoContext.pickedFrameUrl || shortVideoContext.bestThumbnailUrl;
        const orderedFrames = [
          ...shortVideoContext.videoFrames.filter((f) => f.url === pickedUrl),
          ...shortVideoContext.videoFrames.filter((f) => f.url !== pickedUrl),
        ];
        if (orderedFrames.length > 0) {
          candidateImages = orderedFrames.map((frame, idx) => ({
            url: frame.url,
            alt:
              frame.alt ||
              shortVideoContext?.title ||
              sourceTitle ||
              (parsedShortVideo?.platform === 'tiktok'
                ? 'Khung hình trong video TikTok'
                : 'Khung hình trong video YouTube Shorts'),
            isFeatured: idx === 0,
            isExternal: !frame.url.startsWith('data:'),
          }));
        } else {
          const fallbackUrls = Array.from(
            new Set([shortVideoContext.bestThumbnailUrl, shortVideoContext.thumbnailUrl].filter(Boolean))
          );
          candidateImages = fallbackUrls.map((thumbUrl, idx) => ({
            url: thumbUrl,
            alt:
              shortVideoContext?.title ||
              sourceTitle ||
              (parsedShortVideo?.platform === 'tiktok' ? 'TikTok Story Cover' : 'YouTube Shorts Story Cover'),
            isFeatured: idx === 0,
            isExternal: !thumbUrl.startsWith('data:'),
          }));
        }
      }
    }
  } else if (!params.sharedCoverImageUrl) {
    if (!isContinuationBatch && cleanSourceUrl && cleanSourceUrl.startsWith('http')) {
      try {
        const scraped = await scrapeWebArticleForSeoRewrite(cleanSourceUrl);
        if (scraped.originalTitle && !sourceTitle) sourceTitle = scraped.originalTitle;
        if (scraped.articleText && scraped.articleText.length > sourceText.length) {
          sourceText = scraped.articleText;
        }
        if (scraped.images && scraped.images.length > 0 && candidateImages.length === 0) {
          candidateImages = scraped.images.slice(0, 6).map((im, idx) => ({
            url: im.url,
            alt: im.alt || sourceTitle || 'Story cover',
            isFeatured: idx === 0,
            isExternal: false,
          }));
        }
      } catch {}
    }

    if (!isContinuationBatch && candidateImages.length === 0) {
      try {
        const disc = await tryDiscoverSourceArticleImagesFromText(
          sourceTitle || params.topic,
          sourceText || params.topic,
          []
        );
        if (disc && disc.images.length > 0) {
          candidateImages = disc.images.slice(0, 6).map((im, idx) => ({
            url: im.url,
            alt: im.alt || sourceTitle || params.topic,
            isFeatured: idx === 0,
            isExternal: false,
          }));
        }
      } catch {}
    }

    if (!isContinuationBatch && candidateImages.length === 0 && (sourceTitle || params.topic)) {
      try {
        const ctx = analyzeArticleSubjectAndContext(
          sourceTitle || params.topic,
          sourceText || params.topic,
          params.topic,
          candidateImages
        );
        const ext = await searchExternalRelatedImages(
          ctx?.combinedSearchQuery || sourceTitle || params.topic,
          4,
          new Set(),
          ctx
        );
        if (ext.length > 0) {
          candidateImages = ext.slice(0, 4).map((im, idx) => ({
            url: im.url,
            alt: im.alt || sourceTitle || params.topic,
            isFeatured: idx === 0,
            isExternal: true,
          }));
        }
      } catch {}
    }
  }

  // CHỈ CHỌN 1 ẢNH ĐẠI DIỆN DUY NHẤT ĐỂ DÙNG CHUNG CHO TẤT CẢ CÁC CHƯƠNG
  const singleCoverUrl = (params.sharedCoverImageUrl || candidateImages[0]?.url || '').trim();
  const singleCoverList = candidateImages.slice(0, 6).map((im, idx) => ({
    ...im,
    isFeatured: idx === 0,
  }));

  const platformLabelVi =
    parsedShortVideo?.platform === 'tiktok' ? 'TikTok' : 'YouTube Shorts';
  const platformLabelEn =
    parsedShortVideo?.platform === 'tiktok' ? 'TikTok' : 'YouTube Shorts';

  const priorHeadingsList = Array.isArray(params.existingChapterHeadings)
    ? params.existingChapterHeadings.map((h) => String(h || '').trim()).filter(Boolean)
    : [];

  const ai = createFreeGeminiClient();
  const promptInputText = [
    isShortVideoMode && parsedShortVideo
      ? `Source ${platformLabelEn} Video URL: ${parsedShortVideo.canonicalUrl}`
      : '',
    shortVideoContext?.title ? `${platformLabelEn} Video Title / Caption:\n${shortVideoContext.title}` : '',
    shortVideoContext?.authorName ? `${platformLabelEn} Creator / Channel:\n${shortVideoContext.authorName}` : '',
    shortVideoContext?.description &&
    shortVideoContext.description !== shortVideoContext.title &&
    !isBoilerplateStoryText(shortVideoContext.description)
      ? `${platformLabelEn} Video Description:\n${shortVideoContext.description.slice(0, 2500)}`
      : '',
    params.videoPlotSummary
      ? `Verified Storyline Extracted From The ${platformLabelEn} Video (stay 100% faithful to this plot):\n${params.videoPlotSummary.slice(0, 2500)}`
      : '',
    params.topic ? `User Premise / Additional Direction:\n${params.topic.trim()}` : '',
    !shortVideoContext?.title && sourceTitle && isContinuationBatch
      ? `Locked Overall Series Title (keep this overall title; NEVER copy it as any chapter heading):\n${sourceTitle}`
      : '',
    !isContinuationBatch && params.avoidTitle?.trim()
      ? `Previous Story Title (DO NOT reuse or repeat this title — invent a completely new title for THIS story):\n${params.avoidTitle.trim()}`
      : '',
    priorHeadingsList.length > 0
      ? `Already Used Chapter Headings (STRICTLY FORBIDDEN to repeat or copy Chapter 1's title or any heading below — give every new chapter its OWN distinct scene title):\n${priorHeadingsList.join('\n')}`
      : '',
    !shortVideoContext?.description && sourceText && !isBoilerplateStoryText(sourceText)
      ? `Reference Facts / Story Material:\n${sourceText.slice(0, 10000)}`
      : '',
    params.previousStoryContext
      ? `Previous Chapters Continuity (Continue DIRECTLY from this plot point, do NOT repeat events already told):\n${params.previousStoryContext.slice(0, 4000)}`
      : '',
    params.keyword ? `Focus Keyword: ${params.keyword}` : '',
    params.categoryName ? `Category: ${params.categoryName}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const styleGuide = STORY_STYLE_DESCRIPTIONS[storyStyle][language];
  const povInstruction =
    storyPov === 'first_person'
      ? language === 'vi'
        ? 'Kể theo ngôi thứ nhất ("Tôi"), giọng văn tự sự giàu cảm xúc.'
        : 'Tell the story in immersive first-person ("I") voice with vivid personal emotion.'
      : language === 'vi'
      ? 'Kể theo ngôi thứ ba toàn tri, miêu tả sâu tâm lý nhân vật và bối cảnh điện ảnh.'
      : 'Tell the story in cinematic third-person narrative with rich character depth and dialogue.';

  const shortVideoFidelityInstruction = isShortVideoMode
    ? language === 'vi'
      ? `\n8. CHUYỂN THỂ TỪ VIDEO ${platformLabelVi.toUpperCase()}: Bạn PHẢI xem kỹ toàn bộ hình ảnh, hành động, biểu cảm nhân vật, phụ đề/chữ hiển thị trên màn hình, lời thoại / lời dẫn và cú twist cuối cùng trong video ${platformLabelVi} đính kèm (lưu ý: tiêu đề/hashtag đăng kèm có thể rất chung chung, cốt truyện thật nằm trong hình ảnh & âm thanh của video). Chuyển thể TRUNG THỰC 100% cốt truyện, nhân vật, bối cảnh và kết cục của video đó thành bộ truyện ${chapterCount} chương sống động, giàu cảm xúc (mở rộng chiều sâu tâm lý và chi tiết điện ảnh nhưng tuyệt đối KHÔNG bịa ra một câu chuyện khác không liên quan đến video). Đồng thời điền trường "videoPlotSummary" (3–5 câu ngắn tóm tắt đúng diễn biến thực tế trong video).`
      : `\n8. ${platformLabelEn.toUpperCase()} SHORT VIDEO ADAPTATION: Watch and listen carefully to the ENTIRE attached ${platformLabelEn} video—every visual scene, character appearance and expression, action, on-screen caption/subtitle, spoken dialogue/narration, and ending twist (note: social captions/hashtags may be generic, so prioritize what actually happens in the video visuals and audio). Faithfully adapt THAT exact storyline, characters, setting, and resolution into the ${chapterCount}-chapter serialized story (expanding emotional depth, sensory detail, and pacing cinematically without inventing an unrelated story). Also populate "videoPlotSummary" with a clear 3–5 sentence summary of what actually happens in the video.`
    : '';

  const systemInstruction =
    language === 'vi'
      ? `Bạn là nhà văn viết truyện dài kỳ chuyên nghiệp cho website https://movieshd4k.com/.
Nhiệm vụ hiện tại: Sáng tác ĐÚNG ${batchTotal} chương (từ Chương ${batchStart} đến Chương ${batchEnd}) nằm trong bộ truyện tổng cộng ${chapterCount} chương liên kết chặt chẽ:
1. ${batchStart === 1 ? 'CHƯƠNG 1 LÀ NỘI DUNG CHÍNH (Main Story): Mở đầu cuốn hút, giới thiệu trọn vẹn nhân vật, bối cảnh, mâu thuẫn trung tâm và móc nối dẫn thẳng sang Chương 2.' : `CHƯƠNG ${batchStart}..${batchEnd}: Tiếp nối TRỰC TIẾP mạch truyện và tình huống cuối cùng từ Chương ${batchStart - 1}, phát triển diễn biến mới mẻ không lặp lại, đẩy cao kịch tính qua từng chương.`}
2. ${batchEnd === chapterCount ? `Chương ${batchEnd} là chương kết trọn vẹn (giải quyết nút thắt, cao trào cảm xúc và dư âm sâu sắc).` : `Chương ${batchEnd} kết thúc bằng điểm móc nối hấp dẫn để dẫn tiếp sang Chương ${batchEnd + 1}.`}
3. ĐỘ DÀI & NHỊP XUỐNG DÒNG KIỂU TRUYỆN WEB-NOVEL: MỖI CHƯƠNG dài TẦM 500 TỪ (460–580 từ MỖI CHƯƠNG) và PHẢI chia thành 24–38 đoạn siêu thoáng trong mảng "paragraphs".
4. QUY TẮC XUỐNG DÒNG TỰ ĐỘNG (BẮT BUỘC):
   - MỖI câu thoại trong ngoặc kép ("...") PHẢI là 1 phần tử riêng biệt trong "paragraphs" (chỉ giữ nhãn người nói ngay sát câu thoại như: "Anh biết rồi," cô thì thầm.). Tuyệt đối KHÔNG gộp lời thoại chung với đoạn miêu tả trước hoặc sau nó.
   - MỖI hành động ngắn, ánh mắt, khoảng lặng, cú sốc hoặc câu nhấn mạnh cảm xúc PHẢI đứng riêng thành 1 đoạn ngắn 1 câu (3–12 từ).
   - Các đoạn miêu tả tối đa 1–2 câu ngắn (10–28 từ, 1–3 dòng), tuyệt đối KHÔNG viết khối văn dày 4–6 dòng.
5. TIÊU ĐỀ TỔNG TRUYỆN RIÊNG BIỆT (BẮT BUỘC): Trường "title" PHẢI là 1 tiêu đề TỔNG TRUYỆN hoàn chỉnh, lôi cuốn, gắn chặt với đúng nhân vật, biến cố và cú twist CỦA RIÊNG câu chuyện này (8–16 từ, dưới 105 ký tự, không emoji, không #hashtag, không bắt đầu bằng "Chương 1"). TUYỆT ĐỐI KHÔNG dùng tiêu đề chung chung hay lấy tên Chương 1 làm tiêu đề tổng truyện.
6. TIÊU ĐỀ TỪNG CHƯƠNG ĐỘC LẬP & KHÔNG TRÙNG NHAU (BẮT BUỘC): Mỗi chương trong "chapters" PHẢI có trường "heading" ĐỘC NHẤT theo mẫu "Chương {số}: {tên cảnh riêng của chương đó}" (3–7 từ tóm tắt biến cố riêng của chương đó). TUYỆT ĐỐI KHÔNG lặp lại tiêu đề Chương 1 cho Chương 2..${chapterCount}, và KHÔNG lấy Tiêu Đề Tổng Truyện gán cho mọi chương.
7. Số thứ tự chapterNumber trong JSON phải đánh đúng từ ${batchStart} đến ${batchEnd}. Phong cách: ${styleGuide}. Góc nhìn: ${povInstruction}.${shortVideoFidelityInstruction}`
      : `You are a professional serialized fiction author writing multi-chapter stories for https://movieshd4k.com/.
Current assignment: Write EXACTLY ${batchTotal} connected chapters (Chapters ${batchStart} through ${batchEnd} of a ${chapterCount}-chapter series):
1. ${batchStart === 1 ? 'CHAPTER 1 IS THE MAIN STORY CONTENT: Hook readers immediately, introduce core characters, setting, and central conflict, ending on a cliffhanger leading into Chapter 2.' : `CHAPTERS ${batchStart}..${batchEnd}: Continue DIRECTLY from Chapter ${batchStart - 1} with fresh escalating events, vivid dialogue, and zero repetition.`}
2. ${batchEnd === chapterCount ? `Chapter ${batchEnd} brings the full narrative arc to its emotional climax and satisfying resolution.` : `Chapter ${batchEnd} ends with an engaging hook leading seamlessly into Chapter ${batchEnd + 1}.`}
3. STRICT WORD COUNT & SERIALIZED WEB-NOVEL LINE-BREAK CADENCE: EVERY SINGLE CHAPTER must be around 500 words (460–580 words PER CHAPTER), broken into 24–38 airy, scannable paragraphs in the "paragraphs" array.
4. AUTOMATIC LINE-BREAK RULES (MANDATORY):
   - EVERY spoken dialogue line ("...") MUST be its OWN standalone item in "paragraphs" (keeping only its immediate speaker tag like: "He knew," she whispered.). NEVER bundle dialogue inside a narrative paragraph.
   - EVERY short dramatic beat, reaction, pause, gaze, or emotional reveal MUST stand alone as a punchy 1-sentence paragraph (3–12 words).
   - Descriptive narrative paragraphs stay crisp at 1–2 short sentences max (~10–28 words, 1–3 lines). NEVER write dense 4+ line walls of text.
5. UNIQUE OVERALL STORY TITLE (MANDATORY): Field "title" MUST be a brand-new, gripping, complete overall story headline tailored specifically to THIS story's characters, conflict, and twist (8–16 words, under 110 characters, natural Title Case, zero emojis, zero #hashtags, never starting with "Chapter 1"). NEVER use generic titles like "A Story Worth Remembering" or copy Chapter 1's heading.
6. DISTINCT PER-CHAPTER HEADINGS (MANDATORY): Every item in "chapters" MUST have its OWN unique scene-specific "heading" formatted strictly as "Chapter {N}: {Unique 2–6 word scene title for THAT chapter}". NEVER reuse Chapter 1's heading across Chapters 2..${chapterCount}, NEVER copy the overall Story Title into every chapter heading, and NEVER repeat any previous chapter's heading.
7. Set chapterNumber in JSON cleanly from ${batchStart} to ${batchEnd}. Style: ${styleGuide}. POV: ${povInstruction}.${shortVideoFidelityInstruction}`;

  let usedGemini = false;
  let usedModel = STORY_AI_MODEL;
  let warning = '';
  let generatedTitle = isContinuationBatch ? sourceTitle : '';
  let generatedSlug = isContinuationBatch ? params.existingSlug || slugifyStory(generatedTitle) : '';
  let generatedExcerpt = '';
  let generatedTags: string[] = [];
  let generatedVideoPlotSummary = (params.videoPlotSummary || '').trim();
  let chapters: StoryChapterPayload[] = [];

  const storyResponseSchema = {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description:
          'A unique, gripping, complete OVERALL story headline (8-16 words) tailored specifically to this story plot, characters, and twist. Never generic, never starting with Chapter 1.',
      },
      slug: {
        type: 'string',
        description: 'URL-friendly lowercase hyphenated slug matching the unique story title.',
      },
      excerpt: { type: 'string' },
      videoPlotSummary: { type: 'string' },
      tags: {
        type: 'array',
        items: { type: 'string' },
      },
      chapters: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            chapterNumber: { type: 'integer' },
            heading: {
              type: 'string',
              description:
                'Distinct heading specific ONLY to this chapter: "Chapter N: <unique scene title>" (or "Chương N: <tên cảnh riêng>"). Must NEVER repeat Chapter 1 or any other chapter heading.',
            },
            summary: { type: 'string' },
            paragraphs: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['chapterNumber', 'heading', 'paragraphs'],
        },
      },
    },
    required: ['title', 'slug', 'excerpt', 'tags', 'chapters'],
  };

  const applyParsedStoryJson = (rawJson: string) => {
    const parsed = JSON.parse(rawJson);
    if (parsed.videoPlotSummary && typeof parsed.videoPlotSummary === 'string') {
      generatedVideoPlotSummary = parsed.videoPlotSummary.trim();
    }
    if (!isContinuationBatch) {
      const candidateTitle = sanitizeStoryTitle(String(parsed.title || ''), 155);
      if (candidateTitle && !isGenericOrWeakStoryTitle(candidateTitle)) {
        generatedTitle = candidateTitle;
      } else {
        const firstChapterText = Array.isArray(parsed.chapters?.[0]?.paragraphs)
          ? parsed.chapters[0].paragraphs.slice(0, 6).join(' ')
          : '';
        generatedTitle = deriveFallbackStoryTitle({
          plotSummary: generatedVideoPlotSummary,
          sourceText: firstChapterText || sourceText,
          videoTitle: shortVideoContext?.title,
          topic: params.topic,
          language,
        });
      }
      generatedSlug =
        slugifyStory(generatedTitle) ||
        slugifyStory(String(parsed.slug || '')) ||
        `story-${Date.now()}`;
    } else if (!generatedSlug) {
      generatedSlug =
        params.existingSlug ||
        slugifyStory(generatedTitle) ||
        slugifyStory(String(parsed.slug || '')) ||
        `story-${Date.now()}`;
    }
    if (parsed.excerpt) generatedExcerpt = String(parsed.excerpt).trim();
    if (Array.isArray(parsed.tags)) {
      generatedTags = parsed.tags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 8);
    }
    if (Array.isArray(parsed.chapters) && parsed.chapters.length > 0) {
      const baseSlug = generatedSlug || slugifyStory(generatedTitle) || `story-${Date.now()}`;
      const rawChapters = parsed.chapters.slice(0, batchTotal).map((ch: any, idx: number) => {
        const chNum = batchStart + idx;
        const isMain = chNum === 1;
        const heading = String(ch.heading || '').trim();
        const paras = Array.isArray(ch.paragraphs)
          ? ch.paragraphs.map((p: any) => String(p).trim()).filter(Boolean)
          : [];
        const contentHtml = buildSingleChapterHtml({
          heading,
          paragraphs: paras,
          sharedCoverImageUrl: singleCoverUrl,
          storyTitle: generatedTitle,
        });
        return {
          chapterNumber: chNum,
          heading,
          slug: isMain ? baseSlug : `${baseSlug}-chuong-${chNum}`,
          contentHtml,
          excerpt: String(ch.summary || paras[0] || generatedTitle).slice(0, 160),
          wordCount: countWords(contentHtml),
          isMainContent: isMain,
        };
      });

      // Deduplicate against ALL previously generated chapters (especially Chapter 1!) AND the overall Story Title
      const priorStubs = priorHeadingsList.map((heading, idx) => ({
        chapterNumber: idx + 1,
        heading,
        contentHtml: '',
        isStub: true,
      }));
      const combinedNormalized = normalizeAndDeduplicateChapterHeadings(
        [...priorStubs, ...rawChapters.map((c) => ({ ...c, isStub: false }))],
        { storyTitle: generatedTitle, language }
      );
      const dedupedNew = combinedNormalized.filter((item: any) => !item.isStub);
      chapters = rawChapters.map((c, idx) => ({
        ...c,
        heading: dedupedNew[idx]?.heading || c.heading,
      }));
      usedGemini = true;
    }
  };

  const baseWriteDirective = `${
    !isContinuationBatch
      ? `First invent a completely original, compelling, story-specific overall "title" (8-16 words, zero emojis/hashtags, never generic, never starting with Chapter 1) tailored uniquely to THIS story's characters and twist, and set "slug" to match it. Then write`
      : 'Write'
  } ${batchTotal} tightly linked chapters numbered strictly from Chapter ${batchStart} to Chapter ${batchEnd} (out of ${chapterCount} total chapters) in ${
    language === 'vi' ? 'Vietnamese' : 'English'
  }. Give EVERY chapter its OWN distinct scene-specific "heading" (NEVER duplicate Chapter 1's heading across other chapters). EACH chapter MUST be ~500 words divided into 24-38 airy serialized-novel paragraphs: every dialogue quote on its own paragraph, every dramatic reaction/pause on its own 1-sentence line, and narrative paragraphs strictly 1-2 short sentences max (~10-28 words). Return strictly valid JSON matching the schema.`;

  if (!ai) {
    throw createHttpError(
      'Chưa cấu hình GEMINI_API_KEY trên máy chủ nên AI không thể viết truyện. Vui lòng thiết lập API key trong Settings > Secrets.',
      503
    );
  }

  const shouldAttachVideoMedia = Boolean(
    isShortVideoMode && parsedShortVideo && (!isContinuationBatch || !generatedVideoPlotSummary)
  );

  let interactionVideoBlock: Record<string, any> | null = null;
  let tiktokVideoStreamUnavailable = false;

  if (shouldAttachVideoMedia && parsedShortVideo) {
    if (parsedShortVideo.platform === 'youtube') {
      interactionVideoBlock = {
        type: 'video',
        uri: parsedShortVideo.canonicalWatchUrl,
        mime_type: 'video/mp4',
      };
    } else if (parsedShortVideo.platform === 'tiktok') {
      const downloaded =
        shortVideoContext?.downloadedMp4 ||
        (shortVideoContext?.videoDownloadUrl
          ? await downloadTikTokVideoBytesForGemini(shortVideoContext.videoDownloadUrl)
          : null);
      if (downloaded) {
        interactionVideoBlock = {
          type: 'video',
          mime_type: downloaded.mimeType,
          data: downloaded.base64,
        };
      } else {
        tiktokVideoStreamUnavailable = true;
      }
    }
  }

  if (tiktokVideoStreamUnavailable) {
    const hasUsableTikTokText = Boolean(
      (shortVideoContext?.title && !isGenericOrWeakStoryTitle(shortVideoContext.title)) ||
        (shortVideoContext?.description && shortVideoContext.description.length >= 15) ||
        params.topic.trim().length >= 10
    );
    if (!hasUsableTikTokText) {
      throw createHttpError(
        'Không thể tải luồng video TikTok này (video có thể đang để riêng tư, bị xóa hoặc giới hạn khu vực). Vui lòng kiểm tra lại link TikTok công khai hoặc nhập thêm ghi chú ngắn.',
        422
      );
    }
  }

  const primaryInput = interactionVideoBlock
    ? [
        interactionVideoBlock,
        {
          type: 'text',
          text: `${promptInputText}\n\nWatch and listen to the attached ${platformLabelEn} video from start to finish, summarize its real plot in "videoPlotSummary", and ${baseWriteDirective}`,
        },
      ]
    : `${promptInputText}\n\n${baseWriteDirective}`;

  try {
    const result = await runGeminiJsonInteraction(ai, {
      input: primaryInput,
      systemInstruction,
      schema: storyResponseSchema,
    });
    usedModel = result.model;
    applyParsedStoryJson(result.text);

    if (usedGemini && tiktokVideoStreamUnavailable) {
      warning =
        'Không tải được trực tiếp luồng MP4 của video TikTok này — AI đã viết truyện dựa trên mô tả/tiêu đề video và ghi chú của bạn.';
    }
  } catch (err: any) {
    if (typeof err?.statusCode === 'number') {
      throw err;
    }
    if (isFatalGeminiBillingOrAuthError(err)) {
      throw classifyGeminiApiError(err);
    }

    // If direct video attachment failed (e.g. unsupported URL/region restriction), retry once using REAL video metadata/user notes
    if (interactionVideoBlock) {
      const hasUsableTextMetadata = Boolean(
        (shortVideoContext?.title && !isGenericOrWeakStoryTitle(shortVideoContext.title)) ||
          (shortVideoContext?.description &&
            shortVideoContext.description.length >= 15 &&
            !isBoilerplateStoryText(shortVideoContext.description)) ||
          params.topic.trim().length >= 10
      );

      if (hasUsableTextMetadata) {
        try {
          const textRetry = await runGeminiJsonInteraction(ai, {
            input: `${promptInputText}\n\nBased faithfully on the ${platformLabelEn} video title, creator, description, and user notes above, fill "videoPlotSummary" and ${baseWriteDirective}`,
            systemInstruction,
            schema: storyResponseSchema,
          });
          usedModel = textRetry.model;
          applyParsedStoryJson(textRetry.text);
          warning = `Video ${platformLabelVi} này không cho phép đọc luồng hình ảnh trực tiếp — AI đã tự động viết trọn bộ truyện dựa trên tiêu đề và mô tả thực của video.`;
        } catch (retryErr: any) {
          throw classifyGeminiApiError(retryErr);
        }
      } else {
        throw createHttpError(
          `Không thể đọc nội dung video ${platformLabelVi} này (video có thể đã bị xóa, để riêng tư hoặc giới hạn độ tuổi). Vui lòng dùng link video công khai khác hoặc nhập tóm tắt nội dung vào ô Ghi chú.`,
          422
        );
      }
    } else {
      throw classifyGeminiApiError(err);
    }
  }

  if (chapters.length === 0) {
    throw createHttpError(
      'AI chưa trả về được nội dung các chương hợp lệ. Vui lòng thử bấm viết lại.',
      502
    );
  }

  // Final guarantee: never return a generic/blank title
  if (!generatedTitle || isGenericOrWeakStoryTitle(generatedTitle)) {
    generatedTitle = deriveFallbackStoryTitle({
      plotSummary: generatedVideoPlotSummary,
      sourceText: chapters[0]?.contentHtml || sourceText,
      videoTitle: shortVideoContext?.title,
      topic: params.topic,
      language,
    });
    generatedSlug = slugifyStory(generatedTitle) || `story-${Date.now()}`;
  }

  const totalWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
  const readingMinutes = Math.max(1, Math.round(totalWords / 200));

  return {
    ok: true,
    usedGemini,
    model: usedModel,
    ...(warning ? { warning } : {}),
    title: generatedTitle,
    slug: generatedSlug || slugifyStory(generatedTitle) || `story-${Date.now()}`,
    excerpt: generatedExcerpt || chapters[0]?.excerpt || generatedTitle,
    tags: generatedTags,
    content: chapters[0]?.contentHtml || '',
    chapters,
    wordCount: totalWords,
    chapterCount: chapters.length,
    readingMinutes,
    featuredImageUrl: singleCoverUrl,
    images: singleCoverList,
    sourceUrl: (parsedShortVideo?.canonicalUrl || cleanSourceUrl) || undefined,
    ...(generatedVideoPlotSummary ? { videoPlotSummary: generatedVideoPlotSummary } : {}),
    ...(parsedShortVideo
      ? {
          shortVideoMeta: {
            platform: parsedShortVideo.platform,
            videoId: shortVideoContext?.videoId || parsedShortVideo.videoId,
            isShorts:
              parsedShortVideo.platform === 'tiktok' ? true : parsedShortVideo.isShorts,
            title: shortVideoContext?.title || sourceTitle || generatedTitle,
            authorName: shortVideoContext?.authorName || '',
            authorHandle: shortVideoContext?.authorHandle || undefined,
            durationSeconds: shortVideoContext?.durationSeconds,
            thumbnailUrl:
              shortVideoContext?.pickedFrameUrl ||
              shortVideoContext?.bestThumbnailUrl ||
              (parsedShortVideo.platform === 'youtube' ? parsedShortVideo.thumbnailUrl : ''),
            pickedFrameUrl: shortVideoContext?.pickedFrameUrl || singleCoverUrl || '',
            videoFrames: shortVideoContext?.videoFrames || [],
            canonicalUrl: shortVideoContext?.canonicalUrl || parsedShortVideo.canonicalUrl,
          },
        }
      : {}),
    ...(parsedShortVideo && parsedShortVideo.platform === 'youtube'
      ? {
          youtubeMeta: {
            videoId: parsedShortVideo.videoId,
            isShorts: parsedShortVideo.isShorts,
            title: shortVideoContext?.title || sourceTitle || generatedTitle,
            authorName: shortVideoContext?.authorName || '',
            thumbnailUrl: shortVideoContext?.bestThumbnailUrl || parsedShortVideo.thumbnailUrl,
            canonicalWatchUrl: parsedShortVideo.canonicalWatchUrl,
            canonicalShortsUrl: parsedShortVideo.canonicalShortsUrl,
          },
        }
      : {}),
  };
}

export async function generateStoryTitleWithAi(params: {
  content?: string;
  chapters?: { chapterNumber?: number; heading?: string; contentHtml: string }[];
  topic?: string;
  videoPlotSummary?: string;
  videoTitle?: string;
  currentTitle?: string;
  language?: 'en' | 'vi';
  storyStyle?: StoryStyleKey;
}): Promise<{
  ok: boolean;
  usedGemini: boolean;
  warning?: string;
  title: string;
  slug: string;
  summary: string;
  excerpt: string;
  chapterHeadings?: { chapterNumber: number; heading: string }[];
}> {
  const language: 'en' | 'vi' = params.language === 'vi' ? 'vi' : 'en';
  const storyStyle: StoryStyleKey = params.storyStyle || 'emotional_drama';
  const inputChapters = Array.isArray(params.chapters) ? params.chapters : [];
  const storyDigest =
    inputChapters.length > 0
      ? buildFullStoryDigestForSummary(inputChapters, 5200)
      : buildFullStoryDigestForSummary(params.content || '', 5200);
  const plotSummary = String(params.videoPlotSummary || '').trim().slice(0, 2000);
  const topic = String(params.topic || '').trim().slice(0, 1500);
  const videoTitle = String(params.videoTitle || '').trim().slice(0, 300);
  const currentTitle = String(params.currentTitle || '').trim();

  if (!storyDigest && !plotSummary && !topic && !videoTitle) {
    throw createHttpError(
      'Cần có nội dung truyện, cốt truyện hoặc link video để AI tóm tắt và đặt tiêu đề riêng cho câu chuyện.',
      400
    );
  }

  if (
    storyDigest &&
    isBoilerplateStoryText(storyDigest) &&
    !plotSummary &&
    !topic
  ) {
    throw createHttpError(
      'Nội dung hiện tại đang là văn mẫu cũ (lỗi tạo truyện trước đó), chưa phải truyện thật nên không thể đặt tiêu đề chuẩn. Hãy xóa bản nháp này và tạo truyện mới.',
      422
    );
  }

  const ai = createFreeGeminiClient();
  let usedGemini = false;
  let warning = '';
  let finalTitle = '';
  let finalSummary = '';
  let aiChapterHeadings: { chapterNumber: number; heading: string }[] = [];

  if (ai) {
    const styleGuide = STORY_STYLE_DESCRIPTIONS[storyStyle][language];
    const promptLines = [
      plotSummary ? `Verified Video / Story Plot:\n${plotSummary}` : '',
      topic ? `User Premise / Notes:\n${topic}` : '',
      videoTitle && !isGenericOrWeakStoryTitle(videoTitle)
        ? `Raw Source Caption (DO NOT copy verbatim or keep cut-off words):\n${videoTitle}`
        : '',
      storyDigest ? `Completed Story Digest (Opening, Middle & Ending):\n${storyDigest}` : '',
      currentTitle && !isGenericOrWeakStoryTitle(currentTitle)
        ? `Previous Title (generate a FRESH, distinct, even stronger complete headline — do NOT repeat this):\n${currentTitle}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const chapterListCount = inputChapters.length;
    const systemInstruction =
      language === 'vi'
        ? `Bạn là tổng biên tập truyện dài kỳ chuyên nghiệp cho https://movieshd4k.com/.
Truyện đã viết xong. Hãy đọc toàn bộ mạch truyện (mở đầu, cao trào, kết thúc) và thực hiện ĐỒNG THỜI các việc sau:
1. "summary": Viết đoạn TÓM TẮT CÂU CHUYỆN thật cuốn hút trong 2–3 câu hoàn chỉnh (45–85 từ), nêu rõ nhân vật chính, biến cố lớn nhất và nút thắt cảm xúc khiến người đọc muốn bấm đọc ngay.
2. "title": Từ chính đoạn tóm tắt đó, đặt ĐÚNG 1 TIÊU ĐỀ TỔNG TRUYỆN hoàn chỉnh, độc nhất và trọn nghĩa (8–16 từ, dưới 105 ký tự, tự nhiên, không emoji, không #hashtag, KHÔNG bắt đầu bằng "Chương 1", TUYỆT ĐỐI không kết thúc lửng bằng giới từ/từ nối). TUYỆT ĐỐI KHÔNG dùng tiêu đề chung chung hay lấy tên Chương 1 làm tiêu đề tổng truyện.
${
  chapterListCount > 0
    ? `3. "chapterHeadings": Trả về danh sách ĐÚNG ${chapterListCount} mục tương ứng từng chương (chapterNumber từ 1 đến ${chapterListCount}), mỗi chương có 1 tên chương ĐỘC LẬP theo mẫu "Chương N: <tên cảnh riêng 3–6 từ>". TUYỆT ĐỐI KHÔNG lặp lại tên Chương 1 cho các chương 2..${chapterListCount} và KHÔNG copy tiêu đề tổng truyện.`
    : ''
}
Phong cách: ${styleGuide}.`
        : `You are the chief serialized-fiction editor for https://movieshd4k.com/.
The story is now complete. Read the entire finished story arc (opening, conflict, climax, resolution) and do these tasks together:
1. "summary": Write a crisp, gripping 2–3 sentence STORY SUMMARY (45–80 words) capturing the protagonist, central betrayal/conflict, and emotional turning point that hooks readers immediately.
2. "title": Directly from that completed story and summary, craft ONE brand-new, complete, self-contained OVERALL STORY HEADLINE (8–16 words, under 110 characters, natural Title Case, zero emojis, zero #hashtags, NEVER starting with "Chapter 1"). It MUST be grammatically COMPLETE — NEVER trailing off on a preposition/article, NEVER generic like "A Story Worth Remembering", and NEVER copied from Chapter 1's heading.
${
  chapterListCount > 0
    ? `3. "chapterHeadings": Return EXACTLY ${chapterListCount} items (chapterNumber 1..${chapterListCount}), each with its OWN distinct scene heading formatted "Chapter N: <unique 2–6 word scene title>". NEVER repeat Chapter 1's title across Chapters 2..${chapterListCount} and NEVER copy the overall story title.`
    : ''
}
Style: ${styleGuide}.`;

    const responseSchema: Record<string, any> = {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description:
            'A compelling 2-3 sentence summary (45-80 words) of the completed story capturing main characters, conflict, and hook.',
        },
        title: {
          type: 'string',
          description:
            'A unique, gripping, grammatically COMPLETE overall story headline (8-16 words, under 110 chars) derived from the summary. Never starts with Chapter 1, never generic.',
        },
        slug: {
          type: 'string',
          description: 'Lowercase URL slug matching the final title.',
        },
        ...(chapterListCount > 0
          ? {
              chapterHeadings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    chapterNumber: { type: 'integer' },
                    heading: { type: 'string' },
                  },
                  required: ['chapterNumber', 'heading'],
                },
              },
            }
          : {}),
      },
      required: ['summary', 'title', 'slug'],
    };

    try {
      const result = await runGeminiJsonInteraction(ai, {
        input: `${promptLines}\n\nFirst write the 2-3 sentence "summary" of the completed story, then craft the complete, gripping overall "title", matching "slug"${
          chapterListCount > 0 ? ', and distinct per-chapter "chapterHeadings"' : ''
        } in ${language === 'vi' ? 'Vietnamese' : 'English'}. Return strictly valid JSON.`,
        systemInstruction,
        schema: responseSchema,
      });

      const parsed = JSON.parse(result.text);
      const cleanedSummary = String(parsed.summary || '').replace(/\s+/g, ' ').trim();
      const cleanedTitle = sanitizeStoryTitle(String(parsed.title || ''), 155);
      if (cleanedSummary.length >= 25 && !isBoilerplateStoryText(cleanedSummary)) {
        finalSummary = cleanedSummary;
      }
      if (cleanedTitle && !isGenericOrWeakStoryTitle(cleanedTitle)) {
        finalTitle = cleanedTitle;
        usedGemini = true;
      }
      if (Array.isArray(parsed.chapterHeadings)) {
        aiChapterHeadings = parsed.chapterHeadings
          .map((item: any, idx: number) => ({
            chapterNumber: Math.max(1, Number(item?.chapterNumber || idx + 1)),
            heading: String(item?.heading || '').trim(),
          }))
          .filter((item: any) => Boolean(item.heading));
      }
    } catch (err: any) {
      const classified = classifyGeminiApiError(err);
      warning = classified.message;
    }
  } else {
    warning = 'Chưa cấu hình GEMINI_API_KEY — đang rút trích tiêu đề & tóm tắt trực tiếp từ nội dung truyện.';
  }

  if (!finalSummary) {
    finalSummary = deriveFallbackStorySummary({
      plotSummary,
      sourceText: storyDigest,
      topic,
      language,
    });
  }

  if (!finalTitle || isGenericOrWeakStoryTitle(finalTitle)) {
    finalTitle = deriveFallbackStoryTitle({
      plotSummary: finalSummary || plotSummary,
      sourceText: storyDigest,
      videoTitle,
      topic,
      language,
    });
  }

  let normalizedChapterHeadings: { chapterNumber: number; heading: string }[] | undefined;
  if (inputChapters.length > 0) {
    const aiMap = new Map(aiChapterHeadings.map((h) => [h.chapterNumber, h.heading]));
    const merged = inputChapters.map((ch, idx) => {
      const num = Math.max(1, Number(ch.chapterNumber || idx + 1));
      return {
        chapterNumber: num,
        heading: aiMap.get(num) || String(ch.heading || '').trim(),
        contentHtml: ch.contentHtml,
      };
    });
    normalizedChapterHeadings = normalizeAndDeduplicateChapterHeadings(merged, {
      storyTitle: finalTitle,
      language,
    }).map((ch) => ({
      chapterNumber: ch.chapterNumber,
      heading: ch.heading,
    }));
  }

  const finalSlug = slugifyStory(finalTitle) || `story-${Date.now()}`;
  return {
    ok: true,
    usedGemini,
    ...(warning ? { warning } : {}),
    title: finalTitle,
    slug: finalSlug,
    summary: finalSummary || finalTitle,
    excerpt: finalSummary || finalTitle,
    ...(normalizedChapterHeadings ? { chapterHeadings: normalizedChapterHeadings } : {}),
  };
}

function extractHiddenInputValue(html: string, fieldName: string): string {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m1 = html.match(new RegExp(`name=["']${escaped}["'][^>]*value=["']([^"']*)["']`, 'i'));
  if (m1 && m1[1] !== undefined) return m1[1];
  const m2 = html.match(new RegExp(`value=["']([^"']*)["'][^>]*name=["']${escaped}["']`, 'i'));
  return m2 && m2[1] !== undefined ? m2[1] : '';
}

export async function publishLinkedNpChapterOnMoviesHd4k(params: {
  chapterPostId?: number;
  storyId: number;
  chapterNumber: number;
  storyTitle: string;
  chapterHeading: string;
  language?: 'en' | 'vi';
  slug?: string;
  contentHtml: string;
  excerpt?: string;
  status?: 'publish' | 'draft' | 'pending';
  featuredMediaId?: number;
  featuredImageUrl?: string;
  employeeCode?: string;
}): Promise<{
  ok: boolean;
  chapterNumber: number;
  postId: number;
  title: string;
  link: string;
  trackingLink: string;
  status: string;
}> {
  let session = await getMoviesHd4kSession(false);

  const openEditorUrl = params.chapterPostId
    ? `${DEFAULT_MOVIES_SITE}/wp-admin/post.php?post=${params.chapterPostId}&action=edit`
    : `${DEFAULT_MOVIES_SITE}/wp-admin/post-new.php?post_type=np_chapter`;

  let editorRes = await fetch(openEditorUrl, {
    headers: {
      Cookie: session.cookieHeader,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
    },
  });

  if (editorRes.url.includes('nghean3737') || editorRes.url.includes('wp-login')) {
    session = await getMoviesHd4kSession(true);
    editorRes = await fetch(openEditorUrl, {
      headers: { Cookie: session.cookieHeader },
    });
  }

  const editorHtml = await editorRes.text();
  const postId = extractHiddenInputValue(editorHtml, 'post_ID') || String(params.chapterPostId || '');
  const wpNonce = extractHiddenInputValue(editorHtml, '_wpnonce');
  const npChapterNonce = extractHiddenInputValue(editorHtml, 'np_chapter_nonce');
  const userId = extractHiddenInputValue(editorHtml, 'user_ID') || '1';
  const originalStatus = extractHiddenInputValue(editorHtml, 'original_post_status') || 'auto-draft';

  if (!postId || !wpNonce) {
    throw new Error(`Không mở được trình tạo chương (np_chapter) trên ${DEFAULT_MOVIES_SITE}.`);
  }

  const inferredLang: 'en' | 'vi' =
    params.language === 'vi' || /chương\s*\d+/i.test(params.chapterHeading || '') ? 'vi' : 'en';
  const chapterFullTitle = buildDistinctChapterWpTitle({
    chapterNumber: params.chapterNumber,
    chapterHeading: params.chapterHeading,
    storyTitle: params.storyTitle,
    language: inferredLang,
  });

  const wpStatus = params.status === 'draft' ? 'draft' : 'publish';
  const form = new URLSearchParams({
    _wpnonce: wpNonce,
    _wp_http_referer: params.chapterPostId
      ? `/wp-admin/post.php?post=${postId}&action=edit`
      : '/wp-admin/post-new.php?post_type=np_chapter',
    user_ID: userId,
    action: 'editpost',
    originalaction: 'editpost',
    post_author: userId,
    post_type: 'np_chapter',
    original_post_status: originalStatus,
    post_ID: postId,
    post_title: chapterFullTitle,
    post_name: params.slug ? slugifyStory(params.slug) : slugifyStory(`${params.storyTitle}-chuong-${params.chapterNumber}`),
    content: params.contentHtml,
    excerpt: params.excerpt || '',
    post_status: wpStatus,
    ...(wpStatus === 'publish' ? { publish: 'Đăng' } : { save: 'Lưu nháp' }),
    ...(npChapterNonce ? { np_chapter_nonce: npChapterNonce } : {}),
    np_story_id: String(params.storyId),
    np_chapter_number: String(params.chapterNumber),
    _thumbnail_id: params.featuredMediaId && params.featuredMediaId > 0 ? String(params.featuredMediaId) : '-1',
  });

  const saveRes = await fetch(`${DEFAULT_MOVIES_SITE}/wp-admin/post.php`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: session.cookieHeader,
      Origin: DEFAULT_MOVIES_SITE,
      Referer: openEditorUrl,
    },
    body: form.toString(),
    redirect: 'manual',
  });

  if (saveRes.status >= 400) {
    const errTxt = await saveRes.text().catch(() => '');
    throw new Error(`Không lưu được Chương ${params.chapterNumber} (${saveRes.status}): ${errTxt.slice(0, 160)}`);
  }

  let chapterLink = `${DEFAULT_MOVIES_SITE}/?post_type=np_chapter&p=${postId}`;
  try {
    const verifyRes = await fetch(
      `${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/np_chapter/${postId}?context=edit`,
      {
        headers: {
          Cookie: session.cookieHeader,
          'X-WP-Nonce': session.restNonce,
          Accept: 'application/json',
        },
      }
    );
    if (verifyRes.ok) {
      const chJson = (await verifyRes.json()) as any;
      if (chJson?.link) chapterLink = String(chJson.link);
    }
  } catch {}

  const empCode = (params.employeeCode || '').trim().toUpperCase();
  const trackingLink = empCode
    ? `${chapterLink}${chapterLink.includes('?') ? '&' : '?'}${empCode}`
    : chapterLink;

  return {
    ok: true,
    chapterNumber: params.chapterNumber,
    postId: Number(postId),
    title: chapterFullTitle,
    link: chapterLink,
    trackingLink,
    status: wpStatus,
  };
}

export function buildChapterNavigationFooterHtml(params: {
  currentChapterNumber: number;
  language: 'en' | 'vi';
  chapters: { chapterNumber: number; heading: string; link: string; isMainContent?: boolean }[];
}): string {
  const isVi = params.language === 'vi';
  const sorted = [...params.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
  const idx = sorted.findIndex((c) => c.chapterNumber === params.currentChapterNumber);
  const prev = idx > 0 ? sorted[idx - 1] : null;
  const next = idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : null;
  const mainCh = sorted[0];

  const navButtons: string[] = [];
  if (prev) {
    navButtons.push(
      `<a href="${escapeHtml(prev.link)}" style="display:inline-block;padding:8px 14px;background:#f1f5f9;color:#0f172a;border-radius:6px;text-decoration:none;font-weight:600;">← ${
        isVi ? `Chương ${prev.chapterNumber}` : `Chapter ${prev.chapterNumber}`
      }</a>`
    );
  }
  if (mainCh && params.currentChapterNumber !== mainCh.chapterNumber) {
    navButtons.push(
      `<a href="${escapeHtml(mainCh.link)}" style="display:inline-block;padding:8px 14px;background:#e0e7ff;color:#312e81;border-radius:6px;text-decoration:none;font-weight:700;">📖 ${
        isVi ? 'Chương 1 (Nội dung chính)' : 'Chapter 1 (Main Story)'
      }</a>`
    );
  }
  if (next) {
    navButtons.push(
      `<a href="${escapeHtml(next.link)}" style="display:inline-block;padding:8px 16px;background:#4f46e5;color:#ffffff;border-radius:6px;text-decoration:none;font-weight:700;">${
        isVi ? `Đọc tiếp Chương ${next.chapterNumber}` : `Next: Chapter ${next.chapterNumber}`
      } →</a>`
    );
  }

  const tocItems = sorted
    .map((c) => {
      const label = escapeHtml(c.heading);
      if (c.chapterNumber === params.currentChapterNumber) {
        return `<li><strong>${label} (${isVi ? 'Đang đọc' : 'Reading'})</strong></li>`;
      }
      return `<li><a href="${escapeHtml(c.link)}">${label}</a></li>`;
    })
    .join('\n');

  return `<hr class="wp-block-separator" />
<div class="story-chapter-navigation" style="margin:24px 0;padding:18px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;">
  <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:14px;">
    ${navButtons.join('\n    ')}
  </div>
  <div style="font-weight:700;margin-bottom:8px;color:#1e293b;">
    ${isVi ? 'Danh sách các chương liên kết:' : 'Connected Story Chapters:'}
  </div>
  <ul style="margin:0;padding-left:20px;line-height:1.8;">
    ${tocItems}
  </ul>
</div>`;
}

export async function linkChaptersContentOnMoviesHd4k(params: {
  postType: 'posts' | 'np_story';
  language?: 'en' | 'vi';
  featuredMediaId?: number;
  chapters: {
    chapterNumber: number;
    postId: number;
    heading: string;
    link: string;
    baseContentHtml: string;
    isMainContent?: boolean;
  }[];
  allChapters?: {
    chapterNumber: number;
    heading: string;
    link: string;
    isMainContent?: boolean;
  }[];
}): Promise<{ ok: boolean; updatedCount: number }> {
  const session = await getMoviesHd4kSession(false);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Cookie: session.cookieHeader,
    'X-WP-Nonce': session.restNonce,
  };
  const lang = params.language === 'vi' ? 'vi' : 'en';
  const tocChapters =
    Array.isArray(params.allChapters) && params.allChapters.length > 0
      ? params.allChapters
      : params.chapters;

  let updatedCount = 0;
  for (let i = 0; i < params.chapters.length; i += 5) {
    const chunk = params.chapters.slice(i, i + 5);
    const results = await Promise.all(
      chunk.map(async (ch) => {
        const cleanBase = ch.baseContentHtml.replace(
          /<hr class="wp-block-separator" \/>\s*<div class="story-chapter-navigation"[\s\S]*$/i,
          ''
        );
        const navFooter = buildChapterNavigationFooterHtml({
          currentChapterNumber: ch.chapterNumber,
          language: lang,
          chapters: tocChapters,
        });
        const fullContent = `${cleanBase.trim()}\n\n${navFooter}`;
        const collection =
          params.postType === 'posts'
            ? 'posts'
            : ch.isMainContent || ch.chapterNumber === 1
            ? 'np_story'
            : 'np_chapter';

        const bodyPayload: Record<string, any> = {
          content: fullContent,
        };
        if (params.featuredMediaId && params.featuredMediaId > 0) {
          bodyPayload.featured_media = params.featuredMediaId;
        }

        const r = await fetch(`${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/${collection}/${ch.postId}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(bodyPayload),
        });
        return r.ok;
      })
    );
    updatedCount += results.filter(Boolean).length;
  }

  return {
    ok: true,
    updatedCount,
  };
}

export async function publishStoryToMoviesHd4k(params: {
  postId?: number;
  postType?: 'posts' | 'np_story';
  title: string;
  content: string;
  excerpt?: string;
  slug?: string;
  status?: 'publish' | 'draft' | 'pending';
  categories?: number[];
  genres?: number[];
  tags?: string[];
  employeeCode?: string;
  featuredMediaId?: number;
  featuredImageBase64?: string;
  featuredImageUrl?: string;
  featuredImageAlt?: string;
  targetMode?: 'default_wp' | 'custom_wp' | 'webhook';
  customWpUrl?: string;
  customWpUser?: string;
  customWpAppPassword?: string;
  webhookUrl?: string;
  webhookSecret?: string;
}): Promise<{
  ok: boolean;
  postId?: number;
  featuredMediaId?: number;
  featuredImageUrl?: string;
  postType?: 'posts' | 'np_story';
  link?: string;
  trackingLink?: string;
  status?: string;
  message: string;
}> {
  if (!params.title?.trim()) {
    throw new Error('Tiêu đề truyện không được để trống');
  }
  if (!params.content?.trim()) {
    throw new Error('Nội dung truyện không được để trống');
  }

  if (params.targetMode === 'webhook' && params.webhookUrl?.trim()) {
    const res = await fetch(params.webhookUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.webhookSecret?.trim()
          ? { 'X-Webhook-Secret': params.webhookSecret.trim() }
          : {}),
      },
      body: JSON.stringify({
        site: DEFAULT_MOVIES_SITE,
        type: 'story',
        title: params.title.trim(),
        slug: params.slug || slugifyStory(params.title),
        content: params.content,
        excerpt: params.excerpt || '',
        status: params.status || 'publish',
        categories: params.categories || [12],
        tags: params.tags || [],
        employeeCode: params.employeeCode || '',
        featuredImageUrl: params.featuredImageUrl || '',
      }),
    });
    const txt = await res.text();
    if (!res.ok) {
      throw new Error(`Webhook trả về lỗi (${res.status}): ${txt.slice(0, 200)}`);
    }
    return {
      ok: true,
      status: params.status || 'publish',
      link: params.webhookUrl.trim(),
      message: 'Đã đẩy truyện sang Webhook thành công!',
    };
  }

  const useCustomBasic =
    params.targetMode === 'custom_wp' &&
    Boolean(params.customWpUrl?.trim()) &&
    Boolean(params.customWpUser?.trim()) &&
    Boolean(params.customWpAppPassword?.trim());

  const targetSite = useCustomBasic
    ? params.customWpUrl!.trim().replace(/\/+$/, '')
    : DEFAULT_MOVIES_SITE;

  let finalFeaturedMediaId = Number(params.featuredMediaId || 0);
  let finalFeaturedImageUrl = params.featuredImageUrl || '';
  if (finalFeaturedMediaId <= 0 && (params.featuredImageBase64 || params.featuredImageUrl)) {
    try {
      const uploaded = await uploadMediaToMoviesHd4k({
        base64Data: params.featuredImageBase64,
        imageUrl: params.featuredImageUrl,
        altText: params.featuredImageAlt || params.title,
        customWpUrl: useCustomBasic ? params.customWpUrl : undefined,
        customWpUser: useCustomBasic ? params.customWpUser : undefined,
        customWpAppPassword: useCustomBasic ? params.customWpAppPassword : undefined,
      });
      finalFeaturedMediaId = uploaded.mediaId;
      if (uploaded.mediaUrl) finalFeaturedImageUrl = uploaded.mediaUrl;
    } catch (uploadErr) {
      console.warn('[moviesHd4kService] Featured image upload skipped:', uploadErr);
    }
  }

  const buildHeaders = async (forceRefresh = false): Promise<Record<string, string>> => {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (useCustomBasic) {
      const token = Buffer.from(
        `${params.customWpUser!.trim()}:${params.customWpAppPassword!.trim()}`
      ).toString('base64');
      h.Authorization = `Basic ${token}`;
    } else {
      const sess = await getMoviesHd4kSession(forceRefresh);
      h.Cookie = sess.cookieHeader;
      h['X-WP-Nonce'] = sess.restNonce;
    }
    return h;
  };

  let headers = await buildHeaders(false);

  const resolvedPostType: 'posts' | 'np_story' = params.postType === 'posts' ? 'posts' : 'np_story';
  const restCollection = resolvedPostType === 'np_story' ? 'np_story' : 'posts';

  const tagIds: number[] = [];
  if (resolvedPostType === 'posts' && Array.isArray(params.tags) && params.tags.length > 0) {
    for (const rawTag of params.tags.slice(0, 4)) {
      const tName = rawTag.trim();
      if (!tName) continue;
      try {
        const searchRes = await fetch(
          `${targetSite}/wp-json/wp/v2/tags?search=${encodeURIComponent(tName)}&per_page=5`,
          { headers }
        );
        if (searchRes.ok) {
          const foundTags = (await searchRes.json()) as any[];
          const exact = foundTags.find(
            (ft) => String(ft.name || '').toLowerCase() === tName.toLowerCase()
          );
          if (exact?.id) {
            tagIds.push(Number(exact.id));
            continue;
          }
        }
        const createRes = await fetch(`${targetSite}/wp-json/wp/v2/tags`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ name: tName }),
        });
        if (createRes.ok) {
          const created = (await createRes.json()) as any;
          if (created?.id) tagIds.push(Number(created.id));
        }
      } catch {}
    }
  }

  const endpoint = params.postId
    ? `${targetSite}/wp-json/wp/v2/${restCollection}/${params.postId}`
    : `${targetSite}/wp-json/wp/v2/${restCollection}`;

  const payloadBody: Record<string, any> = {
    title: params.title.trim(),
    content: params.content,
    status: params.status || 'publish',
  };

  if (resolvedPostType === 'posts') {
    payloadBody.categories =
      Array.isArray(params.categories) && params.categories.length > 0
        ? params.categories
        : [12];
    if (tagIds.length > 0) payloadBody.tags = tagIds;
  } else if (Array.isArray(params.genres) && params.genres.length > 0) {
    payloadBody.np_genre = params.genres;
  }

  if (params.excerpt?.trim()) payloadBody.excerpt = params.excerpt.trim();
  if (params.slug?.trim()) payloadBody.slug = slugifyStory(params.slug);
  if (finalFeaturedMediaId > 0) payloadBody.featured_media = finalFeaturedMediaId;

  let res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payloadBody),
  });

  if ((res.status === 401 || res.status === 403) && !useCustomBasic) {
    headers = await buildHeaders(true);
    res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payloadBody),
    });
  }

  const resText = await res.text();
  if (!res.ok) {
    throw new Error(`Không thể đăng truyện lên ${targetSite} (${res.status}): ${resText.slice(0, 260)}`);
  }

  const createdPost = JSON.parse(resText);
  const postLink = String(createdPost.link || `${targetSite}/?p=${createdPost.id}`);
  const empCode = (params.employeeCode || '').trim().toUpperCase();
  const trackingLink = empCode
    ? `${postLink}${postLink.includes('?') ? '&' : '?'}${empCode}`
    : postLink;

  return {
    ok: true,
    postId: Number(createdPost.id),
    featuredMediaId: finalFeaturedMediaId,
    featuredImageUrl: finalFeaturedImageUrl,
    postType: resolvedPostType,
    link: postLink,
    trackingLink,
    status: String(createdPost.status || params.status || 'publish'),
    message: params.postId
      ? `Đã cập nhật Chương 1 (Nội dung chính) #${createdPost.id} trên ${targetSite}!`
      : `Đã đăng Chương 1 (Nội dung chính) #${createdPost.id} lên ${targetSite} thành công!`,
  };
}

export async function fetchLinkedChaptersForStory(params: {
  storyId: number;
  storyLink?: string;
}): Promise<{
  ok: boolean;
  chapters: {
    chapterNumber: number;
    postId: number;
    heading: string;
    slug: string;
    contentHtml: string;
    link: string;
    featuredMediaId: number;
  }[];
}> {
  const session = await getMoviesHd4kSession(false);
  const authHeaders = {
    Accept: 'application/json',
    Cookie: session.cookieHeader,
    'X-WP-Nonce': session.restNonce,
  };

  let targetLink = (params.storyLink || '').trim();
  if (!targetLink && params.storyId > 0) {
    try {
      const sRes = await fetch(`${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/np_story/${params.storyId}`, {
        headers: authHeaders,
      });
      if (sRes.ok) {
        const sJson = (await sRes.json()) as any;
        if (sJson?.link) targetLink = String(sJson.link);
      }
    } catch {}
  }

  const chapterLinks: string[] = [];
  if (targetLink) {
    try {
      const htmlRes = await fetch(targetLink, { headers: { Cookie: session.cookieHeader } });
      if (htmlRes.ok) {
        const pageHtml = await htmlRes.text();
        const sectionMatch = pageHtml.match(/<section[^>]*chapter-section[^>]*>([\s\S]*?)<\/section>/i);
        const zone = sectionMatch ? sectionMatch[1] : pageHtml;
        const hrefMatches = [...zone.matchAll(/href=["']([^"']*\/chuong\/[^"']+)["']/gi)];
        hrefMatches.forEach((m) => {
          const url = String(m[1] || '').replace(/\/+$/, '');
          if (url && !chapterLinks.includes(url)) chapterLinks.push(url);
        });
      }
    } catch {}
  }

  const allChaptersRes = await fetch(
    `${DEFAULT_MOVIES_SITE}/wp-json/wp/v2/np_chapter?per_page=100&status=publish,draft,pending,future`,
    { headers: authHeaders }
  ).catch(() => null);
  const allChapters = allChaptersRes && allChaptersRes.ok ? ((await allChaptersRes.json()) as any[]) : [];

  const matched = (Array.isArray(allChapters) ? allChapters : [])
    .filter((c) => {
      const cleanLink = String(c.link || '').replace(/\/+$/, '');
      return chapterLinks.some((u) => u === cleanLink || cleanLink.endsWith(new URL(u).pathname.replace(/\/+$/, '')));
    })
    .map((c, idx) => {
      const rawTitle = decodeHtmlEntities(stripHtmlTags(String(c.title?.rendered || '')));
      const numMatch = rawTitle.match(/(?:chương|chapter)\s*(\d+)/i);
      return {
        chapterNumber: numMatch ? Math.max(2, Number(numMatch[1])) : idx + 2,
        postId: Number(c.id),
        heading: rawTitle || `Chương ${idx + 2}`,
        slug: String(c.slug || ''),
        contentHtml: String(c.content?.rendered || ''),
        link: String(c.link || ''),
        featuredMediaId: Number(c.featured_media || 0),
      };
    })
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  return { ok: true, chapters: matched };
}

