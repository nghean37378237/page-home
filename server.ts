import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { isGeminiApiConfigured, GEMINI_PRIMARY_TEXT_MODEL } from './src/server/geminiClient';
import { fetchWpStatsDashboard, fetchWpLivePanelOnly } from './src/server/wpStatsService';
import {
  fetchWpPublishInitData,
  publishArticleToTarget,
  uploadMediaToWordPress,
  generateSeoArticleWithAi,
  searchRelatedYouTubeVideos,
  searchExternalRelatedImages,
  searchImagesByReferenceFace,
  analyzeArticleSubjectAndContext,
  enrichArticleContextWithGemini,
  scrapeWebArticleForSeoRewrite,
  tryDiscoverSourceArticleImagesFromText,
  findExistingDuplicatePostOnWp,
  inspectAndUpdateOldCeleb24hPost,
} from './src/server/wpPublishService';
import {
  fetchYieldStudioInitData,
  uploadMediaToYieldStudio,
} from './src/server/yieldStudioService';
import { extractImagesFromWebUrl } from './src/server/webImageExtractor';
import { fetchMgidPublisherDashboard } from './src/server/mgidService';
import {
  fetchMoviesHd4kInitData,
  publishStoryToMoviesHd4k,
  uploadMediaToMoviesHd4k,
  generateStoryArticleWithAi,
  generateStoryTitleWithAi,
  fetchShortVideoContext,
  publishLinkedNpChapterOnMoviesHd4k,
  linkChaptersContentOnMoviesHd4k,
  fetchLinkedChaptersForStory,
} from './src/server/moviesHd4kService';
import { isShortVideoUrl } from './src/utils/shortVideoUrl';
import {
  restorePhotoWithGemini,
  formatGeminiRestoreError,
  isSafePublicImageUrl,
} from './src/server/photoRestoreService';
import {
  generateMoviePosterDirection,
  normalizePosterStyleId,
} from './src/server/moviePosterDirectorService';

function resolveServerPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.split('=')[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  const envPort = Number(process.env.PORT);
  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
}

