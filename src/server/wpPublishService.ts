import {
  DEFAULT_GEMINI_TEXT_MODELS,
  classifyGeminiApiError,
  createServerGeminiClient,
  runGeminiJsonInteraction,
} from './geminiClient';
import {
  buildPinterestSearchQueries,
  getCanonicalImageDedupKey,
  isPinterestImageUrl,
  isSafeExternalImageUrl,
  prioritizePinterestResults,
  searchDuckDuckGoImages,
  searchPinterestDirect,
  upgradePinterestImageUrl,
} from './pinterestImageSearch';
import {
  isYieldStudioApiConfigured,
  publishArticleToYieldStudio,
  fetchYieldStudioInitData,
} from './yieldStudioService';
import { isYieldStudioHost } from '../utils/yieldStudioHelper';

const DEFAULT_WP_SITE = process.env.WP_STATS_SITE_URL || 'https://celeb24h.com';
const DEFAULT_WP_USER = process.env.WP_STATS_USERNAME || 'adgoole';
const DEFAULT_WP_PASS = process.env.WP_STATS_PASSWORD || 'Biencualo8282#';

export interface WpCategoryItem {
  id: number;
  name: string;
  slug: string;
  count: number;
}

export interface WpRemotePostItem {
  id: number;
  title: string;
  content: string;
  excerpt: string;
  slug: string;
  status: 'publish' | 'draft' | 'future' | 'pending' | 'private';
  date: string;
  modified: string;
  link: string;
  authorId: number;
  authorName: string;
  employeeCode: string;
  categories: number[];
  categoryNames: string[];
  featuredMediaId: number;
  featuredImageUrl: string;
}

export interface WpEmployeeAuthorMap {
  code: string;
  wpUserId: number;
  wpUsername: string;
  displayName: string;
  staffUsername: string;
}

export const WP_EMPLOYEE_AUTHOR_MAP: WpEmployeeAuthorMap[] = [
  { code: 'M2001', wpUserId: 2, wpUsername: 'Ly', displayName: 'Ms Ly (M2001)', staffUsername: 'MS.LY' },
  { code: 'H2000', wpUserId: 3, wpUsername: 'Huyen', displayName: 'Ms Huyen (H2000)', staffUsername: 'MS.HUYEN' },
  { code: 'H0088', wpUserId: 4, wpUsername: 'Hiep', displayName: 'Hiep MS (H0088)', staffUsername: 'MSHIEP' },
  { code: 'A0005', wpUserId: 5, wpUsername: 'Nhi', displayName: 'Ms Nhi (A0005)', staffUsername: 'MS.NHI' },
  { code: 'A0006', wpUserId: 6, wpUsername: 'adgoole', displayName: 'Mr Google (A0006)', staffUsername: 'Quản Lý (Admin)' },
  { code: 'H0082', wpUserId: 1, wpUsername: 'admin', displayName: 'Admin (H0082)', staffUsername: 'Admin' },
];

interface CustomPublishFormMeta {
  actionUrl: string;
  method: string;
  hiddenFields: Record<string, string>;
  titleField: string;
  contentField: string;
  excerptField?: string;
  categoryField?: string;
  statusField?: string;
  slugField?: string;
}

interface WpPublishAuthSession {
  siteType?: 'wordpress' | 'custom_web';
  siteUrl: string;
  dashboardUrl?: string;
  cookieHeader: string;
  restNonce: string;
  restRoot: string;
  categories?: WpCategoryItem[];
  posts?: WpRemotePostItem[];
  publishForm?: CustomPublishFormMeta;
  expiresAt: number;
}

const cachedPublishSessions = new Map<string, WpPublishAuthSession>();

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 7000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function collectCookiesFromResponse(cookieMap: Map<string, string>, res: Response) {
  const rawCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const raw of rawCookies) {
    const firstPart = raw.split(';')[0] || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const k = firstPart.slice(0, eqIdx).trim();
      const v = firstPart.slice(eqIdx + 1).trim();
      if (k) cookieMap.set(k, v);
    }
  }
}

