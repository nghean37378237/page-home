export const YIELD_STUDIO_SITE_URL = 'https://yieldstudio.com';
export const YIELD_STUDIO_API_ORIGIN = 'https://yieldstudio.com';
export const YIELD_STUDIO_API_BASE = 'https://yieldstudio.com/api/v1';

export interface YieldStudioDomainItem {
  id: number;
  domain: string;
  status: string;
  label: string;
}

export interface YieldStudioTokenMeta {
  tokenName?: string;
  scope?: string;
  allDomainsAccess?: boolean;
  allowedDomainIds?: number[];
}

export interface YieldStudioCategoryItem {
  id: number;
  name: string;
  slug: string;
  count: number;
}

export interface YieldStudioAuthorItem {
  id: number;
  domainId: number | null;
  name: string;
  slug?: string;
  jobTitle?: string;
}

export interface YieldStudioPostItem {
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

export interface YieldStudioArticlePayloadInput {
  domainId?: number;
  title: string;
  contentHtml: string;
  excerpt?: string;
  slug?: string;
  status?: 'publish' | 'draft' | 'future';
  categoryIds?: number[];
  tags?: string[] | string;
  featuredImageUrl?: string;
  authorId?: number;
  authorName?: string;
  isUpdate?: boolean;
}

export function isYieldStudioHost(rawUrl?: string): boolean {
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

export function isYieldStudioTokenUsable(raw?: string): boolean {
  const clean = String(raw || '').trim();
  if (!clean || clean.length < 16) return false;
  if (/^(__|REPLACE_|YOUR_|INSERT_|TODO|CHANGE_ME)/i.test(clean)) return false;
  return true;
}

export function buildYieldStudioApiUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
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

export function buildYieldStudioHeaders(token: string, hasJsonBody = false): Record<string, string> {
  const cleanToken = String(token || '').trim();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${cleanToken}`,
    Accept: 'application/json',
  };
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export function extractYieldStudioList<T = any>(payload: any): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (Array.isArray(payload?.data)) return payload.data as T[];
  if (Array.isArray(payload?.data?.items)) return payload.data.items as T[];
  if (Array.isArray(payload?.items)) return payload.items as T[];
  return [];
}

export function mapYieldStudioDomains(payload: any): YieldStudioDomainItem[] {
  return extractYieldStudioList(payload)
    .map((d: any) => {
      const id = Number(d?.id || 0);
      const rawDomain = String(d?.domain || d?.hostname || d?.host || d?.name || '').trim();
      const status = String(d?.status || 'active').trim().toLowerCase();
      const cleanHost = rawDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
      if (!id || !cleanHost) return null;
      return {
        id,
        domain: cleanHost,
        status,
        label: `${cleanHost}${status && status !== 'active' ? ` (${status})` : ''}`,
      };
    })
    .filter((d): d is YieldStudioDomainItem => Boolean(d));
}

export function resolveYieldStudioDomain(
  domains: YieldStudioDomainItem[],
  preferred?: { domainId?: number | string | null; domainHost?: string | null }
): YieldStudioDomainItem | null {
  if (!domains.length) return null;
  const prefId = Number(preferred?.domainId || 0);
  if (prefId > 0) {
    const byId = domains.find((d) => d.id === prefId);
    if (byId) return byId;
  }
  const rawHost = String(preferred?.domainHost || '')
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

export function mapYieldStudioCategories(payload: any): YieldStudioCategoryItem[] {
  return extractYieldStudioList(payload)
    .map((c: any) => {
      const id = Number(c?.id || 0);
      const name = String(c?.name || c?.title || '').trim();
      if (!id || !name) return null;
      return {
        id,
        name,
        slug: String(c?.slug || '').trim(),
        count: Number(c?.articles_count ?? c?.article_count ?? c?.count ?? 0),
      };
    })
    .filter((c): c is YieldStudioCategoryItem => Boolean(c));
}

export function mapYieldStudioAuthors(payload: any): YieldStudioAuthorItem[] {
  return extractYieldStudioList(payload)
    .map((a: any): YieldStudioAuthorItem | null => {
      const id = Number(a?.id || 0);
      const name = String(a?.name || '').trim();
      if (!id || !name) return null;
      return {
        id,
        domainId: a?.domain_id === null || a?.domain_id === undefined ? null : Number(a.domain_id),
        name,
        slug: a?.slug ? String(a.slug) : undefined,
        jobTitle: a?.job_title ? String(a.job_title) : undefined,
      };
    })
    .filter((a): a is YieldStudioAuthorItem => a !== null);
}

export function mapYieldStudioPosts(
  payload: any,
  categories: YieldStudioCategoryItem[] = [],
  authors: YieldStudioAuthorItem[] = [],
  domainHost?: string
): YieldStudioPostItem[] {
  const catMap = new Map<number, string>();
  for (const c of categories) catMap.set(c.id, c.name);
  const authorMap = new Map<number, string>();
  for (const a of authors) authorMap.set(a.id, a.name);

  const fallbackOrigin = domainHost
    ? `https://${domainHost.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`
    : YIELD_STUDIO_SITE_URL;

  return extractYieldStudioList(payload)
    .map((p: any): YieldStudioPostItem | null => {
      const id = Number(p?.id || 0);
      if (!id) return null;
      const catId = p?.category_id !== null && p?.category_id !== undefined ? Number(p.category_id) : 0;
      const catIds = catId > 0 ? [catId] : [];
      const authorId = Number(p?.author_id || 0);
      const rawStatus = String(p?.status || 'draft').toLowerCase();
      const mappedStatus: YieldStudioPostItem['status'] =
        rawStatus === 'published' || rawStatus === 'publish' ? 'publish' : 'draft';
      const link = String(p?.url || p?.short_url || `${fallbackOrigin}/${id}-story`).trim();
      return {
        id,
        title: String(p?.title || '').trim(),
        content: String(p?.body || p?.content || ''),
        excerpt: String(p?.meta_description || p?.excerpt || '').trim(),
        slug: String(p?.slug || '').trim(),
        status: mappedStatus,
        date: String(p?.published_at || p?.created_at || ''),
        modified: String(p?.updated_at || p?.published_at || p?.created_at || ''),
        link,
        authorId,
        authorName: authorMap.get(authorId) || String(p?.author_name || (authorId ? `Author #${authorId}` : 'Yield Studio')),
        employeeCode: '',
        categories: catIds,
        categoryNames: catIds.map((cid) => catMap.get(cid) || `#${cid}`),
        featuredMediaId: 0,
        featuredImageUrl: String(p?.featured_image || p?.featured_image_url || '').trim(),
      };
    })
    .filter((p): p is YieldStudioPostItem => p !== null);
}

export function normalizeYieldStudioStatus(
  status?: string
): 'published' | 'draft' {
  const clean = String(status || '').trim().toLowerCase();
  if (clean === 'publish' || clean === 'published' || clean === 'future') {
    return 'published';
  }
  return 'draft';
}

export function buildYieldStudioArticlePayload(
  input: YieldStudioArticlePayloadInput
): Record<string, any> {
  const payload: Record<string, any> = {
    title: String(input.title || '').trim(),
    body: String(input.contentHtml || ''),
    status: normalizeYieldStudioStatus(input.status),
  };

  if (!input.isUpdate) {
    const domainId = Number(input.domainId || 0);
    if (!domainId) {
      throw new Error('Thiếu domain_id khi tạo bài viết trên Yield Studio.');
    }
    payload.domain_id = domainId;
  }

  const slug = String(input.slug || '').trim();
  if (slug) payload.slug = slug;

  const firstCat = Array.isArray(input.categoryIds)
    ? input.categoryIds.map(Number).find((n) => Number.isFinite(n) && n > 0 && n < 9000)
    : undefined;
  if (firstCat) payload.category_id = firstCat;

  const excerpt = String(input.excerpt || '').trim();
  if (excerpt) payload.meta_description = excerpt.slice(0, 320);

  if (Array.isArray(input.tags)) {
    const joined = input.tags.map((t) => String(t || '').trim()).filter(Boolean).join(', ');
    if (joined) payload.tags = joined;
  } else if (typeof input.tags === 'string' && input.tags.trim()) {
    payload.tags = input.tags.trim();
  }

  const featured = String(input.featuredImageUrl || '').trim();
  if (/^https?:\/\//i.test(featured)) {
    payload.featured_image_url = featured;
  }

  if (input.authorId && Number(input.authorId) > 0) {
    payload.author_id = Number(input.authorId);
  } else if (input.authorName && input.authorName.trim()) {
    payload.author_name = input.authorName.trim();
  }

  return payload;
}

export function normalizeYieldStudioError(status: number, payload: any): string {
  const code = String(payload?.error?.code || payload?.code || '').toUpperCase();
  const rawMessage = String(
    payload?.error?.message || payload?.message || (typeof payload === 'string' ? payload : '')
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
    const retryAfter = Number(payload?.error?.details?.retry_after || 0);
    return `Đã vượt giới hạn tốc độ ghi bài của Yield Studio (429). Vui lòng thử lại sau ${retryAfter > 0 ? `${retryAfter} giây` : 'vài giây'}.`;
  }
  if (status === 404) {
    return `Không tìm thấy dữ liệu trên Yield Studio API (404)${rawMessage ? `: ${rawMessage}` : ''}.`;
  }
  return `Yield Studio API trả về lỗi (${status})${rawMessage ? `: ${rawMessage}` : '.'}`;
}
