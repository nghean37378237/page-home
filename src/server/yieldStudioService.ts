import {
  YIELD_STUDIO_SITE_URL,
  YieldStudioAuthorItem,
  YieldStudioCategoryItem,
  YieldStudioDomainItem,
  YieldStudioPostItem,
  YieldStudioTokenMeta,
  buildYieldStudioApiUrl,
  buildYieldStudioArticlePayload,
  buildYieldStudioHeaders,
  isYieldStudioTokenUsable,
  mapYieldStudioAuthors,
  mapYieldStudioCategories,
  mapYieldStudioDomains,
  mapYieldStudioPosts,
  normalizeYieldStudioError,
  resolveYieldStudioDomain,
} from '../utils/yieldStudioHelper';

export function getConfiguredYieldStudioToken(): string {
  const raw = (process.env.YIELDSTUDIO_API_TOKEN || '').trim();
  return isYieldStudioTokenUsable(raw) ? raw : '';
}

export function isYieldStudioApiConfigured(): boolean {
  return Boolean(getConfiguredYieldStudioToken());
}

async function ysFetchJson(
  path: string,
  options: {
    method?: string;
    token: string;
    query?: Record<string, string | number | boolean | undefined | null>;
    jsonBody?: Record<string, any>;
    timeoutMs?: number;
  }
): Promise<any> {
  const url = buildYieldStudioApiUrl(path, options.query);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 12000);
  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: buildYieldStudioHeaders(options.token, Boolean(options.jsonBody)),
      body: options.jsonBody ? JSON.stringify(options.jsonBody) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let payload: any = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = text;
    }
    if (!res.ok || (payload && payload.success === false)) {
      throw new Error(normalizeYieldStudioError(res.status, payload));
    }
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

export interface YieldStudioInitResult {
  ok: boolean;
  siteType: 'yieldstudio_api';
  yieldStudioApiConfigured: boolean;
  siteUrl: string;
  categories: YieldStudioCategoryItem[];
  posts: YieldStudioPostItem[];
  domains: YieldStudioDomainItem[];
  selectedDomainId: number | null;
  yieldStudioAuthors: YieldStudioAuthorItem[];
  tokenMeta: YieldStudioTokenMeta | null;
  notice?: string;
  error?: string;
}

export async function fetchYieldStudioInitData(options?: {
  domainId?: number | string | null;
  domainHost?: string | null;
}): Promise<YieldStudioInitResult> {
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
      error:
        'Chưa cấu hình biến môi trường YIELDSTUDIO_API_TOKEN trên máy chủ. Hãy vào yieldstudio.com/dash/api tạo token quyền "content_publishing" rồi thêm vào Settings > Secrets (hoặc Vercel Environment Variables).',
    };
  }

  const [statusPayload, domainsPayload] = await Promise.all([
    ysFetchJson('/', { token, timeoutMs: 10000 }),
    ysFetchJson('/domains', { token, query: { per_page: 100 }, timeoutMs: 10000 }),
  ]);

  const statusData = statusPayload?.data || {};
  const tokenMeta: YieldStudioTokenMeta = {
    tokenName: statusData.token_name ? String(statusData.token_name) : undefined,
    scope: statusData.scope ? String(statusData.scope) : undefined,
    allDomainsAccess:
      typeof statusData.all_domains_access === 'boolean' ? statusData.all_domains_access : undefined,
    allowedDomainIds: Array.isArray(statusData.allowed_domain_ids)
      ? statusData.allowed_domain_ids.map(Number)
      : undefined,
  };

  const domains = mapYieldStudioDomains(domainsPayload);
  const selectedDomain = resolveYieldStudioDomain(domains, {
    domainId: options?.domainId || process.env.YIELDSTUDIO_DOMAIN_ID || null,
    domainHost: options?.domainHost || process.env.YIELDSTUDIO_DOMAIN || null,
  });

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
      notice:
        'Kết nối Yield Studio REST API v1 thành công, nhưng token này chưa được cấp quyền truy cập domain nào. Vui lòng kiểm tra lại cấu hình domain của token tại yieldstudio.com/dash/api.',
    };
  }

  const [catsPayload, authorsPayload, articlesPayload] = await Promise.all([
    ysFetchJson('/categories', {
      token,
      query: { domain_id: selectedDomain.id },
      timeoutMs: 10000,
    }).catch(() => ({ data: [] })),
    ysFetchJson('/authors', {
      token,
      query: { domain_id: selectedDomain.id },
      timeoutMs: 10000,
    }).catch(() => ({ data: [] })),
    ysFetchJson('/articles', {
      token,
      query: { domain_id: selectedDomain.id, per_page: 25 },
      timeoutMs: 10000,
    }).catch(() => ({ data: [] })),
  ]);

  const categories = mapYieldStudioCategories(catsPayload);
  const yieldStudioAuthors = mapYieldStudioAuthors(authorsPayload);
  const posts = mapYieldStudioPosts(articlesPayload, categories, yieldStudioAuthors, selectedDomain.domain);
  const siteUrl = `https://${selectedDomain.domain}`;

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
    notice: `Kết nối Yield Studio API v1 thành công (${selectedDomain.domain})! Đã đồng bộ ${categories.length} chuyên mục, ${yieldStudioAuthors.length} tác giả và ${posts.length} bài viết — không còn bị chặn CAPTCHA.`,
  };
}