function serializeCookieMap(cookieMap: Map<string, string>): string {
  return Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function parseTagAttrs(tagHtml: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(tagHtml)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

function parseLoginFormFromHtml(html: string, pageUrl: string) {
  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  const forms: Array<{ attrs: Record<string, string>; body: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = formRegex.exec(html)) !== null) {
    forms.push({ attrs: parseTagAttrs(match[1] || ''), body: match[2] || '' });
  }
  const loginForm =
    forms.find((f) => /type\s*=\s*["']?password\b/i.test(f.body)) ||
    forms.find((f) => /name\s*=\s*["']?(?:password|pwd|pass)\b/i.test(f.body)) ||
    forms[0];
  if (!loginForm) return null;

  let actionUrl = pageUrl;
  const rawAction = (loginForm.attrs.action || '').trim();
  if (rawAction && !rawAction.startsWith('#')) {
    try {
      actionUrl = validateSafePublicHttpUrl(new URL(rawAction, pageUrl).href);
    } catch {
      actionUrl = pageUrl;
    }
  } else {
    actionUrl = validateSafePublicHttpUrl(pageUrl);
  }

  const hiddenFields: Record<string, string> = {};
  let userField = '';
  let passField = '';

  const inputRegex = /<input\b([^>]*)>/gi;
  let inMatch: RegExpExecArray | null;
  while ((inMatch = inputRegex.exec(loginForm.body)) !== null) {
    const attrs = parseTagAttrs(inMatch[1] || '');
    const name = (attrs.name || '').trim();
    const type = (attrs.type || 'text').toLowerCase().trim();
    if (!name) continue;
    if (type === 'hidden') {
      hiddenFields[name] = attrs.value || '';
    } else if (type === 'password') {
      if (!passField) passField = name;
    } else if (
      type === 'email' ||
      /^(?:email|user_email|username|user_login|login|log|user|account|identifier)$/i.test(name)
    ) {
      if (!userField) userField = name;
    } else if (type === 'text' && !userField && !/captcha|turnstile|otp|code/i.test(name)) {
      userField = name;
    }
  }

  // Fallback meta csrf-token if not in hidden inputs
  const metaCsrf = html.match(
    /<meta\b[^>]*name=["']csrf-token["'][^>]*content=["']([^"']+)["'][^>]*>/i
  );
  if (metaCsrf && metaCsrf[1] && !hiddenFields._token && !hiddenFields.csrf_token) {
    hiddenFields._token = decodeHtmlEntities(metaCsrf[1]);
  }

  const isWpForm = Boolean(
    userField === 'log' ||
      passField === 'pwd' ||
      /wp-login\.php|wp-submit/i.test(loginForm.body + ' ' + rawAction)
  );
  if (!userField) userField = isWpForm ? 'log' : 'email';
  if (!passField) passField = isWpForm ? 'pwd' : 'password';

  return {
    actionUrl,
    method: (loginForm.attrs.method || 'POST').toUpperCase(),
    hiddenFields,
    userField,
    passField,
    isWpForm,
    hasTurnstileOrCaptcha:
      /cf-turnstile|g-recaptcha|h-captcha|challenges\.cloudflare\.com\/turnstile/i.test(
        loginForm.body + '\n' + html
      ),
  };
}

function extractHtmlAlertMessage(html: string): string {
  const candidates: string[] = [];
  const patterns = [
    /<div\b[^>]*class=["'][^"']*(?:alert-danger|alert-warning|alert-error|error-message|invalid-feedback|login-error|notice-error)[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi,
    /<(?:p|span)\b[^>]*class=["'][^"']*(?:text-danger|error|invalid-feedback|alert-danger)[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|span)>/gi,
    /<div\b[^>]*role=["']alert["'][^>]*>([\s\S]*?)<\/div>/gi,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const text = stripHtmlTags(m[1] || '').replace(/\s+/g, ' ').trim();
      if (text && text.length >= 4 && text.length <= 280) {
        candidates.push(text);
      }
    }
  }
  return Array.from(new Set(candidates)).join(' — ').slice(0, 260);
}

async function fetchWithSafeRedirects(
  startUrl: string,
  init: RequestInit,
  cookieMap: Map<string, string>,
  maxHops = 4
): Promise<{ res: Response; finalUrl: string; html: string }> {
  let currentUrl = validateSafePublicHttpUrl(startUrl);
  let currentInit: RequestInit = {
    ...init,
    redirect: 'manual',
  };

  for (let hop = 0; hop <= maxHops; hop++) {
    const cookieStr = serializeCookieMap(cookieMap);
    const mergedHeaders: Record<string, string> = {
      'User-Agent': BROWSER_USER_AGENT,
      ...(currentInit.headers as Record<string, string> | undefined),
      ...(cookieStr ? { Cookie: cookieStr } : {}),
    };
    const res = await fetchWithTimeout(currentUrl, {
      ...currentInit,
      headers: mergedHeaders,
      redirect: 'manual',
    });
    collectCookiesFromResponse(cookieMap, res);

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (loc && hop < maxHops) {
        const nextUrl = validateSafePublicHttpUrl(new URL(loc, currentUrl).href);
        currentUrl = nextUrl;
        currentInit = { method: 'GET' };
        continue;
      }
    }
    const html = await res.text();
    return { res, finalUrl: currentUrl, html };
  }

  throw new Error(`Quá nhiều lần chuyển hướng khi truy cập ${startUrl}`);
}

function parseCustomPublishForm(html: string, pageUrl: string): CustomPublishFormMeta | undefined {
  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let m: RegExpExecArray | null;
  while ((m = formRegex.exec(html)) !== null) {
    const formAttrs = parseTagAttrs(m[1] || '');
    const body = m[2] || '';
    if (!/<textarea\b/i.test(body) && !/name=["'][^"']*(?:content|body|article|description)/i.test(body)) {
      continue;
    }

    const rawAction = (formAttrs.action || '').trim();
    let actionUrl = pageUrl;
    if (rawAction && !rawAction.startsWith('#')) {
      try {
        actionUrl = validateSafePublicHttpUrl(new URL(rawAction, pageUrl).href);
      } catch {
        actionUrl = pageUrl;
      }
    }

    const hiddenFields: Record<string, string> = {};
    let titleField = '';
    let contentField = '';
    let excerptField = '';
    let categoryField = '';
    let statusField = '';
    let slugField = '';

    const fieldRegex = /<(?:input|textarea|select)\b([^>]*)>/gi;
    let fm: RegExpExecArray | null;
    while ((fm = fieldRegex.exec(body)) !== null) {
      const tag = fm[0].toLowerCase();
      const attrs = parseTagAttrs(fm[1] || '');
      const name = (attrs.name || '').trim();
      const type = (attrs.type || '').toLowerCase().trim();
      if (!name) continue;
      if (tag.startsWith('<input') && type === 'hidden') {
        hiddenFields[name] = attrs.value || '';
      } else if (tag.startsWith('<textarea')) {
        if (/excerpt|summary|mo_ta|tom_tat|desc/i.test(name) && !excerptField) {
          excerptField = name;
        } else if (!contentField) {
          contentField = name;
        }
      } else if (tag.startsWith('<select')) {
        if (/cat|catalog|category|danh_muc|chuyen_muc|topic|section/i.test(name) && !categoryField) {
          categoryField = name;
        } else if (/status|trang_thai|state/i.test(name) && !statusField) {
          statusField = name;
        }
      } else if (/title|tieu_de|headline|subject|post_title/i.test(name) && !titleField) {
        titleField = name;
      } else if (/slug|url_slug|permalink/i.test(name) && !slugField) {
        slugField = name;
      } else if (/content|body|noi_dung|article/i.test(name) && !contentField) {
        contentField = name;
      } else if (/excerpt|summary|mo_ta/i.test(name) && !excerptField) {
        excerptField = name;
      }
    }

    if (titleField && contentField) {
      return {
        actionUrl,
        method: (formAttrs.method || 'POST').toUpperCase(),
        hiddenFields,
        titleField,
        contentField,
        excerptField: excerptField || undefined,
        categoryField: categoryField || undefined,
        statusField: statusField || undefined,
        slugField: slugField || undefined,
      };
    }
  }
  return undefined;
}

function extractCategoriesAndPostsFromHtml(
  html: string,
  baseUrl: string
): { categories: WpCategoryItem[]; posts: WpRemotePostItem[] } {
  const categories: WpCategoryItem[] = [];
  const seenCatNames = new Set<string>();

  const selectRegex = /<select\b([^>]*)>([\s\S]*?)<\/select>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = selectRegex.exec(html)) !== null) {
    const selectAttrs = parseTagAttrs(sm[1] || '');
    const selectMeta = `${selectAttrs.name || ''} ${selectAttrs.id || ''} ${selectAttrs.class || ''}`;
    if (/lang|locale|country|currency|timezone|sort|order|limit|per_page/i.test(selectMeta)) {
      continue;
    }
    const isLikelyCatalogSelect =
      /cat|catalog|category|danh_muc|chuyen_muc|topic|site|domain|section|type/i.test(selectMeta);
    const optRegex = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let om: RegExpExecArray | null;
    const tempOpts: WpCategoryItem[] = [];
    let autoId = 1;
    while ((om = optRegex.exec(sm[2] || '')) !== null) {
      const optAttrs = parseTagAttrs(om[1] || '');
      const val = (optAttrs.value || '').trim();
      const label = stripHtmlTags(om[2] || '').replace(/\s+/g, ' ').trim();
      if (!label || /^(?:--|choose|select|all|chọn|tất cả)/i.test(label) || !val) continue;
      const numericId = /^\d+$/.test(val) ? Number(val) : autoId++;
      tempOpts.push({
        id: numericId,
        name: label,
        slug: val,
        count: 0,
      });
    }
    if ((isLikelyCatalogSelect && tempOpts.length > 0) || tempOpts.length >= 2) {
      for (const item of tempOpts) {
        const key = item.name.toLowerCase();
        if (!seenCatNames.has(key)) {
          seenCatNames.add(key);
          categories.push(item);
        }
      }
    }
  }

  if (categories.length === 0) {
    const linkCatRegex = /<a\b([^>]*)href=["']([^"']*(?:cat|catalog|category|topic|chuyen-muc|danh-muc)[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let lm: RegExpExecArray | null;
    let autoId = 1;
    while ((lm = linkCatRegex.exec(html)) !== null) {
      const label = stripHtmlTags(lm[3] || '').replace(/\s+/g, ' ').trim();
      if (!label || label.length > 60) continue;
      const key = label.toLowerCase();
      if (!seenCatNames.has(key)) {
        seenCatNames.add(key);
        categories.push({
          id: autoId++,
          name: label,
          slug: lm[2].replace(/^.*\//, '').replace(/[^a-zA-Z0-9_-]/g, '') || `cat-${autoId}`,
          count: 0,
        });
      }
    }
  }

  const posts: WpRemotePostItem[] = [];
  const seenTitles = new Set<string>();
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm: RegExpExecArray | null;
  let rowId = 1;
  while ((rm = rowRegex.exec(html)) !== null) {
    const rowHtml = rm[1] || '';
    if (/<th\b/i.test(rowHtml)) continue;
    const linkMatch = rowHtml.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const rawHref = linkMatch[1];
    const text = stripHtmlTags(linkMatch[2] || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 8 || /^(?:edit|delete|view|sửa|xóa|xem)$/i.test(text)) continue;
    const key = text.toLowerCase();
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    let absLink = baseUrl;
    try {
      absLink = new URL(rawHref, baseUrl).href;
    } catch {}
    posts.push({
      id: rowId++,
      title: text,
      content: '',
      excerpt: '',
      slug: '',
      status: 'publish',
      date: new Date().toISOString(),
      modified: new Date().toISOString(),
      link: absLink,
      authorId: 1,
      authorName: 'Admin',
      employeeCode: 'A0006',
      categories: [],
      categoryNames: [],
      featuredMediaId: 0,
      featuredImageUrl: '',
    });
    if (posts.length >= 25) break;
  }

  return { categories, posts };
}

async function scrapeCustomWebDashboard(
  initialHtml: string,
  dashboardUrl: string,
  cookieMap: Map<string, string>
): Promise<{
  categories: WpCategoryItem[];
  posts: WpRemotePostItem[];
  publishForm?: CustomPublishFormMeta;
}> {
  const baseOrigin = new URL(dashboardUrl).origin;
  const firstPass = extractCategoriesAndPostsFromHtml(initialHtml, dashboardUrl);
  const allCategories = [...firstPass.categories];
  const seenCatNames = new Set(allCategories.map((c) => c.name.toLowerCase()));
  const allPosts = [...firstPass.posts];
  const seenPostTitles = new Set(allPosts.map((p) => p.title.toLowerCase()));
  let publishForm = parseCustomPublishForm(initialHtml, dashboardUrl);

  // Tìm tối đa 3 liên kết nội bộ trong dashboard liên quan đến bài viết / catalog / tạo bài mới
  const subLinks: string[] = [];
  const hrefRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = hrefRegex.exec(initialHtml)) !== null) {
    const href = (hm[1] || '').trim();
    const label = stripHtmlTags(hm[2] || '');
    if (!href || href.startsWith('#') || /logout|signout|login/i.test(href + ' ' + label)) continue;
    if (/(?:post|article|blog|bai-viet|catalog|category|content|write|create|new)/i.test(href + ' ' + label)) {
      try {
        const resolved = validateSafePublicHttpUrl(new URL(href, dashboardUrl).href);
        if (new URL(resolved).origin === baseOrigin && resolved !== dashboardUrl && !subLinks.includes(resolved)) {
          subLinks.push(resolved);
          if (subLinks.length >= 3) break;
        }
      } catch {}
    }
  }

  for (const subUrl of subLinks) {
    try {
      const subRes = await fetchWithSafeRedirects(subUrl, { method: 'GET' }, cookieMap, 2);
      if (!subRes.res.ok) continue;
      const parsedSub = extractCategoriesAndPostsFromHtml(subRes.html, subRes.finalUrl);
      for (const c of parsedSub.categories) {
        if (!seenCatNames.has(c.name.toLowerCase())) {
          seenCatNames.add(c.name.toLowerCase());
          allCategories.push(c);
        }
      }
      for (const p of parsedSub.posts) {
        if (!seenPostTitles.has(p.title.toLowerCase())) {
          seenPostTitles.add(p.title.toLowerCase());
          allPosts.push(p);
        }
      }
      if (!publishForm) {
        publishForm = parseCustomPublishForm(subRes.html, subRes.finalUrl);
      }
    } catch {}
  }

  return { categories: allCategories, posts: allPosts, publishForm };
}

export function validateSafePublicHttpUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) throw new Error('URL website không được để trống');
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    throw new Error(`URL không hợp lệ: ${trimmed}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ giao thức http:// hoặc https://');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Không cho phép kết nối tới địa chỉ mạng nội bộ hoặc localhost');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function decodeHtmlEntities(text: string): string {
  if (!text) return '';
  return text
    .replace(/&#8211;/g, '–')
    .replace(/&#8212;/g, '—')
    .replace(/&#8216;/g, '‘')
    .replace(/&#8217;/g, '’')
    .replace(/&#8220;/g, '“')
    .replace(/&#8221;/g, '”')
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
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, '')).trim();
}

export function resolveWpUserIdByEmployeeCode(code?: string): number {
  const clean = (code || '').trim().toUpperCase();
  const found = WP_EMPLOYEE_AUTHOR_MAP.find((m) => m.code === clean);
  return found ? found.wpUserId : 6; // Default Mr Google (adgoole)
}

export function resolveEmployeeByWpUserId(wpUserId?: number): WpEmployeeAuthorMap {
  const found = WP_EMPLOYEE_AUTHOR_MAP.find((m) => m.wpUserId === Number(wpUserId));
  return (
    found || {
      code: 'A0006',
      wpUserId: Number(wpUserId) || 6,
      wpUsername: 'adgoole',
      displayName: 'Mr Google (A0006)',
      staffUsername: 'Quản Lý (Admin)',
    }
  );
}

async function getWpRestSession(
  forceRefresh = false,
  customSiteUrl?: string,
  customUsername?: string,
  customPassword?: string,
  customLoginUrl?: string
): Promise<WpPublishAuthSession> {
  const safeBase = customSiteUrl
    ? new URL(validateSafePublicHttpUrl(customSiteUrl)).origin
    : DEFAULT_WP_SITE.replace(/\/+$/, '');
  const targetUser = (customUsername || DEFAULT_WP_USER).trim();
  const targetPass = customPassword || DEFAULT_WP_PASS;
  const cacheKey = `${safeBase}::${targetUser}`;

  const existing = cachedPublishSessions.get(cacheKey);
  if (!forceRefresh && existing && existing.expiresAt > Date.now()) {
    return existing;
  }

  const isCustomSite = safeBase !== DEFAULT_WP_SITE.replace(/\/+$/, '');
  if (isCustomSite && (!customUsername?.trim() || !customPassword?.trim())) {
    throw new Error(
      `Vui lòng nhập đầy đủ Email / Username và Mật khẩu để đăng nhập trực tiếp vào ${safeBase}.`
    );
  }

  const candidateUrls: string[] = [];
  if (customLoginUrl?.trim()) {
    candidateUrls.push(validateSafePublicHttpUrl(customLoginUrl));
  } else if (customSiteUrl && /^https?:\/\/[^/]+\/.+/i.test(customSiteUrl.trim())) {
    candidateUrls.push(validateSafePublicHttpUrl(customSiteUrl));
    candidateUrls.push(`${safeBase}/dash/login`, `${safeBase}/login`);
  } else if (isCustomSite) {
    candidateUrls.push(
      `${safeBase}/wp-login.php`,
      `${safeBase}/dash/login`,
      `${safeBase}/login`,
      `${safeBase}/admin/login`
    );
  } else {
    candidateUrls.push(`${safeBase}/wp-login.php`);
  }

  const uniqueCandidates = Array.from(new Set(candidateUrls));
  let chosenLoginUrl = uniqueCandidates[0];
  let loginHtml = '';
  let parsedForm: ReturnType<typeof parseLoginFormFromHtml> = null;
  const cookieMap = new Map<string, string>();

  if (!isCustomSite) {
    cookieMap.set('wordpress_test_cookie', 'WP%20Cookie%20check');
  } else {
    for (const urlCandidate of uniqueCandidates) {
      try {
        const candidateCookies = new Map<string, string>();
        const probe = await fetchWithSafeRedirects(urlCandidate, { method: 'GET' }, candidateCookies, 3);
        if (probe.res.ok) {
          const maybeForm = parseLoginFormFromHtml(probe.html, probe.finalUrl);
          if (maybeForm) {
            chosenLoginUrl = probe.finalUrl;
            loginHtml = probe.html;
            parsedForm = maybeForm;
            candidateCookies.forEach((v, k) => cookieMap.set(k, v));
            break;
          }
        }
      } catch {}
    }

    if (!parsedForm) {
      throw new Error(
        `Không tìm thấy form đăng nhập (Email/User & Password) tại ${uniqueCandidates.join(' hoặc ')}. Kiểm tra lại Link Login trực tiếp của website.`
      );
    }
  }

  // Luồng 1: Form chuẩn WordPress (wp-login.php hoặc có field log/pwd)
  if (!isCustomSite || parsedForm?.isWpForm) {
    const wpFormAction = parsedForm?.actionUrl || `${safeBase}/wp-login.php`;
    const wpBody = new URLSearchParams({
      ...(parsedForm?.hiddenFields || {}),
      [parsedForm?.userField || 'log']: targetUser,
      [parsedForm?.passField || 'pwd']: targetPass,
      'wp-submit': 'Log In',
      redirect_to: `${safeBase}/wp-admin/`,
      testcookie: '1',
    });

    if (!cookieMap.has('wordpress_test_cookie')) {
      cookieMap.set('wordpress_test_cookie', 'WP%20Cookie%20check');
    }

    const loginRes = await fetchWithTimeout(wpFormAction, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: serializeCookieMap(cookieMap),
        Origin: safeBase,
        Referer: chosenLoginUrl,
        'User-Agent': BROWSER_USER_AGENT,
      },
      body: wpBody.toString(),
      redirect: 'manual',
    });
    collectCookiesFromResponse(cookieMap, loginRes);

    const wpCookieHeader = Array.from(cookieMap.entries())
      .filter(
        ([k]) =>
          k.startsWith('wordpress_logged_in_') ||
          k.startsWith('wordpress_sec_') ||
          k.startsWith('wordpress_') ||
          k.startsWith('wp-settings-')
      )
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');

    if (!wpCookieHeader.includes('wordpress_logged_in_')) {
      const errHtml = await loginRes.text().catch(() => '');
      const alertText = extractHtmlAlertMessage(errHtml);
      if (parsedForm?.hasTurnstileOrCaptcha) {
        throw new Error(
          `Đăng nhập vào ${wpFormAction} không thành công${alertText ? ` (${alertText})` : ''}. Trang đăng nhập có bật xác thực Turnstile/CAPTCHA trên trình duyệt.`
        );
      }
      throw new Error(
        `Không thể đăng nhập qua form WordPress tại ${wpFormAction}${alertText ? `: ${alertText}` : '. Kiểm tra lại Tài khoản / Mật khẩu.'}`
      );
    }

    const postNewRes = await fetchWithTimeout(`${safeBase}/wp-admin/post-new.php`, {
      headers: {
        Cookie: wpCookieHeader,
        'User-Agent': BROWSER_USER_AGENT,
      },
    });
    const html = await postNewRes.text();
    const nonceMatch = html.match(/wpApiSettings\s*=\s*(\{[^;]+\})/);
    let restNonce = '';
    let restRoot = `${safeBase}/wp-json/`;

    if (nonceMatch && nonceMatch[1]) {
      try {
        const parsed = JSON.parse(nonceMatch[1]);
        restNonce = parsed.nonce || '';
        restRoot = parsed.root || restRoot;
      } catch {}
    }

    if (!restNonce) {
      const fallbackNonce = html.match(/"nonce"\s*:\s*"([a-zA-Z0-9]+)"/);
      if (fallbackNonce) restNonce = fallbackNonce[1];
    }

    const newSession: WpPublishAuthSession = {
      siteType: 'wordpress',
      siteUrl: safeBase,
      cookieHeader: wpCookieHeader,
      restNonce,
      restRoot: restRoot.endsWith('/') ? restRoot : `${restRoot}/`,
      expiresAt: Date.now() + 20 * 60 * 1000,
    };
    cachedPublishSessions.set(cacheKey, newSession);
    return newSession;
  }

  // Luồng 2: Website code riêng không phải WordPress (submit form HTML kèm CSRF token + Email/User + Password)
  const formBody = new URLSearchParams({
    ...parsedForm!.hiddenFields,
    [parsedForm!.userField]: targetUser,
    [parsedForm!.passField]: targetPass,
  });

  const postLogin = await fetchWithSafeRedirects(
    parsedForm!.actionUrl,
    {
      method: parsedForm!.method === 'GET' ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: safeBase,
        Referer: chosenLoginUrl,
      },
      body: formBody.toString(),
    },
    cookieMap,
    4
  );

  const stillOnLoginPage =
    /\/(?:login|signin|sign-in)\b/i.test(new URL(postLogin.finalUrl).pathname) ||
    /<input\b[^>]*type\s*=\s*["']?password\b/i.test(postLogin.html);

  if (stillOnLoginPage || !postLogin.res.ok) {
    const alertText = extractHtmlAlertMessage(postLogin.html);
    if (parsedForm!.hasTurnstileOrCaptcha) {
      throw new Error(
        `Đăng nhập trực tiếp tại ${chosenLoginUrl} chưa được máy chủ chấp nhận${
          alertText ? ` (Phản hồi từ web: "${alertText}")` : ''
        }. Trang web này đang bật Cloudflare Turnstile/CAPTCHA trên form đăng nhập nên máy chủ của web yêu cầu xác minh Turnstile khi đăng nhập. Để viết bài và đồng bộ catalog trực tiếp với ${safeBase}, vui lòng tắt Turnstile cho phiên đăng nhập này hoặc mở API/Webhook nhận bài trên web.`
      );
    }
    throw new Error(
      `Đăng nhập trực tiếp tại ${chosenLoginUrl} thất bại${
        alertText ? `: ${alertText}` : '. Vui lòng kiểm tra lại Email / Username và Mật khẩu.'
      }`
    );
  }

  const scraped = await scrapeCustomWebDashboard(postLogin.html, postLogin.finalUrl, cookieMap);
  const customSession: WpPublishAuthSession = {
    siteType: 'custom_web',
    siteUrl: safeBase,
    dashboardUrl: postLogin.finalUrl,
    cookieHeader: serializeCookieMap(cookieMap),
    restNonce: '',
    restRoot: `${safeBase}/`,
    categories: scraped.categories,
    posts: scraped.posts,
    publishForm: scraped.publishForm,
    expiresAt: Date.now() + 20 * 60 * 1000,
  };
  cachedPublishSessions.set(cacheKey, customSession);
  return customSession;
}

export async function fetchWpPublishInitData(customAuth?: {
  siteUrl?: string;
  loginUrl?: string;
  username?: string;
  password?: string;
  sessionCookie?: string;
}): Promise<{
  ok: boolean;
  siteType?: 'wordpress' | 'custom_web' | 'yieldstudio_api';
  yieldStudioApiConfigured?: boolean;
  siteUrl: string;
  categories: WpCategoryItem[];
  posts: WpRemotePostItem[];
  authors: WpEmployeeAuthorMap[];
  domains?: { id: number; domain: string; status: string; label: string }[];
  selectedDomainId?: number | null;
  tokenMeta?: { tokenName?: string; scope?: string; allDomainsAccess?: boolean; allowedDomainIds?: number[] } | null;
  notice?: string;
}> {
  const activeSiteUrl = customAuth?.siteUrl
    ? new URL(validateSafePublicHttpUrl(customAuth.siteUrl)).origin
    : DEFAULT_WP_SITE.replace(/\/+$/, '');
  const username = customAuth?.username?.trim();
  const password = customAuth?.password?.trim();
  const isCustomSite = activeSiteUrl !== DEFAULT_WP_SITE.replace(/\/+$/, '');
  const ysConfigured = isYieldStudioApiConfigured();

  // Tự động ưu tiên Yield Studio REST API v1 nếu đã cấu hình token trên server (bỏ qua Turnstile/CAPTCHA)
  if (isCustomSite && isYieldStudioHost(activeSiteUrl) && ysConfigured) {
    const ysData = await fetchYieldStudioInitData({ domainHost: activeSiteUrl });
    return {
      ...ysData,
      authors: WP_EMPLOYEE_AUTHOR_MAP,
    };
  }

  let restRoot = `${activeSiteUrl}/wp-json/`;
  let headers: Record<string, string> = {
    'User-Agent': BROWSER_USER_AGENT,
  };

  let catRes: Response | null = null;
  let postsRes: Response | null = null;

  const isJsonResponse = (res: Response | null) =>
    Boolean(res && res.ok && (res.headers.get('content-type') || '').toLowerCase().includes('json'));

  if (username && password) {
    const authHeader = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
    headers['Authorization'] = authHeader;
    try {
      [catRes, postsRes] = await Promise.all([
        fetchWithTimeout(`${restRoot}wp/v2/categories?per_page=50`, { headers }, 5000),
        fetchWithTimeout(
          `${restRoot}wp/v2/posts?_embed&per_page=25&status=publish,draft,future&context=edit`,
          { headers },
          5000
        ),
      ]);
    } catch {}
  }

  if (!isJsonResponse(catRes) || !isJsonResponse(postsRes)) {
    const inferredLoginUrl =
      customAuth?.loginUrl?.trim() ||
      (customAuth?.siteUrl && /^https?:\/\/[^/]+\/.+/i.test(customAuth.siteUrl.trim())
        ? customAuth.siteUrl.trim()
        : isCustomSite && activeSiteUrl.includes('yieldstudio')
        ? `${activeSiteUrl}/dash/login`
        : undefined);

    const session = await getWpRestSession(
      Boolean(isCustomSite),
      activeSiteUrl,
      customAuth?.username,
      customAuth?.password,
      inferredLoginUrl
    );

    if (session.siteType === 'custom_web') {
      const cats = session.categories || [];
      const sitePosts = session.posts || [];
      return {
        ok: true,
        siteType: 'custom_web',
        siteUrl: activeSiteUrl,
        categories: cats,
        posts: sitePosts,
        authors: WP_EMPLOYEE_AUTHOR_MAP,
        notice: `Đăng nhập trực tiếp thành công vào ${activeSiteUrl}! Đã đồng bộ ${cats.length} danh mục/catalog và ${sitePosts.length} bài viết.`,
      };
    }

    restRoot = session.restRoot;
    headers = {
      Cookie: session.cookieHeader,
      'X-WP-Nonce': session.restNonce,
      'User-Agent': BROWSER_USER_AGENT,
    };
    [catRes, postsRes] = await Promise.all([
      fetchWithTimeout(`${restRoot}wp/v2/categories?per_page=50`, { headers }, 6000),
      fetchWithTimeout(
        `${restRoot}wp/v2/posts?_embed&per_page=25&status=publish,draft,future&context=edit`,
        { headers },
        6000
      ),
    ]);
  }

  let categories: WpCategoryItem[] = [];
  if (isJsonResponse(catRes) && catRes) {
    const rawCats = await catRes.json();
    if (Array.isArray(rawCats)) {
      categories = rawCats.map((c: any) => ({
        id: Number(c.id),
        name: decodeHtmlEntities(String(c.name || '')),
        slug: String(c.slug || ''),
        count: Number(c.count || 0),
      }));
    }
  }

  const catMap = new Map<number, string>();
  categories.forEach((c) => catMap.set(c.id, c.name));

  let posts: WpRemotePostItem[] = [];
  if (isJsonResponse(postsRes) && postsRes) {
    const rawPosts = await postsRes.json();
    if (Array.isArray(rawPosts)) {
      posts = rawPosts.map((p: any) => {
        const authorInfo = resolveEmployeeByWpUserId(p.author);
        const catIds: number[] = Array.isArray(p.categories) ? p.categories.map(Number) : [];
        const embeddedMedia = p._embedded?.['wp:featuredmedia']?.[0];
        const featuredImageUrl =
          embeddedMedia?.source_url ||
          embeddedMedia?.media_details?.sizes?.medium?.source_url ||
          '';

        return {
          id: Number(p.id),
          title: decodeHtmlEntities(
            typeof p.title === 'object' ? p.title.raw || p.title.rendered || '' : String(p.title || '')
          ),
          content:
            typeof p.content === 'object'
              ? p.content.raw || p.content.rendered || ''
              : String(p.content || ''),
          excerpt: stripHtmlTags(
            typeof p.excerpt === 'object'
              ? p.excerpt.raw || p.excerpt.rendered || ''
              : String(p.excerpt || '')
          ),
          slug: String(p.slug || ''),
          status: p.status || 'publish',
          date: String(p.date || ''),
          modified: String(p.modified || ''),
          link: String(p.link || `${activeSiteUrl}/${p.id}`),
          authorId: Number(p.author || 6),
          authorName: authorInfo.displayName,
          employeeCode: authorInfo.code,
          categories: catIds,
          categoryNames: catIds.map((id) => catMap.get(id) || `#${id}`),
          featuredMediaId: Number(p.featured_media || 0),
          featuredImageUrl,
        };
      });
    }
  }

  return {
    ok: true,
    yieldStudioApiConfigured: ysConfigured,
    siteUrl: activeSiteUrl,
    categories,
    posts,
    authors: WP_EMPLOYEE_AUTHOR_MAP,
  };
}

export async function uploadMediaToWordPress(params: {
  base64Data?: string;
  imageUrl?: string;
  fileName?: string;
  altText?: string;
}): Promise<{ id: number; url: string }> {
  const session = await getWpRestSession();
  let buffer: Buffer;
  let mimeType = 'image/jpeg';
  let finalFileName = params.fileName || `celeb24h-${Date.now()}.jpg`;

  if (params.base64Data) {
    const match = params.base64Data.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
    if (match) {
      mimeType = match[1];
      buffer = Buffer.from(match[2], 'base64');
    } else {
      buffer = Buffer.from(params.base64Data, 'base64');
    }
  } else if (params.imageUrl) {
    let refererOrigin = DEFAULT_WP_SITE;
    try {
      refererOrigin = `${new URL(params.imageUrl).origin}/`;
    } catch {}
    const fetchImgBuffer = async (targetUrl: string, ref: string): Promise<{ buf: Buffer; mime: string } | null> => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const imgRes = await fetch(targetUrl, {
          headers: {
            'User-Agent': SCRAPER_USER_AGENT,
            Referer: ref,
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          },
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));
        if (!imgRes.ok) return null;
        const ct = (imgRes.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) return null;
        const ab = await imgRes.arrayBuffer();
        const b = Buffer.from(ab);
        if (b.byteLength < 400) return null;
        return {
          buf: b,
          mime: ct.startsWith('image/') ? ct.split(';')[0] : 'image/jpeg',
        };
      } catch {
        return null;
      }
    };

    let downloaded = await fetchImgBuffer(params.imageUrl, refererOrigin);
    if (!downloaded) {
      const wsrvUrl = `https://wsrv.nl/?url=${encodeURIComponent(params.imageUrl)}&output=jpg`;
      downloaded = await fetchImgBuffer(wsrvUrl, 'https://wsrv.nl/');
    }
    if (!downloaded) {
      throw new Error(`Không thể tải ảnh từ URL: ${params.imageUrl}`);
    }
    buffer = downloaded.buf;
    mimeType = downloaded.mime;
  } else {
    throw new Error('Không có dữ liệu ảnh để tải lên WordPress');
  }

  const ext = mimeType.includes('png')
    ? 'png'
    : mimeType.includes('webp')
    ? 'webp'
    : mimeType.includes('gif')
    ? 'gif'
    : 'jpg';
  if (!finalFileName.includes('.')) {
    finalFileName = `${finalFileName}.${ext}`;
  }

  const uploadRes = await fetch(`${session.restRoot}wp/v2/media`, {
    method: 'POST',
    headers: {
      Cookie: session.cookieHeader,
      'X-WP-Nonce': session.restNonce,
      'Content-Type': mimeType,
      'Content-Disposition': `attachment; filename="${encodeURIComponent(finalFileName)}"`,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0 Safari/537.36',
    },
    body: new Uint8Array(buffer),
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Lỗi tải ảnh lên WordPress (${uploadRes.status}): ${errText.slice(0, 200)}`);
  }

  const mediaJson: any = await uploadRes.json();
  const mediaId = Number(mediaJson.id);
  const sourceUrl = String(mediaJson.source_url || '');

  if (params.altText && mediaId) {
    await fetch(`${session.restRoot}wp/v2/media/${mediaId}`, {
      method: 'POST',
      headers: {
        Cookie: session.cookieHeader,
        'X-WP-Nonce': session.restNonce,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ alt_text: params.altText }),
    }).catch(() => {});
  }

  return { id: mediaId, url: sourceUrl };
}

async function resolveOrCreateTags(
  tagNames: string[],
  session: WpPublishAuthSession
): Promise<number[]> {
  const cleanTags = Array.from(
    new Set(tagNames.map((t) => t.trim()).filter((t) => t.length > 0))
  ).slice(0, 15);
  if (cleanTags.length === 0) return [];

  const tagIds: number[] = [];
  for (const name of cleanTags) {
    try {
      const createRes = await fetch(`${session.restRoot}wp/v2/tags`, {
        method: 'POST',
        headers: {
          Cookie: session.cookieHeader,
          'X-WP-Nonce': session.restNonce,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name }),
      });

      if (createRes.ok) {
        const created: any = await createRes.json();
        if (created?.id) tagIds.push(Number(created.id));
      } else {
        const errJson: any = await createRes.json().catch(() => null);
        if (errJson?.code === 'term_exists' && errJson?.data?.term_id) {
          tagIds.push(Number(errJson.data.term_id));
        }
      }
    } catch {
      // Ignore individual tag error
    }
  }
  return tagIds;
}

export interface PublishArticleInput {
  postId?: number;
  title: string;
  content: string;
  excerpt?: string;
  slug?: string;
  status?: 'publish' | 'draft' | 'future';
  categories?: number[];
  tags?: string[];
  employeeCode?: string;
  featuredMediaId?: number;
  featuredImageBase64?: string;
  featuredImageUrl?: string;
  featuredImageAlt?: string;
  sourceUrl?: string;
  extractedImages?: { url: string; alt?: string; isFeatured?: boolean; isExternal?: boolean }[];
  skipDuplicateCheck?: boolean;
  // Tùy chọn đích đẩy bài khác (Yield Studio API v1, Custom WordPress hoặc Webhook)
  targetMode?: 'default_wp' | 'yieldstudio_api' | 'custom_wp' | 'webhook';
  yieldStudioDomainId?: number;
  customWpUrl?: string;
  customWpLoginUrl?: string;
  customWpUser?: string;
  customWpAppPassword?: string;
  customSessionCookie?: string;
  webhookUrl?: string;
  webhookSecret?: string;
}

export interface DuplicateWpPostMatch {
  id: number;
  title: string;
  slug: string;
  link: string;
  status: string;
  contentHtml: string;
  plainText: string;
  excerpt: string;
  categories: number[];
  featuredMediaId: number;
  featuredImageUrl: string;
  authorId: number;
  authorName: string;
  employeeCode: string;
  date: string;
  oldWordCount: number;
  existingImages: ScrapedArticleImage[];
  matchReason: string;
}

function normalizeTitleForDuplicateCheck(raw: string): string {
  return decodeHtmlEntities(String(raw || ''))
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s*[-–—|]\s*(?:celeb24h(?:\.com)?|beaware(?:\.fun)?|tvus(?:\.info)?|news|magazine)\s*$/i, '')
    .toLowerCase()
    .replace(/['’"“”?!:;,.()[\]—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugifyForDuplicateCheck(raw: string): string {
  return decodeHtmlEntities(String(raw || ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Kiểm tra xem bài viết (theo Link, Slug, Tiêu đề hoặc Đoạn mở đầu) đã có trên celeb24h.com chưa.
 */
export async function findExistingDuplicatePostOnWp(params: {
  title?: string;
  slug?: string;
  sourceUrl?: string;
  articleText?: string;
  baseSiteUrl?: string;
}): Promise<DuplicateWpPostMatch | null> {
  const baseSite = String(params.baseSiteUrl || DEFAULT_WP_SITE).replace(/\/+$/, '');
  const rawTitle = cleanScrapedTitle(String(params.title || ''), params.sourceUrl);
  const normTargetTitle = normalizeTitleForDuplicateCheck(rawTitle);
  const targetSlug = slugifyForDuplicateCheck(params.slug || rawTitle);

  const parseRawWpPostToMatch = (p: any, reason: string): DuplicateWpPostMatch | null => {
    if (!p || !p.id) return null;
    const contentHtml = String(p?.content?.rendered || p?.content?.raw || '');
    const plainText = stripHtmlTags(contentHtml).replace(/\s+/g, ' ').trim();
    const oldWordCount = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0;
    const authorId = Number(p?.author || 1);
    const empInfo = resolveEmployeeByWpUserId(authorId);
    let featuredImageUrl = '';
    const embeddedMedia = p?._embedded?.['wp:featuredmedia'];
    if (Array.isArray(embeddedMedia) && embeddedMedia[0]?.source_url) {
      featuredImageUrl = String(embeddedMedia[0].source_url);
    }
    const existingImages = collectImgsFromHtml(contentHtml, baseSite).map((im, idx) => ({
      url: im.url,
      alt: im.alt || decodeHtmlEntities(p?.title?.rendered || ''),
      isFeatured: idx === 0,
      isExternal: false,
    }));
    if (featuredImageUrl && !existingImages.some((im) => im.url.split('?')[0] === featuredImageUrl.split('?')[0])) {
      existingImages.unshift({
        url: featuredImageUrl,
        alt: decodeHtmlEntities(p?.title?.rendered || ''),
        isFeatured: true,
        isExternal: false,
      });
    }

    return {
      id: Number(p.id),
      title: decodeHtmlEntities(p?.title?.rendered || p?.title?.raw || ''),
      slug: String(p.slug || ''),
      link: String(p.link || `${baseSite}/${p.id}`).replace(/\/+$/, ''),
      status: String(p.status || 'publish'),
      contentHtml,
      plainText,
      excerpt: stripHtmlTags(String(p?.excerpt?.rendered || '')),
      categories: Array.isArray(p.categories) ? p.categories.map(Number) : [2],
      featuredMediaId: Number(p.featured_media || 0),
      featuredImageUrl,
      authorId,
      authorName: empInfo.displayName,
      employeeCode: empInfo.code,
      date: String(p.date || ''),
      oldWordCount,
      existingImages,
      matchReason: reason,
    };
  };

  const fetchWpJsonPublicOrAuth = async (url: string): Promise<any> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      const res = await fetch(url, {
        headers: { 'User-Agent': SCRAPER_USER_AGENT },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (res.ok) return await res.json();
    } catch {}
    return null;
  };

  // 1. Kiểm tra nếu người dùng dán trực tiếp link của celeb24h.com (VD: https://celeb24h.com/1159 hoặc https://celeb24h.com/slug-bai-viet)
  if (params.sourceUrl) {
    try {
      const parsed = new URL(params.sourceUrl.trim());
      const baseHost = new URL(baseSite).hostname.replace(/^www\./i, '').toLowerCase();
      const srcHost = parsed.hostname.replace(/^www\./i, '').toLowerCase();
      if (srcHost === baseHost) {
        const segs = parsed.pathname.split('/').filter(Boolean);
        const pQuery = parsed.searchParams.get('p');
        const directId =
          segs.length > 0 && /^\d+$/.test(segs[0])
            ? Number(segs[0])
            : pQuery && /^\d+$/.test(pQuery)
            ? Number(pQuery)
            : 0;
        if (directId > 0) {
          const postObj = await fetchWpJsonPublicOrAuth(`${baseSite}/wp-json/wp/v2/posts/${directId}?_embed`);
          const matched = parseRawWpPostToMatch(
            postObj,
            `Trùng trực tiếp ID bài viết #${directId} trên ${baseHost}`
          );
          if (matched) return matched;
        } else if (segs.length > 0) {
          const urlSlug = segs[segs.length - 1].replace(/\.(html|htm|php)$/i, '');
          if (urlSlug && !/^\d+$/.test(urlSlug)) {
            const arr = await fetchWpJsonPublicOrAuth(
              `${baseSite}/wp-json/wp/v2/posts?slug=${encodeURIComponent(urlSlug)}&_embed`
            );
            if (Array.isArray(arr) && arr[0]?.id) {
              const matched = parseRawWpPostToMatch(
                arr[0],
                `Trùng đường dẫn bài viết đã có trên ${baseHost}`
              );
              if (matched) return matched;
            }
          }
        }
      }
    } catch {}
  }

  // 2. Kiểm tra trùng chính xác theo đường dẫn tĩnh (Slug) trên celeb24h.com
  if (targetSlug && targetSlug.length >= 8) {
    const slugArr = await fetchWpJsonPublicOrAuth(
      `${baseSite}/wp-json/wp/v2/posts?slug=${encodeURIComponent(targetSlug)}&_embed`
    );
    if (Array.isArray(slugArr) && slugArr[0]?.id) {
      const matched = parseRawWpPostToMatch(
        slugArr[0],
        `Trùng đường dẫn tĩnh (Slug: "${targetSlug}") đã có trên celeb24h.com`
      );
      if (matched) return matched;
    }
  }

  // 3. Kiểm tra trùng theo Tiêu đề hoặc Câu mở đầu bài viết trên celeb24h.com
  const targetTitleWords = normTargetTitle
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !/^(with|from|that|this|what|when|where|while|have|been|spotted|recognize|them|they|their)$/i.test(w));

  const plainSourceSentences = splitIntoSentences(String(params.articleText || ''))
    .map((s) =>
      stripHtmlTags(s)
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((s) => s.length >= 38 && !/Across the paragraphs and illustrative photographs/i.test(s));

  const searchQueries: string[] = [];
  if (rawTitle && rawTitle.length >= 12) {
    const cleanQ = rawTitle
      .replace(/['’"“”?!:;,.()[\]—–-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(/\s+/)
      .slice(0, 9)
      .join(' ');
    if (cleanQ.length >= 10) searchQueries.push(cleanQ);
  }
  if (plainSourceSentences[0]) {
    const sentQ = plainSourceSentences[0]
      .replace(/['’"“”?!:;,.()[\]—–-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(/\s+/)
      .slice(0, 8)
      .join(' ');
    if (sentQ.length >= 15 && !searchQueries.includes(sentQ)) {
      searchQueries.push(sentQ);
    }
  }

  for (const q of searchQueries) {
    const searchArr = await fetchWpJsonPublicOrAuth(
      `${baseSite}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=8&_embed`
    );
    if (!Array.isArray(searchArr) || searchArr.length === 0) continue;

    for (const candidate of searchArr) {
      const candTitle = decodeHtmlEntities(candidate?.title?.rendered || '');
      const normCandTitle = normalizeTitleForDuplicateCheck(candTitle);
      const candSlug = String(candidate?.slug || '').toLowerCase();

      // 3a. Trùng khít tiêu đề chuẩn hóa hoặc trùng Slug gốc
      if (
        (normTargetTitle.length >= 15 && normCandTitle === normTargetTitle) ||
        (targetSlug.length >= 12 &&
          (candSlug === targetSlug ||
            candSlug.startsWith(`${targetSlug}-`) ||
            targetSlug.startsWith(`${candSlug}-`)))
      ) {
        return parseRawWpPostToMatch(
          candidate,
          `Trùng tiêu đề bài viết đã có trên celeb24h.com (ID #${candidate.id})`
        );
      }

      // 3b. Độ tương đồng từ khóa tiêu đề >= 80% (tối thiểu 4 từ khóa chính trùng nhau)
      if (targetTitleWords.length >= 4) {
        const candWordsSet = new Set(
          normCandTitle.split(/\s+/).filter((w) => w.length >= 4)
        );
        const matchedWords = targetTitleWords.filter((w) => candWordsSet.has(w));
        const minLen = Math.min(targetTitleWords.length, Math.max(4, candWordsSet.size));
        if (matchedWords.length >= 4 && matchedWords.length / minLen >= 0.8) {
          return parseRawWpPostToMatch(
            candidate,
            `Trùng tiêu đề tương đương đã đăng trên celeb24h.com (ID #${candidate.id})`
          );
        }
      }

      // 3c. Kiểm tra trùng câu dữ kiện mở đầu bài viết bên trong nội dung bài cũ trên celeb24h.com
      if (plainSourceSentences.length > 0) {
        const candPlainLower = stripHtmlTags(String(candidate?.content?.rendered || ''))
          .replace(/\s+/g, ' ')
          .toLowerCase();
        for (const sent of plainSourceSentences.slice(0, 2)) {
          const probe = sent.slice(0, 55).toLowerCase().trim();
          if (probe.length >= 36 && candPlainLower.includes(probe)) {
            return parseRawWpPostToMatch(
              candidate,
              `Trùng nội dung câu chuyện với bài viết đã có trên celeb24h.com (ID #${candidate.id})`
            );
          }
        }
      }
    }
  }

  return null;
}

function injectImagesIntoHtmlContent(
  rawHtml: string,
  images: { url: string; alt?: string; isExternal?: boolean }[],
  articleTitle: string
): string {
  if (!images || images.length === 0) return rawHtml;
  const figureBlocks = images.map((img) => {
    const altText = (img.alt || articleTitle).replace(/"/g, '&quot;');
    const sourceBadge = img.isExternal ? 'Editorial Visual Highlight' : 'Featured Story Moment';
    return `<figure class="wp-block-image size-large" style="margin: 26px 0; text-align: center;">
  <img src="${img.url}" alt="${altText}" referrerpolicy="no-referrer" style="width: 100%; max-width: 840px; height: auto; border-radius: 12px; margin: 0 auto; display: block;" />
  <figcaption style="font-size: 13px; color: #64748b; margin-top: 8px; font-style: italic;">${altText} (${sourceBadge})</figcaption>
</figure>`;
  });

  const pParts = rawHtml.split(/(<\/p>\s*(?:<br\s*\/?>)?)/i);
  if (pParts.length < 3) {
    return `${figureBlocks[0]}\n\n${rawHtml}\n\n${figureBlocks.slice(1).join('\n\n')}`;
  }

  const totalParas = Math.floor(pParts.length / 2);
  const step = Math.max(1, Math.floor(totalParas / (figureBlocks.length + 1)));
  let figIdx = 0;
  let paraCount = 0;
  const out: string[] = [];

  for (let i = 0; i < pParts.length; i++) {
    out.push(pParts[i]);
    if (i % 2 === 1) {
      paraCount++;
      if (figIdx < figureBlocks.length && (paraCount % step === 0 || paraCount === totalParas - 1)) {
        out.push(`\n\n${figureBlocks[figIdx++]}\n\n`);
      }
    }
  }
  while (figIdx < figureBlocks.length) {
    out.push(`\n\n${figureBlocks[figIdx++]}\n\n`);
  }
  return out.join('');
}

export async function publishArticleToTarget(input: PublishArticleInput) {
  const targetMode = input.targetMode || 'default_wp';

  // Tự động kiểm tra bài trùng trên celeb24h.com trước khi đăng mới (nếu chưa truyền postId)
  let detectedDuplicateMatch: DuplicateWpPostMatch | null = null;
  if (!input.postId && !input.skipDuplicateCheck && targetMode === 'default_wp') {
    try {
      detectedDuplicateMatch = await findExistingDuplicatePostOnWp({
        title: input.title,
        slug: input.slug,
        sourceUrl: input.sourceUrl,
        articleText: input.content,
        baseSiteUrl: DEFAULT_WP_SITE,
      });
      if (detectedDuplicateMatch) {
        input.postId = detectedDuplicateMatch.id;
        // Giữ nguyên slug và tiêu đề gốc của bài cũ trên celeb24h.com để không làm gãy link đã chia sẻ
        if (detectedDuplicateMatch.slug) {
          input.slug = detectedDuplicateMatch.slug;
        }
        if (detectedDuplicateMatch.title && !input.title) {
          input.title = detectedDuplicateMatch.title;
        }
        if (!input.featuredMediaId && detectedDuplicateMatch.featuredMediaId > 0) {
          input.featuredMediaId = detectedDuplicateMatch.featuredMediaId;
        }
        if (!input.featuredImageUrl && detectedDuplicateMatch.featuredImageUrl) {
          input.featuredImageUrl = detectedDuplicateMatch.featuredImageUrl;
        }
        if (
          (!input.extractedImages || input.extractedImages.length === 0) &&
          detectedDuplicateMatch.existingImages.length > 0
        ) {
          input.extractedImages = detectedDuplicateMatch.existingImages;
        }
      }
    } catch (dupErr) {
      console.warn('[wpPublishService] Auto duplicate check warning:', dupErr);
    }
  }

  // CHỐT CHẶN TUYỆT ĐỐI: Nếu sourceUrl là link thuộc domain celeb24h.com mà không có postId -> Tuyệt đối không được tạo bài mới (link mới)!
  if (
    !input.postId &&
    input.sourceUrl &&
    /(?:^|\/\/)(?:www\.)?celeb24h\.com(?:\/|$)/i.test(input.sourceUrl)
  ) {
    throw new Error(
      `Đường dẫn "${input.sourceUrl}" thuộc domain celeb24h.com nhưng không tìm thấy ID bài viết cũ tương ứng. Hệ thống chỉ update trên chính bài cũ, tuyệt đối không viết bài mới hay tạo link mới!`
    );
  }

  // Đảm bảo luôn có ảnh gắn trong bài viết và nội dung chuẩn trước khi đẩy lên web
  let finalContent = input.content || '';
  let candidateImgs = Array.isArray(input.extractedImages)
    ? input.extractedImages.filter((im) => im && im.url)
    : [];

  // Nếu là bài trùng trên celeb24h.com mà nội dung hiện tại còn ngắn (< 900 từ), tự động bổ sung theo văn phong mở rộng bám sát nội dung bài cũ + bài mới!
  const currentPlainWords = stripHtmlTags(finalContent).split(/\s+/).filter(Boolean).length;
  const needsDuplicateExpansion =
    Boolean(detectedDuplicateMatch) && currentPlainWords < 900;

  const isBrokenFallbackDraft =
    needsDuplicateExpansion ||
    /Across the paragraphs and illustrative photographs of the report, the story of/i.test(
      finalContent
    ) ||
    /Read the full story about .*?\s+\./i.test(input.excerpt || '');

  // Nếu bài đang đẩy lên chưa có ảnh HOẶC cần bổ sung mở rộng cho bài trùng HOẶC dính bản nháp dự phòng, tự động mở rộng đầy đủ kèm ảnh!
  if (isBrokenFallbackDraft || !/<img\b/i.test(finalContent)) {
    if (isBrokenFallbackDraft) {
      try {
        const mergedExistingText = detectedDuplicateMatch
          ? `${detectedDuplicateMatch.plainText}\n\n${finalContent}`
          : finalContent;
        const regenerated = await generateSeoArticleWithAi({
          mode: input.sourceUrl ? 'from_url' : 'from_text',
          topic: input.sourceUrl || input.title,
          sourceUrl: input.sourceUrl,
          existingTitle: detectedDuplicateMatch?.title || input.title,
          existingContent: mergedExistingText,
          existingImages:
            candidateImgs.length > 0
              ? candidateImgs.map((im) => ({
                  url: im.url,
                  alt: im.alt || input.title,
                  isFeatured: Boolean(im.isFeatured),
                  isExternal: Boolean(im.isExternal),
                }))
              : detectedDuplicateMatch?.existingImages,
          language: 'en',
          autoUpdateIfDuplicate: false,
        });
        if (regenerated && regenerated.contentHtml && /<img\b/i.test(regenerated.contentHtml)) {
          input.title = regenerated.title || input.title;
          finalContent = regenerated.contentHtml;
          input.excerpt = regenerated.excerpt || input.excerpt;
          if (Array.isArray(regenerated.tags) && regenerated.tags.length > 0) {
            input.tags = regenerated.tags;
          }
          if (Array.isArray(regenerated.extractedImages) && regenerated.extractedImages.length > 0) {
            candidateImgs = regenerated.extractedImages;
          }
          if (!input.featuredImageUrl && regenerated.featuredImageUrl) {
            input.featuredImageUrl = regenerated.featuredImageUrl;
          }
        }
      } catch {}
    }

    if (!/<img\b/i.test(finalContent) && candidateImgs.length > 0) {
      finalContent = injectImagesIntoHtmlContent(finalContent, candidateImgs, input.title);
    }
  }

  if (!input.featuredImageUrl && candidateImgs.length > 0) {
    input.featuredImageUrl = candidateImgs[0].url;
  }
  input.content = finalContent;

  // 1. Chế độ đẩy qua Webhook API
  if (targetMode === 'webhook') {
    if (!input.webhookUrl?.trim()) {
      throw new Error('Vui lòng nhập Webhook Endpoint URL trước khi đẩy bài.');
    }
    const safeWebhookUrl = validateSafePublicHttpUrl(input.webhookUrl);
    const webhookRes = await fetch(safeWebhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(input.webhookSecret ? { Authorization: `Bearer ${input.webhookSecret}` } : {}),
      },
      body: JSON.stringify({
        title: input.title,
        content: input.content,
        excerpt: input.excerpt || '',
        slug: input.slug || '',
        status: input.status || 'publish',
        categories: input.categories || [],
        tags: input.tags || [],
        employeeCode: input.employeeCode || '',
        featuredImageUrl: input.featuredImageUrl || '',
        publishedAt: new Date().toISOString(),
      }),
    });

    if (!webhookRes.ok) {
      const errText = await webhookRes.text();
      throw new Error(`Webhook trả về lỗi (${webhookRes.status}): ${errText.slice(0, 200)}`);
    }

    const resData: any = await webhookRes.json().catch(() => ({}));
    const link = resData.url || resData.link || safeWebhookUrl;
    const empCode = (input.employeeCode || '').trim().toUpperCase();
    const trackingLink = empCode
      ? `${link}${link.includes('?') ? '&' : '?'}${empCode}`
      : link;

    return {
      ok: true,
      targetMode: 'webhook',
      post: {
        id: resData.id || Date.now(),
        title: input.title,
        link,
        trackingLink,
        status: input.status || 'publish',
        slug: input.slug || '',
        date: new Date().toISOString(),
        authorId: 0,
        employeeCode: empCode,
        featuredImageUrl: input.featuredImageUrl || '',
      },
    };
  }

  // 1b. Chế độ Yield Studio REST API v1 (Bearer token từ biến môi trường YIELDSTUDIO_API_TOKEN)
  if (
    targetMode === 'yieldstudio_api' ||
    (targetMode === 'custom_wp' &&
      isYieldStudioHost(input.customWpUrl) &&
      isYieldStudioApiConfigured())
  ) {
    return publishArticleToYieldStudio({
      postId: input.postId,
      domainId: input.yieldStudioDomainId,
      domainHost: input.customWpUrl,
      title: input.title,
      content: input.content,
      excerpt: input.excerpt,
      slug: input.slug,
      status: input.status,
      categories: input.categories,
      tags: input.tags,
      employeeCode: input.employeeCode,
      featuredImageBase64: input.featuredImageBase64,
      featuredImageUrl: input.featuredImageUrl,
    });
  }

  // 2. Chế độ Custom WordPress / Website Đích Khác
  if (targetMode === 'custom_wp') {
    if (!input.customWpUrl?.trim()) {
      throw new Error('Vui lòng nhập URL website đích trong phần cấu hình.');
    }
    const baseSite = new URL(validateSafePublicHttpUrl(input.customWpUrl)).origin;
    if (!input.customWpUser?.trim() || !input.customWpAppPassword?.trim()) {
      throw new Error(
        `Chưa có thông tin đăng nhập (Username/Email & Password) cho ${baseSite}. Vui lòng nhập đầy đủ trước khi đẩy bài.`
      );
    }

    const postEndpoint = input.postId
      ? `${baseSite}/wp-json/wp/v2/posts/${input.postId}`
      : `${baseSite}/wp-json/wp/v2/posts`;

    const postPayload = JSON.stringify({
      title: input.title,
      content: input.content,
      excerpt: input.excerpt || '',
      ...(input.slug ? { slug: input.slug } : {}),
      status: input.status || 'publish',
      ...(input.categories && input.categories.length > 0 ? { categories: input.categories } : {}),
    });

    const authHeader =
      'Basic ' +
      Buffer.from(`${input.customWpUser.trim()}:${input.customWpAppPassword.trim()}`).toString('base64');

    let wpRes = await fetchWithTimeout(postEndpoint, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: postPayload,
    });

    const ct = (wpRes.headers.get('content-type') || '').toLowerCase();
    if (!wpRes.ok || !ct.includes('json')) {
      const inferredLoginUrl =
        input.customWpLoginUrl?.trim() ||
        (/^https?:\/\/[^/]+\/.+/i.test(input.customWpUrl)
          ? input.customWpUrl.trim()
          : baseSite.includes('yieldstudio')
          ? `${baseSite}/dash/login`
          : undefined);
      const customSession = await getWpRestSession(
        false,
        baseSite,
        input.customWpUser,
        input.customWpAppPassword,
        inferredLoginUrl
      );

      if (customSession.siteType === 'custom_web') {
        if (!customSession.publishForm) {
          throw new Error(
            `Đã đăng nhập vào ${baseSite} nhưng không tìm thấy form/endpoint tạo bài viết HTML trên dashboard (${customSession.dashboardUrl || baseSite}). Nếu website này dùng API nội bộ riêng, vui lòng cấu hình ở mục Webhook API.`
          );
        }
        const pf = customSession.publishForm;
        const formData = new URLSearchParams({
          ...pf.hiddenFields,
          [pf.titleField]: input.title,
          [pf.contentField]: input.content,
          ...(pf.excerptField ? { [pf.excerptField]: input.excerpt || '' } : {}),
          ...(pf.slugField && input.slug ? { [pf.slugField]: input.slug } : {}),
          ...(pf.categoryField && input.categories?.[0]
            ? { [pf.categoryField]: String(input.categories[0]) }
            : {}),
          ...(pf.statusField ? { [pf.statusField]: input.status || 'publish' } : {}),
        });
        const formCookieMap = new Map<string, string>();
        customSession.cookieHeader.split(';').forEach((pair) => {
          const idx = pair.indexOf('=');
          if (idx > 0) {
            formCookieMap.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
          }
        });
        const submitRes = await fetchWithSafeRedirects(
          pf.actionUrl,
          {
            method: pf.method === 'GET' ? 'GET' : 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              Origin: baseSite,
              Referer: customSession.dashboardUrl || baseSite,
            },
            body: formData.toString(),
          },
          formCookieMap,
          3
        );
        if (!submitRes.res.ok) {
          throw new Error(
            `Website ${baseSite} từ chối lưu bài viết (${submitRes.res.status}): ${extractHtmlAlertMessage(submitRes.html) || 'Kiểm tra lại các trường bắt buộc trên web.'}`
          );
        }
        const empCode = (input.employeeCode || '').trim().toUpperCase();
        const link = submitRes.finalUrl || customSession.dashboardUrl || baseSite;
        const trackingLink = empCode
          ? `${link}${link.includes('?') ? '&' : '?'}${empCode}`
          : link;
        return {
          ok: true,
          targetMode: 'custom_wp',
          post: {
            id: Date.now(),
            title: input.title,
            link,
            trackingLink,
            status: input.status || 'publish',
            slug: input.slug || '',
            date: new Date().toISOString(),
            authorId: 1,
            employeeCode: empCode,
            featuredImageUrl: input.featuredImageUrl || '',
          },
        };
      }

      wpRes = await fetchWithTimeout(
        input.postId
          ? `${customSession.restRoot}wp/v2/posts/${input.postId}`
          : `${customSession.restRoot}wp/v2/posts`,
        {
          method: 'POST',
          headers: {
            Cookie: customSession.cookieHeader,
            'X-WP-Nonce': customSession.restNonce,
            'Content-Type': 'application/json',
          },
          body: postPayload,
        }
      );
    }

    if (!wpRes.ok) {
      const errText = await wpRes.text();
      throw new Error(`Website ${baseSite} trả về lỗi (${wpRes.status}): ${errText.slice(0, 250)}`);
    }

    const created: any = await wpRes.json();
    const link = String(created.link || `${baseSite}/?p=${created.id}`);
    const empCode = (input.employeeCode || '').trim().toUpperCase();
    const trackingLink = empCode
      ? `${link}${link.includes('?') ? '&' : '?'}${empCode}`
      : link;

    return {
      ok: true,
      targetMode: 'custom_wp',
      post: {
        id: Number(created.id),
        title: input.title,
        link,
        trackingLink,
        status: created.status || input.status || 'publish',
        slug: String(created.slug || ''),
        date: String(created.date || new Date().toISOString()),
        authorId: Number(created.author || 1),
        employeeCode: empCode,
        featuredImageUrl: input.featuredImageUrl || '',
      },
    };
  }

  // 3. Chế độ Mặc định: Đẩy trực tiếp lên https://celeb24h.com
  const session = await getWpRestSession();
  let featuredMediaId = Number(input.featuredMediaId || 0);
  let hostedFeaturedUrl = input.featuredImageUrl || '';

  if (!featuredMediaId && (input.featuredImageBase64 || input.featuredImageUrl)) {
    try {
      const uploaded = await uploadMediaToWordPress({
        base64Data: input.featuredImageBase64,
        imageUrl: input.featuredImageUrl,
        altText: input.featuredImageAlt || input.title,
      });
      featuredMediaId = uploaded.id;
      hostedFeaturedUrl = uploaded.url;
    } catch (uploadErr) {
      console.warn('[wpPublishService] Featured image upload fallback:', uploadErr);
    }
  }

  const tagIds = input.tags && input.tags.length > 0 ? await resolveOrCreateTags(input.tags, session) : [];
  const empCode = (input.employeeCode || '').trim().toUpperCase();
  const wpAuthorId = resolveWpUserIdByEmployeeCode(empCode);

  const postPayload: Record<string, any> = {
    title: input.title,
    content: input.content,
    excerpt: input.excerpt || '',
    status: input.status || 'publish',
    author: wpAuthorId,
    categories: input.categories && input.categories.length > 0 ? input.categories : [2], // Mặc định chuyên mục Showbiz (ID 2)
  };

  if (input.slug && input.slug.trim()) {
    postPayload.slug = input.slug.trim();
  }
  if (featuredMediaId > 0) {
    postPayload.featured_media = featuredMediaId;
  }
  if (tagIds.length > 0) {
    postPayload.tags = tagIds;
  }

  const endpoint = input.postId
    ? `${session.restRoot}wp/v2/posts/${input.postId}`
    : `${session.restRoot}wp/v2/posts`;

  let wpRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Cookie: session.cookieHeader,
      'X-WP-Nonce': session.restNonce,
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0 Safari/537.36',
    },
    body: JSON.stringify(postPayload),
  });

  if (wpRes.status === 401 || wpRes.status === 403) {
    const refreshed = await getWpRestSession(true);
    wpRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Cookie: refreshed.cookieHeader,
        'X-WP-Nonce': refreshed.restNonce,
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0 Safari/537.36',
      },
      body: JSON.stringify(postPayload),
    });
  }

  if (!wpRes.ok) {
    const errText = await wpRes.text();
    throw new Error(`Không thể đẩy bài lên celeb24h.com (${wpRes.status}): ${errText.slice(0, 250)}`);
  }

  const created: any = await wpRes.json();
  const cleanLink = String(created.link || `${DEFAULT_WP_SITE}/${created.id}`).replace(/\/+$/, '');
  const trackingLink = empCode
    ? `${cleanLink}${cleanLink.includes('?') ? '&' : '?'}${empCode}`
    : cleanLink;

  const finalPlainWords = stripHtmlTags(input.content || '').split(/\s+/).filter(Boolean).length;

  return {
    ok: true,
    targetMode: 'default_wp',
    wasDuplicateUpdated: Boolean(detectedDuplicateMatch),
    duplicateMatchReason: detectedDuplicateMatch?.matchReason || undefined,
    oldWordCount: detectedDuplicateMatch?.oldWordCount || undefined,
    newWordCount: finalPlainWords,
    post: {
      id: Number(created.id),
      title: decodeHtmlEntities(
        typeof created.title === 'object'
          ? created.title.raw || created.title.rendered || input.title
          : input.title
      ),
      link: cleanLink,
      trackingLink,
      status: created.status || input.status || 'publish',
      slug: String(created.slug || ''),
      date: String(created.date || new Date().toISOString()),
      authorId: Number(created.author || wpAuthorId),
      employeeCode: empCode || resolveEmployeeByWpUserId(wpAuthorId).code,
      featuredMediaId,
      featuredImageUrl: hostedFeaturedUrl,
      wasDuplicateUpdated: Boolean(detectedDuplicateMatch),
      duplicateMatchReason: detectedDuplicateMatch?.matchReason || undefined,
      oldWordCount: detectedDuplicateMatch?.oldWordCount || undefined,
      newWordCount: finalPlainWords,
    },
  };
}

export interface RelatedYouTubeVideo {
  videoId: string;
  title: string;
  watchUrl: string;
  embedUrl: string;
  thumbnailUrl: string;
}

export interface ScrapedArticleImage {
  url: string;
  alt: string;
  isFeatured?: boolean;
  isExternal?: boolean;
  source?: 'pinterest' | 'web';
}

const SCRAPER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

function resolveAbsUrl(rawUrl: string, baseUrl: string): string {
  const cleaned = String(rawUrl || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
  if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('blob:')) return '';
  try {
    return new URL(cleaned, baseUrl).href;
  } catch {
    return '';
  }
}

