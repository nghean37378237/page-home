import assert from 'node:assert/strict';
import test from 'node:test';
import {
  YIELD_STUDIO_API_BASE,
  buildYieldStudioApiUrl,
  buildYieldStudioArticlePayload,
  buildYieldStudioHeaders,
  isYieldStudioHost,
  isYieldStudioTokenUsable,
  mapYieldStudioAuthors,
  mapYieldStudioCategories,
  mapYieldStudioDomains,
  mapYieldStudioPosts,
  normalizeYieldStudioError,
  normalizeYieldStudioStatus,
  resolveYieldStudioDomain,
} from './yieldStudioHelper';

test('isYieldStudioHost detects yieldstudio.com and subdomains only', () => {
  assert.equal(isYieldStudioHost('https://yieldstudio.com'), true);
  assert.equal(isYieldStudioHost('https://yieldstudio.com/dash/login'), true);
  assert.equal(isYieldStudioHost('https://tech.yieldstudio.com'), true);
  assert.equal(isYieldStudioHost('yieldstudio.com'), true);
  assert.equal(isYieldStudioHost('https://celeb24h.com'), false);
  assert.equal(isYieldStudioHost('https://evil-yieldstudio.com'), false);
  assert.equal(isYieldStudioHost(''), false);
});

test('isYieldStudioTokenUsable rejects empty and placeholder tokens', () => {
  assert.equal(isYieldStudioTokenUsable(''), false);
  assert.equal(isYieldStudioTokenUsable('short'), false);
  assert.equal(isYieldStudioTokenUsable('__AIST_PLACEHOLDER_TOKEN__'), false);
  assert.equal(isYieldStudioTokenUsable('YOUR_API_TOKEN_HERE'), false);
  assert.equal(isYieldStudioTokenUsable('ys_0123456789abcdef0123456789abcdef'), true);
});

test('buildYieldStudioApiUrl locks requests to yieldstudio.com/api/v1 and skips empty params', () => {
  assert.equal(
    buildYieldStudioApiUrl('/articles', { domain_id: 5, page: 1, per_page: 25, status: undefined }),
    `${YIELD_STUDIO_API_BASE}/articles?domain_id=5&page=1&per_page=25`
  );
  assert.equal(buildYieldStudioApiUrl('domains'), `${YIELD_STUDIO_API_BASE}/domains`);
  assert.throws(() => buildYieldStudioApiUrl('/../admin'));
  assert.throws(() => buildYieldStudioApiUrl('/foo\\bar'));
});

test('buildYieldStudioHeaders formats Bearer auth and optional json content type', () => {
  const token = 'ys_testtoken1234567890';
  assert.deepEqual(buildYieldStudioHeaders(token), {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  });
  assert.deepEqual(buildYieldStudioHeaders(token, true), {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  });
});

test('mapYieldStudioDomains and resolveYieldStudioDomain prefer id, then host, then active domain', () => {
  const domains = mapYieldStudioDomains({
    success: true,
    data: [
      { id: 1, domain: 'pending.example.com', status: 'pending' },
      { id: 2, domain: 'news.example.com', status: 'active' },
      { id: 3, domain: 'tech.yieldstudio.com', status: 'active' },
    ],
  });
  assert.equal(domains.length, 3);
  assert.equal(resolveYieldStudioDomain(domains, { domainId: 3 })?.domain, 'tech.yieldstudio.com');
  assert.equal(resolveYieldStudioDomain(domains, { domainHost: 'https://news.example.com/' })?.id, 2);
  assert.equal(resolveYieldStudioDomain(domains)?.id, 2);
  assert.equal(resolveYieldStudioDomain([]), null);
});

test('mapYieldStudioCategories, mapYieldStudioAuthors, and mapYieldStudioPosts normalize responses', () => {
  const cats = mapYieldStudioCategories({
    data: [{ id: 10, name: 'Entertainment', slug: 'entertainment', articles_count: 14 }],
  });
  const authors = mapYieldStudioAuthors({
    data: [{ id: 7, domain_id: 2, name: 'Editorial Desk', job_title: 'Editor' }],
  });
  const posts = mapYieldStudioPosts(
    {
      data: [
        {
          id: 42,
          title: 'Test Story',
          body: '<p>Hello</p>',
          meta_description: 'Short summary',
          slug: 'test-story',
          status: 'published',
          category_id: 10,
          author_id: 7,
          url: 'https://news.example.com/42-test-story',
          featured_image: 'https://pub-r2.yieldstudio.com/uploads/a.webp',
          published_at: '2026-12-29T10:00:00Z',
        },
      ],
    },
    cats,
    authors,
    'news.example.com'
  );
  assert.equal(cats[0].count, 14);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].status, 'publish');
  assert.deepEqual(posts[0].categories, [10]);
  assert.deepEqual(posts[0].categoryNames, ['Entertainment']);
  assert.equal(posts[0].authorName, 'Editorial Desk');
  assert.equal(posts[0].link, 'https://news.example.com/42-test-story');
});

test('buildYieldStudioArticlePayload maps B11 fields to Yield Studio OpenAPI schema', () => {
  assert.equal(normalizeYieldStudioStatus('publish'), 'published');
  assert.equal(normalizeYieldStudioStatus('future'), 'published');
  assert.equal(normalizeYieldStudioStatus('draft'), 'draft');

  const createPayload = buildYieldStudioArticlePayload({
    domainId: 5,
    title: 'Breaking News',
    contentHtml: '<p>Body</p>',
    excerpt: 'Meta summary',
    slug: 'breaking-news',
    status: 'publish',
    categoryIds: [12],
    tags: ['news', 'viral'],
    featuredImageUrl: 'https://cdn.example.com/photo.jpg',
  });
  assert.equal(createPayload.domain_id, 5);
  assert.equal(createPayload.body, '<p>Body</p>');
  assert.equal(createPayload.status, 'published');
  assert.equal(createPayload.category_id, 12);
  assert.equal(createPayload.tags, 'news, viral');
  assert.equal(createPayload.meta_description, 'Meta summary');
  assert.equal(createPayload.featured_image_url, 'https://cdn.example.com/photo.jpg');

  const updatePayload = buildYieldStudioArticlePayload({
    title: 'Updated',
    contentHtml: '<p>Updated</p>',
    status: 'draft',
    categoryIds: [9001], // manual placeholder IDs >= 9000 must be skipped
    featuredImageUrl: 'data:image/png;base64,abc', // data URLs must be skipped
    isUpdate: true,
  });
  assert.equal('domain_id' in updatePayload, false);
  assert.equal('category_id' in updatePayload, false);
  assert.equal('featured_image_url' in updatePayload, false);
  assert.equal(updatePayload.status, 'draft');

  assert.throws(() =>
    buildYieldStudioArticlePayload({
      title: 'Missing domain',
      contentHtml: '<p>Body</p>',
    })
  );
});

test('normalizeYieldStudioError returns clear Vietnamese errors and masks token fragments', () => {
  const err401 = normalizeYieldStudioError(401, {
    error: { code: 'UNAUTHORIZED', message: 'Invalid token ys_abcdef123456' },
  });
  assert.match(err401, /401/);
  assert.match(err401, /YIELDSTUDIO_API_TOKEN/);

  const err403 = normalizeYieldStudioError(403, {
    error: { code: 'INSUFFICIENT_SCOPE', message: 'Need content_publishing' },
  });
  assert.match(err403, /content_publishing/);

  const err429 = normalizeYieldStudioError(429, {
    error: { code: 'RATE_LIMIT_EXCEEDED', details: { retry_after: 12 } },
  });
  assert.match(err429, /12 giây/);
});
