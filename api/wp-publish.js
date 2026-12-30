// Vercel Serverless Function for /api/wp-publish (100% Self-Contained Pure JS)
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const DEFAULT_WP_SITE = process.env.WP_STATS_SITE_URL || 'https://celeb24h.com';
const DEFAULT_WP_USER = process.env.WP_STATS_USERNAME || 'adgoole';
const DEFAULT_WP_PASS = process.env.WP_STATS_PASSWORD || 'Biencualo8282#';

const SCRAPER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

const WP_EMPLOYEE_AUTHOR_MAP = [
  { code: 'M2001', wpUserId: 2, wpUsername: 'Ly', displayName: 'Ms Ly (M2001)', staffUsername: 'MS.LY' },
  { code: 'H2000', wpUserId: 3, wpUsername: 'Huyen', displayName: 'Ms Huyen (H2000)', staffUsername: 'MS.HUYEN' },
  { code: 'H0088', wpUserId: 4, wpUsername: 'Hiep', displayName: 'Hiep MS (H0088)', staffUsername: 'MSHIEP' },
  { code: 'A0005', wpUserId: 5, wpUsername: 'Nhi', displayName: 'Ms Nhi (A0005)', staffUsername: 'MS.NHI' },
  { code: 'A0006', wpUserId: 6, wpUsername: 'adgoole', displayName: 'Mr Google (A0006)', staffUsername: 'Quản Lý (Admin)' },
  { code: 'H0082', wpUserId: 1, wpUsername: 'admin', displayName: 'Admin (H0082)', staffUsername: 'Admin' },
];

const cachedPublishSessions = new Map();