const AD_BANNER_DIMENSIONS = new Set([
  '728x90', '970x90', '970x250', '468x60', '320x50', '320x100',
  '300x50', '300x100', '300x250', '336x280', '160x600', '120x600',
  '120x240', '300x600', '300x1050', '250x250', '200x200', '125x125',
  '180x150', '234x60', '88x31', '120x90', '120x60', '80x60',
  '100x70', '110x75', '120x80', '150x150', '218x150', '100x100', '80x80'
]);

function isIgnorableImage(url: string, altText = '', tagHtml = ''): boolean {
  const lower = String(url || '').toLowerCase().trim();
  if (
    !lower ||
    lower.startsWith('data:') ||
    lower.startsWith('blob:') ||
    lower.endsWith('.svg') ||
    lower.endsWith('.gif') ||
    lower.endsWith('.ico') ||
    lower.includes('gravatar.com') ||
    lower.includes('/wp-includes/') ||
    lower.includes('/wp-content/plugins/') ||
    lower.includes('/plugins/') ||
    lower.includes('/wp-content/themes/') ||
    lower.includes('/themes/') ||
    lower.includes('s.w.org/images/core/emoji') ||
    lower.includes('/emoji/') ||
    lower.includes('/smilies/') ||
    lower.includes('favicon') ||
    lower.includes('site-logo') ||
    lower.includes('header-logo') ||
    lower.includes('footer-logo') ||
    lower.includes('custom-logo') ||
    lower.includes('gdpr') ||
    lower.includes('cookie') ||
    lower.includes('/logo.') ||
    lower.includes('-logo.') ||
    lower.includes('_logo.') ||
    lower.includes('pixel') ||
    lower.includes('analytics') ||
    lower.includes('doubleclick') ||
    lower.includes('googlesyndication') ||
    lower.includes('googleads') ||
    lower.includes('googleadservices') ||
    lower.includes('adservice.google') ||
    lower.includes('2mdn.net') ||
    lower.includes('adsafeprotected') ||
    lower.includes('moatads') ||
    lower.includes('doubleverify') ||
    lower.includes('mgid.com') ||
    lower.includes('adskeeper') ||
    lower.includes('avplayer.com') ||
    lower.includes('taboola.com') ||
    lower.includes('outbrain.com') ||
    lower.includes('outbrainimg.com') ||
    lower.includes('revcontent.com') ||
    lower.includes('zergnet.com') ||
    lower.includes('teads.tv') ||
    lower.includes('criteo.') ||
    lower.includes('rubiconproject.') ||
    lower.includes('pubmatic.') ||
    lower.includes('openx.') ||
    lower.includes('adnxs.com') ||
    lower.includes('smartadserver.') ||
    lower.includes('kargo.com') ||
    lower.includes('gumgum.com') ||
    lower.includes('nativo.com') ||
    lower.includes('sharethrough.com') ||
    lower.includes('connatix.com') ||
    lower.includes('primis.tech') ||
    lower.includes('vidazoo.com') ||
    lower.includes('aniview.com') ||
    lower.includes('bidgear.com') ||
    lower.includes('valueimpression.com') ||
    lower.includes('ezoic.') ||
    lower.includes('ezodn.com') ||
    lower.includes('mediavine.com') ||
    lower.includes('adthrive.com') ||
    lower.includes('raptive.com') ||
    lower.includes('monumetric.com') ||
    lower.includes('sovrn.com') ||
    lower.includes('lijit.com') ||
    lower.includes('propellerads.') ||
    lower.includes('adsterra.') ||
    lower.includes('exoclick.') ||
    lower.includes('juicyads.') ||
    lower.includes('popads.') ||
    lower.includes('amazon-adsystem.com') ||
    lower.includes('assoc-amazon.com') ||
    lower.includes('impactradius.') ||
    lower.includes('skimresources.com') ||
    lower.includes('viglink.com') ||
    lower.includes('facebook.com/tr') ||
    lower.includes('google-analytics') ||
    lower.includes('1x1') ||
    lower.includes('spacer') ||
    lower.includes('blank.') ||
    lower.includes('lazyload') ||
    lower.includes('placeholder') ||
    lower.includes('loading.')
  ) {
    return true;
  }

  if (
    /\/(ads?|adv|advert|advertisement|advertising|banners?|sponsors?|sponsored|promo|promotions?|affiliate|popunder|popup|ad-inserter|advanced-ads|wp-quads|adrotate|admanager|dfp|gpt|prebid|mgid|taboola|outbrain|adsense|avplayer)(?:[\/_.-]|$)/i.test(
      lower
    ) ||
    /(?:^|[\/_.-])(ad|ads|adv|advert|banner|sponsor|sponsored|promo|affiliate|quang-cao|quangcao)[0-9_-]*(?:\.(?:jpg|jpeg|png|webp|avif)|[\/_.-])/i.test(
      lower
    )
  ) {
    return true;
  }

  const dimMatch =
    lower.match(/-(\d{2,4})x(\d{2,4})\.(jpg|jpeg|png|webp|avif)/i) ||
    lower.match(/[?&](?:w|width)=(\d{2,4})&(?:h|height)=(\d{2,4})\b/i);
  if (dimMatch) {
    const w = Number(dimMatch[1]);
    const h = Number(dimMatch[2]);
    if (AD_BANNER_DIMENSIONS.has(`${w}x${h}`)) return true;
    if (w < 220 || h < 135) return true;
    if (w > 0 && h > 0 && (w / h >= 3.1 || h / w >= 2.3)) return true;
  }

  if (altText) {
    const cleanAlt = String(altText).trim();
    // Jina Reader gán mã hash hex 32 ký tự cho ảnh quảng cáo MGID / AVPlayer (VD: "Image 1: 2f7d4a5cbdb7c978f8bd5a6609a4cb66")
    if (/\b[a-f0-9]{28,40}\b/i.test(cleanAlt)) return true;
    if (
      /^(advertisement|sponsored|quảng cáo|quang cao|ad|ads|banner|promo|sponsored link|partner|tvus\.info|beaware\.fun)$/i.test(
        cleanAlt
      ) ||
      /\b(advertisement|sponsored content|quảng cáo|banner quảng cáo|mgid|taboola|outbrain|adsense|avplayer|gdpr|click here to|buy now|shop now|casino|bet88|nhà cái)\b/i.test(
        cleanAlt
      )
    ) {
      return true;
    }
  }

  if (tagHtml) {
    if (
      /\b(?:class|id)=["'][^"']*\b(ad|ads|adv|advert|advertisement|banner|sponsor|sponsored|promo|mgid|mgbox|taboola|outbrain|adsbygoogle|wp-quads|quads-|ai-viewport|adrotate|advanced-ads|avatar|author-avatar|site-logo|custom-logo|mh-magazine-lite-small|size-mh-magazine-lite-small|attachment-thumbnail|size-thumbnail)\b/i.test(
        tagHtml
      ) ||
      /\bsizes=["'][^"']*max-width:\s*(?:[1-9]\d|1[0-8]\d)px/i.test(tagHtml)
    ) {
      return true;
    }
  }

  return false;
}

function stripAdAndRelatedContainersFromHtml(htmlChunk: string, baseUrl: string): string {
  let cleaned = String(htmlChunk || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<ins\b[^>]*>[\s\S]*?<\/ins>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, '')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, '')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, '');

  // Loại bỏ các khối quảng cáo (Ad Inserter, WP QUADS, MGID, Taboola, Outbrain, AdSense...) và khối bài liên quan / widget
  cleaned = cleaned.replace(
    /<(div|section|figure|ul|ol|li|p|span|center)\b[^>]+(?:class|id|data-ad|data-widget)=["'][^"']*\b(ad-box|ads-box|ad-container|ads-container|ad-wrapper|ad-slot|ad-unit|ad-banner|ad-block|ads-block|code-block|ai-viewports?|wp-quads|quads-location|advads|adrotate|adsbygoogle|advertisement|advertising|sponsored|promo-box|affiliate|mgid|mgbox|taboola|outbrain|revcontent|zergnet|bidgear|ezoic|mediavine|adthrive|avplayer|related-posts|related_posts|yarpp|jp-relatedposts|crp_related|td-related|td_block_related|jnews_related|inline-related|also-read|read-also|must-read|more-posts|popular-posts|recent-posts|trending-posts|mh-custom-posts|mh-widget|widget|sidebar|sharedaddy|social-share|author-box|post-author|comments-area|post-navigation|newsletter|subscribe|gdpr|cookie)\b[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
    ''
  );

  // Loại bỏ các thẻ <a href="..."><img ...></a> dẫn tới link quảng cáo ngoài hoặc link sang bài viết khác (không phải link file ảnh)
  let basePathname = '';
  try {
    basePathname = new URL(baseUrl).pathname.replace(/\/+$/, '');
  } catch {}

  cleaned = cleaned.replace(
    /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>\s*(?:<picture\b[^>]*>[\s\S]*?<\/picture>|<img\b[^>]*>|<span\b[^>]*>\s*<img\b[^>]*>\s*<\/span>)\s*<\/a>/gi,
    (fullMatch, hrefVal) => {
      const rawHref = String(hrefVal || '').trim();
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) {
        return fullMatch;
      }
      if (/\.(jpg|jpeg|png|webp|avif)(\?|$)/i.test(rawHref) || /attachment_id=/i.test(rawHref)) {
        return fullMatch;
      }
      try {
        const resolvedHref = new URL(rawHref, baseUrl);
        const hrefPath = resolvedHref.pathname.replace(/\/+$/, '');
        if (basePathname && hrefPath === basePathname) {
          return fullMatch;
        }
      } catch {}
      // Link trỏ sang trang quảng cáo hoặc bài viết khác -> Bỏ qua toàn bộ ảnh bên trong thẻ <a> này
      return '';
    }
  );

  return cleaned;
}

function pickBestSrcFromSrcset(srcset: string, baseUrl: string): string {
  const trimmed = String(srcset || '').trim();
  if (!trimmed || trimmed.startsWith('data:')) return '';
  const candidates: { url: string; width: number }[] = [];
  // Tách các phần tử trong srcset mà không làm đứt các URL chứa dấu phẩy (VD: Cloudinary c_crop,x_0,y_0... hoặc Hola ?im=Resize=(960),type=downsize)
  const parts = trimmed.split(/,\s+(?=(?:https?:\/\/|\/\/|\/|[a-zA-Z0-9_-]+\/))/);
  for (const part of parts) {
    const tokens = part.trim().split(/\s+/);
    if (!tokens[0] || tokens[0].startsWith('data:')) continue;
    const u = resolveAbsUrl(tokens[0], baseUrl);
    if (!u || isIgnorableImage(u)) continue;
    let width = 0;
    if (tokens[1]?.endsWith('w')) {
      width = parseInt(tokens[1].slice(0, -1), 10) || 0;
    } else if (tokens[1]?.endsWith('x')) {
      width = (parseFloat(tokens[1].slice(0, -1)) || 1) * 600;
    }
    if (width > 0 && width < 220) continue;
    candidates.push({ url: u, width });
  }
  if (candidates.length === 0) return '';
  candidates.sort((a, b) => {
    const scoreA = a.width >= 600 && a.width <= 1800 ? a.width + 2000 : a.width;
    const scoreB = b.width >= 600 && b.width <= 1800 ? b.width + 2000 : b.width;
    return scoreB - scoreA;
  });
  return candidates[0].url;
}