export async function uploadMediaToYieldStudio(params: {
  base64Data?: string;
  imageUrl?: string;
  fileName?: string;
}): Promise<{ id: number; url: string; ogUrl?: string | null }> {
  const token = getConfiguredYieldStudioToken();
  if (!token) {
    throw new Error(
      'Chưa cấu hình YIELDSTUDIO_API_TOKEN trên máy chủ để tải ảnh lên Yield Studio.'
    );
  }

  if (params.base64Data) {
    const match = String(params.base64Data).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
    const mimeType = match ? match[1] : 'image/jpeg';
    const rawBase64 = match ? match[2] : String(params.base64Data);
    const buffer = Buffer.from(rawBase64, 'base64');
    const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
    const fileName = (params.fileName || `story-${Date.now()}.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), fileName);

    const url = buildYieldStudioApiUrl('/media/upload');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        body: form,
        signal: controller.signal,
      });
      const payload: any = await res.json().catch(() => null);
      if (!res.ok || (payload && payload.success === false)) {
        throw new Error(normalizeYieldStudioError(res.status, payload));
      }
      const hostedUrl = String(payload?.data?.url || '').trim();
      if (!hostedUrl) {
        throw new Error('Yield Studio API không trả về URL ảnh sau khi tải lên.');
      }
      return {
        id: 0,
        url: hostedUrl,
        ogUrl: payload?.data?.og_url || null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  if (params.imageUrl && /^https?:\/\//i.test(params.imageUrl.trim())) {
    const payload = await ysFetchJson('/media/upload-by-url', {
      method: 'POST',
      token,
      jsonBody: { url: params.imageUrl.trim() },
      timeoutMs: 20000,
    });
    const hostedUrl = String(payload?.data?.url || '').trim();
    if (!hostedUrl) {
      throw new Error('Yield Studio API không trả về URL ảnh sau khi re-host.');
    }
    return {
      id: 0,
      url: hostedUrl,
      ogUrl: payload?.data?.og_url || null,
    };
  }

  throw new Error('Thiếu dữ liệu ảnh để tải lên Yield Studio.');
}

export async function publishArticleToYieldStudio(input: {
  postId?: number;
  domainId?: number | string | null;
  domainHost?: string | null;
  title: string;
  content: string;
  excerpt?: string;
  slug?: string;
  status?: 'publish' | 'draft' | 'future';
  categories?: number[];
  tags?: string[];
  employeeCode?: string;
  featuredImageBase64?: string;
  featuredImageUrl?: string;
}): Promise<{
  ok: true;
  targetMode: 'yieldstudio_api';
  post: {
    id: number;
    title: string;
    link: string;
    trackingLink: string;
    status: string;
    slug: string;
    date: string;
    authorId: number;
    employeeCode: string;
    featuredImageUrl: string;
  };
}> {
  const token = getConfiguredYieldStudioToken();
  if (!token) {
    throw new Error(
      'Chưa cấu hình biến môi trường YIELDSTUDIO_API_TOKEN trên máy chủ. Hãy tạo token quyền "content_publishing" tại yieldstudio.com/dash/api rồi thêm vào Settings > Secrets (hoặc Vercel Environment Variables).'
    );
  }

  let resolvedDomainId = Number(input.domainId || process.env.YIELDSTUDIO_DOMAIN_ID || 0);
  let resolvedDomainHost = String(input.domainHost || process.env.YIELDSTUDIO_DOMAIN || '').trim();

  if (!input.postId && !resolvedDomainId) {
    const domainsPayload = await ysFetchJson('/domains', {
      token,
      query: { per_page: 100 },
      timeoutMs: 10000,
    });
    const domains = mapYieldStudioDomains(domainsPayload);
    const chosen = resolveYieldStudioDomain(domains, {
      domainHost: resolvedDomainHost || null,
    });
    if (!chosen) {
      throw new Error(
        'Token Yield Studio API chưa có quyền truy cập domain nào để đăng bài. Vui lòng kiểm tra domain allowlist tại yieldstudio.com/dash/api.'
      );
    }
    resolvedDomainId = chosen.id;
    resolvedDomainHost = chosen.domain;
  }

  let hostedFeaturedUrl = String(input.featuredImageUrl || '').trim();
  if (input.featuredImageBase64) {
    const uploaded = await uploadMediaToYieldStudio({
      base64Data: input.featuredImageBase64,
      fileName: `ys-featured-${Date.now()}.jpg`,
    });
    hostedFeaturedUrl = uploaded.url;
  }

  const isUpdate = Boolean(input.postId && Number(input.postId) > 0);
  const articlePayload = buildYieldStudioArticlePayload({
    domainId: resolvedDomainId,
    title: input.title,
    contentHtml: input.content,
    excerpt: input.excerpt,
    slug: input.slug,
    status: input.status,
    categoryIds: input.categories,
    tags: input.tags,
    featuredImageUrl: hostedFeaturedUrl,
    isUpdate,
  });

  const apiRes = await ysFetchJson(
    isUpdate ? `/articles/${Number(input.postId)}` : '/articles',
    {
      method: isUpdate ? 'PUT' : 'POST',
      token,
      jsonBody: articlePayload,
      timeoutMs: 20000,
    }
  );

  const created = apiRes?.data || apiRes || {};
  const fallbackOrigin = resolvedDomainHost
    ? `https://${resolvedDomainHost.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`
    : YIELD_STUDIO_SITE_URL;
  const link = String(
    created.url || created.short_url || `${fallbackOrigin}/${created.id || ''}-story`
  ).trim();
  const empCode = String(input.employeeCode || '').trim().toUpperCase();
  const trackingLink = empCode
    ? `${link}${link.includes('?') ? '&' : '?'}${empCode}`
    : link;

  return {
    ok: true,
    targetMode: 'yieldstudio_api',
    post: {
      id: Number(created.id || input.postId || 0),
      title: String(created.title || input.title),
      link,
      trackingLink,
      status: String(created.status || input.status || 'published'),
      slug: String(created.slug || input.slug || ''),
      date: String(created.published_at || created.created_at || new Date().toISOString()),
      authorId: Number(created.author_id || 0),
      employeeCode: empCode,
      featuredImageUrl: String(created.featured_image || hostedFeaturedUrl || ''),
    },
  };
}