function collectCookiesFromResponse(cookieMap, res) {
  const rawCookies = res.headers && res.headers.getSetCookie ? res.headers.getSetCookie() : [];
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

function serializeCookieMap(cookieMap) {
  return Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function parseTagAttrs(tagHtml) {
  const attrs = {};
  const attrRegex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = attrRegex.exec(tagHtml)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

function parseLoginFormFromHtml(html, pageUrl) {
  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  const forms = [];
  let match;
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

  const hiddenFields = {};
  let userField = '';
  let passField = '';

  const inputRegex = /<input\b([^>]*)>/gi;
  let inMatch;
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

function extractHtmlAlertMessage(html) {
  const candidates = [];
  const patterns = [
    /<div\b[^>]*class=["'][^"']*(?:alert-danger|alert-warning|alert-error|error-message|invalid-feedback|login-error|notice-error)[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi,
    /<(?:p|span)\b[^>]*class=["'][^"']*(?:text-danger|error|invalid-feedback|alert-danger)[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|span)>/gi,
    /<div\b[^>]*role=["']alert["'][^>]*>([\s\S]*?)<\/div>/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(html)) !== null) {
      const text = stripHtmlTags(m[1] || '').replace(/\s+/g, ' ').trim();
      if (text && text.length >= 4 && text.length <= 280) {
        candidates.push(text);
      }
    }
  }
  return Array.from(new Set(candidates)).join(' — ').slice(0, 260);
}

async function fetchWithSafeRedirects(startUrl, init, cookieMap, maxHops = 4) {
  let currentUrl = validateSafePublicHttpUrl(startUrl);
  let currentInit = { ...init, redirect: 'manual' };

  for (let hop = 0; hop <= maxHops; hop++) {
    const cookieStr = serializeCookieMap(cookieMap);
    const mergedHeaders = {
      'User-Agent': SCRAPER_USER_AGENT,
      ...(currentInit.headers || {}),
      ...(cookieStr ? { Cookie: cookieStr } : {}),
    };
    const res = await fetchWithTimeout(
      currentUrl,
      { ...currentInit, headers: mergedHeaders, redirect: 'manual' },
      6500
    );
    collectCookiesFromResponse(cookieMap, res);

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (loc && hop < maxHops) {
        currentUrl = validateSafePublicHttpUrl(new URL(loc, currentUrl).href);
        currentInit = { method: 'GET' };
        continue;
      }
    }
    const html = await res.text();
    return { res, finalUrl: currentUrl, html };
  }

  throw new Error(`Quá nhiều lần chuyển hướng khi truy cập ${startUrl}`);
}

function parseCustomPublishForm(html, pageUrl) {
  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let m;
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

    const hiddenFields = {};
    let titleField = '';
    let contentField = '';
    let excerptField = '';
    let categoryField = '';
    let statusField = '';
    let slugField = '';

    const fieldRegex = /<(?:input|textarea|select)\b([^>]*)>/gi;
    let fm;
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

function extractCategoriesAndPostsFromHtml(html, baseUrl) {
  const categories = [];
  const seenCatNames = new Set();

  const selectRegex = /<select\b([^>]*)>([\s\S]*?)<\/select>/gi;
  let sm;
  while ((sm = selectRegex.exec(html)) !== null) {
    const selectAttrs = parseTagAttrs(sm[1] || '');
    const selectMeta = `${selectAttrs.name || ''} ${selectAttrs.id || ''} ${selectAttrs.class || ''}`;
    if (/lang|locale|country|currency|timezone|sort|order|limit|per_page/i.test(selectMeta)) {
      continue;
    }
    const isLikelyCatalogSelect =
      /cat|catalog|category|danh_muc|chuyen_muc|topic|site|domain|section|type/i.test(selectMeta);
    const optRegex = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let om;
    const tempOpts = [];
    let autoId = 1;
    while ((om = optRegex.exec(sm[2] || '')) !== null) {
      const optAttrs = parseTagAttrs(om[1] || '');
      const val = (optAttrs.value || '').trim();
      const label = stripHtmlTags(om[2] || '').replace(/\s+/g, ' ').trim();
      if (!label || /^(?:--|choose|select|all|chọn|tất cả)/i.test(label) || !val) continue;
      const numericId = /^\d+$/.test(val) ? Number(val) : autoId++;
      tempOpts.push({ id: numericId, name: label, slug: val, count: 0 });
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
    let lm;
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

  const posts = [];
  const seenTitles = new Set();
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm;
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

async function scrapeCustomWebDashboard(initialHtml, dashboardUrl, cookieMap) {
  const baseOrigin = new URL(dashboardUrl).origin;
  const firstPass = extractCategoriesAndPostsFromHtml(initialHtml, dashboardUrl);
  const allCategories = [...firstPass.categories];
  const seenCatNames = new Set(allCategories.map((c) => c.name.toLowerCase()));
  const allPosts = [...firstPass.posts];
  const seenPostTitles = new Set(allPosts.map((p) => p.title.toLowerCase()));
  let publishForm = parseCustomPublishForm(initialHtml, dashboardUrl);

  const subLinks = [];
  const hrefRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let hm;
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

function validateSafePublicHttpUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) throw new Error('URL website không được để trống');
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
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

function fetchWithTimeout(url, options = {}, timeoutMs = 5500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function decodeHtmlEntities(text) {
  if (!text) return '';
  return String(text)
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

function stripHtmlTags(html) {
  if (!html) return '';
  return decodeHtmlEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function resolveWpUserIdByEmployeeCode(code) {
  const clean = String(code || '').trim().toUpperCase();
  const found = WP_EMPLOYEE_AUTHOR_MAP.find((m) => m.code === clean);
  return found ? found.wpUserId : 6;
}

function resolveEmployeeByWpUserId(wpUserId) {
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

function resolveAbsUrl(rawUrl, baseUrl) {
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

function isIgnorableImage(url, altText = '', tagHtml = '') {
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
    lower.includes('emoji') ||
    lower.includes('smilies') ||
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

function stripAdAndRelatedContainersFromHtml(htmlChunk, baseUrl) {
  let cleaned = String(htmlChunk || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<ins\b[^>]*>[\s\S]*?<\/ins>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, '')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, '')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, '');

  cleaned = cleaned.replace(
    /<(div|section|figure|ul|ol|li|p|span|center)\b[^>]+(?:class|id|data-ad|data-widget)=["'][^"']*\b(ad-box|ads-box|ad-container|ads-container|ad-wrapper|ad-slot|ad-unit|ad-banner|ad-block|ads-block|code-block|ai-viewports?|wp-quads|quads-location|advads|adrotate|adsbygoogle|advertisement|advertising|sponsored|promo-box|affiliate|mgid|mgbox|taboola|outbrain|revcontent|zergnet|bidgear|ezoic|mediavine|adthrive|avplayer|related-posts|related_posts|yarpp|jp-relatedposts|crp_related|td-related|td_block_related|jnews_related|inline-related|also-read|read-also|must-read|more-posts|popular-posts|recent-posts|trending-posts|mh-custom-posts|mh-widget|widget|sidebar|sharedaddy|social-share|author-box|post-author|comments-area|post-navigation|newsletter|subscribe|gdpr|cookie)\b[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
    ''
  );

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
      return '';
    }
  );

  return cleaned;
}

function pickBestSrcFromSrcset(srcset, baseUrl) {
  if (!srcset) return '';
  const cleanedSrcset = String(srcset).replace(/data:image\/[^,\s]+,[^\s,]+/gi, '').trim();
  if (!cleanedSrcset || cleanedSrcset.startsWith('data:')) return '';
  const candidates = [];
  const parts = cleanedSrcset.split(/,\s+(?=(?:https?:\/\/|\/\/|\/|[a-zA-Z0-9_-]+\/))/);
  for (const part of parts) {
    const tokens = part.trim().split(/\s+/);
    if (!tokens[0] || tokens[0].startsWith('data:')) continue;
    const u = resolveAbsUrl(tokens[0], baseUrl);
    if (!u || isIgnorableImage(u)) continue;
    let width = 0;
    if (tokens[1] && tokens[1].endsWith('w')) {
      width = parseInt(tokens[1].slice(0, -1), 10) || 0;
    } else if (tokens[1] && tokens[1].endsWith('x')) {
      width = (parseFloat(tokens[1].slice(0, -1)) || 1) * 600;
    }
    if (width > 0 && width < 220) continue;
    candidates.push({ url: u, width });
  }
  if (candidates.length === 0) return '';
  candidates.sort((a, b) => {
    const scoreA = a.width >= 500 && a.width <= 1800 ? a.width + 2000 : a.width;
    const scoreB = b.width >= 500 && b.width <= 1800 ? b.width + 2000 : b.width;
    return scoreB - scoreA;
  });
  return candidates[0].url;
}

function collectImgsFromHtml(htmlChunk, baseUrl) {
  const list = [];
  const unlockedHtml = String(htmlChunk || '').replace(
    /<noscript\b[^>]*>([\s\S]*?)<\/noscript>/gi,
    (_m, inner) => decodeHtmlEntities(inner)
  );
  const expandedHtml = stripAdAndRelatedContainersFromHtml(unlockedHtml, baseUrl);

  const imgRegex = /<img\b[^>]*>/gi;
  let m;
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
    const srcCandidates = [
      tag.match(/\bdata-orig-file=["']([^"']+)["']/i),
      tag.match(/\bdata-large-file=["']([^"']+)["']/i),
      tag.match(/\bdata-full-url=["']([^"']+)["']/i),
      tag.match(/\bdata-large_image=["']([^"']+)["']/i),
      tag.match(/\bdata-hi-res-src=["']([^"']+)["']/i),
      tag.match(/\bdata-original=["']([^"']+)["']/i),
      tag.match(/\bdata-lazy-src=["']([^"']+)["']/i),
      tag.match(/\bdata-src=["']([^"']+)["']/i),
      tag.match(/\bdata-ezsrc=["']([^"']+)["']/i),
      tag.match(/\bdata-url=["']([^"']+)["']/i),
    ];
    for (const sc of srcCandidates) {
      if (sc && sc[1] && !sc[1].trim().startsWith('data:')) {
        const resolved = resolveAbsUrl(sc[1], baseUrl);
        if (resolved && !isIgnorableImage(resolved, alt, tag)) {
          chosen = resolved;
          break;
        }
      }
    }

    if (!chosen) {
      const ssMatches = [
        tag.match(/\bdata-lazy-srcset=["']([^"']+)["']/i),
        tag.match(/\bdata-srcset=["']([^"']+)["']/i),
        tag.match(/\bsrcset=["']([^"']+)["']/i),
      ];
      for (const ss of ssMatches) {
        if (ss && ss[1]) {
          const cand = pickBestSrcFromSrcset(ss[1], baseUrl);
          if (cand && !isIgnorableImage(cand, alt, tag)) {
            chosen = cand;
            break;
          }
        }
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
    if (chosen.includes('/wp-content/uploads/')) {
      chosen = chosen.replace(/-(?:150x\d+|2\d\dx\d+|3\d\dx\d+|4\d\dx\d+|5\d\dx\d+|6\d\dx\d+|768x\d+)(?=\.(jpg|jpeg|png|webp|avif)(\?|$))/i, '');
    }
    list.push({ url: chosen, alt });
  }

  if (list.length === 0) {
    const sourceRegex = /<source\b[^>]*>/gi;
    let sm;
    while ((sm = sourceRegex.exec(expandedHtml)) !== null) {
      const tag = sm[0];
      const ss =
        tag.match(/\bdata-lazy-srcset=["']([^"']+)["']/i) ||
        tag.match(/\bdata-srcset=["']([^"']+)["']/i) ||
        tag.match(/\bsrcset=["']([^"']+)["']/i);
      if (ss && ss[1]) {
        const best = pickBestSrcFromSrcset(ss[1], baseUrl);
        if (best && !isIgnorableImage(best)) {
          list.push({ url: best, alt: '' });
        }
      }
    }

    const htmlWithoutImgs = expandedHtml.replace(/<img\b[^>]*>/gi, '');
    const rawUploadRegex = /https?:\\?\/\\?\/[^"'\s<>\\]+\/wp-content\/uploads\/[^"'\s<>\\]+\.(?:jpg|jpeg|png|webp|avif)(?:\?[^"'\s<>\\]*)?/gi;
    let rm;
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

function isTrackingOrLocalePathSegment(seg) {
  const s = String(seg || '').toLowerCase().trim();
  if (!s) return true;
  if (/^\d+$/.test(s)) return true;
  if (/^(vn\d*|en\d*|us\d*|uk\d*|au\d*|ca\d*|amp|feed|print|page|embed|track)$/i.test(s)) {
    return true;
  }
  if (s.length <= 4 && /^[a-z]{1,3}\d{1,2}$/i.test(s)) return true;
  return false;
}

function humanizeUrlSlugToTitle(pathname) {
  const segs = String(pathname || '')
    .split('/')
    .map((s) => s.replace(/\.(html|htm|php|aspx)$/i, '').trim())
    .filter((s) => s && !isTrackingOrLocalePathSegment(s));
  const best =
    segs.sort((a, b) => b.length - a.length)[0] ||
    String(pathname || '').split('/').filter(Boolean).pop() ||
    '';
  const cleaned = best.replace(/[-_]+/g, ' ').trim();
  if (!cleaned || /^\d+$/.test(cleaned)) return '';
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

function cleanScrapedTitle(rawTitle, sourceUrl) {
  let cleaned = decodeHtmlEntities(rawTitle || '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  let hostBrand = '';
  if (sourceUrl) {
    try {
      const host = new URL(sourceUrl).hostname.replace(/^www\./i, '').toLowerCase();
      hostBrand = host.split('.')[0] || '';
    } catch {}
  }

  cleaned = cleaned.replace(/\s+(?:\||::|«|»|\/\/)\s+[^|«»]{1,50}$/g, '').trim();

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

  cleaned = cleaned
    .replace(
      /\s+[-–—|]\s+[^|–—-]{2,40}\.(com|net|org|fun|vn|info|us|co\.uk|io|me|tv|news|live|online|site|xyz|club|buzz|today|world|media|press|daily|post|times|magazine)$/i,
      ''
    )
    .trim();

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
    return cleaned.replace(/(^\w|\.\s+\w|\b[a-z]{4,})/g, (m) =>
      m.charAt(0).toUpperCase() + m.slice(1)
    );
  }
  return cleaned;
}

function analyzeArticleSubjectAndContext(title, text, userKeyword, existingImages) {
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
        .map((im) => `${(im && im.alt) || ''} ${String((im && im.url) || '').split('/').pop() || ''}`)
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
    'Ultimately', 'As', 'If', 'Or', 'And', 'But', 'Nor', 'So', 'Once',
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

  const exPartnerSet = new Set();
  const exRegex =
    /\b(?:split|divorce|divorced|separated|separation|parted\s+ways)\s+from\s+(?:[a-z-]+\s+){0,3}([A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{1,15}\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15})/gi;
  let exMatch;
  while ((exMatch = exRegex.exec(sample)) !== null) {
    exPartnerSet.add(exMatch[1].trim());
  }

  const stats = new Map();

  const companionRegex =
    /\b(?:with|alongside|beside|and)\s+(?:her|his|their)?\s*(?:new\s+|longtime\s+)?(?:husband|wife|partner|boyfriend|girlfriend|fiance|fiancée|companion|beau)\s*(?:,\s*(?:\d{2}-year-old\s+)?(?:[a-z-]+\s+){0,3})?([A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{1,15}(?:\s+(?:de|van|von|del|da|di|la|le))?\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15}(?:\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,15})?)/g;
  const companionSet = new Set();
  let cm;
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
  let nam;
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
  let bm;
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
  let m;
  const textToScan =
    sample.length >= 100
      ? `${sample} ${imgAltText}`.trim()
      : `${sample} ${imgAltText} ${cleanTitle}`.trim();
  while ((m = regex.exec(textToScan)) !== null) {
    const rawName = m[1].trim().replace(/['’]s$/i, '');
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

  const cleanUserKw = String(userKeyword || '').trim();
  const isInvalidUserKw =
    !cleanUserKw ||
    cleanUserKw.split(/\s+/).length > 4 ||
    stopPhrases.has(cleanUserKw.toLowerCase()) ||
    /\?|\b(spotted|soaking|beach|recognize|who|what|where|when|why|how|model|actress|actor|star|celebrity|outfits|turns|heads|look|like|can|you|her|him|them|familiar|face|sunny|carefree|stylish|moment|facelift|patient|endure|pain|grand|adventure|feels|years|later|more|than|still|pirates|caribbean|movie|movies|film|films|classic|legacy|reasons|secrets|review|ending|explained|franchise|box\s+office)\b/i.test(
      cleanUserKw
    );

  let primaryPerson =
    rankedPeople[0] || (!isInvalidUserKw ? cleanUserKw : '') || '';
  if (!primaryPerson && isWednesdayShowContext) {
    primaryPerson = /\bJenna\s+Ortega\b/i.test(sample) ? 'Jenna Ortega' : 'Wednesday Addams';
  }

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
    .map(([p]) => p)
    .filter(
      (p) =>
        p !== primaryPerson &&
        p !== secondaryPerson &&
        !exPartnerSet.has(p) &&
        !primaryPerson.toLowerCase().includes(p.toLowerCase()) &&
        (!secondaryPerson || !secondaryPerson.toLowerCase().includes(p.toLowerCase()))
    )
    .slice(0, 8);

  const visualSceneText = `${imgAltText} ${sample.slice(0, 2400)}`.toLowerCase();
  const outfitKeywords = [];
  const outfitRegex =
    /\b((?:all-white|snakeskin(?:-print)?|burgundy|vibrant\s+red|vibrant\s+blue|monochromatic\s+black|sharp\s+black|sleek\s+black|minimal\s+black|white|black|red|blue|gold|shimmering\s+gold|glittering\s+gold|floral|striped|pink|green|yellow|navy|chic|skimpy|tiny|polka-dot|leopard(?:-print)?|animal-print|denim|leather|lace|sheer|sequin|silver|gothic|monochrome|tailored|oversized|fitted|linen|silk|satin|cashmere|knit|velvet|plunging|strapless|halter|two-piece|one-piece)\s+(?:two-piece\s+bikini|one-piece\s+swimsuit|bikini|swimsuit|bathing\s+suit|swim\s+shorts|swim\s+trunks|shorts|trunks|dress|gown|mini\s+dress|maxi\s+dress|summer\s+dress|sundress|tank\s+top|crop\s+top|t-shirt|tee|shirt|blouse|top|jacket|blazer|coat|trench\s+coat|cardigan|sweater|jumper|hoodie|suit|silhouette|pantsuit|jumpsuit|jeans|trousers|pants|slacks|skirt|miniskirt|leggings|outfit|ensemble|wardrobe|costume|look|attire|sunglasses|shades|hat|cap|beanie|boots|sneakers|heels|sandals|loafers))\b/gi;
  let om;
  while ((om = outfitRegex.exec(visualSceneText)) !== null) {
    const phrase = om[1]
      .replace(/^(sharp|sleek|minimal|monochromatic)\s+/i, '')
      .replace(/\s+silhouette$/i, ' swimsuit')
      .replace(/\s+/g, ' ')
      .trim();
    if (!outfitKeywords.includes(phrase) && outfitKeywords.length < 6) {
      outfitKeywords.push(phrase);
    }
  }

  const bodyLower = sample.toLowerCase();
  const locationGlossary = [
    'sandy lane', 'barbados', 'saint-tropez', 'french riviera', 'notting hill',
    'west hollywood', 'london', 'malibu', 'venice beach', 'long beach', 'new york city',
    'new york', 'manhattan', 'miami beach', 'miami', 'bahamas', 'cabo san lucas',
    'cabo', 'caribbean', 'cannes', 'paris', 'eiffel tower', 'venice', 'beverly hills',
    'los angeles', 'santa monica', 'calabasas', 'brentwood', 'bel-air', 'hamptons',
    'montauk', 'aspen', 'palm springs', 'hawaii', 'maui', 'ibiza', 'mallorca',
    'mykonos', 'santorini', 'amalfi', 'positano', 'portofino', 'lake como',
    'sardinia', 'capri', 'rome', 'milan', 'florence', 'bora bora', 'tahiti',
    'fiji', 'sydney', 'melbourne', 'toronto', 'vancouver', 'tokyo', 'dubai',
    'nevermore academy', 'ireland', 'dublin'
  ];
  const locationKeywords = [];
  for (const loc of locationGlossary) {
    const escaped = loc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const locRe = new RegExp(`\\b${escaped}\\b`, 'i');
    if (locRe.test(bodyLower) && locationKeywords.length < 4) {
      locationKeywords.push(loc);
    }
  }

  const timeframeKeywords = [];
  const timeRegex =
    /\b((?:in|since|during|by|until|around|early|late|mid-|summer|Spring|winter|fall|autumn)\s+(?:19\d{2}|20\d{2})|(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+(?:\d{1,2},?\s+)?(?:19\d{2}|20\d{2})|(?:this\s+past\s+)(?:january|february|march|april|may|june|july|august|september|october|november|december)|season\s+\d+|19\d{2}s|20\d{2})\b/gi;
  let tm;
  while ((tm = timeRegex.exec(sample)) !== null) {
    const tf = tm[1].replace(/^this\s+past\s+/i, '').replace(/\s+/g, ' ').trim();
    if (!timeframeKeywords.some((k) => k.toLowerCase() === tf.toLowerCase()) && timeframeKeywords.length < 5) {
      timeframeKeywords.push(tf);
    }
  }

  const affirmativeContentLower = bodyLower.replace(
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
  const eventKeywords = [];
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
  const storylineKeywords = [];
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

  const youtubeSearchQueries = [];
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

  let articleCategory = 'celebrity_romance_vacation';
  if (
    /\b(season\s+\d|netflix|showrunners?|episodes?|filming|cast|series|character|sequel|spin-?off|nevermore|addams|reboot|on\s+set|beach\s+set|baywatch)\b/i.test(
      affirmativeContentLower
    )
  ) {
    articleCategory = 'screen_production';
  } else if (
    /\b(red\s+carpet|awards?|gala|premiere|ceremony|gown|golden\s+globes|oscars|emmys|grammys)\b/i.test(
      affirmativeContentLower
    ) &&
    !/\b(yacht|beach|bikini|bathing\s+suit|swim\s+shorts|selling\s+her\s+artwork|street)\b/i.test(
      affirmativeContentLower
    )
  ) {
    articleCategory = 'red_carpet_event';
  } else if (
    /\b(died\s+in|years\s+later|\d{2}\s+years|\d{2}(?:th|st|nd|rd)\s+anniversary|anniversary|retrospective|look\s+back|classic\s+(?:film|movie)|fun\s+facts|premiered\s+.*(?:19|20)\d\d|19[6789]\d|archival|throwback|decades?\s+ago|late\s+actor|legacy)\b/i.test(
      affirmativeContentLower
    )
  ) {
    articleCategory = 'retrospective_feature';
  } else if (
    /\b(notting\s+hill|neighborhood|stroll|streets?\s+of|sidewalk|cafe|coffee|shopping|london|manhattan|new\s+york|west\s+hollywood|beverly\s+hills|selling\s+her\s+artwork)\b/i.test(
      affirmativeContentLower
    ) &&
    !/\b(beach|bikini|swimsuit|ocean|surf|waves|sand|yacht|resort|island|tropical)\b/i.test(affirmativeContentLower)
  ) {
    articleCategory = 'city_neighborhood_outing';
  }

  const subjectDisplay = secondaryPerson
    ? `${primaryPerson} and ${secondaryPerson}`
    : primaryPerson || strippedHeadline.split(/\s+/).slice(0, 5).join(' ') || 'the featured story';

  const combinedSearchQuery =
    youtubeSearchQueries[0] ||
    [
      primaryPerson,
      secondaryPerson,
      eventKeywords[0] || storylineKeywords[0] || '',
      outfitKeywords[0] || '',
      locationKeywords[0] || '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

  return {
    primaryPerson,
    secondaryPerson,
    supportingEntities,
    outfitKeywords,
    locationKeywords,
    timeframeKeywords,
    eventKeywords,
    storylineKeywords,
    youtubeSearchQueries,
    eventWords,
    articleCategory,
    subjectDisplay,
    combinedSearchQuery: combinedSearchQuery || primaryPerson || strippedHeadline,
  };
}

async function enrichArticleContextWithGemini(baseProfile, opts = {}) {
  const cleanExplicit = String(opts.explicitQuery || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[^\p{L}\p{N}\s.'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const imgHints = Array.isArray(opts.existingImages)
    ? opts.existingImages
        .slice(0, 6)
        .map((im) => `${String((im && im.alt) || '').trim()} (${String((im && im.url) || '').split('/').pop() || ''})`)
        .filter(Boolean)
        .join(' | ')
    : '';

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  let nextProfile = { ...baseProfile };

  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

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

        const aiPromise = ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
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
          },
          store: false,
        });

        const timeoutPromise = new Promise((resolve) =>
          setTimeout(() => resolve(null), 4500)
        );
        const resp = await Promise.race([aiPromise, timeoutPromise]);
        if (resp && resp.output_text) {
          const parsed = JSON.parse(resp.output_text);
          const aiPrimary = String(parsed.primaryPerson || '').trim();
          const aiSecondary = String(parsed.secondaryPerson || '').trim();
          const aiChar = String(parsed.characterOrRole || '').trim();
          const aiProject = String(parsed.projectOrMovie || '').trim();
          const aiSupporting = Array.isArray(parsed.supportingPeople)
            ? parsed.supportingPeople.map((s) => String(s || '').trim()).filter(Boolean)
            : [];
          const aiQueries = Array.isArray(parsed.visualSearchQueries)
            ? parsed.visualSearchQueries.map((s) => String(s || '').trim()).filter(Boolean)
            : [];

          const combinedDetected = [
            aiPrimary,
            aiSecondary,
            ...aiSupporting,
            baseProfile.primaryPerson,
            baseProfile.secondaryPerson,
            ...(baseProfile.supportingEntities || []),
          ]
            .map((s) => String(s || '').trim())
            .filter((s) => s.length >= 3);
          const dedupDetected = [];
          const seenLow = new Set();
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
            if (aiSecondary && aiSecondary.toLowerCase() !== String(nextProfile.primaryPerson || '').toLowerCase()) {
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
              ...new Set([...aiSupporting, ...(nextProfile.supportingEntities || [])]),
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
      ...(baseProfile.supportingEntities || []),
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
      !(nextProfile.aiVisualQueries || []).some((q) => q.toLowerCase().includes(cleanExplicit.toLowerCase()))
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

async function searchExternalRelatedImages(rawQuery, limit = 6, excludeKeys = new Set(), contextProfile) {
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

  const normalizeFullResWpUrl = (rawImgUrl) => {
    let cleaned = String(rawImgUrl || '').trim();
    if (cleaned.includes('/wp-content/uploads/')) {
      cleaned = cleaned.replace(
        /-\d{2,4}x\d{2,4}(?=\.(jpg|jpeg|png|webp|avif)(\?|$))/i,
        ''
      );
    }
    return cleaned;
  };

  const getNormKey = (u) =>
    normalizeFullResWpUrl(u)
      .split('?')[0]
      .replace(/_thumbnail(?=\.[a-z]+$)/i, '')
      .replace(/-\d+x\d+(?=\.[a-z]+$)/i, '')
      .toLowerCase();

  const monthNames = [
    '', 'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ];
  const sourceDateHints = [];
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
    const tfLower = String(tf || '').toLowerCase().trim();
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

  const scoredCandidates = [];
  const seen = new Set(excludeKeys);
  const seenMd5 = new Set();

  const hasWordToken = (text, token) => {
    const escaped = String(token || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text);
  };

  const runBingQuery = async (q, firstOffset) => {
    try {
      const url = `https://www.bing.com/images/search?q=${encodeURIComponent(
        q
      )}&setmkt=en-US&setlang=en-US&cc=US&first=${firstOffset}`;
      const res = await fetchWithTimeout(
        url,
        {
          headers: {
            'User-Agent': SCRAPER_USER_AGENT,
            'Accept-Language': 'en-US,en;q=0.9',
            Cookie: '_EDGE_S=mkt=en-us; SRCHHPGUSR=SRCHLANG=en&WLS=2',
          },
        },
        4200
      );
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
          if (
            stockOrGenericBlockRe.test(imgUrl) ||
            stockOrGenericBlockRe.test(String(obj.purl || ''))
          ) {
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

          const uniqueEvMatched = new Set();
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
      // ignore timeout/search errors
    }
  };

  const targetPoolSize = Math.max(limit * 3, 18);
  for (let i = 0; i < uniqueQueries.length; i += 3) {
    if (scoredCandidates.length >= targetPoolSize) break;
    await Promise.all(uniqueQueries.slice(i, i + 3).map((q) => runBingQuery(q, 1)));
  }

  if (scoredCandidates.length < limit) {
    const page2Offset = excludeKeys.size >= 16 ? 61 : 31;
    await Promise.all(uniqueQueries.slice(0, 4).map((q) => runBingQuery(q, page2Offset)));
  }
  if (scoredCandidates.length < limit && excludeKeys.size >= 10) {
    await Promise.all(uniqueQueries.slice(0, 3).map((q) => runBingQuery(q, 91)));
  }

  scoredCandidates.sort((a, b) => b.score - a.score);

  const topCandidate = scoredCandidates[0];
  if (topCandidate && topCandidate.purl && scoredCandidates.length < limit * 2) {
    const stemMatch = topCandidate.url.match(
      /^(https?:\/\/[^?]+?[-_])(\d+)(\.(?:jpg|jpeg|png|webp))$/i
    );
    try {
      const galRes = await fetchWithTimeout(
        topCandidate.purl,
        {
          headers: {
            'User-Agent': SCRAPER_USER_AGENT,
            'Accept-Language': 'en-US,en;q=0.9',
          },
        },
        3500
      );
      if (galRes.ok) {
        const galHtml = await galRes.text();
        const rawUrls =
          galHtml.match(
            /https?:\/\/[^"'\s<>\\]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>\\]*)?/gi
          ) || [];
        const cleanBaseTitle = topCandidate.alt
          .replace(/\s*[•|–—-]\s*(CelebMafia|HawtCelebs|Just\s*Jared|Barnorama).*$/i, '')
          .replace(/\s*\.\.\.$/, '')
          .trim();

        for (const rawU of rawUrls) {
          const fullU = normalizeFullResWpUrl(rawU);
          if (!fullU || isIgnorableImage(fullU)) continue;
          const nKey = getNormKey(fullU);
          if (seen.has(nKey)) continue;

          const isSameNumberedStem =
            stemMatch &&
            fullU.toLowerCase().startsWith(stemMatch[1].toLowerCase()) &&
            new RegExp(
              `^${stemMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\d+\\.(jpg|jpeg|png|webp)$`,
              'i'
            ).test(fullU);

          const lowerU = fullU.toLowerCase();
          const hasAllPTokensInFile =
            !stemMatch && pTokens.length > 0 && pTokens.every((tk) => lowerU.includes(tk));
          const hasOutfitOrEventInFile =
            !stemMatch &&
            [...evTokens, ...outfitTokens].some((tk) => tk.length >= 4 && lowerU.includes(tk));

          if (isSameNumberedStem || (hasAllPTokensInFile && hasOutfitOrEventInFile)) {
            seen.add(nKey);
            scoredCandidates.push({
              url: fullU,
              alt: cleanBaseTitle || topCandidate.alt,
              isFeatured: false,
              isExternal: true,
              score: isSameNumberedStem ? topCandidate.score + 45 : topCandidate.score + 15,
              purl: topCandidate.purl,
            });
          }
        }
      }
    } catch {}
  }

  scoredCandidates.sort((a, b) => b.score - a.score);

  return scoredCandidates.slice(0, limit).map(({ score: _s, purl: _p, ...rest }) => rest);
}

async function searchRelatedYouTubeVideos(rawQuery, limit = 2, contextProfile, excludeVideoIds = []) {
  const cleanQuery = String(rawQuery || '')
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    !cleanQuery &&
    !(contextProfile && contextProfile.primaryPerson) &&
    !(contextProfile && contextProfile.youtubeSearchQueries && contextProfile.youtubeSearchQueries.length)
  ) {
    return [];
  }

  const primaryPerson = ((contextProfile && contextProfile.primaryPerson) || '').trim();
  const secondaryPerson = ((contextProfile && contextProfile.secondaryPerson) || '').trim();
  const supportingEntities = (contextProfile && contextProfile.supportingEntities) || [];
  const storylineKeywords = (contextProfile && contextProfile.storylineKeywords) || [];
  const eventKeywords = (contextProfile && contextProfile.eventKeywords) || [];
  const outfitKeywords = (contextProfile && contextProfile.outfitKeywords) || [];
  const locationKeywords = (contextProfile && contextProfile.locationKeywords) || [];
  const profileQueries = (contextProfile && contextProfile.youtubeSearchQueries) || [];

  const isCustomUserQuery =
    cleanQuery.length >= 4 &&
    cleanQuery.toLowerCase() !== primaryPerson.toLowerCase() &&
    cleanQuery.toLowerCase() !== String((contextProfile && contextProfile.combinedSearchQuery) || '').toLowerCase() &&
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
    .flatMap((e) => String(e || '').toLowerCase().split(/[\s-]+/))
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
        .flatMap((phrase) => String(phrase || '').toLowerCase().split(/[\s-]+/))
        .filter((w) => w.length >= 3 && !topicTokenStop.has(w) && !pTokens.includes(w) && !sTokens.includes(w))
    ),
  ];

  const expandedStoryTokens = new Set(storyTokens);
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

  const excludedSet = new Set(
    (Array.isArray(excludeVideoIds) ? excludeVideoIds : []).map((id) => String(id || '').trim()).filter(Boolean)
  );
  const candidates = [];
  const seen = new Set(excludedSet);

  const decodeYtJsonText = (raw) =>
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
        const res = await fetchWithTimeout(
          searchUrl,
          {
            headers: {
              'User-Agent': SCRAPER_USER_AGENT,
              'Accept-Language': 'en-US,en;q=0.9,vi;q=0.8',
            },
          },
          4200
        );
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
        (contextProfile && contextProfile.articleCategory) !== 'screen_production'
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

function stripTrackingQueryFromUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const toRemove = [];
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

async function scrapeWebArticleForSeoRewrite(rawUrl) {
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
  const paragraphs = [];
  const images = [];
  const seenImgKeys = new Set();

  const addImage = (url, alt = '', isFeatured = false) => {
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

  const cleanBoilerplateTailFromParagraph = (rawTxt) => {
    return rawTxt
      .replace(
        /\s*(?:What|Who|Which) is your (?:absolute )?favorite\b[\s\S]*$/i,
        ''
      )
      .replace(
        /\s*(?:Let['’]s|Drop a comment|Share your thoughts|Tell us in the comments|Sound off in the comments|What do you think\??)\b[\s\S]*$/i,
        ''
      )
      .replace(
        /\s*(?:Scroll down to|Click through to|Stay tuned for|Follow us on)\b[\s\S]*$/i,
        ''
      )
      .trim();
  };

  const isPureBoilerplateLine = (txt) => {
    const lower = txt.toLowerCase();
    return (
      /^(read more|related:|also read|share this|follow us|subscribe|advertisement|sponsored|source:|photo credit|click here|leave a comment|let's swap)/i.test(
        lower
      ) ||
      /^(what|who|which) is your (absolute )?favorite\b/i.test(lower)
    );
  };

  const extractParagraphsFromHtml = (htmlChunk) => {
    const pRegex = /<(p|h2|h3|blockquote|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = pRegex.exec(htmlChunk)) !== null) {
      const tag = m[1].toLowerCase();
      const rawTxt = stripHtmlTags(m[2]).replace(/\s+/g, ' ').trim();
      const txt = cleanBoilerplateTailFromParagraph(rawTxt);
      if (!txt || isPureBoilerplateLine(txt)) continue;
      if ((tag === 'h2' || tag === 'h3') && txt.length >= 8 && txt.length <= 140) {
        const marker = `## ${txt}`;
        if (!paragraphs.includes(marker)) paragraphs.push(marker);
      } else if (txt.length >= 25 && !paragraphs.includes(txt)) {
        paragraphs.push(txt);
      }
    }
  };

  const parseWpPostObject = async (postJson) => {
    if (!postJson || !postJson.id) return;
    if (postJson.title && postJson.title.rendered) {
      originalTitle = cleanScrapedTitle(postJson.title.rendered, cleanUrl);
    }
    if (postJson.excerpt && postJson.excerpt.rendered) {
      originalExcerpt = stripHtmlTags(postJson.excerpt.rendered);
    }

    const embeddedMedia =
      postJson._embedded &&
      postJson._embedded['wp:featuredmedia'] &&
      postJson._embedded['wp:featuredmedia'][0];
    const featUrl =
      (embeddedMedia &&
        embeddedMedia.media_details &&
        embeddedMedia.media_details.sizes &&
        embeddedMedia.media_details.sizes.full &&
        embeddedMedia.media_details.sizes.full.source_url) ||
      (embeddedMedia &&
        embeddedMedia.media_details &&
        embeddedMedia.media_details.sizes &&
        embeddedMedia.media_details.sizes.large &&
        embeddedMedia.media_details.sizes.large.source_url) ||
      (embeddedMedia && embeddedMedia.source_url) ||
      '';
    if (featUrl) {
      addImage(featUrl, originalTitle, true);
    }

    const contentHtml = String((postJson.content && postJson.content.rendered) || '');
    extractParagraphsFromHtml(contentHtml);
    const contentImgs = collectImgsFromHtml(contentHtml, cleanUrl);
    for (const img of contentImgs) {
      addImage(img.url, img.alt || originalTitle, images.length === 0);
    }

    if (images.length === 0 && postJson.id) {
      try {
        const mediaRes = await fetchWithTimeout(
          `${origin}/wp-json/wp/v2/media?parent=${postJson.id}&per_page=20`,
          { headers: { 'User-Agent': SCRAPER_USER_AGENT } },
          3500
        );
        if (mediaRes.ok) {
          const mediaList = await mediaRes.json();
          if (Array.isArray(mediaList)) {
            for (const mItem of mediaList) {
              const mUrl =
                (mItem &&
                  mItem.media_details &&
                  mItem.media_details.sizes &&
                  mItem.media_details.sizes.full &&
                  mItem.media_details.sizes.full.source_url) ||
                (mItem &&
                  mItem.media_details &&
                  mItem.media_details.sizes &&
                  mItem.media_details.sizes.large &&
                  mItem.media_details.sizes.large.source_url) ||
                (mItem && mItem.source_url) ||
                '';
              if (mUrl) {
                addImage(
                  mUrl,
                  decodeHtmlEntities((mItem && mItem.alt_text) || (mItem && mItem.title && mItem.title.rendered) || originalTitle),
                  images.length === 0
                );
              }
            }
          }
        }
      } catch {}
    }
  };

  const pathSegs = parsedUrl.pathname.split('/').filter(Boolean);
  const numericId =
    pathSegs.length > 0 && /^\d+$/.test(pathSegs[0])
      ? Number(pathSegs[0])
      : parsedUrl.searchParams.get('p') && /^\d+$/.test(parsedUrl.searchParams.get('p'))
      ? Number(parsedUrl.searchParams.get('p'))
      : null;

  const slugCandidates = pathSegs
    .map((s) => s.replace(/\.(html|htm|php|aspx)$/i, '').trim())
    .filter((s) => s && !isTrackingOrLocalePathSegment(s))
    .sort((a, b) => b.length - a.length);
  const lastSlugSeg = slugCandidates[0] || '';

  const tryFetchWpRestPost = async (apiEndpoint) => {
    try {
      const wpRes = await fetchWithTimeout(
        apiEndpoint.includes('_embed')
          ? apiEndpoint
          : `${apiEndpoint}${apiEndpoint.includes('?') ? '&' : '?'}_embed`,
        { headers: { 'User-Agent': SCRAPER_USER_AGENT } },
        4500
      );
      if (!wpRes.ok) return;
      const data = await wpRes.json();
      if (Array.isArray(data) && data.length > 0) {
        await parseWpPostObject(data[0]);
      } else if (data && data.id) {
        await parseWpPostObject(data);
      }
    } catch {
      // fallback to HTML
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

  if (paragraphs.length === 0 || images.length === 0 || !originalTitle) {
    try {
      const pageRes = await fetchWithTimeout(
        cleanUrl,
        {
          headers: {
            'User-Agent': SCRAPER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
          },
        },
        4500
      );

      if (pageRes.ok) {
        const html = await pageRes.text();

        const wpJsonLink = html.match(
          /<link[^>]+type=["']application\/json["'][^>]+href=["']([^"']+\/wp\/v2\/posts\/\d+)["']/i
        );
        const shortlinkId = html.match(/<link[^>]+rel=["']shortlink["'][^>]+href=["'][^"']*\?p=(\d+)["']/i);
        const postClassId = html.match(/\bpostid-(\d+)\b/i);

        if (images.length === 0) {
          if (wpJsonLink && wpJsonLink[1]) {
            await tryFetchWpRestPost(resolveAbsUrl(wpJsonLink[1], cleanUrl));
          } else if ((shortlinkId && shortlinkId[1]) || (postClassId && postClassId[1])) {
            const pid = (shortlinkId && shortlinkId[1]) || (postClassId && postClassId[1]);
            await tryFetchWpRestPost(`${origin}/wp-json/wp/v2/posts/${pid}?_embed`);
          }
        }

        if (images.length === 0 || paragraphs.length === 0 || !originalTitle) {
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

          let primaryZone = cleanBody;
          const articleTagMatch = cleanBody.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
          if (articleTagMatch && articleTagMatch[1]) {
            primaryZone = articleTagMatch[1];
          } else {
            const contentDivStart = cleanBody.search(
              /<div\b[^>]+class=["'][^"']*(entry-content|post-content|article-content|td-post-content|single-content|article-body|story-body)[^"']*["'][^>]*>/i
            );
            if (contentDivStart !== -1) {
              const afterStart = cleanBody.slice(contentDivStart, contentDivStart + 120000);
              const stopMatch = afterStart.match(
                /<(div|section|aside|footer)\b[^>]+(id|class)=["'][^"']*\b(related-posts|yarpp|jp-relatedposts|comments-area|post-navigation|site-footer|sidebar|mh-widget|widget)\b[^"']*["']/i
              );
              primaryZone = stopMatch && stopMatch.index ? afterStart.slice(0, stopMatch.index) : afterStart;
            } else {
              const mainMatch = cleanBody.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
              if (mainMatch && mainMatch[1]) primaryZone = mainMatch[1];
            }
          }

          extractParagraphsFromHtml(primaryZone);
          for (const img of collectImgsFromHtml(primaryZone, cleanUrl)) {
            addImage(img.url, img.alt || originalTitle, images.length === 0);
          }
        }
      }
    } catch {
      // Fallback to Jina Reader
    }
  }

  // Kênh dự phòng đặc biệt vượt tường lửa / chống copy (Jina Cloud Headless Browser) chỉ chạy khi trang chặn IP hoặc mã hóa ảnh bằng blob JS
  if (paragraphs.length < 2 || images.length === 0 || !originalTitle) {
    try {
      const jinaRes = await fetchWithTimeout(
        `https://r.jina.ai/${cleanUrl}`,
        {
          headers: {
            Accept: 'application/json',
            'X-With-Images-Summary': 'true',
            'X-No-Cache': 'true',
            'User-Agent': SCRAPER_USER_AGENT,
          },
        },
        6500
      );

      if (jinaRes.ok) {
        const jinaJson = await jinaRes.json().catch(() => null);
        const jData = jinaJson && jinaJson.data;
        if (jData) {
          if (!originalTitle && jData.title) {
            originalTitle = cleanScrapedTitle(String(jData.title), cleanUrl);
          }
          if (!originalExcerpt && jData.description) {
            originalExcerpt = decodeHtmlEntities(String(jData.description));
          }

          const rawMdContent = String(jData.content || '');
          const stopFooterIdx = rawMdContent.search(
            /\n(?:#+\s*)?(?:Related\s+Posts|You\s+May\s+Also\s+Like|More\s+From|Promoted\s+Content|Sponsored\s+Content|Around\s+The\s+Web|Leave\s+a\s+Reply|Leave\s+a\s+Comment)\b/i
          );
          const mdContent = stopFooterIdx !== -1 ? rawMdContent.slice(0, stopFooterIdx) : rawMdContent;

          const cleanedMdForImgs = mdContent.replace(
            /\[!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)\]\((https?:\/\/[^)\s]+)\)/gi,
            (fullMd, _alt, _imgU, linkU) => {
              if (/\.(jpg|jpeg|png|webp|avif)(\?|$)/i.test(linkU)) return fullMd;
              return '';
            }
          );

          const mdImgRegex = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
          let mim;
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
              if (!line || line.length < 25) continue;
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

function splitIntoSentences(text) {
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

function splitTextInto40To50WordParagraphs(text) {
  const cleaned = stripHtmlTags(text).replace(/^##\s*/, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const totalWords = cleaned.split(/\s+/).filter(Boolean);
  if (totalWords.length <= 52) return [totalWords.join(' ')];

  const rawSentences =
    (cleaned.match(/[^.!?]+[.!?]+["'”’)]*/g) || [cleaned])
      .map((s) => s.trim())
      .filter(Boolean);

  const normalizedSentences = [];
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

  const paragraphs = [];
  let currentWords = [];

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
    if (currentWords.length < 22 && paragraphs.length > 0) {
      paragraphs[paragraphs.length - 1] = `${paragraphs[paragraphs.length - 1]} ${currentWords.join(' ')}`;
    } else {
      paragraphs.push(currentWords.join(' '));
    }
  }

  return paragraphs;
}

function extractSpecificFactsFromParagraph(text, profile) {
  const clean = stripHtmlTags(text).replace(/^##\s*/, '').replace(/\s+/g, ' ').trim();
  const sents = splitIntoSentences(clean);
  const firstSent = sents[0] || clean;
  const secondSent = sents[1] || '';
  const thirdSent = sents[2] || '';

  const quotedMatches = [
    ...(clean.match(/['"“‘]([^'"”’]{3,65})['"”’]/g) || []),
  ].map((q) => q.replace(/^['"“‘]|['"”’]$/g, '').trim());

  const yearMatches = [
    ...(clean.match(/\b(19\d{2}s?|20\d{2}s?|\d{1,2}-year-old|\d+\s+years?\b)/gi) || []),
  ];

  const stopSet = new Set([
    'The', 'In', 'On', 'At', 'For', 'With', 'From', 'Into', 'During', 'After', 'Before',
    'While', 'When', 'Where', 'Although', 'Because', 'Since', 'Unless', 'Until', 'Whether',
    'However', 'Moreover', 'Furthermore', 'Meanwhile', 'Instead', 'Beyond', 'Across',
    'Through', 'Between', 'Among', 'Around', 'Inside', 'Outside', 'Behind', 'Beneath',
    'Despite', 'Throughout', 'Alongside', 'Besides', 'Looking', 'Taking', 'Building',
    'Examining', 'Further', 'Adding', 'Bringing', 'Focusing', 'Tracing', 'Stepping',
    'Unpacking', 'Delving', 'Considering', 'Reflecting', 'Revisiting', 'Expanding',
    'According', 'Speaking', 'Walking', 'Strolling', 'Wearing', 'Sporting', 'Showing',
    'Sharing', 'Enjoying', 'Celebrating', 'Appearing', 'Making', 'Keeping', 'Proving',
    'He', 'She', 'They', 'Her', 'His', 'Their', 'This', 'That', 'These', 'Those',
    'Both', 'Each', 'Every', 'Many', 'Most', 'Some', 'Such', 'Other', 'Another',
  ]);
  const properPhrases = [];
  const propRe =
    /\b([A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,18}(?:\s+[A-Z][a-zA-Zéèêëàâäîïôöùûüçñ'-]{2,18}){0,2})\b/g;
  let pm;
  while ((pm = propRe.exec(clean)) !== null) {
    const phrase = pm[1].trim();
    const firstWord = phrase.split(/\s+/)[0].replace(/['’]s$/i, '');
    if (stopSet.has(firstWord)) continue;
    if (!properPhrases.includes(phrase) && properPhrases.length < 8) {
      properPhrases.push(phrase);
    }
  }

  const visualPhrases = [];
  const visRe =
    /\b((?:all-white|snakeskin(?:-print)?|burgundy|white|black|red|blue|gold|shimmering|glittering|floral|striped|pink|green|yellow|navy|chic|skimpy|tiny|polka-dot|leopard|denim|leather|lace|sheer|sequin|silver|tailored|oversized|fitted|linen|silk|satin|cashmere|knit|velvet|casual|relaxed)\s+(?:bikini|swimsuit|bathing\s+suit|swim\s+shorts|swim\s+trunks|shorts|trunks|dress|gown|mini\s+dress|summer\s+dress|top|shirt|blouse|jacket|blazer|coat|suit|jeans|trousers|pants|skirt|outfit|ensemble|wardrobe|sunglasses|look|attire))\b/gi;
  let vm;
  while ((vm = visRe.exec(clean)) !== null) {
    const vp = vm[1].trim();
    if (!visualPhrases.some((x) => x.toLowerCase() === vp.toLowerCase()) && visualPhrases.length < 5) {
      visualPhrases.push(vp);
    }
  }

  return {
    clean,
    sents,
    firstSent,
    secondSent,
    thirdSent,
    quotedMatches,
    yearMatches,
    properPhrases,
    visualPhrases,
    primary: profile.primaryPerson || profile.subjectDisplay || 'the star',
    secondary: profile.secondaryPerson || '',
  };
}

function expandFactBlockToAround150Words({
  baseFactText,
  contextProfile,
  allFactsPool,
  language,
  paragraphIndex,
}) {
  const extracted = extractSpecificFactsFromParagraph(baseFactText, contextProfile);
  const cleanBase = extracted.clean;
  const primary = extracted.primary;
  const secondary = extracted.secondary;
  const coupleOrSubject = secondary ? `${primary} and ${secondary}` : primary;

  const supList = contextProfile.supportingEntities || [];
  const localEntities = extracted.properPhrases.filter(
    (p) =>
      !primary.toLowerCase().includes(p.toLowerCase()) &&
      (!secondary || !secondary.toLowerCase().includes(p.toLowerCase()))
  );
  const anchorEntity =
    localEntities[0] ||
    (supList.length > 0 ? supList[paragraphIndex % supList.length] : '') ||
    coupleOrSubject;
  const secondAnchorEntity =
    localEntities[1] ||
    (supList.length > 1 ? supList[(paragraphIndex + 1) % supList.length] : '') ||
    primary;

  const loc =
    contextProfile.locationKeywords && contextProfile.locationKeywords.length > 0
      ? contextProfile.locationKeywords
          .slice(0, 2)
          .map((l) => l.replace(/\b\w/g, (c) => c.toUpperCase()))
          .join(' and ')
      : '';
  const visualDetail =
    extracted.visualPhrases[0] ||
    (contextProfile.outfitKeywords && contextProfile.outfitKeywords.length > 0
      ? contextProfile.outfitKeywords[paragraphIndex % contextProfile.outfitKeywords.length]
      : '');
  const timeDetail =
    extracted.yearMatches[0] ||
    (contextProfile.timeframeKeywords && contextProfile.timeframeKeywords.length > 0
      ? contextProfile.timeframeKeywords[paragraphIndex % contextProfile.timeframeKeywords.length]
      : '');
  const quotedWork = extracted.quotedMatches[0] || '';

  const relatedSourceFacts = [];
  if (allFactsPool && allFactsPool.length > 0) {
    for (let offset = 0; offset < allFactsPool.length; offset++) {
      const candidateFact = allFactsPool[(paragraphIndex + offset) % allFactsPool.length];
      if (candidateFact && !cleanBase.includes(candidateFact.slice(0, 24))) {
        relatedSourceFacts.push(candidateFact);
      }
      if (relatedSourceFacts.length >= 3) break;
    }
  }
  const normalizeCompanionClause = (rawSent) => {
    const stripped = String(rawSent || '').replace(/^(?:But|And|However,?|Yet|Still,?|Meanwhile,?)\s+/i, '').trim();
    if (!stripped) return '';
    const firstWord = stripped.split(/\s+/)[0] || '';
    const isProperStart = /^[A-Z][a-z]+$/.test(firstWord) && !/^(As|In|On|At|For|With|From|After|Before|While|When|Beyond|Seeing|Stepping|Trading|Watching|There|The|This|Her|His|She|He|It)\b/.test(firstWord);
    return isProperStart ? stripped : `${stripped.charAt(0).toLowerCase()}${stripped.slice(1)}`;
  };
  const companionFact1 = normalizeCompanionClause(relatedSourceFacts[0] || '');
  const companionFact2 = normalizeCompanionClause(relatedSourceFacts[1] || '');

  let combined = cleanBase;
  const factBridgeSentences =
    language === 'vi'
      ? [
          ...(companionFact1
            ? [`Bên cạnh chi tiết trên, nội dung bài gốc cũng cho biết thêm rằng ${companionFact1}`]
            : []),
          `Hình ảnh ghi lại của ${coupleOrSubject}${visualDetail ? ` trong trang phục ${visualDetail}` : ''}${loc ? ` tại ${loc}` : ''} làm nổi bật phong cách thời trang cùng thần thái tự nhiên đúng như những gì bài viết gốc mô tả.`,
          `Khi đặt dữ kiện xoay quanh ${anchorEntity}${quotedWork ? ` cùng dấu ấn "${quotedWork}"` : ''}${timeDetail ? ` vào cột mốc ${timeDetail}` : ''} cạnh các chi tiết trong ảnh minh họa, người đọc dễ dàng theo dõi trọn vẹn mạch câu chuyện thực tế của bài báo.`,
          ...(companionFact2 ? [`Đồng thời, bài viết gốc nhấn mạnh thêm rằng ${companionFact2}`] : []),
          `Mọi chi tiết được ghi nhận quanh sự xuất hiện của ${coupleOrSubject}${loc ? ` ở ${loc}` : ''} đều bám sát chuỗi khoảnh khắc thực tế trong bài báo gốc mà không thêm thắt tình tiết ngoài lề.`,
        ]
      : [
          ...(companionFact1
            ? [`Connecting directly with that moment in the report, ${companionFact1}`]
            : []),
          `As captured in the original photographs, ${coupleOrSubject}${visualDetail ? ` in ${visualDetail}` : ''}${loc ? ` at ${loc}` : ''} drew immediate attention for the exact styling, fit, and confident presence highlighted throughout the piece.`,
          `Connecting the context around ${anchorEntity}${quotedWork ? ` and "${quotedWork}"` : ''}${timeDetail ? ` from ${timeDetail}` : ''} directly to the visual moments in the report gives readers the exact clues and details documented in the source article.`,
          ...(companionFact2
            ? [`Furthermore, as the source coverage notes, ${companionFact2}`]
            : []),
          `Every concrete observation in the source report about ${coupleOrSubject}${loc ? ` in ${loc}` : ''}${visualDetail ? ` wearing ${visualDetail}` : ''} reinforces the specific visual moments captured in the accompanying photos.`,
          `Taken together, these direct observations from the original article trace the complete appearance of ${primary}${loc ? ` in ${loc}` : ''} without departing from the documented facts of the outing.`,
        ];

  let attempt = 0;
  while (
    combined.split(/\s+/).filter(Boolean).length < 138 &&
    attempt < factBridgeSentences.length
  ) {
    const addon = factBridgeSentences[attempt];
    if (!combined.includes(addon.slice(0, 28))) {
      combined = `${combined} ${addon}`;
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

function buildHeadingForParagraph(unitText, profile, headingIndex, originalHeadings, language) {
  const cleanOrig = (originalHeadings || [])
    .map((h) => h.replace(/^##\s*/, '').trim())
    .filter((h) => h.length >= 8 && h.length <= 110);
  if (headingIndex < cleanOrig.length) {
    return cleanOrig[headingIndex];
  }

  const isVi = language === 'vi';
  const extracted = extractSpecificFactsFromParagraph(unitText, profile);
  const primary = extracted.primary;
  const secondary = extracted.secondary;
  const subjectPair = secondary ? `${primary} and ${secondary}` : primary;
  const loc =
    profile.locationKeywords && profile.locationKeywords[0]
      ? profile.locationKeywords[0].replace(/\b\w/g, (c) => c.toUpperCase())
      : '';
  const visual =
    extracted.visualPhrases[0] ||
    (profile.outfitKeywords && profile.outfitKeywords[headingIndex % profile.outfitKeywords.length]) ||
    '';
  const time =
    extracted.yearMatches[0] ||
    (profile.timeframeKeywords && profile.timeframeKeywords[headingIndex % profile.timeframeKeywords.length]) ||
    '';
  const quote = extracted.quotedMatches[0] || '';
  const localEntity =
    extracted.properPhrases.find(
      (p) =>
        !primary.toLowerCase().includes(p.toLowerCase()) &&
        (!secondary || !secondary.toLowerCase().includes(p.toLowerCase()))
    ) || '';

  if (isVi) {
    const viTemplates = [
      `${subjectPair}${loc ? ` Tại ${loc}` : ''}: Chi Tiết Thực Tế Trong Từng Khung Hình`,
      `Dấu Ấn Của ${primary}${quote ? ` Với "${quote}"` : localEntity ? ` Cùng ${localEntity}` : ''} Trong Bài Viết`,
      `Phong Cách Thời Trang${visual ? ` (${visual})` : ''} Của ${subjectPair} Qua Ảnh Minh Họa`,
      `Bối Cảnh Câu Chuyện${time ? ` Năm ${time}` : ''}${loc ? ` Ở ${loc}` : ''} Và Những Dữ Kiện Đáng Chú Ý`,
      `Chi Tiết Đáng Chú Ý Về ${subjectPair}${localEntity ? ` Và ${localEntity}` : ''} Nhìn Từ Nội Dung Chính`,
      `Toàn Cảnh Câu Chuyện Của ${primary} Qua Các Đoạn Văn Gốc`,
    ];
    return viTemplates[headingIndex % viTemplates.length];
  }

  const enTemplates = [
    `${subjectPair}${loc ? ` in ${loc}` : ''}: Inside the Candid Moments Captured on Camera`,
    `${primary}'s Highlights${quote ? ` From "${quote}"` : localEntity ? ` Alongside ${localEntity}` : ''} and Key Story Details`,
    `Standout Style and Visual Details${visual ? `: The ${visual} Look` : ` of ${subjectPair}`}`,
    `Timeline and Context${time ? ` (${time})` : ''}: What the Article Reveals About ${subjectPair}`,
    `Behind the Photographs: ${localEntity || subjectPair}${loc ? ` in ${loc}` : ''} and Notable Highlights`,
    `Every Detail Documented in ${subjectPair}'s Latest Snapshots`,
    `Closer Look at the Visual Details and Background Surrounding ${primary}`,
  ];
  return enTemplates[headingIndex % enTemplates.length];
}

function buildLongFormSeoArticle2000To5000Words({
  articleTitle,
  focusKeyword,
  sourceArticleText,
  images,
  youtubeVideos,
  language,
  contextProfile,
}) {
  const isVi = language === 'vi';
  const profile =
    contextProfile ||
    analyzeArticleSubjectAndContext(articleTitle, sourceArticleText, focusKeyword, images);

  const rawLines = String(sourceArticleText || '')
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const originalHeadings = [];
  const sourceParagraphs = [];

  for (const line of rawLines) {
    const cleanedLine = line
      .replace(/\s*(?:What|Who|Which) is your (?:absolute )?favorite\b[\s\S]*$/i, '')
      .replace(/\s*(?:Let['’]s|Drop a comment|Share your thoughts|Tell us in the comments)\b[\s\S]*$/i, '')
      .trim();
    if (!cleanedLine) continue;

    if (cleanedLine.startsWith('## ')) {
      originalHeadings.push(cleanedLine.replace(/^##\s*/, '').trim());
    } else if (
      cleanedLine.length >= 12 &&
      cleanedLine.length <= 85 &&
      !/[.!]$/.test(cleanedLine) &&
      (cleanedLine.endsWith('?') || /^[a-z0-9\s'’“-]+$/i.test(cleanedLine))
    ) {
      originalHeadings.push(cleanedLine);
    } else if (cleanedLine.length >= 25) {
      sourceParagraphs.push(cleanedLine);
    }
  }

  const allSourceSentences = [];
  for (const sp of sourceParagraphs) {
    const sents = splitIntoSentences(sp);
    for (const s of sents) {
      if (!allSourceSentences.includes(s)) {
        allSourceSentences.push(s);
      }
    }
  }

  const factUnits = [];
  for (const sp of sourceParagraphs) {
    const sents = splitIntoSentences(sp);
    if (sents.length >= 2) {
      for (const s of sents) {
        factUnits.push(s);
      }
    } else if (sp.length >= 25) {
      factUnits.push(sp);
    }
  }

  const primary = profile.primaryPerson || profile.subjectDisplay || 'the star';
  const secondary = profile.secondaryPerson || '';
  const subjectPair = secondary ? `${primary} and ${secondary}` : primary;
  const locs = (profile.locationKeywords || []).map((l) =>
    l.replace(/\b\w/g, (c) => c.toUpperCase())
  );
  const outfits = profile.outfitKeywords || [];

  let synIdx = 0;
  while (factUnits.length < 15 && synIdx < Math.max(allSourceSentences.length * 2, 15)) {
    if (allSourceSentences.length > 0) {
      const sA = allSourceSentences[synIdx % allSourceSentences.length];
      const sB =
        allSourceSentences[(synIdx + 1) % allSourceSentences.length] || '';
      const prefix = isVi
        ? 'Đi sâu vào dữ kiện thực tế và hình ảnh được ghi nhận trong bài gốc:'
        : 'Focusing on the documented details and visual moments from the source report:';

      const combinedUnit =
        sB && sB !== sA ? `${prefix} ${sA} ${sB}` : `${prefix} ${sA}`;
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
  const finalShortParagraphs40To50Words = [];

  targetUnits.forEach((unitText, idx) => {
    const expanded150 = expandFactBlockToAround150Words({
      baseFactText: unitText,
      contextProfile: profile,
      allFactsPool: allSourceSentences,
      language,
      paragraphIndex: idx,
    });

    let h2ForPara;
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

  const htmlBlocks = [];
  const totalParas = finalShortParagraphs40To50Words.length;
  let imgIdx = 0;

  const buildImageCaptionFromParagraphs = (img, displayNum) => {
    const rawAlt = String((img && img.alt) || '').trim();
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

  const renderFigureBlock = (img, displayNum) => {
    const cleanAlt = buildImageCaptionFromParagraphs(img, displayNum);
    const altText = String(cleanAlt).replace(/"/g, '&quot;');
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

    htmlBlocks.push(`<h2 style="margin: 32px 0 16px 0; font-weight: 800;">${headingText}</h2>`);

    youtubeVideos.forEach((v, idx) => {
      const safeTitle = String(v.title || '').replace(/"/g, '&quot;');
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

async function tryDiscoverSourceArticleImagesFromText(rawTitle, rawBodyText) {
  const candidateOrigins = ['https://beaware.fun'];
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
        const res = await fetchWithTimeout(
          slugUrl,
          { headers: { 'User-Agent': SCRAPER_USER_AGENT } },
          3500
        );
        if (res.ok) {
          const arr = await res.json();
          if (Array.isArray(arr) && arr[0] && arr[0].link) {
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
        const res = await fetchWithTimeout(
          searchUrl,
          { headers: { 'User-Agent': SCRAPER_USER_AGENT } },
          3500
        );
        if (res.ok) {
          const arr = await res.json();
          if (Array.isArray(arr) && arr.length > 0) {
            const probeWords = searchSnippet.toLowerCase().split(/\s+/).slice(0, 5).join(' ');
            const matchedPost =
              arr.find((p) =>
                stripHtmlTags(String((p && p.content && p.content.rendered) || ''))
                  .toLowerCase()
                  .includes(probeWords)
              ) || arr[0];
            if (matchedPost && matchedPost.link) {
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
    } catch {}
  }
  return null;
}

async function generateSeoArticleWithAiFast(params) {
  const language = params.language === 'vi' ? 'vi' : 'en';
  let scrapedImages = [];
  let sourceTitle = params.existingTitle ? cleanScrapedTitle(params.existingTitle) : '';
  let sourceExcerpt = '';
  let sourceArticleText = '';
  let resolvedSourceUrl = '';

  const extractNonImageHttpUrl = (inputStr) => {
    const matches = String(inputStr || '').match(/https?:\/\/[^\s"'<>]+/gi) || [];
    for (const rawM of matches) {
      const cleaned = rawM.replace(/[),.;]+$/, '');
      if (!/\.(jpg|jpeg|png|webp|gif|svg|avif)(\?|$)/i.test(cleaned) && !/youtube\.com|youtu\.be/i.test(cleaned)) {
        return cleaned;
      }
    }
    return '';
  };

  const urlToScrape =
    String(params.sourceUrl || '').trim() ||
    extractNonImageHttpUrl(params.topic) ||
    extractNonImageHttpUrl(params.existingContent);

  if (urlToScrape) {
    try {
      const scraped = await scrapeWebArticleForSeoRewrite(urlToScrape);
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
      if (params.mode === 'from_url') throw err;
    }
  }

  const isGeneratedBoilerplate = (txt) =>
    /Across the paragraphs and illustrative photographs of the report|Looking closely at the specific details documented in this passage and the accompanying photographs|🎬 Related Videos & Exclusive Moments|🎬 Video Liên Quan Đáng Chú Ý/i.test(
      txt
    );

  const rawHtmlOrText = [params.topic, params.existingContent]
    .map((s) => String(s || '').trim())
    .filter((s) => s && s !== sourceTitle && s !== urlToScrape && !isGeneratedBoilerplate(s))
    .join('\n\n');

  if (!sourceArticleText && rawHtmlOrText) {
    const extractedParas = [];
    const pRegex = /<(p|h2|h3|blockquote|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let pm;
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

  if (Array.isArray(params.existingImages) && params.existingImages.length > 0) {
    const seen = new Set(scrapedImages.map((im) => im.url.split('?')[0].toLowerCase()));
    for (const ex of params.existingImages) {
      if (!ex || !ex.url) continue;
      const k = String(ex.url).split('?')[0].toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        scrapedImages.push({
          url: String(ex.url),
          alt: String(ex.alt || sourceTitle || 'Article Image'),
          isFeatured: scrapedImages.length === 0,
          isExternal: Boolean(ex.isExternal),
        });
      }
    }
  }

  if (params.existingContent || params.topic) {
    const existingImgs = collectImgsFromHtml(
      `${params.topic || ''}\n${params.existingContent || ''}`,
      resolvedSourceUrl || DEFAULT_WP_SITE
    );
    const seen = new Set(scrapedImages.map((im) => im.url.split('?')[0].toLowerCase()));
    for (const ex of existingImgs) {
      const k = ex.url.split('?')[0].toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        scrapedImages.push({
          url: ex.url,
          alt: ex.alt || sourceTitle || 'Article Image',
          isFeatured: scrapedImages.length === 0,
          isExternal: false,
        });
      }
    }
  }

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
    sourceTitle || String(params.topic || '').trim() || String(params.existingContent || '').slice(0, 120);
  const kw =
    contextProfile.primaryPerson ||
    String(params.keyword || '').trim() ||
    effectiveTopic.split(/[:–—|-]/)[0].trim();

  const generatedTitle = cleanScrapedTitle(
    sourceTitle ||
      String(params.topic || '').split('\n')[0].trim().slice(0, 95) ||
      'Exclusive Celebrity Story & Highlights',
    resolvedSourceUrl || urlToScrape
  );

  const generatedSlug = generatedTitle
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
    sourceExcerpt ||
    (firstCleanSent
      ? firstCleanSent.slice(0, 158)
      : `Read the full story about ${contextProfile.subjectDisplay || kw}.`);

  const generatedKeyword =
    (contextProfile.primaryPerson || kw).slice(0, 55) || 'Celebrity';
  const generatedTags = [
    contextProfile.primaryPerson || generatedKeyword,
    ...(contextProfile.secondaryPerson ? [contextProfile.secondaryPerson] : []),
    ...(contextProfile.supportingEntities || []).slice(0, 2),
    params.categoryName || 'Showbiz',
    'Celeb24h',
  ];

  const searchTopicQuery =
    contextProfile.combinedSearchQuery || generatedKeyword || generatedTitle;

  const originalOnlyImages = scrapedImages.filter((im) => !im.isExternal);
  const relatedVideos = await searchRelatedYouTubeVideos(searchTopicQuery, 2, contextProfile);

  const longFormResult = buildLongFormSeoArticle2000To5000Words({
    articleTitle: generatedTitle,
    focusKeyword: contextProfile.subjectDisplay || generatedKeyword,
    sourceArticleText,
    images: [],
    youtubeVideos: relatedVideos,
    language,
    contextProfile,
  });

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
    featuredImageUrl: (originalOnlyImages[0] && originalOnlyImages[0].url) || '',
    extractedImages: originalOnlyImages,
    sourceImages: originalOnlyImages,
    externalImages: [],
    originalImageCount: originalOnlyImages.length,
    externalImageCount: 0,
    youtubeVideos: relatedVideos,
  };
}

async function getWpRestSession(
  forceRefresh = false,
  customSiteUrl,
  customUsername,
  customPassword,
  customLoginUrl
) {
  const safeBase = customSiteUrl
    ? new URL(validateSafePublicHttpUrl(customSiteUrl)).origin
    : DEFAULT_WP_SITE.replace(/\/+$/, '');
  const targetUser = String(customUsername || DEFAULT_WP_USER).trim();
  const targetPass = customPassword || DEFAULT_WP_PASS;
  const cacheKey = `${safeBase}::${targetUser}`;

  const existing = cachedPublishSessions.get(cacheKey);
  if (!forceRefresh && existing && existing.expiresAt > Date.now()) {
    return existing;
  }

  const isCustomSite = safeBase !== DEFAULT_WP_SITE.replace(/\/+$/, '');
  if (isCustomSite && (!String(customUsername || '').trim() || !String(customPassword || '').trim())) {
    throw new Error(
      `Vui lòng nhập đầy đủ Email / Username và Mật khẩu để đăng nhập trực tiếp vào ${safeBase}.`
    );
  }

  const candidateUrls = [];
  if (customLoginUrl && String(customLoginUrl).trim()) {
    candidateUrls.push(validateSafePublicHttpUrl(customLoginUrl));
  } else if (customSiteUrl && /^https?:\/\/[^/]+\/.+/i.test(String(customSiteUrl).trim())) {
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
  let parsedForm = null;
  const cookieMap = new Map();

  if (!isCustomSite) {
    cookieMap.set('wordpress_test_cookie', 'WP%20Cookie%20check');
  } else {
    for (const urlCandidate of uniqueCandidates) {
      try {
        const candidateCookies = new Map();
        const probe = await fetchWithSafeRedirects(urlCandidate, { method: 'GET' }, candidateCookies, 3);
        if (probe.res.ok) {
          const maybeForm = parseLoginFormFromHtml(probe.html, probe.finalUrl);
          if (maybeForm) {
            chosenLoginUrl = probe.finalUrl;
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

  if (!isCustomSite || (parsedForm && parsedForm.isWpForm)) {
    const wpFormAction = (parsedForm && parsedForm.actionUrl) || `${safeBase}/wp-login.php`;
    const wpBody = new URLSearchParams({
      ...((parsedForm && parsedForm.hiddenFields) || {}),
      [(parsedForm && parsedForm.userField) || 'log']: targetUser,
      [(parsedForm && parsedForm.passField) || 'pwd']: targetPass,
      'wp-submit': 'Log In',
      redirect_to: `${safeBase}/wp-admin/`,
      testcookie: '1',
    });

    if (!cookieMap.has('wordpress_test_cookie')) {
      cookieMap.set('wordpress_test_cookie', 'WP%20Cookie%20check');
    }

    const loginRes = await fetchWithTimeout(
      wpFormAction,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: serializeCookieMap(cookieMap),
          Origin: safeBase,
          Referer: chosenLoginUrl,
          'User-Agent': SCRAPER_USER_AGENT,
        },
        body: wpBody.toString(),
        redirect: 'manual',
      },
      6500
    );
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
      if (parsedForm && parsedForm.hasTurnstileOrCaptcha) {
        throw new Error(
          `Đăng nhập vào ${wpFormAction} không thành công${alertText ? ` (${alertText})` : ''}. Trang đăng nhập có bật xác thực Turnstile/CAPTCHA trên trình duyệt.`
        );
      }
      throw new Error(
        `Không thể đăng nhập qua form WordPress tại ${wpFormAction}${alertText ? `: ${alertText}` : '. Kiểm tra lại Tài khoản / Mật khẩu.'}`
      );
    }

    const postNewRes = await fetchWithTimeout(
      `${safeBase}/wp-admin/post-new.php`,
      {
        headers: {
          Cookie: wpCookieHeader,
          'User-Agent': SCRAPER_USER_AGENT,
        },
      },
      6000
    );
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

    const newSession = {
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

  const formBody = new URLSearchParams({
    ...parsedForm.hiddenFields,
    [parsedForm.userField]: targetUser,
    [parsedForm.passField]: targetPass,
  });

  const postLogin = await fetchWithSafeRedirects(
    parsedForm.actionUrl,
    {
      method: parsedForm.method === 'GET' ? 'GET' : 'POST',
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
    if (parsedForm.hasTurnstileOrCaptcha) {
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
  const customSession = {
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

const YIELD_STUDIO_SITE_URL = 'https://yieldstudio.com';
const YIELD_STUDIO_API_ORIGIN = 'https://yieldstudio.com';
const YIELD_STUDIO_API_BASE = 'https://yieldstudio.com/api/v1';

function isYieldStudioHost(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  try {
    const withProto = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    const host = new URL(withProto).hostname.toLowerCase();
    return host === 'yieldstudio.com' || host.endsWith('.yieldstudio.com');
  } catch {
    return false;
  }
}

function getConfiguredYieldStudioToken() {
  const raw = String(process.env.YIELDSTUDIO_API_TOKEN || '').trim();
  if (!raw || raw.length < 16) return '';
  if (/^(__|REPLACE_|YOUR_|INSERT_|TODO|CHANGE_ME)/i.test(raw)) return '';
  return raw;
}

function buildYieldStudioApiUrl(path, query) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (normalizedPath.includes('..') || normalizedPath.includes('\\') || normalizedPath.includes('@')) {
    throw new Error('Đường dẫn Yield Studio API không hợp lệ.');
  }
  const full = new URL(`${YIELD_STUDIO_API_BASE}${normalizedPath}`);
  if (full.origin !== YIELD_STUDIO_API_ORIGIN || !full.pathname.startsWith('/api/v1')) {
    throw new Error('Yield Studio API URL bị chặn vì không đúng domain https://yieldstudio.com/api/v1.');
  }
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue;
      full.searchParams.set(k, String(v));
    }
  }
  return full.toString();
}

function normalizeYieldStudioError(status, payload) {
  const code = String((payload && payload.error && payload.error.code) || (payload && payload.code) || '').toUpperCase();
  const rawMessage = String(
    (payload && payload.error && payload.error.message) ||
      (payload && payload.message) ||
      (typeof payload === 'string' ? payload : '')
  )
    .replace(/ys_[a-f0-9]+/gi, 'ys_***')
    .trim()
    .slice(0, 260);
  if (status === 401 || code === 'UNAUTHORIZED') {
    return 'Token Yield Studio API không hợp lệ hoặc đã bị thu hồi (401). Hãy kiểm tra lại biến môi trường YIELDSTUDIO_API_TOKEN.';
  }
  if (status === 403 || code === 'INSUFFICIENT_SCOPE') {
    return `Token Yield Studio không đủ quyền thực hiện thao tác này (403${rawMessage ? `: ${rawMessage}` : ''}). Hãy tạo token có quyền "content_publishing" hoặc "full_access" tại yieldstudio.com/dash/api.`;
  }
  if (status === 429 || code === 'RATE_LIMIT_EXCEEDED') {
    const retryAfter = Number((payload && payload.error && payload.error.details && payload.error.details.retry_after) || 0);
    return `Đã vượt giới hạn tốc độ ghi bài của Yield Studio (429). Vui lòng thử lại sau ${retryAfter > 0 ? `${retryAfter} giây` : 'vài giây'}.`;
  }
  if (status === 404) {
    return `Không tìm thấy dữ liệu trên Yield Studio API (404)${rawMessage ? `: ${rawMessage}` : ''}.`;
  }
  return `Yield Studio API trả về lỗi (${status})${rawMessage ? `: ${rawMessage}` : '.'}`;
}

async function ysFetchJson(path, options) {
  const url = buildYieldStudioApiUrl(path, options.query);
  const headers = {
    Authorization: `Bearer ${options.token}`,
    Accept: 'application/json',
    ...(options.jsonBody ? { 'Content-Type': 'application/json' } : {}),
  };
  const res = await fetchWithTimeout(
    url,
    {
      method: options.method || 'GET',
      headers,
      body: options.jsonBody ? JSON.stringify(options.jsonBody) : undefined,
    },
    options.timeoutMs || 12000
  );
  const text = await res.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!res.ok || (payload && payload.success === false)) {
    throw new Error(normalizeYieldStudioError(res.status, payload));
  }
  return payload;
}

function extractYsList(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.data)) return payload.data;
  if (payload && payload.data && Array.isArray(payload.data.items)) return payload.data.items;
  if (payload && Array.isArray(payload.items)) return payload.items;
  return [];
}

function resolveYsDomain(domains, preferredDomainId, preferredHost) {
  if (!domains.length) return null;
  const prefId = Number(preferredDomainId || 0);
  if (prefId > 0) {
    const byId = domains.find((d) => d.id === prefId);
    if (byId) return byId;
  }
  const rawHost = String(preferredHost || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  if (rawHost) {
    const byHost = domains.find(
      (d) => d.domain.toLowerCase() === rawHost || d.domain.toLowerCase().includes(rawHost)
    );
    if (byHost) return byHost;
  }
  return domains.find((d) => d.status === 'active') || domains[0];
}

async function fetchYieldStudioInitData(options) {
  const token = getConfiguredYieldStudioToken();
  if (!token) {
    return {
      ok: false,
      siteType: 'yieldstudio_api',
      yieldStudioApiConfigured: false,
      siteUrl: YIELD_STUDIO_SITE_URL,
      categories: [],
      posts: [],
      domains: [],
      selectedDomainId: null,
      yieldStudioAuthors: [],
      tokenMeta: null,
      authors: WP_EMPLOYEE_AUTHOR_MAP,
      error:
        'Chưa cấu hình biến môi trường YIELDSTUDIO_API_TOKEN trên máy chủ. Hãy vào yieldstudio.com/dash/api tạo token quyền "content_publishing" rồi thêm vào Vercel Environment Variables (hoặc AI Studio Settings > Secrets).',
    };
  }
  const [statusPayload, domainsPayload] = await Promise.all([
    ysFetchJson('/', { token, timeoutMs: 10000 }),
    ysFetchJson('/domains', { token, query: { per_page: 100 }, timeoutMs: 10000 }),
  ]);
  const sd = (statusPayload && statusPayload.data) || {};
  const tokenMeta = {
    tokenName: sd.token_name ? String(sd.token_name) : undefined,
    scope: sd.scope ? String(sd.scope) : undefined,
    allDomainsAccess: typeof sd.all_domains_access === 'boolean' ? sd.all_domains_access : undefined,
    allowedDomainIds: Array.isArray(sd.allowed_domain_ids) ? sd.allowed_domain_ids.map(Number) : undefined,
  };
  const domains = extractYsList(domainsPayload)
    .map((d) => {
      const id = Number((d && d.id) || 0);
      const cleanHost = String((d && (d.domain || d.hostname || d.host || d.name)) || '')
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '');
      const status = String((d && d.status) || 'active').trim().toLowerCase();
      if (!id || !cleanHost) return null;
      return { id, domain: cleanHost, status, label: `${cleanHost}${status !== 'active' ? ` (${status})` : ''}` };
    })
    .filter(Boolean);
  const selectedDomain = resolveYsDomain(
    domains,
    (options && options.domainId) || process.env.YIELDSTUDIO_DOMAIN_ID || null,
    (options && options.domainHost) || process.env.YIELDSTUDIO_DOMAIN || null
  );
  if (!selectedDomain) {
    return {
      ok: true,
      siteType: 'yieldstudio_api',
      yieldStudioApiConfigured: true,
      siteUrl: YIELD_STUDIO_SITE_URL,
      categories: [],
      posts: [],
      domains: [],
      selectedDomainId: null,
      yieldStudioAuthors: [],
      tokenMeta,
      authors: WP_EMPLOYEE_AUTHOR_MAP,
      notice:
        'Kết nối Yield Studio REST API v1 thành công, nhưng token này chưa được cấp quyền truy cập domain nào. Vui lòng kiểm tra cấu hình domain của token tại yieldstudio.com/dash/api.',
    };
  }
  const [catsPayload, authorsPayload, articlesPayload] = await Promise.all([
    ysFetchJson('/categories', { token, query: { domain_id: selectedDomain.id }, timeoutMs: 10000 }).catch(() => ({ data: [] })),
    ysFetchJson('/authors', { token, query: { domain_id: selectedDomain.id }, timeoutMs: 10000 }).catch(() => ({ data: [] })),
    ysFetchJson('/articles', { token, query: { domain_id: selectedDomain.id, per_page: 25 }, timeoutMs: 10000 }).catch(() => ({ data: [] })),
  ]);
  const categories = extractYsList(catsPayload)
    .map((c) => {
      const id = Number((c && c.id) || 0);
      const name = String((c && (c.name || c.title)) || '').trim();
      if (!id || !name) return null;
      return { id, name, slug: String((c && c.slug) || '').trim(), count: Number((c && (c.articles_count ?? c.article_count ?? c.count)) || 0) };
    })
    .filter(Boolean);
  const yieldStudioAuthors = extractYsList(authorsPayload)
    .map((a) => {
      const id = Number((a && a.id) || 0);
      const name = String((a && a.name) || '').trim();
      if (!id || !name) return null;
      return { id, domainId: a.domain_id == null ? null : Number(a.domain_id), name, slug: a.slug ? String(a.slug) : undefined };
    })
    .filter(Boolean);
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const authorMap = new Map(yieldStudioAuthors.map((a) => [a.id, a.name]));
  const siteUrl = `https://${selectedDomain.domain}`;
  const posts = extractYsList(articlesPayload)
    .map((p) => {
      const id = Number((p && p.id) || 0);
      if (!id) return null;
      const catId = p.category_id != null ? Number(p.category_id) : 0;
      const catIds = catId > 0 ? [catId] : [];
      const authorId = Number(p.author_id || 0);
      const rawStatus = String(p.status || 'draft').toLowerCase();
      return {
        id,
        title: String(p.title || '').trim(),
        content: String(p.body || p.content || ''),
        excerpt: String(p.meta_description || p.excerpt || '').trim(),
        slug: String(p.slug || '').trim(),
        status: rawStatus === 'published' || rawStatus === 'publish' ? 'publish' : 'draft',
        date: String(p.published_at || p.created_at || ''),
        modified: String(p.updated_at || p.published_at || p.created_at || ''),
        link: String(p.url || p.short_url || `${siteUrl}/${id}-story`).trim(),
        authorId,
        authorName: authorMap.get(authorId) || String(p.author_name || (authorId ? `Author #${authorId}` : 'Yield Studio')),
        employeeCode: '',
        categories: catIds,
        categoryNames: catIds.map((cid) => catMap.get(cid) || `#${cid}`),
        featuredMediaId: 0,
        featuredImageUrl: String(p.featured_image || p.featured_image_url || '').trim(),
      };
    })
    .filter(Boolean);
  return {
    ok: true,
    siteType: 'yieldstudio_api',
    yieldStudioApiConfigured: true,
    siteUrl,
    categories,
    posts,
    domains,
    selectedDomainId: selectedDomain.id,
    yieldStudioAuthors,
    tokenMeta,
    authors: WP_EMPLOYEE_AUTHOR_MAP,
    notice: `Kết nối Yield Studio API v1 thành công (${selectedDomain.domain})! Đã đồng bộ ${categories.length} chuyên mục, ${yieldStudioAuthors.length} tác giả và ${posts.length} bài viết — không còn bị chặn CAPTCHA.`,
  };
}

async function uploadMediaToYieldStudio(params) {
  const token = getConfiguredYieldStudioToken();
  if (!token) {
    throw new Error('Chưa cấu hình YIELDSTUDIO_API_TOKEN trên máy chủ để tải ảnh lên Yield Studio.');
  }
  if (params.base64Data) {
    const match = String(params.base64Data).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
    const mimeType = match ? match[1] : 'image/jpeg';
    const buffer = Buffer.from(match ? match[2] : String(params.base64Data), 'base64');
    const ext = (mimeType.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const fileName = String(params.fileName || `story-${Date.now()}.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), fileName);
    const res = await fetchWithTimeout(
      buildYieldStudioApiUrl('/media/upload'),
      { method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, body: form },
      20000
    );
    const payload = await res.json().catch(() => null);
    if (!res.ok || (payload && payload.success === false)) {
      throw new Error(normalizeYieldStudioError(res.status, payload));
    }
    const hostedUrl = String((payload && payload.data && payload.data.url) || '').trim();
    if (!hostedUrl) throw new Error('Yield Studio API không trả về URL ảnh sau khi tải lên.');
    return { id: 0, url: hostedUrl, ogUrl: (payload && payload.data && payload.data.og_url) || null };
  }
  if (params.imageUrl && /^https?:\/\//i.test(String(params.imageUrl).trim())) {
    const payload = await ysFetchJson('/media/upload-by-url', {
      method: 'POST',
      token,
      jsonBody: { url: String(params.imageUrl).trim() },
      timeoutMs: 20000,
    });
    const hostedUrl = String((payload && payload.data && payload.data.url) || '').trim();
    if (!hostedUrl) throw new Error('Yield Studio API không trả về URL ảnh sau khi re-host.');
    return { id: 0, url: hostedUrl, ogUrl: (payload && payload.data && payload.data.og_url) || null };
  }
  throw new Error('Thiếu dữ liệu ảnh để tải lên Yield Studio.');
}

async function fetchWpPublishInitData(customAuth) {
  const activeSiteUrl =
    customAuth && customAuth.siteUrl
      ? new URL(validateSafePublicHttpUrl(customAuth.siteUrl)).origin
      : DEFAULT_WP_SITE.replace(/\/+$/, '');
  const username = customAuth && customAuth.username ? String(customAuth.username).trim() : '';
  const password = customAuth && customAuth.password ? String(customAuth.password).trim() : '';
  const isCustomSite = activeSiteUrl !== DEFAULT_WP_SITE.replace(/\/+$/, '');
  const ysConfigured = Boolean(getConfiguredYieldStudioToken());

  if (isCustomSite && isYieldStudioHost(activeSiteUrl) && ysConfigured) {
    return fetchYieldStudioInitData({ domainHost: activeSiteUrl });
  }

  let restRoot = `${activeSiteUrl}/wp-json/`;
  let headers = { 'User-Agent': SCRAPER_USER_AGENT };
  let catRes = null;
  let postsRes = null;
  const isJsonResponse = (r) =>
    Boolean(r && r.ok && (r.headers.get('content-type') || '').toLowerCase().includes('json'));

  if (username && password) {
    headers.Authorization = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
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
      (customAuth && customAuth.loginUrl && customAuth.loginUrl.trim()) ||
      (customAuth && customAuth.siteUrl && /^https?:\/\/[^/]+\/.+/i.test(customAuth.siteUrl.trim())
        ? customAuth.siteUrl.trim()
        : isCustomSite && activeSiteUrl.includes('yieldstudio')
        ? `${activeSiteUrl}/dash/login`
        : undefined);

    const session = await getWpRestSession(
      Boolean(isCustomSite),
      activeSiteUrl,
      username || undefined,
      password || undefined,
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
      'User-Agent': SCRAPER_USER_AGENT,
    };
    [catRes, postsRes] = await Promise.all([
      fetchWithTimeout(`${restRoot}wp/v2/categories?per_page=50`, { headers }, 5500),
      fetchWithTimeout(
        `${restRoot}wp/v2/posts?_embed&per_page=25&status=publish,draft,future&context=edit`,
        { headers },
        5500
      ),
    ]);
  }

  const rawCats = isJsonResponse(catRes) ? await catRes.json() : [];
  const categories = Array.isArray(rawCats)
    ? rawCats.map((c) => ({
        id: Number(c.id),
        name: decodeHtmlEntities(c.name || ''),
        slug: String(c.slug || ''),
        count: Number(c.count || 0),
      }))
    : [];

  const catMap = new Map();
  categories.forEach((c) => catMap.set(c.id, c.name));

  const rawPosts = isJsonResponse(postsRes) ? await postsRes.json() : [];
  const posts = Array.isArray(rawPosts)
    ? rawPosts.map((p) => {
        const authorInfo = resolveEmployeeByWpUserId(p.author);
        const catIds = Array.isArray(p.categories) ? p.categories.map(Number) : [];
        const embeddedMedia =
          p._embedded && p._embedded['wp:featuredmedia'] && p._embedded['wp:featuredmedia'][0];
        const featuredImageUrl =
          (embeddedMedia && embeddedMedia.source_url) ||
          (embeddedMedia &&
            embeddedMedia.media_details &&
            embeddedMedia.media_details.sizes &&
            embeddedMedia.media_details.sizes.medium &&
            embeddedMedia.media_details.sizes.medium.source_url) ||
          '';
        return {
          id: Number(p.id),
          title: decodeHtmlEntities(
            typeof p.title === 'object' ? p.title.raw || p.title.rendered || '' : p.title || ''
          ),
          content:
            typeof p.content === 'object'
              ? p.content.raw || p.content.rendered || ''
              : p.content || '',
          excerpt: stripHtmlTags(
            typeof p.excerpt === 'object'
              ? p.excerpt.raw || p.excerpt.rendered || ''
              : p.excerpt || ''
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
      })
    : [];

  return {
    ok: true,
    yieldStudioApiConfigured: ysConfigured,
    siteUrl: activeSiteUrl,
    categories,
    posts,
    authors: WP_EMPLOYEE_AUTHOR_MAP,
  };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const data = await fetchWpPublishInitData();
      return res.status(200).json(data);
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const action = String(body.action || 'publish');

      // 1. Xử lý Viết bài chuẩn SEO 2.000 - 5.000 từ + lấy hết ảnh + ảnh ngoài + 2 Video YouTube
      if (action === 'ai_write' || action === 'ai_generate') {
        const result = await generateSeoArticleWithAiFast({
          topic: String(body.topic || ''),
          keyword: body.keyword ? String(body.keyword) : undefined,
          language: body.language === 'vi' ? 'vi' : 'en',
          categoryName: body.categoryName ? String(body.categoryName) : undefined,
          mode: body.mode || 'from_url',
          sourceUrl: body.sourceUrl ? String(body.sourceUrl) : undefined,
          existingTitle: body.existingTitle ? String(body.existingTitle) : undefined,
          existingContent: body.existingContent ? String(body.existingContent) : undefined,
          existingImages: Array.isArray(body.existingImages) ? body.existingImages : undefined,
        });
        return res.status(200).json(result);
      }

      // 2. Xử lý tìm 2 Video YouTube liên quan
      if (action === 'search_youtube') {
        const query = String(body.query || '');
        const customQuery = String(body.customQuery || '').trim();
        const excludeVideoIds = Array.isArray(body.excludeVideoIds) ? body.excludeVideoIds : [];
        const existingImgs = Array.isArray(body.existingImages) ? body.existingImages : [];
        let effectiveTitle = String(body.title || query);
        let effectiveText = String(body.articleText || '')
          .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
          .replace(/<[^>]*>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        let ctxProfile = analyzeArticleSubjectAndContext(
          effectiveTitle,
          effectiveText || query,
          customQuery || query,
          existingImgs
        );

        if (!ctxProfile.primaryPerson || effectiveText.length < 100) {
          const urlMatch = String(body.articleText || body.query || '').match(
            /https?:\/\/[^\s"'<>]+/i
          );
          const urlCandidate =
            String(body.sourceUrl || '').trim() || (urlMatch ? urlMatch[0] : '');
          if (urlCandidate) {
            try {
              const scraped = await scrapeWebArticleForSeoRewrite(urlCandidate);
              if (scraped.articleText) effectiveText = scraped.articleText;
              if (scraped.originalTitle) effectiveTitle = scraped.originalTitle;
            } catch {}
          }
          if (!effectiveText || effectiveText.length < 100) {
            const disc = await tryDiscoverSourceArticleImagesFromText(
              effectiveTitle,
              effectiveText || query
            );
            if (disc) {
              if (disc.articleText) effectiveText = disc.articleText;
              if (disc.title) effectiveTitle = disc.title;
            }
          }
          ctxProfile = analyzeArticleSubjectAndContext(
            effectiveTitle,
            effectiveText || query,
            customQuery || query,
            existingImgs
          );
        }

        ctxProfile = await enrichArticleContextWithGemini(ctxProfile, {
          title: effectiveTitle,
          articleText: effectiveText || query,
          explicitQuery: customQuery || undefined,
          existingImages: existingImgs,
        });

        const effectiveSearchInput =
          customQuery || (ctxProfile && ctxProfile.combinedSearchQuery) || query;
        const videos = await searchRelatedYouTubeVideos(
          effectiveSearchInput,
          Number(body.limit || 2),
          ctxProfile,
          excludeVideoIds
        );
        return res.status(200).json({
          ok: true,
          videos,
          primaryPerson: (ctxProfile && ctxProfile.primaryPerson) || '',
          searchQuery: effectiveSearchInput,
        });
      }

      // 3. Xử lý tìm thêm ảnh ngoài (hoặc tự động dò ảnh bài gốc nếu chưa có ảnh gốc)
      if (action === 'search_external_images') {
        const query = String(body.query || '');
        const explicitQuery = String(body.explicitQuery || '').trim();
        const forceExternalSearch = Boolean(body.forceExternalSearch);
        let existingImgs = Array.isArray(body.existingImages) ? body.existingImages : [];
        let discoveredOrigImgs = [];
        let effectiveTitle = String(body.title || '');
        let effectiveText = String(body.articleText || '')
          .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
          .replace(/<[^>]*>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        let ctxProfile = analyzeArticleSubjectAndContext(
          effectiveTitle || query,
          effectiveText || query,
          explicitQuery || query,
          existingImgs
        );

        const hasOrigImgs = existingImgs.some((im) => im && !im.isExternal);
        const needsSourceDiscovery =
          !hasOrigImgs || !ctxProfile.primaryPerson || effectiveText.length < 100;

        if (needsSourceDiscovery) {
          const urlMatch = String(body.articleText || body.query || '').match(
            /https?:\/\/[^\s"'<>]+/i
          );
          const urlCandidate =
            String(body.sourceUrl || '').trim() || (urlMatch ? urlMatch[0] : '');
          if (urlCandidate) {
            try {
              const scraped = await scrapeWebArticleForSeoRewrite(urlCandidate);
              if (scraped.articleText && scraped.articleText.length > effectiveText.length) {
                effectiveText = scraped.articleText;
              }
              if (scraped.originalTitle && !effectiveTitle) {
                effectiveTitle = scraped.originalTitle;
              }
              if (!hasOrigImgs && scraped.images.length > 0) {
                discoveredOrigImgs = scraped.images.map((im, idx) => ({
                  url: im.url,
                  alt: im.alt || scraped.originalTitle || effectiveTitle,
                  isFeatured: idx === 0,
                  isExternal: false,
                }));
              }
            } catch {}
          }
          if (
            (discoveredOrigImgs.length === 0 && !hasOrigImgs) ||
            !effectiveText ||
            effectiveText.length < 100
          ) {
            const disc = await tryDiscoverSourceArticleImagesFromText(
              effectiveTitle || query,
              effectiveText || query
            );
            if (disc) {
              if (disc.articleText && disc.articleText.length > effectiveText.length) {
                effectiveText = disc.articleText;
              }
              if (disc.title && !effectiveTitle) {
                effectiveTitle = disc.title;
              }
              if (!hasOrigImgs && disc.images.length > 0) {
                discoveredOrigImgs = disc.images.map((im, idx) => ({
                  url: im.url,
                  alt: im.alt || disc.title || effectiveTitle,
                  isFeatured: idx === 0,
                  isExternal: false,
                }));
              }
            }
          }
          if (discoveredOrigImgs.length > 0) {
            existingImgs = [...discoveredOrigImgs, ...existingImgs];
          }
          ctxProfile = analyzeArticleSubjectAndContext(
            effectiveTitle || query,
            effectiveText || query,
            explicitQuery || query,
            existingImgs
          );
        }

        ctxProfile = await enrichArticleContextWithGemini(ctxProfile, {
          title: effectiveTitle || query,
          articleText: effectiveText || query,
          explicitQuery: explicitQuery || undefined,
          existingImages: existingImgs,
        });

        const excludeKeys = new Set(
          existingImgs
            .map((im) =>
              String((im && im.url) || '')
                .split('?')[0]
                .replace(/_thumbnail(?=\.[a-z]+$)/i, '')
                .replace(/-\d+x\d+(?=\.[a-z]+$)/i, '')
                .toLowerCase()
            )
            .filter(Boolean)
        );

        const requestedLimit = Number(body.limit || 6);
        const neededCount = forceExternalSearch
          ? requestedLimit
          : Math.max(1, requestedLimit);
        const extImages =
          neededCount > 0
            ? await searchExternalRelatedImages(
                explicitQuery || (ctxProfile && ctxProfile.combinedSearchQuery) || query,
                neededCount,
                excludeKeys,
                ctxProfile
              )
            : [];
        return res.status(200).json({
          ok: true,
          images: [...discoveredOrigImgs, ...extImages],
          externalImages: extImages,
          originalImages: discoveredOrigImgs,
          primaryPerson: (ctxProfile && ctxProfile.primaryPerson) || '',
          characterOrRole: (ctxProfile && ctxProfile.characterOrRole) || '',
          projectOrMovie: (ctxProfile && ctxProfile.projectOrMovie) || '',
          detectedPeople: (ctxProfile && ctxProfile.detectedPeople) || [],
          searchQuery: (ctxProfile && ctxProfile.combinedSearchQuery) || explicitQuery || query,
        });
      }

      if (action === 'test_connection') {
        const targetMode = String(body.targetMode || 'default_wp');
        if (targetMode === 'yieldstudio_api') {
          const ysData = await fetchYieldStudioInitData({
            domainId: body.yieldStudioDomainId ? Number(body.yieldStudioDomainId) : null,
            domainHost: body.customWpUrl ? String(body.customWpUrl).trim() : null,
          });
          return res.status(ysData.ok ? 200 : 400).json(ysData);
        }
        if (targetMode === 'custom_wp' && String(body.customWpUrl || '').trim()) {
          const data = await fetchWpPublishInitData({
            siteUrl: String(body.customWpUrl || '').trim(),
            loginUrl: body.customWpLoginUrl ? String(body.customWpLoginUrl).trim() : undefined,
            username: body.customWpUser ? String(body.customWpUser).trim() : undefined,
            password: body.customWpAppPassword ? String(body.customWpAppPassword).trim() : undefined,
            sessionCookie: body.customSessionCookie ? String(body.customSessionCookie).trim() : undefined,
          });
          return res.status(200).json(data);
        }
        const data = await fetchWpPublishInitData();
        return res.status(200).json(data);
      }

      if (action === 'publish') {
        const targetMode = String(body.targetMode || 'default_wp');
        if (targetMode === 'webhook') {
          if (!String(body.webhookUrl || '').trim()) {
            return res.status(400).json({ ok: false, error: 'Vui lòng nhập Webhook Endpoint URL trước khi đẩy bài.' });
          }
          const safeWebhookUrl = validateSafePublicHttpUrl(body.webhookUrl);
          const empCode = String(body.employeeCode || 'A0006').trim().toUpperCase();
          const webhookRes = await fetchWithTimeout(
            safeWebhookUrl,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(body.webhookSecret ? { Authorization: `Bearer ${body.webhookSecret}` } : {}),
              },
              body: JSON.stringify({
                title: body.title || '',
                content: body.content || '',
                excerpt: body.excerpt || '',
                slug: body.slug || '',
                status: body.status || 'publish',
                categories: body.categories || [],
                tags: body.tags || [],
                employeeCode: empCode,
                featuredImageUrl: body.featuredImageUrl || '',
                publishedAt: new Date().toISOString(),
              }),
            },
            7000
          );
          if (!webhookRes.ok) {
            const errText = await webhookRes.text();
            return res.status(webhookRes.status).json({
              ok: false,
              error: `Webhook trả về lỗi (${webhookRes.status}): ${errText.slice(0, 200)}`,
            });
          }
          const resData = await webhookRes.json().catch(() => ({}));
          const link = resData.url || resData.link || safeWebhookUrl;
          const trackingLink = empCode ? `${link}${link.includes('?') ? '&' : '?'}${empCode}` : link;
          return res.status(200).json({
            ok: true,
            targetMode: 'webhook',
            post: {
              id: resData.id || Date.now(),
              title: body.title || '',
              link,
              trackingLink,
              status: body.status || 'publish',
              slug: body.slug || '',
              date: new Date().toISOString(),
              authorId: 0,
              employeeCode: empCode,
              featuredImageUrl: body.featuredImageUrl || '',
            },
          });
        }
        if (
          targetMode === 'yieldstudio_api' ||
          (targetMode === 'custom_wp' &&
            isYieldStudioHost(body.customWpUrl) &&
            Boolean(getConfiguredYieldStudioToken()))
        ) {
          const token = getConfiguredYieldStudioToken();
          if (!token) {
            return res.status(400).json({
              ok: false,
              error:
                'Chưa cấu hình biến môi trường YIELDSTUDIO_API_TOKEN trên máy chủ. Hãy tạo token quyền "content_publishing" tại yieldstudio.com/dash/api rồi thêm vào Vercel Environment Variables (hoặc AI Studio Settings > Secrets).',
            });
          }
          let resolvedDomainId = Number(body.yieldStudioDomainId || process.env.YIELDSTUDIO_DOMAIN_ID || 0);
          let resolvedDomainHost = String(body.customWpUrl || process.env.YIELDSTUDIO_DOMAIN || '').trim();
          const isUpdate = Boolean(body.postId && Number(body.postId) > 0);
          if (!isUpdate && !resolvedDomainId) {
            const domainsPayload = await ysFetchJson('/domains', { token, query: { per_page: 100 }, timeoutMs: 10000 });
            const domains = extractYsList(domainsPayload)
              .map((d) => {
                const id = Number((d && d.id) || 0);
                const domain = String((d && (d.domain || d.hostname || d.host || d.name)) || '')
                  .trim()
                  .replace(/^https?:\/\//i, '')
                  .replace(/\/+$/, '');
                const status = String((d && d.status) || 'active').trim().toLowerCase();
                return id && domain ? { id, domain, status } : null;
              })
              .filter(Boolean);
            const chosen = resolveYsDomain(domains, null, resolvedDomainHost || null);
            if (!chosen) {
              return res.status(400).json({
                ok: false,
                error: 'Token Yield Studio API chưa có quyền truy cập domain nào để đăng bài.',
              });
            }
            resolvedDomainId = chosen.id;
            resolvedDomainHost = chosen.domain;
          }
          let hostedFeaturedUrl = String(body.featuredImageUrl || '').trim();
          if (body.featuredImageBase64) {
            const up = await uploadMediaToYieldStudio({
              base64Data: body.featuredImageBase64,
              fileName: `ys-featured-${Date.now()}.jpg`,
            });
            hostedFeaturedUrl = up.url;
          }
          const rawStatus = String(body.status || 'publish').toLowerCase();
          const firstCat = Array.isArray(body.categories)
            ? body.categories.map(Number).find((n) => Number.isFinite(n) && n > 0 && n < 9000)
            : undefined;
          const payload = {
            title: String(body.title || '').trim(),
            body: String(body.content || ''),
            status: rawStatus === 'publish' || rawStatus === 'published' || rawStatus === 'future' ? 'published' : 'draft',
            ...(!isUpdate ? { domain_id: resolvedDomainId } : {}),
            ...(body.slug ? { slug: String(body.slug).trim() } : {}),
            ...(firstCat ? { category_id: firstCat } : {}),
            ...(body.excerpt ? { meta_description: String(body.excerpt).trim().slice(0, 320) } : {}),
            ...(Array.isArray(body.tags) && body.tags.length > 0 ? { tags: body.tags.join(', ') } : {}),
            ...(/^https?:\/\//i.test(hostedFeaturedUrl) ? { featured_image_url: hostedFeaturedUrl } : {}),
          };
          const apiRes = await ysFetchJson(isUpdate ? `/articles/${Number(body.postId)}` : '/articles', {
            method: isUpdate ? 'PUT' : 'POST',
            token,
            jsonBody: payload,
            timeoutMs: 20000,
          });
          const created = (apiRes && apiRes.data) || apiRes || {};
          const fallbackOrigin = resolvedDomainHost
            ? `https://${resolvedDomainHost.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`
            : YIELD_STUDIO_SITE_URL;
          const link = String(created.url || created.short_url || `${fallbackOrigin}/${created.id || ''}-story`).trim();
          const empCode = String(body.employeeCode || '').trim().toUpperCase();
          const trackingLink = empCode ? `${link}${link.includes('?') ? '&' : '?'}${empCode}` : link;
          return res.status(200).json({
            ok: true,
            targetMode: 'yieldstudio_api',
            post: {
              id: Number(created.id || body.postId || 0),
              title: String(created.title || body.title || ''),
              link,
              trackingLink,
              status: String(created.status || body.status || 'published'),
              slug: String(created.slug || body.slug || ''),
              date: String(created.published_at || created.created_at || new Date().toISOString()),
              authorId: Number(created.author_id || 0),
              employeeCode: empCode,
              featuredImageUrl: String(created.featured_image || hostedFeaturedUrl || ''),
            },
          });
        }
        if (targetMode === 'custom_wp') {
          if (!String(body.customWpUrl || '').trim()) {
            return res.status(400).json({ ok: false, error: 'Vui lòng nhập URL website đích trong phần cấu hình.' });
          }
          const baseSite = new URL(validateSafePublicHttpUrl(body.customWpUrl)).origin;
          if (!String(body.customWpUser || '').trim() || !String(body.customWpAppPassword || '').trim()) {
            return res.status(400).json({
              ok: false,
              error: `Chưa có thông tin đăng nhập (Username/Email & Password) cho ${baseSite}. Vui lòng nhập đầy đủ trước khi đẩy bài.`,
            });
          }
          const postEndpoint = body.postId
            ? `${baseSite}/wp-json/wp/v2/posts/${body.postId}`
            : `${baseSite}/wp-json/wp/v2/posts`;
          const postPayload = JSON.stringify({
            title: body.title || '',
            content: body.content || '',
            excerpt: body.excerpt || '',
            ...(body.slug ? { slug: body.slug } : {}),
            status: body.status || 'publish',
            ...(Array.isArray(body.categories) && body.categories.length > 0 ? { categories: body.categories } : {}),
          });
          const authHeader =
            'Basic ' +
            Buffer.from(`${String(body.customWpUser).trim()}:${String(body.customWpAppPassword).trim()}`).toString('base64');
          let wpRes = await fetchWithTimeout(
            postEndpoint,
            {
              method: 'POST',
              headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
              body: postPayload,
            },
            7000
          );
          const ct = (wpRes.headers.get('content-type') || '').toLowerCase();
          if (!wpRes.ok || !ct.includes('json')) {
            const inferredLoginUrl =
              (body.customWpLoginUrl && String(body.customWpLoginUrl).trim()) ||
              (/^https?:\/\/[^/]+\/.+/i.test(String(body.customWpUrl || '').trim())
                ? String(body.customWpUrl).trim()
                : baseSite.includes('yieldstudio')
                ? `${baseSite}/dash/login`
                : undefined);
            const customSession = await getWpRestSession(
              false,
              baseSite,
              body.customWpUser,
              body.customWpAppPassword,
              inferredLoginUrl
            );

            if (customSession.siteType === 'custom_web') {
              if (!customSession.publishForm) {
                return res.status(400).json({
                  ok: false,
                  error: `Đã đăng nhập vào ${baseSite} nhưng không tìm thấy form/endpoint tạo bài viết HTML trên dashboard (${customSession.dashboardUrl || baseSite}). Nếu website này dùng API nội bộ riêng, vui lòng cấu hình ở mục Webhook API.`,
                });
              }
              const pf = customSession.publishForm;
              const formData = new URLSearchParams({
                ...pf.hiddenFields,
                [pf.titleField]: String(body.title || ''),
                [pf.contentField]: String(body.content || ''),
                ...(pf.excerptField ? { [pf.excerptField]: String(body.excerpt || '') } : {}),
                ...(pf.slugField && body.slug ? { [pf.slugField]: String(body.slug) } : {}),
                ...(pf.categoryField && Array.isArray(body.categories) && body.categories[0]
                  ? { [pf.categoryField]: String(body.categories[0]) }
                  : {}),
                ...(pf.statusField ? { [pf.statusField]: String(body.status || 'publish') } : {}),
              });
              const formCookieMap = new Map();
              String(customSession.cookieHeader || '')
                .split(';')
                .forEach((pair) => {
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
                return res.status(submitRes.res.status).json({
                  ok: false,
                  error: `Website ${baseSite} từ chối lưu bài viết (${submitRes.res.status}): ${extractHtmlAlertMessage(submitRes.html) || 'Kiểm tra lại các trường bắt buộc trên web.'}`,
                });
              }
              const empCode = String(body.employeeCode || 'A0006').trim().toUpperCase();
              const link = submitRes.finalUrl || customSession.dashboardUrl || baseSite;
              const trackingLink = empCode ? `${link}${link.includes('?') ? '&' : '?'}${empCode}` : link;
              return res.status(200).json({
                ok: true,
                targetMode: 'custom_wp',
                post: {
                  id: Date.now(),
                  title: body.title || '',
                  link,
                  trackingLink,
                  status: body.status || 'publish',
                  slug: String(body.slug || ''),
                  date: new Date().toISOString(),
                  authorId: 1,
                  employeeCode: empCode,
                  featuredImageUrl: body.featuredImageUrl || '',
                },
              });
            }

            wpRes = await fetchWithTimeout(
              body.postId
                ? `${customSession.restRoot}wp/v2/posts/${body.postId}`
                : `${customSession.restRoot}wp/v2/posts`,
              {
                method: 'POST',
                headers: {
                  Cookie: customSession.cookieHeader,
                  'X-WP-Nonce': customSession.restNonce,
                  'Content-Type': 'application/json',
                },
                body: postPayload,
              },
              7000
            );
          }
          if (!wpRes.ok) {
            const errText = await wpRes.text();
            return res.status(wpRes.status).json({
              ok: false,
              error: `Website ${baseSite} trả về lỗi (${wpRes.status}): ${errText.slice(0, 250)}`,
            });
          }
          const created = await wpRes.json();
          const link = String(created.link || `${baseSite}/?p=${created.id}`);
          const empCode = String(body.employeeCode || 'A0006').trim().toUpperCase();
          const trackingLink = empCode ? `${link}${link.includes('?') ? '&' : '?'}${empCode}` : link;
          return res.status(200).json({
            ok: true,
            targetMode: 'custom_wp',
            post: {
              id: Number(created.id),
              title: body.title || '',
              link,
              trackingLink,
              status: created.status || body.status || 'publish',
              slug: String(created.slug || ''),
              date: String(created.date || new Date().toISOString()),
              authorId: Number(created.author || 1),
              employeeCode: empCode,
              featuredImageUrl: body.featuredImageUrl || '',
            },
          });
        }
      }

      if (action === 'upload_media' && String(body.targetMode || '') === 'yieldstudio_api') {
        const uploaded = await uploadMediaToYieldStudio({
          base64Data: body.base64Data,
          imageUrl: body.imageUrl,
          fileName: body.fileName,
        });
        return res.status(200).json({ ok: true, ...uploaded });
      }

      const session = await getWpRestSession();

      // 4. Upload Media lên WordPress
      if (action === 'upload_media') {
        let buffer;
        let mimeType = 'image/jpeg';
        const finalFileName = body.fileName || `celeb24h-${Date.now()}.jpg`;
        if (body.base64Data) {
          const match = String(body.base64Data).match(
            /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/
          );
          if (match) {
            mimeType = match[1];
            buffer = Buffer.from(match[2], 'base64');
          } else {
            buffer = Buffer.from(body.base64Data, 'base64');
          }
        } else if (body.imageUrl) {
          let refererOrigin = DEFAULT_WP_SITE;
          try {
            refererOrigin = `${new URL(String(body.imageUrl)).origin}/`;
          } catch {}
          const imgRes = await fetchWithTimeout(
            body.imageUrl,
            {
              headers: {
                'User-Agent': SCRAPER_USER_AGENT,
                Referer: refererOrigin,
                Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
              },
            },
            5000
          );
          const arr = await imgRes.arrayBuffer();
          buffer = Buffer.from(arr);
        }
        const uploadRes = await fetchWithTimeout(
          `${session.restRoot}wp/v2/media`,
          {
            method: 'POST',
            headers: {
              Cookie: session.cookieHeader,
              'X-WP-Nonce': session.restNonce,
              'Content-Type': mimeType,
              'Content-Disposition': `attachment; filename="${encodeURIComponent(finalFileName)}"`,
            },
            body: new Uint8Array(buffer),
          },
          6000
        );
        const mediaJson = await uploadRes.json();
        return res.status(200).json({
          ok: uploadRes.ok,
          id: Number(mediaJson.id || 0),
          url: String(mediaJson.source_url || ''),
        });
      }

      // 4.5. Kiểm tra trùng bài trên celeb24h.com
      if (action === 'check_duplicate') {
        const baseSite = DEFAULT_WP_SITE.replace(/\/+$/, '');
        let checkTitle = String(body.title || '').trim();
        let checkText = String(body.articleText || '').trim();
        const checkUrl = String(body.sourceUrl || '').trim();
        if (checkUrl && (!checkTitle || !checkText)) {
          try {
            const scraped = await scrapeWebArticleForSeoRewrite(checkUrl);
            if (!checkTitle && scraped.originalTitle) checkTitle = scraped.originalTitle;
            if (!checkText && scraped.articleText) checkText = scraped.articleText;
          } catch {}
        }
        const slugCandidate = String(body.slug || '')
          .trim()
          .toLowerCase();
        let foundPost = null;
        if (slugCandidate) {
          try {
            const r = await fetchWithTimeout(
              `${session.restRoot}wp/v2/posts?slug=${encodeURIComponent(slugCandidate)}&status=publish,draft,pending,future,private&_embed`,
              { headers: { Cookie: session.cookieHeader, 'X-WP-Nonce': session.restNonce } },
              5000
            );
            if (r.ok) {
              const arr = await r.json();
              if (Array.isArray(arr) && arr[0] && arr[0].id) foundPost = arr[0];
            }
          } catch {}
        }
        if (!foundPost && checkTitle) {
          try {
            const r = await fetchWithTimeout(
              `${session.restRoot}wp/v2/posts?search=${encodeURIComponent(checkTitle.slice(0, 70))}&per_page=5&_embed`,
              { headers: { Cookie: session.cookieHeader, 'X-WP-Nonce': session.restNonce } },
              5000
            );
            if (r.ok) {
              const arr = await r.json();
              if (Array.isArray(arr) && arr.length > 0) {
                const normTarget = checkTitle.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
                foundPost =
                  arr.find((p) => {
                    const pt = decodeHtmlEntities(
                      typeof p.title === 'object' ? p.title.rendered || '' : p.title || ''
                    )
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, ' ')
                      .trim();
                    return pt === normTarget || (pt.length > 20 && normTarget.includes(pt.slice(0, 25)));
                  }) || null;
              }
            }
          } catch {}
        }
        if (foundPost && foundPost.id) {
          const pTitle = decodeHtmlEntities(
            typeof foundPost.title === 'object' ? foundPost.title.rendered || '' : foundPost.title || ''
          );
          const pHtml = String(
            typeof foundPost.content === 'object' ? foundPost.content.rendered || '' : foundPost.content || ''
          );
          const oldWords = stripHtmlTags(pHtml).split(/\s+/).filter(Boolean).length;
          return res.status(200).json({
            ok: true,
            duplicateFound: true,
            duplicate: {
              id: Number(foundPost.id),
              title: pTitle,
              slug: String(foundPost.slug || ''),
              link: String(foundPost.link || `${baseSite}/${foundPost.id}`),
              oldWordCount: oldWords,
              matchReason: 'Trùng bài trên celeb24h.com',
              employeeCode: resolveEmployeeByWpUserId(foundPost.author).code,
            },
          });
        }
        return res.status(200).json({
          ok: true,
          duplicateFound: false,
          duplicate: null,
        });
      }

      // 4.6. Quét kiểm tra & Bổ sung những phần còn thiếu cho Link cũ trên celeb24h.com
      if (action === 'inspect_old_celeb24h' || action === 'update_old_celeb24h') {
        const rawInputUrl = String(body.celeb24hUrl || body.sourceUrl || body.url || '').trim();
        if (!rawInputUrl) {
          return res.status(400).json({
            ok: false,
            error: 'Vui lòng nhập đường dẫn (URL) bài viết cũ trên domain celeb24h.com!',
          });
        }
        const autoApplyUpdate =
          action === 'update_old_celeb24h' ? true : Boolean(body.autoApplyUpdate);
        const language = body.language === 'vi' ? 'vi' : 'en';
        const baseSite = DEFAULT_WP_SITE.replace(/\/+$/, '');
        const rawOpts = body.supplementOptions || {};
        const opts = {
          expandContent: rawOpts.expandContent !== false,
          addHeadingsH2: rawOpts.addHeadingsH2 !== false,
          setFeaturedImage: rawOpts.setFeaturedImage !== false,
          addMissingImages: rawOpts.addMissingImages !== false,
          addYoutubeVideos: rawOpts.addYoutubeVideos !== false,
          addExcerptAndTags: rawOpts.addExcerptAndTags !== false,
        };

        const fetchWpJsonWithOptionalAuth = async (url) => {
          try {
            const headers = { 'User-Agent': SCRAPER_USER_AGENT };
            if (session && session.cookieHeader) {
              headers.Cookie = session.cookieHeader;
              headers['X-WP-Nonce'] = session.restNonce;
            }
            const r = await fetchWithTimeout(url, { headers }, 6500);
            if (r.ok) return await r.json();
          } catch {}
          return null;
        };

        let resolvedWpPost = null;
        let directPostId = 0;
        let candidateSlug = '';

        if (/^\d+$/.test(rawInputUrl)) {
          directPostId = Number(rawInputUrl);
        } else {
          try {
            const withProto = /^https?:\/\//i.test(rawInputUrl)
              ? rawInputUrl
              : `https://${rawInputUrl}`;
            const u = new URL(withProto);
            const pParam =
              u.searchParams.get('p') ||
              u.searchParams.get('post') ||
              u.searchParams.get('page_id');
            if (pParam && /^\d+$/.test(pParam)) {
              directPostId = Number(pParam);
            } else {
              const segs = u.pathname.split('/').filter(Boolean);
              const numSeg = segs.find((s) => /^\d+$/.test(s));
              if (numSeg && segs.length <= 2) {
                directPostId = Number(numSeg);
              }
              if (segs.length > 0) {
                const lastSeg = decodeURIComponent(segs[segs.length - 1]).replace(
                  /\.(html|htm|php)$/i,
                  ''
                );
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
            (await fetchWpJsonWithOptionalAuth(
              `${restRoot}wp/v2/posts/${directPostId}?_embed&context=edit`
            )) ||
            (await fetchWpJsonWithOptionalAuth(
              `${baseSite}/wp-json/wp/v2/posts/${directPostId}?_embed`
            ));
        }

        if (!resolvedWpPost && (candidateSlug || directPostId > 0)) {
          const slugToQuery = candidateSlug || String(directPostId);
          const arr =
            (await fetchWpJsonWithOptionalAuth(
              `${restRoot}wp/v2/posts?slug=${encodeURIComponent(slugToQuery)}&status=publish,draft,pending,future,private&_embed&context=edit`
            )) ||
            (await fetchWpJsonWithOptionalAuth(
              `${baseSite}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slugToQuery)}&_embed`
            ));
          if (Array.isArray(arr) && arr[0] && arr[0].id) {
            resolvedWpPost = arr[0];
          }
        }

        if (!resolvedWpPost && /^https?:\/\//i.test(rawInputUrl)) {
          try {
            const htmlRes = await fetchWithTimeout(
              rawInputUrl,
              { headers: { 'User-Agent': SCRAPER_USER_AGENT } },
              6000
            );
            if (htmlRes.ok) {
              const pageHtml = await htmlRes.text();
              const shortlinkMatch =
                pageHtml.match(/rel=["']shortlink["'][^>]+href=["'][^"']*\?p=(\d+)/i) ||
                pageHtml.match(/href=["'][^"']*\?p=(\d+)["'][^>]+rel=["']shortlink["']/i) ||
                pageHtml.match(/\/wp-json\/wp\/v2\/posts\/(\d+)\b/i) ||
                pageHtml.match(/\bpostid-(\d+)\b/i) ||
                pageHtml.match(/\bid=["']post-(\d+)["']/i);
              if (shortlinkMatch && shortlinkMatch[1]) {
                const extractedId = Number(shortlinkMatch[1]);
                if (extractedId > 0) {
                  resolvedWpPost =
                    (await fetchWpJsonWithOptionalAuth(
                      `${restRoot}wp/v2/posts/${extractedId}?_embed&context=edit`
                    )) ||
                    (await fetchWpJsonWithOptionalAuth(
                      `${baseSite}/wp-json/wp/v2/posts/${extractedId}?_embed`
                    ));
                }
              }
            }
          } catch {}
        }

        if (!resolvedWpPost || !resolvedWpPost.id) {
          return res.status(404).json({
            ok: false,
            error: `Không tìm thấy bài viết tương ứng trên celeb24h.com với đường dẫn: "${rawInputUrl}". Vui lòng kiểm tra lại link!`,
          });
        }

        const postId = Number(resolvedWpPost.id);
        const postTitle = decodeHtmlEntities(
          typeof resolvedWpPost.title === 'object'
            ? resolvedWpPost.title.raw || resolvedWpPost.title.rendered || ''
            : String(resolvedWpPost.title || '')
        ).trim();
        const postSlug = String(resolvedWpPost.slug || '');
        const postLink = String(resolvedWpPost.link || `${baseSite}/${postId}`).replace(/\/+$/, '');
        const postStatus = String(resolvedWpPost.status || 'publish');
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
        const postCategories =
          Array.isArray(resolvedWpPost.categories) && resolvedWpPost.categories.length > 0
            ? resolvedWpPost.categories.map(Number)
            : [2];
        const existingTagIds = Array.isArray(resolvedWpPost.tags)
          ? resolvedWpPost.tags.map(Number).filter((id) => id > 0)
          : [];
        const authorId = Number(resolvedWpPost.author || 6);
        const existingAuthorEmp = resolveEmployeeByWpUserId(authorId);
        const effectiveEmpCode = String(
          body.employeeCode || existingAuthorEmp.code || 'A0006'
        )
          .trim()
          .toUpperCase();

        let featuredMediaId = Number(resolvedWpPost.featured_media || 0);
        let featuredImageUrl = '';
        const embeddedMedia =
          resolvedWpPost._embedded &&
          resolvedWpPost._embedded['wp:featuredmedia'] &&
          resolvedWpPost._embedded['wp:featuredmedia'][0];
        if (embeddedMedia && embeddedMedia.source_url) {
          featuredImageUrl = String(embeddedMedia.source_url);
        }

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

        const existingYtVideos = [];
        const seenYtIds = new Set();
        const ytIframeRegex = /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/gi;
        let ym;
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

        const isContentShort = oldWordCount < 1600 || oldParagraphCount < 20;
        const isMissingH2 = oldH2Count < 3;
        const isMissingFeatured = featuredMediaId <= 0 && !featuredImageUrl;
        const isMissingInlineImages = oldInlineImageCount < 5;
        const isMissingYoutube = oldYoutubeCount < 2;
        const isMissingExcerpt = rawExcerpt.length < 45;
        const isMissingTags = existingTagIds.length === 0;

        const missingChecks = [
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
            currentStatus: isMissingH2
              ? `Thiếu thẻ H2 (hiện có ${oldH2Count} thẻ)`
              : `Đã có ${oldH2Count} thẻ H2/H3`,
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

        if (!autoApplyUpdate) {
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
          return res.status(200).json({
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
            featuredImageUrl: featuredImageUrl || (allCurrentImages[0] && allCurrentImages[0].url) || '',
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
            supplementedItems: [],
          });
        }

        // Tự động bổ sung những phần còn thiếu & cập nhật trực tiếp bài viết trên celeb24h.com
        const supplementedItems = [];
        const isGeneratedBoilerplate = (txt) =>
          /Across the paragraphs and illustrative photographs of the report|Looking closely at the specific details documented in this passage and the accompanying photographs|🎬 Related Videos & Exclusive Moments|🎬 Video Liên Quan Đáng Chú Ý/i.test(
            txt
          );

        const extractedExistingParas = [];
        const pRegex = /<(p|blockquote|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
        let pm;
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

        const finalImages = [];
        const seenImgKeys = new Set();
        const pushUniqueImg = (url, alt, isExternal) => {
          const cleanU = String(url || '').trim();
          if (!cleanU || !/^https?:\/\//i.test(cleanU)) return;
          const key = cleanU
            .split('?')[0]
            .replace(
              /-(?:150x\d+|2\d\dx\d+|3\d\dx\d+|4\d\dx\d+|5\d\dx\d+|6\d\dx\d+|768x\d+)(?=\.(jpg|jpeg|png|webp|avif)$)/i,
              ''
            )
            .toLowerCase();
          if (seenImgKeys.has(key)) return;
          seenImgKeys.add(key);
          finalImages.push({
            url: cleanU,
            alt: alt || postTitle,
            isFeatured: finalImages.length === 0,
            isExternal: Boolean(isExternal),
          });
        };

        for (const im of existingInlineImgs) {
          pushUniqueImg(im.url, im.alt, false);
        }
        if (featuredImageUrl) {
          pushUniqueImg(featuredImageUrl, postTitle, false);
        }

        if (body.referenceSourceUrl && String(body.referenceSourceUrl).trim()) {
          try {
            const refScraped = await scrapeWebArticleForSeoRewrite(
              String(body.referenceSourceUrl).trim()
            );
            if (refScraped.articleText) {
              const extraLines = refScraped.articleText
                .split(/\n+/)
                .map((l) => l.trim())
                .filter((l) => l.length >= 25 && !mergedArticleText.includes(l.slice(0, 35)));
              if (extraLines.length > 0) {
                mergedArticleText = [mergedArticleText, ...extraLines].filter(Boolean).join('\n\n');
              }
            }
            for (const im of refScraped.images || []) {
              pushUniqueImg(im.url, im.alt || postTitle, false);
            }
          } catch {}
        }

        if ((finalImages.length < 5 || mergedArticleText.length < 250) && opts.addMissingImages) {
          try {
            const discovered = await tryDiscoverSourceArticleImagesFromText(
              postTitle,
              mergedArticleText
            );
            if (discovered) {
              if (discovered.articleText && mergedArticleText.length < 350) {
                const extraLines = discovered.articleText
                  .split(/\n+/)
                  .map((l) => l.trim())
                  .filter((l) => l.length >= 25 && !mergedArticleText.includes(l.slice(0, 35)));
                if (extraLines.length > 0) {
                  mergedArticleText = [mergedArticleText, ...extraLines]
                    .filter(Boolean)
                    .join('\n\n');
                }
              }
              for (const im of discovered.images || []) {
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
              pushUniqueImg(
                ext.url,
                ext.alt || contextProfile.subjectDisplay || postTitle,
                true
              );
            }
          } catch {}
        }

        const addedImageCount = Math.max(0, finalImages.length - oldInlineImageCount);
        if (addedImageCount > 0) {
          supplementedItems.push(
            `Bổ sung thêm ${addedImageCount} ảnh minh họa còn thiếu (từ ${oldInlineImageCount} ảnh → ${finalImages.length} ảnh trong bài)`
          );
        }

        const finalYoutubeVideos = [...existingYtVideos];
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

        let updatedContentHtml = rawContentHtml;
        let newWordCount = oldWordCount;
        let newParagraphCount = oldParagraphCount;

        const shouldRebuildLongForm =
          (isContentShort && opts.expandContent) || (isMissingH2 && opts.addHeadingsH2);

        if (shouldRebuildLongForm) {
          const longForm = buildLongFormSeoArticle2000To5000Words({
            articleTitle: postTitle,
            focusKeyword:
              contextProfile.subjectDisplay || contextProfile.primaryPerson || postTitle,
            sourceArticleText: mergedArticleText || postTitle,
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
            const newH2Cnt = (updatedContentHtml.match(/<h2\b[^>]*>/gi) || []).length;
            supplementedItems.push(
              `Bổ sung cấu trúc thẻ tiêu đề phụ H2 chuẩn SEO (${oldH2Count} → ${newH2Cnt} thẻ H2)`
            );
          }
        } else {
          let workingHtml = rawContentHtml;
          if (
            isMissingInlineImages &&
            finalImages.length > oldInlineImageCount &&
            opts.addMissingImages
          ) {
            const newImgsOnly = finalImages.filter(
              (im) =>
                !existingInlineImgs.some((ex) => ex.url.split('?')[0] === im.url.split('?')[0])
            );
            if (newImgsOnly.length > 0) {
              const figBlocks = newImgsOnly.map((img, i) => {
                const altText = String(img.alt || postTitle).replace(/"/g, '&quot;');
                return `<figure class="wp-block-image size-large article-image-block" style="margin: 24px 0; text-align: center;">
  <img src="${img.url}" alt="${altText}" referrerpolicy="no-referrer" loading="lazy" style="width: 100%; max-width: 840px; height: auto; border-radius: 12px; margin: 0 auto; display: block;" />
  <figcaption style="font-size: 13px; color: #64748b; margin-top: 8px; font-style: italic;">${altText} (Supplemental Photo #${oldInlineImageCount + i + 1})</figcaption>
</figure>`;
              });
              workingHtml = `${workingHtml.trim()}\n\n${figBlocks.join('\n\n')}`;
            }
          }
          if (
            isMissingYoutube &&
            finalYoutubeVideos.length > oldYoutubeCount &&
            opts.addYoutubeVideos
          ) {
            const newVidsOnly = finalYoutubeVideos.filter((v) => !seenYtIds.has(v.videoId));
            if (newVidsOnly.length > 0) {
              const isVi = language === 'vi';
              const headingText = isVi
                ? '🎬 Video Liên Quan Đáng Chú Ý'
                : '🎬 Related Videos & Exclusive Moments';
              const vidBlocks = [];
              if (oldYoutubeCount === 0) {
                vidBlocks.push(
                  `<h2 style="margin: 32px 0 16px 0; font-weight: 800;">${headingText}</h2>`
                );
              }
              newVidsOnly.forEach((v, idx) => {
                const safeTitle = String(v.title || '').replace(/"/g, '&quot;');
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
          newParagraphCount = (
            updatedContentHtml.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || []
          ).length;
        }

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
          supplementedItems.push(
            `Bổ sung Mô tả ngắn chuẩn SEO (Meta Excerpt: ${finalExcerpt.length} ký tự)`
          );
        }

        const generatedTags = Array.from(
          new Set(
            [
              contextProfile.primaryPerson,
              contextProfile.secondaryPerson,
              ...(contextProfile.supportingEntities || []).slice(0, 2),
              'Showbiz',
              'Celeb24h',
            ].filter(Boolean)
          )
        );
        if (isMissingTags && opts.addExcerptAndTags && generatedTags.length > 0) {
          supplementedItems.push(
            `Tự động tạo & gắn ${generatedTags.length} thẻ Tags SEO (${generatedTags.join(', ')})`
          );
        }

        const candidateFeaturedUrl =
          featuredImageUrl || (finalImages[0] && finalImages[0].url) || '';
        if (isMissingFeatured && opts.setFeaturedImage && candidateFeaturedUrl) {
          supplementedItems.push(
            'Tự động tải & đặt Ảnh đại diện (Featured Thumbnail) cho bài viết'
          );
        }

        // Upload ảnh đại diện nếu bài cũ chưa có
        if (featuredMediaId <= 0 && opts.setFeaturedImage && candidateFeaturedUrl) {
          try {
            let refererOrigin = DEFAULT_WP_SITE;
            try {
              refererOrigin = `${new URL(String(candidateFeaturedUrl)).origin}/`;
            } catch {}
            const imgRes = await fetchWithTimeout(
              candidateFeaturedUrl,
              {
                headers: {
                  'User-Agent': SCRAPER_USER_AGENT,
                  Referer: refererOrigin,
                  Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                },
              },
              4500
            );
            if (imgRes.ok) {
              const arr = await imgRes.arrayBuffer();
              const buf = Buffer.from(arr);
              if (buf.byteLength > 400) {
                const upRes = await fetchWithTimeout(
                  `${session.restRoot}wp/v2/media`,
                  {
                    method: 'POST',
                    headers: {
                      Cookie: session.cookieHeader,
                      'X-WP-Nonce': session.restNonce,
                      'Content-Type': 'image/jpeg',
                      'Content-Disposition': `attachment; filename="featured-${postId}-${Date.now()}.jpg"`,
                    },
                    body: new Uint8Array(buf),
                  },
                  5000
                );
                if (upRes.ok) {
                  const upJson = await upRes.json();
                  if (upJson && upJson.id) featuredMediaId = Number(upJson.id);
                }
              }
            }
          } catch {}
        }

        // Cập nhật bài viết cũ trực tiếp qua postId
        const wpAuthorId = resolveWpUserIdByEmployeeCode(effectiveEmpCode);
        const updatePayload = {
          title: postTitle,
          content: updatedContentHtml,
          excerpt: finalExcerpt,
          status: 'publish',
          author: wpAuthorId,
          categories: postCategories,
        };
        if (postSlug) updatePayload.slug = postSlug;
        if (featuredMediaId > 0) updatePayload.featured_media = featuredMediaId;

        const wpUpdateRes = await fetchWithTimeout(
          `${session.restRoot}wp/v2/posts/${postId}`,
          {
            method: 'POST',
            headers: {
              Cookie: session.cookieHeader,
              'X-WP-Nonce': session.restNonce,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(updatePayload),
          },
          7500
        );
        const updatedJson = await wpUpdateRes.json();
        if (!wpUpdateRes.ok) {
          return res.status(wpUpdateRes.status).json({
            ok: false,
            error:
              (updatedJson && updatedJson.message) ||
              `Không thể cập nhật bài viết #${postId} trên celeb24h.com`,
          });
        }

        const cleanUpdatedLink = String(updatedJson.link || postLink).replace(/\/+$/, '');
        const trackingLink = `${cleanUpdatedLink}${
          cleanUpdatedLink.includes('?') ? '&' : '?'
        }${effectiveEmpCode}`;
        const newH2Count = (updatedContentHtml.match(/<h[23]\b[^>]*>/gi) || []).length;
        const newInlineImgCount = (updatedContentHtml.match(/<img\b[^>]*>/gi) || []).length;

        return res.status(200).json({
          ok: true,
          mode: 'updated_old_post',
          postId,
          title: postTitle,
          slug: postSlug,
          link: cleanUpdatedLink,
          trackingLink,
          status: updatedJson.status || 'publish',
          employeeCode: effectiveEmpCode,
          categories: postCategories,
          featuredMediaId,
          featuredImageUrl: candidateFeaturedUrl,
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
            id: postId,
            title: postTitle,
            link: cleanUpdatedLink,
            trackingLink,
            status: updatedJson.status || 'publish',
            slug: postSlug,
            date: String(updatedJson.date || new Date().toISOString()),
            authorId: wpAuthorId,
            employeeCode: effectiveEmpCode,
            wasDuplicateUpdated: true,
            duplicateMatchReason: `Cập nhật bổ sung phần còn thiếu cho bài cũ #${postId} trên celeb24h.com`,
            oldWordCount,
            newWordCount,
          },
        });
      }

      if (action !== 'publish') {
        return res.status(400).json({
          ok: false,
          error: `Action không hợp lệ: "${action}"`,
        });
      }

      // 5. Đẩy bài viết lên WordPress
      const empCode = String(body.employeeCode || 'A0006').trim().toUpperCase();
      const wpAuthorId = resolveWpUserIdByEmployeeCode(empCode);
      let pubTitle = String(body.title || '').trim();
      let pubContent = String(body.content || '').trim();
      let pubExcerpt = String(body.excerpt || '').trim();

      // Nếu người dùng truyền link thuộc domain celeb24h.com mà chưa có postId -> Tự động dò postId trên celeb24h.com để update chính bài đó, tuyệt đối không tạo bài mới!
      const rawCelebUrl = String(body.celeb24hUrl || body.sourceUrl || '').trim();
      if (
        !body.postId &&
        rawCelebUrl &&
        /(?:^|\/\/)(?:www\.)?celeb24h\.com(?:\/|$)/i.test(rawCelebUrl)
      ) {
        try {
          const u = new URL(/^https?:\/\//i.test(rawCelebUrl) ? rawCelebUrl : `https://${rawCelebUrl}`);
          const pParam = u.searchParams.get('p') || u.searchParams.get('post');
          const segs = u.pathname.split('/').filter(Boolean);
          const numSeg = segs.find((s) => /^\d+$/.test(s));
          if (pParam && /^\d+$/.test(pParam)) {
            body.postId = Number(pParam);
          } else if (numSeg && segs.length <= 2) {
            body.postId = Number(numSeg);
          } else if (segs.length > 0) {
            const lastSeg = decodeURIComponent(segs[segs.length - 1]).replace(/\.(html|htm|php)$/i, '');
            const r = await fetchWithTimeout(
              `${session.restRoot}wp/v2/posts?slug=${encodeURIComponent(lastSeg)}`,
              { headers: { Cookie: session.cookieHeader, 'X-WP-Nonce': session.restNonce } },
              5000
            );
            if (r.ok) {
              const arr = await r.json();
              if (Array.isArray(arr) && arr[0] && arr[0].id) {
                body.postId = Number(arr[0].id);
              }
            }
          }
        } catch {}

        if (!body.postId) {
          return res.status(400).json({
            ok: false,
            error: `Đường dẫn "${rawCelebUrl}" thuộc domain celeb24h.com nhưng không tìm thấy ID bài cũ. Hệ thống chỉ update trên chính bài cũ, không tạo link mới!`,
          });
        }
      }

      if (!pubTitle && !body.postId) {
        return res.status(400).json({
          ok: false,
          error: 'Vui lòng nhập tiêu đề bài viết trước khi đăng lên WordPress!',
        });
      }
      let candidateImgs = Array.isArray(body.extractedImages)
        ? body.extractedImages.filter((im) => im && im.url)
        : [];

      const isBrokenFallbackDraft =
        /Across the paragraphs and illustrative photographs of the report, the story of/i.test(
          pubContent
        ) ||
        /Read the full story about .*?\s+\./i.test(pubExcerpt);

      if (isBrokenFallbackDraft || !/<img\b/i.test(pubContent)) {
        if (isBrokenFallbackDraft) {
          try {
            const regenerated = await generateSeoArticleWithAiFast({
              mode: body.sourceUrl ? 'from_url' : 'from_text',
              topic: body.sourceUrl || pubTitle,
              sourceUrl: body.sourceUrl,
              language: 'en',
            });
            if (regenerated && regenerated.contentHtml && /<img\b/i.test(regenerated.contentHtml)) {
              pubTitle = regenerated.title || pubTitle;
              pubContent = regenerated.contentHtml;
              pubExcerpt = regenerated.excerpt || pubExcerpt;
              if (Array.isArray(regenerated.extractedImages) && regenerated.extractedImages.length > 0) {
                candidateImgs = regenerated.extractedImages;
              }
              if (!body.featuredImageUrl && regenerated.featuredImageUrl) {
                body.featuredImageUrl = regenerated.featuredImageUrl;
              }
            }
          } catch {}
        }

        if (!/<img\b/i.test(pubContent)) {
          if (candidateImgs.length === 0 && body.sourceUrl) {
            try {
              const scraped = await scrapeWebArticleForSeoRewrite(String(body.sourceUrl));
              candidateImgs = [...scraped.images];
            } catch {}
          }
          if (candidateImgs.length === 0 && (pubTitle || pubContent)) {
            try {
              const discovered = await tryDiscoverSourceArticleImagesFromText(pubTitle, pubContent);
              if (discovered && discovered.images.length > 0) {
                candidateImgs = [...discovered.images];
                if (discovered.title && !/[?!:]/.test(pubTitle) && /[?!:]/.test(discovered.title)) {
                  pubTitle = discovered.title;
                }
              }
            } catch {}
          }
          if (candidateImgs.length < 5) {
            try {
              const ctxProfile = analyzeArticleSubjectAndContext(
                pubTitle,
                pubContent,
                undefined,
                candidateImgs
              );
              const excludeKeys = new Set(
                candidateImgs.map((im) =>
                  String(im.url || '')
                    .split('?')[0]
                    .replace(/_thumbnail(?=\.[a-z]+$)/i, '')
                    .replace(/-\d+x\d+(?=\.[a-z]+$)/i, '')
                    .toLowerCase()
                )
              );
              const needed = Math.max(0, 6 - candidateImgs.length);
              if (needed > 0) {
                const ext = await searchExternalRelatedImages(
                  ctxProfile.combinedSearchQuery || pubTitle,
                  needed,
                  excludeKeys,
                  ctxProfile
                );
                candidateImgs = [...candidateImgs, ...ext];
              }
            } catch {}
          }
          if (candidateImgs.length === 0 && body.featuredImageUrl) {
            candidateImgs = [{ url: String(body.featuredImageUrl), alt: pubTitle }];
          }
          if (candidateImgs.length > 0) {
            const figureBlocks = candidateImgs.map((img) => {
              const altText = String(img.alt || pubTitle).replace(/"/g, '&quot;');
              const sourceBadge = img.isExternal ? 'Editorial Visual Highlight' : 'Featured Story Moment';
              return `<figure class="wp-block-image size-large" style="margin: 26px 0; text-align: center;">
  <img src="${img.url}" alt="${altText}" referrerpolicy="no-referrer" style="width: 100%; max-width: 840px; height: auto; border-radius: 12px; margin: 0 auto; display: block;" />
  <figcaption style="font-size: 13px; color: #64748b; margin-top: 8px; font-style: italic;">${altText} (${sourceBadge})</figcaption>
</figure>`;
            });
            const pParts = pubContent.split(/(<\/p>\s*(?:<br\s*\/?>)?)/i);
            if (pParts.length < 3) {
              pubContent = `${figureBlocks[0]}\n\n${pubContent}\n\n${figureBlocks.slice(1).join('\n\n')}`;
            } else {
              const totalParas = Math.floor(pParts.length / 2);
              const step = Math.max(1, Math.floor(totalParas / (figureBlocks.length + 1)));
              let figIdx = 0;
              let paraCount = 0;
              const out = [];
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
              pubContent = out.join('');
            }
          }
        }
      }
      body.excerpt = pubExcerpt;

      const effectiveFeaturedUrl =
        body.featuredImageUrl || (candidateImgs[0] && candidateImgs[0].url) || '';

      let featuredMediaId = Number(body.featuredMediaId || 0);
      if (!featuredMediaId && (body.featuredImageBase64 || effectiveFeaturedUrl)) {
        try {
          let buffer = null;
          let mimeType = 'image/jpeg';
          if (body.featuredImageBase64) {
            const m = String(body.featuredImageBase64).match(
              /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/
            );
            if (m) {
              mimeType = m[1];
              buffer = Buffer.from(m[2], 'base64');
            }
          } else if (effectiveFeaturedUrl) {
            let refererOrigin = DEFAULT_WP_SITE;
            try {
              refererOrigin = `${new URL(String(effectiveFeaturedUrl)).origin}/`;
            } catch {}
            const tryDownloadImg = async (u, ref) => {
              try {
                const r = await fetchWithTimeout(
                  u,
                  {
                    headers: {
                      'User-Agent': SCRAPER_USER_AGENT,
                      Referer: ref,
                      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                    },
                  },
                  4500
                );
                if (!r.ok) return null;
                const ct = (r.headers.get('content-type') || '').toLowerCase();
                if (ct.includes('text/html')) return null;
                const arr = await r.arrayBuffer();
                const b = Buffer.from(arr);
                if (b.byteLength < 400) return null;
                return { buf: b, mime: ct.startsWith('image/') ? ct.split(';')[0] : 'image/jpeg' };
              } catch {
                return null;
              }
            };
            let dl = await tryDownloadImg(String(effectiveFeaturedUrl), refererOrigin);
            if (!dl) {
              const wsrv = `https://wsrv.nl/?url=${encodeURIComponent(String(effectiveFeaturedUrl))}&output=jpg`;
              dl = await tryDownloadImg(wsrv, 'https://wsrv.nl/');
            }
            if (dl) {
              buffer = dl.buf;
              mimeType = dl.mime;
            }
          }
          if (buffer) {
            const upRes = await fetchWithTimeout(
              `${session.restRoot}wp/v2/media`,
              {
                method: 'POST',
                headers: {
                  Cookie: session.cookieHeader,
                  'X-WP-Nonce': session.restNonce,
                  'Content-Type': mimeType,
                  'Content-Disposition': `attachment; filename="featured-${Date.now()}.jpg"`,
                },
                body: new Uint8Array(buffer),
              },
              5000
            );
            if (upRes.ok) {
              const upJson = await upRes.json();
              if (upJson && upJson.id) featuredMediaId = Number(upJson.id);
            }
          }
        } catch {
          // continue publishing even if featured image upload times out
        }
      }

      const postPayload = {
        title: pubTitle,
        content: pubContent,
        excerpt: String(body.excerpt || '').trim(),
        status: body.status || 'publish',
        author: wpAuthorId,
        categories:
          Array.isArray(body.categories) && body.categories.length > 0 ? body.categories : [2],
      };
      if (body.slug) postPayload.slug = body.slug;
      if (featuredMediaId) postPayload.featured_media = featuredMediaId;

      const endpoint = body.postId
        ? `${session.restRoot}wp/v2/posts/${body.postId}`
        : `${session.restRoot}wp/v2/posts`;

      const wpRes = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            Cookie: session.cookieHeader,
            'X-WP-Nonce': session.restNonce,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(postPayload),
        },
        7000
      );
      const created = await wpRes.json();
      if (!wpRes.ok) {
        return res.status(wpRes.status).json({
          ok: false,
          error: (created && created.message) || 'Không thể đẩy bài lên WordPress',
        });
      }
      const cleanLink = String(created.link || `${DEFAULT_WP_SITE}/${created.id}`).replace(
        /\/+$/,
        ''
      );
      const trackingLink = empCode
        ? `${cleanLink}${cleanLink.includes('?') ? '&' : '?'}${empCode}`
        : cleanLink;

      return res.status(200).json({
        ok: true,
        post: {
          id: Number(created.id),
          title: postPayload.title,
          link: cleanLink,
          trackingLink,
          status: created.status || body.status || 'publish',
          slug: String(created.slug || ''),
          date: String(created.date || new Date().toISOString()),
          authorId: wpAuthorId,
          employeeCode: empCode,
        },
      });
    }

    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: (err && err.message) || 'Internal Server Error',
    });
  }
}