function collectImgsFromHtml(htmlChunk: string, baseUrl: string): { url: string; alt: string }[] {
  const list: { url: string; alt: string }[] = [];
  const unlockedHtml = String(htmlChunk || '').replace(
    /<noscript\b[^>]*>([\s\S]*?)<\/noscript>/gi,
    (_m, inner) => decodeHtmlEntities(inner)
  );
  const expandedHtml = stripAdAndRelatedContainersFromHtml(unlockedHtml, baseUrl);

  const imgRegex = /<img\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = imgRegex.exec(expandedHtml)) !== null) {
    const tag = m[0];
    const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
    const alt = altMatch ? decodeHtmlEntities(altMatch[1]) : '';

    if (isIgnorableImage('https://example.com/photo.jpg', alt, tag)) continue;

    const wMatch = tag.match(/\bwidth=["']?(\d+)/i);
    const hMatch = tag.match(/\bheight=["']?(\d+)/i);
    if (wMatch || hMatch) {
      const w = wMatch ? Number(wMatch[1]) : 0;
      const h = hMatch ? Number(hMatch[1]) : 0;
      if ((w > 0 && w < 220) || (h > 0 && h < 135)) continue;
      if (w > 0 && h > 0) {
        if (AD_BANNER_DIMENSIONS.has(`${w}x${h}`)) continue;
        if (w / h >= 3.1 || h / w >= 2.3) continue;
      }
    }

    let chosen = '';
    const attrNames = [
      'data-orig-file',
      'data-large-file',
      'data-full-url',
      'data-hi-res-src',
      'data-original',
      'data-lazy-src',
      'data-src',
      'data-url',
      'data-img-url',
      'data-lazy',
    ];
    for (const attr of attrNames) {
      const matchAttr = tag.match(new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i'));
      if (matchAttr && matchAttr[1] && !matchAttr[1].trim().startsWith('data:')) {
        const candidate = resolveAbsUrl(matchAttr[1], baseUrl);
        if (candidate && !isIgnorableImage(candidate, alt, tag)) {
          chosen = candidate;
          break;
        }
      }
    }

    if (!chosen) {
      const ss =
        tag.match(/\bdata-lazy-srcset=["']([^"']+)["']/i) ||
        tag.match(/\bdata-srcset=["']([^"']+)["']/i) ||
        tag.match(/\bsrcset=["']([^"']+)["']/i);
      if (ss && ss[1] && !ss[1].trim().startsWith('data:')) {
        chosen = pickBestSrcFromSrcset(ss[1], baseUrl);
      }
    }

    if (!chosen) {
      const srcAttr = tag.match(/\bsrc=["']([^"']+)["']/i);
      if (srcAttr && srcAttr[1] && !srcAttr[1].trim().startsWith('data:')) {
        const rawCandidate = resolveAbsUrl(srcAttr[1], baseUrl);
        if (rawCandidate && !isIgnorableImage(rawCandidate, alt, tag)) {
          chosen = rawCandidate;
        }
      }
    }

    if (!chosen || isIgnorableImage(chosen, alt, tag)) continue;
    // Tự động chuyển URL ảnh thumbnail cắt nhỏ của WordPress (-678x381.webp...) về ảnh gốc chất lượng cao nếu nằm trong /wp-content/uploads/
    if (chosen.includes('/wp-content/uploads/')) {
      chosen = chosen.replace(/-(?:150x\d+|2\d\dx\d+|3\d\dx\d+|4\d\dx\d+|5\d\dx\d+|6\d\dx\d+|768x\d+)(?=\.(jpg|jpeg|png|webp|avif)(\?|$))/i, '');
    }
    list.push({ url: chosen, alt });
  }

  // Nếu chưa tìm thấy thẻ <img> nào, mới quét thẻ <source> và đường dẫn /wp-content/uploads/ ẩn trong script
  if (list.length === 0) {
    const sourceRegex = /<source\b[^>]*>/gi;
    let sm: RegExpExecArray | null;
    while ((sm = sourceRegex.exec(expandedHtml)) !== null) {
      const tag = sm[0];
      const ss =
        tag.match(/\bdata-srcset=["']([^"']+)["']/i) ||
        tag.match(/\bdata-lazy-srcset=["']([^"']+)["']/i) ||
        tag.match(/\bsrcset=["']([^"']+)["']/i);
      if (ss && ss[1] && !ss[1].trim().startsWith('data:')) {
        const best = pickBestSrcFromSrcset(ss[1], baseUrl);
        if (best && !isIgnorableImage(best)) {
          list.push({ url: best, alt: '' });
        }
      }
    }

    const htmlWithoutImgs = expandedHtml.replace(/<img\b[^>]*>/gi, '');
    const rawUploadRegex = /https?:\\?\/\\?\/[^"'\s<>\\]+\/wp-content\/uploads\/[^"'\s<>\\]+\.(?:jpg|jpeg|png|webp|avif)(?:\?[^"'\s<>\\]*)?/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rawUploadRegex.exec(htmlWithoutImgs)) !== null) {
      let rawU = rm[0].replace(/\\\//g, '/');
      const resolvedRaw = resolveAbsUrl(rawU, baseUrl);
      if (!resolvedRaw || isIgnorableImage(resolvedRaw)) continue;
      if (rawU.includes('/wp-content/uploads/')) {
        rawU = rawU.replace(/-(?:150x\d+|2\d\dx\d+|3\d\dx\d+|4\d\dx\d+|5\d\dx\d+|6\d\dx\d+|768x\d+)(?=\.(jpg|jpeg|png|webp|avif)(\?|$))/i, '');
      }
      const resolved = resolveAbsUrl(rawU, baseUrl);
      if (resolved && !isIgnorableImage(resolved)) {
        list.push({ url: resolved, alt: '' });
      }
    }
  }

  return list;
}

export interface ArticleContextProfile {
  primaryPerson: string;
  secondaryPerson: string;
  supportingEntities: string[];
  outfitKeywords: string[];
  locationKeywords: string[];
  timeframeKeywords: string[];
  eventKeywords: string[];
  eventWords: string[];
  storylineKeywords: string[];
  youtubeSearchQueries: string[];
  articleCategory:
    | 'screen_production'
    | 'celebrity_romance_vacation'
    | 'city_neighborhood_outing'
    | 'red_carpet_event'
    | 'retrospective_feature';
  characterOrRole?: string;
  projectOrMovie?: string;
  aiVisualQueries?: string[];
  detectedPeople?: string[];
  subjectDisplay: string;
  combinedSearchQuery: string;
}

/**
 * Phân tích sâu NỘI DUNG BÊN TRONG BÀI VIẾT (không lấy tiêu đề câu view làm nội dung) + đối chiếu ảnh trong bài:
 * 1. Tên diễn viên / nhân vật chính thực sự trong bài (primaryPerson)
 * 2. Người đi cùng / bạn diễn / nhân vật thứ hai trong bài (secondaryPerson)
 * 3. Các nhân vật phụ, tác phẩm, bộ phim, tổ chức xuất hiện trong bài (supportingEntities)
 * 4. Trang phục / chi tiết hình ảnh cụ thể trong bài (outfitKeywords)
 * 5. Địa điểm & mốc thời gian cụ thể trong bài (locationKeywords, timeframeKeywords)
 * 6. Từ khóa cốt truyện / chủ đề thực sự của bài viết (storylineKeywords) & bộ truy vấn YouTube sát chủ đề (youtubeSearchQueries)
 */
export function analyzeArticleSubjectAndContext(
  title: string,
  text: string,
  userKeyword?: string,
  existingImages?: ScrapedArticleImage[]
): ArticleContextProfile {
  const fullText = decodeHtmlEntities(String(text || ''))
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#8217;|&#8216;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanTitle = decodeHtmlEntities(String(title || ''))
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#8217;|&#8216;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  const imgAltText = Array.isArray(existingImages)
    ? existingImages
        .map((im) => {
          const rawAlt = String(im.alt || '').trim();
          const safeAlt = rawAlt && rawAlt !== cleanTitle ? rawAlt : '';
          return `${safeAlt} ${im.url.split('/').pop() || ''}`;
        })
        .join(' ')
    : '';
  const sample = fullText.slice(0, 12000);

  const stopWords = new Set([
    'There', 'The', 'This', 'That', 'These', 'Those', 'When', 'While', 'Where',
    'What', 'Who', 'Why', 'How', 'Proving', 'Looking', 'Taking', 'Channeling',
    'Addressing', 'Stepping', 'Enjoying', 'Sharing', 'Showing', 'Making', 'Soaking',
    'Confirming', 'Embracing', 'Walking', 'Strolling', 'Wearing', 'Smiling', 'Spotted',
    'Showcasing', 'Exiting', 'Following', 'Among', 'At', 'In', 'On', 'By', 'With',
    'From', 'For', 'After', 'Before', 'During', 'Despite', 'Between', 'Beyond',
    'Within', 'Without', 'Through', 'Throughout', 'Against', 'Around', 'Behind',
    'Inside', 'Outside', 'Under', 'Until', 'Upon', 'According', 'Speaking', 'Shielding',
    'Completing', 'Expecting', 'Running', 'Visiting', 'Both', 'Holding', 'Wrapping',
    'Considering', 'Regarding', 'Debuting', 'Watching', 'Adding', 'Dazzling', 'Posing',
    'Demonstrating', 'Discussing', 'Working', 'Seeing', 'Revealing', 'Unveiling',
    'Because', 'Although', 'Though', 'Since', 'Unless', 'Whether', 'Whenever', 'Whatever',
    'However', 'Moreover', 'Furthermore', 'Meanwhile', 'Instead', 'Otherwise', 'Therefore',
    'Thus', 'Hence', 'Yet', 'Still', 'Even', 'Only', 'Just', 'Also', 'Either', 'Neither',
    'Each', 'Every', 'Many', 'Most', 'Some', 'Several', 'Few', 'Other', 'Another', 'Such',
    'Same', 'Certain', 'Various', 'Different', 'Similar', 'Special', 'Specific', 'Additional',
    'Ultimately', 'asch', 'As', 'If', 'Or', 'And', 'But', 'Nor', 'So', 'Yet', 'Once',
    'Hollywood', 'Caribbean', 'Barbados', 'Bahamas', 'Bora', 'Cabo', 'Ibiza', 'Mykonos',
    'Maui', 'Tahiti', 'Sardinia', 'Capri', 'Amalfi', 'Portofino', 'London', 'West', 'North',
    'South', 'East', 'Southern', 'Northern', 'Eastern', 'Western', 'Central', 'California',
    'Florida', 'Connecticut', 'Greenwich', 'United', 'States', 'America', 'British',
    'English', 'American', 'Great', 'Britain', 'French', 'Riviera', 'Mediterranean',
    'German', 'Italian', 'Spanish', 'Mexican', 'Saint', 'Tropez', 'Cannes',
    'Rome', 'Malibu', 'Hawaii', 'Manhattan', 'Dublin', 'Ireland', 'Nashville', 'Byron',
    'Bay', 'Australia', 'Australian', 'Monday', 'Tuesday', 'Thursday', 'Friday', 'Saturday',
    'Sunday', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December', 'Instagram', 'Twitter', 'Facebook',
    'YouTube', 'TikTok', 'Daily', 'Mail', 'Page', 'Six', 'People', 'Weekly', 'Magazine',
    'Notting', 'Hill', 'Los', 'Angeles', 'New', 'York', 'Miami', 'Beach', 'Lane',
    'Golden', 'Globes', 'Academy', 'Award', 'Awards', 'Oscar', 'Oscars', 'Emmy', 'Grammy',
    'Anyone', 'You', 'Star', 'Legend', 'Beauty', 'Model', 'Actress', 'Supermodel',
    'Actor', 'Singer', 'Partner', 'Candid', 'Photo', 'Photos', 'Recognize', 'Them', 'Her', 'Him',
    'Bear', 'Blur', 'Gorillaz', 'Landman', 'City', 'Street', 'Streets', 'Turns', 'Heads',
    'Jimmy', 'Kimmel', 'Live', 'Coogies', 'Cafe', 'Big', 'Apple', 'Uncharted', 'Invasion',
    'Beatles', 'Ted', 'Lasso', 'Succession', 'Hilton', 'Hills', 'Santa',
    'Stunning', 'Pregnant', 'Timeless', 'Beloved', 'Famous', 'Reality', 'Heartthrob', 'Icon',
    'Real', 'Housewives', 'Brat', 'Pack', 'Night', 'Heat', 'Glad', 'All', 'Over', 'Mark', 'Twain',
    'Morning', 'Show', 'France', 'Europe', 'European', 'Exclusive', 'Story', 'Highlights',
    'Season', 'Seasons', 'Episode', 'Episodes', 'Series', 'Chapter', 'Chapters', 'Part',
    'Netflix', 'Nevermore', 'Gothic', 'Visual', 'Style', 'Identity', 'History', 'Search',
    'Heart', 'Companion', 'Companions', 'Relationship', 'Sibling', 'Cast', 'Crew',
    'Production', 'Premiere', 'Release', 'Teaser', 'Trailer', 'Update', 'Updates',
    'Character', 'Characters', 'Mystery', 'Mysteries', 'Horror', 'Comedy', 'Drama',
    'Supernatural', 'Teen', 'World', 'Corridors', 'Classrooms', 'Costume', 'Wardrobe',
    'Appearance', 'Architecture', 'Atmosphere', 'Environment', 'Locations', 'Setting',
    'Settings', 'Islanders', 'Capital', 'Searchlight', 'University', 'College', 'Studio',
    'Studios', 'Network', 'Channel', 'Platform', 'Power', 'Couple', 'Rare', 'Beachside',
    'Escape', 'Relaxed', 'Day', 'Outing', 'Getaway', 'Vacation', 'Holiday', 'Chief',
    'Content', 'Officer', 'Executive', 'Producer', 'Producers', 'Director', 'Showrunners',
    'Writers', 'Creators', 'Eiffel', 'Tower', 'Famously', 'Contemporary', 'Archival',
    'Scroll', 'Stay', 'Read', 'Click', 'Share', 'Watch', 'See', 'Everything', 'Know', 'About',
    'Avalon', 'Getty', 'GettyImages', 'Backgrid', 'Splash', 'Shutterstock', 'WireImage',
    'Fatal', 'Attraction', 'Natural', 'Big', 'Chill', 'World', 'Garp', 'Friends', 'Key',
    'Die', 'Hard', 'Pulp', 'Fiction', 'Sixth', 'Sense', 'Unbreakable', 'Moonlighting',
    'Matrix', 'Reloaded', 'Revolutions', 'Spectre', 'Malena', 'Irreversible', 'Beetlejuice',
    'Heartbroken', 'Heartbreaking', 'Embraces', 'Wrinkles', 'Sagging', 'Jawline', 'Refusing',
    'Plastic', 'Surgery', 'Facelift', 'Dramatic', 'Full', 'Patient', 'Endure', 'Pain',
    'Leaves', 'Everyone', 'Talking', 'Daughter', 'Son', 'Father', 'Mother', 'Parents',
    'Children', 'Kids', 'Shares', 'Shared', 'Health', 'Ability', 'Speak', 'Walk', 'Lost',
    'Almost', 'Selling', 'Artwork', 'Paintings', 'Surprising', 'New', 'Life', 'Romance',
    'Marriage', 'Never', 'End', 'Late', 'Year', 'Old', 'Year-Old', 'Emotional', 'Moment',
    'Choice', 'Understands', 'Former', 'Youngest', 'Oldest', 'Teenager', 'Medical', 'Doctor',
    'Hospital', 'Home', 'Near', 'First', 'Time', 'Death', 'Tragic', 'Passing', 'Grief',
    'Sorrow', 'House', 'Outside', 'Woman', 'Man', 'Child', 'Baby', 'Twin', 'Brother', 'Sister',
    'Standout', 'Beachwear', 'Snapshots', 'Sunlit', 'Breakdown', 'Complete', 'Documented',
    'Featuring', 'Signature', 'Modeling', 'Recognizing', 'Closer', 'Look', 'Details', 'Moments',
    'Grand', 'Adventure', 'Adventures', 'Feels', 'Feel', 'Years', 'Later', 'More', 'Than',
    'Best', 'Worst', 'Biggest', 'Greatest', 'Smallest', 'Classic', 'Modern', 'Legendary',
    'Iconic', 'Ultimate', 'Secret', 'Secrets', 'Truth', 'Untold', 'Reason', 'Reasons',
    'Things', 'Way', 'Ways', 'Fact', 'Facts', 'Review', 'Ending', 'Explained', 'Deep',
    'Dive', 'Inside', 'Making', 'Filmed', 'Shot', 'Scenes', 'Scene', 'Movie', 'Movies',
    'Film', 'Films', 'Blockbuster', 'Franchise', 'Trilogy', 'Sequel', 'Prequel', 'Original',
    'Legacy', 'Milestone', 'Anniversary', 'Remake', 'Reboot', 'Pirates', 'Black', 'Pearl',
    'Dead', 'Chest', 'Curse', 'Tides', 'Worlds', 'Stranger', 'Dark', 'Knight', 'Rise', 'Fall',
    'Red', 'Redemption', 'Game', 'Games', 'Video', 'Gaming', 'Hero', 'Villain', 'Captain',
    'Storyline', 'Plot', 'Script', 'Dialogue', 'Cinematography', 'Soundtrack', 'Box', 'Office',
    'Gross', 'Budget', 'Audience', 'Audiences', 'Fans', 'Fan', 'Critics', 'Reviewers',
    'Streaming', 'Disney', 'Warner', 'Bros', 'Sony', 'Marvel', 'Universal', 'Paramount',
    'Cinema', 'Theater', 'Theaters', 'Decade', 'Decades', 'Across', 'Forever', 'Remember',
    'Memories', 'Memory', 'Nostalgia', 'Nostalgic', 'Masterpiece', 'Triumph', 'Journey',
    'Voyage', 'Quest', 'Epic', 'Action', 'Thriller', 'Fantasy', 'Musical', 'Documentary',
    'Animation', 'Animated', 'High', 'Seas', 'Ocean', 'Ship', 'Ships', 'Treasure', 'Gold',
    'Island', 'Islands', 'Return', 'Back', 'Future', 'Past', 'Present', 'Long', 'Short',
    'True', 'False', 'Real', 'Fake', 'Good', 'Bad', 'Great', 'Hard', 'Easy', 'Better'
  ]);

  const stopPhrases = new Set([
    'santa monica', 'sandy lane', 'beverly hills', 'palm springs', 'bora bora',
    'saint tropez', 'notting hill', 'new york', 'los angeles', 'miami beach',
    'french riviera', 'cabo san lucas', 'lake como', 'west hollywood', 'west london',
    'south of france', 'byron bay', 'die hard', 'pulp fiction', 'sixth sense',
    'legally blonde', 'morning show', 'dirty dancing', 'ferris bueller', 'big little lies',
    'hello sunshine', 'daily mail', 'page six', 'people magazine', 'golden globes',
    'academy awards', 'real housewives', 'dramatic full facelift', 'plastic surgery',
    'sagging jawline', 'emotional moment', 'heartbreaking update', 'grand adventure',
    'years later', 'black pearl', 'dead man', 'box office', 'red dead', 'dead redemption',
    'film franchise', 'action movie', 'adventure film', 'silver screen', 'big screen',
    'pop culture', 'behind scenes', 'fan favorite', 'cult classic', 'high seas'
  ]);

  const isWednesdayShowContext = /\b(Nevermore|Addams|Ortega|Enid|Morticia|Ophelia|Pugsley|Gomez)\b/i.test(
    `${sample} ${cleanTitle}`
  );
  if (!isWednesdayShowContext) {
    stopWords.add('Wednesday');
  }

  const exPartnerSet = new Set<string>();
  const exRegex =
    /\b(?:split|divorce|divorced|separated|separation|parted\s+ways)\s+from\s+(?:[a-z-]+\s+){0,3}([A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{1,15}\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15})/gi;
  let exMatch: RegExpExecArray | null;
  while ((exMatch = exRegex.exec(sample)) !== null) {
    exPartnerSet.add(exMatch[1].trim());
  }

  const stats = new Map<
    string,
    { count: number; firstIdx: number; bioBoost: number; isCompanion: boolean }
  >();

  const companionRegex =
    /\b(?:with|alongside|beside|and)\s+(?:her|his|their)?\s*(?:new\s+|longtime\s+)?(?:husband|wife|partner|boyfriend|girlfriend|fiance|fiancée|companion|beau)\s*(?:,\s*(?:\d{2}-year-old\s+)?(?:[a-z-]+\s+){0,3})?([A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{1,15}(?:\s+(?:de|van|von|del|da|di|la|le))?\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15}(?:\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15})?)/g;
  const companionSet = new Set<string>();
  let cm: RegExpExecArray | null;
  while ((cm = companionRegex.exec(sample.slice(0, 1400))) !== null) {
    const cName = cm[1]
      .trim()
      .split(/\s+/)
      .filter((p) => !stopWords.has(p))
      .slice(0, 4)
      .join(' ');
    if (cName.split(/\s+/).length >= 2 && !stopPhrases.has(cName.toLowerCase())) {
      companionSet.add(cName);
    }
  }

  const nameAgeAfterRegex =
    /\b([A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{1,15}(?:\s+(?:de|van|von|del|da|di|la|le))?\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15}(?:\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15})?)\s*,\s*\d{2}\b/g;
  let nam: RegExpExecArray | null;
  while ((nam = nameAgeAfterRegex.exec(sample.slice(0, 1400))) !== null) {
    const rawName = nam[1].trim();
    const cleanParts = rawName.split(/\s+/).filter((p) => !stopWords.has(p.replace(/['’]s$/i, '')));
    if (cleanParts.length < 2) continue;
    const candidate = cleanParts.slice(0, 4).join(' ');
    if (stopPhrases.has(candidate.toLowerCase())) continue;
    const isComp = companionSet.has(candidate);
    const prev = stats.get(candidate) || {
      count: 0,
      firstIdx: nam.index,
      bioBoost: 0,
      isCompanion: isComp,
    };
    prev.bioBoost += isComp ? 18 : 48;
    if (isComp) prev.isCompanion = true;
    stats.set(candidate, prev);
  }

  const bioRegex =
    /(?:(\d{2}-year-old(?:\s+[a-zA-Z-]+){0,4})|(?:representative\s+for|breakout\s+star|personality|actor|actress|singer|model|supermodel|star|frontman|mastermind|financier|surgeon|mother|father|icon|legend|winner|daughter|son|director|showrunners?|executive)(?:\s+[a-zA-Z-]+){0,2})\s*,?\s+(?:Dr\.\s+)?([A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{1,15}(?:\s+(?:de|van|von|del|da|di|la|le))?\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15}(?:\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15})?)/g;
  let bm: RegExpExecArray | null;
  while ((bm = bioRegex.exec(sample)) !== null) {
    const rawName = bm[2].trim();
    const parts = rawName.split(/\s+/);
    const cleanParts = parts.filter((p) => !stopWords.has(p.replace(/['’]s$/i, '')));
    if (cleanParts.length < 2) continue;
    const candidate = cleanParts.slice(0, 4).join(' ');
    if (stopPhrases.has(candidate.toLowerCase())) continue;
    const isComp = companionSet.has(candidate);
    const prev = stats.get(candidate) || {
      count: 0,
      firstIdx: bm.index,
      bioBoost: 0,
      isCompanion: isComp,
    };
    prev.bioBoost += isComp ? 18 : 44;
    if (isComp) prev.isCompanion = true;
    stats.set(candidate, prev);
  }

  const regex =
    /\b([A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{1,15}(?:\s+(?:de|van|von|del|da|di|la|le))?(?:\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15}){1,2})\b/g;
  let m: RegExpExecArray | null;
  const textToScan =
    sample.length >= 100
      ? `${sample} ${imgAltText}`.trim()
      : `${sample} ${imgAltText} ${cleanTitle}`.trim();
  while ((m = regex.exec(textToScan)) !== null) {
    const rawName = m[1].replace(/['’]s$/i, '').trim();
    const parts = rawName.split(/\s+/);
    const capParts = parts.filter((p) => !/^(de|van|von|del|da|di|la|le)$/i.test(p));
    if (capParts.some((p) => stopWords.has(p) || stopWords.has(p.replace(/['’]s$/i, '')))) continue;
    if (capParts.length < 2) continue;
    const candidate = parts.join(' ');
    if (stopPhrases.has(candidate.toLowerCase())) continue;
    const isComp = companionSet.has(candidate);
    const prev = stats.get(candidate) || {
      count: 0,
      firstIdx: m.index,
      bioBoost: 0,
      isCompanion: isComp,
    };
    prev.count += 1;
    if (isComp) prev.isCompanion = true;
    stats.set(candidate, prev);
  }

  const lowerCleanTitle = cleanTitle.toLowerCase();
  for (const [fullName, info] of stats.entries()) {
    if (lowerCleanTitle.includes(fullName.toLowerCase())) {
      info.bioBoost += 22;
    }
    const tokens = fullName.split(/\s+/);
    const lastName = tokens[tokens.length - 1];
    if (lastName && lastName.length >= 4 && !stopWords.has(lastName)) {
      const escapedLast = lastName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const lastRegex = new RegExp(`(?<![a-zA-Z-])${escapedLast}(?![a-zA-Z-])`, 'g');
      const totalLastMentions = (sample.match(lastRegex) || []).length;
      if (totalLastMentions > info.count) {
        info.bioBoost += Math.min(35, (totalLastMentions - info.count) * 7);
      }
    }
  }

  const rankedEntries = [...stats.entries()].sort((a, b) => {
    const leadBonusA = a[1].firstIdx < 80 ? 48 : a[1].firstIdx < 280 ? 36 : a[1].firstIdx < 550 ? 20 : 0;
    const leadBonusB = b[1].firstIdx < 80 ? 48 : b[1].firstIdx < 280 ? 36 : b[1].firstIdx < 550 ? 20 : 0;
    const compPenaltyA = a[1].isCompanion ? -28 : 0;
    const compPenaltyB = b[1].isCompanion ? -28 : 0;
    const exPenaltyA = exPartnerSet.has(a[0]) ? -50 : 0;
    const exPenaltyB = exPartnerSet.has(b[0]) ? -50 : 0;
    const scoreA = a[1].count * 12 + a[1].bioBoost + leadBonusA + compPenaltyA + exPenaltyA;
    const scoreB = b[1].count * 12 + b[1].bioBoost + leadBonusB + compPenaltyB + exPenaltyB;
    return scoreB - scoreA;
  });

  const rankedPeople = rankedEntries.map((e) => e[0]);

  let fallbackShowSubject = '';
  if (isWednesdayShowContext && rankedPeople.length === 0) {
    if (/\bJenna\s+Ortega\b/i.test(sample)) fallbackShowSubject = 'Jenna Ortega';
    else if (/\bEnid\b/i.test(sample)) fallbackShowSubject = 'Wednesday Addams and Enid Sinclair';
    else if (/\bPugsley\b/i.test(sample)) fallbackShowSubject = 'Wednesday and Pugsley Addams';
    else if (/\bThing\b/i.test(sample)) fallbackShowSubject = 'Wednesday Addams and Thing';
    else fallbackShowSubject = 'Wednesday Addams';
  }

  const cleanUserKw = String(userKeyword || '').trim();
  const isInvalidUserKw =
    !cleanUserKw ||
    cleanUserKw.split(/\s+/).length > 4 ||
    stopPhrases.has(cleanUserKw.toLowerCase()) ||
    /\?|\b(spotted|soaking|beach|recognize|who|what|where|when|why|how|model|actress|actor|star|celebrity|outfits|turns|heads|look|like|can|you|her|him|them|familiar|face|sunny|carefree|stylish|moment|facelift|patient|endure|pain|grand|adventure|feels|years|later|more|than|still|pirates|caribbean|movie|movies|film|films|classic|legacy|reasons|secrets|review|ending|explained|franchise|box\s+office)\b/i.test(
      cleanUserKw
    );

  const primaryPerson =
    rankedPeople[0] ||
    fallbackShowSubject ||
    (!isInvalidUserKw ? cleanUserKw : '') ||
    '';

  const secondaryEntry = rankedEntries.find(
    ([p, info]) =>
      p !== primaryPerson &&
      !exPartnerSet.has(p) &&
      !/^(Sports Illustrated|Daily Mail|Page Six|People Magazine|Golden Globes|Academy Awards)$/i.test(p) &&
      (info.isCompanion || info.bioBoost > 0 || (info.firstIdx < 650 && info.count >= 2)) &&
      !primaryPerson.toLowerCase().includes(p.toLowerCase()) &&
      !p.toLowerCase().includes(primaryPerson.toLowerCase())
  );
  const secondaryPerson = secondaryEntry ? secondaryEntry[0] : '';

  const supportingEntities = rankedEntries
    .map((e) => e[0])
    .filter((p) => p !== primaryPerson && p !== secondaryPerson && !exPartnerSet.has(p))
    .slice(0, 8);

  const visualSceneText = `${imgAltText} ${sample.slice(0, 2200)}`.toLowerCase();
  const outfitKeywords: string[] = [];
  const outfitRegex =
    /\b((?:all-white|snakeskin(?:-print)?|burgundy|vibrant\s+red|vibrant\s+blue|monochromatic\s+black|sharp\s+black|sleek\s+black|minimal\s+black|white|black|red|blue|gold|shimmering\s+gold|glittering\s+gold|shimmer-drenched\s+gold|floral|striped|pink|hot\s+pink|mustard-yellow|green|yellow|navy|chic|skimpy|tiny|polka-dot|leopard(?:-print)?|animal-print|denim|slouchy\s+denim|leather|lace|sheer|sequin|silver|dark|gothic)\s+(?:two-piece\s+bikini|one-piece\s+swimsuit|bikini|swimsuit|bathing\s+suit|swim\s+shorts|swim\s+trunks|athletic\s+shorts|shorts|trunks|dress|gown|mini\s+dress|summer\s+dress|crop\s+top|tank\s+top|sports\s+bra|t-shirt|tee|shirt|top|jacket|coat|suit|silhouette|jeans|joggers|trousers|pants|skirt|outfit|ensemble|wardrobe|cap|ring))\b/gi;
  let om: RegExpExecArray | null;
  while ((om = outfitRegex.exec(visualSceneText)) !== null) {
    const phrase = om[1]
      .replace(/^(sharp|sleek|minimal|monochromatic)\s+/i, '')
      .replace(/\s+silhouette$/i, ' swimsuit')
      .replace(/\s+/g, ' ')
      .trim();
    if (!outfitKeywords.includes(phrase) && outfitKeywords.length < 5) {
      outfitKeywords.push(phrase);
    }
  }

  const contentLower = sample.toLowerCase();
  const locationGlossary = [
    'sandy lane', 'barbados', 'bahamas', 'bora bora', 'saint-tropez', 'french riviera',
    'mediterranean', 'south of france', 'notting hill', 'west london', 'west hollywood',
    'london', 'malibu', 'venice beach', 'long beach', 'new york city', 'new york',
    'manhattan', 'nashville', 'miami beach', 'miami', 'cabo', 'caribbean', 'cannes',
    'paris', 'eiffel tower', 'dublin', 'ireland', 'venice', 'italy', 'beverly hills',
    'los angeles', 'byron bay', 'greenwich', 'connecticut', 'nevermore academy'
  ];
  const matchedLocations: { loc: string; firstPos: number }[] = [];
  for (const loc of locationGlossary) {
    const pos = contentLower.indexOf(loc);
    if (pos !== -1) {
      matchedLocations.push({ loc, firstPos: pos });
    }
  }
  matchedLocations.sort((a, b) => a.firstPos - b.firstPos);
  const locationKeywords: string[] = [];
  for (const item of matchedLocations) {
    if (
      locationKeywords.length < 5 &&
      !locationKeywords.some((existing) => existing.includes(item.loc) || item.loc.includes(existing))
    ) {
      locationKeywords.push(item.loc);
    }
  }

  const timeframeKeywords: string[] = [];
  const timeRegex =
    /\b((?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),\s+[A-Z][a-z]+\s+\d{1,2},\s+\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}|(?:this\s+past\s+|in\s+)(?:January|February|March|April|May|June|July|August|September|October|November|December)|Season\s+\d+|19\d\d|20\d\d)\b/gi;
  let tm: RegExpExecArray | null;
  while ((tm = timeRegex.exec(sample)) !== null) {
    const tf = tm[1].replace(/^this\s+past\s+|^in\s+/i, '').trim();
    if (!timeframeKeywords.includes(tf) && timeframeKeywords.length < 5) {
      timeframeKeywords.push(tf);
    }
  }

  const affirmativeContentLower = contentLower.replace(
    /\b(?:away\s+from|far\s+from|instead\s+of|rather\s+than|unlike|outside\s+of|avoiding|skipping)\s+[^.,;!\n]{3,70}/gi,
    ' '
  );

  const eventGlossary = [
    'baywatch', 'on set', 'beach set', 'reboot', 'lifeguard', 'miami swim week',
    'bikini', 'swimsuit', 'bathing suit', 'yacht', 'beach', 'boat', 'pregnant',
    'pregnancy', 'baby bump', 'stroll', 'lunch', 'brunch', 'kiss', 'kisses',
    'motorcycle', 'red carpet', 'vacation', 'getaway', 'holiday', 'filming',
    'season 3', 'cast', 'premiere', 'talk show', 'interview'
  ];
  const eventKeywords: string[] = [];
  for (const ev of eventGlossary) {
    const escaped = ev.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const evRe = new RegExp(`\\b${escaped}\\b`, 'i');
    if (
      evRe.test(affirmativeContentLower) &&
      eventKeywords.length < 5 &&
      !outfitKeywords.some((o) => o === ev)
    ) {
      eventKeywords.push(ev);
    }
  }

  const leadStorySample = `${cleanTitle} ${sample.slice(0, 1200)}`.toLowerCase();
  const storylineGlossary = [
    'frontotemporal dementia', 'dementia', 'aphasia', 'health update', 'health',
    'speak and walk', 'lost the ability', 'deep plane facelift', 'full facelift',
    'facelift', 'plastic surgery', 'cosmetic surgery', 'sagging jawline', 'turkey neck',
    'wrinkles', 'aging naturally', 'aging', 'selling her artwork', 'selling artwork',
    'handmade paintings', 'artwork', 'street fair', 'late 27-year-old son', 'late son',
    'tragic passing', 'grief', 'heartbroken', 'romance', 'marriage', 'walk down the aisle',
    'baywatch', 'reboot', 'beach set', 'black swimsuit', 'venice beach'
  ];
  const storylineKeywords: string[] = [];
  for (const sk of storylineGlossary) {
    const escaped = sk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const skRe = new RegExp(`\\b${escaped}\\b`, 'i');
    if (skRe.test(leadStorySample) && storylineKeywords.length < 6) {
      if (!storylineKeywords.some((existing) => existing.includes(sk) || sk.includes(existing))) {
        storylineKeywords.push(sk);
      }
    }
  }

  const strippedHeadline = cleanTitle
    .replace(/\b(?:can|do|would)\s+you\s+recognize\s+(?:her|him|them|this\s+[a-z\s]+)\??/gi, '')
    .replace(/\b(?:leaves\s+everyone\s+talking|and\s+not\s+everyone\s+understands\s+(?:her|his)\s+choice|a\s+surprising\s+new\s+chapter\s+in\s+(?:her|his)\s+life)\b!?/gi, '')
    .replace(/["“”'’?!:;—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const headlineIgnoreSet = new Set([
    'the', 'and', 'for', 'with', 'near', 'from', 'into', 'onto', 'over', 'after', 'before',
    'about', 'that', 'this', 'what', 'when', 'where', 'which', 'while', 'why', 'how', 'who',
    'her', 'his', 'their', 'she', 'he', 'they', 'them', 'him', 'you', 'your', 'our', 'has',
    'have', 'had', 'was', 'were', 'are', 'been', 'being', 'almost', 'may', 'never', 'end',
    'such', 'spotted', 'soaking', 'sun', 'model', 'actress', 'actor', 'star', 'celebrity',
    'moments', 'moment', 'emotional', 'heartbreaking', 'surprising', 'new', 'chapter', 'life'
  ]);
  const personNameTokensLower = new Set(
    `${primaryPerson} ${secondaryPerson} ${supportingEntities.join(' ')}`
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
  );
  for (const w of strippedHeadline.toLowerCase().split(/\s+/)) {
    const cleanW = w.replace(/^['’]+|['’]+$/g, '').replace(/['’]s$/i, '');
    if (
      cleanW.length >= 4 &&
      !headlineIgnoreSet.has(cleanW) &&
      !personNameTokensLower.has(cleanW) &&
      !storylineKeywords.some((sk) => sk.includes(cleanW)) &&
      storylineKeywords.length < 7
    ) {
      storylineKeywords.push(cleanW);
    }
  }

  const isChildStory = /\b(daughter|son|children|teenager|18-year-old|27-year-old)\b/i.test(
    `${cleanTitle} ${sample.slice(0, 500)}`
  );
  const featuredFamilyEntity = isChildStory ? supportingEntities[0] || '' : '';

  const ageMatch = `${cleanTitle} ${sample.slice(0, 400)}`.match(/\b(\d{2})-year-old\b|\bat\s+(\d{2})\b/i);
  const agePhrase = ageMatch ? `${ageMatch[1] || ageMatch[2]} year old` : '';

  const eventWords = [
    ...storylineKeywords.slice(0, 3),
    ...eventKeywords.slice(0, 2),
    ...outfitKeywords.slice(0, 2),
    ...locationKeywords.slice(0, 2),
  ].slice(0, 7);

  const youtubeSearchQueries: string[] = [];
  if (primaryPerson) {
    const q1 = [
      primaryPerson,
      secondaryPerson || featuredFamilyEntity,
      ...storylineKeywords.slice(0, 2),
      ...(storylineKeywords.length === 0 ? eventWords.slice(0, 2) : []),
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
    if (q1) youtubeSearchQueries.push(q1);

    if (
      strippedHeadline.length >= 15 &&
      !/\bmodel\s+spotted\s+soaking\b/i.test(cleanTitle)
    ) {
      const headlineQ = [
        !strippedHeadline.toLowerCase().includes(primaryPerson.toLowerCase()) ? primaryPerson : '',
        featuredFamilyEntity &&
        !strippedHeadline.toLowerCase().includes(featuredFamilyEntity.toLowerCase())
          ? featuredFamilyEntity
          : '',
        strippedHeadline.split(/\s+/).slice(0, 9).join(' '),
      ]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (headlineQ && !youtubeSearchQueries.includes(headlineQ)) {
        youtubeSearchQueries.push(headlineQ);
      }
    }

    const q3 = [
      primaryPerson,
      featuredFamilyEntity || secondaryPerson,
      ...(eventKeywords.length > 0 ? eventKeywords.slice(0, 2) : storylineKeywords.slice(0, 2)),
      locationKeywords[0] || '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
    if (q3 && !youtubeSearchQueries.includes(q3)) {
      youtubeSearchQueries.push(q3);
    }
  } else {
    const nonCelebQ1 = [agePhrase, ...storylineKeywords.slice(0, 3), 'transformation']
      .filter(Boolean)
      .join(' ')
      .trim();
    if (nonCelebQ1) youtubeSearchQueries.push(nonCelebQ1);
    if (strippedHeadline) youtubeSearchQueries.push(strippedHeadline);
  }

  let articleCategory: ArticleContextProfile['articleCategory'] = 'celebrity_romance_vacation';
  if (
    /\b(season\s+\d|filming|showrunners?|casting|cast\b|nevermore|addams\s+family|netflix|premiere\s+date|executive\s+produce|series|episodes?|reboot|on\s+set|beach\s+set|baywatch)\b/i.test(
      affirmativeContentLower
    )
  ) {
    articleCategory = 'screen_production';
  } else if (
    /\b(died\s+in|years\s+later|\d{2}\s+years|\d{2}(?:th|st|nd|rd)\s+anniversary|anniversary|retrospective|look\s+back|classic\s+(?:film|movie)|fun\s+facts|premiered\s+.*(?:19|20)\d\d|archival|throwback|decades?\s+ago|final\s+year\s+of\s+his\s+life|born\s+in\s+19\d\d|legacy)\b/i.test(
      affirmativeContentLower
    )
  ) {
    articleCategory = 'retrospective_feature';
  } else if (
    /\b(jimmy\s+kimmel|talk\s+show|late-night|studio\s+in\s+los\s+angeles|red\s+carpet|gala|premiere)\b/i.test(
      affirmativeContentLower
    ) &&
    !/\b(yacht|beach|bikini|bathing\s+suit|swim\s+shorts|selling\s+her\s+artwork|street)\b/i.test(
      affirmativeContentLower
    )
  ) {
    articleCategory = 'red_carpet_event';
  } else if (
    /\b(stroll|neighborhood|market|pavement|street|errands|lunch\s+date|ankle\s+support|foot\s+brace|selling\s+her\s+artwork)\b/i.test(
      affirmativeContentLower
    ) &&
    !/\b(yacht|beach|bikini|bathing\s+suit|swim\s+shorts|ocean|surf|coastline)\b/i.test(
      affirmativeContentLower
    )
  ) {
    articleCategory = 'city_neighborhood_outing';
  }

  const subjectDisplay = secondaryPerson
    ? `${primaryPerson} and ${secondaryPerson}`
    : primaryPerson || strippedHeadline.split(/\s+/).slice(0, 5).join(' ') || 'the featured story';

  const combinedSearchQuery =
    youtubeSearchQueries[0] ||
    [
      primaryPerson || (isWednesdayShowContext ? 'Wednesday Addams Jenna Ortega' : ''),
      secondaryPerson,
      eventKeywords[0] || storylineKeywords[0] || '',
      outfitKeywords[0] || '',
      locationKeywords[0] || '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

  return {
    primaryPerson: primaryPerson || (isWednesdayShowContext ? 'Wednesday Addams' : ''),
    secondaryPerson,
    supportingEntities,
    outfitKeywords,
    locationKeywords,
    timeframeKeywords,
    eventKeywords,
    eventWords,
    storylineKeywords,
    youtubeSearchQueries,
    articleCategory,
    subjectDisplay,
    combinedSearchQuery: combinedSearchQuery || primaryPerson || strippedHeadline,
  };
}

/**
 * Dùng Gemini 4 Hydrogen (khi có GEMINI_API_KEY) để nhận diện chính xác TÊN DIỄN VIÊN, NHÂN VẬT, BỘ PHIM/DỰ ÁN
 * và sinh truy vấn tìm ảnh Bing Images chính xác (tránh nhầm cụm từ tiêu đề như "Grand Adventure" thành tên diễn viên).
 */
export async function enrichArticleContextWithGemini(
  baseProfile: ArticleContextProfile,
  opts: {
    title?: string;
    articleText?: string;
    explicitQuery?: string;
    existingImages?: ScrapedArticleImage[];
  }
): Promise<ArticleContextProfile> {
  const cleanExplicit = String(opts.explicitQuery || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[^\p{L}\p{N}\s.'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const imgHints = Array.isArray(opts.existingImages)
    ? opts.existingImages
        .slice(0, 6)
        .map((im) => `${String(im.alt || '').trim()} (${String(im.url || '').split('/').pop() || ''})`)
        .filter(Boolean)
        .join(' | ')
    : '';

  const ai = createServerGeminiClient();
  let nextProfile: ArticleContextProfile = { ...baseProfile };

  if (ai) {
    try {
      const titleStr = String(opts.title || '').trim().slice(0, 220);
      const bodyStr = String(opts.articleText || '')
        .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
        .replace(/<\/(p|h[1-6]|li|div|blockquote)>/gi, '\n')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 6500);

      if (titleStr || bodyStr || cleanExplicit || imgHints) {
        const hasExplicitTarget = Boolean(cleanExplicit && cleanExplicit.split(/\s+/).length <= 10);
        const prompt = [
          'You are an entertainment photo researcher. Read the FULL article content carefully to identify the real actors, characters, and movie/show/event so we can search Bing Images for accurate photos.',
          'CRITICAL RULES:',
          '- primaryPerson MUST be the main real actor/celebrity full name discussed in the article (e.g. "Johnny Depp", "Sydney Sweeney", "Jenna Ortega").',
          '- supportingPeople must list ALL key real actors/celebrities mentioned in the article (ordered by prominence).',
          '- NEVER output headline adjectives, verbs, or generic movie phrases (like "Grand Adventure", "Years Later", "Classic Film") as a person name.',
          '- If the article focuses on a movie/franchise (e.g. "Pirates of the Caribbean"), identify the lead actor (e.g. "Johnny Depp"), iconic character ("Jack Sparrow"), co-stars ("Orlando Bloom", "Keira Knightley", "Geoffrey Rush"), and projectOrMovie ("Pirates of the Caribbean").',
          hasExplicitTarget
            ? `- USER EXPLICIT OVERRIDE: The user specifically typed "${cleanExplicit}" to search photos for. All 5 visualSearchQueries MUST focus directly on finding real photos of "${cleanExplicit}" (optionally paired with the relevant movie/show if "${cleanExplicit}" is part of it).`
            : '- visualSearchQueries must contain 5 short, clean English photo search queries tailored to finding real photographs of the main actor/cast in this exact article context on Bing Images.',
          hasExplicitTarget ? `User explicit actor/query: ${cleanExplicit}` : '',
          titleStr ? `Article Title: ${titleStr}` : '',
          imgHints ? `Existing Image Hints: ${imgHints.slice(0, 600)}` : '',
          bodyStr ? `Article Content:\n${bodyStr}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');

        const resp = await runGeminiJsonInteraction(ai, {
          input: prompt,
          models: DEFAULT_GEMINI_TEXT_MODELS,
          thinkingLevel: 'low',
          timeoutMs: 4500,
          schema: {
            type: 'object',
            properties: {
              primaryPerson: { type: 'string' },
              secondaryPerson: { type: 'string' },
              supportingPeople: { type: 'array', items: { type: 'string' } },
              characterOrRole: { type: 'string' },
              projectOrMovie: { type: 'string' },
              visualSearchQueries: { type: 'array', items: { type: 'string' } },
            },
            required: ['primaryPerson', 'visualSearchQueries'],
          },
        }).catch(() => null);
        if (resp && resp.text) {
          const parsed = JSON.parse(resp.text);
          const aiPrimary = String(parsed.primaryPerson || '').trim();
          const aiSecondary = String(parsed.secondaryPerson || '').trim();
          const aiChar = String(parsed.characterOrRole || '').trim();
          const aiProject = String(parsed.projectOrMovie || '').trim();
          const aiSupporting = Array.isArray(parsed.supportingPeople)
            ? parsed.supportingPeople.map((s: any) => String(s || '').trim()).filter(Boolean)
            : [];
          const aiQueries = Array.isArray(parsed.visualSearchQueries)
            ? parsed.visualSearchQueries.map((s: any) => String(s || '').trim()).filter(Boolean)
            : [];

          const combinedDetected = [
            aiPrimary,
            aiSecondary,
            ...aiSupporting,
            baseProfile.primaryPerson,
            baseProfile.secondaryPerson,
            ...baseProfile.supportingEntities,
          ]
            .map((s) => String(s || '').trim())
            .filter((s) => s.length >= 3);
          const dedupDetected: string[] = [];
          const seenLow = new Set<string>();
          for (const p of combinedDetected) {
            const k = p.toLowerCase();
            if (!seenLow.has(k)) {
              seenLow.add(k);
              dedupDetected.push(p);
            }
          }
          nextProfile.detectedPeople = dedupDetected.slice(0, 6);

          const isExplicitDifferentFromAiPrimary =
            hasExplicitTarget &&
            aiPrimary &&
            !aiPrimary.toLowerCase().includes(cleanExplicit.toLowerCase()) &&
            !cleanExplicit.toLowerCase().includes(aiPrimary.toLowerCase());

          if (hasExplicitTarget) {
            nextProfile.primaryPerson = cleanExplicit;
          } else if (aiPrimary) {
            nextProfile.primaryPerson = aiPrimary;
          }

          if (!isExplicitDifferentFromAiPrimary) {
            if (aiSecondary && aiSecondary.toLowerCase() !== nextProfile.primaryPerson.toLowerCase()) {
              nextProfile.secondaryPerson = aiSecondary;
            }
            if (aiChar) nextProfile.characterOrRole = aiChar;
          } else {
            nextProfile.secondaryPerson = '';
            nextProfile.characterOrRole = '';
          }

          if (aiProject) nextProfile.projectOrMovie = aiProject;
          if (aiSupporting.length > 0) {
            nextProfile.supportingEntities = [
              ...new Set([...aiSupporting, ...nextProfile.supportingEntities]),
            ].slice(0, 8);
          }
          if (aiQueries.length > 0) {
            nextProfile.aiVisualQueries = aiQueries.slice(0, 6);
          }
          if (aiProject) {
            nextProfile.articleCategory =
              baseProfile.articleCategory === 'retrospective_feature'
                ? 'retrospective_feature'
                : 'screen_production';
          }
          nextProfile.subjectDisplay = nextProfile.secondaryPerson
            ? `${nextProfile.primaryPerson} and ${nextProfile.secondaryPerson}`
            : nextProfile.primaryPerson || nextProfile.subjectDisplay;
          nextProfile.combinedSearchQuery =
            (nextProfile.aiVisualQueries && nextProfile.aiVisualQueries[0]) ||
            [nextProfile.primaryPerson, nextProfile.characterOrRole, nextProfile.projectOrMovie]
              .filter(Boolean)
              .join(' ')
              .trim() ||
            nextProfile.combinedSearchQuery;
        }
      }
    } catch {
      // Fallback safely to deterministic heuristic profile
    }
  }

  if (!nextProfile.detectedPeople || nextProfile.detectedPeople.length === 0) {
    const fallbackDetected = [
      baseProfile.primaryPerson,
      baseProfile.secondaryPerson,
      ...baseProfile.supportingEntities,
    ]
      .map((s) => String(s || '').trim())
      .filter((s) => s.length >= 3);
    nextProfile.detectedPeople = [...new Set(fallbackDetected)].slice(0, 6);
  }

  if (cleanExplicit && cleanExplicit.split(/\s+/).length <= 10) {
    nextProfile.primaryPerson = cleanExplicit;
    if (
      nextProfile.secondaryPerson &&
      nextProfile.secondaryPerson.toLowerCase() !== cleanExplicit.toLowerCase() &&
      !nextProfile.aiVisualQueries?.some((q) => q.toLowerCase().includes(cleanExplicit.toLowerCase()))
    ) {
      nextProfile.secondaryPerson = '';
    }
    const extraExplicitQueries = [
      [cleanExplicit, nextProfile.projectOrMovie].filter(Boolean).join(' ').trim(),
      cleanExplicit,
      `${cleanExplicit} photos`,
      `${cleanExplicit} portrait red carpet`,
    ].filter(Boolean);
    nextProfile.aiVisualQueries = [
      ...new Set([
        ...extraExplicitQueries,
        ...(nextProfile.aiVisualQueries || []).filter((q) =>
          q.toLowerCase().includes(cleanExplicit.toLowerCase().split(/\s+/)[0])
        ),
      ]),
    ].slice(0, 7);
    nextProfile.combinedSearchQuery = nextProfile.aiVisualQueries[0] || cleanExplicit;
  }

  return nextProfile;
}

/**
 * Đối chiếu ảnh đã có trong bài (trang phục, bối cảnh, nhân vật, bộ ảnh gốc) để tìm ảnh ngoài TƯƠNG TỰ & CÙNG SỰ KIỆN bổ sung
 */
export async function searchExternalRelatedImages(
  rawQuery: string,
  limit = 6,
  excludeKeys = new Set<string>(),
  contextProfile?: ArticleContextProfile
): Promise<ScrapedArticleImage[]> {
  const cleanQuery = String(rawQuery || '')
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\s.'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const effectiveProfile =
    contextProfile || analyzeArticleSubjectAndContext(cleanQuery, cleanQuery);

  const genericQueryNoiseRe =
    /^(model|actress|actor|star|celebrity|spotted|soaking|up|the|sun|at|beach|can|you|recognize|her|him|them|who|is|she|he|they|familiar|face|sunny|day|with|would|carefree|stylish|summer|moment|rare|candid|paparazzi|cast|and|creators|exclusive|story|news|photo|photos|grand|adventure|years|later|classic|movie|film)$/i;

  const fallbackQueryTokens = cleanQuery
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !genericQueryNoiseRe.test(w));

  const primaryPerson = (
    effectiveProfile.primaryPerson ||
    fallbackQueryTokens.slice(0, 3).join(' ')
  ).trim();
  const secondaryPerson = (effectiveProfile.secondaryPerson || '').trim();
  const characterOrRole = (effectiveProfile.characterOrRole || '').trim();
  const projectOrMovie = (effectiveProfile.projectOrMovie || '').trim();
  const aiVisualQueries = effectiveProfile.aiVisualQueries || [];
  const outfitKeywords = effectiveProfile.outfitKeywords || [];
  const locationKeywords = effectiveProfile.locationKeywords || [];
  const eventKeywords = effectiveProfile.eventKeywords || [];
  const timeframeKeywords = effectiveProfile.timeframeKeywords || [];
  const eventWords = effectiveProfile.eventWords || [];

  // Tuyệt đối không tìm kiếm nếu chưa xác định được tên nhân vật/phim
  if (!primaryPerson || genericQueryNoiseRe.test(primaryPerson)) {
    return [];
  }

  const supportingEntities = effectiveProfile.supportingEntities || [];
  const storylineKeywords = effectiveProfile.storylineKeywords || [];

  const specificEvent =
    projectOrMovie ||
    eventKeywords.find((e) => e !== 'beach' && e !== 'swimsuit' && e !== 'bikini') ||
    eventKeywords[0] ||
    supportingEntities[0] ||
    storylineKeywords[0] ||
    '';
  const secondaryEvent =
    eventKeywords.find((e) => e !== specificEvent) ||
    supportingEntities[1] ||
    storylineKeywords[1] ||
    '';

  const queries = [
    ...aiVisualQueries,
    [primaryPerson, characterOrRole, projectOrMovie].filter(Boolean).join(' ').trim(),
    [primaryPerson, projectOrMovie, 'movie still'].filter(Boolean).join(' ').trim(),
    [primaryPerson, secondaryPerson, projectOrMovie].filter(Boolean).join(' ').trim(),
    [
      primaryPerson,
      secondaryPerson,
      specificEvent,
      outfitKeywords[0],
      secondaryEvent === 'beach set' || secondaryEvent === 'on set' ? 'set' : locationKeywords[0],
    ]
      .filter(Boolean)
      .join(' ')
      .trim(),
    [
      primaryPerson,
      supportingEntities[0] || specificEvent,
      storylineKeywords[0] || outfitKeywords[0],
      timeframeKeywords[0] || '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim(),
    [primaryPerson, secondaryPerson, outfitKeywords[0], locationKeywords[0], specificEvent]
      .filter(Boolean)
      .join(' ')
      .trim(),
    ...(effectiveProfile.articleCategory === 'retrospective_feature'
      ? [
          [primaryPerson, projectOrMovie || supportingEntities[0], 'photos']
            .filter(Boolean)
            .join(' ')
            .trim(),
          [primaryPerson, characterOrRole || storylineKeywords[0], 'portrait']
            .filter(Boolean)
            .join(' ')
            .trim(),
        ]
      : [
          [
            primaryPerson,
            specificEvent,
            outfitKeywords[0],
            'celebmafia OR justjared OR dailymail OR hawtcelebs',
          ]
            .filter(Boolean)
            .join(' ')
            .trim(),
        ]),
    [primaryPerson, supportingEntities[0], projectOrMovie].filter(Boolean).join(' ').trim(),
    `${primaryPerson} photos`,
  ].filter(Boolean);

  const uniqueQueries = [...new Set(queries)].slice(0, 9);
  const pTokens = primaryPerson
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const sTokens = secondaryPerson
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  const charTokens = characterOrRole
    .toLowerCase()
    .replace(/^(captain|dr|mr|mrs|ms|sir|lord|lady)\s+/i, '')
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  const projTokens = projectOrMovie
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !/^(the|and|for|with|from|into|over|that|this)$/i.test(t));
  const outfitTokens = outfitKeywords
    .flatMap((w) => w.toLowerCase().split(/\s+/))
    .filter((t) => t.length >= 3);
  const locTokens = locationKeywords.map((w) => w.toLowerCase()).filter(Boolean);
  const evTokens = [
    ...eventKeywords,
    ...supportingEntities.slice(0, 2),
    ...storylineKeywords.slice(0, 3),
    ...projTokens.slice(0, 3),
  ]
    .flatMap((w) => w.toLowerCase().split(/\s+/))
    .filter((t) => t.length >= 3);

  const stockOrGenericBlockRe =
    /gettyimages\.|alamy\.|shutterstock\.|istockphoto\.|dreamstime\.|depositphotos\.|123rf\.|pond5\.|prettylittlething\.|shein\.|ido\.org\.tw|tiktok\.com\/api|pexels\.com|pixabay\.com|unsplash\.com|wallpaperaccess\.com|wallpapercave\.com|hdwallpapers|freepik\.com|vecteezy\.com|burst\.shopify\.com|kaboompics\.com|theplanetd\.com|cntraveler\.com|tripadvisor\.|booking\.com|expedia\.|coloring|clipart|[?&](Expires|Signature|AWSAccessKeyId|X-Amz-Signature)=/i;

  const isGameArticle = /\b(red dead redemption|rockstar games|video game|playstation|xbox|nintendo|grand theft auto|fortnite|minecraft)\b/i.test(
    `${projectOrMovie} ${cleanQuery}`
  );
  const offTopicGameNoiseRe =
    /\b(red dead redemption|rockstar games|grand theft auto|gta\s*v|arthur morgan|john marston|fortnite|minecraft|roblox|witcher|skyrim|cyberpunk)\b/i;

  const acceptedImageExtOrCdnRe =
    /\.(jpg|jpeg|png|webp)(\?|$)|(?:m\.media-amazon\.com|images-na\.ssl-images-amazon\.com|image\.tmdb\.org|upload\.wikimedia\.org|hips\.hearstapps\.com|ichef\.bbci\.co\.uk|static01\.nyt\.com|media\.vanityfair\.com|variety\.com|hollywoodreporter\.com|ew\.com|people\.com|dailymail\.co\.uk|pagesix\.com|collider\.com|screenrant\.com|deadline\.com|indiewire\.com|eonline\.com|usmagazine\.com|static\.wikia\.nocookie\.net)\//i;

  const normalizeFullResWpUrl = (rawImgUrl: string): string => {
    let cleaned = String(rawImgUrl || '').trim();
    if (cleaned.includes('/wp-content/uploads/')) {
      cleaned = cleaned.replace(
        /-\d{2,4}x\d{2,4}(?=\.(jpg|jpeg|png|webp|avif)(\?|$))/i,
        ''
      );
    }
    return cleaned;
  };

  const getNormKey = (u: string): string =>
    normalizeFullResWpUrl(u)
      .split('?')[0]
      .replace(/_thumbnail(?=\.[a-z]+$)/i, '')
      .replace(/-\d+x\d+(?=\.[a-z]+$)/i, '')
      .toLowerCase();

  const monthNames = [
    '', 'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ];
  const sourceDateHints: string[] = [];
  for (const exUrl of excludeKeys) {
    const ymMatch = String(exUrl || '').match(/\/(202\d)\/(0[1-9]|1[0-2])\//);
    if (ymMatch) {
      const yr = ymMatch[1];
      const moNum = parseInt(ymMatch[2], 10);
      const moName = monthNames[moNum];
      sourceDateHints.push(`/${yr}/${ymMatch[2]}/`);
      if (moName) {
        sourceDateHints.push(`${moName}-${yr}`);
        sourceDateHints.push(`${moName} ${yr}`);
      }
      break;
    }
  }
  for (const tf of timeframeKeywords) {
    const tfLower = tf.toLowerCase().trim();
    if (/^[a-z]+\s+202\d$/.test(tfLower)) {
      sourceDateHints.push(tfLower);
      sourceDateHints.push(tfLower.replace(/\s+/g, '-'));
    }
  }

  const colorTokenSet = new Set([
    'black', 'white', 'red', 'blue', 'green', 'yellow', 'pink', 'gold', 'silver',
    'floral', 'sheer', 'leather', 'denim', 'lace', 'sequin', 'striped', 'plaid',
    'beige', 'brown', 'purple', 'orange', 'navy', 'cream', 'khaki', 'burgundy', 'metallic'
  ]);
  const garmentSynonyms = [
    'swimsuit', 'suit', 'bikini', 'one-piece', 'swimwear', 'monokini', 'trunks',
    'dress', 'gown', 'skirt', 'top', 'shirt', 'blouse', 'jacket', 'coat', 'blazer',
    'sweater', 'cardigan', 'hoodie', 'jeans', 'pants', 'trousers', 'shorts', 'jumpsuit', 'bodysuit'
  ];

  const scoredCandidates: (ScrapedArticleImage & { score: number; purl: string })[] = [];
  const seen = new Set<string>(excludeKeys);
  const seenMd5 = new Set<string>();

  const hasWordToken = (text: string, token: string): boolean => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text);
  };

  const runBingQuery = async (q: string, firstOffset: number) => {
    try {
      const url = `https://www.bing.com/images/search?q=${encodeURIComponent(
        q
      )}&setmkt=en-US&setlang=en-US&cc=US&first=${firstOffset}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4200);
      const res = await fetch(url, {
        headers: {
          'User-Agent': SCRAPER_USER_AGENT,
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: '_EDGE_S=mkt=en-us; SRCHHPGUSR=SRCHLANG=en&WLS=2',
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (!res.ok) return;
      const html = await res.text();
      const matches = html.matchAll(/m="(\{[^"]+\})"/g);
      for (const m of matches) {
        try {
          const obj = JSON.parse(decodeHtmlEntities(m[1]));
          const rawMurl = String(obj.murl || '').trim();
          const imgUrl = normalizeFullResWpUrl(rawMurl);
          if (!imgUrl || isIgnorableImage(imgUrl)) continue;
          if (/\.(svg|gif|ico|html?|php|js|css|json)(\?|$)/i.test(imgUrl)) continue;
          if (!acceptedImageExtOrCdnRe.test(imgUrl)) continue;
          if (stockOrGenericBlockRe.test(imgUrl) || stockOrGenericBlockRe.test(String(obj.purl || ''))) {
            continue;
          }

          const normKey = getNormKey(imgUrl);
          if (seen.has(normKey)) continue;
          if (obj.md5 && seenMd5.has(String(obj.md5))) continue;

          const titleText = decodeHtmlEntities(String(obj.t || obj.desc || ''))
            .replace(/[\uE000-\uF8FF]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
          const purl = String(obj.purl || '');
          const hay = `${titleText} ${purl} ${imgUrl}`.toLowerCase();

          if (!isGameArticle && offTopicGameNoiseRe.test(hay)) continue;

          const hasFullPrimary =
            Boolean(primaryPerson) && hay.includes(primaryPerson.toLowerCase());
          const hasAllPTokens = pTokens.length > 0 && pTokens.every((tk) => hay.includes(tk));
          const hasCharAndProject =
            charTokens.length >= 2 &&
            projTokens.length >= 1 &&
            charTokens.every((tk) => hay.includes(tk)) &&
            projTokens.some((tk) => hay.includes(tk));
          const hasSecondaryAndProject =
            sTokens.length >= 2 &&
            projTokens.length >= 1 &&
            sTokens.every((tk) => hay.includes(tk)) &&
            projTokens.some((tk) => hay.includes(tk));

          if (!hasFullPrimary && !hasAllPTokens && !hasCharAndProject && !hasSecondaryAndProject) {
            continue;
          }

          let score = hasFullPrimary ? 70 : hasAllPTokens ? 54 : 46;

          if (projTokens.length > 0 && projTokens.every((tk) => hay.includes(tk))) {
            score += 42;
          } else if (projTokens.length > 0 && projTokens.some((tk) => hay.includes(tk))) {
            score += 20;
          }

          if (charTokens.length > 0 && charTokens.every((tk) => hay.includes(tk))) {
            score += 34;
          }

          if (secondaryPerson && hay.includes(secondaryPerson.toLowerCase())) score += 55;
          else if (sTokens.length > 0 && sTokens.every((tk) => hay.includes(tk))) score += 38;

          const uniqueEvMatched = new Set<string>();
          for (const et of evTokens) {
            if (hasWordToken(hay, et) && !uniqueEvMatched.has(et)) {
              uniqueEvMatched.add(et);
              score += et === 'baywatch' || et === 'yacht' ? 36 : 18;
            }
          }

          let matchedColor = false;
          for (const ot of outfitTokens) {
            if (hasWordToken(hay, ot)) {
              if (colorTokenSet.has(ot)) {
                score += 65;
                matchedColor = true;
              } else {
                score += 35;
              }
            }
          }
          if (matchedColor && garmentSynonyms.some((g) => hasWordToken(hay, g))) {
            score += 40;
          }

          if (sourceDateHints.length > 0 && sourceDateHints.some((dh) => hay.includes(dh))) {
            score += 55;
          }

          for (const lt of locTokens) {
            if (hay.includes(lt)) score += 25;
          }
          if (
            /celebmafia\.|justjared\.|hawtcelebs\.|dailymail\.|pagesix\.|usmagazine\.|people\.com|thesun\.|mirror\.co\.uk|backgrid|barnorama\.|imdb\.com|media-amazon\.com|ew\.com|variety\.com|hollywoodreporter\.com|collider\.com|screenrant\.com/i.test(
              hay
            )
          ) {
            score += 32;
          }

          if (effectiveProfile.articleCategory !== 'retrospective_feature' && !projectOrMovie) {
            if (/\b(2026|2025)\b/.test(hay)) score += 30;
            if (/\b(2016|2017|2018|2019|2020|2021|2022)\b/.test(hay)) score -= 50;
          }

          seen.add(normKey);
          if (obj.md5) seenMd5.add(String(obj.md5));

          scoredCandidates.push({
            url: imgUrl,
            alt: titleText || `${primaryPerson}${projectOrMovie ? ` - ${projectOrMovie}` : ''}`.trim(),
            isFeatured: false,
            isExternal: true,
            score,
            purl,
          });
        } catch {
          // ignore malformed item
        }
      }
    } catch {
      // ignore search error
    }
  };

  const targetPoolSize = Math.max(limit * 3, 18);

  // =========================================================================
  // ƯU TIÊN SỐ 1: TÌM ẢNH TRỰC TIẾP TRÊN PINTEREST.COM (i.pinimg.com)
  // =========================================================================
  const canonicalExcludeSet = new Set<string>();
  for (const ex of excludeKeys) {
    if (!ex) continue;
    canonicalExcludeSet.add(ex.toLowerCase());
    canonicalExcludeSet.add(getCanonicalImageDedupKey(ex));
  }

  const pinterestQueries = buildPinterestSearchQueries({
    primaryPerson,
    secondaryPerson,
    projectOrMovie,
    characterOrRole,
    outfitKeywords,
    eventKeywords,
    explicitQuery: cleanQuery,
  });

  const pinterestScored: (ScrapedArticleImage & { score: number; purl: string })[] = [];
  const pinterestSeen = new Set<string>(canonicalExcludeSet);

  const ingestPinterestItems = (
    items: Awaited<ReturnType<typeof searchPinterestDirect>>
  ) => {
    for (const item of items) {
      const upgradedUrl = upgradePinterestImageUrl(item.url);
      if (!upgradedUrl || !isSafeExternalImageUrl(upgradedUrl) || isIgnorableImage(upgradedUrl)) {
        continue;
      }
      const dedupKey = getCanonicalImageDedupKey(upgradedUrl);
      if (!dedupKey || pinterestSeen.has(dedupKey) || seen.has(getNormKey(upgradedUrl))) {
        continue;
      }
      const hay = `${item.alt} ${item.purl} ${upgradedUrl}`.toLowerCase();
      if (!isGameArticle && offTopicGameNoiseRe.test(hay)) continue;

      let pinScore = item.score;
      if (primaryPerson && hay.includes(primaryPerson.toLowerCase())) pinScore += 35;
      else if (pTokens.length > 0 && pTokens.every((tk) => hay.includes(tk))) pinScore += 22;
      if (secondaryPerson && hay.includes(secondaryPerson.toLowerCase())) pinScore += 30;
      if (projTokens.length > 0 && projTokens.some((tk) => hay.includes(tk))) pinScore += 20;
      for (const ot of outfitTokens) {
        if (hasWordToken(hay, ot)) pinScore += colorTokenSet.has(ot) ? 28 : 16;
      }
      for (const et of evTokens) {
        if (hasWordToken(hay, et)) pinScore += 14;
      }

      pinterestSeen.add(dedupKey);
      seen.add(getNormKey(upgradedUrl));
      pinterestScored.push({
        url: upgradedUrl,
        alt: item.alt || `${primaryPerson}${projectOrMovie ? ` - ${projectOrMovie}` : ''}`.trim(),
        isFeatured: false,
        isExternal: true,
        source: 'pinterest',
        score: pinScore,
        purl: item.purl,
      });
    }
  };

  // Bước 1A: Quét trực tiếp từ pinterest.com BaseSearchResource (trả về ảnh /originals/ & /736x/ siêu nét)
  const pinMaxPages = excludeKeys.size >= 8 ? 2 : 1;
  const directPinBatches = await Promise.all(
    pinterestQueries.slice(0, 2).map((q) =>
      searchPinterestDirect(q, {
        pageSize: 25,
        maxPages: pinMaxPages,
        excludeKeys: canonicalExcludeSet,
      })
    )
  );
  for (const batch of directPinBatches) {
    ingestPinterestItems(batch);
  }

  // Bước 1B: Nếu bấm "+ Tìm thêm" nhiều lần hoặc kết quả Pinterest trực tiếp chưa đủ, quét thêm qua site:pinterest.com
  if (pinterestScored.length < limit) {
    const extraPinQueries =
      pinterestQueries.length > 2 ? pinterestQueries.slice(2, 4) : pinterestQueries.slice(0, 2);
    const ddgPinBatches = await Promise.all(
      extraPinQueries.map((q) =>
        searchDuckDuckGoImages(q, {
          pinterestOnly: true,
          maxResults: Math.max(16, limit * 2),
          excludeKeys: canonicalExcludeSet,
        })
      )
    );
    for (const batch of ddgPinBatches) {
      ingestPinterestItems(batch);
    }
  }

  // Bước 1C: Nếu vẫn thiếu do người dùng đã xem hết trang đầu của truy vấn chính, thử truy vấn dự phòng trên Pinterest
  if (pinterestScored.length < limit && pinterestQueries.length > 2) {
    const moreDirect = await searchPinterestDirect(pinterestQueries[2], {
      pageSize: 25,
      maxPages: 2,
      excludeKeys: canonicalExcludeSet,
    });
    ingestPinterestItems(moreDirect);
  }

  // =========================================================================
  // ƯU TIÊN SỐ 2 (DỰ PHÒNG): CHỈ TÌM THÊM NGUỒN WEB KHÁC KHI PINTEREST CHƯA ĐỦ SỐ LƯỢNG
  // =========================================================================
  if (pinterestScored.length < limit) {
    const ddgWebFallback = await searchDuckDuckGoImages(
      uniqueQueries[0] || pinterestQueries[0] || primaryPerson,
      {
        pinterestOnly: false,
        maxResults: Math.max(12, limit * 2),
        excludeKeys: canonicalExcludeSet,
      }
    );
    for (const item of ddgWebFallback) {
      if (!isSafeExternalImageUrl(item.url) || isIgnorableImage(item.url)) continue;
      const nKey = getNormKey(item.url);
      const dKey = getCanonicalImageDedupKey(item.url);
      if (seen.has(nKey) || pinterestSeen.has(dKey)) continue;
      seen.add(nKey);
      pinterestSeen.add(dKey);
      scoredCandidates.push({
        url: item.url,
        alt: item.alt || `${primaryPerson}${projectOrMovie ? ` - ${projectOrMovie}` : ''}`.trim(),
        isFeatured: false,
        isExternal: true,
        source: isPinterestImageUrl(item.url) || isPinterestImageUrl(item.purl) ? 'pinterest' : 'web',
        score: item.score,
        purl: item.purl,
      });
    }

    if (pinterestScored.length + scoredCandidates.length < limit) {
      for (let i = 0; i < Math.min(uniqueQueries.length, 3); i += 3) {
        if (pinterestScored.length + scoredCandidates.length >= targetPoolSize) break;
        await Promise.all(uniqueQueries.slice(i, i + 3).map((q) => runBingQuery(q, 1)));
      }
    }
  }

  const combinedCandidates = [
    ...pinterestScored,
    ...scoredCandidates.map((item) => ({
      ...item,
      source:
        item.source ||
        (isPinterestImageUrl(item.url) || isPinterestImageUrl(item.purl) ? 'pinterest' : 'web'),
    })),
  ];

  const prioritized = prioritizePinterestResults(combinedCandidates, limit, canonicalExcludeSet);

  return prioritized.map(({ score: _s, purl: _p, ...rest }) => rest);
}

/**
 * Nhận diện khuôn mặt từ ảnh mẫu tải lên (hoặc URL ảnh) bằng Gemini Vision (gemini-4-hydrogen),
 * phân tích danh tính / đặc điểm ngoại hình / bối cảnh và tìm loạt ảnh ngoài khớp khuôn mặt nhất.
 */
export async function searchImagesByReferenceFace(params: {
  imageBase64Data?: string;
  imageUrl?: string;
  articleTitle?: string;
  articleText?: string;
  extraHint?: string;
  limit?: number;
  excludeKeys?: Set<string>;
}): Promise<{
  primaryPerson: string;
  secondaryPerson?: string;
  detectedPeople: string[];
  projectOrMovie?: string;
  characterOrRole?: string;
  faceDescription: string;
  confidence: 'high' | 'medium' | 'low';
  isPublicFigure: boolean;
  searchQueriesUsed: string[];
  images: ScrapedArticleImage[];
}> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Hãy kiểm tra Settings > Secrets để dùng tính năng tìm ảnh theo khuôn mặt.'
    );
  }

  let mimeType = 'image/jpeg';
  let base64Body = '';

  if (params.imageBase64Data && params.imageBase64Data.trim()) {
    const raw = params.imageBase64Data.trim();
    const dataUrlMatch = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
    if (dataUrlMatch) {
      mimeType = dataUrlMatch[1];
      base64Body = dataUrlMatch[2].replace(/\s+/g, '');
    } else {
      base64Body = raw.replace(/\s+/g, '');
    }
  } else if (params.imageUrl && params.imageUrl.trim()) {
    const imgUrl = params.imageUrl.trim();
    let refererOrigin = DEFAULT_WP_SITE;
    try {
      refererOrigin = `${new URL(imgUrl).origin}/`;
    } catch {}

    const tryDownload = async (u: string, ref: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(u, {
          headers: {
            'User-Agent': SCRAPER_USER_AGENT,
            Referer: ref,
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          },
          signal: controller.signal,
        });
        if (!res.ok) return null;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength < 300) return null;
        return {
          mime: ct.startsWith('image/') ? ct.split(';')[0] : 'image/jpeg',
          b64: buf.toString('base64'),
        };
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    };

    let fetched = await tryDownload(imgUrl, refererOrigin);
    if (!fetched) {
      fetched = await tryDownload(
        `https://wsrv.nl/?url=${encodeURIComponent(imgUrl)}&output=jpg`,
        'https://wsrv.nl/'
      );
    }
    if (!fetched) {
      throw new Error(`Không thể tải ảnh mẫu từ đường dẫn: ${imgUrl}`);
    }
    mimeType = fetched.mime;
    base64Body = fetched.b64;
  } else {
    throw new Error('Vui lòng tải lên ảnh khuôn mặt mẫu hoặc chọn ảnh tham chiếu.');
  }

  if (!base64Body || base64Body.length < 100) {
    throw new Error('Dữ liệu ảnh mẫu không hợp lệ hoặc bị trống.');
  }

  const ai = createServerGeminiClient();
  if (!ai) {
    throw new Error(
      'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Hãy kiểm tra Settings > Secrets để dùng tính năng tìm ảnh theo khuôn mặt.'
    );
  }

  const cleanTitle = String(params.articleTitle || '').trim().slice(0, 220);
  const cleanBody = String(params.articleText || '')
    .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2500);
  const extraHint = String(params.extraHint || '').trim().slice(0, 120);

  const promptText = [
    'You are an expert celebrity/actor facial recognition & visual photo researcher.',
    'Analyze the face(s) in the attached reference image carefully and identify WHO this person is so we can find matching high-resolution photographs of the SAME person.',
    'RULES:',
    '- Prioritize identifying the EXACT face visible in the uploaded image (full real name in English, e.g. "Sydney Sweeney", "Keanu Reeves", "Cameron Diaz").',
    '- If article context is provided below, use it to disambiguate co-stars or specific era/project, BUT ALWAYS trust the face in the photo above any other name in the text.',
    '- Note apparent age/era, hair color/style, outfit/setting, and any recognizable movie/TV show/red-carpet event shown in the photo.',
    '- Write faceDescription in concise Vietnamese (1 sentence describing the face/appearance/outfit/era, e.g. "Nữ diễn viên tóc vàng xõa tự nhiên, nét mặt trẻ trung, bối cảnh thảm đỏ").',
    '- Set isPublicFigure = true if this is a recognizable celebrity/actor/public figure, false if you cannot identify a public figure by name (and put closest lookalike or descriptive portrait queries in visualSearchQueries).',
    '- Provide 6 clean English search queries in visualSearchQueries tailored for Bing Images to find clear, non-watermarked photos of this exact person matching their look/era/style in the sample photo.',
    extraHint ? `Optional user hint: ${extraHint}` : '',
    cleanTitle ? `Current article title (context only): ${cleanTitle}` : '',
    cleanBody ? `Current article excerpt (context only): ${cleanBody}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  let response: { text: string; model: string };
  try {
    response = await runGeminiJsonInteraction(ai, {
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: base64Body,
        },
        {
          type: 'text',
          text: promptText,
        },
      ],
      models: DEFAULT_GEMINI_TEXT_MODELS,
      thinkingLevel: 'low',
      schema: {
        type: 'object',
        properties: {
          primaryPerson: { type: 'string' },
          secondaryPerson: { type: 'string' },
          supportingPeople: { type: 'array', items: { type: 'string' } },
          lookalikeCelebrities: { type: 'array', items: { type: 'string' } },
          characterOrRole: { type: 'string' },
          projectOrMovie: { type: 'string' },
          eraOrAgeCue: { type: 'string' },
          outfitKeywords: { type: 'array', items: { type: 'string' } },
          locationKeywords: { type: 'array', items: { type: 'string' } },
          faceDescription: { type: 'string' },
          confidence: { type: 'string' },
          isPublicFigure: { type: 'boolean' },
          visualSearchQueries: { type: 'array', items: { type: 'string' } },
        },
        required: ['faceDescription', 'confidence', 'isPublicFigure', 'visualSearchQueries'],
      },
    });
  } catch (err) {
    throw classifyGeminiApiError(err);
  }

  if (!response.text) {
    throw new Error('Gemini không trả về kết quả nhận diện khuôn mặt. Vui lòng thử lại.');
  }

  const parsed = JSON.parse(response.text);
  let primaryPerson = String(parsed.primaryPerson || '').trim();
  const secondaryPerson = String(parsed.secondaryPerson || '').trim();
  const supportingPeople: string[] = Array.isArray(parsed.supportingPeople)
    ? parsed.supportingPeople.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];
  const lookalikes: string[] = Array.isArray(parsed.lookalikeCelebrities)
    ? parsed.lookalikeCelebrities.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];
  const characterOrRole = String(parsed.characterOrRole || '').trim();
  const projectOrMovie = String(parsed.projectOrMovie || '').trim();
  const eraOrAgeCue = String(parsed.eraOrAgeCue || '').trim();
  const faceDescription = String(parsed.faceDescription || '').trim();
  const rawConf = String(parsed.confidence || 'medium').toLowerCase();
  const confidence: 'high' | 'medium' | 'low' =
    rawConf === 'high' ? 'high' : rawConf === 'low' ? 'low' : 'medium';
  const isPublicFigure = Boolean(parsed.isPublicFigure);
  const outfitKeywords: string[] = Array.isArray(parsed.outfitKeywords)
    ? parsed.outfitKeywords.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];
  const locationKeywords: string[] = Array.isArray(parsed.locationKeywords)
    ? parsed.locationKeywords.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];
  const visualSearchQueries: string[] = Array.isArray(parsed.visualSearchQueries)
    ? parsed.visualSearchQueries.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];

  if (!primaryPerson && lookalikes.length > 0) {
    primaryPerson = lookalikes[0];
  }

  const detectedPeople = [
    ...new Set([primaryPerson, secondaryPerson, ...supportingPeople, ...lookalikes].filter(Boolean)),
  ].slice(0, 6);

  const requestedLimit = Math.max(1, Math.min(18, Number(params.limit) || 6));
  const excludeKeys = params.excludeKeys || new Set<string>();

  if (primaryPerson) {
    const faceQueries = [
      ...visualSearchQueries,
      [primaryPerson, projectOrMovie].filter(Boolean).join(' ').trim(),
      [primaryPerson, eraOrAgeCue, 'portrait'].filter(Boolean).join(' ').trim(),
      [primaryPerson, 'close up face portrait'].filter(Boolean).join(' ').trim(),
      `${primaryPerson} photos`,
    ].filter(Boolean);

    const faceProfile: ArticleContextProfile = {
      primaryPerson,
      secondaryPerson,
      supportingEntities: supportingPeople,
      characterOrRole,
      projectOrMovie,
      detectedPeople,
      aiVisualQueries: [...new Set(faceQueries)].slice(0, 8),
      outfitKeywords,
      locationKeywords,
      timeframeKeywords: eraOrAgeCue ? [eraOrAgeCue] : [],
      eventKeywords: projectOrMovie ? [projectOrMovie] : [],
      eventWords: projectOrMovie ? projectOrMovie.toLowerCase().split(/\s+/) : [],
      storylineKeywords: [],
      youtubeSearchQueries: [],
      articleCategory: eraOrAgeCue
        ? 'retrospective_feature'
        : projectOrMovie
        ? 'screen_production'
        : 'red_carpet_event',
      subjectDisplay: secondaryPerson ? `${primaryPerson} and ${secondaryPerson}` : primaryPerson,
      combinedSearchQuery: faceQueries[0] || primaryPerson,
    };

    const images = await searchExternalRelatedImages(
      primaryPerson,
      requestedLimit,
      excludeKeys,
      faceProfile
    );

    return {
      primaryPerson,
      secondaryPerson: secondaryPerson || undefined,
      detectedPeople,
      projectOrMovie: projectOrMovie || undefined,
      characterOrRole: characterOrRole || undefined,
      faceDescription: faceDescription || `Nhận diện khuôn mặt: ${primaryPerson}`,
      confidence,
      isPublicFigure,
      searchQueriesUsed: faceProfile.aiVisualQueries || [],
      images,
    };
  }

  // Fallback nếu ảnh mẫu không phải người nổi tiếng định danh được: ưu tiên tìm trên Pinterest trước
  const descriptiveQueries = visualSearchQueries.slice(0, 3);
  const fallbackCandidates: (ScrapedArticleImage & { score: number; purl: string })[] = [];

  for (const q of descriptiveQueries) {
    if (fallbackCandidates.length >= requestedLimit) break;
    const pinHits = await searchPinterestDirect(q, {
      pageSize: 20,
      maxPages: 1,
      excludeKeys,
    });
    for (const hit of pinHits) {
      fallbackCandidates.push({
        url: hit.url,
        alt: hit.alt || faceDescription || q,
        isFeatured: false,
        isExternal: true,
        source: 'pinterest',
        score: hit.score,
        purl: hit.purl,
      });
    }
    if (fallbackCandidates.length < requestedLimit) {
      const ddgPinHits = await searchDuckDuckGoImages(q, {
        pinterestOnly: true,
        maxResults: requestedLimit * 2,
        excludeKeys,
      });
      for (const hit of ddgPinHits) {
        fallbackCandidates.push({
          url: hit.url,
          alt: hit.alt || faceDescription || q,
          isFeatured: false,
          isExternal: true,
          source: 'pinterest',
          score: hit.score,
          purl: hit.purl,
        });
      }
    }
  }

  if (fallbackCandidates.length < requestedLimit && descriptiveQueries[0]) {
    const ddgWebHits = await searchDuckDuckGoImages(descriptiveQueries[0], {
      pinterestOnly: false,
      maxResults: requestedLimit * 2,
      excludeKeys,
    });
    for (const hit of ddgWebHits) {
      fallbackCandidates.push({
        url: hit.url,
        alt: hit.alt || faceDescription || descriptiveQueries[0],
        isFeatured: false,
        isExternal: true,
        source: hit.source,
        score: hit.score,
        purl: hit.purl,
      });
    }
  }

  const fallbackImages: ScrapedArticleImage[] = prioritizePinterestResults(
    fallbackCandidates,
    requestedLimit,
    excludeKeys
  ).map(({ score: _s, purl: _p, ...rest }) => rest);

  return {
    primaryPerson: '',
    detectedPeople,
    faceDescription:
      faceDescription || 'Không xác định rõ danh tính người nổi tiếng; tìm theo đặc điểm khuôn mặt',
    confidence,
    isPublicFigure,
    searchQueriesUsed: descriptiveQueries,
    images: fallbackImages,
  };
}

/**
 * Tìm 2 video YouTube liên quan SÁT NỘI DUNG NHẤT với diễn viên, người đi cùng và sự kiện trong bài
 */
export async function searchRelatedYouTubeVideos(
  rawQuery: string,
  limit = 2,
  contextProfile?: ArticleContextProfile,
  excludeVideoIds: string[] = []
): Promise<RelatedYouTubeVideo[]> {
  const cleanQuery = String(rawQuery || '')
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanQuery && !contextProfile?.primaryPerson && !contextProfile?.youtubeSearchQueries?.length) {
    return [];
  }

  const primaryPerson = (contextProfile?.primaryPerson || '').trim();
  const secondaryPerson = (contextProfile?.secondaryPerson || '').trim();
  const supportingEntities = contextProfile?.supportingEntities || [];
  const storylineKeywords = contextProfile?.storylineKeywords || [];
  const eventKeywords = contextProfile?.eventKeywords || [];
  const outfitKeywords = contextProfile?.outfitKeywords || [];
  const locationKeywords = contextProfile?.locationKeywords || [];
  const profileQueries = contextProfile?.youtubeSearchQueries || [];

  const isCustomUserQuery =
    cleanQuery.length >= 4 &&
    cleanQuery.toLowerCase() !== primaryPerson.toLowerCase() &&
    cleanQuery.toLowerCase() !== (contextProfile?.combinedSearchQuery || '').toLowerCase() &&
    !/\b(can you recognize|do you recognize|leaves everyone talking)\b/i.test(cleanQuery);

  const queries = [
    ...(isCustomUserQuery
      ? [
          primaryPerson && !cleanQuery.toLowerCase().includes(primaryPerson.toLowerCase())
            ? `${primaryPerson} ${cleanQuery}`
            : cleanQuery,
        ]
      : []),
    ...profileQueries,
    [primaryPerson, secondaryPerson, ...storylineKeywords.slice(0, 3)].filter(Boolean).join(' ').trim(),
    [primaryPerson, ...eventKeywords.slice(0, 2), ...outfitKeywords.slice(0, 1)].filter(Boolean).join(' ').trim(),
    cleanQuery.split(/\s+/).slice(0, 9).join(' '),
  ].filter((q) => q && q.length >= 3);

  const uniqueQueries = [...new Set(queries)].slice(0, 3);

  const pTokens = primaryPerson
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  const sTokens = secondaryPerson
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  const supTokens = supportingEntities
    .slice(0, 2)
    .flatMap((e) => e.toLowerCase().split(/[\s-]+/))
    .filter((t) => t.length >= 3 && !pTokens.includes(t) && !sTokens.includes(t));

  const rawTopicWords = [
    ...storylineKeywords,
    ...eventKeywords,
    ...outfitKeywords,
    ...locationKeywords,
  ];
  const topicTokenStop = new Set([
    'the', 'and', 'with', 'from', 'into', 'near', 'home', 'year', 'old', 'ability',
    'lost', 'almost', 'shares', 'spotted', 'beach', 'los', 'angeles', 'new', 'york'
  ]);
  const storyTokens = [
    ...new Set(
      rawTopicWords
        .flatMap((phrase) => phrase.toLowerCase().split(/[\s-]+/))
        .filter((w) => w.length >= 3 && !topicTokenStop.has(w) && !pTokens.includes(w) && !sTokens.includes(w))
    ),
  ];

  const expandedStoryTokens = new Set<string>(storyTokens);
  if (storyTokens.some((w) => ['son', 'late', 'grief', 'tragic', 'passing'].includes(w))) {
    ['son', 'death', 'dies', 'dead', 'tragic', 'cremated', 'autopsy', 'grief', 'seen', 'spotted'].forEach((w) =>
      expandedStoryTokens.add(w)
    );
  }
  if (storyTokens.some((w) => ['health', 'dementia', 'speak', 'walk', 'aphasia'].includes(w))) {
    ['health', 'dementia', 'update', 'condition', 'battle', 'frontotemporal', 'daughter', 'wife'].forEach((w) =>
      expandedStoryTokens.add(w)
    );
  }
  if (storyTokens.some((w) => ['wrinkles', 'aging', 'jawline', 'plastic', 'surgery'].includes(w))) {
    ['aging', 'age', 'wrinkles', 'beauty', 'timeless', 'natural', 'secrets', 'older', 'interview'].forEach((w) =>
      expandedStoryTokens.add(w)
    );
  }
  if (storyTokens.some((w) => ['artwork', 'paintings', 'selling', 'street'].includes(w))) {
    ['artwork', 'art', 'sells', 'selling', 'street', 'fair', 'vivienne', 'knox', 'daughter'].forEach((w) =>
      expandedStoryTokens.add(w)
    );
  }
  if (storyTokens.some((w) => ['romance', 'marriage', 'aisle'].includes(w))) {
    ['romance', 'marriage', 'girlfriend', 'relationship', 'milestone', 'date', 'serious'].forEach((w) =>
      expandedStoryTokens.add(w)
    );
  }
  if (storyTokens.some((w) => ['facelift', 'turkey', 'neck'].includes(w))) {
    ['facelift', 'rejuvenation', 'transformation', 'before', 'after', 'plastic', 'surgery', 'deep', 'plane'].forEach(
      (w) => expandedStoryTokens.add(w)
    );
  }
  if (storyTokens.some((w) => ['baywatch', 'reboot', 'swimsuit'].includes(w))) {
    ['baywatch', 'reboot', 'set', 'beach', 'swimsuit', 'filming', 'photoshoot', 'venice'].forEach((w) =>
      expandedStoryTokens.add(w)
    );
  }

  const isChildStory =
    storyTokens.includes('daughter') ||
    storyTokens.includes('son') ||
    supTokens.length > 0;

  const excludedSet = new Set(excludeVideoIds.map((id) => String(id || '').trim()).filter(Boolean));
  const candidates: (RelatedYouTubeVideo & { score: number })[] = [];
  const seen = new Set<string>(excludedSet);

  const decodeYtJsonText = (raw: string): string =>
    decodeHtmlEntities(
      String(raw || '')
        .replace(/\\u0026/g, '&')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\')
        .trim()
    );

  const queryHtmlResults = await Promise.all(
    uniqueQueries.map(async (q, qIdx) => {
      try {
        const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
        const res = await fetch(searchUrl, {
          headers: {
            'User-Agent': SCRAPER_USER_AGENT,
            'Accept-Language': 'en-US,en;q=0.9,vi;q=0.8',
          },
        });
        if (!res.ok) return { qIdx, html: '' };
        return { qIdx, html: await res.text() };
      } catch {
        return { qIdx, html: '' };
      }
    })
  );

  for (const { qIdx, html } of queryHtmlResults) {
    if (!html) continue;
    const rawBlocks = html.split('"videoRenderer":{"videoId":"').slice(1, 15);
    let rankInQuery = 0;
    for (const rawBlock of rawBlocks) {
      rankInQuery++;
      const videoId = rawBlock.slice(0, 11);
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;

      const cardChunk = rawBlock.slice(0, 4200);
      const titleMatch = cardChunk.match(/"title":\{"runs":\[\{"text":"((?:\\.|[^"\\])+)"/);
      if (!titleMatch) continue;

      const rawTitle = decodeYtJsonText(titleMatch[1]);
      if (!rawTitle || rawTitle.length < 6) continue;

      const snippetMatches = [...cardChunk.matchAll(/"text":"((?:\\.|[^"\\])+)"/g)]
        .map((mItem) => decodeYtJsonText(mItem[1]))
        .filter((s) => s.length >= 15 && s !== rawTitle)
        .slice(0, 3)
        .join(' ');
      const pubTimeMatch = cardChunk.match(/"publishedTimeText":\{"simpleText":"([^"]+)"\}/);
      const pubTimeText = pubTimeMatch ? pubTimeMatch[1].toLowerCase() : '';

      const lowerTitle = rawTitle.toLowerCase();
      const lowerCombined = `${lowerTitle} ${snippetMatches.toLowerCase()}`;

      if (primaryPerson) {
        const hasFullPrimary = lowerCombined.includes(primaryPerson.toLowerCase());
        const hasPrimaryToken = pTokens.some((tk) => lowerTitle.includes(tk));
        const hasSupToken = supTokens.some((tk) => lowerTitle.includes(tk));
        if (!hasFullPrimary && !hasPrimaryToken && !hasSupToken) {
          continue;
        }
      }

      let score = Math.max(0, 24 - qIdx * 6 - rankInQuery * 2);

      if (primaryPerson) {
        if (lowerTitle.includes(primaryPerson.toLowerCase())) score += 60;
        else if (pTokens.every((tk) => lowerTitle.includes(tk))) score += 48;
        else if (pTokens.some((tk) => lowerTitle.includes(tk))) score += 26;
      }

      if (secondaryPerson) {
        if (lowerTitle.includes(secondaryPerson.toLowerCase())) score += 50;
        else if (sTokens.some((tk) => lowerTitle.includes(tk))) score += 28;
      }

      for (const st of supTokens) {
        if (lowerTitle.includes(st)) score += 42;
      }

      let matchedTopicCount = 0;
      for (const tok of expandedStoryTokens) {
        const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const tokRe = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
        if (tokRe.test(lowerTitle)) {
          score += 34;
          matchedTopicCount++;
        } else if (tokRe.test(lowerCombined)) {
          score += 14;
          matchedTopicCount++;
        }
      }

      if (expandedStoryTokens.size > 0 && matchedTopicCount === 0) {
        score -= 85;
      }

      if (!isChildStory && /\b(daughter|son)\b/i.test(lowerTitle)) {
        score -= 55;
      }

      if (
        /\b(movie clip|full movie|official trailer|soundtrack|ost|02 \[4k\]|\[4k\]|fan edit|tribute|amv|#shorts)\b/i.test(
          lowerTitle
        ) &&
        contextProfile?.articleCategory !== 'screen_production'
      ) {
        score -= 50;
      }

      if (/\b(hour|hours|day|days|week|weeks|month|months)\s+ago\b/i.test(pubTimeText)) {
        score += 22;
      } else if (/\b([5-9]|1\d)\s+years\s+ago\b/i.test(pubTimeText)) {
        score -= 30;
      }

      seen.add(videoId);
      candidates.push({
        videoId,
        title: rawTitle,
        watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
        embedUrl: `https://www.youtube.com/embed/${videoId}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        score,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, limit).map(({ score: _s, ...rest }) => rest);
}

function humanizeUrlSlugToTitle(pathname: string): string {
  const segs = pathname.split('/').filter(Boolean);
  const last = segs[segs.length - 1] || '';
  const cleaned = last
    .replace(/\.(html|htm|php|aspx)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned || /^\d+$/.test(cleaned)) return '';
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

function cleanScrapedTitle(rawTitle: string, sourceUrl?: string): string {
  let cleaned = decodeHtmlEntities(rawTitle || '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  // 1. Trích xuất tên thương hiệu từ domain của sourceUrl (VD: https://beaware.fun/... -> "beaware", https://tvus.info/... -> "tvus")
  let hostBrand = '';
  if (sourceUrl) {
    try {
      const host = new URL(sourceUrl).hostname.replace(/^www\./i, '').toLowerCase();
      hostBrand = host.split('.')[0] || '';
    } catch {}
  }

  // 2. Xóa các phần hậu tố ngăn cách bằng dấu "|" hoặc "::" hoặc "«" / "»" ở cuối câu (luôn là tên Website)
  cleaned = cleaned.replace(/\s+(?:\||::|«|»|\/\/)\s+[^|«»]{1,50}$/g, '').trim();

  // 3. Nếu biết hostBrand từ sourceUrl, xóa hậu tố "- <hostBrand>" hoặc "- <hostBrand>.<tld>" ở cuối
  if (hostBrand && hostBrand.length >= 2) {
    const escapedBrand = hostBrand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const spacedBrand = hostBrand.replace(/[-_]+/g, '[\\s\\-_]*');
    cleaned = cleaned
      .replace(
        new RegExp(`\\s+[-–—|:]\\s+(?:${escapedBrand}|${spacedBrand})(?:\\.[a-z.]{2,6})?\\s*$`, 'i'),
        ''
      )
      .trim();
  }

  // 4. Xóa hậu tố có tên miền (.com, .fun, .info, .net, .org, .co.uk, .vn, .us, .online, .news, .media, .magazine...) ở cuối
  cleaned = cleaned
    .replace(
      /\s+[-–—|]\s+[^|–—-]{2,40}\.(com|net|org|fun|vn|info|us|co\.uk|io|me|tv|news|live|online|site|xyz|club|buzz|today|world|media|press|daily|post|times|magazine)$/i,
      ''
    )
    .trim();

  // 5. Xóa tên website phổ biến hoặc tên thương hiệu ngắn (1-3 từ, không phải câu hỏi/mệnh đề nội dung) sau dấu " - " hoặc " – " ở cuối tiêu đề
  const tailMatch = cleaned.match(/^(.*?\S)\s+[-–—]\s+([^|–—-]{2,35})$/);
  if (tailMatch && tailMatch[1].length >= 18) {
    const mainPart = tailMatch[1].trim();
    const tailPart = tailMatch[2].trim();
    const tailWords = tailPart.split(/\s+/);
    const isQuestionOrExclamation = /[?!]$/.test(tailPart);
    const hasStoryClauseWords =
      /\b(her|his|their|them|him|she|he|they|you|your|our|who|what|when|where|why|how|can|do|does|did|would|could|will|is|are|was|were|has|have|had|not|no|never|everyone|anyone|someone|nobody|choice|life|look|looks|years|year|old|age|now|today|after|before|without|with|from|into|about|because|while|still|even|more|most|less|part|episode|season|chapter|actress|actor|star|singer|model|fans|people|world|heart|hearts|plastic|surgery|wrinkles|beach|wedding|divorce|baby|son|daughter|husband|wife|partner)\b/i.test(
        tailPart
      );
    const isKnownSitePattern =
      /^(beaware|tvus|celeb24h|dailymail|daily\s+mail(?:\s+online)?|page\s+six|pagesix|tmz|just\s+jared|justjared|people|us\s+weekly|radaronline|radar\s+online|the\s+sun|the\s+mirror|mirror\s+online|bright\s+side|bored\s+panda|yahoo(?:\s+[a-z]+)?|msn|fox\s+news|cnn|bbc|ny\s+post|new\s+york\s+post|hollywood\s+life|e!\s*online|et\s+online|entertainment\s+tonight|vogue|elle|glamour|cosmopolitan|marie\s+claire|harper'?s\s+bazaar|vanity\s+fair|buzzfeed|huffpost|upworthy|littlethings|goalcast|newsner|apost|fabiosa|amebo|lifedaily|relieved|the\s+dodo|screen\s*rant|collider|deadline|variety|the\s+hollywood\s+reporter|indiewire|popcrush|allmusic|billboard|rolling\s+stone|nme|pitchfork|parade|woman'?s\s+world|closer\s+weekly|in\s+touch\s+weekly|life\s*&\s*style|ok!\s*magazine|star\s+magazine|national\s+enquirer|daily\s+express|daily\s+star|metro|independent|the\s+guardian|telegraph)$/i.test(
        tailPart
      );

    if (
      isKnownSitePattern ||
      (!isQuestionOrExclamation && !hasStoryClauseWords && tailWords.length <= 3 && tailPart.length <= 25)
    ) {
      cleaned = mainPart;
    }
  }

  if (cleaned && cleaned === cleaned.toLowerCase()) {
    return cleaned.replace(/(^|\s)([a-z])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`);
  }
  return cleaned;
}

function stripTrackingQueryFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const toRemove: string[] = [];
    u.searchParams.forEach((_v, k) => {
      if (
        /^(fbclid|gclid|dclid|msclkid|twclid|ttclid|igshid|mibextid|mc_cid|mc_eid|_ga|_gl|ref|fb_action_ids|fb_action_types|fb_source|utm_[a-z0-9_]+|_aem_[a-z0-9_]*)$/i.test(
          k
        )
      ) {
        toRemove.push(k);
      }
    });
    for (const k of toRemove) u.searchParams.delete(k);
    return u.href;
  } catch {
    return rawUrl;
  }
}

/**
 * Cào toàn bộ nội dung văn bản + toàn bộ ảnh minh họa từ 1 link bài viết web bất kỳ
 */
export async function scrapeWebArticleForSeoRewrite(rawUrl: string): Promise<{
  sourceUrl: string;
  siteName: string;
  originalTitle: string;
  originalExcerpt: string;
  articleText: string;
  images: ScrapedArticleImage[];
}> {
  let cleanUrl = String(rawUrl || '').trim();
  if (!cleanUrl) {
    throw new Error('Vui lòng nhập đường dẫn (URL) bài viết web!');
  }
  if (!/^https?:\/\//i.test(cleanUrl)) {
    cleanUrl = `https://${cleanUrl}`;
  }
  cleanUrl = stripTrackingQueryFromUrl(cleanUrl);

  const parsedUrl = new URL(cleanUrl);
  const origin = parsedUrl.origin;

  let originalTitle = '';
  let originalExcerpt = '';
  const paragraphs: string[] = [];
  const images: ScrapedArticleImage[] = [];
  const seenImgKeys = new Set<string>();

  const addImage = (url: string, alt = '', isFeatured = false) => {
    const resolved = resolveAbsUrl(url, cleanUrl);
    if (!resolved || isIgnorableImage(resolved, alt)) return;
    let finalUrl = resolved;
    if (finalUrl.includes('/wp-content/uploads/')) {
      finalUrl = finalUrl.replace(
        /-(?:150x\d+|2\d\dx\d+|3\d\dx\d+|4\d\dx\d+|5\d\dx\d+|6\d\dx\d+|768x\d+)(?=\.(jpg|jpeg|png|webp|avif)(\?|$))/i,
        ''
      );
    }
    const key = finalUrl
      .split('?')[0]
      .replace(/-\d+x\d+(?=\.(jpg|jpeg|png|webp|avif)$)/i, '')
      .toLowerCase();
    if (seenImgKeys.has(key)) return;
    seenImgKeys.add(key);
    images.push({
      url: finalUrl,
      alt: alt || originalTitle || 'Article Image',
      isFeatured,
      isExternal: false,
    });
  };

  const isBoilerplateCallToAction = (txt: string): boolean => {
    const lower = txt.toLowerCase();
    if (
      lower.includes('in the comments below') ||
      lower.includes('in the comments section') ||
      lower.includes('let’s swap favorite') ||
      lower.includes("let's swap favorite") ||
      lower.includes('scroll down for a closer look') ||
      lower.includes('see the full casting announcement in the fun teaser video below') ||
      lower.startsWith('what is your absolute favorite') ||
      lower.startsWith('who is your absolute favorite') ||
      lower.startsWith('what is the most memorable part of') ||
      lower.startsWith('taking a broader retrospective look at recent appearances') ||
      lower.startsWith('every detail recorded in recent updates reflects deliberate craftsmanship') ||
      lower.startsWith('beyond individual projects, the creative trajectory reveals') ||
      lower.startsWith('the reception across international forums underscores') ||
      lower.startsWith('commentators note that genuine self-possession') ||
      lower.startsWith('archival retrospectives and press documentation further demonstrate') ||
      lower.startsWith('these observations demonstrate how authenticity remains') ||
      lower.startsWith('looking ahead to upcoming endeavors, the foundation established') ||
      lower.startsWith('industry insiders continue to watch these developments') ||
      lower.startsWith('the enduring resonance of these achievements is a testament') ||
      lower.startsWith('in reflecting on this comprehensive journey') ||
      lower === 'comprehensive background and recent milestones' ||
      lower === 'critical reception, artistic evolution and public resonance' ||
      lower === 'enduring legacy and perspectives looking forward'
    ) {
      return true;
    }
    return false;
  };

  const extractParagraphsFromHtml = (htmlChunk: string) => {
    const pRegex = /<(p|h2|h3|blockquote|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let m: RegExpExecArray | null;
    while ((m = pRegex.exec(htmlChunk)) !== null) {
      const tag = m[1].toLowerCase();
      let txt = stripHtmlTags(m[2]).replace(/\s+/g, ' ').trim();
      if (!txt || txt.length < 18) continue;
      // Cắt bỏ câu hỏi kêu gọi bình luận ở cuối đoạn ("What is your absolute favorite... Let's swap...") TRƯỚC khi kiểm tra để giữ lại câu kết luận sự thật ở đầu đoạn
      txt = txt
        .replace(/\s*(?:What|Who|Which) is your (?:absolute )?favorite[\s\S]*$/i, '')
        .replace(/\s*Let['’]s (?:swap|talk)[\s\S]*$/i, '')
        .replace(/\s*Scroll down for a closer look[\s\S]*$/i, '')
        .trim();
      if (!txt || txt.length < 18) continue;
      if (isBoilerplateCallToAction(txt)) continue;
      const formatted = tag === 'h2' || tag === 'h3' ? `## ${txt}` : txt;
      if (!paragraphs.includes(formatted)) {
        paragraphs.push(formatted);
      }
    }
  };

  let matchedWpPostId = 0;

  const parseWpPostObject = (postJson: any) => {
    if (!postJson || !postJson.id) return;
    matchedWpPostId = Number(postJson.id) || 0;
    if (postJson.title?.rendered) {
      originalTitle = cleanScrapedTitle(postJson.title.rendered, cleanUrl);
    }
    if (postJson.excerpt?.rendered) {
      originalExcerpt = stripHtmlTags(postJson.excerpt.rendered);
    }

    const embeddedMedia = postJson._embedded?.['wp:featuredmedia']?.[0];
    const featUrl =
      embeddedMedia?.media_details?.sizes?.full?.source_url ||
      embeddedMedia?.media_details?.sizes?.large?.source_url ||
      embeddedMedia?.source_url ||
      '';
    if (featUrl) {
      addImage(featUrl, originalTitle, true);
    }

    const contentHtml = String(postJson.content?.rendered || '');
    extractParagraphsFromHtml(contentHtml);
    const contentImgs = collectImgsFromHtml(contentHtml, cleanUrl);
    for (const img of contentImgs) {
      addImage(img.url, img.alt || originalTitle, images.length === 0);
    }
  };

  const pathSegs = parsedUrl.pathname.split('/').filter(Boolean);
  const numericId =
    pathSegs.length > 0 && /^\d+$/.test(pathSegs[0])
      ? Number(pathSegs[0])
      : parsedUrl.searchParams.get('p') && /^\d+$/.test(parsedUrl.searchParams.get('p')!)
      ? Number(parsedUrl.searchParams.get('p'))
      : null;

  const slugCandidates = pathSegs
    .map((s) => s.replace(/\.(html|htm|php|aspx)$/i, ''))
    .filter(
      (s) =>
        s &&
        !/^\d+$/.test(s) &&
        !/^(vn\d*|en|vi|amp|feed|page|index|category|tag|author|news|post|posts|article|articles)$/i.test(
          s
        )
    );
  const lastSlugSeg =
    slugCandidates.sort((a, b) => b.length - a.length)[0] ||
    (pathSegs.length > 0 && !/^\d+$/.test(pathSegs[pathSegs.length - 1])
      ? pathSegs[pathSegs.length - 1].replace(/\.(html|htm|php)$/i, '')
      : '');

  const tryFetchWpRestPost = async (apiEndpoint: string) => {
    try {
      const wpRes = await fetch(
        apiEndpoint.includes('_embed')
          ? apiEndpoint
          : `${apiEndpoint}${apiEndpoint.includes('?') ? '&' : '?'}_embed`,
        { headers: { 'User-Agent': SCRAPER_USER_AGENT } }
      );
      if (!wpRes.ok) return;
      const data: any = await wpRes.json();
      if (Array.isArray(data) && data.length > 0) {
        parseWpPostObject(data[0]);
      } else if (data && data.id) {
        parseWpPostObject(data);
      }
    } catch {
      // Fallback sang quét HTML
    }
  };

  if (numericId) {
    await tryFetchWpRestPost(`${origin}/wp-json/wp/v2/posts/${numericId}?_embed`);
  } else if (lastSlugSeg) {
    await tryFetchWpRestPost(
      `${origin}/wp-json/wp/v2/posts?slug=${encodeURIComponent(lastSlugSeg)}&_embed`
    );
    if (images.length === 0 && paragraphs.length === 0) {
      const searchQ = lastSlugSeg.replace(/[-_]+/g, ' ').trim();
      if (searchQ.length >= 5) {
        await tryFetchWpRestPost(
          `${origin}/wp-json/wp/v2/posts?search=${encodeURIComponent(searchQ)}&per_page=1&_embed`
        );
        if (images.length === 0 && paragraphs.length === 0) {
          const shortQ = searchQ.split(/\s+/).slice(0, 5).join(' ');
          if (shortQ && shortQ !== searchQ) {
            await tryFetchWpRestPost(
              `${origin}/wp-json/wp/v2/posts?search=${encodeURIComponent(shortQ)}&per_page=1&_embed`
            );
          }
        }
      }
    }
  }

  if (matchedWpPostId > 0 && images.length === 0) {
    try {
      const mediaRes = await fetch(
        `${origin}/wp-json/wp/v2/media?parent=${matchedWpPostId}&per_page=20`,
        { headers: { 'User-Agent': SCRAPER_USER_AGENT } }
      );
      if (mediaRes.ok) {
        const mediaItems: any = await mediaRes.json();
        if (Array.isArray(mediaItems)) {
          for (const mItem of mediaItems) {
            const mUrl =
              mItem?.media_details?.sizes?.full?.source_url ||
              mItem?.media_details?.sizes?.large?.source_url ||
              mItem?.source_url ||
              '';
            const mAlt = decodeHtmlEntities(mItem?.alt_text || mItem?.title?.rendered || originalTitle);
            if (mUrl) addImage(mUrl, mAlt, images.length === 0);
          }
        }
      }
    } catch {
      // ignore media parent error
    }
  }

  // Nếu chưa lấy được nội dung/ảnh từ WP REST API (hoặc trang không dùng WP REST API), mới quét HTML trực tiếp
  if (paragraphs.length === 0 || images.length === 0 || !originalTitle) {
    try {
      const pageRes = await fetch(cleanUrl, {
        headers: {
          'User-Agent': SCRAPER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });

      if (pageRes.ok) {
        const html = await pageRes.text();

        const wpJsonLink = html.match(
          /<link[^>]+type=["']application\/json["'][^>]+href=["']([^"']+\/wp\/v2\/posts\/\d+)["']/i
        );
        if (wpJsonLink && wpJsonLink[1] && images.length === 0) {
          await tryFetchWpRestPost(resolveAbsUrl(wpJsonLink[1], cleanUrl));
        }

        if (images.length === 0 || !originalTitle || paragraphs.length === 0) {
          if (!originalTitle) {
            const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
            const ogTitle =
              html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
              html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) ||
              html.match(/<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)["']/i) ||
              html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
            if (h1Match && stripHtmlTags(h1Match[1]).length > 10) {
              originalTitle = cleanScrapedTitle(h1Match[1], cleanUrl);
            } else if (ogTitle && ogTitle[1]) {
              originalTitle = cleanScrapedTitle(ogTitle[1], cleanUrl);
            }
          }

          if (!originalExcerpt) {
            const ogDesc =
              html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ||
              html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
            if (ogDesc && ogDesc[1]) {
              originalExcerpt = decodeHtmlEntities(ogDesc[1]);
            }
          }

          const ogImg =
            html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
            html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
          if (ogImg && ogImg[1]) {
            addImage(ogImg[1], originalTitle, images.length === 0);
          }

          const cleanBody = stripAdAndRelatedContainersFromHtml(html, cleanUrl)
            .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, '');

          const articleBlocks = [...cleanBody.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)].map(
            (m) => m[1]
          );
          let primaryZone = '';
          if (articleBlocks.length > 0) {
            primaryZone = articleBlocks.sort((a, b) => b.length - a.length)[0];
          } else {
            const contentStartMatch = cleanBody.match(
              /<div\b[^>]+class=["'][^"']*\b(entry-content|post-content|article-content|td-post-content|single-content|the-content|article-body)\b[^"']*["'][^>]*>/i
            );
            if (contentStartMatch && contentStartMatch.index !== undefined) {
              const afterStart = cleanBody.slice(contentStartMatch.index);
              const stopMatch = afterStart.match(
                /<(div|section|aside|footer)\b[^>]+(id|class)=["'][^"']*\b(related-posts|yarpp|jp-relatedposts|comments-area|post-navigation|site-footer|sidebar|mh-widget|widget)\b[^"']*["']/i
              );
              primaryZone = stopMatch && stopMatch.index ? afterStart.slice(0, stopMatch.index) : afterStart;
            } else {
              const mainMatch = cleanBody.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
              primaryZone = mainMatch ? mainMatch[1] : cleanBody;
            }
          }

          if (paragraphs.length === 0) {
            extractParagraphsFromHtml(primaryZone);
          }
          const bodyImgs = collectImgsFromHtml(primaryZone, cleanUrl);
          for (const img of bodyImgs) {
            addImage(img.url, img.alt || originalTitle, images.length === 0);
          }
        }
      }
    } catch {
      // Fallback
    }
  }

  // Kênh dự phòng đặc biệt vượt tường lửa / chống copy (Jina Cloud Headless Browser) chỉ chạy khi trang chặn IP hoặc mã hóa ảnh bằng blob JS
  if (paragraphs.length < 2 || images.length === 0 || !originalTitle) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const jinaRes = await fetch(`https://r.jina.ai/${cleanUrl}`, {
        headers: {
          Accept: 'application/json',
          'X-With-Images-Summary': 'true',
          'X-No-Cache': 'true',
          'User-Agent': SCRAPER_USER_AGENT,
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (jinaRes.ok) {
        const jinaJson: any = await jinaRes.json().catch(() => null);
        const jData = jinaJson?.data;
        if (jData) {
          if (!originalTitle && jData.title) {
            originalTitle = cleanScrapedTitle(String(jData.title), cleanUrl);
          }
          if (!originalExcerpt && jData.description) {
            originalExcerpt = decodeHtmlEntities(String(jData.description));
          }

          // Ưu tiên lấy ảnh nằm trực tiếp trong luồng nội dung bài viết (mdContent) trước, cắt bỏ phần bài liên quan / quảng cáo cuối trang
          const rawMdContent = String(jData.content || '');
          const stopFooterIdx = rawMdContent.search(
            /\n(?:#+\s*)?(?:Related\s+Posts|You\s+May\s+Also\s+Like|More\s+From|Promoted\s+Content|Sponsored\s+Content|Around\s+The\s+Web|Leave\s+a\s+Reply|Leave\s+a\s+Comment)\b/i
          );
          const mdContent = stopFooterIdx !== -1 ? rawMdContent.slice(0, stopFooterIdx) : rawMdContent;

          // Loại bỏ các ảnh bọc trong link quảng cáo / bài liên quan dạng [![alt](img_url)](non_image_link)
          const cleanedMdForImgs = mdContent.replace(
            /\[!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)\]\((https?:\/\/[^)\s]+)\)/gi,
            (fullMd, _alt, _imgU, linkU) => {
              if (/\.(jpg|jpeg|png|webp|avif)(\?|$)/i.test(linkU)) return fullMd;
              return '';
            }
          );

          const mdImgRegex = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
          let mim: RegExpExecArray | null;
          while ((mim = mdImgRegex.exec(cleanedMdForImgs)) !== null) {
            const rawImgUrl = mim[2].trim();
            const altLabel = mim[1].trim();
            if (isIgnorableImage(rawImgUrl, altLabel)) continue;
            addImage(
              rawImgUrl,
              altLabel && !/^Image\s*\d+/i.test(altLabel) ? altLabel : originalTitle,
              images.length === 0
            );
          }

          if (jData.images && typeof jData.images === 'object') {
            for (const [imgAlt, imgUrlVal] of Object.entries(jData.images)) {
              const rawImgUrl = String(imgUrlVal || '').trim();
              if (!rawImgUrl || rawImgUrl.startsWith('blob:') || rawImgUrl.startsWith('data:')) continue;
              if (isIgnorableImage(rawImgUrl, imgAlt)) continue;
              addImage(
                rawImgUrl,
                imgAlt && !/^Image\s*\d+/i.test(imgAlt) ? imgAlt : originalTitle,
                images.length === 0
              );
            }
          }

          if (paragraphs.length < 2 && mdContent) {
            const mdLines = mdContent.split(/\n+/);
            for (const rawLine of mdLines) {
              let line = rawLine
                .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
                .replace(/\[Video\s+\d+\]\([^)]*\)/gi, '')
                .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
                .replace(/^#+\s*/, '')
                .replace(/[*_`~]+/g, '')
                .replace(/\s+/g, ' ')
                .trim();
              if (!line || line.length < 28) continue;
              if (
                /^(skip to content|search|menu|home|share|tweet|pin|copy link|read more|related posts|leave a comment|cancel reply|privacy policy|terms of service|we use cookies|accept all|manage preferences|advertisement|sponsored)/i.test(
                  line
                )
              ) {
                continue;
              }
              line = line
                .replace(/\s*(?:What|Who|Which) is your (?:absolute )?favorite[\s\S]*$/i, '')
                .replace(/\s*Let['’]s (?:swap|talk)[\s\S]*$/i, '')
                .replace(/\s*Scroll down for a closer look[\s\S]*$/i, '')
                .trim();
              if (!line || line.length < 25 || isBoilerplateCallToAction(line)) continue;
              if (!paragraphs.includes(line)) {
                paragraphs.push(line);
              }
            }
          }
        }
      }
    } catch {
      // Ignore Jina fallback error
    }
  }

  if (!originalTitle) {
    originalTitle = humanizeUrlSlugToTitle(parsedUrl.pathname) || 'Exclusive Celebrity Story';
  }
  originalTitle = cleanScrapedTitle(originalTitle, cleanUrl);

  return {
    sourceUrl: cleanUrl,
    siteName: parsedUrl.hostname.replace(/^www\./, ''),
    originalTitle,
    originalExcerpt,
    articleText: paragraphs.join('\n\n'),
    images: images.slice(0, 20),
  };
}

/**
 * Tách văn bản thành các câu hoàn chỉnh (bảo toàn viết tắt Dr., Mr., Ms., U.S., St.)
 */
function splitIntoSentences(text: string): string[] {
  const cleaned = stripHtmlTags(text).replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const protectedText = cleaned
    .replace(/\b(Dr|Mr|Ms|Mrs|St|Jr|Sr|vs|Prof|Inc|Ltd)\.\s+/g, '$1__DOT__ ')
    .replace(/\bU\.S\./g, 'U__DOT__S__DOT__');
  const rawParts = protectedText.split(/(?<=[.!?])\s+(?=[A-Z“"‘'])/);
  return rawParts
    .map((s) => s.replace(/__DOT__/g, '.').trim())
    .filter((s) => s.length >= 20);
}

/**
 * Tách một khối văn bản thành các đoạn văn ngắn chuẩn SEO từ 40 đến 50 từ mỗi đoạn để xuống dòng rõ ràng, dễ đọc.
 */
function splitTextInto40To50WordParagraphs(text: string): string[] {
  const cleaned = stripHtmlTags(text).replace(/^##\s*/, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const totalWords = cleaned.split(/\s+/).filter(Boolean);
  if (totalWords.length <= 52) return [totalWords.join(' ')];

  const rawSentences =
    cleaned
      .match(/[^.!?]+[.!?]+["'”’)]*/g)
      ?.map((s) => s.trim())
      .filter(Boolean) || [cleaned];

  const normalizedSentences: string[] = [];
  for (const s of rawSentences) {
    const w = s.split(/\s+/).filter(Boolean);
    if (w.length <= 52) {
      normalizedSentences.push(s);
    } else {
      const clauses = s.split(
        /(?:;\s+|\s+—\s+|,\s+(?=(?:and|but|while|showing|proving|making|highlighting|where|nhưng|đồng thời|qua đó|giúp)\b))/i
      );
      if (clauses.length > 1) {
        for (const cl of clauses) {
          let trimmed = cl.trim();
          if (!trimmed) continue;
          if (!/[.!?]["'”’)]*$/.test(trimmed)) trimmed = trimmed.replace(/[,;:-]+$/, '') + '.';
          trimmed = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
          normalizedSentences.push(trimmed);
        }
      } else {
        normalizedSentences.push(s);
      }
    }
  }

  const paragraphs: string[] = [];
  let currentWords: string[] = [];

  for (const sent of normalizedSentences) {
    const sentWords = sent.split(/\s+/).filter(Boolean);
    if (currentWords.length === 0) {
      currentWords.push(...sentWords);
      if (currentWords.length >= 40) {
        paragraphs.push(currentWords.join(' '));
        currentWords = [];
      }
      continue;
    }

    if (currentWords.length + sentWords.length <= 56) {
      currentWords.push(...sentWords);
      if (currentWords.length >= 38) {
        paragraphs.push(currentWords.join(' '));
        currentWords = [];
      }
    } else {
      paragraphs.push(currentWords.join(' '));
      currentWords = [...sentWords];
      if (currentWords.length >= 40) {
        paragraphs.push(currentWords.join(' '));
        currentWords = [];
      }
    }
  }

  if (currentWords.length > 0) {
    if (currentWords.length < 34 && paragraphs.length > 0) {
      const prevWords = paragraphs[paragraphs.length - 1].split(/\s+/);
      if (prevWords.length + currentWords.length <= 56) {
        paragraphs[paragraphs.length - 1] = `${paragraphs[paragraphs.length - 1]} ${currentWords.join(' ')}`;
      } else {
        paragraphs.push(currentWords.join(' '));
      }
    } else {
      paragraphs.push(currentWords.join(' '));
    }
  }

  return paragraphs;
}

/**
 * Mở rộng 1 ý/đoạn thực tế trong bài viết gốc thành đoạn văn chuẩn ~150 từ (140-168 từ).
 * TUYỆT ĐỐI KHÔNG dùng tiêu đề chính (articleTitle) để viết hay chèn vào đoạn văn.
 * Mọi câu mở rộng đều bám sát vào nhân vật, địa điểm, sự kiện, tác phẩm và chi tiết trong chính đoạn nội dung đó.
 */
function expandFactBlockToAround150Words(params: {
  baseFactText: string;
  contextProfile: ArticleContextProfile;
  allFactsPool: string[];
  language: 'en' | 'vi';
  paragraphIndex: number;
}): string {
  const { baseFactText, contextProfile, allFactsPool, language, paragraphIndex } = params;
  const cleanBase = stripHtmlTags(baseFactText).replace(/^##\s*/, '').replace(/\s+/g, ' ').trim();

  const primary = contextProfile.primaryPerson || contextProfile.subjectDisplay || 'the star';
  const secondary = contextProfile.secondaryPerson || '';
  const coupleOrSubject = secondary ? `${primary} and ${secondary}` : primary;
  const primaryLoc = contextProfile.locationKeywords[0]
    ? contextProfile.locationKeywords[0].replace(/(^|\s)([a-z])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`)
    : '';
  const outfit =
    contextProfile.outfitKeywords.length > 0
      ? contextProfile.outfitKeywords[paragraphIndex % contextProfile.outfitKeywords.length]
      : '';
  const timeframe =
    contextProfile.timeframeKeywords.length > 0
      ? contextProfile.timeframeKeywords[paragraphIndex % contextProfile.timeframeKeywords.length]
      : '';

  // Tìm địa điểm được nhắc trực tiếp ngay trong đoạn văn đang xét (nếu có) để câu mở rộng khớp 100% với địa điểm của đoạn đó
  const lowerBase = cleanBase.toLowerCase();
  let paraLoc = primaryLoc;
  for (const lk of contextProfile.locationKeywords) {
    if (lowerBase.includes(lk)) {
      paraLoc = lk.replace(/(^|\s)([a-z])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`);
      break;
    }
  }

  // Tìm trang phục được nhắc trực tiếp trong đoạn văn đang xét (nếu có)
  let paraOutfit = outfit;
  for (const ok of contextProfile.outfitKeywords) {
    if (lowerBase.includes(ok.toLowerCase())) {
      paraOutfit = ok;
      break;
    }
  }

  // Lấy thêm các câu dữ kiện thực tế từ chính bài gốc (allFactsPool) để làm chất liệu mở rộng sát 100% nội dung bài gốc (không sáng tác thêm tình tiết ngoài bài)
  const relatedSourceFacts: string[] = [];
  if (allFactsPool.length > 0) {
    for (let offset = 0; offset < allFactsPool.length; offset++) {
      const candidateFact = allFactsPool[(paragraphIndex + offset) % allFactsPool.length];
      if (candidateFact && !cleanBase.includes(candidateFact.slice(0, 24))) {
        relatedSourceFacts.push(candidateFact);
      }
      if (relatedSourceFacts.length >= 3) break;
    }
  }

  const normalizeCompanionClause = (rawSent: string): string => {
    const stripped = rawSent.replace(/^(?:But|And|However,?|Yet|Still,?|Meanwhile,?)\s+/i, '').trim();
    if (!stripped) return '';
    const firstWord = stripped.split(/\s+/)[0] || '';
    const isProperStart = /^[A-Z][a-z]+$/.test(firstWord) && !/^(As|In|On|At|For|With|From|After|Before|While|When|Beyond|Seeing|Stepping|Trading|Watching|There|The|This|Her|His|She|He|It)\b/.test(firstWord);
    return isProperStart ? stripped : `${stripped.charAt(0).toLowerCase()}${stripped.slice(1)}`;
  };

  const companionFact1 = normalizeCompanionClause(relatedSourceFacts[0] || '');
  const companionFact2 = normalizeCompanionClause(relatedSourceFacts[1] || '');

  const hasVisualOrWardrobe =
    /\b(wore|wearing|dressed|bikini|bathing\s+suit|swimsuit|swimwear|swim\s+shorts|trunks|crop\s+top|jeans|t-shirt|tank\s+top|dress|gown|cap|sunglasses|ring|slides|sandals|trainers|headphones|look|outfit|silhouette|photo|photographs|spotted)\b/i.test(
      cleanBase
    );
  const isBeachOrWaterScene =
    /\b(beach|yacht|ocean|surf|coast|coastline|shore|sand|island|tropical|waters|sea|pool|sun|soaking|tan|waves)\b/i.test(
      cleanBase
    );
  const hasCareerOrProject =
    /\b(star|actress|actor|frontman|singer|model|supermodel|sports\s+illustrated|cover|magazine|film|movie|series|show|album|career|shoot|runway)\b/i.test(
      cleanBase
    );

  const clauseSpecificElaborations: string[] = [];

  if (language === 'vi') {
    if (companionFact1) {
      clauseSpecificElaborations.push(
        `Bên cạnh chi tiết trên, nội dung bài gốc cũng cho biết thêm rằng ${companionFact1}`
      );
    }
    if (hasVisualOrWardrobe) {
      clauseSpecificElaborations.push(
        `Hình ảnh ghi lại của ${coupleOrSubject}${paraOutfit ? ` trong trang phục ${paraOutfit}` : ''}${paraLoc ? ` tại ${paraLoc}` : ''} làm nổi bật phong cách thời trang cùng vóc dáng săn chắc đúng như những gì bài viết mô tả.`,
        `Từng khung hình cận cảnh trong bài viết đều xoay quanh cách ${primary} phối hợp trang phục và thần thái tự tin trước ống kính${timeframe ? ` vào dịp ${timeframe}` : ''}.`
      );
    }
    if (isBeachOrWaterScene) {
      clauseSpecificElaborations.push(
        `Bối cảnh nắng vàng và biển xanh${paraLoc ? ` ở ${paraLoc}` : ''} trong bài viết càng tôn lên vẻ ngoài rạng rỡ của ${coupleOrSubject} khi tận hưởng những giây phút thư giãn ngoài trời.`
      );
    }
    if (hasCareerOrProject) {
      clauseSpecificElaborations.push(
        `Những thông tin về dấu ấn nghề nghiệp của ${primary} được đề cập trực tiếp trong bài viết giúp người đọc nhận ra ngay nhân vật chính xuất hiện trong loạt ảnh.`
      );
    }
    if (companionFact2) {
      clauseSpecificElaborations.push(
        `Đồng thời, bài viết gốc nhấn mạnh thêm rằng ${companionFact2}`
      );
    }
    clauseSpecificElaborations.push(
      `Mọi chi tiết được ghi nhận quanh sự xuất hiện của ${coupleOrSubject}${paraLoc ? ` tại ${paraLoc}` : ''}${paraOutfit ? ` với ${paraOutfit}` : ''} đều bám sát chuỗi khoảnh khắc thực tế trong bài báo gốc.`,
      `Qua những dữ kiện và hình ảnh cụ thể mà bài viết cung cấp, người xem có thể theo dõi trọn vẹn toàn bộ diễn biến câu chuyện của ${primary} từ đầu đến cuối.`
    );
  } else {
    if (companionFact1) {
      clauseSpecificElaborations.push(
        `Connecting directly with that moment in the report, ${companionFact1}`
      );
    }
    if (hasVisualOrWardrobe) {
      clauseSpecificElaborations.push(
        `As captured in the original photographs, ${coupleOrSubject}${paraOutfit ? ` in ${paraOutfit}` : ''}${paraLoc ? ` at ${paraLoc}` : ''} drew immediate attention for the exact styling, fit, and confident beachside presence highlighted throughout the piece.`,
        `Each angle documented in the source feature focuses on how ${primary} paired the look with natural poise${timeframe ? ` during ${timeframe}` : ''}, keeping the spotlight squarely on the visual details described in the article.`
      );
    }
    if (isBeachOrWaterScene) {
      clauseSpecificElaborations.push(
        `The sun-drenched shoreline setting${paraLoc ? ` in ${paraLoc}` : ''} described in the article frames ${coupleOrSubject} soaking up the warm weather and enjoying an unhurried day by the water while cameras documented the scene.`
      );
    }
    if (hasCareerOrProject) {
      clauseSpecificElaborations.push(
        `The background details mentioned in the original text regarding ${primary}'s modeling and media appearances give readers the exact clues needed to recognize her from the sunlit snapshots.`
      );
    }
    if (companionFact2) {
      clauseSpecificElaborations.push(
        `Furthermore, as the source coverage notes, ${companionFact2}`
      );
    }
    clauseSpecificElaborations.push(
      `Every detail shared in the original report about ${coupleOrSubject}${paraLoc ? ` at ${paraLoc}` : ''}${paraOutfit ? ` wearing ${paraOutfit}` : ''} reinforces the specific visual moments captured in the accompanying photos.`,
      `Taken together, these direct observations from the source article trace the complete appearance of ${primary}${paraLoc ? ` in ${paraLoc}` : ''} without departing from the documented facts of the outing.`
    );
  }

  let combined = cleanBase;
  let attempt = 0;
  while (
    combined.split(/\s+/).filter(Boolean).length < 138 &&
    attempt < clauseSpecificElaborations.length
  ) {
    const addon = clauseSpecificElaborations[attempt];
    if (!combined.includes(addon.slice(0, 28))) {
      combined = combined ? `${combined} ${addon}` : addon;
    }
    attempt++;
  }

  const finalWords = combined.split(/\s+/).filter(Boolean);
  if (finalWords.length > 165) {
    const sliced = finalWords.slice(0, 156).join(' ');
    const lastDot = Math.max(
      sliced.lastIndexOf('. '),
      sliced.lastIndexOf('! '),
      sliced.lastIndexOf('? ')
    );
    if (lastDot > 480) {
      return sliced.slice(0, lastDot + 1).trim();
    }
    return `${sliced}.`;
  }

  return finalWords.join(' ');
}

/**
 * Tạo tiêu đề phụ H2 bám sát trực tiếp vào nội dung của chính đoạn văn (unitText) và ảnh minh họa ngay bên dưới nó
 */
function buildHeadingForParagraph(
  unitText: string,
  contextProfile: ArticleContextProfile,
  sectionIndex: number,
  originalHeadings: string[],
  language: 'en' | 'vi'
): string {
  if (sectionIndex < originalHeadings.length) {
    const orig = originalHeadings[sectionIndex].replace(/^##\s*/, '').trim();
    if (orig.length >= 10 && orig.length <= 95) {
      return orig === orig.toLowerCase()
        ? orig.replace(/(^|\s)([a-z])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`)
        : orig;
    }
  }

  const isVi = language === 'vi';
  const cleanUnit = stripHtmlTags(unitText).replace(/^##\s*/, '').replace(/\s+/g, ' ').trim();
  const lowerUnit = cleanUnit.toLowerCase();
  const primary = contextProfile.primaryPerson || contextProfile.subjectDisplay || 'the Star';
  const secondary = contextProfile.secondaryPerson || '';
  const subjectPair = secondary ? `${primary} & ${secondary}` : primary;

  let paraLoc = '';
  for (const lk of contextProfile.locationKeywords) {
    if (lowerUnit.includes(lk)) {
      paraLoc = lk.replace(/(^|\s)([a-z])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`);
      break;
    }
  }
  if (!paraLoc && contextProfile.locationKeywords[0]) {
    paraLoc = contextProfile.locationKeywords[0].replace(
      /(^|\s)([a-z])/g,
      (_m, p1, p2) => `${p1}${p2.toUpperCase()}`
    );
  }

  let paraOutfit = '';
  for (const ok of contextProfile.outfitKeywords) {
    if (lowerUnit.includes(ok.toLowerCase())) {
      paraOutfit = ok.replace(/(^|\s)([a-z])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`);
      break;
    }
  }

  if (isVi) {
    if (paraOutfit || /\b(wore|wearing|bikini|bathing suit|shorts|crop top|jeans|dress|ring|cap|outfit|look)\b/i.test(cleanUnit)) {
      return `Chi Tiết Hình Ảnh & Phong Cách Thời Trang Của ${subjectPair}${paraOutfit ? ` (${paraOutfit})` : ''}`;
    }
    if (/\b(beach|sun|soaking|water|ocean|coast|sand|vacation)\b/i.test(cleanUnit)) {
      return `Khoảnh Khắc Tắm Nắng Tại Bãi Biển Của ${subjectPair}${paraLoc ? ` Ở ${paraLoc}` : ''}`;
    }
    return `Góc Nhìn Chi Tiết Về Câu Chuyện Của ${subjectPair}${paraLoc ? ` Tại ${paraLoc}` : ''} (Phần ${sectionIndex + 1})`;
  }

  if (
    paraOutfit ||
    /\b(wore|wearing|dressed|bikini|bathing\s+suit|swim\s+shorts|trunks|crop\s+top|jeans|dress|gown|ring|sunglasses|figure|curves|physique)\b/i.test(
      cleanUnit
    )
  ) {
    return paraOutfit
      ? `Candid Visual Details: ${subjectPair} Spotted in ${paraOutfit}${paraLoc ? ` in ${paraLoc}` : ''}`
      : `Standout Beachwear Style and Candid Snapshots of ${subjectPair}${paraLoc ? ` in ${paraLoc}` : ''}`;
  }

  if (/\b(beach|yacht|ocean|surf|coast|shore|sand|island|waters|sun|soaking)\b/i.test(cleanUnit)) {
    return `Inside ${subjectPair}'s Sun-Soaked Beach Moments${paraLoc ? ` in ${paraLoc}` : ''}`;
  }

  if (/\b(star|actress|actor|model|supermodel|sports\s+illustrated|cover|magazine|career|shoot|runway)\b/i.test(cleanUnit)) {
    return `Recognizing ${primary} From Her Signature Modeling Highlights`;
  }

  const fallbackHeadings = [
    `Key Story Details and Candid Moments Featuring ${subjectPair}${paraLoc ? ` in ${paraLoc}` : ''}`,
    `Closer Look at ${subjectPair}'s Appearance${paraLoc ? ` in ${paraLoc}` : ''}`,
    `Every Visual Detail Documented in ${primary}'s Beachside Outing`,
    `Style and Wardrobe Highlights Captured in the Original Photos`,
    `Complete Breakdown of ${subjectPair}'s Sunlit Chapter`,
  ];
  return fallbackHeadings[sectionIndex % fallbackHeadings.length];
}

/**
 * Xây dựng bài viết dài chuẩn SEO từ 2.000 - 5.000 từ:
 * - Bám sát 100% nội dung bên trong bài viết gốc (sourceArticleText) và mở rộng trực tiếp từ dữ kiện bài gốc, TUYỆT ĐỐI KHÔNG sáng tác thêm tình tiết ngoài bài.
 * - Chia từng đoạn văn ngắn chuẩn SEO từ 40 đến 50 từ là xuống dòng (<p>...</p> rõ ràng).
 * - Gắn đầy đủ toàn bộ ảnh trong bài xen kẽ đều giữa các đoạn văn + 2 video YouTube cuối bài.
 */
export function buildLongFormSeoArticle2000To5000Words(params: {
  articleTitle: string;
  focusKeyword: string;
  sourceArticleText: string;
  aiDraftHtml?: string;
  images: ScrapedArticleImage[];
  youtubeVideos: RelatedYouTubeVideo[];
  language: 'en' | 'vi';
  contextProfile?: ArticleContextProfile;
}): { html: string; wordCount: number; paragraphCount: number } {
  const {
    articleTitle,
    focusKeyword,
    sourceArticleText,
    aiDraftHtml,
    images,
    youtubeVideos,
    language,
  } = params;

  const isVi = language === 'vi';
  const profile =
    params.contextProfile ||
    analyzeArticleSubjectAndContext(articleTitle, sourceArticleText, focusKeyword, images);

  // 1. Tách nội dung bên trong bài viết gốc thành các tiêu đề phụ gốc (nếu có) và các đoạn văn thực tế
  const rawLines = String(sourceArticleText || '')
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const originalHeadings: string[] = [];
  const sourceParagraphs: string[] = [];

  for (const line of rawLines) {
    if (line.startsWith('## ')) {
      originalHeadings.push(line.replace(/^##\s*/, '').trim());
    } else if (
      line.length >= 12 &&
      line.length <= 85 &&
      !/[.!]$/.test(line) &&
      (line.endsWith('?') || /^[a-z0-9\s'’“-]+$/i.test(line))
    ) {
      originalHeadings.push(line);
    } else if (line.length >= 25) {
      sourceParagraphs.push(line);
    }
  }

  // Thu thập thêm các đoạn từ AI Draft (nếu có)
  const aiParagraphs: string[] = [];
  if (aiDraftHtml) {
    const hMatches = aiDraftHtml.match(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi) || [];
    for (const hm of hMatches) {
      const ht = stripHtmlTags(hm).replace(/\s+/g, ' ').trim();
      if (ht.length >= 12 && ht.length <= 95 && !originalHeadings.includes(ht)) {
        originalHeadings.push(ht);
      }
    }
    const pMatches = aiDraftHtml.match(/<p\b[^>]*>([\s\S]*?)<\/p>/gi) || [];
    for (const pm of pMatches) {
      const t = stripHtmlTags(pm).replace(/\s+/g, ' ').trim();
      if (t.length > 35 && (!articleTitle || !t.includes(`"${articleTitle}"`))) {
        aiParagraphs.push(t);
      }
    }
  }

  // 2. Tách toàn bộ các câu dữ kiện thực tế từ nội dung bài gốc (allSourceSentences)
  const allSourceSentences: string[] = [];
  for (const sp of sourceParagraphs) {
    const sents = splitIntoSentences(sp);
    for (const s of sents) {
      if (!allSourceSentences.includes(s)) {
        allSourceSentences.push(s);
      }
    }
  }

  // 3. Xây dựng các đơn vị nội dung (factUnits) bám sát 100% vào từng câu trong bài gốc
  const factUnits: string[] = [];

  for (const sp of sourceParagraphs) {
    const sents = splitIntoSentences(sp);
    if (sents.length >= 2) {
      for (const s of sents) {
        factUnits.push(s);
      }
    } else {
      factUnits.push(sp);
    }
  }

  for (const ap of aiParagraphs) {
    if (factUnits.length < 16 && !factUnits.some((u) => u.slice(0, 36) === ap.slice(0, 36))) {
      factUnits.push(ap);
    }
  }

  const primary = profile.primaryPerson || profile.subjectDisplay || 'the star';
  const secondary = profile.secondaryPerson || '';
  const subjectPair = secondary ? `${primary} and ${secondary}` : primary;
  const locs = profile.locationKeywords.map((l) =>
    l.replace(/(^|\s)([a-z])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`)
  );
  const outfits = profile.outfitKeywords;

  const sentencePrefixesEn = [
    'Looking closer at the opening details reported in the article,',
    'Focusing on the specific visual moments captured in the photographs,',
    'Another detail documented in the source story highlights how',
    'Examining the background shared directly in the piece,',
    'Revisiting the scene described in the coverage,',
    'Further underscoring the real-life context shown in the images,',
    'In addition to the candid beachside snapshots, the article points out that',
    'Bringing together the key facts from the report,',
  ];

  const sentencePrefixesVi = [
    'Đi sâu vào chi tiết mở đầu được ghi nhận trong bài viết,',
    'Quan sát kỹ những chi tiết hình ảnh trong loạt ảnh minh họa,',
    'Một tình tiết đáng chú ý khác trong bài gốc cho thấy',
    'Nhìn lại bối cảnh cụ thể được đề cập trực tiếp trong bài,',
    'Phân tích thần thái tự nhiên qua từng khung hình trong bài,',
    'Làm rõ hơn câu chuyện thực tế phía sau những bức ảnh,',
    'Bên cạnh loạt ảnh đời thường, nội dung bài viết còn nhấn mạnh rằng',
    'Tổng hợp lại các dữ kiện cốt lõi từ bài gốc,',
  ];

  let synIdx = 0;
  while (factUnits.length < 15 && synIdx < 15) {
    if (allSourceSentences.length > 0) {
      const sMain = allSourceSentences[synIdx % allSourceSentences.length];
      const sNext =
        allSourceSentences.length > 1
          ? allSourceSentences[(synIdx + 1) % allSourceSentences.length]
          : '';
      const prefix = isVi
        ? sentencePrefixesVi[synIdx % sentencePrefixesVi.length]
        : sentencePrefixesEn[synIdx % sentencePrefixesEn.length];
      const bodySent = `${sMain.charAt(0).toLowerCase()}${sMain.slice(1)}`;
      const combinedUnit =
        sNext && sNext !== sMain
          ? `${prefix} ${bodySent} ${sNext}`
          : `${prefix} ${bodySent}`;
      factUnits.push(combinedUnit);
    } else {
      const fallbackUnit = isVi
        ? `Trong các đoạn văn và hình ảnh minh họa của bài viết, câu chuyện xoay quanh ${subjectPair}${locs[0] ? ` tại ${locs[0]}` : ''}${outfits[0] ? ` với trang phục ${outfits[0]}` : ''} được khắc họa rõ nét qua từng khoảnh khắc thực tế.`
        : `Across the paragraphs and illustrative photographs of the report, the story of ${subjectPair}${locs[0] ? ` in ${locs[0]}` : ''}${outfits[0] ? ` featuring ${outfits[0]}` : ''} unfolds through specific, real-world moments.`;
      factUnits.push(fallbackUnit);
    }
    synIdx++;
  }

  const targetUnits = factUnits.slice(0, 16);
  // Chia mỗi khối mở rộng thành các đoạn văn ngắn 40 - 50 từ xuống dòng rõ ràng theo đúng yêu cầu của người dùng!
  const finalShortParagraphs40To50Words: { h2?: string; text: string }[] = [];

  targetUnits.forEach((unitText, idx) => {
    const expanded150 = expandFactBlockToAround150Words({
      baseFactText: unitText,
      contextProfile: profile,
      allFactsPool: allSourceSentences,
      language,
      paragraphIndex: idx,
    });

    let h2ForPara: string | undefined;
    if (idx > 0 && idx % 2 === 0) {
      const h2Index = Math.floor((idx - 2) / 2);
      h2ForPara = buildHeadingForParagraph(
        unitText,
        profile,
        h2Index,
        originalHeadings,
        language
      );
    }

    const shortChunks = splitTextInto40To50WordParagraphs(expanded150);
    shortChunks.forEach((chunkText, subIdx) => {
      finalShortParagraphs40To50Words.push({
        h2: subIdx === 0 ? h2ForPara : undefined,
        text: chunkText,
      });
    });
  });

  // 4. Lắp ghép HTML: Gắn ảnh #1 ngay đầu bài, chèn xen kẽ toàn bộ ảnh trong bài giữa các đoạn văn 40-50 từ, và 2 video YouTube cuối bài
  const htmlBlocks: string[] = [];
  const totalParas = finalShortParagraphs40To50Words.length;
  let imgIdx = 0;

  const buildImageCaptionFromParagraphs = (img: ScrapedArticleImage, displayNum: number): string => {
    const rawAlt = String(img.alt || '').trim();
    const isGenericOrCuriosityAlt =
      !rawAlt ||
      rawAlt === articleTitle ||
      /\?$|\b(recognize|who are they|who is he|who is she|article image|key photo|story image)\b/i.test(
        rawAlt
      );
    if (!isGenericOrCuriosityAlt && rawAlt.length >= 12) {
      return rawAlt;
    }
    if (allSourceSentences.length > 0) {
      const matchingSent =
        allSourceSentences[(displayNum - 1) % allSourceSentences.length] || '';
      const shortSent = matchingSent.split(/\s+/).slice(0, 18).join(' ').replace(/[,:;]+$/, '');
      if (shortSent.length >= 15) {
        return `${subjectPair}: ${shortSent}${shortSent.endsWith('.') ? '' : '...'}`;
      }
    }
    return `${subjectPair}${locs[0] ? ` in ${locs[0]}` : ''}${outfits[0] ? ` (${outfits[0]})` : ''} - Photo #${displayNum}`;
  };

  const renderFigureBlock = (img: ScrapedArticleImage, displayNum: number) => {
    const cleanAlt = buildImageCaptionFromParagraphs(img, displayNum);
    const altText = cleanAlt.replace(/"/g, '&quot;');
    const sourceBadge = img.isExternal
      ? isVi
        ? `Ảnh bổ sung #${displayNum}`
        : `Supplemental Photo #${displayNum}`
      : isVi
      ? `Ảnh trong bài #${displayNum}`
      : `Article Photo #${displayNum}`;
    return `<figure class="wp-block-image size-large article-image-block" style="margin: 24px 0; text-align: center;">
  <img src="${img.url}" alt="${altText}" referrerpolicy="no-referrer" loading="lazy" style="width: 100%; max-width: 840px; height: auto; border-radius: 12px; margin: 0 auto; display: block;" />
  <figcaption style="font-size: 13px; color: #64748b; margin-top: 8px; font-style: italic;">${altText} (${sourceBadge})</figcaption>
</figure>`;
  };

  if (images.length > 0) {
    htmlBlocks.push(renderFigureBlock(images[imgIdx++], imgIdx));
  }

  const remainingImgs = Math.max(0, images.length - imgIdx);
  const imgStep =
    remainingImgs > 0 ? Math.max(2, Math.floor(totalParas / (remainingImgs + 1))) : 999;

  finalShortParagraphs40To50Words.forEach((item, idx) => {
    if (item.h2) {
      htmlBlocks.push(
        `<h2 style="margin: 28px 0 14px 0; font-weight: 800; line-height: 1.35;">${item.h2}</h2>`
      );
    }

    htmlBlocks.push(
      `<p style="margin: 0 0 18px 0; line-height: 1.85; font-size: 17px;">${item.text}</p>`
    );

    if (
      imgIdx < images.length &&
      ((idx + 1) % imgStep === 0 || idx >= totalParas - (images.length - imgIdx))
    ) {
      htmlBlocks.push(renderFigureBlock(images[imgIdx++], imgIdx));
    }
  });

  while (imgIdx < images.length) {
    htmlBlocks.push(renderFigureBlock(images[imgIdx++], imgIdx));
  }

  if (youtubeVideos.length > 0) {
    const headingText = isVi
      ? '🎬 Video Liên Quan Đáng Chú Ý'
      : '🎬 Related Videos & Exclusive Moments';

    htmlBlocks.push(
      `<h2 style="margin: 32px 0 16px 0; font-weight: 800;">${headingText}</h2>`
    );

    youtubeVideos.forEach((v, idx) => {
      const safeTitle = v.title.replace(/"/g, '&quot;');
      htmlBlocks.push(
        `<div class="wp-youtube-embed-box" style="margin: 20px 0 28px 0;">
  <p style="margin-bottom: 10px;"><strong>Video #${idx + 1}: ${v.title}</strong></p>
  <figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio" style="margin: 12px 0;">
    <div class="wp-block-embed__wrapper" style="position: relative; width: 100%; padding-bottom: 56.25%; height: 0; overflow: hidden; border-radius: 12px; background: #000;">
      <iframe src="https://www.youtube.com/embed/${v.videoId}" title="${safeTitle}" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; border: 0;" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>
    </div>
  </figure>
  <p style="font-size: 13px; color: #475569;">👉 <a href="${v.watchUrl}" target="_blank" rel="noopener noreferrer">${
          isVi ? 'Xem trực tiếp trên YouTube' : 'Watch on YouTube'
        }: ${v.title}</a></p>
</div>`
      );
    });
  }

  const finalHtml = htmlBlocks.join('\n\n');
  const plainWords = stripHtmlTags(finalHtml).split(/\s+/).filter(Boolean).length;

  return {
    html: finalHtml,
    wordCount: plainWords,
    paragraphCount: finalShortParagraphs40To50Words.length,
  };
}

async function fetchImageInlinePartForVision(
  imgUrl: string
): Promise<{ inlineData: { mimeType: string; data: string } } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(imgUrl, {
      headers: { 'User-Agent': SCRAPER_USER_AGENT },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(ct)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 800 || buf.byteLength > 4 * 1024 * 1024) return null;
    return {
      inlineData: {
        mimeType: ct === 'image/jpg' ? 'image/jpeg' : ct,
        data: buf.toString('base64'),
      },
    };
  } catch {
    return null;
  }
}

export async function tryDiscoverSourceArticleImagesFromText(
  rawTitle: string,
  rawBodyText: string,
  existingImages?: { url?: string }[]
): Promise<{
  title: string;
  excerpt: string;
  articleText: string;
  sourceUrl: string;
  images: ScrapedArticleImage[];
} | null> {
  const originSet = new Set<string>(['https://beaware.fun']);
  if (Array.isArray(existingImages)) {
    for (const im of existingImages) {
      try {
        if (im?.url && /^https?:\/\//i.test(im.url)) {
          const u = new URL(im.url);
          if (!/pexels\.|pixabay\.|unsplash\.|bing\.|pinimg\.|pinterest\.|celeb24h\.com/i.test(u.hostname)) {
            originSet.add(u.origin);
          }
        }
      } catch {}
    }
  }
  const candidateOrigins = [...originSet];
  const slugFromTitle = String(rawTitle || '')
    .toLowerCase()
    .replace(/['’"“”?!:;,.()[\]]+/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const firstSentence = splitIntoSentences(rawBodyText)[0] || '';
  const searchSnippet = firstSentence
    .split(/\s+/)
    .slice(0, 9)
    .join(' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const origin of candidateOrigins) {
    try {
      if (slugFromTitle && slugFromTitle.length >= 12) {
        const slugUrl = `${origin}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slugFromTitle)}&_embed`;
        const res = await fetch(slugUrl, { headers: { 'User-Agent': SCRAPER_USER_AGENT } });
        if (res.ok) {
          const arr: any = await res.json();
          if (Array.isArray(arr) && arr[0]?.link) {
            const scraped = await scrapeWebArticleForSeoRewrite(String(arr[0].link));
            if (scraped.images.length > 0) {
              return {
                title: scraped.originalTitle,
                excerpt: scraped.originalExcerpt,
                articleText: scraped.articleText,
                sourceUrl: scraped.sourceUrl,
                images: scraped.images,
              };
            }
          }
        }
      }

      if (searchSnippet && searchSnippet.length >= 18) {
        const searchUrl = `${origin}/wp-json/wp/v2/posts?search=${encodeURIComponent(searchSnippet)}&per_page=3&_embed`;
        const res = await fetch(searchUrl, { headers: { 'User-Agent': SCRAPER_USER_AGENT } });
        if (res.ok) {
          const arr: any = await res.json();
          if (Array.isArray(arr) && arr.length > 0) {
            const probeWords = searchSnippet.toLowerCase().split(/\s+/).slice(0, 5).join(' ');
            const matchedPost =
              arr.find((p: any) =>
                stripHtmlTags(String(p?.content?.rendered || ''))
                  .toLowerCase()
                  .includes(probeWords)
              ) || arr[0];
            if (matchedPost?.link) {
              const scraped = await scrapeWebArticleForSeoRewrite(String(matchedPost.link));
              if (scraped.images.length > 0) {
                return {
                  title: scraped.originalTitle,
                  excerpt: scraped.originalExcerpt,
                  articleText: scraped.articleText,
                  sourceUrl: scraped.sourceUrl,
                  images: scraped.images,
                };
              }
            }
          }
        }
      }
    } catch {
      // ignore discovery error
    }
  }
  return null;
}

export async function generateSeoArticleWithAi(params: {
  topic: string;
  keyword?: string;
  language?: 'en' | 'vi';
  tone?: string;
  categoryName?: string;
  mode?: 'from_text' | 'from_url' | 'full_article' | 'outline' | 'rewrite' | 'seo_meta';
  sourceUrl?: string;
  existingTitle?: string;
  existingContent?: string;
  existingImages?: ScrapedArticleImage[];
  employeeCode?: string;
  autoUpdateIfDuplicate?: boolean;
}) {
  const language: 'en' | 'vi' = params.language === 'vi' ? 'vi' : 'en';

  let scrapedImages: ScrapedArticleImage[] = [];
  let sourceTitle = params.existingTitle ? cleanScrapedTitle(params.existingTitle) : '';
  let sourceExcerpt = '';
  let sourceArticleText = '';
  let resolvedSourceUrl = '';

  const extractNonImageHttpUrl = (inputStr: string): string => {
    const matches = String(inputStr || '').match(/https?:\/\/[^\s"'<>]+/gi) || [];
    for (const rawM of matches) {
      const cleaned = rawM.replace(/[),.;]+$/, '');
      if (!/\.(jpg|jpeg|png|webp|gif|svg|avif)(\?|$)/i.test(cleaned) && !/youtube\.com|youtu\.be/i.test(cleaned)) {
        return cleaned;
      }
    }
    return '';
  };

  const candidateUrl =
    (params.sourceUrl && params.sourceUrl.trim()) ||
    extractNonImageHttpUrl(params.topic) ||
    extractNonImageHttpUrl(params.existingContent || '');

  if (candidateUrl) {
    try {
      const scraped = await scrapeWebArticleForSeoRewrite(candidateUrl);
      scrapedImages = scraped.images;
      if (
        scraped.originalTitle &&
        (!sourceTitle ||
          params.mode === 'from_url' ||
          (!/[?!:]/.test(sourceTitle) && /[?!:]/.test(scraped.originalTitle)))
      ) {
        sourceTitle = scraped.originalTitle;
      }
      sourceExcerpt = scraped.originalExcerpt;
      sourceArticleText = scraped.articleText;
      resolvedSourceUrl = scraped.sourceUrl;
    } catch (err) {
      if (
        params.mode === 'from_url' &&
        !params.existingContent &&
        (!params.existingImages || params.existingImages.length === 0)
      ) {
        throw err;
      }
    }
  }

  const isGeneratedBoilerplate = (txt: string): boolean =>
    /Across the paragraphs and illustrative photographs of the report|Looking closely at the specific details documented in this passage and the accompanying photographs|🎬 Related Videos & Exclusive Moments|🎬 Video Liên Quan Đáng Chú Ý/i.test(
      txt
    );

  // Luôn trích xuất thêm đoạn văn & ảnh minh họa có sẵn trong trình soạn thảo (nhưng loại bỏ các đoạn văn tự sinh từ lần chạy trước để tránh làm bẩn dữ liệu gốc)
  const rawHtmlOrText = [params.topic, params.existingContent]
    .map((s) => String(s || '').trim())
    .filter((s) => s && s !== sourceTitle && s !== candidateUrl && !isGeneratedBoilerplate(s))
    .join('\n\n');

  if (!sourceArticleText && rawHtmlOrText) {
    const extractedParas: string[] = [];
    const pRegex = /<(p|h2|h3|blockquote|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let pm: RegExpExecArray | null;
    while ((pm = pRegex.exec(rawHtmlOrText)) !== null) {
      const cleanP = stripHtmlTags(pm[2])
        .replace(/\s*(?:What|Who|Which) is your (?:absolute )?favorite[\s\S]*$/i, '')
        .replace(/\s*Let['’]s (?:swap|talk)[\s\S]*$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (
        cleanP.length >= 20 &&
        !isGeneratedBoilerplate(cleanP) &&
        !extractedParas.includes(cleanP)
      ) {
        extractedParas.push(cleanP);
      }
    }

    if (extractedParas.length > 0) {
      sourceArticleText = extractedParas.join('\n\n');
    } else {
      sourceArticleText = stripHtmlTags(rawHtmlOrText)
        .replace(/https?:\/\/[^\s"'<>]+/gi, '')
        .split(/\n+/)
        .map((l) => l.trim())
        .filter((l) => l.length >= 20 && !isGeneratedBoilerplate(l))
        .join('\n\n');
    }
  }

  // KIỂM TRA TRÙNG BÀI TRÊN CELEB24H.COM:
  // Nếu bài viết đã tồn tại trên celeb24h.com, lấy thêm dữ kiện & ảnh của bài cũ trên celeb24h.com để bổ sung theo văn phong mở rộng và update ngay bài cũ!
  let duplicateMatch: DuplicateWpPostMatch | null = null;
  if (params.autoUpdateIfDuplicate !== false) {
    try {
      duplicateMatch = await findExistingDuplicatePostOnWp({
        title: sourceTitle || params.existingTitle || params.topic.split('\n')[0]?.trim(),
        sourceUrl: resolvedSourceUrl || candidateUrl,
        articleText: sourceArticleText || rawHtmlOrText,
        baseSiteUrl: DEFAULT_WP_SITE,
      });
    } catch (dupErr) {
      console.warn('[generateSeoArticleWithAi] Duplicate check warning:', dupErr);
    }
  }

  if (duplicateMatch) {
    if (!sourceTitle && duplicateMatch.title) {
      sourceTitle = duplicateMatch.title;
    }
    if (!sourceExcerpt && duplicateMatch.excerpt) {
      sourceExcerpt = duplicateMatch.excerpt;
    }
    // Gộp các đoạn văn gốc đang có trên bài cũ của celeb24h.com với dữ kiện mới để bổ sung mở rộng không mất ý cũ
    const existingCleanLines = duplicateMatch.plainText
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 25 && !isGeneratedBoilerplate(l));
    if (existingCleanLines.length > 0) {
      const combinedLines = [...existingCleanLines];
      if (sourceArticleText) {
        for (const newLine of sourceArticleText.split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
          if (!combinedLines.some((el) => el.slice(0, 35).toLowerCase() === newLine.slice(0, 35).toLowerCase())) {
            combinedLines.push(newLine);
          }
        }
      }
      sourceArticleText = combinedLines.join('\n\n');
    }
    // Bảo toàn toàn bộ ảnh đang có trên bài cũ của celeb24h.com
    if (duplicateMatch.existingImages.length > 0) {
      const seenKeys = new Set(scrapedImages.map((im) => im.url.split('?')[0].toLowerCase()));
      for (const oldIm of duplicateMatch.existingImages) {
        const k = oldIm.url.split('?')[0].toLowerCase();
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          scrapedImages.push(oldIm);
        }
      }
    }
  }

  if (Array.isArray(params.existingImages) && params.existingImages.length > 0) {
    const seenUrls = new Set(scrapedImages.map((im) => im.url.split('?')[0].toLowerCase()));
    for (const im of params.existingImages) {
      if (!im || !im.url) continue;
      const k = String(im.url).split('?')[0].toLowerCase();
      if (!seenUrls.has(k)) {
        seenUrls.add(k);
        scrapedImages.push({
          url: String(im.url),
          alt: String(im.alt || ''),
          isFeatured: scrapedImages.length === 0,
          isExternal: Boolean(im.isExternal),
        });
      }
    }
  }

  if (params.existingContent || params.topic) {
    const inlineImgs = collectImgsFromHtml(
      `${params.topic || ''}\n${params.existingContent || ''}`,
      resolvedSourceUrl || DEFAULT_WP_SITE
    );
    const seenUrls = new Set(scrapedImages.map((im) => im.url.split('?')[0].toLowerCase()));
    for (const im of inlineImgs) {
      const k = im.url.split('?')[0].toLowerCase();
      if (!seenUrls.has(k)) {
        seenUrls.add(k);
        scrapedImages.push({
          url: im.url,
          alt: im.alt || '',
          isFeatured: scrapedImages.length === 0,
          isExternal: false,
        });
      }
    }
  }

  // Nếu người dùng chỉ copy tiêu đề / đoạn văn từ bài gốc (chưa dán link) hoặc chưa lấy được nội dung/ảnh gốc, tự động dò bài gốc theo tiêu đề hoặc câu đầu tiên!
  if ((scrapedImages.length === 0 || !sourceArticleText) && (sourceTitle || sourceArticleText || params.topic)) {
    const discovered = await tryDiscoverSourceArticleImagesFromText(
      sourceTitle || params.topic,
      sourceArticleText || params.topic
    );
    if (discovered && discovered.images.length > 0) {
      if (scrapedImages.length === 0) scrapedImages = discovered.images;
      if (
        discovered.title &&
        (!sourceTitle || (!/[?!:]/.test(sourceTitle) && /[?!:]/.test(discovered.title)))
      ) {
        sourceTitle = discovered.title;
      }
      if (!sourceExcerpt && discovered.excerpt) sourceExcerpt = discovered.excerpt;
      if (!sourceArticleText && discovered.articleText) sourceArticleText = discovered.articleText;
      if (!resolvedSourceUrl && discovered.sourceUrl) resolvedSourceUrl = discovered.sourceUrl;
    }
  }

  const contextProfile = analyzeArticleSubjectAndContext(
    sourceTitle || params.topic,
    sourceArticleText || params.existingContent || params.topic,
    params.keyword,
    scrapedImages
  );

  const effectiveTopic =
    sourceTitle || params.topic.trim() || (params.existingContent || '').slice(0, 120);
  const kw =
    contextProfile.primaryPerson ||
    params.keyword?.trim() ||
    effectiveTopic.split(/[:–—|-]/)[0].trim();

  const generatedTitle = duplicateMatch?.title
    ? duplicateMatch.title
    : cleanScrapedTitle(
        sourceTitle ||
          params.topic.split('\n')[0]?.trim().slice(0, 95) ||
          'Exclusive Celebrity Story & Highlights',
        resolvedSourceUrl || candidateUrl
      );

  const generatedSlug = duplicateMatch?.slug
    ? duplicateMatch.slug
    : generatedTitle
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-')
        .slice(0, 80);

  const firstCleanSent = splitIntoSentences(sourceArticleText)[0] || '';
  const generatedExcerpt =
    duplicateMatch?.excerpt ||
    sourceExcerpt ||
    (firstCleanSent
      ? firstCleanSent.slice(0, 160)
      : `Read the full story about ${contextProfile.subjectDisplay || kw}.`);

  const generatedKeyword = contextProfile.primaryPerson || kw;

  const generatedTags = [
    contextProfile.primaryPerson || generatedKeyword || 'Celebrity',
    ...(contextProfile.secondaryPerson ? [contextProfile.secondaryPerson] : []),
    ...contextProfile.supportingEntities.slice(0, 2),
    params.categoryName || 'Showbiz',
    'Celeb24h',
  ];

  const searchTopicQuery =
    contextProfile.combinedSearchQuery || generatedKeyword || generatedTitle;

  const originalOnlyImages: ScrapedArticleImage[] = scrapedImages.filter((im) => !im.isExternal);
  const relatedVideos = await searchRelatedYouTubeVideos(searchTopicQuery, 2, contextProfile);

  // Nếu bài đã có trên celeb24h.com: gắn luôn bộ ảnh gốc xen kẽ vào giữa các đoạn văn 40-50 từ để update thẳng bài cũ hoàn chỉnh ngay lập tức!
  const imagesToEmbedImmediately = duplicateMatch ? originalOnlyImages : [];

  const longFormResult = buildLongFormSeoArticle2000To5000Words({
    articleTitle: generatedTitle,
    focusKeyword: contextProfile.subjectDisplay || generatedKeyword,
    sourceArticleText,
    aiDraftHtml: '',
    images: imagesToEmbedImmediately,
    youtubeVideos: relatedVideos,
    language,
    contextProfile,
  });

  const primaryFeaturedImage =
    duplicateMatch?.featuredImageUrl || originalOnlyImages[0]?.url || '';

  // NẾU ĐÃ CÓ BÀI TRÊN CELEB24H.COM -> BỔ SUNG THEO VĂN PHONG MỞ RỘNG & UPDATE NGAY BÀI CŨ LUÔN, BÁO LINK ĐỂ NV HỌ LẤY BÀI ĐÃ ĐƯỢC BỔ SUNG!
  let autoUpdatedPostResult: any = null;
  if (duplicateMatch && params.autoUpdateIfDuplicate !== false) {
    try {
      const updateRes = await publishArticleToTarget({
        postId: duplicateMatch.id,
        title: generatedTitle,
        content: longFormResult.html,
        excerpt: generatedExcerpt,
        slug: duplicateMatch.slug || generatedSlug,
        status: 'publish',
        categories:
          duplicateMatch.categories && duplicateMatch.categories.length > 0
            ? duplicateMatch.categories
            : [2],
        tags: generatedTags,
        employeeCode: params.employeeCode || duplicateMatch.employeeCode || 'NV',
        featuredMediaId: duplicateMatch.featuredMediaId || undefined,
        featuredImageUrl: primaryFeaturedImage || undefined,
        featuredImageAlt: generatedTitle,
        sourceUrl: resolvedSourceUrl || candidateUrl || undefined,
        extractedImages: originalOnlyImages,
        skipDuplicateCheck: true,
        targetMode: 'default_wp',
      });
      if (updateRes && updateRes.ok && updateRes.post) {
        autoUpdatedPostResult = {
          ...updateRes.post,
          wasDuplicateUpdated: true,
          duplicateMatchReason: duplicateMatch.matchReason,
          oldWordCount: duplicateMatch.oldWordCount,
          newWordCount: longFormResult.wordCount,
        };
      }
    } catch (updateErr) {
      console.warn('[generateSeoArticleWithAi] Auto-update duplicate post warning:', updateErr);
    }
  }

  return {
    ok: true,
    mode: resolvedSourceUrl ? 'from_url' : 'from_text',
    sourceUrl: resolvedSourceUrl || undefined,
    title: generatedTitle,
    slug: generatedSlug,
    excerpt: generatedExcerpt,
    focusKeyword: generatedKeyword,
    searchQuery: searchTopicQuery,
    tags: generatedTags,
    contentHtml: longFormResult.html,
    wordCount: longFormResult.wordCount,
    paragraphCount: longFormResult.paragraphCount,
    featuredImageUrl: primaryFeaturedImage,
    extractedImages: originalOnlyImages,
    originalImageCount: originalOnlyImages.length,
    externalImageCount: 0,
    youtubeVideos: relatedVideos,
    // Thông tin kiểm tra trùng bài & tự động bổ sung cập nhật bài cũ trên celeb24h.com
    duplicateFound: Boolean(duplicateMatch),
    autoUpdatedExistingPost: Boolean(autoUpdatedPostResult),
    duplicateMatchReason: duplicateMatch?.matchReason || undefined,
    existingPostId: duplicateMatch?.id || undefined,
    existingPostLink: duplicateMatch?.link || undefined,
    oldWordCount: duplicateMatch?.oldWordCount || undefined,
    updatedPost: autoUpdatedPostResult || undefined,
  };
}

export interface OldCeleb24hMissingCheckItem {
  key:
    | 'content_length'
    | 'headings_h2'
    | 'featured_image'
    | 'inline_images'
    | 'youtube_videos'
    | 'excerpt_meta'
    | 'seo_tags';
  label: string;
  isMissing: boolean;
  currentStatus: string;
  actionToTake: string;
}

export interface OldCeleb24hSupplementOptions {
  expandContent?: boolean;
  addHeadingsH2?: boolean;
  setFeaturedImage?: boolean;
  addMissingImages?: boolean;
  addYoutubeVideos?: boolean;
  addExcerptAndTags?: boolean;
}

/**
 * Tra cứu chính xác bài viết cũ trên celeb24h.com theo đường dẫn (URL), ID hoặc Slug,
 * kiểm tra những phần còn thiếu (Nội dung chuẩn 40-50 từ/đoạn, Thẻ H2, Ảnh đại diện, 5-7 Ảnh trong bài, 2 Video YouTube cuối bài, Excerpt, Tags)
 * và tự động bổ sung + update trực tiếp vào đúng bài viết đó trên celeb24h.com.
 */
export async function inspectAndUpdateOldCeleb24hPost(params: {
  celeb24hUrl: string;
  referenceSourceUrl?: string;
  employeeCode?: string;
  language?: 'en' | 'vi';
  autoApplyUpdate?: boolean;
  supplementOptions?: OldCeleb24hSupplementOptions;
}) {
  const language: 'en' | 'vi' = params.language === 'vi' ? 'vi' : 'en';
  const rawInputUrl = String(params.celeb24hUrl || '').trim();
  if (!rawInputUrl) {
    throw new Error('Vui lòng nhập đường dẫn (Link) bài viết cũ trên celeb24h.com!');
  }

  const baseSite = DEFAULT_WP_SITE.replace(/\/+$/, '');
  const opts: Required<OldCeleb24hSupplementOptions> = {
    expandContent: params.supplementOptions?.expandContent !== false,
    addHeadingsH2: params.supplementOptions?.addHeadingsH2 !== false,
    setFeaturedImage: params.supplementOptions?.setFeaturedImage !== false,
    addMissingImages: params.supplementOptions?.addMissingImages !== false,
    addYoutubeVideos: params.supplementOptions?.addYoutubeVideos !== false,
    addExcerptAndTags: params.supplementOptions?.addExcerptAndTags !== false,
  };

  let session: WpPublishAuthSession | null = null;
  try {
    session = await getWpRestSession();
  } catch {
    // Có thể fallback qua public WP-JSON nếu session tạm thời chưa sẵn sàng
  }

  const fetchWpJsonWithOptionalAuth = async (url: string): Promise<any> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8500);
      const headers: Record<string, string> = {
        'User-Agent': SCRAPER_USER_AGENT,
      };
      if (session) {
        headers.Cookie = session.cookieHeader;
        headers['X-WP-Nonce'] = session.restNonce;
      }
      const res = await fetch(url, {
        headers,
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (res.ok) return await res.json();
    } catch {}
    return null;
  };

  // 1. Giải mã Post ID hoặc Slug từ đường dẫn celeb24h.com
  let resolvedWpPost: any = null;
  let directPostId = 0;
  let candidateSlug = '';

  if (/^\d+$/.test(rawInputUrl)) {
    directPostId = Number(rawInputUrl);
  } else {
    try {
      const withProto = /^https?:\/\//i.test(rawInputUrl) ? rawInputUrl : `https://${rawInputUrl}`;
      const u = new URL(withProto);
      const pParam = u.searchParams.get('p') || u.searchParams.get('post') || u.searchParams.get('page_id');
      if (pParam && /^\d+$/.test(pParam)) {
        directPostId = Number(pParam);
      } else {
        const segs = u.pathname.split('/').filter(Boolean);
        // Tìm segment là số ID (VD: /1159 hoặc /archives/1159)
        const numSeg = segs.find((s) => /^\d+$/.test(s));
        if (numSeg && segs.length <= 2) {
          directPostId = Number(numSeg);
        }
        if (segs.length > 0) {
          const lastSeg = decodeURIComponent(segs[segs.length - 1]).replace(/\.(html|htm|php)$/i, '');
          if (lastSeg && !/^\d+$/.test(lastSeg)) {
            candidateSlug = lastSeg;
          }
        }
      }
    } catch {
      candidateSlug = rawInputUrl.replace(/^\/+|\/+$/g, '');
    }
  }

  const restRoot = session ? session.restRoot : `${baseSite}/wp-json/`;

  if (directPostId > 0) {
    resolvedWpPost =
      (await fetchWpJsonWithOptionalAuth(`${restRoot}wp/v2/posts/${directPostId}?_embed&context=edit`)) ||
      (await fetchWpJsonWithOptionalAuth(`${baseSite}/wp-json/wp/v2/posts/${directPostId}?_embed`));
  }

  if (!resolvedWpPost && candidateSlug) {
    const arr =
      (await fetchWpJsonWithOptionalAuth(
        `${restRoot}wp/v2/posts?slug=${encodeURIComponent(candidateSlug)}&status=publish,draft,pending,future,private&_embed&context=edit`
      )) ||
      (await fetchWpJsonWithOptionalAuth(
        `${baseSite}/wp-json/wp/v2/posts?slug=${encodeURIComponent(candidateSlug)}&_embed`
      ));
    if (Array.isArray(arr) && arr[0]?.id) {
      resolvedWpPost = arr[0];
    }
  }

  // Nếu vẫn chưa tìm ra từ URL permalink tùy chỉnh, tải trực tiếp HTML của link celeb24h.com để lấy post ID từ shortlink / wp-json link / body class postid-XXX
  if (!resolvedWpPost && /^https?:\/\//i.test(rawInputUrl)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7500);
      const htmlRes = await fetch(rawInputUrl, {
        headers: { 'User-Agent': SCRAPER_USER_AGENT },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (htmlRes.ok) {
        const pageHtml = await htmlRes.text();
        const shortlinkMatch =
          pageHtml.match(/rel=["']shortlink["'][^>]+href=["'][^"']*\?p=(\d+)/i) ||
          pageHtml.match(/href=["'][^"']*\?p=(\d+)["'][^>]+rel=["']shortlink["']/i) ||
          pageHtml.match(/\/wp-json\/wp\/v2\/posts\/(\d+)\b/i) ||
          pageHtml.match(/\bpostid-(\d+)\b/i) ||
          pageHtml.match(/\b id=["']post-(\d+)["']/i);
        if (shortlinkMatch && shortlinkMatch[1]) {
          const extractedId = Number(shortlinkMatch[1]);
          if (extractedId > 0) {
            resolvedWpPost =
              (await fetchWpJsonWithOptionalAuth(`${restRoot}wp/v2/posts/${extractedId}?_embed&context=edit`)) ||
              (await fetchWpJsonWithOptionalAuth(`${baseSite}/wp-json/wp/v2/posts/${extractedId}?_embed`));
          }
        }
      }
    } catch {}
  }

  // Fallback cuối: dùng findExistingDuplicatePostOnWp
  if (!resolvedWpPost) {
    const dupMatch = await findExistingDuplicatePostOnWp({
      sourceUrl: rawInputUrl,
      slug: candidateSlug || undefined,
      title: candidateSlug ? candidateSlug.replace(/-/g, ' ') : rawInputUrl,
      baseSiteUrl: baseSite,
    });
    if (dupMatch && dupMatch.id > 0) {
      resolvedWpPost =
        (await fetchWpJsonWithOptionalAuth(`${restRoot}wp/v2/posts/${dupMatch.id}?_embed&context=edit`)) ||
        (await fetchWpJsonWithOptionalAuth(`${baseSite}/wp-json/wp/v2/posts/${dupMatch.id}?_embed`));
    }
  }

  if (!resolvedWpPost || !resolvedWpPost.id) {
    throw new Error(
      `Không tìm thấy bài viết tương ứng trên celeb24h.com với đường dẫn: "${rawInputUrl}". Hãy kiểm tra lại link bài viết trên celeb24h.com!`
    );
  }

  // 2. Phân tích chi tiết hiện trạng của bài viết cũ trên celeb24h.com
  const postId = Number(resolvedWpPost.id);
  const postTitle = decodeHtmlEntities(
    typeof resolvedWpPost.title === 'object'
      ? resolvedWpPost.title.raw || resolvedWpPost.title.rendered || ''
      : String(resolvedWpPost.title || '')
  ).trim();
  const postSlug = String(resolvedWpPost.slug || '');
  const postLink = String(resolvedWpPost.link || `${baseSite}/${postId}`).replace(/\/+$/, '');
  const postStatus = String(resolvedWpPost.status || 'publish') as 'publish' | 'draft' | 'future';
  const rawContentHtml = String(
    typeof resolvedWpPost.content === 'object'
      ? resolvedWpPost.content.rendered || resolvedWpPost.content.raw || ''
      : resolvedWpPost.content || ''
  );
  const rawExcerpt = stripHtmlTags(
    typeof resolvedWpPost.excerpt === 'object'
      ? resolvedWpPost.excerpt.raw || resolvedWpPost.excerpt.rendered || ''
      : String(resolvedWpPost.excerpt || '')
  ).trim();
  const postCategories: number[] =
    Array.isArray(resolvedWpPost.categories) && resolvedWpPost.categories.length > 0
      ? resolvedWpPost.categories.map(Number)
      : [2];
  const existingTagIds: number[] = Array.isArray(resolvedWpPost.tags)
    ? resolvedWpPost.tags.map(Number).filter((id: number) => id > 0)
    : [];
  const authorId = Number(resolvedWpPost.author || 6);
  const existingAuthorEmp = resolveEmployeeByWpUserId(authorId);
  const effectiveEmpCode = (params.employeeCode || existingAuthorEmp.code || 'A0006')
    .trim()
    .toUpperCase();

  let featuredMediaId = Number(resolvedWpPost.featured_media || 0);
  let featuredImageUrl = '';
  const embeddedMedia = resolvedWpPost._embedded?.['wp:featuredmedia']?.[0];
  if (embeddedMedia?.source_url) {
    featuredImageUrl = String(embeddedMedia.source_url);
  }

  // Đếm từ, đoạn văn, thẻ H2, ảnh trong bài và video YouTube đang có
  const plainTextWithoutTags = stripHtmlTags(rawContentHtml).replace(/\s+/g, ' ').trim();
  const oldWordCount = plainTextWithoutTags
    ? plainTextWithoutTags.split(/\s+/).filter(Boolean).length
    : 0;
  const oldParagraphCount = (rawContentHtml.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || []).length;
  const oldH2Count = (rawContentHtml.match(/<h[23]\b[^>]*>[\s\S]*?<\/h[23]>/gi) || []).length;

  const existingInlineImgs = collectImgsFromHtml(rawContentHtml, baseSite).map((im, idx) => ({
    url: im.url,
    alt: im.alt || postTitle,
    isFeatured: idx === 0,
    isExternal: false,
  }));
  const oldInlineImageCount = existingInlineImgs.length;

  const existingYtVideos: RelatedYouTubeVideo[] = [];
  const seenYtIds = new Set<string>();
  const ytIframeRegex = /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/gi;
  let ym: RegExpExecArray | null;
  while ((ym = ytIframeRegex.exec(rawContentHtml)) !== null) {
    const vid = ym[1];
    if (vid && !seenYtIds.has(vid)) {
      seenYtIds.add(vid);
      existingYtVideos.push({
        videoId: vid,
        title: `${postTitle} - Video #${existingYtVideos.length + 1}`,
        watchUrl: `https://www.youtube.com/watch?v=${vid}`,
        embedUrl: `https://www.youtube.com/embed/${vid}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      });
    }
  }
  const oldYoutubeCount = existingYtVideos.length;

  // Chẩn đoán danh sách các mục còn thiếu
  const isContentShort = oldWordCount < 1600 || oldParagraphCount < 20;
  const isMissingH2 = oldH2Count < 3;
  const isMissingFeatured = featuredMediaId <= 0 && !featuredImageUrl;
  const isMissingInlineImages = oldInlineImageCount < 5;
  const isMissingYoutube = oldYoutubeCount < 2;
  const isMissingExcerpt = rawExcerpt.length < 45;
  const isMissingTags = existingTagIds.length === 0;

  const missingChecks: OldCeleb24hMissingCheckItem[] = [
    {
      key: 'content_length',
      label: 'Độ dài nội dung chuẩn SEO (2.000–3.500 từ, chia đoạn 40–50 từ)',
      isMissing: isContentShort,
      currentStatus: isContentShort
        ? `Còn ngắn (${oldWordCount} từ · ${oldParagraphCount} đoạn)`
        : `Đạt chuẩn (${oldWordCount} từ · ${oldParagraphCount} đoạn)`,
      actionToTake: isContentShort
        ? 'Mở rộng sâu sát nội dung gốc lên 2.000–3.500 từ, ngắt đoạn 40–50 từ'
        : 'Giữ nguyên nội dung đã đạt chuẩn',
    },
    {
      key: 'headings_h2',
      label: 'Cấu trúc thẻ tiêu đề phụ H2 / H3 trong bài',
      isMissing: isMissingH2,
      currentStatus: isMissingH2 ? `Thiếu thẻ H2 (hiện có ${oldH2Count} thẻ)` : `Đã có ${oldH2Count} thẻ H2/H3`,
      actionToTake: isMissingH2
        ? 'Tự động chèn 5–7 thẻ tiêu đề phụ H2 bám sát từng đoạn văn'
        : 'Giữ nguyên cấu trúc tiêu đề phụ',
    },
    {
      key: 'featured_image',
      label: 'Ảnh đại diện bài viết (Featured Image / Thumbnail)',
      isMissing: isMissingFeatured,
      currentStatus: isMissingFeatured ? 'Chưa có ảnh đại diện' : 'Đã có ảnh đại diện',
      actionToTake: isMissingFeatured
        ? 'Tự động tải ảnh đầu bài lên Media Library làm Featured Image'
        : 'Giữ nguyên ảnh đại diện hiện tại',
    },
    {
      key: 'inline_images',
      label: 'Bộ ảnh minh họa xen kẽ trong bài (Chuẩn 5–7 ảnh)',
      isMissing: isMissingInlineImages,
      currentStatus: isMissingInlineImages
        ? `Thiếu ảnh trong bài (hiện có ${oldInlineImageCount}/5 ảnh)`
        : `Đã đủ ảnh trong bài (${oldInlineImageCount} ảnh)`,
      actionToTake: isMissingInlineImages
        ? `Giữ ${oldInlineImageCount} ảnh cũ & tự động dò/bù thêm ${Math.max(1, 6 - oldInlineImageCount)} ảnh cùng nhân vật/bối cảnh`
        : 'Giữ nguyên bộ ảnh đầy đủ trong bài',
    },
    {
      key: 'youtube_videos',
      label: '2 Video YouTube liên quan ở cuối bài viết',
      isMissing: isMissingYoutube,
      currentStatus: isMissingYoutube
        ? `Thiếu Video YouTube (hiện có ${oldYoutubeCount}/2 video)`
        : `Đã gắn đủ ${oldYoutubeCount} Video YouTube`,
      actionToTake: isMissingYoutube
        ? `Tự động tìm & nhúng thêm ${2 - oldYoutubeCount} Video YouTube đúng nhân vật/sự kiện`
        : 'Giữ nguyên Video YouTube hiện có',
    },
    {
      key: 'excerpt_meta',
      label: 'Mô tả ngắn chuẩn SEO (Meta Description / Excerpt)',
      isMissing: isMissingExcerpt,
      currentStatus: isMissingExcerpt
        ? `Chưa có hoặc quá ngắn (${rawExcerpt.length} ký tự)`
        : `Đã có Excerpt (${rawExcerpt.length} ký tự)`,
      actionToTake: isMissingExcerpt
        ? 'Tự động trích xuất đoạn mô tả Meta Excerpt chuẩn SEO (140–160 ký tự)'
        : 'Giữ nguyên Excerpt hiện tại',
    },
    {
      key: 'seo_tags',
      label: 'Thẻ từ khóa bài viết (WordPress SEO Tags)',
      isMissing: isMissingTags,
      currentStatus: isMissingTags
        ? 'Chưa gắn thẻ Tags nào'
        : `Đã có ${existingTagIds.length} thẻ Tags`,
      actionToTake: isMissingTags
        ? 'Tự động phân tích tên nghệ sĩ & chủ đề để gắn 4–6 thẻ Tags'
        : 'Bổ sung/đồng bộ thẻ Tags nhân vật chính',
    },
  ];

  const totalMissingCount = missingChecks.filter((c) => c.isMissing).length;

  // Nếu người dùng chỉ bấm "Kiểm Tra Bài Cũ Thiếu Gì" (autoApplyUpdate === false), trả về báo cáo chẩn đoán ngay
  if (params.autoApplyUpdate === false) {
    const allCurrentImages = [...existingInlineImgs];
    if (
      featuredImageUrl &&
      !allCurrentImages.some((im) => im.url.split('?')[0] === featuredImageUrl.split('?')[0])
    ) {
      allCurrentImages.unshift({
        url: featuredImageUrl,
        alt: postTitle,
        isFeatured: true,
        isExternal: false,
      });
    }
    return {
      ok: true,
      mode: 'inspect_only',
      postId,
      title: postTitle,
      slug: postSlug,
      link: postLink,
      trackingLink: `${postLink}${postLink.includes('?') ? '&' : '?'}${effectiveEmpCode}`,
      status: postStatus,
      employeeCode: effectiveEmpCode,
      categories: postCategories,
      featuredMediaId,
      featuredImageUrl: featuredImageUrl || allCurrentImages[0]?.url || '',
      oldWordCount,
      oldParagraphCount,
      oldH2Count,
      oldInlineImageCount,
      oldYoutubeCount,
      hasFeaturedImage: !isMissingFeatured,
      hasExcerpt: !isMissingExcerpt,
      hasTags: !isMissingTags,
      missingChecks,
      totalMissingCount,
      contentHtml: rawContentHtml,
      excerpt: rawExcerpt,
      extractedImages: allCurrentImages,
      youtubeVideos: existingYtVideos,
      supplementedItems: [] as string[],
    };
  }

  // 3. Tự động bổ sung những phần còn thiếu & cập nhật trực tiếp bài viết trên celeb24h.com
  const supplementedItems: string[] = [];

  const isGeneratedBoilerplate = (txt: string): boolean =>
    /Across the paragraphs and illustrative photographs of the report|Looking closely at the specific details documented in this passage and the accompanying photographs|🎬 Related Videos & Exclusive Moments|🎬 Video Liên Quan Đáng Chú Ý/i.test(
      txt
    );

  // Lọc ra các đoạn văn gốc thực sự đang có trong bài celeb24h.com
  const extractedExistingParas: string[] = [];
  const pRegex = /<(p|blockquote|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRegex.exec(rawContentHtml)) !== null) {
    const cleanP = stripHtmlTags(pm[2])
      .replace(/\s*(?:What|Who|Which) is your (?:absolute )?favorite[\s\S]*$/i, '')
      .replace(/\s*Let['’]s (?:swap|talk)[\s\S]*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      cleanP.length >= 22 &&
      !isGeneratedBoilerplate(cleanP) &&
      !/^Video #\d+:/i.test(cleanP) &&
      !/^👉\s*(Watch on YouTube|Xem trực tiếp trên YouTube)/i.test(cleanP) &&
      !extractedExistingParas.includes(cleanP)
    ) {
      extractedExistingParas.push(cleanP);
    }
  }

  let mergedArticleText =
    extractedExistingParas.length > 0
      ? extractedExistingParas.join('\n\n')
      : plainTextWithoutTags;

  // Thu thập danh sách ảnh hiện có (featured + inline)
  const finalImages: ScrapedArticleImage[] = [];
  const seenImgKeys = new Set<string>();
  const pushUniqueImg = (url: string, alt: string, isExternal: boolean) => {
    const cleanU = String(url || '').trim();
    if (!cleanU || !/^https?:\/\//i.test(cleanU)) return;
    const key = cleanU
      .split('?')[0]
      .replace(/-(?:150x\d+|2\d\dx\d+|3\d\dx\d+|4\d\dx\d+|5\d\dx\d+|6\d\dx\d+|768x\d+)(?=\.(jpg|jpeg|png|webp|avif)$)/i, '')
      .toLowerCase();
    if (seenImgKeys.has(key)) return;
    seenImgKeys.add(key);
    finalImages.push({
      url: cleanU,
      alt: alt || postTitle,
      isFeatured: finalImages.length === 0,
      isExternal,
    });
  };

  for (const im of existingInlineImgs) {
    pushUniqueImg(im.url, im.alt, false);
  }
  if (featuredImageUrl) {
    pushUniqueImg(featuredImageUrl, postTitle, false);
  }

  // Nếu có truyền link bài gốc tham chiếu hoặc bài cũ thiếu ảnh (< 5 ảnh) / thiếu nội dung, tự động dò bài gốc để lấy thêm ảnh gốc & câu văn gốc
  if (params.referenceSourceUrl && params.referenceSourceUrl.trim()) {
    try {
      const refScraped = await scrapeWebArticleForSeoRewrite(params.referenceSourceUrl.trim());
      if (refScraped.articleText) {
        const extraLines = refScraped.articleText
          .split(/\n+/)
          .map((l) => l.trim())
          .filter((l) => l.length >= 25 && !mergedArticleText.includes(l.slice(0, 35)));
        if (extraLines.length > 0) {
          mergedArticleText = [mergedArticleText, ...extraLines].filter(Boolean).join('\n\n');
        }
      }
      for (const im of refScraped.images) {
        pushUniqueImg(im.url, im.alt || postTitle, false);
      }
    } catch {}
  }

  if ((finalImages.length < 5 || mergedArticleText.length < 250) && opts.addMissingImages) {
    try {
      const discovered = await tryDiscoverSourceArticleImagesFromText(
        postTitle,
        mergedArticleText,
        finalImages
      );
      if (discovered) {
        if (discovered.articleText && mergedArticleText.length < 350) {
          const extraLines = discovered.articleText
            .split(/\n+/)
            .map((l) => l.trim())
            .filter((l) => l.length >= 25 && !mergedArticleText.includes(l.slice(0, 35)));
          if (extraLines.length > 0) {
            mergedArticleText = [mergedArticleText, ...extraLines].filter(Boolean).join('\n\n');
          }
        }
        for (const im of discovered.images) {
          pushUniqueImg(im.url, im.alt || postTitle, false);
        }
      }
    } catch {}
  }

  const contextProfile = analyzeArticleSubjectAndContext(
    postTitle,
    mergedArticleText || postTitle,
    undefined,
    finalImages
  );

  // Nếu tổng số ảnh vẫn < 5 và được bật tự động bù ảnh còn thiếu -> tìm thêm ảnh ngoài cùng nhân vật/bối cảnh để đủ 5-6 ảnh
  const imagesBeforeExternal = finalImages.length;
  if (finalImages.length < 5 && opts.addMissingImages) {
    try {
      const neededExt = Math.max(1, 6 - finalImages.length);
      const extImgs = await searchExternalRelatedImages(
        contextProfile.combinedSearchQuery || contextProfile.primaryPerson || postTitle,
        neededExt,
        seenImgKeys,
        contextProfile
      );
      for (const ext of extImgs) {
        pushUniqueImg(ext.url, ext.alt || contextProfile.subjectDisplay || postTitle, true);
      }
    } catch {}
  }
  const addedImageCount = Math.max(0, finalImages.length - oldInlineImageCount);
  if (addedImageCount > 0) {
    supplementedItems.push(
      `Bổ sung thêm ${addedImageCount} ảnh minh họa còn thiếu (từ ${oldInlineImageCount} ảnh → ${finalImages.length} ảnh trong bài)`
    );
  }

  // Bổ sung Video YouTube liên quan nếu bài cũ chưa đủ 2 video
  const finalYoutubeVideos: RelatedYouTubeVideo[] = [...existingYtVideos];
  if (finalYoutubeVideos.length < 2 && opts.addYoutubeVideos) {
    try {
      const neededVids = 2 - finalYoutubeVideos.length;
      const searchedVids = await searchRelatedYouTubeVideos(
        contextProfile.combinedSearchQuery || contextProfile.primaryPerson || postTitle,
        neededVids,
        contextProfile,
        finalYoutubeVideos.map((v) => v.videoId)
      );
      for (const v of searchedVids) {
        if (!finalYoutubeVideos.some((ev) => ev.videoId === v.videoId)) {
          finalYoutubeVideos.push(v);
        }
      }
      if (finalYoutubeVideos.length > oldYoutubeCount) {
        supplementedItems.push(
          `Gắn bổ sung ${finalYoutubeVideos.length - oldYoutubeCount} Video YouTube liên quan ở cuối bài (${oldYoutubeCount} → ${finalYoutubeVideos.length} video)`
        );
      }
    } catch {}
  }

  // Xây dựng nội dung HTML sau khi bổ sung các phần còn thiếu
  let updatedContentHtml = rawContentHtml;
  let newWordCount = oldWordCount;
  let newParagraphCount = oldParagraphCount;

  const shouldRebuildLongForm =
    (isContentShort && opts.expandContent) || (isMissingH2 && opts.addHeadingsH2);

  if (shouldRebuildLongForm) {
    const longForm = buildLongFormSeoArticle2000To5000Words({
      articleTitle: postTitle,
      focusKeyword: contextProfile.subjectDisplay || contextProfile.primaryPerson || postTitle,
      sourceArticleText: mergedArticleText || postTitle,
      aiDraftHtml: '',
      images: finalImages,
      youtubeVideos: finalYoutubeVideos,
      language,
      contextProfile,
    });
    updatedContentHtml = longForm.html;
    newWordCount = longForm.wordCount;
    newParagraphCount = longForm.paragraphCount;

    if (isContentShort) {
      supplementedItems.push(
        `Mở rộng nội dung chuẩn SEO từ ${oldWordCount.toLocaleString('vi-VN')} từ → ${newWordCount.toLocaleString('vi-VN')} từ (${newParagraphCount} đoạn văn 40–50 từ)`
      );
    }
    if (isMissingH2) {
      const newH2Count = (updatedContentHtml.match(/<h2\b[^>]*>/gi) || []).length;
      supplementedItems.push(
        `Bổ sung cấu trúc thẻ tiêu đề phụ H2 chuẩn SEO (${oldH2Count} → ${newH2Count} thẻ H2)`
      );
    }
  } else {
    // Bài cũ đã dài >= 1600 từ & đã có đủ H2 -> Giữ nguyên văn bản gốc, chỉ chèn thêm ảnh còn thiếu và/hoặc video YouTube còn thiếu!
    let workingHtml = rawContentHtml;
    if (isMissingInlineImages && finalImages.length > oldInlineImageCount && opts.addMissingImages) {
      const newImgsOnly = finalImages.filter(
        (im) => !existingInlineImgs.some((ex) => ex.url.split('?')[0] === im.url.split('?')[0])
      );
      if (newImgsOnly.length > 0) {
        workingHtml = injectImagesIntoHtmlContent(workingHtml, newImgsOnly, postTitle);
      }
    }
    if (isMissingYoutube && finalYoutubeVideos.length > oldYoutubeCount && opts.addYoutubeVideos) {
      const newVidsOnly = finalYoutubeVideos.filter((v) => !seenYtIds.has(v.videoId));
      if (newVidsOnly.length > 0) {
        const isVi = language === 'vi';
        const headingText = isVi
          ? '🎬 Video Liên Quan Đáng Chú Ý'
          : '🎬 Related Videos & Exclusive Moments';
        const vidBlocks: string[] = [];
        if (oldYoutubeCount === 0) {
          vidBlocks.push(`<h2 style="margin: 32px 0 16px 0; font-weight: 800;">${headingText}</h2>`);
        }
        newVidsOnly.forEach((v, idx) => {
          const safeTitle = v.title.replace(/"/g, '&quot;');
          vidBlocks.push(
            `<div class="wp-youtube-embed-box" style="margin: 20px 0 28px 0;">
  <p style="margin-bottom: 10px;"><strong>Video #${oldYoutubeCount + idx + 1}: ${v.title}</strong></p>
  <figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio" style="margin: 12px 0;">
    <div class="wp-block-embed__wrapper" style="position: relative; width: 100%; padding-bottom: 56.25%; height: 0; overflow: hidden; border-radius: 12px; background: #000;">
      <iframe src="https://www.youtube.com/embed/${v.videoId}" title="${safeTitle}" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; border: 0;" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>
    </div>
  </figure>
  <p style="font-size: 13px; color: #475569;">👉 <a href="${v.watchUrl}" target="_blank" rel="noopener noreferrer">${
              isVi ? 'Xem trực tiếp trên YouTube' : 'Watch on YouTube'
            }: ${v.title}</a></p>
</div>`
          );
        });
        workingHtml = `${workingHtml.trim()}\n\n${vidBlocks.join('\n\n')}`;
      }
    }
    updatedContentHtml = workingHtml;
    newWordCount = stripHtmlTags(updatedContentHtml).split(/\s+/).filter(Boolean).length;
    newParagraphCount = (updatedContentHtml.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || []).length;
  }

  // Bổ sung Excerpt nếu thiếu
  const firstCleanSent = splitIntoSentences(mergedArticleText)[0] || '';
  const finalExcerpt =
    !isMissingExcerpt || !opts.addExcerptAndTags
      ? rawExcerpt
      : firstCleanSent
      ? firstCleanSent.slice(0, 160)
      : `Read the full story and see all exclusive photos featuring ${
          contextProfile.subjectDisplay || postTitle
        }.`;
  if (isMissingExcerpt && opts.addExcerptAndTags && finalExcerpt) {
    supplementedItems.push(`Bổ sung Mô tả ngắn chuẩn SEO (Meta Excerpt: ${finalExcerpt.length} ký tự)`);
  }

  // Bổ sung Tags nếu thiếu
  const generatedTags = Array.from(
    new Set(
      [
        contextProfile.primaryPerson,
        contextProfile.secondaryPerson,
        ...contextProfile.supportingEntities.slice(0, 2),
        'Showbiz',
        'Celeb24h',
      ].filter(Boolean) as string[]
    )
  );
  if (isMissingTags && opts.addExcerptAndTags && generatedTags.length > 0) {
    supplementedItems.push(`Tự động tạo & gắn ${generatedTags.length} thẻ Tags SEO (${generatedTags.join(', ')})`);
  }

  // Bổ sung Ảnh đại diện (Featured Image) nếu bài cũ chưa có
  const candidateFeaturedUrl = featuredImageUrl || finalImages[0]?.url || '';
  if (isMissingFeatured && opts.setFeaturedImage && candidateFeaturedUrl) {
    supplementedItems.push('Tự động tải & đặt Ảnh đại diện (Featured Thumbnail) cho bài viết');
  }

  // Đẩy bản cập nhật trực tiếp lên bài viết cũ (postId) trên celeb24h.com
  const publishRes = await publishArticleToTarget({
    postId,
    title: postTitle,
    content: updatedContentHtml,
    excerpt: finalExcerpt,
    slug: postSlug,
    status: 'publish',
    categories: postCategories,
    tags: opts.addExcerptAndTags ? generatedTags : undefined,
    employeeCode: effectiveEmpCode,
    featuredMediaId: featuredMediaId > 0 ? featuredMediaId : undefined,
    featuredImageUrl:
      featuredMediaId <= 0 && opts.setFeaturedImage && candidateFeaturedUrl
        ? candidateFeaturedUrl
        : featuredImageUrl || undefined,
    featuredImageAlt: postTitle,
    extractedImages: finalImages,
    skipDuplicateCheck: true,
    targetMode: 'default_wp',
  });

  const newH2Count = (updatedContentHtml.match(/<h[23]\b[^>]*>/gi) || []).length;
  const newInlineImgCount = (updatedContentHtml.match(/<img\b[^>]*>/gi) || []).length;

  return {
    ok: true,
    mode: 'updated_old_post',
    postId,
    title: postTitle,
    slug: postSlug,
    link: publishRes.post?.link || postLink,
    trackingLink:
      publishRes.post?.trackingLink ||
      `${postLink}${postLink.includes('?') ? '&' : '?'}${effectiveEmpCode}`,
    status: publishRes.post?.status || 'publish',
    employeeCode: effectiveEmpCode,
    categories: postCategories,
    featuredMediaId: publishRes.post?.featuredMediaId || featuredMediaId,
    featuredImageUrl:
      publishRes.post?.featuredImageUrl || candidateFeaturedUrl,
    focusKeyword: contextProfile.primaryPerson || contextProfile.subjectDisplay || '',
    tags: generatedTags,
    oldWordCount,
    newWordCount,
    oldParagraphCount,
    newParagraphCount,
    oldH2Count,
    newH2Count,
    oldInlineImageCount,
    newInlineImageCount: Math.max(newInlineImgCount, finalImages.length),
    originalImageCount: imagesBeforeExternal,
    externalImageCount: Math.max(0, finalImages.length - imagesBeforeExternal),
    oldYoutubeCount,
    newYoutubeCount: finalYoutubeVideos.length,
    missingChecks,
    totalMissingCount,
    supplementedItems:
      supplementedItems.length > 0
        ? supplementedItems
        : ['Đồng bộ & cập nhật lại cấu trúc chuẩn SEO cho bài viết trên celeb24h.com'],
    contentHtml: updatedContentHtml,
    excerpt: finalExcerpt,
    extractedImages: finalImages,
    youtubeVideos: finalYoutubeVideos,
    updatedPost: {
      ...(publishRes.post || {}),
      id: postId,
      title: postTitle,
      link: publishRes.post?.link || postLink,
      trackingLink:
        publishRes.post?.trackingLink ||
        `${postLink}${postLink.includes('?') ? '&' : '?'}${effectiveEmpCode}`,
      status: publishRes.post?.status || 'publish',
      employeeCode: effectiveEmpCode,
      wasDuplicateUpdated: true,
      duplicateMatchReason: `Cập nhật bổ sung phần còn thiếu cho bài cũ #${postId} trên celeb24h.com`,
      oldWordCount,
      newWordCount,
    },
  };
}