async function startServer() {
  const app = express();
  const PORT = resolveServerPort();

  app.use(express.json({ limit: '25mb' }));

  // Safe non-secret API configuration check (booleans only)
  app.get('/api/config-status', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: isGeminiApiConfigured(),
      geminiPrimaryModel: GEMINI_PRIMARY_TEXT_MODEL,
      moviesHd4kSiteConfigured: Boolean(process.env.MOVIESHD4K_SITE_URL?.trim()),
      moviesHd4kLoginConfigured: Boolean(process.env.MOVIESHD4K_LOGIN_URL?.trim()),
      mgidDomainConfigured: Boolean(process.env.MGID_SITE_DOMAIN?.trim()),
      wpStatsSiteConfigured: Boolean(process.env.WP_STATS_SITE_URL?.trim()),
    });
  });

  // API Route: Báo cáo Doanh Thu MGID Publisher Dashboard (https://pub.mgid.com/dashboard) - KHÓA ĐỘC QUYỀN CHỈ ADMIN XEM DUYẤT
  const handleMgidStatsRequest = async (req: express.Request, res: express.Response) => {
    try {
      const adminRoleHeader = String(req.headers['x-admin-role'] || req.query.role || '').toLowerCase();
      if (adminRoleHeader !== 'admin') {
        res.status(403).json({
          ok: false,
          error: 'Khu vực bảo mật: Chỉ Quản Trị Viên (Admin) duy nhất mới có quyền truy cập Báo Cáo Doanh Thu MGID.',
        });
        return;
      }

      const source = req.method === 'POST' ? req.body || {} : req.query || {};
      const payload = await fetchMgidPublisherDashboard({
        apiToken: source.apiToken ? String(source.apiToken) : undefined,
        clientId: source.clientId ? String(source.clientId) : undefined,
        email: source.email ? String(source.email) : undefined,
        password: source.password ? String(source.password) : undefined,
        domain: source.domain ? String(source.domain) : undefined,
        dateInterval: source.dateInterval ? (String(source.dateInterval) as any) : 'thisMonth',
        dateFrom: source.dateFrom ? String(source.dateFrom) : undefined,
        dateTo: source.dateTo ? String(source.dateTo) : undefined,
        usdToVndRate: source.usdToVndRate ? Number(source.usdToVndRate) : undefined,
      });

      res.json(payload);
    } catch (error: any) {
      console.error('[/api/mgid-stats] Error:', error);
      res.status(500).json({
        ok: false,
        error: error?.message || 'Lỗi khi kết nối tới MGID Publisher API',
      });
    }
  };

  app.get('/api/mgid-stats', handleMgidStatsRequest);
  app.post('/api/mgid-stats', handleMgidStatsRequest);


  // API Route: Tự động lấy ảnh & tiêu đề từ bất kỳ link bài viết web nào để ghép ảnh trong Bảng 9
  app.post('/api/extract-web-images', async (req, res) => {
    try {
      const url = String(req.body?.url || '');
      const result = await extractImagesFromWebUrl(url);
      res.json(result);
    } catch (error: any) {
      console.error('[/api/extract-web-images] Error:', error);
      res.status(400).json({
        ok: false,
        error: error?.message || 'Không thể lấy ảnh từ đường dẫn bài viết này',
      });
    }
  });

  app.get('/api/extract-web-images', async (req, res) => {
    try {
      const url = String(req.query.url || '');
      const result = await extractImagesFromWebUrl(url);
      res.json(result);
    } catch (error: any) {
      console.error('[/api/extract-web-images GET] Error:', error);
      res.status(400).json({
        ok: false,
        error: error?.message || 'Không thể lấy ảnh từ đường dẫn bài viết này',
      });
    }
  });

  // API Route: AI Phục Chế & Làm Nét Ảnh Gốc 2K/HD (Server-side Gemini Image Editing)
  app.post('/api/restore-photo', async (req, res) => {
    try {
      const body = req.body || {};
      const result = await restorePhotoWithGemini({
        imageDataUrl: typeof body.imageDataUrl === 'string' ? body.imageDataUrl : undefined,
        imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
        mode: body.mode === 'ai_restore_fast' ? 'ai_restore_fast' : 'ai_restore_pro',
        naturalWidth: body.naturalWidth ? Number(body.naturalWidth) : undefined,
        naturalHeight: body.naturalHeight ? Number(body.naturalHeight) : undefined,
      });
      res.json(result);
    } catch (error: any) {
      console.error('[/api/restore-photo] Error:', error);
      const formatted = formatGeminiRestoreError(error);
      res.status(formatted.status).json({
        ok: false,
        error: formatted.message,
      });
    }
  });

  // API Route: AI Đạo Diễn Poster Phim (Free-tier Gemini + Tìm Ảnh Diễn Viên & Bối Cảnh Pinterest/Web)
  app.post('/api/movie-poster-director', async (req, res) => {
    try {
      const body = req.body || {};
      const movieIdea = typeof body.movieIdea === 'string' ? body.movieIdea : '';
      const result = await generateMoviePosterDirection({
        movieIdea,
        styleId: normalizePosterStyleId(body.styleId),
        language: body.language === 'vi' ? 'vi' : 'en',
        fetchImages: body.fetchImages !== false,
      });
      res.json(result);
    } catch (error: any) {
      console.error('[/api/movie-poster-director] Error:', error);
      const msg = error?.message || 'Không thể tạo kịch bản poster phim lúc này.';
      const status = msg.includes('Vui lòng nhập') ? 400 : 500;
      res.status(status).json({
        ok: false,
        error: msg,
      });
    }
  });

  // API Route: SSRF-safe Image Proxy cho Canvas Poster Phim (tránh CORS taint khi xuất ảnh 2K)
  app.get('/api/poster-image-proxy', async (req, res) => {
    try {
      let currentUrl = String(req.query.url || '').trim();
      if (!currentUrl || currentUrl.length > 2048 || !isSafePublicImageUrl(currentUrl)) {
        res.status(400).json({ ok: false, error: 'URL ảnh không hợp lệ.' });
        return;
      }

      let upstream: Response | null = null;
      for (let hop = 0; hop <= 3; hop++) {
        if (!isSafePublicImageUrl(currentUrl)) {
          res.status(400).json({ ok: false, error: 'URL chuyển hướng không hợp lệ.' });
          return;
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
          upstream = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            },
          });
        } finally {
          clearTimeout(timer);
        }

        if (upstream.status >= 300 && upstream.status < 400) {
          const location = upstream.headers.get('location');
          if (!location) break;
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }
        break;
      }

      if (!upstream || !upstream.ok) {
        res.status(502).json({ ok: false, error: 'Không thể tải ảnh từ máy chủ nguồn.' });
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      if (!contentType.startsWith('image/') || contentType === 'image/svg+xml') {
        res.status(415).json({ ok: false, error: 'Tài nguyên không phải ảnh raster hợp lệ.' });
        return;
      }

      const declaredLen = Number(upstream.headers.get('content-length') || '0');
      const MAX_BYTES = 15 * 1024 * 1024;
      if (Number.isFinite(declaredLen) && declaredLen > MAX_BYTES) {
        res.status(413).json({ ok: false, error: 'Ảnh vượt quá dung lượng tối đa 15MB.' });
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_BYTES) {
        res.status(413).json({ ok: false, error: 'Dung lượng ảnh không hợp lệ.' });
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.send(Buffer.from(arrayBuf));
    } catch (error: any) {
      res.status(502).json({
        ok: false,
        error: error?.name === 'AbortError' ? 'Hết thời gian tải ảnh nguồn.' : 'Lỗi tải ảnh proxy.',
      });
    }
  });

  // API Route: WebPublish Studio - Soạn thảo & Đẩy bài lên Website (celeb24h.com, WordPress, Webhook API)
  app.get('/api/wp-publish', async (_req, res) => {
    try {
      const data = await fetchWpPublishInitData();
      res.json(data);
    } catch (error: any) {
      console.error('[/api/wp-publish GET] Error:', error);
      res.status(500).json({
        ok: false,
        error: error?.message || 'Không thể tải danh mục và bài viết từ website',
      });
    }
  });

  app.post('/api/wp-publish', async (req, res) => {
    try {
      const body = req.body || {};
      const action = String(body.action || 'publish');

      if (action === 'test_connection') {
        const targetMode = String(body.targetMode || 'default_wp');
        if (targetMode === 'yieldstudio_api') {
          const ysData = await fetchYieldStudioInitData({
            domainId: body.yieldStudioDomainId ? Number(body.yieldStudioDomainId) : null,
            domainHost: body.customWpUrl ? String(body.customWpUrl).trim() : null,
          });
          res.status(ysData.ok ? 200 : 400).json(ysData);
          return;
        }
        if (targetMode === 'custom_wp' && String(body.customWpUrl || '').trim()) {
          const data = await fetchWpPublishInitData({
            siteUrl: String(body.customWpUrl || '').trim(),
            loginUrl: body.customWpLoginUrl ? String(body.customWpLoginUrl).trim() : undefined,
            username: body.customWpUser ? String(body.customWpUser).trim() : undefined,
            password: body.customWpAppPassword ? String(body.customWpAppPassword).trim() : undefined,
            sessionCookie: body.customSessionCookie ? String(body.customSessionCookie).trim() : undefined,
          });
          res.json(data);
          return;
        }
        const data = await fetchWpPublishInitData();
        res.json(data);
        return;
      }

      if (action === 'upload_media') {
        if (String(body.targetMode || '') === 'yieldstudio_api') {
          const uploaded = await uploadMediaToYieldStudio({
            base64Data: body.base64Data,
            imageUrl: body.imageUrl,
            fileName: body.fileName,
          });
          res.json({ ok: true, ...uploaded });
          return;
        }
        const uploaded = await uploadMediaToWordPress({
          base64Data: body.base64Data,
          imageUrl: body.imageUrl,
          fileName: body.fileName,
          altText: body.altText,
        });
        res.json({ ok: true, ...uploaded });
        return;
      }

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
          const urlCandidate =
            String(body.sourceUrl || '').trim() ||
            (String(body.articleText || body.query || '').match(/https?:\/\/[^\s"'<>]+/i)?.[0] || '');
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
              effectiveText || query,
              existingImgs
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
          customQuery || ctxProfile?.combinedSearchQuery || query;
        const videos = await searchRelatedYouTubeVideos(
          effectiveSearchInput,
          Number(body.limit) || 2,
          ctxProfile,
          excludeVideoIds
        );
        res.json({
          ok: true,
          videos,
          primaryPerson: ctxProfile?.primaryPerson || '',
          searchQuery: effectiveSearchInput,
        });
        return;
      }

      if (action === 'search_external_images') {
        const query = String(body.query || '');
        const explicitQuery = String(body.explicitQuery || '').trim();
        const forceExternalSearch = Boolean(body.forceExternalSearch);
        let existingImgs = Array.isArray(body.existingImages) ? body.existingImages : [];
        let discoveredOrigImgs: any[] = [];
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

        const hasOrigImgs = existingImgs.some((im: any) => im && !im.isExternal);
        const needsSourceDiscovery =
          !hasOrigImgs || !ctxProfile.primaryPerson || effectiveText.length < 100;

        if (needsSourceDiscovery) {
          const urlCandidate =
            String(body.sourceUrl || '').trim() ||
            (String(body.articleText || body.query || '').match(/https?:\/\/[^\s"'<>]+/i)?.[0] || '');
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
              effectiveText || query,
              existingImgs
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

        const excludeKeys = new Set<string>(
          existingImgs
            .map((im: any) =>
              String(im?.url || '')
                .split('?')[0]
                .replace(/_thumbnail(?=\.[a-z]+$)/i, '')
                .replace(/-\d+x\d+(?=\.[a-z]+$)/i, '')
                .toLowerCase()
            )
            .filter(Boolean)
        );

        const requestedLimit = Math.min(20, Math.max(1, Number(body.limit) || 6));
        const neededCount = forceExternalSearch
          ? requestedLimit
          : Math.max(1, requestedLimit);

        const extImages =
          neededCount > 0
            ? await searchExternalRelatedImages(
                explicitQuery || ctxProfile?.combinedSearchQuery || query,
                neededCount,
                excludeKeys,
                ctxProfile
              )
            : [];
        res.json({
          ok: true,
          images: [...discoveredOrigImgs, ...extImages],
          externalImages: extImages,
          originalImages: discoveredOrigImgs,
          primaryPerson: ctxProfile?.primaryPerson || '',
          characterOrRole: ctxProfile?.characterOrRole || '',
          projectOrMovie: ctxProfile?.projectOrMovie || '',
          detectedPeople: ctxProfile?.detectedPeople || [],
          searchQuery: ctxProfile?.combinedSearchQuery || explicitQuery || query,
        });
        return;
      }

      if (action === 'search_by_face') {
        const existingImgs = Array.isArray(body.existingImages) ? body.existingImages : [];
        const excludeKeys = new Set<string>(
          existingImgs
            .map((im: any) =>
              String(im?.url || '')
                .split('?')[0]
                .replace(/_thumbnail(?=\.[a-z]+$)/i, '')
                .replace(/-\d+x\d+(?=\.[a-z]+$)/i, '')
                .toLowerCase()
            )
            .filter(Boolean)
        );
        const faceResult = await searchImagesByReferenceFace({
          imageBase64Data: body.imageBase64 ? String(body.imageBase64) : undefined,
          imageUrl: body.imageUrl ? String(body.imageUrl) : undefined,
          articleTitle: body.title ? String(body.title) : undefined,
          articleText: body.articleText ? String(body.articleText) : undefined,
          extraHint: body.explicitQuery ? String(body.explicitQuery) : undefined,
          limit: Number(body.limit) || 6,
          excludeKeys,
        });
        res.json({
          ok: true,
          images: faceResult.images,
          externalImages: faceResult.images,
          primaryPerson: faceResult.primaryPerson,
          secondaryPerson: faceResult.secondaryPerson || '',
          detectedPeople: faceResult.detectedPeople,
          projectOrMovie: faceResult.projectOrMovie || '',
          characterOrRole: faceResult.characterOrRole || '',
          faceDescription: faceResult.faceDescription,
          confidence: faceResult.confidence,
          isPublicFigure: faceResult.isPublicFigure,
          searchQuery: faceResult.searchQueriesUsed[0] || faceResult.primaryPerson,
        });
        return;
      }

      if (action === 'check_duplicate') {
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
        const duplicate = await findExistingDuplicatePostOnWp({
          title: checkTitle,
          slug: body.slug ? String(body.slug) : undefined,
          sourceUrl: checkUrl || undefined,
          articleText: checkText || undefined,
          baseSiteUrl: body.customWpUrl ? String(body.customWpUrl) : undefined,
        });
        res.json({
          ok: true,
          duplicateFound: Boolean(duplicate),
          duplicate: duplicate || null,
        });
        return;
      }

      if (action === 'inspect_old_celeb24h' || action === 'update_old_celeb24h') {
        const result = await inspectAndUpdateOldCeleb24hPost({
          celeb24hUrl: String(body.celeb24hUrl || body.sourceUrl || body.url || ''),
          referenceSourceUrl: body.referenceSourceUrl ? String(body.referenceSourceUrl) : undefined,
          employeeCode: body.employeeCode ? String(body.employeeCode) : undefined,
          language: body.language === 'vi' ? 'vi' : 'en',
          autoApplyUpdate: action === 'update_old_celeb24h' ? true : Boolean(body.autoApplyUpdate),
          supplementOptions: body.supplementOptions || undefined,
        });
        res.json(result);
        return;
      }

      if (action === 'ai_write' || action === 'ai_generate') {
        const result = await generateSeoArticleWithAi({
          topic: String(body.topic || ''),
          keyword: body.keyword ? String(body.keyword) : undefined,
          language: body.language === 'vi' ? 'vi' : 'en',
          categoryName: body.categoryName ? String(body.categoryName) : undefined,
          mode: body.mode || undefined,
          sourceUrl: body.sourceUrl ? String(body.sourceUrl) : undefined,
          existingTitle: body.existingTitle ? String(body.existingTitle) : undefined,
          existingContent: body.existingContent ? String(body.existingContent) : undefined,
          existingImages: Array.isArray(body.existingImages) ? body.existingImages : undefined,
          employeeCode: body.employeeCode ? String(body.employeeCode) : undefined,
          autoUpdateIfDuplicate: body.autoUpdateIfDuplicate !== false,
        });
        res.json(result);
        return;
      }

      if (action !== 'publish') {
        res.status(400).json({
          ok: false,
          error: `Action không hợp lệ: "${action}"`,
        });
        return;
      }

      const published = await publishArticleToTarget({
        postId: body.postId ? Number(body.postId) : undefined,
        title: String(body.title || ''),
        content: String(body.content || ''),
        excerpt: body.excerpt ? String(body.excerpt) : '',
        slug: body.slug ? String(body.slug) : undefined,
        status: body.status || 'publish',
        categories: Array.isArray(body.categories) ? body.categories.map(Number) : undefined,
        tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
        employeeCode: body.employeeCode ? String(body.employeeCode) : undefined,
        featuredMediaId: body.featuredMediaId ? Number(body.featuredMediaId) : undefined,
        featuredImageBase64: body.featuredImageBase64 ? String(body.featuredImageBase64) : undefined,
        featuredImageUrl: body.featuredImageUrl ? String(body.featuredImageUrl) : undefined,
        featuredImageAlt: body.featuredImageAlt ? String(body.featuredImageAlt) : undefined,
        sourceUrl: body.sourceUrl ? String(body.sourceUrl) : undefined,
        extractedImages: Array.isArray(body.extractedImages) ? body.extractedImages : undefined,
        targetMode: body.targetMode || 'default_wp',
        yieldStudioDomainId: body.yieldStudioDomainId ? Number(body.yieldStudioDomainId) : undefined,
        customWpUrl: body.customWpUrl,
        customWpLoginUrl: body.customWpLoginUrl,
        customWpUser: body.customWpUser,
        customWpAppPassword: body.customWpAppPassword,
        customSessionCookie: body.customSessionCookie,
        webhookUrl: body.webhookUrl,
        webhookSecret: body.webhookSecret,
      });

      res.json(published);
    } catch (error: any) {
      console.error('[/api/wp-publish POST] Error:', error);
      res.status(500).json({
        ok: false,
        error: error?.message || 'Lỗi khi đẩy bài viết lên website',
      });
    }
  });

  // API Route: Lấy dữ liệu bảng thống kê trực tiếp từ WordPress celeb24h.com
  app.get('/api/wp-stats', async (req, res) => {
    try {
      const mode = String(req.query.mode || 'dashboard');
      if (mode === 'live') {
        const liveEmployee = String(req.query.live_employee || '');
        const scope = String(req.query.scope || '');
        const realtime = await fetchWpLivePanelOnly(liveEmployee, scope);
        res.json({ ok: true, realtime });
        return;
      }

      const rawScope = String(req.query.scope || '');
      const validScope: 'site' | 'mine' | 'employee' | undefined =
        rawScope === 'site' || rawScope === 'mine' || rawScope === 'employee'
          ? rawScope
          : undefined;

      const payload = await fetchWpStatsDashboard({
        range: req.query.range ? String(req.query.range) : '7',
        from: req.query.from ? String(req.query.from) : undefined,
        to: req.query.to ? String(req.query.to) : undefined,
        scope: validScope,
        employee: req.query.employee ? String(req.query.employee) : '',
        viewerEmployeeCode: req.query.viewer_employee ? String(req.query.viewer_employee) : '',
        liveEmployee:
          req.query.live_employee !== undefined ? String(req.query.live_employee) : undefined,
        topRange: req.query.top_range ? String(req.query.top_range) : '7',
        topFrom: req.query.top_from ? String(req.query.top_from) : undefined,
        topTo: req.query.top_to ? String(req.query.top_to) : undefined,
        empDays: req.query.emp_days ? String(req.query.emp_days) : '7',
        empDetailCode: req.query.emp_detail ? String(req.query.emp_detail) : undefined,
        staffTopPeriod: req.query.staff_top_period ? String(req.query.staff_top_period) : '7',
      });

      res.json(payload);
    } catch (error: any) {
      console.error('[/api/wp-stats] Error:', error);
      res.status(500).json({
        ok: false,
        error: error?.message || 'Không thể lấy dữ liệu thống kê từ celeb24h.com',
      });
    }
  });

  // API Route: Story Studio riêng cho domain https://movieshd4k.com/ (Viết dạng truyện)
  app.get('/api/movieshd4k-publish', async (_req, res) => {
    try {
      const data = await fetchMoviesHd4kInitData();
      res.json(data);
    } catch (error: any) {
      console.error('[/api/movieshd4k-publish GET] Error:', error);
      res.status(500).json({
        ok: false,
        error: error?.message || 'Không thể tải danh mục và bài viết từ movieshd4k.com',
      });
    }
  });

  app.post('/api/movieshd4k-publish', async (req, res) => {
    try {
      const body = req.body || {};
      const action = String(body.action || 'publish');

      if (action === 'upload_media') {
        const uploaded = await uploadMediaToMoviesHd4k({
          base64Data: body.base64Data,
          imageUrl: body.imageUrl,
          fileName: body.fileName,
          altText: body.altText,
          customWpUrl: body.customWpUrl,
          customWpUser: body.customWpUser,
          customWpAppPassword: body.customWpAppPassword,
        });
        res.json({ ok: true, ...uploaded });
        return;
      }

      if (action === 'extract_short_video' || action === 'extract_youtube') {
        const url = String(body.videoUrl || body.youtubeUrl || body.sourceUrl || body.url || '').trim();
        if (!url) {
          res.status(400).json({ ok: false, error: 'Vui lòng dán đường dẫn video YouTube Shorts hoặc TikTok.' });
          return;
        }
        const vid = await fetchShortVideoContext(url, { extractFrames: true });
        const pickedUrl = vid.pickedFrameUrl || vid.bestThumbnailUrl;
        const orderedFrames =
          vid.videoFrames.length > 0
            ? [
                ...vid.videoFrames.filter((f) => f.url === pickedUrl),
                ...vid.videoFrames.filter((f) => f.url !== pickedUrl),
              ]
            : Array.from(new Set([vid.bestThumbnailUrl, vid.thumbnailUrl].filter(Boolean))).map((u) => ({
                url: u,
                alt: vid.title || (vid.platform === 'tiktok' ? 'TikTok Cover' : 'YouTube Shorts Cover'),
                label: 'Ảnh từ video',
                isInVideoFrame: false,
              }));
        const images = orderedFrames.map((frame, idx) => ({
          url: frame.url,
          alt: frame.alt || vid.title || (vid.platform === 'tiktok' ? 'TikTok Cover' : 'YouTube Shorts Cover'),
          label: frame.label,
          isInVideoFrame: frame.isInVideoFrame,
          isFeatured: idx === 0,
          isExternal: !frame.url.startsWith('data:'),
        }));
        // Strip internal raw download URL and MP4 buffer from client preview payload
        const { videoDownloadUrl: _omitDl, downloadedMp4: _omitBuf, ...safeVideoPreview } = vid;
        res.json({
          ok: true,
          video: safeVideoPreview,
          title: vid.title,
          authorName: vid.authorName,
          description: vid.description,
          featuredImageUrl: pickedUrl || images[0]?.url || '',
          videoFrames: vid.videoFrames,
          images,
        });
        return;
      }

      if (action === 'extract_source') {
        const url = String(body.sourceUrl || body.url || '').trim();
        if (!url) {
          res.status(400).json({ ok: false, error: 'Thiếu đường dẫn bài viết nguồn' });
          return;
        }
        if (isShortVideoUrl(url)) {
          const vid = await fetchShortVideoContext(url, { extractFrames: true });
          const pickedUrl = vid.pickedFrameUrl || vid.bestThumbnailUrl;
          const orderedFrames =
            vid.videoFrames.length > 0
              ? [
                  ...vid.videoFrames.filter((f) => f.url === pickedUrl),
                  ...vid.videoFrames.filter((f) => f.url !== pickedUrl),
                ]
              : Array.from(new Set([vid.bestThumbnailUrl, vid.thumbnailUrl].filter(Boolean))).map((u) => ({
                  url: u,
                  alt: vid.title || 'Short Video Cover',
                  label: 'Ảnh từ video',
                  isInVideoFrame: false,
                }));
          const images = orderedFrames.map((frame, idx) => ({
            url: frame.url,
            alt: frame.alt || vid.title || 'Short Video Cover',
            label: frame.label,
            isInVideoFrame: frame.isInVideoFrame,
            isFeatured: idx === 0,
            isExternal: !frame.url.startsWith('data:'),
          }));
          const { videoDownloadUrl: _omitDl, downloadedMp4: _omitBuf, ...safeVideoPreview } = vid;
          res.json({
            ok: true,
            isShortVideo: true,
            isYouTube: vid.platform === 'youtube',
            video: safeVideoPreview,
            title: vid.title,
            articleText: vid.description || vid.title,
            featuredImageUrl: pickedUrl || images[0]?.url || '',
            videoFrames: vid.videoFrames,
            images,
          });
          return;
        }
        const scraped = await scrapeWebArticleForSeoRewrite(url);
        res.json({
          ok: true,
          title: scraped.originalTitle || '',
          articleText: scraped.articleText || '',
          images: (scraped.images || []).map((im, idx) => ({
            url: im.url,
            alt: im.alt || scraped.originalTitle || 'Story image',
            isFeatured: idx === 0,
            isExternal: false,
          })),
        });
        return;
      }

      if (action === 'search_external_images') {
        const query = String(body.query || '').trim();
        const title = String(body.title || query).trim();
        const existingImgs = Array.isArray(body.existingImages) ? body.existingImages : [];
        const ctxProfile = analyzeArticleSubjectAndContext(
          title,
          String(body.articleText || query),
          query,
          existingImgs
        );
        const excludeKeys = new Set<string>(
          existingImgs.map((im: any) => String(im?.url || '').split('?')[0].toLowerCase()).filter(Boolean)
        );
        const safeLimit = Math.min(20, Math.max(1, Number(body.limit) || 6));
        const images = await searchExternalRelatedImages(
          ctxProfile?.combinedSearchQuery || query,
          safeLimit,
          excludeKeys,
          ctxProfile
        );
        res.json({
          ok: true,
          images: images.map((im) => ({
            url: im.url,
            alt: im.alt || title,
            isFeatured: false,
            isExternal: true,
            source: im.source,
          })),
        });
        return;
      }

      if (action === 'generate_title' || action === 'summarize_and_title') {
        const result = await generateStoryTitleWithAi({
          content: body.content ? String(body.content) : '',
          chapters: Array.isArray(body.chapters) ? body.chapters : undefined,
          topic: body.topic ? String(body.topic) : '',
          videoPlotSummary: body.videoPlotSummary ? String(body.videoPlotSummary) : '',
          videoTitle: body.videoTitle ? String(body.videoTitle) : '',
          currentTitle: body.currentTitle ? String(body.currentTitle) : '',
          language: body.language === 'vi' ? 'vi' : 'en',
          storyStyle: body.storyStyle || 'emotional_drama',
        });
        res.json(result);
        return;
      }

      if (action === 'ai_story' || action === 'ai_write') {
        const result = await generateStoryArticleWithAi({
          topic: String(body.topic || ''),
          sourceUrl: body.sourceUrl ? String(body.sourceUrl) : undefined,
          videoUrl: body.videoUrl ? String(body.videoUrl) : undefined,
          youtubeUrl: body.youtubeUrl ? String(body.youtubeUrl) : undefined,
          videoPlotSummary: body.videoPlotSummary ? String(body.videoPlotSummary) : undefined,
          mode: body.mode || 'from_idea',
          storyStyle: body.storyStyle || 'emotional_drama',
          storyPov: body.storyPov || 'third_person',
          chapterCount: body.chapterCount ? Number(body.chapterCount) : 5,
          batchStartChapter: body.batchStartChapter ? Number(body.batchStartChapter) : undefined,
          batchEndChapter: body.batchEndChapter ? Number(body.batchEndChapter) : undefined,
          previousStoryContext: body.previousStoryContext ? String(body.previousStoryContext) : undefined,
          existingChapterHeadings: Array.isArray(body.existingChapterHeadings)
            ? body.existingChapterHeadings.map(String)
            : undefined,
          sharedCoverImageUrl: body.sharedCoverImageUrl ? String(body.sharedCoverImageUrl) : undefined,
          existingSlug: body.existingSlug ? String(body.existingSlug) : undefined,
          language: body.language === 'vi' ? 'vi' : 'en',
          categoryName: body.categoryName ? String(body.categoryName) : undefined,
          keyword: body.keyword ? String(body.keyword) : undefined,
          existingTitle: body.existingTitle ? String(body.existingTitle) : undefined,
          avoidTitle: body.avoidTitle ? String(body.avoidTitle) : undefined,
          existingContent: body.existingContent ? String(body.existingContent) : undefined,
          existingImages: Array.isArray(body.existingImages) ? body.existingImages : undefined,
        });
        res.json(result);
        return;
      }

      if (action === 'publish_chapter') {
        const postType = body.postType === 'posts' ? 'posts' : 'np_story';
        if (postType === 'posts') {
          const publishedPost = await publishStoryToMoviesHd4k({
            postId: body.chapterPostId ? Number(body.chapterPostId) : undefined,
            postType: 'posts',
            title: String(body.chapterHeading || body.storyTitle || ''),
            content: String(body.contentHtml || ''),
            excerpt: body.excerpt ? String(body.excerpt) : '',
            slug: body.slug ? String(body.slug) : undefined,
            status: body.status || 'publish',
            categories: Array.isArray(body.categories) ? body.categories.map(Number) : [12],
            tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
            employeeCode: body.employeeCode ? String(body.employeeCode) : undefined,
            featuredMediaId: body.featuredMediaId ? Number(body.featuredMediaId) : undefined,
          });
          res.json({
            ok: true,
            chapterNumber: Number(body.chapterNumber || 2),
            postId: publishedPost.postId,
            title: String(body.chapterHeading || ''),
            link: publishedPost.link,
            trackingLink: publishedPost.trackingLink,
            status: publishedPost.status,
          });
          return;
        }
        const chapterRes = await publishLinkedNpChapterOnMoviesHd4k({
          chapterPostId: body.chapterPostId ? Number(body.chapterPostId) : undefined,
          storyId: Number(body.storyId),
          chapterNumber: Number(body.chapterNumber || 2),
          storyTitle: String(body.storyTitle || ''),
          chapterHeading: String(body.chapterHeading || ''),
          language: body.language === 'vi' ? 'vi' : 'en',
          slug: body.slug ? String(body.slug) : undefined,
          contentHtml: String(body.contentHtml || ''),
          excerpt: body.excerpt ? String(body.excerpt) : undefined,
          status: body.status || 'publish',
          featuredMediaId: body.featuredMediaId ? Number(body.featuredMediaId) : undefined,
          featuredImageUrl: body.featuredImageUrl ? String(body.featuredImageUrl) : undefined,
          employeeCode: body.employeeCode ? String(body.employeeCode) : undefined,
        });
        res.json(chapterRes);
        return;
      }

      if (action === 'link_chapters') {
        const linked = await linkChaptersContentOnMoviesHd4k({
          postType: body.postType === 'posts' ? 'posts' : 'np_story',
          language: body.language === 'vi' ? 'vi' : 'en',
          featuredMediaId: body.featuredMediaId ? Number(body.featuredMediaId) : undefined,
          chapters: Array.isArray(body.chapters) ? body.chapters : [],
          allChapters: Array.isArray(body.allChapters) ? body.allChapters : undefined,
        });
        res.json(linked);
        return;
      }

      if (action === 'get_story_chapters') {
        const result = await fetchLinkedChaptersForStory({
          storyId: Number(body.storyId || 0),
          storyLink: body.storyLink ? String(body.storyLink) : undefined,
        });
        res.json(result);
        return;
      }

      if (action !== 'publish') {
        res.status(400).json({ ok: false, error: `Action không hợp lệ: "${action}"` });
        return;
      }

      const published = await publishStoryToMoviesHd4k({
        postId: body.postId ? Number(body.postId) : undefined,
        postType: body.postType === 'posts' ? 'posts' : 'np_story',
        title: String(body.title || ''),
        content: String(body.content || ''),
        excerpt: body.excerpt ? String(body.excerpt) : '',
        slug: body.slug ? String(body.slug) : undefined,
        status: body.status || 'publish',
        categories: Array.isArray(body.categories) ? body.categories.map(Number) : undefined,
        genres: Array.isArray(body.genres) ? body.genres.map(Number) : undefined,
        tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
        employeeCode: body.employeeCode ? String(body.employeeCode) : undefined,
        featuredMediaId: body.featuredMediaId ? Number(body.featuredMediaId) : undefined,
        featuredImageBase64: body.featuredImageBase64 ? String(body.featuredImageBase64) : undefined,
        featuredImageUrl: body.featuredImageUrl ? String(body.featuredImageUrl) : undefined,
        featuredImageAlt: body.featuredImageAlt ? String(body.featuredImageAlt) : undefined,
        targetMode: body.targetMode || 'default_wp',
        customWpUrl: body.customWpUrl,
        customWpUser: body.customWpUser,
        customWpAppPassword: body.customWpAppPassword,
        webhookUrl: body.webhookUrl,
        webhookSecret: body.webhookSecret,
      });
      res.json(published);
    } catch (error: any) {
      const statusCode =
        typeof error?.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 600
          ? error.statusCode
          : 500;
      if (statusCode >= 500) {
        console.error('[/api/movieshd4k-publish POST] Error:', error);
      }
      res.status(statusCode).json({
        ok: false,
        error: error?.message || 'Lỗi khi xử lý truyện trên movieshd4k.com',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
  server.on('error', (err) => {
    console.error('[server] HTTP server error:', err);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason);
});

startServer().catch((err) => {
  console.error('[server] Failed to start:', err);
  process.exit(1);
});
