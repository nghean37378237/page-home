import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  AppUser,
  UserAccount,
  DEFAULT_WP_EMPLOYEE_OPTIONS,
  resolveAccountWpEmployeeCode,
} from '../types';
import {
  Globe,
  Send,
  FileText,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Tag,
  FolderOpen,
  Search,
  Edit3,
  Eye,
  Code,
  Sparkles,
  Upload,
  Link2,
  List,
  Bold,
  Italic,
  Heading2,
  Heading3,
  Quote,
  Settings,
  Webhook,
  UserCheck,
  Clock,
  Plus,
  Trash2,
  X,
  BarChart3,
  Camera,
} from 'lucide-react';

interface WpCategoryItem {
  id: number;
  name: string;
  slug: string;
  count: number;
}

interface WpRemotePostItem {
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

interface RelatedYouTubeVideo {
  videoId: string;
  title: string;
  watchUrl: string;
  embedUrl: string;
  thumbnailUrl: string;
  channelTitle?: string;
  duration?: string;
}

interface CustomTargetConfig {
  targetMode: 'default_wp' | 'yieldstudio_api' | 'custom_wp' | 'webhook';
  yieldStudioDomainId?: number;
  customWpUrl: string;
  customWpLoginUrl?: string;
  customWpUser: string;
  customWpAppPassword: string;
  webhookUrl: string;
  webhookSecret: string;
}

interface YieldStudioDomainOption {
  id: number;
  domain: string;
  status: string;
  label: string;
}

interface WebPublishStudioTabProps {
  currentUser: AppUser;
  accounts?: UserAccount[];
  onNavigateToTab?: (tab: string) => void;
}

const LOCAL_DRAFTS_KEY = 'webpublish_studio_local_drafts_v1';
const LOCAL_TARGET_CONFIG_KEY = 'webpublish_studio_target_cfg_v1';
const LOCAL_MANUAL_CATALOGS_KEY = 'webpublish_studio_manual_catalogs_v1';

function getNormalizedSiteOrigin(rawUrl?: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return 'default';
  try {
    const withProto = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    return new URL(withProto).origin.toLowerCase();
  } catch {
    return clean.toLowerCase();
  }
}

function loadSavedManualCatalogs(siteOriginKey: string): WpCategoryItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_MANUAL_CATALOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = parsed?.[siteOriginKey];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

interface LocalArticleDraft {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string;
  focusKeyword: string;
  tags: string;
  categories: number[];
  featuredImageUrl: string;
  employeeCode: string;
  updatedAt: string;
}

function slugifyText(input: string): string {
  return input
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

export const WebPublishStudioTab: React.FC<WebPublishStudioTabProps> = ({
  currentUser,
  accounts = [],
  onNavigateToTab,
}) => {
  const isAdmin = currentUser.role === 'admin';

  // Xác định Mã nhân viên mặc định của người đang đăng nhập
  const viewerMatchedAccount = useMemo(() => {
    const cleanName = (currentUser.name || '').trim().toLowerCase();
    const cleanEmail = (currentUser.email || '').trim().toLowerCase();
    return accounts.find(
      (a) =>
        a.id === currentUser.id ||
        a.username.trim().toLowerCase() === cleanName ||
        (cleanEmail && (a.email || '').trim().toLowerCase() === cleanEmail)
    );
  }, [accounts, currentUser]);

  const defaultEmployeeCode = useMemo(() => {
    return (
      resolveAccountWpEmployeeCode(
        viewerMatchedAccount || {
          username: currentUser.name,
          email: currentUser.email,
          role: currentUser.role,
          wpEmployeeCode: currentUser.wpEmployeeCode,
        },
        currentUser.name
      ) || (isAdmin ? 'A0006' : 'H2000')
    );
  }, [viewerMatchedAccount, currentUser, isAdmin]);

  // Sub-tab: 'editor' | 'posts' | 'settings'
  const [activeSubTab, setActiveSubTab] = useState<'editor' | 'posts' | 'settings'>('editor');
  // Bộ lọc menu quy trình khoa học trong trình soạn thảo
  const [editorSectionFilter, setEditorSectionFilter] = useState<
    'all' | 'step1_ai' | 'step2_content' | 'step3_seo'
  >('all');

  const handleSendLinkToImageStudio = useCallback(
    (articleUrl: string) => {
      const clean = (articleUrl || '').trim();
      if (clean) {
        try {
          localStorage.setItem('celeb24h_pending_collage_url', clean);
        } catch {}
      }
      if (onNavigateToTab) {
        onNavigateToTab('image_studio');
      }
    },
    [onNavigateToTab]
  );

  // Dữ liệu từ WordPress celeb24h.com
  const [siteUrl, setSiteUrl] = useState('https://celeb24h.com');
  const [categories, setCategories] = useState<WpCategoryItem[]>([
    { id: 2, name: 'Showbiz', slug: 'showbiz', count: 233 },
    { id: 3, name: 'Story', slug: 'story', count: 69 },
    { id: 4, name: 'Film', slug: 'film', count: 34 },
    { id: 10, name: 'New', slug: 'news', count: 1 },
  ]);
  const [remotePosts, setRemotePosts] = useState<WpRemotePostItem[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);

  // State trình soạn thảo bài viết
  const [editingPostId, setEditingPostId] = useState<number | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [autoSlug, setAutoSlug] = useState(true);
  const [content, setContent] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [focusKeyword, setFocusKeyword] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<number[]>([2]); // Mặc định Showbiz
  const [selectedEmployeeCode, setSelectedEmployeeCode] = useState<string>(defaultEmployeeCode);
  const [publishStatus, setPublishStatus] = useState<'publish' | 'draft'>('publish');

  // Ảnh đại diện (Featured Image)
  const [featuredMediaId, setFeaturedMediaId] = useState<number>(0);
  const [featuredImageUrl, setFeaturedImageUrl] = useState<string>('');
  const [featuredImageBase64, setFeaturedImageBase64] = useState<string>('');
  const [featuredImageAlt, setFeaturedImageAlt] = useState<string>('');
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // Chế độ hiển thị khung soạn thảo: 'preview' (Xem Trực Quan Có Ảnh & Video) | 'split' (Soạn Thảo + Xem Ảnh Song Song) | 'visual' (Mã HTML / Văn Bản)
  const [editorViewMode, setEditorViewMode] = useState<'visual' | 'preview' | 'split'>('preview');

  // Trợ lý viết bài chuẩn SEO (3 Chức năng chính: Từ link web bất kỳ | Từ đoạn nội dung | Update link cũ celeb24h.com bù phần còn thiếu)
  const [aiMode, setAiMode] = useState<'from_text' | 'from_url' | 'update_celeb24h'>('from_url');
  const [aiTopic, setAiTopic] = useState('');
  const [aiSourceUrl, setAiSourceUrl] = useState('');
  const [aiLanguage, setAiLanguage] = useState<'en' | 'vi'>('en');
  const [aiLoading, setAiLoading] = useState(false);

  // State riêng cho mục: Update Link Cũ celeb24h.com (Kiểm tra & Bổ sung những phần còn thiếu)
  const [oldCeleb24hLinksInput, setOldCeleb24hLinksInput] = useState('');
  const [oldCeleb24hRefSourceUrl, setOldCeleb24hRefSourceUrl] = useState('');
  const [oldCeleb24hOptions, setOldCeleb24hOptions] = useState({
    expandContent: true,
    addHeadingsH2: true,
    setFeaturedImage: true,
    addMissingImages: true,
    addYoutubeVideos: true,
    addExcerptAndTags: true,
  });
  const [inspectingOldCeleb24h, setInspectingOldCeleb24h] = useState(false);
  const [updatingOldCeleb24h, setUpdatingOldCeleb24h] = useState(false);
  const [oldCeleb24hReports, setOldCeleb24hReports] = useState<
    {
      postId: number;
      title: string;
      slug: string;
      link: string;
      trackingLink: string;
      status: string;
      employeeCode: string;
      mode: 'inspect_only' | 'updated_old_post';
      oldWordCount: number;
      newWordCount?: number;
      oldParagraphCount: number;
      newParagraphCount?: number;
      oldH2Count: number;
      newH2Count?: number;
      oldInlineImageCount: number;
      newInlineImageCount?: number;
      oldYoutubeCount: number;
      newYoutubeCount?: number;
      hasFeaturedImage: boolean;
      hasExcerpt: boolean;
      hasTags: boolean;
      totalMissingCount: number;
      missingChecks: {
        key: string;
        label: string;
        isMissing: boolean;
        currentStatus: string;
        actionToTake: string;
      }[];
      supplementedItems: string[];
    }[]
  >([]);

  const [extractedWebImages, setExtractedWebImages] = useState<
    { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[]
  >([]);
  const [pendingExternalImages, setPendingExternalImages] = useState<
    { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[]
  >([]);
  const [rejectedExternalUrls, setRejectedExternalUrls] = useState<string[]>([]);
  const [attachedYoutubeVideos, setAttachedYoutubeVideos] = useState<
    { videoId: string; title: string; watchUrl: string; embedUrl: string; thumbnailUrl: string }[]
  >([]);
  const [rejectedYoutubeIds, setRejectedYoutubeIds] = useState<string[]>([]);
  const [aiArticleStats, setAiArticleStats] = useState<{
    wordCount: number;
    paragraphCount: number;
    originalImageCount: number;
    externalImageCount: number;
  } | null>(null);
  const [customYtQuery, setCustomYtQuery] = useState('');
  const [customExtImageQuery, setCustomExtImageQuery] = useState('');
  const [extQueryUserEdited, setExtQueryUserEdited] = useState(false);
  const [searchingYt, setSearchingYt] = useState(false);
  const [searchingExtImages, setSearchingExtImages] = useState(false);
  const [extImageNotice, setExtImageNotice] = useState<string | null>(null);
  const [detectedExtActors, setDetectedExtActors] = useState<{
    actors: string[];
    projectOrMovie?: string;
  } | null>(null);
  const [connectionNotice, setConnectionNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [showSiteAuthBox, setShowSiteAuthBox] = useState(false);
  const [yieldStudioApiConfigured, setYieldStudioApiConfigured] = useState<boolean | null>(null);
  const [yieldStudioDomains, setYieldStudioDomains] = useState<YieldStudioDomainOption[]>([]);
  const [yieldStudioTokenMeta, setYieldStudioTokenMeta] = useState<{
    tokenName?: string;
    scope?: string;
  } | null>(null);
  const [showManualCatalogBox, setShowManualCatalogBox] = useState(false);
  const [manualCatalogText, setManualCatalogText] = useState('');
  const [referenceFacePreview, setReferenceFacePreview] = useState<{
    previewUrl: string;
    imageBase64?: string;
    imageUrl?: string;
    primaryPerson?: string;
    faceDescription?: string;
    confidence?: 'high' | 'medium' | 'low';
  } | null>(null);
  const faceSearchFileInputRef = useRef<HTMLInputElement | null>(null);

  // Trạng thái đang đẩy bài & kết quả trả về
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<{
    id: number;
    title: string;
    link: string;
    trackingLink: string;
    status: string;
    employeeCode: string;
    wasDuplicateUpdated?: boolean;
    duplicateMatchReason?: string;
    oldWordCount?: number;
    newWordCount?: number;
  } | null>(null);
  const [checkingDuplicate, setCheckingDuplicate] = useState(false);
  const [duplicateCheckStatus, setDuplicateCheckStatus] = useState<{
    checked: boolean;
    duplicateFound: boolean;
    message: string;
    post?: {
      id: number;
      title: string;
      slug: string;
      link: string;
      oldWordCount?: number;
      matchReason: string;
      employeeCode?: string;
    } | null;
  } | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Bộ lọc danh sách bài viết trên web
  const [postSearch, setPostSearch] = useState('');
  const [postFilterEmployee, setPostFilterEmployee] = useState<string>('ALL');
  const [postFilterCategory, setPostFilterCategory] = useState<number | 'ALL'>('ALL');

  // Bản nháp lưu trên trình duyệt
  const [localDrafts, setLocalDrafts] = useState<LocalArticleDraft[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_DRAFTS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Cấu hình đích đẩy bài (Mặc định celeb24h.com, hoặc Custom WP / Webhook)
  const [targetConfig, setTargetConfig] = useState<CustomTargetConfig>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_TARGET_CONFIG_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {
      targetMode: 'default_wp',
      customWpUrl: '',
      customWpLoginUrl: '',
      customWpUser: '',
      customWpAppPassword: '',
      webhookUrl: '',
      webhookSecret: '',
    };
  });

  const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const featuredFileInputRef = useRef<HTMLInputElement | null>(null);
  const inlineImageInputRef = useRef<HTMLInputElement | null>(null);

  // Đồng bộ mã nhân viên khi user đổi tài khoản
  useEffect(() => {
    setSelectedEmployeeCode(defaultEmployeeCode);
  }, [defaultEmployeeCode]);

  // Tự động tạo slug khi gõ tiêu đề
  useEffect(() => {
    if (autoSlug && title.trim() && !editingPostId) {
      setSlug(slugifyText(title));
    }
  }, [title, autoSlug, editingPostId]);

  const safeParseApiJson = async (res: Response): Promise<any> => {
    const rawText = await res.text();
    if (!rawText) return { ok: false, error: 'Máy chủ phản hồi rỗng' };
    try {
      return JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        error: `Máy chủ đang bận hoặc quá thời gian phản hồi (${res.status})`,
        rawText,
      };
    }
  };

  // Hàm phân bổ và gắn toàn bộ danh sách ảnh xen kẽ đều vào giữa các đoạn văn trong bài viết HTML
  const distributeAndAttachImagesToHtml = (
    rawHtml: string,
    imgs: { url: string; alt?: string; isFeatured?: boolean; isExternal?: boolean }[],
    articleTitle: string
  ): string => {
    if (!imgs || imgs.length === 0) return rawHtml;
    const isVi = aiLanguage === 'vi';
    const figureBlocks = imgs.map((img) => {
      const altText = String(img.alt || articleTitle || 'Story Image').replace(/"/g, '&quot;');
      const sourceBadge = img.isExternal
        ? isVi
          ? 'Ảnh tư liệu mở rộng'
          : 'Editorial Visual Highlight'
        : isVi
        ? 'Hình ảnh trong bài'
        : 'Featured Story Moment';
      return `<figure class="wp-block-image size-large" style="margin: 26px 0; text-align: center;">
  <img src="${img.url}" alt="${altText}" referrerpolicy="no-referrer" style="width: 100%; max-width: 840px; height: auto; border-radius: 12px; margin: 0 auto; display: block;" />
  <figcaption style="font-size: 13px; color: #64748b; margin-top: 8px; font-style: italic;">${altText} (${sourceBadge})</figcaption>
</figure>`;
    });

    // Xóa các thẻ figure/img cũ nếu người dùng bấm "Gắn lại bộ ảnh vào bài" để tránh nhân đôi
    const cleanedHtml = rawHtml
      .replace(/<figure\b[^>]*class=["'][^"']*wp-block-image[^"']*["'][^>]*>[\s\S]*?<\/figure>/gi, '')
      .trim();

    const pParts = cleanedHtml.split(/(<\/p>\s*(?:<br\s*\/?>)?)/i);
    if (pParts.length < 3) {
      return `${figureBlocks[0]}\n\n${cleanedHtml}\n\n${figureBlocks.slice(1).join('\n\n')}`;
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
  };

  const cleanClientScrapedTitle = (rawTitle: string, sourceUrl?: string): string => {
    let cleaned = String(rawTitle || '')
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

    return cleaned;
  };

  // Bộ hút nội dung & ảnh vượt tường lửa / chống copy trực tiếp từ trình duyệt qua Jina Cloud Headless Browser (CORS *)
  const extractViaJinaReaderClient = async (rawTargetUrl: string): Promise<{
    title: string;
    excerpt: string;
    articleText: string;
    images: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[];
  } | null> => {
    try {
      let cleanTarget = rawTargetUrl.trim();
      try {
        const u = new URL(cleanTarget);
        ['fbclid', 'gclid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', '_ga'].forEach(
          (k) => u.searchParams.delete(k)
        );
        cleanTarget = u.href;
      } catch {}

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(`https://r.jina.ai/${cleanTarget}`, {
        headers: {
          Accept: 'application/json',
          'X-With-Images-Summary': 'true',
          'X-No-Cache': 'true',
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (!res.ok) return null;
      const json: any = await res.json().catch(() => null);
      const jData = json?.data;
      if (!jData) return null;

      const titleText = cleanClientScrapedTitle(String(jData.title || ''), cleanTarget);
      const excerptText = String(jData.description || '').trim();
      const foundImgs: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[] = [];
      const seenKeys = new Set<string>();

      const isClientAdOrJunkImage = (rawUrl: string, altTxt = '', tagHtml = ''): boolean => {
        const lower = String(rawUrl || '').toLowerCase().trim();
        if (
          !lower ||
          lower.startsWith('data:') ||
          lower.startsWith('blob:') ||
          lower.endsWith('.svg') ||
          lower.endsWith('.gif') ||
          lower.endsWith('.ico') ||
          lower.includes('.svg?') ||
          lower.includes('.gif?') ||
          lower.includes('.ico?') ||
          lower.includes('gravatar.com') ||
          lower.includes('/plugins/') ||
          lower.includes('/themes/') ||
          lower.includes('avatar') ||
          lower.includes('logo') ||
          lower.includes('favicon') ||
          lower.includes('emoji') ||
          lower.includes('smilies') ||
          lower.includes('icon') ||
          lower.includes('badge') ||
          lower.includes('button') ||
          lower.includes('pixel') ||
          lower.includes('analytics') ||
          lower.includes('doubleclick') ||
          lower.includes('googlesyndication') ||
          lower.includes('googleadservices') ||
          lower.includes('adservice') ||
          lower.includes('mgid.com') ||
          lower.includes('avplayer.com') ||
          lower.includes('taboola') ||
          lower.includes('outbrain') ||
          lower.includes('revcontent') ||
          lower.includes('adskeeper') ||
          lower.includes('adblade') ||
          lower.includes('zergnet') ||
          lower.includes('criteo') ||
          lower.includes('adnxs') ||
          lower.includes('rubiconproject') ||
          lower.includes('pubmatic') ||
          lower.includes('openx') ||
          lower.includes('amazon-adsystem') ||
          lower.includes('media.net') ||
          lower.includes('propellerads') ||
          lower.includes('popads') ||
          lower.includes('adsterra') ||
          lower.includes('mediavine') ||
          lower.includes('adthrive') ||
          lower.includes('ezoic') ||
          lower.includes('connatix') ||
          lower.includes('primis') ||
          lower.includes('teads') ||
          lower.includes('1x1') ||
          lower.includes('spacer') ||
          lower.includes('blank.') ||
          lower.includes('placeholder') ||
          lower.includes('loading.') ||
          lower.includes('spinner') ||
          lower.includes('adbanner') ||
          lower.includes('ad-banner') ||
          lower.includes('ad_banner') ||
          lower.includes('adsense') ||
          lower.includes('adsbygoogle') ||
          lower.includes('sponsored') ||
          lower.includes('affiliate')
        ) {
          return true;
        }
        if (
          /(\/|^)(ads?|adv|advert|advertisement|banners?|sponsors?|sponsored|promo|promotions?|affiliates?|popups?|cta|dfp|adserver|adunit|adslot)(\/|-|_|\.|\?|$)/i.test(
            lower
          )
        ) {
          return true;
        }
        const adDims = new Set([
          '728x90', '970x90', '970x250', '468x60', '320x50', '320x100',
          '300x50', '300x100', '300x250', '336x280', '160x600', '120x600',
          '120x240', '300x600', '250x250', '200x200', '180x150', '125x125',
          '88x31', '120x90', '120x60', '234x60', '240x400', '300x1050',
        ]);
        const dimMatches = [
          ...lower.matchAll(/[_-](\d{2,4})x(\d{2,4})(?=\.(jpg|jpeg|png|webp|avif)|[_-]|$)/gi),
        ];
        for (const dm of dimMatches) {
          const w = Number(dm[1]);
          const h = Number(dm[2]);
          if (adDims.has(`${w}x${h}`)) return true;
          if (w > 0 && h > 0) {
            if (w < 180 || h < 140 || w * h < 32000) return true;
            if (w >= 300 && h <= 120 && w / h >= 3.2) return true;
            if (h >= 400 && w <= 200 && h / w >= 2.4) return true;
          }
        }
        if (altTxt) {
          const lowerAlt = altTxt.toLowerCase().trim();
          if (
            /^(advertisement|sponsored|promoted|ad|ads|banner|quảng cáo|tài trợ)$/i.test(lowerAlt) ||
            /\b(advertisement|sponsored content|promoted link|ad banner|quảng cáo)\b/i.test(lowerAlt)
          ) {
            return true;
          }
        }
        if (tagHtml) {
          const lowerTag = tagHtml.toLowerCase();
          if (
            /\b(class|id|data-ad|data-widget)=["'][^"']*(ad-|ads-|advert|banner|sponsor|promo|affiliate|mgid|taboola|outbrain|revcontent|adsbygoogle|code-block|ai-insert|quads|advads|adrotate|widget|sidebar|related-post)/i.test(
              lowerTag
            )
          ) {
            return true;
          }
        }
        return false;
      };

      const pushImg = (rawU: string, altTxt: string) => {
        let u = String(rawU || '').trim();
        if (!u || !/^https?:\/\//i.test(u)) return;
        if (isClientAdOrJunkImage(u, altTxt)) return;
        if (u.includes('/wp-content/uploads/')) {
          u = u.replace(
            /-(?:150x\d+|2\d\dx\d+|3\d\dx\d+|4\d\dx\d+|5\d\dx\d+|6\d\dx\d+|768x\d+)(?=\.(jpg|jpeg|png|webp|avif)(\?|$))/i,
            ''
          );
        }
        if (isClientAdOrJunkImage(u, altTxt)) return;
        const key = u.split('?')[0].toLowerCase();
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        foundImgs.push({
          url: u,
          alt: altTxt && !/^Image\s*\d+/i.test(altTxt) ? altTxt : titleText || `Photo ${foundImgs.length + 1}`,
          isFeatured: foundImgs.length === 0,
          isExternal: false,
        });
      };

      let mdContent = String(jData.content || '');
      const footerCutoff = mdContent.search(
        /\n(?:#{1,4}\s*)?(?:Leave a Reply|Leave a Comment|Related Posts|Related Articles|You May Also Like|More From|Recent Posts|Popular Posts|Trending Now|Sponsored Content|Promoted Links|Around the Web)\b/i
      );
      if (footerCutoff !== -1) {
        mdContent = mdContent.slice(0, footerCutoff);
      }

      // Loại bỏ ảnh nằm trong link quảng cáo / bài liên quan [![alt](img)](link)
      const cleanedMdForImgs = mdContent.replace(
        /\[!\[([^\]]*)\]\((https?:\/\/[^)\s"']+)\)\]\((https?:\/\/[^)\s"']+)\)/gi,
        (full, _alt, _imgUrl, linkUrl) => {
          if (
            /\.(jpg|jpeg|png|webp|avif)(\?.*)?$/i.test(linkUrl) ||
            /\/wp-content\/uploads\//i.test(linkUrl)
          ) {
            return full;
          }
          return '';
        }
      );

      const mdImgRe = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
      let mim: RegExpExecArray | null;
      while ((mim = mdImgRe.exec(cleanedMdForImgs)) !== null) {
        pushImg(mim[2], mim[1]);
      }

      // Chỉ xét jData.images nếu trong thân bài chưa tìm được ảnh nào (ví dụ site biến ảnh thành blob:)
      if (foundImgs.length === 0 && jData.images && typeof jData.images === 'object') {
        let articleHost = '';
        try {
          articleHost = new URL(cleanTarget).hostname.replace(/^www\./i, '').toLowerCase();
        } catch {}
        for (const [k, v] of Object.entries(jData.images)) {
          const u = String(v || '').trim();
          if (!/^https?:\/\//i.test(u)) continue;
          if (articleHost) {
            try {
              const imgHost = new URL(u).hostname.replace(/^www\./i, '').toLowerCase();
              const isSameSiteOrCdn =
                imgHost === articleHost ||
                imgHost.endsWith(`.${articleHost}`) ||
                /wp\.com|cloudinary|imgix|akamaized|cloudfront|fbcdn|twimg|pinimg|imgur/i.test(
                  imgHost
                );
              if (!isSameSiteOrCdn) continue;
            } catch {
              continue;
            }
          }
          pushImg(u, String(k || ''));
        }
      }

      const paras: string[] = [];
      for (const rawLine of mdContent.split(/\n+/)) {
        let line = rawLine
          .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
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
        if (!paras.includes(line)) paras.push(line);
      }

      return {
        title: titleText,
        excerpt: excerptText,
        articleText: paras.join('\n\n'),
        images: foundImgs,
      };
    } catch {
      return null;
    }
  };

  // Tách khối văn bản thành từng đoạn văn chuẩn SEO 40 đến 50 từ xuống dòng rõ ràng, trọn vẹn câu
  const splitClientTextInto40To50WordParagraphs = (text: string): string[] => {
    const cleaned = String(text || '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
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

    const out: string[] = [];
    let currentWords: string[] = [];
    for (const sent of normalizedSentences) {
      const sentWords = sent.split(/\s+/).filter(Boolean);
      if (currentWords.length === 0) {
        currentWords.push(...sentWords);
        if (currentWords.length >= 40) {
          out.push(currentWords.join(' '));
          currentWords = [];
        }
        continue;
      }
      if (currentWords.length + sentWords.length <= 56) {
        currentWords.push(...sentWords);
        if (currentWords.length >= 38) {
          out.push(currentWords.join(' '));
          currentWords = [];
        }
      } else {
        out.push(currentWords.join(' '));
        currentWords = [...sentWords];
        if (currentWords.length >= 40) {
          out.push(currentWords.join(' '));
          currentWords = [];
        }
      }
    }
    if (currentWords.length > 0) {
      if (currentWords.length < 22 && out.length > 0) {
        out[out.length - 1] = `${out[out.length - 1]} ${currentWords.join(' ')}`;
      } else {
        out.push(currentWords.join(' '));
      }
    }
    return out;
  };

  // Bộ khởi tạo dự phòng trực tiếp trên trình duyệt: đọc trực tiếp nội dung đoạn văn (articleText / content) và ảnh minh họa để mở rộng sát 100% nội dung gốc, chia đoạn 40-50 từ xuống dòng
  const buildClientFallbackSeoArticle = async (
    activeMode: 'from_text' | 'from_url',
    rawInput: string,
    lang: 'en' | 'vi'
  ) => {
    let extractedTitle = title.trim();
    let extractedBodyText =
      activeMode === 'from_text'
        ? [aiTopic.trim(), content.trim()].filter(Boolean).join('\n\n') || rawInput
        : '';
    let extractedExcerpt = excerpt.trim();
    let origImgs: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[] =
      extractedWebImages.filter((im) => !im.isExternal);
    let extImgs: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[] =
      extractedWebImages.filter((im) => im.isExternal);

    const urlMatch = rawInput.match(/https?:\/\/[^\s"'<>]+/i);
    const targetUrl = activeMode === 'from_url' ? rawInput : urlMatch ? urlMatch[0] : '';

    if (targetUrl) {
      try {
        const imgRes = await fetch('/api/extract-web-images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl }),
        });
        const imgData = await safeParseApiJson(imgRes);
        if (imgRes.ok && imgData.ok) {
          if (imgData.title) extractedTitle = String(imgData.title).trim();
          if (imgData.excerpt) extractedExcerpt = String(imgData.excerpt).trim();
          if (imgData.articleText) extractedBodyText = String(imgData.articleText).trim();
          if (Array.isArray(imgData.images) && imgData.images.length > 0) {
            origImgs = imgData.images.map((im: any, idx: number) => ({
              url: String(im.url || im.dataUrl || ''),
              alt: String(im.alt || imgData.title || `Photo ${idx + 1}`),
              isFeatured: idx === 0,
              isExternal: false,
            }));
          }
        }
      } catch {
        // ignore
      }

      // Nếu server chưa lấy được ảnh hoặc nội dung từ site chống copy, gọi trực tiếp Jina Cloud Headless Browser từ trình duyệt!
      if (origImgs.length === 0 || !extractedBodyText || extractedBodyText.length < 60) {
        const jinaData = await extractViaJinaReaderClient(targetUrl);
        if (jinaData) {
          if (!extractedTitle && jinaData.title) extractedTitle = jinaData.title;
          if (!extractedExcerpt && jinaData.excerpt) extractedExcerpt = jinaData.excerpt;
          if ((!extractedBodyText || extractedBodyText.length < 60) && jinaData.articleText) {
            extractedBodyText = jinaData.articleText;
          }
          if (origImgs.length === 0 && jinaData.images.length > 0) {
            origImgs = jinaData.images;
          }
        }
      }
    }

    const finalTitle = cleanClientScrapedTitle(
      extractedTitle ||
        rawInput.split('\n')[0]?.trim().slice(0, 95) ||
        'Exclusive Feature Story & In-Depth Analysis',
      targetUrl
    );

    // Trích xuất các đoạn văn sạch từ HTML hoặc văn bản thuần (tuyệt đối không dùng tiêu đề câu hỏi tò mò làm đoạn văn)
    const cleanHtmlText = String(extractedBodyText || extractedExcerpt || '')
      .replace(/<figure[\s\S]*?<\/figure>/gi, '\n')
      .replace(/<\/(p|h2|h3|blockquote|li|div)>/gi, '\n')
      .replace(/<[^>]*>/g, ' ');
    const bodyParagraphs = cleanHtmlText
      .split(/\n+/)
      .map((p) =>
        p
          .replace(/\s*(?:What|Who|Which) is your (?:absolute )?favorite[\s\S]*$/i, '')
          .replace(/\s*Let['’]s (?:swap|talk)[\s\S]*$/i, '')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter((p) => p.length >= 25 && p !== finalTitle);

    const stopWords = new Set([
      'There', 'The', 'This', 'That', 'These', 'Those', 'When', 'While', 'Where',
      'What', 'Who', 'Why', 'How', 'Proving', 'Looking', 'Taking', 'Channeling',
      'Addressing', 'Stepping', 'Enjoying', 'Sharing', 'Showing', 'Making',
      'Hollywood', 'Caribbean', 'Barbados', 'London', 'West', 'North', 'South',
      'East', 'United', 'States', 'America', 'British', 'English', 'American',
      'Anyone', 'But', 'You', 'Star', 'Legend', 'Beauty', 'Model', 'Actress', 'Actor',
      'Supermodel', 'Partner', 'Husband', 'Wife', 'Boyfriend', 'Girlfriend', 'Candid',
      'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
      'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
      'September', 'October', 'November', 'December', 'Photo', 'Video', 'Instagram',
      'Notting', 'Hill', 'Saint', 'Tropez', 'French', 'Riviera', 'Sandy', 'Lane',
      'Beverly', 'Hills', 'Santa', 'Monica', 'Malibu', 'Miami', 'Beach'
    ]);

    const nameCounts = new Map<string, number>();
    const imgAltJoined = origImgs
      .map((im) => im.alt || '')
      .filter((a) => a && a !== finalTitle)
      .join(' ');
    const fullBodySample = `${bodyParagraphs.join(' ')} ${imgAltJoined}`.trim();
    const nameRegex = /\b([A-Z][a-z]{2,15}(?:\s+[A-Z][a-z]{2,15}){1,2})\b/g;
    let nm: RegExpExecArray | null;
    while ((nm = nameRegex.exec(fullBodySample)) !== null) {
      const cand = nm[1].trim();
      const words = cand.split(/\s+/);
      if (words.some((w) => stopWords.has(w))) continue;
      nameCounts.set(cand, (nameCounts.get(cand) || 0) + 3);
    }
    const sortedNames = Array.from(nameCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);

    const primaryPerson = focusKeyword.trim() || sortedNames[0] || '';
    const secondaryPerson = sortedNames[1] || '';
    const subjectDisplay =
      primaryPerson && secondaryPerson && !primaryPerson.includes(secondaryPerson)
        ? `${primaryPerson} and ${secondaryPerson}`
        : primaryPerson || 'the featured star';

    // Chỉ giữ ảnh bài gốc hiện trong khay chờ người dùng ấn gắn vào bài (không tự động lấy ảnh ngoài khi chưa ấn)
    const extractedImgs = [...origImgs];
    const isVi = lang === 'vi';

    const rawSentences = bodyParagraphs
      .join(' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 25);

    const factBlocks: string[] = [];
    if (rawSentences.length > 0) {
      for (let i = 0; i < 15; i++) {
        const s1 = rawSentences[i % rawSentences.length];
        const s2 =
          rawSentences.length > 1
            ? rawSentences[(i + 1) % rawSentences.length]
            : '';
        factBlocks.push(s2 && s2 !== s1 ? `${s1} ${s2}` : s1);
      }
    } else if (bodyParagraphs.length > 0) {
      for (let i = 0; i < 15; i++) {
        factBlocks.push(bodyParagraphs[i % bodyParagraphs.length]);
      }
    }

    const analyticalAnglesEn = [
      `As captured in the original photographs from the article, ${subjectDisplay} drew immediate attention for the exact styling, fit, and confident presence documented throughout the piece.`,
      `Connecting the details shared directly in the report to the accompanying snapshots gives readers a clear view of ${primaryPerson || subjectDisplay} without departing from the facts of the outing.`,
      `Every concrete observation in the source story reinforces the specific visual moments captured in the photographs of ${subjectDisplay}.`,
      `Furthermore, the background details mentioned in the original text help readers immediately recognize ${primaryPerson || subjectDisplay} from the sunlit frames.`,
    ];

    const analyticalAnglesVi = [
      `Hình ảnh ghi lại trong bài gốc của ${subjectDisplay} làm nổi bật phong cách thời trang cùng thần thái tự nhiên đúng như những gì bài viết mô tả.`,
      `Khi đặt các dữ kiện được đề cập trực tiếp trong bài cạnh loạt ảnh minh họa, người đọc dễ dàng theo dõi trọn vẹn câu chuyện thực tế của ${primaryPerson || subjectDisplay}.`,
      `Mọi chi tiết được ghi nhận quanh sự xuất hiện của ${subjectDisplay} đều bám sát chuỗi khoảnh khắc có thật trong bài báo gốc.`,
      `Bên cạnh đó, những thông tin về nhân vật trong bài viết giúp khán giả nhận ra ngay ${primaryPerson || subjectDisplay} qua từng khung hình.`,
    ];

    const shortParagraphs40To50: { h2?: string; text: string }[] = [];
    for (let idx = 0; idx < 15; idx++) {
      const coreFact =
        factBlocks[idx] ||
        extractedExcerpt ||
        (isVi
          ? `Trong nội dung đoạn văn và ảnh minh họa, các tình tiết xoay quanh ${subjectDisplay} được ghi nhận với nhiều chi tiết cụ thể và bối cảnh thực tế rõ ràng.`
          : `According to the documented paragraphs and illustrative photos in the story, the events involving ${subjectDisplay} unfold through specific real-life moments.`);
      const nextFact =
        factBlocks[(idx + 2) % Math.max(1, factBlocks.length)] || '';
      const angle1 = isVi
        ? analyticalAnglesVi[idx % analyticalAnglesVi.length]
        : analyticalAnglesEn[idx % analyticalAnglesEn.length];
      const angle2 = isVi
        ? analyticalAnglesVi[(idx + 1) % analyticalAnglesVi.length]
        : analyticalAnglesEn[(idx + 1) % analyticalAnglesEn.length];

      let h2Heading: string | undefined;
      if (idx > 0 && idx % 2 === 0) {
        const secIdx = Math.floor((idx - 2) / 2);
        const enHeadings = [
          `${subjectDisplay}: Inside the Candid Moments Captured in the Story`,
          `Key Visual Details and Background Surrounding ${primaryPerson || subjectDisplay}`,
          `Standout Style and Wardrobe Highlights in Every Frame`,
          `What the Original Report Reveals About ${subjectDisplay}`,
          `Behind the Photographs: Notable Highlights From the Outing`,
          `Closer Look at the Visual Details Surrounding ${subjectDisplay}`,
        ];
        const viHeadings = [
          `${subjectDisplay}: Chi Tiết Thực Tế Qua Từng Đoạn Văn & Khung Hình`,
          `Dấu Ấn Và Bối Cảnh Xoay Quanh ${primaryPerson || subjectDisplay}`,
          `Phong Cách Thời Trang Của ${subjectDisplay} Qua Ảnh Minh Họa`,
          `Những Dữ Kiện Đáng Chú Ý Trong Bài Viết Gốc`,
          `Phía Sau Loạt Ảnh Minh Họa Của ${subjectDisplay}`,
          `Toàn Cảnh Câu Chuyện Nhìn Từ Nội Dung Chính`,
        ];
        h2Heading = isVi
          ? viHeadings[secIdx % viHeadings.length]
          : enHeadings[secIdx % enHeadings.length];
      }

      const combined = [
        coreFact,
        angle1,
        nextFact && nextFact !== coreFact ? nextFact : '',
        angle2,
      ]
        .filter(Boolean)
        .join(' ');

      const splitChunks = splitClientTextInto40To50WordParagraphs(combined);
      splitChunks.forEach((chunkTxt, cIdx) => {
        shortParagraphs40To50.push({
          h2: cIdx === 0 ? h2Heading : undefined,
          text: chunkTxt,
        });
      });
    }

    const htmlBlocks: string[] = [];

    shortParagraphs40To50.forEach((item) => {
      if (item.h2) {
        htmlBlocks.push(
          `<h2 style="margin: 28px 0 14px 0; font-weight: 800; line-height: 1.35;">${item.h2}</h2>`
        );
      }
      htmlBlocks.push(
        `<p style="margin: 0 0 18px 0; line-height: 1.85; font-size: 17px;">${item.text}</p>`
      );
    });

    let fallbackYtVideos: {
      videoId: string;
      title: string;
      watchUrl: string;
      embedUrl: string;
      thumbnailUrl: string;
    }[] = [];
    try {
      const ytRes = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search_youtube',
          query: primaryPerson || finalTitle,
          sourceUrl: targetUrl || undefined,
          title: finalTitle,
          articleText: fullBodySample || rawInput,
          existingImages: extractedImgs,
          limit: 2,
        }),
      });
      const ytData = await safeParseApiJson(ytRes);
      if (ytRes.ok && ytData.ok && Array.isArray(ytData.videos) && ytData.videos.length > 0) {
        fallbackYtVideos = ytData.videos;
        const headingText =
          isVi ? '🎬 Video Liên Quan Đáng Chú Ý' : '🎬 Related Videos & Exclusive Moments';
        const videoBlocks = fallbackYtVideos
          .map((v, idx) => {
            const safeTitle = String(v.title || '').replace(/"/g, '&quot;');
            return `<div class="wp-youtube-embed-box" style="margin: 20px 0 28px 0;">
  <p><strong>Video #${idx + 1}: ${v.title}</strong></p>
  <figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio" style="margin: 12px 0;">
    <div class="wp-block-embed__wrapper" style="position: relative; width: 100%; padding-bottom: 56.25%; height: 0; overflow: hidden; border-radius: 12px; background: #000;">
      <iframe src="https://www.youtube.com/embed/${v.videoId}" title="${safeTitle}" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; border: 0;" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>
    </div>
  </figure>
  <p style="font-size: 13px; color: #475569;">👉 <a href="${v.watchUrl}" target="_blank" rel="noopener noreferrer">${
              isVi ? 'Xem trực tiếp trên YouTube' : 'Watch on YouTube'
            }: ${v.title}</a></p>
</div>`;
          })
          .join('\n');
        htmlBlocks.push(`<h2>${headingText}</h2>\n${videoBlocks}`);
      }
    } catch {}

    const finalHtml = htmlBlocks.join('\n\n');
    const wordCount = finalHtml.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;

    return {
      ok: true,
      title: finalTitle,
      slug: slugifyText(finalTitle),
      excerpt:
        extractedExcerpt ||
        rawSentences[0]?.slice(0, 165) ||
        `Read the full in-depth story and see all photos featuring ${subjectDisplay}.`,
      focusKeyword: primaryPerson || subjectDisplay,
      tags: Array.from(new Set([primaryPerson, secondaryPerson, 'Showbiz', 'Entertainment', 'Celeb24h'].filter(Boolean))),
      contentHtml: finalHtml,
      wordCount,
      paragraphCount: shortParagraphs40To50.length,
      featuredImageUrl: origImgs[0]?.url || extractedImgs[0]?.url || '',
      extractedImages: extractedImgs,
      originalImageCount: origImgs.length,
      externalImageCount: extImgs.length,
      youtubeVideos: fallbackYtVideos,
    };
  };

  const handleSaveManualCatalogs = (rawInput?: string) => {
    const textToParse = typeof rawInput === 'string' ? rawInput : manualCatalogText;
    const names = textToParse
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const uniqueNames = Array.from(new Set(names));
    const targetUrl =
      targetConfig.targetMode === 'custom_wp' && targetConfig.customWpUrl?.trim()
        ? targetConfig.customWpUrl.trim()
        : siteUrl;
    const originKey = getNormalizedSiteOrigin(targetUrl);

    if (uniqueNames.length === 0) {
      setConnectionNotice({
        ok: false,
        message: '⚠️ Vui lòng nhập ít nhất 1 tên Catalog / Danh mục (phân tách bằng dấu phẩy hoặc xuống dòng).',
      });
      return;
    }

    const mapped: WpCategoryItem[] = uniqueNames.map((name, idx) => ({
      id: 9000 + idx + 1,
      name,
      slug: slugifyText(name) || `catalog-${idx + 1}`,
      count: 0,
    }));

    try {
      const rawAll = localStorage.getItem(LOCAL_MANUAL_CATALOGS_KEY);
      const allMap = rawAll ? JSON.parse(rawAll) : {};
      allMap[originKey] = mapped;
      localStorage.setItem(LOCAL_MANUAL_CATALOGS_KEY, JSON.stringify(allMap));
    } catch {}

    setCategories(mapped);
    setSelectedCategories([mapped[0].id]);
    setManualCatalogText(uniqueNames.join(', '));
    setShowManualCatalogBox(false);
    setRemoteError(null);
    setConnectionNotice({
      ok: true,
      message: `✅ Đã lưu thủ công ${mapped.length} danh mục / Catalog cho ${originKey}! Bạn có thể chọn Catalog khi soạn bài và bấm "Copy HTML dán tay lên Web".`,
    });
  };

  const handleTestConnection = async (overrideConfig?: CustomTargetConfig) => {
    const activeCfg = overrideConfig || targetConfig;
    const isYieldStudioApi = activeCfg.targetMode === 'yieldstudio_api';
    const isCustomWp =
      activeCfg.targetMode === 'custom_wp' && Boolean(activeCfg.customWpUrl?.trim());
    const customOriginKey = getNormalizedSiteOrigin(activeCfg.customWpUrl);
    const savedManual = isCustomWp ? loadSavedManualCatalogs(customOriginKey) : [];

    setLoadingRemote(true);
    setConnectionNotice(null);
    setRemoteError(null);
    try {
      const res = isYieldStudioApi
        ? await fetch('/api/wp-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'test_connection',
              targetMode: 'yieldstudio_api',
              yieldStudioDomainId: activeCfg.yieldStudioDomainId || undefined,
              customWpUrl: activeCfg.customWpUrl?.trim() || 'https://yieldstudio.com',
            }),
          })
        : isCustomWp
        ? await fetch('/api/wp-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'test_connection',
              targetMode: activeCfg.targetMode,
              customWpUrl: activeCfg.customWpUrl.trim(),
              customWpLoginUrl: activeCfg.customWpLoginUrl?.trim() || '',
              customWpUser: activeCfg.customWpUser.trim(),
              customWpAppPassword: activeCfg.customWpAppPassword.trim(),
            }),
          })
        : await fetch('/api/wp-publish');

      const data = await safeParseApiJson(res);
      if (typeof data.yieldStudioApiConfigured === 'boolean') {
        setYieldStudioApiConfigured(data.yieldStudioApiConfigured);
      }
      if (Array.isArray(data.domains)) {
        setYieldStudioDomains(data.domains);
      }
      if (data.tokenMeta) {
        setYieldStudioTokenMeta(data.tokenMeta);
      }
      if (!res.ok || !data.ok) {
        if (isYieldStudioApi) {
          setCategories([]);
          setSelectedCategories([]);
          setRemotePosts([]);
        } else if (isCustomWp) {
          if (savedManual.length > 0) {
            setCategories(savedManual);
            setSelectedCategories([savedManual[0].id]);
            setManualCatalogText(savedManual.map((c) => c.name).join(', '));
          } else {
            setCategories([]);
            setSelectedCategories([]);
          }
          setRemotePosts([]);
        }
        throw new Error(data.error || 'Không thể kết nối hoặc đăng nhập vào website');
      }
      if (data.siteUrl) setSiteUrl(data.siteUrl);
      if (
        isYieldStudioApi &&
        data.selectedDomainId &&
        Number(data.selectedDomainId) !== Number(activeCfg.yieldStudioDomainId || 0)
      ) {
        const syncedCfg: CustomTargetConfig = {
          ...activeCfg,
          yieldStudioDomainId: Number(data.selectedDomainId),
        };
        setTargetConfig(syncedCfg);
        localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(syncedCfg));
      }
      const effectiveCats =
        Array.isArray(data.categories) && data.categories.length > 0
          ? data.categories
          : savedManual;
      setCategories(effectiveCats);
      if (effectiveCats.length > 0 && !effectiveCats.some((c: any) => selectedCategories.includes(c.id))) {
        setSelectedCategories([effectiveCats[0].id]);
      } else if (effectiveCats.length === 0) {
        setSelectedCategories([]);
      }
      if (Array.isArray(data.posts)) setRemotePosts(data.posts);

      const baseMsg = data.notice
        ? `✅ ${data.notice}`
        : `✅ Kết nối thành công tới ${data.siteUrl || siteUrl}! (Đã tải ${effectiveCats.length} chuyên mục, ${data.posts?.length || 0} bài viết)`;
      setConnectionNotice({ ok: true, message: baseMsg });
    } catch (err: any) {
      const errMsg = err?.message || 'Lỗi kết nối website';
      setConnectionNotice({ ok: false, message: `❌ ${errMsg}` });
      setRemoteError(errMsg);
    } finally {
      setLoadingRemote(false);
    }
  };

  const fetchRemoteWpData = useCallback(async () => {
    await handleTestConnection(targetConfig);
  }, [targetConfig]);

  useEffect(() => {
    fetchRemoteWpData();
  }, [fetchRemoteWpData]);

  const handleCopyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2200);
  };

  // Chèn thẻ định dạng vào vị trí con trỏ trong trình soạn thảo
  const insertFormatting = (prefix: string, suffix: string = '', placeholder: string = '') => {
    const el = contentTextareaRef.current;
    if (!el) {
      setContent((prev) => `${prev}\n${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = el.selectionStart || 0;
    const end = el.selectionEnd || 0;
    const selected = content.slice(start, end) || placeholder;
    const replacement = `${prefix}${selected}${suffix}`;
    const nextContent = content.slice(0, start) + replacement + content.slice(end);
    setContent(nextContent);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    }, 20);
  };

  // Tải ảnh đại diện từ máy tính
  const handleFeaturedFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = String(reader.result || '');
      setFeaturedImageBase64(base64);
      setFeaturedImageUrl(base64);

      // Tải trực tiếp lên WordPress Media Library hoặc Yield Studio API v1
      if (
        targetConfig.targetMode === 'default_wp' ||
        targetConfig.targetMode === 'yieldstudio_api'
      ) {
        setUploadingMedia(true);
        try {
          const res = await fetch('/api/wp-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'upload_media',
              targetMode: targetConfig.targetMode,
              base64Data: base64,
              fileName: file.name,
              altText: featuredImageAlt || title || file.name,
            }),
          });
          const data = await safeParseApiJson(res);
          if (res.ok && data.ok && data.url) {
            if (data.id) setFeaturedMediaId(Number(data.id));
            setFeaturedImageUrl(String(data.url || base64));
            setFeaturedImageBase64('');
          }
        } catch (err) {
          console.warn('Upload media warning:', err);
        } finally {
          setUploadingMedia(false);
        }
      }
    };
    reader.readAsDataURL(file);
  };

  // Tải ảnh chèn trực tiếp vào nội dung bài viết
  const handleInlineImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = String(reader.result || '');
      setUploadingMedia(true);
      try {
        const res = await fetch('/api/wp-publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'upload_media',
            targetMode:
              targetConfig.targetMode === 'yieldstudio_api' ? 'yieldstudio_api' : 'default_wp',
            base64Data: base64,
            fileName: file.name,
            altText: title || file.name,
          }),
        });
        const data = await safeParseApiJson(res);
        const imgUrl = res.ok && data.ok && data.url ? data.url : base64;
        insertFormatting(
          `<figure class="wp-block-image size-large"><img src="${imgUrl}" alt="${
            title || 'Image'
          }" /></figure>\n`,
          '',
          ''
        );
      } catch {
        insertFormatting(`<p><img src="${base64}" alt="${title || 'Image'}" /></p>\n`, '', '');
      } finally {
        setUploadingMedia(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const lastAutoExtractedUrlRef = useRef<string>('');

  const extractFirstArticleUrl = (inputStr: string): string => {
    const matches = String(inputStr || '').match(/https?:\/\/[^\s"'<>]+/gi) || [];
    for (const rawM of matches) {
      const cleaned = rawM.replace(/[),.;]+$/, '');
      if (
        !/\.(jpg|jpeg|png|webp|gif|svg|avif)(\?|$)/i.test(cleaned) &&
        !/youtube\.com|youtu\.be/i.test(cleaned)
      ) {
        return cleaned;
      }
    }
    return '';
  };

  // Tự động bóc tách ảnh minh họa (<img src/data-src/srcset>) khi người dùng Copy & Paste trực tiếp nội dung từ trang web vào ô văn bản
  const handlePasteRichArticleContent = (
    e: React.ClipboardEvent<HTMLTextAreaElement | HTMLInputElement>
  ) => {
    try {
      const htmlClip = e.clipboardData?.getData('text/html') || '';
      const textClip = e.clipboardData?.getData('text/plain') || '';
      const pastedUrl = extractFirstArticleUrl(textClip) || extractFirstArticleUrl(htmlClip);
      if (pastedUrl && !aiSourceUrl.trim()) {
        setAiSourceUrl(pastedUrl);
      }
      if (!htmlClip || !/<img\b/i.test(htmlClip)) return;

      const foundImgs: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[] = [];
      const seenKeys = new Set(
        extractedWebImages.map((im) => im.url.split('?')[0].toLowerCase())
      );

      const cleanedClip = htmlClip
        .replace(/<ins\b[^>]*>[\s\S]*?<\/ins>/gi, '')
        .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
        .replace(
          /<(div|section|aside|ul|figure|p|span)\b[^>]+(class|id|data-ad|data-widget)=["'][^"']*(ad-|ads-|advert|banner|sponsor|promo|affiliate|mgid|taboola|outbrain|revcontent|adsbygoogle|code-block|ai-insert|quads|advads|adrotate|related|sidebar|widget|popular-posts|recent-posts)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
          ''
        )
        .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (fullMatch, aAttrs, innerHtml) => {
          if (!/<img\b/i.test(innerHtml)) return fullMatch;
          if (/\brel=["'][^"']*sponsored/i.test(aAttrs)) return '';
          const hrefMatch = aAttrs.match(/\bhref=["']([^"']+)["']/i);
          if (hrefMatch && hrefMatch[1]) {
            const rawHref = hrefMatch[1].trim();
            if (rawHref && !rawHref.startsWith('#') && !rawHref.startsWith('javascript:')) {
              const isDirectImageLink =
                /\.(jpg|jpeg|png|webp|avif)(\?.*)?$/i.test(rawHref) ||
                /\/wp-content\/uploads\//i.test(rawHref) ||
                /\/attachment\//i.test(rawHref);
              if (!isDirectImageLink) return '';
            }
          }
          return innerHtml;
        });

      const imgRegex = /<img\b[^>]*>/gi;
      let m: RegExpExecArray | null;
      while ((m = imgRegex.exec(cleanedClip)) !== null) {
        const tag = m[0];
        if (
          /\b(class|id|data-ad|data-widget)=["'][^"']*(ad-|ads-|advert|banner|sponsor|promo|affiliate|mgid|taboola|outbrain|adsbygoogle|code-block|ai-insert|widget|sidebar)/i.test(
            tag
          )
        ) {
          continue;
        }
        const wM = tag.match(/\bwidth=["']?(\d+)/i);
        const hM = tag.match(/\bheight=["']?(\d+)/i);
        if (wM && hM) {
          const w = Number(wM[1]);
          const h = Number(hM[1]);
          if (w > 0 && h > 0) {
            if (w < 180 || h < 140 || w * h < 32000) continue;
            if (w >= 300 && h <= 120 && w / h >= 3.2) continue;
            if (h >= 400 && w <= 200 && h / w >= 2.4) continue;
          }
        } else if (wM && Number(wM[1]) > 0 && Number(wM[1]) < 180) {
          continue;
        } else if (hM && Number(hM[1]) > 0 && Number(hM[1]) < 140) {
          continue;
        }

        let chosen = '';
        const lazyAttrs = [
          'data-orig-file',
          'data-large-file',
          'data-full-url',
          'data-hi-res-src',
          'data-original',
          'data-lazy-src',
          'data-src',
          'data-url',
        ];
        for (const attr of lazyAttrs) {
          const am = tag.match(new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i'));
          if (am && am[1] && /^https?:\/\//i.test(am[1].trim())) {
            chosen = am[1].trim();
            break;
          }
        }
        if (!chosen) {
          const ss =
            tag.match(/\bdata-lazy-srcset=["']([^"']+)["']/i) ||
            tag.match(/\bdata-srcset=["']([^"']+)["']/i) ||
            tag.match(/\bsrcset=["']([^"']+)["']/i);
          if (ss && ss[1]) {
            const parts = ss[1]
              .split(/,\s*(?=(?:https?:\/\/|\/))/i)
              .map((p) => p.trim().split(/\s+/)[0])
              .filter((u) => /^https?:\/\//i.test(u));
            if (parts.length > 0) chosen = parts[parts.length - 1];
          }
        }
        if (!chosen) {
          const srcM = tag.match(/\bsrc=["']([^"']+)["']/i);
          if (srcM && srcM[1] && /^https?:\/\//i.test(srcM[1].trim())) {
            chosen = srcM[1].trim();
          }
        }
        if (!chosen) continue;
        const lower = chosen.toLowerCase();
        if (
          lower.endsWith('.svg') ||
          lower.endsWith('.gif') ||
          lower.endsWith('.ico') ||
          lower.includes('gravatar.com') ||
          lower.includes('/plugins/') ||
          lower.includes('/themes/') ||
          lower.includes('avatar') ||
          lower.includes('logo') ||
          lower.includes('emoji') ||
          lower.includes('smilies') ||
          lower.includes('pixel') ||
          lower.includes('doubleclick') ||
          lower.includes('googlesyndication') ||
          lower.includes('mgid.com') ||
          lower.includes('avplayer.com') ||
          lower.includes('taboola') ||
          lower.includes('outbrain') ||
          lower.includes('revcontent') ||
          lower.includes('adskeeper') ||
          lower.includes('amazon-adsystem') ||
          lower.includes('adbanner') ||
          lower.includes('ad-banner') ||
          lower.includes('adsense') ||
          lower.includes('sponsored') ||
          lower.includes('affiliate') ||
          /(\/|^)(ads?|adv|advert|advertisement|banners?|sponsors?|sponsored|promo|affiliates?)(\/|-|_|\.|\?|$)/i.test(
            lower
          )
        ) {
          continue;
        }
        const dimM = lower.match(/[_-](\d{2,4})x(\d{2,4})(?=\.(jpg|jpeg|png|webp|avif)|[_-]|$)/i);
        if (dimM) {
          const dw = Number(dimM[1]);
          const dh = Number(dimM[2]);
          if (dw > 0 && dh > 0 && (dw < 180 || dh < 140 || dw * dh < 32000)) continue;
        }
        if (chosen.includes('/wp-content/uploads/')) {
          chosen = chosen.replace(
            /-(?:150x\d+|2\d\dx\d+|3\d\dx\d+|4\d\dx\d+|5\d\dx\d+|6\d\dx\d+|768x\d+)(?=\.(jpg|jpeg|png|webp|avif)(\?|$))/i,
            ''
          );
        }
        const key = chosen.split('?')[0].toLowerCase();
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const altM = tag.match(/\balt=["']([^"']*)["']/i);
        foundImgs.push({
          url: chosen,
          alt: (altM && altM[1]?.trim()) || title.trim() || 'Article Image',
          isFeatured: extractedWebImages.length === 0 && foundImgs.length === 0,
          isExternal: false,
        });
      }

      if (foundImgs.length > 0) {
        setExtractedWebImages((prev) => {
          const merged = [...prev.filter((im) => !im.isExternal), ...foundImgs];
          return merged;
        });
        if (!featuredImageUrl && foundImgs[0]?.url) {
          setFeaturedImageUrl(foundImgs[0].url);
          setFeaturedMediaId(0);
          setFeaturedImageBase64('');
        }
      }
    } catch {}
  };

  // Tạo nội dung chuẩn SEO theo 2 Chức năng chính (Lấy tiêu đề bài gốc + Mở rộng bám sát 100% nội dung bài gốc + Mỗi đoạn 40-50 từ xuống dòng + Lấy hết ảnh bài gốc & bổ sung ảnh ngoài + 2 Video YouTube cuối bài)
  const handleGenerateSeoArticle = async (
    overrideMode?: 'from_text' | 'from_url'
  ): Promise<{
    title: string;
    contentHtml: string;
    excerpt: string;
    slug: string;
    featuredImageUrl: string;
    tags: string[];
  } | null> => {
    const activeMode: 'from_text' | 'from_url' =
      overrideMode || (aiMode === 'from_text' ? 'from_text' : 'from_url');
    const detectedSourceUrl =
      aiSourceUrl.trim() ||
      extractFirstArticleUrl(aiTopic) ||
      extractFirstArticleUrl(content) ||
      extractFirstArticleUrl(title);

    if (detectedSourceUrl && !aiSourceUrl.trim()) {
      setAiSourceUrl(detectedSourceUrl);
    }

    // Nếu người dùng dán link thuộc domain celeb24h.com ở bất kỳ ô nào -> Bắt buộc chuyển sang chế độ Update trực tiếp trên chính bài cũ đó, tuyệt đối không viết bài mới hay tạo link mới!
    if (
      detectedSourceUrl &&
      /(?:^|\/\/)(?:www\.)?celeb24h\.com(?:\/|$)/i.test(detectedSourceUrl)
    ) {
      await handleInspectOrUpdateOldCeleb24hLinks(true, detectedSourceUrl);
      return null;
    }

    const rawTarget =
      activeMode === 'from_url'
        ? detectedSourceUrl || aiSourceUrl.trim()
        : aiTopic.trim() || content.trim() || detectedSourceUrl || title.trim();

    if (activeMode === 'from_url') {
      if (!rawTarget) {
        setPublishError(
          'Vui lòng dán 1 đường dẫn (Link) bài viết web bất kỳ để giữ tiêu đề tò mò, đọc đoạn văn + ảnh minh họa và viết lại chuẩn SEO!'
        );
        return null;
      }
    } else {
      if (!rawTarget) {
        setPublishError(
          'Vui lòng nhập đoạn văn nội dung (ở ô Nội dung bài viết hoặc ô Tóm tắt) hoặc dán Link bài viết để hệ thống bám sát đoạn văn & ảnh minh họa viết lại chuẩn SEO!'
        );
        return null;
      }
    }

    setAiLoading(true);
    setPublishError(null);
    try {
      const primaryCatName =
        categories.find((c) => selectedCategories.includes(c.id))?.name || 'Showbiz';
      const isPrevGeneratedDraft =
        /Across the paragraphs and illustrative photographs of the report|wp-youtube-embed-box|🎬 Related Videos & Exclusive Moments|🎬 Video Liên Quan Đáng Chú Ý/i.test(
          content
        );
      let cleanExistingContent = isPrevGeneratedDraft
        ? aiTopic.trim()
        : [aiTopic.trim(), content.trim()].filter(Boolean).join('\n\n');
      let preExtractedTitle = title.trim();
      let preExtractedImages = [...extractedWebImages];

      // Khi ấn nút Mở Rộng Sát Bài Gốc 1 lần duy nhất: gọi thẳng server để mở rộng bài viết 40-50 từ/đoạn + 2 video YouTube ngay lập tức
      const isNewUrl = detectedSourceUrl && lastAutoExtractedUrlRef.current !== detectedSourceUrl;
      if (isNewUrl) {
        lastAutoExtractedUrlRef.current = detectedSourceUrl;
        setPendingExternalImages([]);
        setRejectedExternalUrls([]);
      }

      const res = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ai_write',
          mode: activeMode,
          topic: rawTarget,
          sourceUrl: detectedSourceUrl || undefined,
          keyword: activeMode === 'from_url' ? undefined : focusKeyword.trim() || undefined,
          language: aiLanguage,
          categoryName: primaryCatName,
          existingTitle: isNewUrl ? undefined : preExtractedTitle || undefined,
          existingContent: isNewUrl ? undefined : cleanExistingContent || undefined,
          existingImages:
            !isNewUrl && preExtractedImages.length > 0 ? preExtractedImages : undefined,
          employeeCode: selectedEmployeeCode,
          autoUpdateIfDuplicate: true,
        }),
      });
      let data = await safeParseApiJson(res);

      // Nếu trang web gốc chặn IP máy chủ khiến chưa lấy được ảnh gốc hoặc văn bản gốc, tự động dùng Jina Cloud Headless Browser ngay trong cùng 1 lần bấm
      if (
        detectedSourceUrl &&
        (!res.ok ||
          !data.ok ||
          !Array.isArray(data.extractedImages) ||
          data.extractedImages.length === 0)
      ) {
        const jinaPre = await extractViaJinaReaderClient(detectedSourceUrl);
        if (jinaPre && (jinaPre.articleText || jinaPre.images.length > 0)) {
          const retryRes = await fetch('/api/wp-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'ai_write',
              mode: activeMode,
              topic: jinaPre.articleText || rawTarget,
              sourceUrl: detectedSourceUrl,
              language: aiLanguage,
              categoryName: primaryCatName,
              existingTitle: jinaPre.title || preExtractedTitle || undefined,
              existingContent: jinaPre.articleText || cleanExistingContent || undefined,
              existingImages: jinaPre.images.length > 0 ? jinaPre.images : undefined,
              employeeCode: selectedEmployeeCode,
              autoUpdateIfDuplicate: true,
            }),
          });
          const retryData = await safeParseApiJson(retryRes);
          if (retryRes.ok && retryData.ok) {
            data = retryData;
          }
        }
      }

      if (!data || !data.ok) {
        data = await buildClientFallbackSeoArticle(
          activeMode,
          detectedSourceUrl || rawTarget,
          aiLanguage
        );
      }

      if (data.title) {
        const cleanedT = cleanClientScrapedTitle(data.title, detectedSourceUrl);
        data.title = cleanedT;
        setTitle(cleanedT);
      }
      if (data.slug) {
        setSlug(data.slug);
        setAutoSlug(false);
      }
      if (data.excerpt) setExcerpt(data.excerpt);
      if (data.focusKeyword) {
        setFocusKeyword(data.focusKeyword);
      }
      setCustomYtQuery('');
      setRejectedYoutubeIds([]);
      setCustomExtImageQuery('');
      setExtQueryUserEdited(false);
      setDetectedExtActors(null);
      setPendingExternalImages([]);
      setRejectedExternalUrls([]);
      if (Array.isArray(data.tags)) setTagsInput(data.tags.join(', '));

      // Chỉ lấy ảnh bài gốc đưa vào khay "Phần Ảnh Trong Bài Viết" chờ người dùng ấn gắn vào bài (nếu bài trùng đã update thì ảnh gốc cũng đã được gắn vào nội dung bài cũ)
      const origImgsList = (Array.isArray(data.extractedImages) ? data.extractedImages : []).filter(
        (im: any) => !im.isExternal
      );
      if (origImgsList.length > 0) {
        setExtractedWebImages(origImgsList);
      }
      if (data.featuredImageUrl) {
        setFeaturedImageUrl(data.featuredImageUrl);
        setFeaturedMediaId(0);
        setFeaturedImageBase64('');
      } else if (origImgsList[0]?.url) {
        setFeaturedImageUrl(origImgsList[0].url);
        setFeaturedMediaId(0);
        setFeaturedImageBase64('');
      }

      const finalArticleHtml = String(data.contentHtml || '');
      if (finalArticleHtml) {
        setContent(finalArticleHtml);
      }

      if (Array.isArray(data.youtubeVideos)) {
        setAttachedYoutubeVideos(data.youtubeVideos);
      }
      setAiArticleStats({
        wordCount: Number(data.wordCount || 2750),
        paragraphCount: Number(data.paragraphCount || 45),
        originalImageCount: origImgsList.length,
        externalImageCount: 0,
      });

      // Nếu phát hiện bài viết đã có trên celeb24h.com và đã tự động bổ sung mở rộng + update ngay bài cũ -> Hiện ngay hộp báo Link cho nhân viên!
      if (data.duplicateFound && data.updatedPost) {
        setEditingPostId(Number(data.updatedPost.id));
        setPublishResult({
          ...data.updatedPost,
          wasDuplicateUpdated: true,
          duplicateMatchReason:
            data.duplicateMatchReason || 'Bài viết đã tồn tại trên celeb24h.com',
          oldWordCount: Number(data.oldWordCount || 0),
          newWordCount: Number(data.wordCount || 2750),
        });
        setDuplicateCheckStatus({
          checked: true,
          duplicateFound: true,
          message: `🔄 Bài này đã có trên celeb24h.com (ID #${data.updatedPost.id})! Hệ thống đã tự động bổ sung theo văn phong mở rộng (${Number(data.oldWordCount || 0)} từ → ${Number(data.wordCount || 2750)} từ) và UPDATE NGAY BÀI CŨ!`,
          post: {
            id: Number(data.updatedPost.id),
            title: String(data.updatedPost.title || data.title),
            slug: String(data.updatedPost.slug || data.slug),
            link: String(data.updatedPost.link),
            oldWordCount: Number(data.oldWordCount || 0),
            matchReason: String(data.duplicateMatchReason || 'Trùng bài trên celeb24h.com'),
            employeeCode: String(data.updatedPost.employeeCode || selectedEmployeeCode),
          },
        });
        fetchRemoteWpData();
      } else if (data.duplicateFound && data.existingPostId) {
        setEditingPostId(Number(data.existingPostId));
        setDuplicateCheckStatus({
          checked: true,
          duplicateFound: true,
          message: `⚠️ Phát hiện bài đã có trên celeb24h.com (ID #${data.existingPostId}) — đã chuyển sang chế độ Cập Nhật Bài Cũ.`,
          post: {
            id: Number(data.existingPostId),
            title: String(data.title),
            slug: String(data.slug),
            link: String(data.existingPostLink || `${siteUrl}/${data.existingPostId}`),
            oldWordCount: Number(data.oldWordCount || 0),
            matchReason: String(data.duplicateMatchReason || 'Trùng bài trên celeb24h.com'),
            employeeCode: selectedEmployeeCode,
          },
        });
      } else {
        setDuplicateCheckStatus({
          checked: true,
          duplicateFound: false,
          message: '✅ Đã kiểm tra trên celeb24h.com: Chưa có bài trùng — Đây là bài viết mới hoàn toàn!',
          post: null,
        });
      }

      setEditorViewMode('preview');

      return {
        title: String(data.title || title),
        contentHtml: finalArticleHtml,
        excerpt: String(data.excerpt || excerpt),
        slug: String(data.slug || slug),
        featuredImageUrl: String(
          data.featuredImageUrl || origImgsList[0]?.url || featuredImageUrl
        ),
        tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
      };
    } catch (err: any) {
      try {
        const fallbackData = await buildClientFallbackSeoArticle(
          activeMode,
          detectedSourceUrl || rawTarget,
          aiLanguage
        );
        setTitle(fallbackData.title);
        setSlug(fallbackData.slug);
        setAutoSlug(false);
        setExcerpt(fallbackData.excerpt);
        setFocusKeyword(fallbackData.focusKeyword);
        setTagsInput(fallbackData.tags.join(', '));
        setContent(fallbackData.contentHtml);
        if (fallbackData.extractedImages.length > 0) {
          setExtractedWebImages(fallbackData.extractedImages);
          setFeaturedImageUrl(fallbackData.featuredImageUrl);
        }
        setAiArticleStats({
          wordCount: fallbackData.wordCount,
          paragraphCount: fallbackData.paragraphCount,
          originalImageCount: fallbackData.originalImageCount,
          externalImageCount: 0,
        });
        setEditorViewMode('preview');
        return fallbackData;
      } catch {
        setPublishError(err?.message || 'Lỗi khi tạo bài viết chuẩn SEO tự động');
        return null;
      }
    } finally {
      setAiLoading(false);
    }
  };

  // Nút lấy ảnh trong bài gốc: hiện danh sách ảnh bài gốc ở khay chờ ấn để gắn vào bài (hoặc gắn ngay nếu người dùng bấm nút Gắn Ảnh Vào Bài)
  const handleExtractAndAttachArticleImages = async (attachImmediately: boolean = false) => {
    const sourceLink =
      aiSourceUrl.trim() ||
      extractFirstArticleUrl(aiTopic) ||
      extractFirstArticleUrl(content) ||
      extractFirstArticleUrl(title);
    if (sourceLink && !aiSourceUrl.trim()) {
      setAiSourceUrl(sourceLink);
    }
    const cleanTopicText = aiTopic.replace(/https?:\/\/[^\s"'<>]+/gi, '').trim();
    const currentTitle = title.trim() || cleanTopicText;

    // Nếu người dùng đã có sẵn ảnh trong khay và bấm "Gắn Ảnh Vào Bài", gắn ngay vào bài viết hiện tại!
    if (attachImmediately && extractedWebImages.length > 0 && content.trim()) {
      const updatedHtml = distributeAndAttachImagesToHtml(
        content,
        extractedWebImages,
        currentTitle || 'Exclusive Story'
      );
      setContent(updatedHtml);
      setEditorViewMode('preview');
      return;
    }

    if (!sourceLink && !currentTitle && !content.trim()) {
      setPublishError(
        'Vui lòng dán Link bài viết vào ô trên để hệ thống lấy toàn bộ ảnh bài gốc!'
      );
      return;
    }

    setSearchingExtImages(true);
    setPublishError(null);
    try {
      let origImgs: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[] = [];
      let resolvedTitle = currentTitle;
      let resolvedBodyText = content.slice(0, 6000) || cleanTopicText;

      if (sourceLink) {
        try {
          const imgRes = await fetch('/api/extract-web-images', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: sourceLink }),
          });
          const imgData = await safeParseApiJson(imgRes);
          if (imgRes.ok && imgData.ok && Array.isArray(imgData.images)) {
            if (!resolvedTitle && imgData.title) {
              resolvedTitle = String(imgData.title).trim();
              setTitle(resolvedTitle);
            }
            if (!resolvedBodyText && imgData.articleText) {
              resolvedBodyText = String(imgData.articleText).trim();
              if (!aiTopic.trim()) setAiTopic(resolvedBodyText);
            }
            origImgs = imgData.images.map((im: any, idx: number) => ({
              url: String(im.url || im.dataUrl || ''),
              alt: String(im.alt || resolvedTitle || `Photo ${idx + 1}`),
              isFeatured: idx === 0,
              isExternal: false,
            }));
          }
        } catch {}

        if (origImgs.length === 0) {
          const jinaData = await extractViaJinaReaderClient(sourceLink);
          if (jinaData) {
            if (!resolvedTitle && jinaData.title) {
              resolvedTitle = jinaData.title;
              setTitle(resolvedTitle);
            }
            if (jinaData.articleText && (!resolvedBodyText || resolvedBodyText.length < 150)) {
              resolvedBodyText = jinaData.articleText;
              if (!aiTopic.trim()) setAiTopic(resolvedBodyText);
            }
            if (jinaData.images.length > 0) {
              const seen = new Set(origImgs.map((im) => im.url.split('?')[0].toLowerCase()));
              for (const jim of jinaData.images) {
                const k = jim.url.split('?')[0].toLowerCase();
                if (!seen.has(k)) {
                  seen.add(k);
                  origImgs.push({
                    url: jim.url,
                    alt: jim.alt || resolvedTitle || `Photo ${origImgs.length + 1}`,
                    isFeatured: origImgs.length === 0,
                    isExternal: false,
                  });
                }
              }
            }
          }
        }
      } else {
        origImgs = extractedWebImages.filter((im) => !im.isExternal);
      }

      const approvedExternals = extractedWebImages.filter((im) => im.isExternal);
      const combined = [...origImgs, ...approvedExternals];
      if (combined.length === 0) {
        setPublishError(
          'Không tìm thấy ảnh bài gốc nào từ đường dẫn này. Hãy kiểm tra lại Link bài viết!'
        );
        return;
      }

      setExtractedWebImages(combined);
      if (combined[0]?.url) {
        setFeaturedImageUrl(combined[0].url);
        setFeaturedMediaId(0);
        setFeaturedImageBase64('');
      }

      if (attachImmediately && content.trim()) {
        const updatedHtml = distributeAndAttachImagesToHtml(
          content,
          combined,
          resolvedTitle || 'Exclusive Story'
        );
        setContent(updatedHtml);
      }

      setAiArticleStats((prev) => ({
        wordCount: prev?.wordCount || seoAnalysis.words || 0,
        paragraphCount: prev?.paragraphCount || 0,
        originalImageCount: origImgs.length,
        externalImageCount: approvedExternals.length,
      }));
      setEditorViewMode('preview');
    } catch (err: any) {
      setPublishError(err?.message || 'Lỗi khi lấy ảnh bài viết');
    } finally {
      setSearchingExtImages(false);
    }
  };

  // Tìm thêm ảnh ngoài tương tự: Khi ấn nút mới tìm và đưa vào danh sách CHỜ DUYỆT (pendingExternalImages) để người dùng xem & bấm Duyệt
  const handleFetchMoreExternalImages = async (
    replaceExistingExternals: boolean = false,
    actorQueryOverride?: string
  ) => {
    const sourceLink =
      aiSourceUrl.trim() ||
      extractFirstArticleUrl(aiTopic) ||
      extractFirstArticleUrl(content) ||
      extractFirstArticleUrl(title);
    if (sourceLink && !aiSourceUrl.trim()) {
      setAiSourceUrl(sourceLink);
    }

    const cleanTopicText = aiTopic.replace(/https?:\/\/[^\s"'<>]+/gi, '').trim();
    const strippedContentText = content
      .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
      .replace(/<\/(p|h[1-6]|li|div|blockquote)>/gi, '\n\n')
      .replace(/<[^>]*>/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    let resolvedTitle = title.trim();
    let resolvedBodyText = [cleanTopicText, strippedContentText, excerpt.trim()]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 12000);
    let currentOrigImages = extractedWebImages.filter((im) => !im.isExternal);

    const explicitActorQuery = (
      actorQueryOverride !== undefined ? actorQueryOverride : customExtImageQuery
    ).trim();
    if (actorQueryOverride !== undefined) {
      setCustomExtImageQuery(actorQueryOverride);
      setExtQueryUserEdited(explicitActorQuery.length > 0);
    }
    const q =
      explicitActorQuery ||
      customYtQuery.trim() ||
      resolvedTitle ||
      cleanTopicText.slice(0, 120) ||
      sourceLink;

    if (!q && !sourceLink && currentOrigImages.length === 0) {
      const msg =
        'Vui lòng dán Link bài viết hoặc nhập Tên diễn viên / nhân vật / phim để tìm thêm ảnh ngoài chuẩn xác!';
      setExtImageNotice(msg);
      setPublishError(msg);
      return;
    }

    setSearchingExtImages(true);
    setExtImageNotice('⏳ Đang tìm kiếm ảnh ngoài tương tự cùng nhân vật & bối cảnh bài viết...');
    setPublishError(null);
    try {
      if (sourceLink && (resolvedBodyText.length < 150 || currentOrigImages.length === 0)) {
        try {
          const exRes = await fetch('/api/extract-web-images', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: sourceLink }),
          });
          const exData = await safeParseApiJson(exRes);
          if (exRes.ok && exData.ok) {
            if (!resolvedTitle && exData.title) {
              resolvedTitle = String(exData.title).trim();
              setTitle(resolvedTitle);
            }
            if (
              exData.articleText &&
              String(exData.articleText).trim().length > resolvedBodyText.length
            ) {
              resolvedBodyText = String(exData.articleText).trim();
              if (!aiTopic.trim() || /^https?:\/\/\S+$/i.test(aiTopic.trim())) {
                setAiTopic(resolvedBodyText);
              }
            }
            if (
              currentOrigImages.length === 0 &&
              Array.isArray(exData.images) &&
              exData.images.length > 0
            ) {
              currentOrigImages = exData.images.map((im: any, idx: number) => ({
                url: String(im.url || im.dataUrl || ''),
                alt: String(im.alt || resolvedTitle || `Photo ${idx + 1}`),
                isFeatured: idx === 0,
                isExternal: false,
              }));
              setExtractedWebImages((prev) =>
                prev.length === 0 ? currentOrigImages : prev
              );
            }
          }
        } catch {}
      }

      // Gửi danh sách tất cả ảnh đã có + ảnh đang chờ duyệt + ảnh đã từ chối để server tìm loạt ảnh ngoài mới hoàn toàn
      const allExcludedImages = [
        ...extractedWebImages.map((x) => ({ url: x.url, alt: x.alt, isExternal: x.isExternal })),
        ...(replaceExistingExternals
          ? []
          : pendingExternalImages.map((x) => ({ url: x.url, alt: x.alt, isExternal: true }))),
        ...rejectedExternalUrls.map((u) => ({ url: u, isExternal: true })),
      ];

      const res = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search_external_images',
          forceExternalSearch: true,
          explicitQuery: explicitActorQuery || undefined,
          query: explicitActorQuery || resolvedTitle || q,
          sourceUrl: sourceLink || undefined,
          title: resolvedTitle,
          articleText: resolvedBodyText,
          existingImages: allExcludedImages,
          limit: 6,
        }),
      });
      const data = await safeParseApiJson(res);
      const rawExtList = Array.isArray(data.externalImages)
        ? data.externalImages
        : Array.isArray(data.images)
        ? data.images.filter((im: any) => im.isExternal !== false)
        : [];

      if (data.primaryPerson && !extQueryUserEdited && actorQueryOverride === undefined) {
        setCustomExtImageQuery(String(data.primaryPerson));
      }
      if (Array.isArray(data.detectedPeople) && data.detectedPeople.length > 0) {
        setDetectedExtActors({
          actors: data.detectedPeople.map((p: any) => String(p).trim()).filter(Boolean),
          projectOrMovie: data.projectOrMovie ? String(data.projectOrMovie).trim() : undefined,
        });
      } else if (data.primaryPerson) {
        setDetectedExtActors({
          actors: [String(data.primaryPerson).trim()],
          projectOrMovie: data.projectOrMovie ? String(data.projectOrMovie).trim() : undefined,
        });
      }

      if (res.ok && data.ok && rawExtList.length > 0) {
        const returnedExternals = rawExtList.map((im: any) => ({
          url: String(im.url || ''),
          alt: String(im.alt || data.primaryPerson || resolvedTitle || q),
          isFeatured: false,
          isExternal: true,
        }));

        // Đưa ảnh ngoài vừa tìm được vào khay CHỜ DUYỆT (pendingExternalImages) để người dùng duyệt trước khi gắn!
        setPendingExternalImages((prev) => {
          const base = replaceExistingExternals ? [] : prev;
          const existingSet = new Set(
            [...extractedWebImages, ...base, ...rejectedExternalUrls.map((u) => ({ url: u }))].map(
              (x) => String(x.url || '').split('?')[0].toLowerCase()
            )
          );
          const next = [...base];
          for (const item of returnedExternals) {
            const key = item.url.split('?')[0].toLowerCase();
            if (key && !existingSet.has(key)) {
              existingSet.add(key);
              next.push(item);
            }
          }
          return next;
        });
        const detectedLabel = [data.primaryPerson, data.projectOrMovie]
          .filter(Boolean)
          .join(' · ');
        setExtImageNotice(
          `✅ Đã tìm thấy ${returnedExternals.length} ảnh ngoài chuẩn xác (${detectedLabel || 'cùng chủ đề'})! Hãy xem và bấm Duyệt ở khung bên dưới.`
        );
      } else {
        const errMsg =
          data?.error ||
          `Chưa tìm thêm được ảnh ngoài mới khớp với "${explicitActorQuery || data?.primaryPerson || 'nhân vật/bối cảnh này'}". Thử nhập trực tiếp tên diễn viên vào ô tìm ảnh bên trên.`;
        setExtImageNotice(`⚠️ ${errMsg}`);
        setPublishError(errMsg);
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Không thể tìm thêm ảnh ngoài';
      setExtImageNotice(`⚠️ ${errMsg}`);
      setPublishError(errMsg);
    } finally {
      setSearchingExtImages(false);
    }
  };

  // Nén nhẹ ảnh mẫu khuôn mặt tải lên (tối đa 960px) để nhận diện & tìm ảnh khớp nhanh
  const compressFaceFileToDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được file ảnh mẫu'));
      reader.onload = () => {
        const rawDataUrl = String(reader.result || '');
        if (!rawDataUrl) {
          reject(new Error('File ảnh mẫu trống'));
          return;
        }
        const img = new window.Image();
        img.onload = () => {
          try {
            const maxDim = 960;
            const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
            const w = Math.max(1, Math.round((img.width || maxDim) * scale));
            const h = Math.max(1, Math.round((img.height || maxDim) * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(rawDataUrl);
              return;
            }
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', 0.86));
          } catch {
            resolve(rawDataUrl);
          }
        };
        img.onerror = () => resolve(rawDataUrl);
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    });
  };

  // Nhận diện khuôn mặt từ ảnh mẫu tải lên (hoặc ảnh có sẵn) & tìm loạt ảnh ngoài khớp khuôn mặt nhất
  const handleSearchByReferenceFace = async (opts: {
    file?: File;
    imageUrl?: string;
    reuseCurrent?: boolean;
    replaceExisting?: boolean;
  }) => {
    let base64ToSend: string | undefined;
    let urlToSend: string | undefined;
    let previewUrl = '';

    try {
      setSearchingExtImages(true);
      setPublishError(null);

      if (opts.file) {
        const compressed = await compressFaceFileToDataUrl(opts.file);
        base64ToSend = compressed;
        previewUrl = compressed;
        setReferenceFacePreview({
          previewUrl,
          imageBase64: compressed,
          faceDescription: 'Đang phân tích khuôn mặt bằng AI...',
        });
      } else if (opts.imageUrl) {
        urlToSend = opts.imageUrl;
        previewUrl = opts.imageUrl;
        setReferenceFacePreview({
          previewUrl,
          imageUrl: opts.imageUrl,
          faceDescription: 'Đang phân tích khuôn mặt từ ảnh này...',
        });
      } else if (opts.reuseCurrent && referenceFacePreview) {
        base64ToSend = referenceFacePreview.imageBase64;
        urlToSend = referenceFacePreview.imageUrl;
        previewUrl = referenceFacePreview.previewUrl;
      } else {
        return;
      }

      setExtImageNotice(
        '⏳ Đang nhận diện khuôn mặt từ ảnh mẫu & tìm loạt ảnh khớp gương mặt nhất...'
      );

      const allExcludedImages = [
        ...extractedWebImages.map((x) => ({ url: x.url, alt: x.alt, isExternal: x.isExternal })),
        ...(opts.replaceExisting
          ? []
          : pendingExternalImages.map((x) => ({ url: x.url, alt: x.alt, isExternal: true }))),
        ...rejectedExternalUrls.map((u) => ({ url: u, isExternal: true })),
      ];

      const cleanTopicText = aiTopic.replace(/https?:\/\/[^\s"'<>]+/gi, '').trim();
      const strippedContentText = content
        .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 3500);

      const res = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search_by_face',
          imageBase64: base64ToSend,
          imageUrl: urlToSend,
          title: title.trim(),
          articleText: [cleanTopicText, strippedContentText, excerpt.trim()]
            .filter(Boolean)
            .join('\n\n')
            .slice(0, 3500),
          explicitQuery: extQueryUserEdited ? customExtImageQuery.trim() : undefined,
          existingImages: allExcludedImages,
          limit: 6,
        }),
      });
      const data = await safeParseApiJson(res);

      if (!res.ok || !data.ok) {
        const errMsg = data?.error || 'Không thể nhận diện khuôn mặt từ ảnh mẫu';
        setExtImageNotice(`⚠️ ${errMsg}`);
        setPublishError(errMsg);
        setReferenceFacePreview((prev) =>
          prev
            ? { ...prev, faceDescription: errMsg }
            : null
        );
        return;
      }

      const recognizedName = String(data.primaryPerson || '').trim();
      const faceDesc = String(data.faceDescription || '').trim();

      setReferenceFacePreview({
        previewUrl,
        imageBase64: base64ToSend,
        imageUrl: urlToSend,
        primaryPerson: recognizedName || undefined,
        faceDescription: faceDesc,
        confidence: data.confidence,
      });

      if (recognizedName) {
        setCustomExtImageQuery(recognizedName);
        setExtQueryUserEdited(true);
      }

      if (Array.isArray(data.detectedPeople) && data.detectedPeople.length > 0) {
        setDetectedExtActors({
          actors: data.detectedPeople.map((p: any) => String(p).trim()).filter(Boolean),
          projectOrMovie: data.projectOrMovie ? String(data.projectOrMovie).trim() : undefined,
        });
      }

      const rawExtList = Array.isArray(data.externalImages)
        ? data.externalImages
        : Array.isArray(data.images)
        ? data.images
        : [];

      if (rawExtList.length > 0) {
        const returnedExternals = rawExtList.map((im: any) => ({
          url: String(im.url || ''),
          alt: String(im.alt || recognizedName || title || 'Face match photo'),
          isFeatured: false,
          isExternal: true,
        }));

        setPendingExternalImages((prev) => {
          const base = opts.replaceExisting ? [] : prev;
          const existingSet = new Set(
            [...extractedWebImages, ...base, ...rejectedExternalUrls.map((u) => ({ url: u }))].map(
              (x) => String(x.url || '').split('?')[0].toLowerCase()
            )
          );
          const next = [...base];
          for (const item of returnedExternals) {
            const key = item.url.split('?')[0].toLowerCase();
            if (key && !existingSet.has(key)) {
              existingSet.add(key);
              next.push(item);
            }
          }
          return next;
        });

        setExtImageNotice(
          `✅ Đã nhận diện khuôn mặt${recognizedName ? ` "${recognizedName}"` : ''}${data.projectOrMovie ? ` (${data.projectOrMovie})` : ''} & tìm được ${returnedExternals.length} ảnh mới khớp gương mặt! Xem và bấm Duyệt ở khung bên dưới.`
        );
      } else {
        setExtImageNotice(
          `⚠️ Đã nhận diện${recognizedName ? `: "${recognizedName}"` : ' khuôn mặt'} nhưng chưa thấy thêm ảnh mới khác các ảnh đã có. Thử bấm Tìm thêm hoặc đổi ảnh mẫu rõ mặt hơn.`
        );
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Lỗi khi tìm ảnh theo khuôn mặt';
      setExtImageNotice(`⚠️ ${errMsg}`);
      setPublishError(errMsg);
    } finally {
      setSearchingExtImages(false);
    }
  };

  // Duyệt 1 ảnh lấy ngoài từ danh sách Chờ Duyệt -> đưa vào Khay Ảnh Chính (và gắn luôn vào bài nếu chọn attachNow)
  const handleApprovePendingExternalImage = (
    img: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean },
    attachNow: boolean = false
  ) => {
    const approvedItem = { ...img, isExternal: true };
    setPendingExternalImages((prev) => prev.filter((x) => x.url !== img.url));
    const nextImages = [...extractedWebImages];
    if (!nextImages.some((x) => x.url.split('?')[0].toLowerCase() === img.url.split('?')[0].toLowerCase())) {
      nextImages.push(approvedItem);
    }
    setExtractedWebImages(nextImages);
    if (!featuredImageUrl && approvedItem.url) {
      setFeaturedImageUrl(approvedItem.url);
    }
    if (attachNow) {
      const altText = String(approvedItem.alt || title || 'Story Image').replace(/"/g, '&quot;');
      const figHtml = `<figure class="wp-block-image size-large" style="margin: 26px 0; text-align: center;">\n  <img src="${approvedItem.url}" alt="${altText}" referrerpolicy="no-referrer" style="width: 100%; max-width: 840px; height: auto; border-radius: 12px; margin: 0 auto; display: block;" />\n  <figcaption style="font-size: 13px; color: #64748b; margin-top: 8px; font-style: italic;">${altText}</figcaption>\n</figure>`;
      setContent((prev) => (prev.includes(approvedItem.url) ? prev : `${prev}\n\n${figHtml}`));
      setEditorViewMode('preview');
    }
    setAiArticleStats((prev) =>
      prev
        ? {
            ...prev,
            originalImageCount: nextImages.filter((x) => !x.isExternal).length,
            externalImageCount: nextImages.filter((x) => x.isExternal).length,
          }
        : prev
    );
  };

  // Duyệt toàn bộ ảnh ngoài đang chờ duyệt
  const handleApproveAllPendingExternalImages = (attachNow: boolean = false) => {
    if (pendingExternalImages.length === 0) return;
    const seen = new Set(extractedWebImages.map((x) => x.url.split('?')[0].toLowerCase()));
    const merged = [...extractedWebImages];
    for (const im of pendingExternalImages) {
      const k = im.url.split('?')[0].toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        merged.push({ ...im, isExternal: true });
      }
    }
    setExtractedWebImages(merged);
    setPendingExternalImages([]);
    if (!featuredImageUrl && merged[0]?.url) {
      setFeaturedImageUrl(merged[0].url);
    }
    if (attachNow && content.trim()) {
      const updatedHtml = distributeAndAttachImagesToHtml(
        content,
        merged,
        title || 'Exclusive Story'
      );
      setContent(updatedHtml);
      setEditorViewMode('preview');
    }
    setAiArticleStats((prev) =>
      prev
        ? {
            ...prev,
            originalImageCount: merged.filter((x) => !x.isExternal).length,
            externalImageCount: merged.filter((x) => x.isExternal).length,
          }
        : prev
    );
  };

  // Loại bỏ / Không duyệt 1 ảnh ngoài
  const handleRejectPendingExternalImage = (imgUrl: string) => {
    setPendingExternalImages((prev) => prev.filter((x) => x.url !== imgUrl));
    setRejectedExternalUrls((prev) => (prev.includes(imgUrl) ? prev : [...prev, imgUrl]));
  };

  // Tìm và thay thế 2 video YouTube liên quan ở cuối bài viết theo đúng chủ đề, nhân vật và sự kiện đang viết
  const handleRefreshYoutubeVideos = async (excludeCurrentVideos: boolean = false) => {
    const sourceLink =
      aiSourceUrl.trim() ||
      extractFirstArticleUrl(aiTopic) ||
      extractFirstArticleUrl(content) ||
      extractFirstArticleUrl(title);
    const cleanTopicText = aiTopic.replace(/https?:\/\/[^\s"'<>]+/gi, '').trim();
    const strippedContentText = content
      .replace(/<h2[^>]*>🎬 (Video Liên Quan Đáng Chú Ý|Related Videos & Exclusive Moments)<\/h2>[\s\S]*$/i, ' ')
      .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const effectiveArticleText = [cleanTopicText, strippedContentText, excerpt.trim()]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 8000);
    const q =
      customYtQuery.trim() ||
      focusKeyword.trim() ||
      title.trim() ||
      cleanTopicText.slice(0, 120) ||
      sourceLink;
    if (!q && !sourceLink) {
      setPublishError('Vui lòng nhập tên nhân vật hoặc chủ đề để tìm 2 video YouTube liên quan!');
      return;
    }
    setSearchingYt(true);
    setPublishError(null);
    try {
      const res = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search_youtube',
          query: q,
          customQuery: customYtQuery.trim() || undefined,
          excludeVideoIds: excludeCurrentVideos
            ? Array.from(
                new Set([
                  ...attachedYoutubeVideos.map((v) => v.videoId).filter(Boolean),
                  ...rejectedYoutubeIds,
                ])
              )
            : [],
          sourceUrl: sourceLink || undefined,
          title: title.trim(),
          articleText: effectiveArticleText,
          existingImages: extractedWebImages,
          limit: 2,
        }),
      });
      const data = await safeParseApiJson(res);
      if (res.ok && data.ok && Array.isArray(data.videos) && data.videos.length > 0) {
        if (data.primaryPerson && !focusKeyword.trim()) {
          setFocusKeyword(String(data.primaryPerson));
        }
        setAttachedYoutubeVideos(data.videos);
        syncYoutubeVideosIntoContent(data.videos);
      } else {
        setPublishError('Không tìm thấy video YouTube phù hợp hơn. Bạn có thể nhập tên nhân vật / sự kiện cụ thể vào ô bên dưới.');
      }
    } catch (err: any) {
      setPublishError(err?.message || 'Không thể tìm video YouTube');
    } finally {
      setSearchingYt(false);
    }
  };

  // Xóa sạch các khối video YouTube cũ trong HTML (xử lý chính xác thẻ div lồng nhau) và đồng bộ lại danh sách video còn lại
  const stripYoutubeBlocksFromHtml = (html: string): string => {
    let out = html || '';
    // Gỡ từng khối <div class="wp-youtube-embed-box">...</div> theo cân bằng thẻ div
    while (true) {
      const match = /<div\b[^>]*class="[^"]*wp-youtube-embed-box[^"]*"[^>]*>/i.exec(out);
      if (!match || match.index === undefined) break;
      const startIdx = match.index;
      let cursor = startIdx + match[0].length;
      let depth = 1;
      const divTagRegex = /<\/?div\b[^>]*>/gi;
      divTagRegex.lastIndex = cursor;
      let endIdx = out.length;
      let tagMatch: RegExpExecArray | null;
      while ((tagMatch = divTagRegex.exec(out)) !== null) {
        if (tagMatch[0].startsWith('</')) {
          depth -= 1;
          if (depth === 0) {
            endIdx = tagMatch.index + tagMatch[0].length;
            break;
          }
        } else if (!tagMatch[0].endsWith('/>')) {
          depth += 1;
        }
      }
      out = `${out.slice(0, startIdx)}${out.slice(endIdx)}`;
    }
    return out
      .replace(
        /<h2[^>]*>\s*🎬\s*(Video Liên Quan Đáng Chú Ý|Related Videos & Exclusive Moments)\s*<\/h2>/gi,
        ''
      )
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  const syncYoutubeVideosIntoContent = (
    nextVideos: {
      videoId: string;
      title: string;
      watchUrl: string;
      embedUrl: string;
      thumbnailUrl: string;
    }[]
  ) => {
    setContent((prev) => {
      const cleaned = stripYoutubeBlocksFromHtml(prev);
      if (!nextVideos || nextVideos.length === 0) {
        return cleaned;
      }
      const headingText =
        aiLanguage === 'vi'
          ? '🎬 Video Liên Quan Đáng Chú Ý'
          : '🎬 Related Videos & Exclusive Moments';
      const videoBlocks = nextVideos
        .map((v, idx) => {
          const safeTitle = String(v.title || '').replace(/"/g, '&quot;');
          return `<div class="wp-youtube-embed-box" style="margin: 20px 0 28px 0;">
  <p><strong>Video #${idx + 1}: ${v.title}</strong></p>
  <figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio" style="margin: 12px 0;">
    <div class="wp-block-embed__wrapper" style="position: relative; width: 100%; padding-bottom: 56.25%; height: 0; overflow: hidden; border-radius: 12px; background: #000;">
      <iframe src="https://www.youtube.com/embed/${v.videoId}" title="${safeTitle}" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; border: 0;" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>
    </div>
  </figure>
  <p style="font-size: 13px; color: #475569;">👉 <a href="${v.watchUrl}" target="_blank" rel="noopener noreferrer">${
            aiLanguage === 'vi' ? 'Xem trực tiếp trên YouTube' : 'Watch on YouTube'
          }: ${v.title}</a></p>
</div>`;
        })
        .join('\n');

      return `${cleaned}\n\n<h2>${headingText}</h2>\n${videoBlocks}`;
    });
  };

  // Xóa bớt 1 video không cần thiết khỏi bài viết
  const handleRemoveYoutubeVideo = (idxToRemove: number) => {
    const removed = attachedYoutubeVideos[idxToRemove];
    const nextVideos = attachedYoutubeVideos.filter((_, idx) => idx !== idxToRemove);
    if (removed?.videoId) {
      setRejectedYoutubeIds((prev) =>
        prev.includes(removed.videoId) ? prev : [...prev, removed.videoId]
      );
    }
    setAttachedYoutubeVideos(nextVideos);
    syncYoutubeVideosIntoContent(nextVideos);
  };

  // Xóa toàn bộ video đang gắn ở cuối bài
  const handleClearAllYoutubeVideos = () => {
    const allIds = attachedYoutubeVideos.map((v) => v.videoId).filter(Boolean);
    if (allIds.length > 0) {
      setRejectedYoutubeIds((prev) => Array.from(new Set([...prev, ...allIds])));
    }
    setAttachedYoutubeVideos([]);
    syncYoutubeVideosIntoContent([]);
  };

  // Lưu bản nháp nội bộ
  const handleSaveLocalDraft = () => {
    if (!title.trim() && !content.trim()) return;
    const draft: LocalArticleDraft = {
      id: `draft-${Date.now()}`,
      title: title.trim() || 'Bài viết chưa đặt tiêu đề',
      slug,
      content,
      excerpt,
      focusKeyword,
      tags: tagsInput,
      categories: selectedCategories,
      featuredImageUrl,
      employeeCode: selectedEmployeeCode,
      updatedAt: new Date().toLocaleString('vi-VN'),
    };
    const next = [draft, ...localDrafts.slice(0, 19)];
    setLocalDrafts(next);
    try {
      localStorage.setItem(LOCAL_DRAFTS_KEY, JSON.stringify(next));
    } catch {}
  };

  const handleDeleteLocalDraft = (id: string) => {
    const next = localDrafts.filter((d) => d.id !== id);
    setLocalDrafts(next);
    try {
      localStorage.setItem(LOCAL_DRAFTS_KEY, JSON.stringify(next));
    } catch {}
  };

  // Làm mới form để viết bài mới
  const handleResetEditor = () => {
    setEditingPostId(undefined);
    setTitle('');
    setSlug('');
    setAutoSlug(true);
    setContent('');
    setExcerpt('');
    setFocusKeyword('');
    setTagsInput('');
    setFeaturedMediaId(0);
    setFeaturedImageUrl('');
    setFeaturedImageBase64('');
    setFeaturedImageAlt('');
    setPublishResult(null);
    setPublishError(null);
    setDuplicateCheckStatus(null);
  };

  // Kiểm tra trùng bài trực tiếp trên celeb24h.com: nếu đã có bài rồi thì tự động bổ sung theo văn phong mở rộng và update ngay bài cũ luôn + báo link cho NV
  const handleCheckDuplicateOnCeleb24h = async (autoSupplementIfFound: boolean = true) => {
    const sourceLink =
      aiSourceUrl.trim() ||
      extractFirstArticleUrl(aiTopic) ||
      extractFirstArticleUrl(content) ||
      extractFirstArticleUrl(title);
    const cleanTopic = aiTopic.replace(/https?:\/\/[^\s"'<>]+/gi, '').trim();
    const checkTitle = title.trim() || cleanTopic.split('\n')[0]?.trim() || '';
    const checkText = [cleanTopic, content.replace(/<[^>]*>/g, ' ').trim()]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 5000);

    if (!sourceLink && !checkTitle && !checkText) {
      setPublishError(
        'Vui lòng dán Link bài viết hoặc nhập Tiêu đề / Nội dung để kiểm tra trùng bài trên celeb24h.com!'
      );
      return;
    }

    setCheckingDuplicate(true);
    setPublishError(null);
    try {
      const res = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'check_duplicate',
          sourceUrl: sourceLink || undefined,
          title: checkTitle || undefined,
          slug: slug.trim() || undefined,
          articleText: checkText || undefined,
        }),
      });
      const data = await safeParseApiJson(res);
      if (res.ok && data.ok && data.duplicateFound && data.duplicate) {
        const dup = data.duplicate;
        setEditingPostId(Number(dup.id));
        setDuplicateCheckStatus({
          checked: true,
          duplicateFound: true,
          message: `⚠️ Phát hiện bài viết đã có trên celeb24h.com (ID #${dup.id}: "${dup.title}" — ${dup.oldWordCount || 0} từ). Đang tự động bổ sung theo văn phong mở rộng và update ngay bài cũ...`,
          post: {
            id: Number(dup.id),
            title: String(dup.title),
            slug: String(dup.slug),
            link: String(dup.link),
            oldWordCount: Number(dup.oldWordCount || 0),
            matchReason: String(dup.matchReason || 'Trùng bài trên celeb24h.com'),
            employeeCode: String(dup.employeeCode || selectedEmployeeCode),
          },
        });

        if (autoSupplementIfFound) {
          await handleGenerateSeoArticle(sourceLink ? 'from_url' : 'from_text');
        }
      } else {
        setDuplicateCheckStatus({
          checked: true,
          duplicateFound: false,
          message:
            '✅ Đã kiểm tra trên celeb24h.com: Chưa có bài viết này trên web chính — Bạn có thể bấm Mở Rộng Sát Bài Gốc & Đẩy Bài Mới!',
          post: null,
        });
      }
    } catch (err: any) {
      setPublishError(err?.message || 'Lỗi khi kiểm tra trùng bài trên celeb24h.com');
    } finally {
      setCheckingDuplicate(false);
    }
  };

  // Kiểm tra hoặc Tự động bổ sung những phần còn thiếu cho Link cũ trên domain celeb24h.com (hỗ trợ 1 hoặc nhiều link)
  const handleInspectOrUpdateOldCeleb24hLinks = async (
    autoApplyUpdate: boolean,
    overrideSingleUrl?: string
  ) => {
    const rawText = (overrideSingleUrl || oldCeleb24hLinksInput || aiSourceUrl || '').trim();
    if (!rawText) {
      setPublishError(
        'Vui lòng dán đường dẫn (Link) bài viết cũ trên domain celeb24h.com (VD: https://celeb24h.com/1159 hoặc https://celeb24h.com/slug-bai-viet) để kiểm tra & bổ sung những phần còn thiếu!'
      );
      return;
    }

    // Tách danh sách link (nếu người dùng gửi nhiều link mỗi dòng 1 link)
    const rawLines = rawText
      .split(/[\r\n]+/)
      .map((l) => l.trim())
      .filter(Boolean);
    const extractedTargets: string[] = [];
    for (const line of rawLines) {
      const urlMatches = line.match(/https?:\/\/[^\s"'<>]+/gi);
      if (urlMatches && urlMatches.length > 0) {
        for (const u of urlMatches) {
          const cleanU = u.replace(/[),.;]+$/, '');
          if (!extractedTargets.includes(cleanU)) extractedTargets.push(cleanU);
        }
      } else if (line) {
        if (!extractedTargets.includes(line)) extractedTargets.push(line);
      }
    }

    if (extractedTargets.length === 0) {
      setPublishError('Không tìm thấy đường dẫn celeb24h.com hợp lệ. Vui lòng kiểm tra lại!');
      return;
    }

    if (overrideSingleUrl) {
      setOldCeleb24hLinksInput(overrideSingleUrl);
      setAiMode('update_celeb24h');
      setActiveSubTab('editor');
    }

    if (autoApplyUpdate) {
      setUpdatingOldCeleb24h(true);
    } else {
      setInspectingOldCeleb24h(true);
    }
    setPublishError(null);

    const newReports: typeof oldCeleb24hReports = [];
    let lastSuccessData: any = null;

    // Fallback phía trình duyệt nếu API endpoint chưa nhận diện action inspect_old_celeb24h
    const runClientSideFallbackForCeleb24hLink = async (targetLink: string): Promise<any> => {
      const baseSite = 'https://celeb24h.com';
      let directId = 0;
      let slugCandidate = '';
      const trimmed = targetLink.trim();
      if (/^\d+$/.test(trimmed)) {
        directId = Number(trimmed);
      } else {
        try {
          const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
          const u = new URL(withProto);
          const pParam =
            u.searchParams.get('p') || u.searchParams.get('post') || u.searchParams.get('page_id');
          if (pParam && /^\d+$/.test(pParam)) {
            directId = Number(pParam);
          } else {
            const segs = u.pathname.split('/').filter(Boolean);
            const numSeg = segs.find((s) => /^\d+$/.test(s));
            if (numSeg && segs.length <= 2) {
              directId = Number(numSeg);
            }
            if (segs.length > 0) {
              const lastSeg = decodeURIComponent(segs[segs.length - 1]).replace(
                /\.(html|htm|php)$/i,
                ''
              );
              if (lastSeg && !/^\d+$/.test(lastSeg)) {
                slugCandidate = lastSeg;
              }
            }
          }
        } catch {
          slugCandidate = trimmed.replace(/^\/+|\/+$/g, '');
        }
      }

      let wpPost: any = null;
      if (directId > 0) {
        try {
          const r = await fetch(`${baseSite}/wp-json/wp/v2/posts/${directId}?_embed`);
          if (r.ok) wpPost = await r.json();
        } catch {}
      }
      if (!wpPost && (slugCandidate || directId > 0)) {
        try {
          const qSlug = slugCandidate || String(directId);
          const r = await fetch(
            `${baseSite}/wp-json/wp/v2/posts?slug=${encodeURIComponent(qSlug)}&_embed`
          );
          if (r.ok) {
            const arr = await r.json();
            if (Array.isArray(arr) && arr[0]?.id) wpPost = arr[0];
          }
        } catch {}
      }
      if (!wpPost) {
        const matchedLocal = remotePosts.find(
          (p) =>
            (directId > 0 && p.id === directId) ||
            (slugCandidate && p.slug.toLowerCase() === slugCandidate.toLowerCase()) ||
            p.link.replace(/\/+$/, '') === trimmed.replace(/\/+$/, '')
        );
        if (matchedLocal) {
          wpPost = {
            id: matchedLocal.id,
            title: { rendered: matchedLocal.title },
            slug: matchedLocal.slug,
            link: matchedLocal.link,
            status: matchedLocal.status,
            content: { rendered: matchedLocal.content },
            excerpt: { rendered: matchedLocal.excerpt },
            categories: matchedLocal.categories,
            featured_media: matchedLocal.featuredMediaId,
            _embedded: matchedLocal.featuredImageUrl
              ? { 'wp:featuredmedia': [{ source_url: matchedLocal.featuredImageUrl }] }
              : undefined,
          };
        }
      }

      if (!wpPost || !wpPost.id) {
        throw new Error(
          `Không tìm thấy bài viết tương ứng trên celeb24h.com với đường dẫn: "${targetLink}". Vui lòng kiểm tra lại link!`
        );
      }

      const decodeHtml = (str: string) =>
        String(str || '')
          .replace(/&#8217;/g, '’')
          .replace(/&#8216;/g, '‘')
          .replace(/&#8220;/g, '“')
          .replace(/&#8221;/g, '”')
          .replace(/&#8211;/g, '–')
          .replace(/&#8212;/g, '—')
          .replace(/&#038;|&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/&#039;/g, "'");

      const stripTags = (html: string) =>
        decodeHtml(
          String(html || '')
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
        )
          .replace(/\s+/g, ' ')
          .trim();

      const postId = Number(wpPost.id);
      const postTitle = decodeHtml(
        typeof wpPost.title === 'object'
          ? wpPost.title.raw || wpPost.title.rendered || ''
          : String(wpPost.title || '')
      ).trim();
      const postSlug = String(wpPost.slug || '');
      const postLink = String(wpPost.link || `${baseSite}/${postId}`).replace(/\/+$/, '');
      const postStatus = String(wpPost.status || 'publish');
      const rawContentHtml = String(
        typeof wpPost.content === 'object'
          ? wpPost.content.rendered || wpPost.content.raw || ''
          : wpPost.content || ''
      );
      const rawExcerpt = stripTags(
        typeof wpPost.excerpt === 'object'
          ? wpPost.excerpt.raw || wpPost.excerpt.rendered || ''
          : String(wpPost.excerpt || '')
      );
      const postCategories: number[] =
        Array.isArray(wpPost.categories) && wpPost.categories.length > 0
          ? wpPost.categories.map(Number)
          : [2];
      const existingTagIds: number[] = Array.isArray(wpPost.tags)
        ? wpPost.tags.map(Number).filter((id: number) => id > 0)
        : [];
      const featuredMediaId = Number(wpPost.featured_media || 0);
      const featuredImageUrl = String(
        wpPost._embedded?.['wp:featuredmedia']?.[0]?.source_url || ''
      );

      const plainText = stripTags(rawContentHtml);
      const oldWordCount = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0;
      const oldParagraphCount = (rawContentHtml.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || []).length;
      const oldH2Count = (rawContentHtml.match(/<h[23]\b[^>]*>[\s\S]*?<\/h[23]>/gi) || []).length;

      const inlineImgs: Array<{
        url: string;
        alt: string;
        isFeatured?: boolean;
        isExternal?: boolean;
      }> = [];
      const seenImgs = new Set<string>();
      const imgReg = /<img\b[^>]*src=["']([^"']+)["'][^>]*>/gi;
      let imMatch: RegExpExecArray | null;
      while ((imMatch = imgReg.exec(rawContentHtml)) !== null) {
        const u = String(imMatch[1] || '').trim();
        if (!u || seenImgs.has(u.split('?')[0].toLowerCase())) continue;
        seenImgs.add(u.split('?')[0].toLowerCase());
        const altM = imMatch[0].match(/alt=["']([^"']*)["']/i);
        inlineImgs.push({
          url: u,
          alt: decodeHtml(altM?.[1] || postTitle),
          isFeatured: inlineImgs.length === 0,
          isExternal: false,
        });
      }
      const oldInlineImageCount = inlineImgs.length;

      const existingYtVideos: RelatedYouTubeVideo[] = [];
      const seenYt = new Set<string>();
      const ytReg = /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/gi;
      let ymMatch: RegExpExecArray | null;
      while ((ymMatch = ytReg.exec(rawContentHtml)) !== null) {
        const vid = ymMatch[1];
        if (vid && !seenYt.has(vid)) {
          seenYt.add(vid);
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
      const trackingLink = `${postLink}${postLink.includes('?') ? '&' : '?'}${selectedEmployeeCode}`;

      if (!autoApplyUpdate) {
        return {
          ok: true,
          mode: 'inspect_only',
          postId,
          title: postTitle,
          slug: postSlug,
          link: postLink,
          trackingLink,
          status: postStatus,
          employeeCode: selectedEmployeeCode,
          categories: postCategories,
          featuredMediaId,
          featuredImageUrl: featuredImageUrl || inlineImgs[0]?.url || '',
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
          extractedImages: inlineImgs,
          youtubeVideos: existingYtVideos,
          supplementedItems: [],
        };
      }

      // Chế độ autoApplyUpdate: Chỉ bổ sung những phần còn thiếu và UPDATE TRỰC TIẾP lên chính postId cũ trên celeb24h.com (tuyệt đối không tạo link mới!)
      const supplementedItems: string[] = [];
      let finalHtml = rawContentHtml;
      let finalExcerpt = rawExcerpt;
      let finalImgs = [...inlineImgs];
      let finalVids = [...existingYtVideos];
      let finalTags: string[] = [];

      const shouldExpandOrAddH2 =
        (isContentShort && oldCeleb24hOptions.expandContent) ||
        (isMissingH2 && oldCeleb24hOptions.addHeadingsH2);

      if (shouldExpandOrAddH2) {
        const aiRes = await fetch('/api/wp-publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'ai_write',
            mode: oldCeleb24hRefSourceUrl.trim() ? 'from_url' : 'rewrite',
            sourceUrl: oldCeleb24hRefSourceUrl.trim() || undefined,
            topic: postTitle,
            existingTitle: postTitle,
            existingContent: rawContentHtml,
            existingImages: inlineImgs,
            language: aiLanguage,
            employeeCode: selectedEmployeeCode,
            autoUpdateIfDuplicate: false,
          }),
        });
        const aiData = await safeParseApiJson(aiRes);
        if (aiData && aiData.contentHtml) {
          finalHtml = String(aiData.contentHtml);
        }
        if (aiData && aiData.excerpt && isMissingExcerpt && oldCeleb24hOptions.addExcerptAndTags) {
          finalExcerpt = String(aiData.excerpt);
          supplementedItems.push(
            `Bổ sung Mô tả ngắn chuẩn SEO (Meta Excerpt: ${finalExcerpt.length} ký tự)`
          );
        }
        if (Array.isArray(aiData?.extractedImages) && aiData.extractedImages.length > 0) {
          const seen = new Set(finalImgs.map((im) => im.url.split('?')[0].toLowerCase()));
          for (const im of aiData.extractedImages) {
            const k = String(im?.url || '').split('?')[0].toLowerCase();
            if (k && !seen.has(k)) {
              seen.add(k);
              finalImgs.push({
                url: String(im.url),
                alt: String(im.alt || postTitle),
                isFeatured: finalImgs.length === 0,
                isExternal: Boolean(im.isExternal),
              });
            }
          }
        }
        if (Array.isArray(aiData?.youtubeVideos) && aiData.youtubeVideos.length > 0) {
          for (const v of aiData.youtubeVideos) {
            if (v?.videoId && !finalVids.some((ev) => ev.videoId === v.videoId)) {
              finalVids.push(v);
            }
          }
        }
        if (Array.isArray(aiData?.tags) && aiData.tags.length > 0) {
          finalTags = aiData.tags.map(String);
        }
      }

      // Nếu bài cũ còn thiếu ảnh (< 5 ảnh) -> tìm bù thêm ảnh cùng nhân vật/bối cảnh để đủ 5–6 ảnh
      if (finalImgs.length < 5 && oldCeleb24hOptions.addMissingImages) {
        try {
          const neededExt = Math.max(1, 6 - finalImgs.length);
          const extRes = await fetch('/api/wp-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'search_external_images',
              forceExternalSearch: true,
              query: postTitle,
              title: postTitle,
              articleText: plainText.slice(0, 4000),
              existingImages: finalImgs,
              limit: neededExt,
            }),
          });
          const extData = await safeParseApiJson(extRes);
          const extList = Array.isArray(extData?.externalImages)
            ? extData.externalImages
            : Array.isArray(extData?.images)
            ? extData.images
            : [];
          const seen = new Set(finalImgs.map((im) => im.url.split('?')[0].toLowerCase()));
          for (const ext of extList) {
            const k = String(ext?.url || '').split('?')[0].toLowerCase();
            if (k && !seen.has(k)) {
              seen.add(k);
              finalImgs.push({
                url: String(ext.url),
                alt: String(ext.alt || postTitle),
                isFeatured: finalImgs.length === 0,
                isExternal: true,
              });
            }
          }
        } catch {}
      }

      if (finalImgs.length > oldInlineImageCount) {
        supplementedItems.push(
          `Bổ sung thêm ${finalImgs.length - oldInlineImageCount} ảnh minh họa còn thiếu (${oldInlineImageCount} → ${finalImgs.length} ảnh trong bài)`
        );
      }

      // Gắn toàn bộ bộ ảnh (ảnh cũ + ảnh mới bù thêm) xen kẽ vào giữa các đoạn văn của bài
      if (finalImgs.length > 0) {
        const currentImgCountInHtml = (finalHtml.match(/<img\b[^>]*>/gi) || []).length;
        if (currentImgCountInHtml < finalImgs.length) {
          const strippedFigs = finalHtml
            .replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi, '')
            .replace(/<p>\s*<img\b[^>]*>\s*<\/p>/gi, '');
          finalHtml = distributeAndAttachImagesToHtml(strippedFigs, finalImgs, postTitle);
        }
      }

      // Nếu bài cũ còn thiếu Video YouTube (< 2 video) -> tìm bù thêm cho đủ 2 Video YouTube cuối bài
      if (finalVids.length < 2 && oldCeleb24hOptions.addYoutubeVideos) {
        try {
          const ytRes = await fetch('/api/wp-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'search_youtube',
              query: postTitle,
              title: postTitle,
              articleText: plainText.slice(0, 4000),
              excludeVideoIds: finalVids.map((v) => v.videoId),
              limit: 2 - finalVids.length,
            }),
          });
          const ytData = await safeParseApiJson(ytRes);
          if (Array.isArray(ytData?.videos)) {
            for (const v of ytData.videos) {
              if (v?.videoId && !finalVids.some((ev) => ev.videoId === v.videoId)) {
                finalVids.push(v);
              }
            }
          }
        } catch {}
      }

      if (finalVids.length > oldYoutubeCount) {
        supplementedItems.push(
          `Gắn bổ sung ${finalVids.length - oldYoutubeCount} Video YouTube liên quan ở cuối bài (${oldYoutubeCount} → ${finalVids.length} video)`
        );
      }

      // Đảm bảo khối 2 Video YouTube có mặt ở cuối bài viết
      if (finalVids.length > 0 && oldCeleb24hOptions.addYoutubeVideos) {
        const currentYtInHtml = (finalHtml.match(/youtube\.com\/embed\//gi) || []).length;
        if (currentYtInHtml < finalVids.length) {
          const headingText =
            aiLanguage === 'vi'
              ? '🎬 Video Liên Quan Đáng Chú Ý'
              : '🎬 Related Videos & Exclusive Moments';
          const videoBlocks = finalVids
            .slice(0, 2)
            .map((v, idx) => {
              const safeTitle = String(v.title || postTitle).replace(/"/g, '&quot;');
              return `<div class="wp-youtube-embed-box" style="margin: 20px 0 28px 0;">
  <p style="margin-bottom: 10px;"><strong>Video #${idx + 1}: ${v.title}</strong></p>
  <figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio" style="margin: 12px 0;">
    <div class="wp-block-embed__wrapper" style="position: relative; width: 100%; padding-bottom: 56.25%; height: 0; overflow: hidden; border-radius: 12px; background: #000;">
      <iframe src="https://www.youtube.com/embed/${v.videoId}" title="${safeTitle}" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; border: 0;" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>
    </div>
  </figure>
  <p style="font-size: 13px; color: #475569;">👉 <a href="${v.watchUrl}" target="_blank" rel="noopener noreferrer">${
                aiLanguage === 'vi' ? 'Xem trực tiếp trên YouTube' : 'Watch on YouTube'
              }: ${v.title}</a></p>
</div>`;
            })
            .join('\n\n');
          const cleanedHtmlWithoutOldYt = finalHtml
            .replace(
              /<h2[^>]*>\s*🎬\s*(Video Liên Quan Đáng Chú Ý|Related Videos & Exclusive Moments)\s*<\/h2>[\s\S]*$/i,
              ''
            )
            .trim();
          finalHtml = `${cleanedHtmlWithoutOldYt}\n\n<h2 style="margin: 32px 0 16px 0; font-weight: 800;">${headingText}</h2>\n\n${videoBlocks}`;
        }
      }

      // Cập nhật trực tiếp lên CHÍNH BÀI CŨ (postId) trên celeb24h.com — giữ nguyên postId, postTitle, postSlug và link cũ!
      const pubRes = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'publish',
          postId,
          title: postTitle,
          content: finalHtml,
          excerpt: finalExcerpt,
          slug: postSlug,
          status: 'publish',
          categories: postCategories,
          tags: finalTags.length > 0 ? finalTags : undefined,
          employeeCode: selectedEmployeeCode,
          featuredMediaId: featuredMediaId > 0 ? featuredMediaId : undefined,
          featuredImageUrl: featuredImageUrl || finalImgs[0]?.url || undefined,
          extractedImages: finalImgs,
        }),
      });
      const pubData = await safeParseApiJson(pubRes);
      if (!pubRes.ok || !pubData.ok) {
        throw new Error(pubData.error || `Không thể cập nhật bài #${postId} trên celeb24h.com`);
      }

      const newWordCount = stripTags(finalHtml).split(/\s+/).filter(Boolean).length;
      const newParagraphCount = (finalHtml.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || []).length;
      const newH2Count = (finalHtml.match(/<h[23]\b[^>]*>/gi) || []).length;
      const newInlineImageCount = Math.max(
        (finalHtml.match(/<img\b[^>]*>/gi) || []).length,
        finalImgs.length
      );

      if (isContentShort && newWordCount > oldWordCount) {
        supplementedItems.unshift(
          `Mở rộng nội dung chuẩn SEO từ ${oldWordCount.toLocaleString('vi-VN')} từ → ${newWordCount.toLocaleString('vi-VN')} từ (${newParagraphCount} đoạn văn 40–50 từ)`
        );
      }
      if (isMissingH2 && newH2Count > oldH2Count) {
        supplementedItems.push(
          `Bổ sung cấu trúc thẻ tiêu đề phụ H2 chuẩn SEO (${oldH2Count} → ${newH2Count} thẻ H2)`
        );
      }
      if (isMissingTags && finalTags.length > 0) {
        supplementedItems.push(
          `Tự động gắn ${finalTags.length} thẻ Tags SEO (${finalTags.join(', ')})`
        );
      }

      return {
        ok: true,
        mode: 'updated_old_post',
        postId,
        title: postTitle,
        slug: postSlug,
        link: postLink,
        trackingLink,
        status: 'publish',
        employeeCode: selectedEmployeeCode,
        categories: postCategories,
        featuredMediaId,
        featuredImageUrl: featuredImageUrl || finalImgs[0]?.url || '',
        tags: finalTags,
        oldWordCount,
        newWordCount,
        oldParagraphCount,
        newParagraphCount,
        oldH2Count,
        newH2Count,
        oldInlineImageCount,
        newInlineImageCount,
        oldYoutubeCount,
        newYoutubeCount: finalVids.length,
        hasFeaturedImage: true,
        hasExcerpt: Boolean(finalExcerpt),
        hasTags: finalTags.length > 0 || !isMissingTags,
        missingChecks,
        totalMissingCount,
        supplementedItems:
          supplementedItems.length > 0
            ? supplementedItems
            : [
                `Đã cập nhật bổ sung trực tiếp trên bài cũ #${postId} (${postLink}) — giữ nguyên link gốc!`,
              ],
        contentHtml: finalHtml,
        excerpt: finalExcerpt,
        extractedImages: finalImgs,
        youtubeVideos: finalVids,
        updatedPost: {
          ...(pubData.post || {}),
          id: postId,
          title: postTitle,
          link: postLink,
          trackingLink,
          status: 'publish',
          employeeCode: selectedEmployeeCode,
          wasDuplicateUpdated: true,
          duplicateMatchReason: `Cập nhật trực tiếp trên chính bài cũ #${postId} (${postLink}) — không tạo link mới`,
          oldWordCount,
          newWordCount,
        },
      };
    };

    try {
      for (const targetLink of extractedTargets) {
        // Luôn đọc trực tiếp bài cũ trên celeb24h.com qua GET để lấy chính xác postId và chỉ update lên đúng postId đó (tuyệt đối không gửi POST tạo bài mới!)
        const data = await runClientSideFallbackForCeleb24hLink(targetLink);

        lastSuccessData = data;
        newReports.push({
          postId: Number(data.postId),
          title: String(data.title || ''),
          slug: String(data.slug || ''),
          link: String(data.link || ''),
          trackingLink: String(data.trackingLink || data.link || ''),
          status: String(data.status || 'publish'),
          employeeCode: String(data.employeeCode || selectedEmployeeCode),
          mode: data.mode === 'updated_old_post' ? 'updated_old_post' : 'inspect_only',
          oldWordCount: Number(data.oldWordCount || 0),
          newWordCount: data.newWordCount !== undefined ? Number(data.newWordCount) : undefined,
          oldParagraphCount: Number(data.oldParagraphCount || 0),
          newParagraphCount:
            data.newParagraphCount !== undefined ? Number(data.newParagraphCount) : undefined,
          oldH2Count: Number(data.oldH2Count || 0),
          newH2Count: data.newH2Count !== undefined ? Number(data.newH2Count) : undefined,
          oldInlineImageCount: Number(data.oldInlineImageCount || 0),
          newInlineImageCount:
            data.newInlineImageCount !== undefined ? Number(data.newInlineImageCount) : undefined,
          oldYoutubeCount: Number(data.oldYoutubeCount || 0),
          newYoutubeCount:
            data.newYoutubeCount !== undefined ? Number(data.newYoutubeCount) : undefined,
          hasFeaturedImage: Boolean(data.hasFeaturedImage ?? data.featuredImageUrl),
          hasExcerpt: Boolean(data.hasExcerpt ?? data.excerpt),
          hasTags: Boolean(data.hasTags ?? (Array.isArray(data.tags) && data.tags.length > 0)),
          totalMissingCount: Number(data.totalMissingCount || 0),
          missingChecks: Array.isArray(data.missingChecks) ? data.missingChecks : [],
          supplementedItems: Array.isArray(data.supplementedItems) ? data.supplementedItems : [],
        });
      }

      setOldCeleb24hReports(newReports);

      // Nạp bài viết vừa kiểm tra / vừa bổ sung vào trình soạn thảo để xem trực quan ngay
      if (lastSuccessData) {
        setEditingPostId(Number(lastSuccessData.postId));
        if (lastSuccessData.title) setTitle(String(lastSuccessData.title));
        if (lastSuccessData.slug) {
          setSlug(String(lastSuccessData.slug));
          setAutoSlug(false);
        }
        if (lastSuccessData.contentHtml) setContent(String(lastSuccessData.contentHtml));
        if (lastSuccessData.excerpt) setExcerpt(String(lastSuccessData.excerpt));
        if (lastSuccessData.focusKeyword) setFocusKeyword(String(lastSuccessData.focusKeyword));
        if (Array.isArray(lastSuccessData.tags) && lastSuccessData.tags.length > 0) {
          setTagsInput(lastSuccessData.tags.join(', '));
        }
        if (Array.isArray(lastSuccessData.categories) && lastSuccessData.categories.length > 0) {
          setSelectedCategories(lastSuccessData.categories.map(Number));
        }
        if (lastSuccessData.featuredMediaId) {
          setFeaturedMediaId(Number(lastSuccessData.featuredMediaId));
        }
        if (lastSuccessData.featuredImageUrl) {
          setFeaturedImageUrl(String(lastSuccessData.featuredImageUrl));
          setFeaturedImageBase64('');
        }
        if (Array.isArray(lastSuccessData.extractedImages)) {
          setExtractedWebImages(lastSuccessData.extractedImages);
        }
        if (Array.isArray(lastSuccessData.youtubeVideos)) {
          setAttachedYoutubeVideos(lastSuccessData.youtubeVideos);
        }

        if (autoApplyUpdate && lastSuccessData.updatedPost) {
          setPublishResult(lastSuccessData.updatedPost);
          setAiArticleStats({
            wordCount: Number(lastSuccessData.newWordCount || lastSuccessData.oldWordCount || 2500),
            paragraphCount: Number(
              lastSuccessData.newParagraphCount || lastSuccessData.oldParagraphCount || 45
            ),
            originalImageCount: Number(lastSuccessData.originalImageCount || 0),
            externalImageCount: Number(lastSuccessData.externalImageCount || 0),
          });
          fetchRemoteWpData();
        }
        setEditorViewMode('preview');
      }
    } catch (err: any) {
      setPublishError(
        err?.message || 'Lỗi khi kiểm tra / cập nhật bài viết cũ trên celeb24h.com'
      );
    } finally {
      setInspectingOldCeleb24h(false);
      setUpdatingOldCeleb24h(false);
    }
  };

  // Nạp bài viết từ danh sách vào trình soạn thảo để chỉnh sửa
  const handleLoadRemotePostToEdit = (post: WpRemotePostItem) => {
    setEditingPostId(post.id);
    setTitle(post.title);
    setSlug(post.slug);
    setAutoSlug(false);
    setContent(post.content);
    setExcerpt(post.excerpt);
    setSelectedCategories(post.categories.length > 0 ? post.categories : [2]);
    if (isAdmin && post.employeeCode) {
      setSelectedEmployeeCode(post.employeeCode);
    }
    setFeaturedMediaId(post.featuredMediaId || 0);
    setFeaturedImageUrl(post.featuredImageUrl || '');
    setFeaturedImageBase64('');
    setPublishStatus(post.status === 'draft' ? 'draft' : 'publish');
    setPublishResult(null);
    setPublishError(null);

    // Tự động trích xuất toàn bộ ảnh đang có trong nội dung bài viết để hiển thị lên khay quản lý ảnh
    const parsedImgs: { url: string; alt: string; isFeatured?: boolean; isExternal?: boolean }[] = [];
    const seen = new Set<string>();
    const imgTagRegex = /<img\b[^>]+src=["']([^"']+)["'][^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = imgTagRegex.exec(post.content || '')) !== null) {
      const u = m[1].trim();
      if (!u || seen.has(u)) continue;
      seen.add(u);
      const altM = m[0].match(/\balt=["']([^"']*)["']/i);
      parsedImgs.push({
        url: u,
        alt: altM ? altM[1] : post.title,
        isFeatured: parsedImgs.length === 0,
        isExternal: false,
      });
    }
    if (post.featuredImageUrl && !seen.has(post.featuredImageUrl)) {
      parsedImgs.unshift({
        url: post.featuredImageUrl,
        alt: post.title,
        isFeatured: true,
        isExternal: false,
      });
    }
    setExtractedWebImages(parsedImgs);
    setCustomExtImageQuery('');
    setExtQueryUserEdited(false);
    setDetectedExtActors(null);
    setPendingExternalImages([]);
    setRejectedExternalUrls([]);
    setExtImageNotice(null);
    setEditorViewMode('preview');
    setActiveSubTab('editor');
  };

  // Đẩy bài viết lên Website (celeb24h.com / WordPress / Webhook)
  const handlePublishToWebsite = async (overrideStatus?: 'publish' | 'draft') => {
    let pubTitle = title.trim();
    let pubContent = content.trim();
    let pubExcerpt = excerpt.trim();
    let pubSlug = slug.trim();
    let pubFeaturedUrl = featuredImageUrl;

    const detectedLinkForPub =
      aiSourceUrl.trim() ||
      extractFirstArticleUrl(aiTopic) ||
      extractFirstArticleUrl(content) ||
      extractFirstArticleUrl(title);

    const isStaleFallbackDraft =
      /Across the paragraphs and illustrative photographs of the report, the story of/i.test(
        pubContent
      ) ||
      (!/<img\b/i.test(pubContent) && extractedWebImages.length === 0 && Boolean(detectedLinkForPub));

    // Nếu người dùng vừa dán link web (hoặc đoạn nội dung) rồi bấm "Đẩy Bài Lên Web" luôn mà chưa bấm nút "Viết Lại Chuẩn SEO", hoặc bài nháp cũ chưa có ảnh, tự động chạy viết bài & lấy ảnh trước!
    if (
      ((!pubTitle || !pubContent || isStaleFallbackDraft) &&
        (detectedLinkForPub || aiTopic.trim() || pubTitle))
    ) {
      const autoGenerated = await handleGenerateSeoArticle(
        detectedLinkForPub ? 'from_url' : 'from_text'
      );
      if (autoGenerated) {
        pubTitle = autoGenerated.title.trim();
        pubContent = autoGenerated.contentHtml.trim();
        pubExcerpt = autoGenerated.excerpt.trim();
        pubSlug = autoGenerated.slug.trim();
        pubFeaturedUrl = autoGenerated.featuredImageUrl;
      }
    }

    if (!pubTitle) {
      setPublishError('Vui lòng nhập tiêu đề bài viết (hoặc dán Link web ở mục 1) trước khi đẩy lên website!');
      return;
    }
    if (!pubContent) {
      setPublishError('Vui lòng nhập nội dung bài viết (hoặc bấm "Viết Lại Chuẩn SEO") trước khi đẩy lên website!');
      return;
    }

    const finalStatus = overrideStatus || publishStatus;
    setIsPublishing(true);
    setPublishError(null);
    setPublishResult(null);

    try {
      // Chuẩn hóa nội dung: nếu người dùng gõ văn bản thuần không có thẻ <p>, tự động bọc đoạn
      let formattedContent =
        pubContent.includes('<p') || pubContent.includes('<h') || pubContent.includes('<div')
          ? pubContent
          : pubContent
              .split(/\n\s*\n/)
              .map((para) => `<p style="margin: 0 0 22px 0; line-height: 1.85;">${para.trim().replace(/\n/g, '<br />')}</p>`)
              .join('\n\n');

      // Nếu trong bài viết chưa có thẻ <img mà đã có danh sách ảnh lấy được, tự động gắn toàn bộ ảnh vào giữa các đoạn bài viết!
      if (!/<img\b/i.test(formattedContent) && extractedWebImages.length > 0) {
        formattedContent = distributeAndAttachImagesToHtml(
          formattedContent,
          extractedWebImages,
          pubTitle
        );
        setContent(formattedContent);
      }

      const tagList = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      // Nếu người dùng đang thao tác với link trên domain celeb24h.com mà chưa có editingPostId, bắt buộc dò ID bài cũ để update trực tiếp, tuyệt đối không tạo bài mới!
      let targetPostIdToPublish = editingPostId;
      const candidateCeleb24hLink = [
        oldCeleb24hLinksInput.trim().split(/[\r\n]+/)[0]?.trim(),
        detectedLinkForPub,
      ].find((u) => u && /(?:^|\/\/)(?:www\.)?celeb24h\.com(?:\/|$)/i.test(u));

      if (!targetPostIdToPublish && candidateCeleb24hLink) {
        try {
          const u = new URL(
            /^https?:\/\//i.test(candidateCeleb24hLink)
              ? candidateCeleb24hLink
              : `https://${candidateCeleb24hLink}`
          );
          const pParam = u.searchParams.get('p') || u.searchParams.get('post');
          const segs = u.pathname.split('/').filter(Boolean);
          const numSeg = segs.find((s) => /^\d+$/.test(s));
          if (pParam && /^\d+$/.test(pParam)) {
            targetPostIdToPublish = Number(pParam);
          } else if (numSeg && segs.length <= 2) {
            targetPostIdToPublish = Number(numSeg);
          } else if (segs.length > 0) {
            const lastSeg = decodeURIComponent(segs[segs.length - 1]).replace(
              /\.(html|htm|php)$/i,
              ''
            );
            const r = await fetch(
              `https://celeb24h.com/wp-json/wp/v2/posts?slug=${encodeURIComponent(lastSeg)}`
            );
            if (r.ok) {
              const arr = await r.json();
              if (Array.isArray(arr) && arr[0]?.id) {
                targetPostIdToPublish = Number(arr[0].id);
              }
            }
          }
          if (targetPostIdToPublish) {
            setEditingPostId(targetPostIdToPublish);
          }
        } catch {}

        if (!targetPostIdToPublish) {
          throw new Error(
            `Không tìm thấy ID bài viết cũ từ đường dẫn "${candidateCeleb24hLink}". Bài cũ trên celeb24h.com chỉ được update trên chính bài đó, hệ thống đã chặn tạo link mới!`
          );
        }
      }

      const res = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'publish',
          postId: targetPostIdToPublish,
          title: pubTitle,
          content: formattedContent,
          excerpt: pubExcerpt,
          slug: pubSlug || undefined,
          status: finalStatus,
          categories:
            selectedCategories.length > 0
              ? selectedCategories
              : targetConfig.targetMode === 'default_wp'
              ? [2]
              : [],
          tags: tagList,
          employeeCode: selectedEmployeeCode,
          featuredMediaId: featuredMediaId || undefined,
          featuredImageBase64: featuredImageBase64 || undefined,
          featuredImageUrl:
            !featuredImageBase64 && pubFeaturedUrl && !pubFeaturedUrl.startsWith('data:')
              ? pubFeaturedUrl
              : extractedWebImages[0]?.url || undefined,
          featuredImageAlt: featuredImageAlt.trim() || pubTitle,
          sourceUrl: detectedLinkForPub || undefined,
          extractedImages: extractedWebImages,
          targetMode: targetConfig.targetMode,
          yieldStudioDomainId: targetConfig.yieldStudioDomainId || undefined,
          customWpUrl: targetConfig.customWpUrl,
          customWpLoginUrl: targetConfig.customWpLoginUrl,
          customWpUser: targetConfig.customWpUser,
          customWpAppPassword: targetConfig.customWpAppPassword,
          webhookUrl: targetConfig.webhookUrl,
          webhookSecret: targetConfig.webhookSecret,
        }),
      });

      const data = await safeParseApiJson(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Không thể đẩy bài viết lên website');
      }

      setPublishResult(data.post);
      if (data.post?.id) {
        setEditingPostId(Number(data.post.id));
      }
      // Làm mới danh sách bài viết trên web
      fetchRemoteWpData();
    } catch (err: any) {
      setPublishError(err?.message || 'Lỗi khi đẩy bài viết lên website');
    } finally {
      setIsPublishing(false);
    }
  };

  // Phân tích điểm SEO trực tiếp (0 - 100 điểm)
  const seoAnalysis = useMemo(() => {
    const plainText = content.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const words = plainText ? plainText.split(' ').length : 0;
    const readingMinutes = Math.max(1, Math.ceil(words / 200));
    const titleLen = title.trim().length;
    const excerptLen = excerpt.trim().length;
    const hasH2H3 = /<h[23][^>]*>/i.test(content);
    const hasFeaturedImg = Boolean(featuredImageUrl || featuredMediaId > 0);
    const kw = focusKeyword.trim().toLowerCase();
    const kwInTitle = kw ? title.toLowerCase().includes(kw) : titleLen >= 25;
    const kwInContent = kw ? plainText.toLowerCase().includes(kw) : words >= 100;

    const checks = [
      {
        label: 'Độ dài tiêu đề chuẩn SEO (35 - 75 ký tự)',
        passed: titleLen >= 35 && titleLen <= 85,
        detail: `${titleLen} ký tự`,
        points: 20,
      },
      {
        label: kw
          ? `Từ khóa chính "${focusKeyword}" xuất hiện trong tiêu đề & nội dung`
          : 'Mật độ từ khóa & chủ đề rõ ràng',
        passed: kwInTitle && kwInContent,
        detail: kw ? (kwInTitle ? 'Đã có từ khóa' : 'Thiếu từ khóa ở tiêu đề') : 'Tự động',
        points: 20,
      },
      {
        label: 'Độ dài nội dung bài viết (>= 150 từ)',
        passed: words >= 150,
        detail: `${words} từ (~${readingMinutes} phút đọc)`,
        points: 20,
      },
      {
        label: 'Cấu trúc thẻ tiêu đề phụ (H2 / H3)',
        passed: hasH2H3,
        detail: hasH2H3 ? 'Đã có thẻ H2/H3' : 'Nên thêm thẻ H2/H3',
        points: 15,
      },
      {
        label: 'Ảnh đại diện bài viết (Featured Image)',
        passed: hasFeaturedImg,
        detail: hasFeaturedImg ? 'Đã chọn ảnh đại diện' : 'Chưa có ảnh đại diện',
        points: 15,
      },
      {
        label: 'Mô tả Meta Description / Excerpt (50 - 170 ký tự)',
        passed: excerptLen >= 50 && excerptLen <= 200,
        detail: `${excerptLen} ký tự`,
        points: 10,
      },
    ];

    const imageCount = (content.match(/<img\b[^>]*>/gi) || []).length;
    const score = checks.reduce((sum, c) => sum + (c.passed ? c.points : 0), 0);
    return {
      score,
      words,
      readingMinutes,
      imageCount,
      checks,
    };
  }, [title, content, excerpt, focusKeyword, featuredImageUrl, featuredMediaId]);

  // Lọc danh sách bài viết từ celeb24h.com
  const filteredRemotePosts = useMemo(() => {
    return remotePosts.filter((p) => {
      if (postFilterEmployee !== 'ALL' && p.employeeCode !== postFilterEmployee) {
        return false;
      }
      if (postFilterCategory !== 'ALL' && !p.categories.includes(Number(postFilterCategory))) {
        return false;
      }
      if (postSearch.trim()) {
        const q = postSearch.trim().toLowerCase();
        return (
          p.title.toLowerCase().includes(q) ||
          p.link.toLowerCase().includes(q) ||
          String(p.id).includes(q)
        );
      }
      return true;
    });
  }, [remotePosts, postFilterEmployee, postFilterCategory, postSearch]);

  return (
    <div className="max-w-[1700px] mx-auto px-3 sm:px-6 py-5 space-y-5">
      {/* HEADER BANNER & THANH MENU ĐIỀU HƯỚNG KHOA HỌC: WEBPUBLISH STUDIO */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start space-x-3.5">
            <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-black text-xl shadow-sm shrink-0">
              W
            </div>
            <div>
              <div className="space-y-1">
                <h1 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                  Bảng 11: WebPublish Studio — Soạn Thảo & Đẩy Bài Lên Website
                </h1>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-black text-slate-700">🌐 Chọn web viết bài:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next: CustomTargetConfig = { ...targetConfig, targetMode: 'default_wp' };
                      setTargetConfig(next);
                      localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                      setSiteUrl('https://celeb24h.com');
                      setShowSiteAuthBox(false);
                      void handleTestConnection(next);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-black cursor-pointer transition-all ${
                      targetConfig.targetMode === 'default_wp'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-300'
                    }`}
                  >
                    🟢 celeb24h.com
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next: CustomTargetConfig = {
                        ...targetConfig,
                        targetMode: 'yieldstudio_api',
                        customWpUrl: 'https://yieldstudio.com',
                      };
                      setTargetConfig(next);
                      localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                      setSiteUrl('https://yieldstudio.com');
                      setShowSiteAuthBox(true);
                      void handleTestConnection(next);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-black cursor-pointer transition-all ${
                      targetConfig.targetMode === 'yieldstudio_api'
                        ? 'bg-violet-600 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-300'
                    }`}
                  >
                    🟣 yieldstudio.com (API v1)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next: CustomTargetConfig = {
                        ...targetConfig,
                        targetMode: 'custom_wp',
                      };
                      setTargetConfig(next);
                      localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                      if (next.customWpUrl) setSiteUrl(next.customWpUrl);
                      setShowSiteAuthBox(true);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-black cursor-pointer transition-all ${
                      targetConfig.targetMode === 'custom_wp'
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-300'
                    }`}
                  >
                    ⚙️ Web khác
                  </button>

                  {(targetConfig.targetMode === 'custom_wp' ||
                    targetConfig.targetMode === 'yieldstudio_api') && (
                    <button
                      type="button"
                      onClick={() => setShowSiteAuthBox((prev) => !prev)}
                      className="px-2.5 py-1 rounded-lg bg-violet-100 hover:bg-violet-200 text-violet-900 border border-violet-300 text-xs font-black cursor-pointer"
                    >
                      {showSiteAuthBox
                        ? '▲ Ẩn cấu hình'
                        : targetConfig.targetMode === 'yieldstudio_api'
                        ? '🔑 Cấu hình API v1'
                        : '🔑 Nhập User / Pass'}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={loadingRemote}
                    onClick={() => void handleTestConnection(targetConfig)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-black disabled:opacity-50 text-white text-xs font-black cursor-pointer shadow-2xs flex items-center gap-1 shrink-0"
                    title="Kiểm tra kết nối và xác thực tới website đích"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingRemote ? 'animate-spin' : ''}`} />
                    <span>{loadingRemote ? 'Đang kiểm tra...' : '🔌 Kiểm tra kết nối'}</span>
                  </button>
                </div>
              </div>

              {targetConfig.targetMode === 'yieldstudio_api' && showSiteAuthBox && (
                <div className="mt-2.5 p-3.5 bg-violet-50/90 border border-violet-300 rounded-xl space-y-2.5 max-w-3xl">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black text-violet-950">
                        ⚡ Yield Studio REST API v1 (https://yieldstudio.com/api/v1/)
                      </span>
                      <span
                        className={`text-[11px] font-black px-2 py-0.5 rounded-md border ${
                          yieldStudioApiConfigured
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-amber-50 text-amber-900 border-amber-300'
                        }`}
                      >
                        {yieldStudioApiConfigured
                          ? '● Đã cấu hình trên máy chủ'
                          : '● Chưa cấu hình YIELDSTUDIO_API_TOKEN'}
                      </span>
                    </div>
                    <a
                      href="https://yieldstudio.com/dash/api"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Mở trang tạo API Token</span>
                    </a>
                  </div>

                  <p className="text-[11px] text-violet-900 leading-relaxed">
                    Kết nối trực tiếp qua <strong>REST API v1 chính thức</strong> giúp đồng bộ domain,
                    chuyên mục, tác giả, tải ảnh và đăng bài mà <strong>không bị chặn Cloudflare Turnstile/CAPTCHA</strong> như đăng nhập `/dash/login`.
                  </p>

                  {yieldStudioTokenMeta && (yieldStudioTokenMeta.tokenName || yieldStudioTokenMeta.scope) && (
                    <div className="text-[11px] font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                      Token đang hoạt động:{' '}
                      <strong>{yieldStudioTokenMeta.tokenName || 'Yield Studio API'}</strong>
                      {yieldStudioTokenMeta.scope ? ` · Quyền: ${yieldStudioTokenMeta.scope}` : ''}
                    </div>
                  )}

                  {yieldStudioDomains.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-[11px] font-bold text-slate-700">
                        Domain đăng bài:
                      </label>
                      <select
                        value={targetConfig.yieldStudioDomainId || yieldStudioDomains[0].id}
                        onChange={(e) => {
                          const domainId = Number(e.target.value);
                          const chosen = yieldStudioDomains.find((d) => d.id === domainId);
                          const next: CustomTargetConfig = {
                            ...targetConfig,
                            yieldStudioDomainId: domainId,
                            customWpUrl: chosen ? `https://${chosen.domain}` : 'https://yieldstudio.com',
                          };
                          setTargetConfig(next);
                          localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                          void handleTestConnection(next);
                        }}
                        className="px-2.5 py-1.5 bg-white border border-violet-300 rounded-lg text-xs font-bold text-slate-900"
                      >
                        {yieldStudioDomains.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {!yieldStudioApiConfigured && (
                    <ol className="text-[11px] text-slate-800 bg-white border border-violet-200 rounded-lg p-2.5 space-y-1 list-decimal list-inside">
                      <li>
                        Vào{' '}
                        <a
                          href="https://yieldstudio.com/dash/api"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-bold text-violet-700 underline"
                        >
                          yieldstudio.com/dash/api
                        </a>{' '}
                        → bấm <strong>+ Create API token</strong> (chọn quyền <strong>content_publishing</strong>).
                      </li>
                      <li>Sao chép mã token bắt đầu bằng <strong>ys_...</strong> vừa tạo.</li>
                      <li>
                        Lưu vào biến môi trường máy chủ <strong>YIELDSTUDIO_API_TOKEN</strong> trong{' '}
                        <strong>AI Studio (Settings → Secrets)</strong> hoặc{' '}
                        <strong>Vercel (Environment Variables)</strong> rồi tải lại/Redeploy.
                      </li>
                    </ol>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={loadingRemote}
                      onClick={() => void handleTestConnection(targetConfig)}
                      className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer shrink-0"
                    >
                      🔌 Kiểm tra kết nối API v1
                    </button>
                  </div>
                </div>
              )}

              {targetConfig.targetMode === 'custom_wp' && showSiteAuthBox && (
                <div className="mt-2.5 p-3.5 bg-violet-50/90 border border-violet-300 rounded-xl space-y-2.5 max-w-3xl">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-violet-950">
                      🔐 Thông Tin Kết Nối Trực Tiếp ({targetConfig.customWpUrl || 'Website đích'})
                    </span>
                    <a
                      href={targetConfig.customWpLoginUrl || 'https://yieldstudio.com/dash/login'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Mở trang đăng nhập trên trình duyệt</span>
                    </a>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                        URL Website (Web thường hoặc WordPress)
                      </label>
                      <input
                        type="text"
                        value={targetConfig.customWpUrl}
                        onChange={(e) => {
                          const next = { ...targetConfig, customWpUrl: e.target.value };
                          setTargetConfig(next);
                          localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                        }}
                        placeholder="https://yieldstudio.com"
                        className="w-full px-2.5 py-1.5 bg-white border border-violet-200 rounded-lg text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                        Link Login trực tiếp (tùy chọn)
                      </label>
                      <input
                        type="text"
                        value={targetConfig.customWpLoginUrl || ''}
                        onChange={(e) => {
                          const next = { ...targetConfig, customWpLoginUrl: e.target.value };
                          setTargetConfig(next);
                          localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                        }}
                        placeholder="https://yieldstudio.com/dash/login"
                        className="w-full px-2.5 py-1.5 bg-white border border-violet-200 rounded-lg text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                        Email / Username
                      </label>
                      <input
                        type="text"
                        value={targetConfig.customWpUser}
                        onChange={(e) => {
                          const next = { ...targetConfig, customWpUser: e.target.value };
                          setTargetConfig(next);
                          localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                        }}
                        placeholder="Nhập email hoặc username..."
                        className="w-full px-2.5 py-1.5 bg-white border border-violet-200 rounded-lg text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                        Mật khẩu (Password)
                      </label>
                      <input
                        type="password"
                        value={targetConfig.customWpAppPassword}
                        onChange={(e) => {
                          const next = { ...targetConfig, customWpAppPassword: e.target.value };
                          setTargetConfig(next);
                          localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                        }}
                        placeholder="Nhập mật khẩu đăng nhập web..."
                        className="w-full px-2.5 py-1.5 bg-white border border-violet-200 rounded-lg text-xs font-mono text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const existing = loadSavedManualCatalogs(
                          getNormalizedSiteOrigin(targetConfig.customWpUrl || siteUrl)
                        );
                        if (existing.length > 0 && !manualCatalogText.trim()) {
                          setManualCatalogText(existing.map((c) => c.name).join(', '));
                        }
                        setShowManualCatalogBox((prev) => !prev);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-amber-300 text-amber-900 text-xs font-black cursor-pointer shrink-0"
                    >
                      ✍️ {showManualCatalogBox ? 'Ẩn nhập tay Catalog' : 'Nhập tay Catalog (khi web có CAPTCHA)'}
                    </button>
                    <button
                      type="button"
                      disabled={loadingRemote}
                      onClick={() => void handleTestConnection(targetConfig)}
                      className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer shrink-0"
                    >
                      🔌 Lưu &amp; Kiểm tra kết nối
                    </button>
                  </div>

                  {showManualCatalogBox && (
                    <div className="p-3 bg-amber-50/90 border border-amber-300 rounded-xl space-y-2">
                      <div className="text-[11px] font-black text-amber-950">
                        ✍️ Nhập tay danh sách Catalog / Danh mục của {targetConfig.customWpUrl || siteUrl} (không cần đăng nhập tự động)
                      </div>
                      <input
                        type="text"
                        value={manualCatalogText}
                        onChange={(e) => setManualCatalogText(e.target.value)}
                        placeholder="Ví dụ: Tin tức, Công nghệ, AI, Dịch vụ, Blog..."
                        className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-semibold text-slate-900"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-amber-800">
                          Phân tách bằng dấu phẩy (,). Sau khi lưu bạn có thể chọn Catalog &amp; soạn bài như bình thường rồi Copy HTML dán lên web.
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSaveManualCatalogs()}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer shrink-0"
                        >
                          ✅ Lưu Catalog nhập tay
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {connectionNotice && (
                <div
                  className={`p-2.5 rounded-xl text-xs font-bold flex flex-col gap-2 border ${
                    connectionNotice.ok
                      ? 'bg-emerald-50 text-emerald-950 border-emerald-300'
                      : 'bg-rose-50 text-rose-950 border-rose-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span>{connectionNotice.message}</span>
                    <button
                      type="button"
                      onClick={() => setConnectionNotice(null)}
                      className="text-slate-500 hover:text-slate-900 font-black cursor-pointer shrink-0"
                    >
                      ✕
                    </button>
                  </div>
                  {!connectionNotice.ok && targetConfig.targetMode === 'custom_wp' && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setShowSiteAuthBox(true);
                          setShowManualCatalogBox(true);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 border border-amber-400 text-amber-900 text-[11px] font-black cursor-pointer"
                      >
                        ✍️ Chuyển sang Nhập Tay Catalog để viết bài cho web này
                      </button>
                    </div>
                  )}
                </div>
              )}
              <p className="text-xs text-slate-600 mt-1">
                Quy trình 3 bước khoa học: <b>(1)</b> Hút bài từ Link Web / Đoạn văn → <b>(2)</b> Soạn thảo, gắn 5–7 ảnh & 2 Video YouTube → <b>(3)</b> Chấm điểm SEO & Đẩy lên Web.
              </p>
            </div>
          </div>

          {/* THANH CHUYỂN CHẾ ĐỘ CHÍNH & LIÊN KẾT SANG TAB LÀM ẢNH / THỐNG KÊ VIEW */}
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200 self-start lg:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setActiveSubTab('editor')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
                activeSubTab === 'editor'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>1. Soạn Thảo & Đẩy Bài</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSubTab('editor');
                setEditorSectionFilter('all');
                setAiMode('update_celeb24h');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
                activeSubTab === 'editor' && aiMode === 'update_celeb24h'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200'
              }`}
              title="Dán link cũ trên celeb24h.com để hệ thống kiểm tra và tự động update bổ sung những phần còn thiếu"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>🛠️ Update Link Cũ celeb24h.com</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('posts')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
                activeSubTab === 'posts'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>2. Bài Trên Web ({remotePosts.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('settings')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
                activeSubTab === 'settings'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>3. Cấu Hình Web</span>
            </button>

            {onNavigateToTab && (
              <>
                <span className="text-slate-300 hidden sm:inline">|</span>
                <button
                  type="button"
                  onClick={() =>
                    handleSendLinkToImageStudio(
                      publishResult?.link || aiSourceUrl.trim() || ''
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer flex items-center space-x-1"
                  title="Chuyển sang Tab Làm Ảnh (tự động mang theo link bài viết hiện tại nếu có)"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-rose-600" />
                  <span>🎨 Làm Ảnh →</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateToTab('view_stats')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-cyan-800 bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 transition-all cursor-pointer flex items-center space-x-1"
                  title="Chuyển sang Bảng 10: Thống Kê View"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-cyan-600" />
                  <span>📊 Thống Kê View →</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* THANH MENU QUY TRÌNH 3 BƯỚC KHOA HỌC (HIỂN THỊ KHI ĐANG Ở TRÌNH SOẠN THẢO) */}
        {activeSubTab === 'editor' && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider mr-1">
                Quy trình:
              </span>
              {[
                {
                  id: 'all' as const,
                  label: '⚡ Tất Cả (3 Bước)',
                  badge: 'Full',
                },
                {
                  id: 'step1_ai' as const,
                  label: '1. Nguồn Bài & Mở Rộng AI',
                  badge:
                    aiMode === 'update_celeb24h'
                      ? 'Update Link Cũ'
                      : aiMode === 'from_url'
                      ? 'Từ Link'
                      : 'Từ Văn Bản',
                },
                {
                  id: 'step2_content' as const,
                  label: '2. Soạn Thảo, Ảnh & Video',
                  badge: `${extractedWebImages.length} ảnh · ${attachedYoutubeVideos.length} YT`,
                },
                {
                  id: 'step3_seo' as const,
                  label: '3. Từ Khóa & Điểm SEO',
                  badge: `${seoAnalysis.score}/100đ`,
                },
              ].map((step) => {
                const isActive = editorSectionFilter === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setEditorSectionFilter(step.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                      isActive
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-slate-50 hover:bg-emerald-50 text-slate-700 border-slate-200/90'
                    }`}
                  >
                    <span>{step.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                        isActive
                          ? 'bg-emerald-500 text-white'
                          : 'bg-white text-slate-600 border border-slate-200'
                      }`}
                    >
                      {step.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                Số từ: <b>{seoAnalysis.words}</b> · Ảnh gắn: <b>{seoAnalysis.imageCount}</b>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* KẾT QUẢ ĐẨY BÀI HOẶC BỔ SUNG UPDATE BÀI CŨ THÀNH CÔNG (HIỂN THỊ NỔI BẬT LINK GỐC & LINK GẮN MÃ NHÂN VIÊN) */}
      {publishResult && (
        <div
          className={`${
            publishResult.wasDuplicateUpdated
              ? 'bg-amber-50/95 border-2 border-amber-500'
              : 'bg-emerald-50 border-2 border-emerald-500'
          } rounded-2xl p-4 sm:p-5 shadow-md space-y-3 animate-fadeIn`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center space-x-2.5">
              <div
                className={`w-9 h-9 rounded-xl ${
                  publishResult.wasDuplicateUpdated ? 'bg-amber-600' : 'bg-emerald-600'
                } text-white flex items-center justify-center shrink-0`}
              >
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3
                  className={`text-sm sm:text-base font-black ${
                    publishResult.wasDuplicateUpdated ? 'text-amber-950' : 'text-emerald-950'
                  }`}
                >
                  {publishResult.wasDuplicateUpdated
                    ? `🔄 BÀI ĐÃ CÓ TRÊN CELEB24H.COM — ĐÃ BỔ SUNG THEO VĂN PHONG MỞ RỘNG & UPDATE NGAY BÀI CŨ! (ID #${publishResult.id})`
                    : `🎉 Đã đẩy bài viết lên Website thành công! (ID #${publishResult.id})`}
                </h3>
                <p
                  className={`text-xs ${
                    publishResult.wasDuplicateUpdated ? 'text-amber-900' : 'text-emerald-800'
                  }`}
                >
                  Bài viết: <strong>{publishResult.title}</strong> · Trạng thái:{' '}
                  <strong className="uppercase">{publishResult.status}</strong> · Mã NV:{' '}
                  <strong>{publishResult.employeeCode}</strong>
                  {publishResult.wasDuplicateUpdated && (
                    <span className="ml-1.5 inline-block px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 font-black text-[11px]">
                      {publishResult.duplicateMatchReason || 'Trùng bài cũ'} · Bổ sung từ{' '}
                      {Number(publishResult.oldWordCount || 0).toLocaleString('vi-VN')} từ →{' '}
                      {Number(publishResult.newWordCount || seoAnalysis.words || 2750).toLocaleString(
                        'vi-VN'
                      )}{' '}
                      từ
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onNavigateToTab && (
                <button
                  type="button"
                  onClick={() => handleSendLinkToImageStudio(publishResult.link)}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-xs cursor-pointer"
                  title="Đưa link bài vừa đăng sang Tab Làm Ảnh để tự động bóc ảnh & ghép 8 mẫu bài 3:4 + 4 mẫu Story 9:16"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>🎨 Ghép Ảnh Từ Bài Này Ngay</span>
                </button>
              )}
              <a
                href={publishResult.trackingLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-xs"
              >
                <span>
                  {publishResult.wasDuplicateUpdated
                    ? 'Mở Xem Bài Cũ Đã Được Bổ Sung'
                    : 'Mở Xem Bài Trên Web'}
                </span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={handleResetEditor}
                className="inline-flex items-center space-x-1 px-3 py-2 bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Viết Bài Mới</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {/* Link gắn Mã nhân viên để đi rải Page/Group */}
            <div className="p-3 bg-white border-2 border-emerald-400 rounded-xl flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-black text-emerald-800 uppercase block">
                  {publishResult.wasDuplicateUpdated
                    ? `🔥 Link Bài Đã Được Bổ Sung Gắn Mã NV (${publishResult.employeeCode}) — Nhân Viên Copy Đi Đăng Ngay:`
                    : `🔥 Link Gắn Mã Nhân Viên (${publishResult.employeeCode}) — Dùng đăng Fanpage / Group tính View:`}
                </span>
                <div className="font-mono font-black text-xs sm:text-sm text-slate-900 truncate mt-0.5">
                  {publishResult.trackingLink}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopyText(publishResult.trackingLink, 'result-tracking')}
                className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shrink-0 flex items-center space-x-1 cursor-pointer"
              >
                {copiedKey === 'result-tracking' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Đã Copy</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link Mã NV</span>
                  </>
                )}
              </button>
            </div>

            {/* Link gốc bài viết */}
            <div className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-slate-500 uppercase block">
                  {publishResult.wasDuplicateUpdated
                    ? 'Link gốc bài cũ đã được bổ sung & update trên celeb24h.com:'
                    : 'Link gốc bài viết trên Website:'}
                </span>
                <div className="font-mono font-bold text-xs sm:text-sm text-slate-700 truncate mt-0.5">
                  {publishResult.link}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopyText(publishResult.link, 'result-raw')}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold shrink-0 flex items-center space-x-1 cursor-pointer"
              >
                {copiedKey === 'result-raw' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Đã Copy</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link Gốc</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* THÔNG BÁO LỖI NẾU CÓ */}
      {publishError && (
        <div className="p-4 bg-rose-50 border border-rose-300 rounded-2xl flex items-center justify-between text-xs sm:text-sm text-rose-900 font-bold">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            <span>{publishError}</span>
          </div>
          <button
            type="button"
            onClick={() => setPublishError(null)}
            className="text-xs underline cursor-pointer ml-3"
          >
            Đóng
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 1: TRÌNH SOẠN THẢO CHUẨN SEO & ĐẨY BÀI LÊN WEBSITE */}
      {/* =================================================================== */}
      {activeSubTab === 'editor' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* CỘT TRÁI (2/3): SOẠN THẢO BÀI VIẾT & TRỢ LÝ AI SEO */}
          <div className="lg:col-span-2 space-y-5">
            {/* BƯỚC 1: KHUNG NGUỒN BÀI VIẾT & MỞ RỘNG CHUẨN SEO KHOA HỌC */}
            {(editorSectionFilter === 'all' || editorSectionFilter === 'step1_ai') && (
            <div className="bg-gradient-to-r from-emerald-50/95 via-teal-50/90 to-sky-50/90 border-2 border-emerald-300/80 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-xs overflow-hidden">
              {/* HÀNG 1: TIÊU ĐỀ BƯỚC 1 + THANH CHỌN CHẾ ĐỘ & NGÔN NGỮ GỌN GÀNG */}
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 pb-2.5 border-b border-emerald-200/70">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-2xs">
                    B1
                  </div>
                  <div>
                    <span className="text-xs sm:text-sm font-black text-slate-900 block">
                      Bước 1: Nguồn Bài Viết &amp; Mở Rộng Chuẩn SEO (40–50 Từ/Đoạn)
                    </span>
                    <span className="text-[11px] text-slate-600">
                      Tự động kiểm tra trùng trên <b>celeb24h.com</b> · Bổ sung mở rộng &amp; gắn ảnh + 2 Video YouTube
                    </span>
                  </div>
                </div>

                {/* Thanh gộp Chế độ đầu vào + Ngôn ngữ trên 1 hàng khoa học */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex flex-wrap items-center bg-white/90 p-1 rounded-xl border border-emerald-200 shadow-2xs gap-1">
                    <button
                      type="button"
                      onClick={() => setAiMode('from_url')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                        aiMode === 'from_url'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-700 hover:bg-emerald-50'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>1. Dán Link Bài Báo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiMode('from_text')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                        aiMode === 'from_text'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-700 hover:bg-emerald-50'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>2. Nhập Đoạn Văn / Chặn Copy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiMode('update_celeb24h')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                        aiMode === 'update_celeb24h'
                          ? 'bg-amber-600 text-white shadow-2xs'
                          : 'text-amber-900 bg-amber-50/80 hover:bg-amber-100'
                      }`}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>3. 🛠️ Update Link Cũ celeb24h.com (Bù Phần Thiếu)</span>
                    </button>
                  </div>

                  <div className="inline-flex items-center bg-white/90 p-1 rounded-xl border border-slate-200 shadow-2xs text-xs">
                    <button
                      type="button"
                      onClick={() => setAiLanguage('en')}
                      className={`px-2.5 py-1.5 rounded-lg font-bold cursor-pointer transition-all ${
                        aiLanguage === 'en'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      🇺🇸 EN
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiLanguage('vi')}
                      className={`px-2.5 py-1.5 rounded-lg font-bold cursor-pointer transition-all ${
                        aiLanguage === 'vi'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      🇻🇳 VI
                    </button>
                  </div>
                </div>
              </div>

              {/* HÀNG 2: Ô NHẬP DỮ LIỆU RỘNG 100% + THANH 3 NÚT THAO TÁC CHIA CỘT KHOA HỌC (KHÔNG TRÀN KHUNG) */}
              {aiMode === 'from_url' ? (
                <div className="space-y-3 bg-white/95 p-3.5 sm:p-4 rounded-xl border border-emerald-200 shadow-2xs">
                  {/* Dòng 1: Ô nhập Link chiếm trọn 100% chiều ngang */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-black text-slate-800 flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Đường dẫn (URL) bài viết nguồn hoặc link trên celeb24h.com:</span>
                      </label>
                      {aiSourceUrl.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setAiSourceUrl('');
                            setDuplicateCheckStatus(null);
                          }}
                          className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          Xóa link
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={aiSourceUrl}
                      onChange={(e) => setAiSourceUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleGenerateSeoArticle('from_url');
                        }
                      }}
                      placeholder="Dán link bài báo vào đây (VD: https://tvus.info/... hoặc https://beaware.fun/... hoặc https://celeb24h.com/1159)..."
                      className="w-full px-3.5 py-2.5 bg-slate-50/70 focus:bg-white border border-emerald-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {/* Dòng 2: Menu 3 nút chức năng chia 3 cột đều nhau, gọn đẹp, không bao giờ tràn khung */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={aiLoading || searchingExtImages}
                      onClick={() => void handleGenerateSeoArticle('from_url')}
                      className="px-3 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-all"
                      title="Hút bài gốc, mở rộng 40–50 từ/đoạn + tự động kiểm tra trùng trên celeb24h.com (nếu trùng sẽ bổ sung & update ngay bài cũ)"
                    >
                      {aiLoading ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                          <span className="truncate">Đang mở rộng &amp; cập nhật...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4 shrink-0" />
                          <span className="truncate">1. Mở Rộng Bài Gốc (40–50 Từ/Đoạn)</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={checkingDuplicate || aiLoading}
                      onClick={() => void handleCheckDuplicateOnCeleb24h(true)}
                      className="px-3 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-all"
                      title="Kiểm tra xem bài này đã có trên celeb24h.com chưa; nếu đã có sẽ tự động bổ sung theo văn phong mở rộng và update ngay bài cũ + báo link cho NV"
                    >
                      {checkingDuplicate ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span className="truncate">Đang kiểm tra celeb24h...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">2. Kiểm Tra Trùng &amp; Update Bài Cũ</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={searchingExtImages || aiLoading}
                      onClick={() => void handleExtractAndAttachArticleImages()}
                      className="px-3 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-all"
                      title="Chỉ lấy toàn bộ ảnh trong bài viết từ Link và gắn xen kẽ vào bài viết"
                    >
                      {searchingExtImages ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span className="truncate">Đang lấy &amp; gắn ảnh...</span>
                        </>
                      ) : (
                        <>
                          <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">3. Chỉ Lấy Ảnh Gốc &amp; Gắn Vào Bài</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : aiMode === 'from_text' ? (
                /* GIAO DIỆN CHỨC NĂNG 2: NHẬP ĐOẠN NỘI DUNG THÔ HOẶC HÚT TỪ WEB CHẶN COPY */
                <div className="space-y-3 bg-white/95 p-3.5 sm:p-4 rounded-xl border border-emerald-200 shadow-2xs">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={aiSourceUrl}
                      onChange={(e) => setAiSourceUrl(e.target.value)}
                      onPaste={handlePasteRichArticleContent}
                      placeholder="🔓 Nếu web chặn Copy: Dán Link bài viết (VD: https://beaware.fun/...) vào đây..."
                      className="flex-1 px-3.5 py-2 bg-emerald-50/60 border border-emerald-300 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={searchingExtImages || aiLoading}
                      onClick={() => void handleExtractAndAttachArticleImages()}
                      className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                    >
                      <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>🔓 Hút Đoạn Văn &amp; Ảnh Gốc</span>
                    </button>
                  </div>

                  <div>
                    <label className="text-xs font-black text-slate-800 block mb-1">
                      📝 Đoạn nội dung bài gốc (tự động điền khi hút Link ở trên, hoặc dán văn bản trực tiếp):
                    </label>
                    <textarea
                      rows={3}
                      value={aiTopic}
                      onChange={(e) => setAiTopic(e.target.value)}
                      onPaste={handlePasteRichArticleContent}
                      placeholder="Dán đoạn nội dung hoặc dán trực tiếp Link bài viết vào đây..."
                      className="w-full px-3.5 py-2 bg-slate-50/70 focus:bg-white border border-emerald-300 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void handleGenerateSeoArticle('from_text')}
                      className="px-3 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      {aiLoading ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                          <span className="truncate">Đang mở rộng &amp; cập nhật...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4 shrink-0" />
                          <span className="truncate">1. Mở Rộng Bài Gốc (40–50 Từ/Đoạn)</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={checkingDuplicate || aiLoading}
                      onClick={() => void handleCheckDuplicateOnCeleb24h(true)}
                      className="px-3 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      {checkingDuplicate ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span className="truncate">Đang kiểm tra celeb24h...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">2. Kiểm Tra Trùng &amp; Update Bài Cũ</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={searchingExtImages || aiLoading}
                      onClick={() => void handleExtractAndAttachArticleImages()}
                      className="px-3 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">3. Lấy 5–7 Ảnh &amp; Gắn Vào Bài</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* GIAO DIỆN CHỨC NĂNG 3: UPDATE LINK CŨ TRÊN DOMAIN CELEB24H.COM (KIỂM TRA & TỰ ĐỘNG BỔ SUNG NHỮNG PHẦN CÒN THIẾU) */
                <div className="space-y-3.5 bg-gradient-to-br from-amber-50/95 via-white to-emerald-50/80 p-3.5 sm:p-4 rounded-xl border-2 border-amber-400 shadow-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-amber-200">
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-amber-950 flex items-center gap-1.5">
                        <RefreshCw className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          🛠️ Update Link Cũ Domain celeb24h.com — Tự Động Kiểm Tra &amp; Bổ Sung Những Phần Còn Thiếu
                        </span>
                      </h4>
                      <p className="text-[11px] text-amber-900/90 mt-0.5">
                        Gửi 1 hoặc nhiều link bài cũ trên <b>celeb24h.com</b>: Hệ thống tự động giữ nguyên URL/ID bài cũ, kiểm tra mục nào thiếu (Nội dung ngắn, thiếu H2, thiếu Ảnh đại diện, thiếu 5–7 Ảnh trong bài, thiếu 2 Video YouTube, thiếu Excerpt/Tags) và tự động bù đầy đủ!
                      </p>
                    </div>
                    {oldCeleb24hLinksInput.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setOldCeleb24hLinksInput('');
                          setOldCeleb24hRefSourceUrl('');
                          setOldCeleb24hReports([]);
                        }}
                        className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer shrink-0 self-start sm:self-auto"
                      >
                        Xóa danh sách link
                      </button>
                    )}
                  </div>

                  {/* Ô nhập 1 hoặc nhiều link celeb24h.com */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                    <div className="lg:col-span-2 space-y-1">
                      <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-amber-600" />
                        <span>
                          Dán Link bài cũ trên celeb24h.com (hỗ trợ dán 1 link hoặc nhiều link, mỗi dòng 1 link):
                        </span>
                      </label>
                      <textarea
                        rows={2}
                        value={oldCeleb24hLinksInput}
                        onChange={(e) => setOldCeleb24hLinksInput(e.target.value)}
                        placeholder="VD: https://celeb24h.com/1159 hoặc https://celeb24h.com/ten-bai-viet?H2000 (Có thể dán nhiều link, mỗi dòng 1 link)..."
                        className="w-full px-3.5 py-2 bg-white border-2 border-amber-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 block">
                        🔗 Link báo gốc để hút thêm ảnh gốc (Tùy chọn):
                      </label>
                      <input
                        type="text"
                        value={oldCeleb24hRefSourceUrl}
                        onChange={(e) => setOldCeleb24hRefSourceUrl(e.target.value)}
                        placeholder="Không bắt buộc (hệ thống tự động dò)..."
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <span className="text-[10px] text-slate-500 block leading-tight">
                        Nếu để trống, hệ thống tự động tìm bài gốc + ảnh cùng nhân vật để bù vào bài cũ.
                      </span>
                    </div>
                  </div>

                  {/* Tùy chọn những hạng mục muốn tự động bổ sung nếu bài cũ bị thiếu */}
                  <div className="bg-white/90 p-2.5 rounded-xl border border-amber-200/80 space-y-1.5">
                    <div className="text-[11px] font-black text-slate-700 uppercase">
                      Các hạng mục hệ thống sẽ tự động kiểm tra &amp; bù vào bài cũ nếu thiếu:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                      {[
                        {
                          key: 'expandContent' as const,
                          label: '📝 Mở rộng 2.000–3.500 từ (40–50 từ/đoạn) nếu bài ngắn',
                        },
                        {
                          key: 'addMissingImages' as const,
                          label: '🖼️ Bù đủ 5–7 Ảnh minh họa xen kẽ trong bài',
                        },
                        {
                          key: 'addYoutubeVideos' as const,
                          label: '🎬 Nhúng 2 Video YouTube liên quan ở cuối bài',
                        },
                        {
                          key: 'setFeaturedImage' as const,
                          label: '⭐ Đặt Ảnh đại diện (Featured Thumbnail) nếu thiếu',
                        },
                        {
                          key: 'addHeadingsH2' as const,
                          label: '📑 Bổ sung 5–7 thẻ tiêu đề phụ H2 chuẩn SEO',
                        },
                        {
                          key: 'addExcerptAndTags' as const,
                          label: '🏷️ Tạo Mô tả ngắn (Meta Excerpt) & Thẻ Tags SEO',
                        },
                      ].map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center space-x-2 p-1.5 rounded-lg bg-amber-50/50 hover:bg-amber-100/60 border border-amber-200/60 cursor-pointer font-bold text-slate-800 text-[11px]"
                        >
                          <input
                            type="checkbox"
                            checked={oldCeleb24hOptions[item.key]}
                            onChange={(e) =>
                              setOldCeleb24hOptions((prev) => ({
                                ...prev,
                                [item.key]: e.target.checked,
                              }))
                            }
                            className="w-3.5 h-3.5 text-amber-600 rounded"
                          />
                          <span className="truncate">{item.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* 2 Nút thao tác chính: 1. Kiểm tra xem thiếu gì | 2. Tự động bổ sung & Update ngay lên celeb24h.com */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={inspectingOldCeleb24h || updatingOldCeleb24h}
                      onClick={() => void handleInspectOrUpdateOldCeleb24hLinks(false)}
                      className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer shadow-xs transition-all"
                    >
                      {inspectingOldCeleb24h ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                          <span>Đang quét kiểm tra bài cũ trên celeb24h.com...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-4 h-4 shrink-0 text-amber-400" />
                          <span>🔍 1. Kiểm Tra Link Cũ Thiếu Gì (Quét Chi Tiết)</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={updatingOldCeleb24h || inspectingOldCeleb24h}
                      onClick={() => void handleInspectOrUpdateOldCeleb24hLinks(true)}
                      className="px-3.5 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-all"
                    >
                      {updatingOldCeleb24h ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                          <span>Đang tự động bổ sung phần thiếu &amp; Update celeb24h...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4 shrink-0" />
                          <span>⚡ 2. Bổ Sung Phần Còn Thiếu &amp; Update Lên celeb24h.com</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* BẢNG BÁO CÁO KẾT QUẢ KIỂM TRA & CẬP NHẬT LINK CŨ CELEB24H.COM */}
                  {oldCeleb24hReports.length > 0 && (
                    <div className="space-y-3 pt-1">
                      {oldCeleb24hReports.map((rep) => (
                        <div
                          key={rep.postId}
                          className={`p-3.5 rounded-xl border-2 space-y-2.5 ${
                            rep.mode === 'updated_old_post'
                              ? 'bg-emerald-50/90 border-emerald-500'
                              : 'bg-white border-amber-400'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200/80 pb-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                    rep.mode === 'updated_old_post'
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-amber-500 text-slate-950'
                                  }`}
                                >
                                  {rep.mode === 'updated_old_post'
                                    ? `✅ ĐÃ BỔ SUNG & UPDATE THÀNH CÔNG (ID #${rep.postId})`
                                    : `🔍 BÁO CÁO KIỂM TRA BÀI CŨ (ID #${rep.postId})`}
                                </span>
                                <span className="text-xs font-black text-slate-900">
                                  {rep.title}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span>
                                  📝 Số từ:{' '}
                                  <b>
                                    {rep.oldWordCount} từ
                                    {rep.newWordCount !== undefined
                                      ? ` → ${rep.newWordCount.toLocaleString('vi-VN')} từ`
                                      : ''}
                                  </b>
                                </span>
                                <span>
                                  🖼️ Ảnh trong bài:{' '}
                                  <b>
                                    {rep.oldInlineImageCount} ảnh
                                    {rep.newInlineImageCount !== undefined
                                      ? ` → ${rep.newInlineImageCount} ảnh`
                                      : ''}
                                  </b>
                                </span>
                                <span>
                                  🎬 Video YouTube:{' '}
                                  <b>
                                    {rep.oldYoutubeCount} video
                                    {rep.newYoutubeCount !== undefined
                                      ? ` → ${rep.newYoutubeCount} video`
                                      : ''}
                                  </b>
                                </span>
                                <span>
                                  📑 Thẻ H2:{' '}
                                  <b>
                                    {rep.oldH2Count} thẻ
                                    {rep.newH2Count !== undefined ? ` → ${rep.newH2Count} thẻ` : ''}
                                  </b>
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {rep.mode === 'inspect_only' && (
                                <button
                                  type="button"
                                  disabled={updatingOldCeleb24h}
                                  onClick={() =>
                                    void handleInspectOrUpdateOldCeleb24hLinks(true, rep.link)
                                  }
                                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-black cursor-pointer flex items-center gap-1 shadow-2xs"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>Bổ Sung &amp; Update Bài Này Ngay</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopyText(rep.trackingLink, `old-track-${rep.postId}`)
                                }
                                className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-black cursor-pointer flex items-center gap-1"
                              >
                                {copiedKey === `old-track-${rep.postId}` ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Đã Copy Link NV</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copy Link ?{rep.employeeCode}</span>
                                  </>
                                )}
                              </button>
                              <a
                                href={rep.trackingLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg text-xs font-bold flex items-center gap-1"
                              >
                                <span>Mở bài</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          </div>

                          {/* Nếu đã update: Hiển thị danh sách những phần vừa được tự động bổ sung */}
                          {rep.mode === 'updated_old_post' && rep.supplementedItems.length > 0 && (
                            <div className="p-2.5 rounded-lg bg-emerald-900 text-white text-xs space-y-1">
                              <div className="font-black text-emerald-300 text-[11px] uppercase">
                                ✨ Các hạng mục còn thiếu đã được hệ thống bổ sung &amp; cập nhật lên celeb24h.com:
                              </div>
                              <ul className="space-y-0.5 list-disc list-inside text-[11px] font-semibold">
                                {rep.supplementedItems.map((sItem, sIdx) => (
                                  <li key={sIdx}>{sItem}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Bảng 7 tiêu chí kiểm tra chi tiết từng hạng mục của bài cũ */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                            {rep.missingChecks.map((chk) => {
                              const wasFixed = rep.mode === 'updated_old_post' && chk.isMissing;
                              return (
                                <div
                                  key={chk.key}
                                  className={`p-2 rounded-lg border flex items-start justify-between gap-2 ${
                                    !chk.isMissing
                                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                                      : wasFixed
                                      ? 'bg-emerald-100/90 border-emerald-400 text-emerald-950'
                                      : 'bg-amber-50 border-amber-300 text-amber-950'
                                  }`}
                                >
                                  <div className="space-y-0.5">
                                    <div className="font-black flex items-center gap-1">
                                      <span>
                                        {!chk.isMissing ? '✅' : wasFixed ? '🛠️✅' : '⚠️'}
                                      </span>
                                      <span>{chk.label}</span>
                                    </div>
                                    <div className="text-[10px] opacity-85">
                                      {wasFixed
                                        ? `Đã bù: ${chk.actionToTake}`
                                        : `Hiện tại: ${chk.currentStatus} → ${chk.actionToTake}`}
                                    </div>
                                  </div>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                                      !chk.isMissing
                                        ? 'bg-emerald-200 text-emerald-900'
                                        : wasFixed
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-amber-300 text-amber-950'
                                    }`}
                                  >
                                    {!chk.isMissing
                                      ? 'Đạt chuẩn'
                                      : wasFixed
                                      ? 'Đã bổ sung'
                                      : 'Đang thiếu'}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* THÔNG BÁO KẾT QUẢ KIỂM TRA TRÙNG BÀI TRÊN CELEB24H.COM */}
              {duplicateCheckStatus && (
                <div
                  className={`p-3 rounded-xl border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                    duplicateCheckStatus.duplicateFound
                      ? 'bg-amber-50 border-amber-400 text-amber-950'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="font-black">{duplicateCheckStatus.message}</div>
                    {duplicateCheckStatus.post && (
                      <div className="text-[11px] font-semibold text-amber-900">
                        Lý do khớp: <b>{duplicateCheckStatus.post.matchReason}</b> · Link bài đã bổ sung cho NV:{' '}
                        <a
                          href={`${duplicateCheckStatus.post.link.replace(/\/+$/, '')}${
                            duplicateCheckStatus.post.link.includes('?') ? '&' : '?'
                          }${selectedEmployeeCode}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono font-black underline text-emerald-800 hover:text-emerald-950"
                        >
                          {`${duplicateCheckStatus.post.link.replace(/\/+$/, '')}${
                            duplicateCheckStatus.post.link.includes('?') ? '&' : '?'
                          }${selectedEmployeeCode}`}
                        </a>
                      </div>
                    )}
                  </div>
                  {duplicateCheckStatus.post && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyText(
                            `${duplicateCheckStatus.post!.link.replace(/\/+$/, '')}${
                              duplicateCheckStatus.post!.link.includes('?') ? '&' : '?'
                            }${selectedEmployeeCode}`,
                            'dup-status-copy'
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center space-x-1 cursor-pointer shadow-2xs"
                      >
                        {copiedKey === 'dup-status-copy' ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Đã Copy Link NV</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Link ?{selectedEmployeeCode}</span>
                          </>
                        )}
                      </button>
                      <a
                        href={`${duplicateCheckStatus.post.link.replace(/\/+$/, '')}${
                          duplicateCheckStatus.post.link.includes('?') ? '&' : '?'
                        }${selectedEmployeeCode}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 text-amber-950 border border-amber-300 font-bold text-xs flex items-center space-x-1"
                      >
                        <span>Mở bài</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>
              )}

              {/* THỐNG KÊ BÀI VIẾT VỪA TẠO: SỐ TỪ (2000-5000 TỪ), SỐ ĐOẠN (40-50 TỪ/ĐOẠN), ẢNH TRONG BÀI & ẢNH NGOÀI */}
              {aiArticleStats && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-900 text-white text-xs font-bold">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 font-black">
                      ✅ ĐÃ VIẾT {Number(aiArticleStats.wordCount || 2750).toLocaleString('vi-VN')} TỪ CHUẨN SEO (BÁM SÁT 100% BÀI GỐC)
                    </span>
                    <span>
                      • {Number(aiArticleStats.paragraphCount || 45)} đoạn văn (mỗi đoạn 40–50 từ xuống dòng rõ ràng)
                    </span>
                    <span>
                      {Number(aiArticleStats.externalImageCount || 0) === 0
                        ? `• Đã lấy đủ ${Number(aiArticleStats.originalImageCount || 0)} ảnh trong bài gốc & gắn vào bài (>= 5 ảnh nên giữ nguyên ảnh gốc)`
                        : `• Đã lấy ${Number(aiArticleStats.originalImageCount || 0)} ảnh trong bài gốc + bù thêm ${Number(aiArticleStats.externalImageCount || 0)} ảnh ngoài = gắn đủ ${Number(aiArticleStats.originalImageCount || 0) + Number(aiArticleStats.externalImageCount || 0)} ảnh vào bài`}
                    </span>
                  </div>
                  <span className="text-[11px] text-emerald-200">
                    Bám sát bài gốc · 40–50 từ/đoạn · Đã gắn ảnh
                  </span>
                </div>
              )}

              {/* HIỂN THỊ DANH SÁCH ẢNH ĐÃ LẤY TỪ BÀI GỐC + ẢNH NGOÀI & 2 VIDEO YOUTUBE ĐÃ GẮN Ở CUỐI BÀI */}
              {(extractedWebImages.length > 0 || attachedYoutubeVideos.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {/* Danh sách ảnh minh họa đã lấy từ link web + ảnh bổ sung ngoài */}
                  {extractedWebImages.length > 0 && (
                    <div className="bg-white p-3 rounded-xl border border-emerald-200 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                        <span className="font-black text-emerald-900">
                          🖼️ Đã lấy &amp; gắn {extractedWebImages.length} ảnh vào bài ({extractedWebImages.filter((x) => !x.isExternal).length} ảnh trong bài gốc{extractedWebImages.some((x) => x.isExternal) ? ` + ${extractedWebImages.filter((x) => x.isExternal).length} ảnh ngoài` : ''}):
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const nextHtml = distributeAndAttachImagesToHtml(
                              content,
                              extractedWebImages,
                              title || 'Exclusive Story'
                            );
                            setContent(nextHtml);
                            setEditorViewMode('preview');
                          }}
                          className="px-2 py-0.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-[10px] cursor-pointer"
                          title="Phân bổ và gắn lại toàn bộ danh sách ảnh này xen kẽ vào giữa các đoạn trong bài viết"
                        >
                          Gắn lại vào bài
                        </button>
                      </div>

                      {/* Thanh nhập tên nhân vật / diễn viên hoặc chủ đề để bổ sung ảnh ngoài nhanh */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="relative flex-1 min-w-[190px] flex items-center">
                          <input
                            type="text"
                            value={customExtImageQuery}
                            onChange={(e) => {
                              setCustomExtImageQuery(e.target.value);
                              setExtQueryUserEdited(e.target.value.trim().length > 0);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleFetchMoreExternalImages(false);
                              }
                            }}
                            placeholder="Nhập tên nhân vật / chủ đề muốn tìm ảnh ngoài (hoặc để trống tự đọc bài)..."
                            title="Nhập tên nhân vật, diễn viên hoặc chủ đề cụ thể rồi bấm Enter / + Bổ sung ảnh ngoài"
                            className="w-full px-2.5 py-1 pr-6 rounded-lg border border-emerald-300 bg-emerald-50/40 focus:bg-white text-[11px] font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                          />
                          {customExtImageQuery && (
                            <button
                              type="button"
                              onClick={() => {
                                setCustomExtImageQuery('');
                                setExtQueryUserEdited(false);
                              }}
                              title="Xóa từ khóa để tự nhận diện theo nội dung bài viết"
                              className="absolute right-1.5 text-slate-400 hover:text-slate-700 text-xs font-black cursor-pointer"
                            >
                              ×
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={searchingExtImages}
                          onClick={() => void handleFetchMoreExternalImages(false)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-[10px] cursor-pointer shrink-0 flex items-center gap-1 shadow-2xs"
                        >
                          {searchingExtImages && <RefreshCw className="w-3 h-3 animate-spin" />}
                          <span>{searchingExtImages ? 'Đang tìm...' : '+ Bổ sung ảnh ngoài'}</span>
                        </button>
                        {(pendingExternalImages.length > 0 || extractedWebImages.some((x) => x.isExternal)) && (
                          <button
                            type="button"
                            disabled={searchingExtImages}
                            onClick={() => void handleFetchMoreExternalImages(true)}
                            className="px-2 py-1 rounded-lg bg-indigo-100 hover:bg-indigo-200 disabled:opacity-50 text-indigo-900 font-bold text-[10px] cursor-pointer shrink-0"
                            title="Bỏ khay chờ cũ và tìm loạt ảnh ngoài mới theo tên nhân vật / chủ đề vừa nhập"
                          >
                            🔄 Đổi loạt khác
                          </button>
                        )}
                      </div>

                      {detectedExtActors && detectedExtActors.actors.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 text-[10px]">
                          <span className="font-bold text-emerald-900">
                            Nhân vật từ bài{detectedExtActors.projectOrMovie ? ` (${detectedExtActors.projectOrMovie})` : ''}:
                          </span>
                          {detectedExtActors.actors.map((actorName) => {
                            const isSelected =
                              customExtImageQuery.trim().toLowerCase() === actorName.toLowerCase();
                            return (
                              <button
                                key={`top-actor-${actorName}`}
                                type="button"
                                disabled={searchingExtImages}
                                onClick={() => void handleFetchMoreExternalImages(false, actorName)}
                                className={`px-1.5 py-0.5 rounded border font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                                  isSelected
                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                    : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                                }`}
                                title={`Bấm để tìm nhanh ảnh ngoài cho ${actorName}`}
                              >
                                {actorName}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {extImageNotice && (
                        <div className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-950 flex items-center justify-between gap-2">
                          <span>{extImageNotice}</span>
                          <button
                            type="button"
                            onClick={() => setExtImageNotice(null)}
                            className="text-indigo-600 hover:text-indigo-900 font-black cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      )}
                      <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {extractedWebImages.map((img, i) => {
                          const isCurrentFeatured = featuredImageUrl === img.url;
                          const isAttachedInContent = content.includes(img.url);
                          return (
                            <div
                              key={i}
                              onClick={() => {
                                setFeaturedImageUrl(img.url);
                                setFeaturedMediaId(0);
                                setFeaturedImageBase64('');
                              }}
                              className={`relative shrink-0 w-20 h-16 rounded-lg overflow-hidden border-2 cursor-pointer transition-all ${
                                isCurrentFeatured
                                  ? 'border-emerald-600 ring-2 ring-emerald-500/30'
                                  : 'border-slate-200 hover:border-emerald-400'
                              }`}
                              title="Bấm để chọn ảnh này làm Ảnh Đại Diện (Featured Image)"
                            >
                              <img
                                src={img.url}
                                alt={img.alt}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                              <span
                                className={`absolute top-0.5 left-0.5 text-[8px] font-black px-1 rounded ${
                                  img.isExternal
                                    ? 'bg-indigo-600/90 text-white'
                                    : 'bg-emerald-600/90 text-white'
                                }`}
                              >
                                {img.isExternal ? '+Ngoài' : 'Ảnh Gốc'}
                              </span>
                              <span
                                className={`absolute bottom-0.5 left-0.5 text-[8px] font-black px-1 rounded ${
                                  isAttachedInContent
                                    ? 'bg-emerald-950/85 text-emerald-300'
                                    : 'bg-amber-600/90 text-white'
                                }`}
                              >
                                {isAttachedInContent ? '✓ Đã gắn' : 'Chưa gắn'}
                              </span>
                              <span className="absolute bottom-0.5 right-0.5 bg-black/70 text-white text-[9px] font-bold px-1 rounded">
                                #{i + 1}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      {pendingExternalImages.length > 0 && (
                        <div className="mt-2 p-2.5 rounded-xl bg-indigo-50/90 border border-indigo-300 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[11px] font-black text-indigo-950">
                              🕵️ Khay Ảnh Lấy Ngoài Chờ Duyệt ({pendingExternalImages.length} ảnh vừa tìm được — bấm Duyệt để đưa vào bài):
                            </span>
                            <div className="flex flex-wrap items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleApproveAllPendingExternalImages(true)}
                                className="px-2 py-0.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[10px] cursor-pointer"
                              >
                                ✅ Duyệt tất cả &amp; Gắn vào bài
                              </button>
                              <button
                                type="button"
                                onClick={() => handleApproveAllPendingExternalImages(false)}
                                className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] cursor-pointer"
                              >
                                📥 Duyệt tất cả vào khay
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingExternalImages([])}
                                className="px-2 py-0.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-[10px] cursor-pointer"
                              >
                                ✕ Đóng
                              </button>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 overflow-x-auto pb-1">
                            {pendingExternalImages.map((img, pIdx) => (
                              <div
                                key={`${img.url}-${pIdx}`}
                                className="relative shrink-0 w-28 rounded-lg overflow-hidden border border-indigo-300 bg-white shadow-2xs"
                              >
                                <div className="relative h-16 w-full bg-slate-100">
                                  <img
                                    src={img.url}
                                    alt={img.alt}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleRejectPendingExternalImage(img.url)}
                                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center cursor-pointer"
                                    title="Từ chối ảnh này"
                                  >
                                    ×
                                  </button>
                                </div>
                                <div className="p-1 flex items-center gap-1 bg-white">
                                  <button
                                    type="button"
                                    onClick={() => handleApprovePendingExternalImage(img, true)}
                                    className="flex-1 py-0.5 px-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[9px] font-bold cursor-pointer"
                                    title="Duyệt và gắn ngay vào bài viết"
                                  >
                                    ✓ Duyệt &amp; Gắn
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleApprovePendingExternalImage(img, false)}
                                    className="py-0.5 px-1 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-[9px] font-bold cursor-pointer"
                                    title="Duyệt đưa vào khay ảnh"
                                  >
                                    +Khay
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2 Video YouTube liên quan đã gắn ở cuối bài */}
                  <div className="bg-white p-3 rounded-xl border border-rose-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-xs font-black text-rose-900">
                        🎬 2 Video YouTube đúng chủ đề gắn ở cuối bài ({attachedYoutubeVideos.length} video):
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          disabled={searchingYt}
                          onClick={() => void handleRefreshYoutubeVideos(false)}
                          className="px-2 py-0.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-900 font-bold text-[10px] cursor-pointer"
                          title="Phân tích lại nội dung bài viết hiện tại để lấy 2 video YouTube chuẩn nhất với chủ đề đang nói đến"
                        >
                          {searchingYt ? 'Đang tìm...' : '🎯 Lấy chuẩn theo bài'}
                        </button>
                        <button
                          type="button"
                          disabled={searchingYt}
                          onClick={() => void handleRefreshYoutubeVideos(true)}
                          className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] cursor-pointer"
                          title="Đổi 2 video YouTube khác cùng chủ đề (loại trừ các video đang hiện và vừa xóa)"
                        >
                          {searchingYt ? 'Đang đổi...' : '🔄 Đổi 2 Video khác'}
                        </button>
                        {attachedYoutubeVideos.length > 0 && (
                          <button
                            type="button"
                            onClick={handleClearAllYoutubeVideos}
                            className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-red-100 text-slate-700 hover:text-red-700 border border-slate-200 hover:border-red-200 font-bold text-[10px] cursor-pointer transition-colors"
                            title="Xóa hết video đang gắn ở cuối bài"
                          >
                            🗑️ Xóa hết
                          </button>
                        )}
                      </div>
                    </div>

                    {attachedYoutubeVideos.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {attachedYoutubeVideos.map((v, idx) => (
                          <div
                            key={v.videoId || idx}
                            className="relative flex items-center p-1.5 pr-8 rounded-lg bg-slate-50 hover:bg-rose-50 border border-slate-200 transition-colors group"
                          >
                            <a
                              href={v.watchUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center space-x-2 min-w-0 flex-1"
                              title="Mở xem video trên YouTube"
                            >
                              <img
                                src={v.thumbnailUrl}
                                alt={v.title}
                                referrerPolicy="no-referrer"
                                className="w-14 h-10 object-cover rounded shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="text-[10px] font-black text-rose-700">
                                  Video #{idx + 1}
                                </div>
                                <div className="text-[11px] font-bold text-slate-800 truncate group-hover:text-rose-700">
                                  {v.title}
                                </div>
                              </div>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleRemoveYoutubeVideo(idx)}
                              className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-white hover:bg-rose-600 text-slate-400 hover:text-white border border-slate-200 hover:border-rose-600 flex items-center justify-center shadow-2xs transition-colors cursor-pointer"
                              title={`Xóa Video #${idx + 1} khỏi bài viết`}
                              aria-label={`Xóa Video #${idx + 1}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500 italic bg-slate-50 border border-dashed border-slate-200 rounded-lg px-2.5 py-2">
                        Đã gỡ toàn bộ video khỏi bài viết. Bấm <b>&quot;Lấy chuẩn theo bài&quot;</b> hoặc nhập từ khóa bên dưới nếu muốn gắn lại.
                      </div>
                    )}

                    {/* Tìm đổi 2 video YouTube khác theo tên nhân vật / sự kiện tùy chọn */}
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <input
                        type="text"
                        value={customYtQuery}
                        onChange={(e) => setCustomYtQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleRefreshYoutubeVideos(false);
                          }
                        }}
                        placeholder={
                          focusKeyword.trim()
                            ? `Đang bám sát: ${focusKeyword.trim()} (nhập từ khóa khác nếu muốn tự tìm)...`
                            : 'Nhập tên nhân vật / sự kiện cụ thể nếu muốn tự tìm video YT...'
                        }
                        className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-rose-500"
                      />
                      <button
                        type="button"
                        disabled={searchingYt}
                        onClick={() => void handleRefreshYoutubeVideos(false)}
                        className="px-2.5 py-1 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        {searchingYt ? 'Đang tìm...' : 'Tìm Video'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            )}

            {/* BƯỚC 2: KHUNG SOẠN THẢO CHÍNH, QUẢN LÝ ẢNH & VIDEO TRONG BÀI */}
            {(editorSectionFilter === 'all' ||
              editorSectionFilter === 'step2_content' ||
              editorSectionFilter === 'step3_seo') && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-black text-xs">
                    B2
                  </span>
                  <span className="text-xs sm:text-sm font-black text-slate-900">
                    Bước 2: Soạn Thảo Bài Viết, Quản Lý Ảnh Minh Họa & Xem Trước Trực Quan
                  </span>
                </div>
                <span className="text-[11px] font-bold text-slate-500">
                  {seoAnalysis.words} từ · {seoAnalysis.imageCount} ảnh trong bài
                </span>
              </div>
              {editingPostId && (
                <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl flex items-center justify-between text-xs text-blue-900 font-bold">
                  <span>
                    ✏️ Đang chỉnh sửa bài viết trên Web ID #{editingPostId}
                  </span>
                  <button
                    type="button"
                    onClick={handleResetEditor}
                    className="text-blue-700 underline cursor-pointer"
                  >
                    Hủy sửa &amp; Viết bài mới
                  </button>
                </div>
              )}

              {/* Tiêu đề bài viết */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <div>
                    <label className="text-xs font-black text-slate-800 uppercase tracking-wide">
                      Tiêu Đề Bài Viết (Title — Giữ Dạng Câu Hỏi / Tò Mò) <span className="text-rose-500">*</span>
                    </label>
                    <p className="text-[11px] text-emerald-800 font-semibold">
                      💡 Tiêu đề chỉ đóng vai trò câu hỏi gây tò mò; khi bấm Viết Nhân Rộng, hệ thống sẽ đọc <strong>đoạn văn &amp; ảnh minh họa</strong> bên dưới để viết sát nội dung thật.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {(content.trim().length > 20 || aiTopic.trim().length > 20) && (
                      <button
                        type="button"
                        disabled={aiLoading}
                        onClick={() => void handleGenerateSeoArticle('from_text')}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black flex items-center space-x-1.5 cursor-pointer shadow-xs"
                        title="Đọc toàn bộ đoạn văn và ảnh minh họa đang có trong bài để viết nhân rộng 2.000–5.000 từ bám sát nội dung, giữ nguyên tiêu đề tò mò"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {aiLoading
                            ? 'Đang đọc đoạn văn & ảnh...'
                            : '✨ Viết Nhân Rộng Theo Đoạn Văn & Ảnh Minh Họa'}
                        </span>
                      </button>
                    )}
                    <span className="text-[11px] text-slate-500 font-mono">
                      {title.length} ký tự
                    </span>
                  </div>
                </div>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Nhập tiêu đề dạng câu hỏi / tò mò (VD: Hollywood Actress Enjoys A Relaxed Beach Day... – Do You Recognize Them?)..."
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-base sm:text-lg font-black text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Đường dẫn tĩnh (Slug) */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs">
                <span className="text-slate-500 font-bold shrink-0">
                  🔗 Đường dẫn (Slug): <span className="font-mono text-slate-700">{siteUrl}/</span>
                </span>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => {
                    setSlug(e.target.value);
                    setAutoSlug(false);
                  }}
                  placeholder="duong-dan-bai-viet"
                  className="flex-1 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs text-slate-800"
                />
              </div>

              {/* KHAY QUẢN LÝ & GẮN ẢNH TRONG BÀI VIẾT TRỰC TIẾP TRONG TRÌNH SOẠN THẢO */}
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <ImageIcon className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="text-xs font-black text-emerald-950">
                      Phần Ảnh Trong Bài Viết ({seoAnalysis.imageCount} ảnh đang gắn trong nội dung bài · {extractedWebImages.filter((x) => !x.isExternal).length} ảnh bài gốc + {extractedWebImages.filter((x) => x.isExternal).length} ảnh ngoài)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={customExtImageQuery}
                        onChange={(e) => {
                          setCustomExtImageQuery(e.target.value);
                          setExtQueryUserEdited(e.target.value.trim().length > 0);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleFetchMoreExternalImages(false);
                          }
                        }}
                        onPaste={(e) => {
                          const items = e.clipboardData?.items;
                          if (!items) return;
                          for (const item of Array.from(items)) {
                            if (item.type.startsWith('image/')) {
                              const file = item.getAsFile();
                              if (file) {
                                e.preventDefault();
                                void handleSearchByReferenceFace({ file });
                                break;
                              }
                            }
                          }
                        }}
                        placeholder="Nhập tên hoặc dán ảnh mặt (Ctrl+V)..."
                        title="Nhập tên diễn viên, để trống để tự đọc bài, hoặc dán trực tiếp ảnh khuôn mặt (Ctrl+V) vào ô này để tìm ảnh khớp khuôn mặt!"
                        className="w-56 sm:w-64 px-2.5 py-1 pr-6 rounded-lg border border-emerald-300 bg-white text-[11px] font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      />
                      {customExtImageQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomExtImageQuery('');
                            setExtQueryUserEdited(false);
                          }}
                          title="Xóa từ khóa tìm ảnh để tự nhận diện theo bài viết"
                          className="absolute right-1.5 text-slate-400 hover:text-slate-700 text-xs font-black cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </div>
                    <input
                      ref={faceSearchFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const picked = e.target.files?.[0];
                        e.target.value = '';
                        if (picked) {
                          void handleSearchByReferenceFace({ file: picked });
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={searchingExtImages}
                      onClick={() => faceSearchFileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-[11px] font-black cursor-pointer flex items-center space-x-1 shadow-2xs"
                      title="Tải lên 1 ảnh khuôn mặt mẫu để AI nhận diện gương mặt và tìm thêm ảnh cùng người này"
                    >
                      <Camera className="w-3 h-3" />
                      <span>Tìm theo mặt (Up ảnh)</span>
                    </button>
                    <button
                      type="button"
                      disabled={searchingExtImages || aiLoading}
                      onClick={() => void handleExtractAndAttachArticleImages()}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-black cursor-pointer flex items-center space-x-1 shadow-2xs"
                    >
                      <RefreshCw className={`w-3 h-3 ${searchingExtImages ? 'animate-spin' : ''}`} />
                      <span>
                        {searchingExtImages
                          ? 'Đang lấy & gắn ảnh...'
                          : '📥 Lấy & Gắn Ảnh Bài Gốc'}
                      </span>
                    </button>
                    {extractedWebImages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const updated = distributeAndAttachImagesToHtml(
                            content,
                            extractedWebImages,
                            title || 'Exclusive Story'
                          );
                          setContent(updated);
                          setEditorViewMode('preview');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold cursor-pointer"
                      >
                        📐 Chia đều {extractedWebImages.length} ảnh vào các đoạn
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={searchingExtImages}
                      onClick={() => void handleFetchMoreExternalImages(false)}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-100 disabled:opacity-60 text-emerald-900 border border-emerald-300 text-[11px] font-bold cursor-pointer flex items-center space-x-1"
                    >
                      {searchingExtImages && <RefreshCw className="w-3 h-3 animate-spin text-emerald-700" />}
                      <span>
                        {searchingExtImages ? 'Đang tìm ảnh ngoài...' : '+ Tìm thêm ảnh ngoài'}
                      </span>
                    </button>
                    {(extractedWebImages.some((x) => x.isExternal) || pendingExternalImages.length > 0) && (
                      <button
                        type="button"
                        disabled={searchingExtImages}
                        onClick={() => void handleFetchMoreExternalImages(true)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                        title="Xóa các ảnh ngoài cũ và tìm lại bộ ảnh ngoài mới khớp đúng nhân vật, trang phục & bối cảnh trong bài"
                      >
                        🔄 Đổi bộ ảnh ngoài
                      </button>
                    )}
                  </div>
                </div>

                {referenceFacePreview && (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl bg-violet-50 border border-violet-300 text-[11px]">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <img
                        src={referenceFacePreview.previewUrl}
                        alt="Ảnh khuôn mặt mẫu"
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-lg object-cover border-2 border-violet-400 shrink-0 bg-white"
                      />
                      <div className="min-w-0">
                        <div className="font-black text-violet-950 flex flex-wrap items-center gap-1.5">
                          <span>👤 Tìm theo ảnh khuôn mặt mẫu</span>
                          {referenceFacePreview.primaryPerson && (
                            <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[10px]">
                              {referenceFacePreview.primaryPerson}
                            </span>
                          )}
                          {referenceFacePreview.confidence && (
                            <span className="px-1.5 py-0.5 rounded bg-white border border-violet-200 text-violet-700 text-[9px]">
                              Độ khớp: {referenceFacePreview.confidence === 'high' ? 'Cao' : referenceFacePreview.confidence === 'medium' ? 'Khá' : 'Tham khảo'}
                            </span>
                          )}
                        </div>
                        {referenceFacePreview.faceDescription && (
                          <p className="text-[10px] font-semibold text-violet-800 truncate">
                            {referenceFacePreview.faceDescription}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={searchingExtImages}
                        onClick={() => void handleSearchByReferenceFace({ reuseCurrent: true })}
                        className="px-2 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-[10px] font-extrabold cursor-pointer"
                        title="Tìm thêm loạt ảnh mới khớp với khuôn mặt mẫu đang chọn"
                      >
                        🔍 Tìm thêm mặt này
                      </button>
                      <button
                        type="button"
                        disabled={searchingExtImages}
                        onClick={() => faceSearchFileInputRef.current?.click()}
                        className="px-2 py-1 rounded-lg bg-white hover:bg-violet-100 border border-violet-300 text-violet-900 text-[10px] font-bold cursor-pointer"
                      >
                        ↺ Đổi ảnh mẫu
                      </button>
                      <button
                        type="button"
                        onClick={() => setReferenceFacePreview(null)}
                        className="px-1.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 text-slate-600 hover:text-rose-700 text-[10px] font-bold cursor-pointer"
                        title="Đóng ảnh khuôn mặt mẫu"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                )}

                {detectedExtActors && detectedExtActors.actors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/80 border border-emerald-200/80 text-[11px]">
                    <span className="font-bold text-emerald-900">
                      Nhân vật đọc từ nội dung bài{detectedExtActors.projectOrMovie ? ` (${detectedExtActors.projectOrMovie})` : ''}:
                    </span>
                    {detectedExtActors.actors.map((actorName) => {
                      const isSelected =
                        customExtImageQuery.trim().toLowerCase() === actorName.toLowerCase();
                      return (
                        <button
                          key={actorName}
                          type="button"
                          disabled={searchingExtImages}
                          onClick={() => void handleFetchMoreExternalImages(false, actorName)}
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                            isSelected
                              ? 'bg-emerald-600 text-white border-emerald-700'
                              : 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                          }`}
                          title={`Tìm ảnh ngoài cho diễn viên ${actorName}`}
                        >
                          {actorName}
                        </button>
                      );
                    })}
                  </div>
                )}

                {extImageNotice && (
                  <div className="px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-950 flex items-center justify-between gap-2">
                    <span>{extImageNotice}</span>
                    <button
                      type="button"
                      onClick={() => setExtImageNotice(null)}
                      className="text-indigo-600 hover:text-indigo-900 font-black cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                )}

                {pendingExternalImages.length > 0 && (
                  <div className="p-3 rounded-xl bg-indigo-50/90 border-2 border-indigo-300 space-y-2.5 shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center space-x-1.5">
                        <span className="text-xs font-black text-indigo-950">
                          🕵️ Khay Ảnh Lấy Ngoài Chờ Duyệt ({pendingExternalImages.length} ảnh mới tìm được — Hãy bấm Duyệt để gắn vào bài):
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleApproveAllPendingExternalImages(true)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black cursor-pointer shadow-2xs"
                        >
                          ✅ Duyệt tất cả &amp; Gắn đều vào bài ({pendingExternalImages.length} ảnh)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApproveAllPendingExternalImages(false)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          📥 Duyệt tất cả vào khay ảnh
                        </button>
                        <button
                          type="button"
                          disabled={searchingExtImages}
                          onClick={() => void handleFetchMoreExternalImages(true)}
                          className="px-2 py-1 rounded-lg bg-white hover:bg-indigo-100 text-indigo-900 border border-indigo-300 text-[11px] font-bold cursor-pointer"
                        >
                          🔄 Đổi loạt ảnh khác
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingExternalImages([])}
                          className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-bold cursor-pointer"
                        >
                          ✕ Đóng khay chờ
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                      {pendingExternalImages.map((img, pIdx) => (
                        <div
                          key={`${img.url}-${pIdx}`}
                          className="group relative rounded-xl overflow-hidden border-2 border-indigo-300 bg-white shadow-2xs transition-all hover:border-indigo-500"
                        >
                          <div className="relative h-24 w-full bg-slate-100">
                            <img
                              src={img.url}
                              alt={img.alt || `Ảnh ngoài #${pIdx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute top-1 left-1 text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 shadow-2xs">
                              Chờ duyệt #{pIdx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRejectPendingExternalImage(img.url)}
                              className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-600/90 hover:bg-rose-700 text-white text-[10px] font-black flex items-center justify-center cursor-pointer shadow-2xs"
                              title="Từ chối / Bỏ qua ảnh này"
                            >
                              ×
                            </button>
                          </div>
                          <div className="p-1.5 flex items-center justify-between gap-1 bg-white text-[10px]">
                            <button
                              type="button"
                              onClick={() => handleApprovePendingExternalImage(img, true)}
                              className="flex-1 py-1 px-1.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-black truncate cursor-pointer"
                              title="Duyệt ảnh này và gắn ngay vào nội dung bài viết"
                            >
                              ✓ Duyệt &amp; Gắn
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApprovePendingExternalImage(img, false)}
                              className="py-1 px-1.5 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold cursor-pointer shrink-0"
                              title="Duyệt đưa vào khay ảnh trong bài"
                            >
                              + Duyệt
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {extractedWebImages.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 pt-1">
                    {extractedWebImages.map((img, idx) => {
                      const isFeatured = featuredImageUrl === img.url;
                      const isEmbedded = content.includes(img.url);
                      return (
                        <div
                          key={`${img.url}-${idx}`}
                          className={`group relative rounded-xl overflow-hidden border-2 bg-white shadow-2xs transition-all ${
                            isFeatured
                              ? 'border-emerald-600 ring-2 ring-emerald-500/20'
                              : 'border-slate-200 hover:border-emerald-400'
                          }`}
                        >
                          <div className="relative h-20 w-full bg-slate-100">
                            <img
                              src={img.url}
                              alt={img.alt || `Ảnh #${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            <span
                              className={`absolute top-1 left-1 text-[9px] font-black px-1.5 py-0.5 rounded shadow-2xs ${
                                img.isExternal
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-emerald-600 text-white'
                              }`}
                            >
                              {img.isExternal ? `+Ảnh Ngoài #${idx + 1}` : `Ảnh Bài Gốc #${idx + 1}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const remaining = extractedWebImages.filter((_, i) => i !== idx);
                                setExtractedWebImages(remaining);
                                if (featuredImageUrl === img.url) {
                                  setFeaturedImageUrl(remaining[0]?.url || '');
                                }
                                setContent((prev) => {
                                  const escaped = img.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                                  return prev
                                    .replace(
                                      new RegExp(
                                        `<figure\\b[^>]*>[\\s\\S]*?${escaped}[\\s\\S]*?<\\/figure>\\s*`,
                                        'gi'
                                      ),
                                      ''
                                    )
                                    .trim();
                                });
                              }}
                              className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-600/90 hover:bg-rose-700 text-white text-[10px] font-black flex items-center justify-center cursor-pointer shadow-2xs"
                              title="Xóa ảnh này khỏi bài"
                            >
                              ×
                            </button>
                            <span
                              className={`absolute bottom-1 left-1 text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                isEmbedded
                                  ? 'bg-emerald-950/85 text-emerald-300'
                                  : 'bg-amber-600 text-white'
                              }`}
                            >
                              {isEmbedded ? '✓ Đã gắn vào bài' : 'Chưa gắn'}
                            </span>
                          </div>
                          <div className="p-1.5 flex items-center justify-between gap-1 bg-white text-[10px]">
                            <button
                              type="button"
                              onClick={() => {
                                setFeaturedImageUrl(img.url);
                                setFeaturedMediaId(0);
                                setFeaturedImageBase64('');
                              }}
                              className={`flex-1 py-0.5 px-1 rounded font-bold truncate cursor-pointer ${
                                isFeatured
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : 'bg-slate-100 hover:bg-emerald-50 text-slate-700'
                              }`}
                            >
                              {isFeatured ? '⭐ Ảnh đại diện' : 'Đặt đại diện'}
                            </button>
                            <button
                              type="button"
                              disabled={searchingExtImages}
                              onClick={() => void handleSearchByReferenceFace({ imageUrl: img.url })}
                              className="py-0.5 px-1.5 rounded bg-violet-100 hover:bg-violet-200 text-violet-900 font-bold cursor-pointer shrink-0 disabled:opacity-50"
                              title="Dùng khuôn mặt trong ảnh này làm ảnh mẫu để tìm thêm ảnh ngoài giống người này"
                            >
                              👤 Mặt
                            </button>
                            {!isEmbedded && (
                              <button
                                type="button"
                                onClick={() => {
                                  const altText = String(img.alt || title || 'Story Image').replace(
                                    /"/g,
                                    '&quot;'
                                  );
                                  const figHtml = `<figure class="wp-block-image size-large" style="margin: 26px 0; text-align: center;">\n  <img src="${img.url}" alt="${altText}" referrerpolicy="no-referrer" style="width: 100%; max-width: 840px; height: auto; border-radius: 12px; margin: 0 auto; display: block;" />\n  <figcaption style="font-size: 13px; color: #64748b; margin-top: 8px; font-style: italic;">${altText}</figcaption>\n</figure>`;
                                  setContent((prev) => `${prev}\n\n${figHtml}`);
                                }}
                                className="py-0.5 px-1.5 rounded bg-emerald-600 text-white font-bold cursor-pointer shrink-0"
                                title="Gắn ảnh này vào nội dung bài viết"
                              >
                                + Gắn
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs text-emerald-900 bg-white/80 rounded-lg px-3 py-2 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      💡 Chưa có ảnh trong bài viết. Hãy dán Link bài báo ở trên rồi bấm{' '}
                      <strong>&ldquo;Lấy Ảnh Trong Bài &amp; Gắn Tự Động Vào Bài (5–7 Ảnh)&rdquo;</strong> để hệ thống lấy toàn bộ ảnh bài gốc (và bù thêm ảnh ngoài nếu &lt; 5 ảnh) gắn thẳng vào bài viết!
                    </span>
                  </div>
                )}
              </div>

              {/* THANH CÔNG CỤ ĐỊNH DẠNG (TOOLBAR) */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 border-b border-slate-200 p-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => insertFormatting('<h2>', '</h2>', 'Tiêu đề phụ H2')}
                      className="p-1.5 hover:bg-white rounded-lg text-slate-700 border border-transparent hover:border-slate-200 cursor-pointer"
                      title="Thẻ tiêu đề H2"
                    >
                      <Heading2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => insertFormatting('<h3>', '</h3>', 'Tiêu đề phụ H3')}
                      className="p-1.5 hover:bg-white rounded-lg text-slate-700 border border-transparent hover:border-slate-200 cursor-pointer"
                      title="Thẻ tiêu đề H3"
                    >
                      <Heading3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => insertFormatting('<strong>', '</strong>', 'chữ in đậm')}
                      className="p-1.5 hover:bg-white rounded-lg text-slate-700 border border-transparent hover:border-slate-200 cursor-pointer"
                      title="In đậm"
                    >
                      <Bold className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => insertFormatting('<em>', '</em>', 'chữ in nghiêng')}
                      className="p-1.5 hover:bg-white rounded-lg text-slate-700 border border-transparent hover:border-slate-200 cursor-pointer"
                      title="In nghiêng"
                    >
                      <Italic className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        insertFormatting('<blockquote><p>', '</p></blockquote>', 'Câu trích dẫn nổi bật')
                      }
                      className="p-1.5 hover:bg-white rounded-lg text-slate-700 border border-transparent hover:border-slate-200 cursor-pointer"
                      title="Trích dẫn"
                    >
                      <Quote className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        insertFormatting('<ul>\n  <li>', '</li>\n  <li>Mục 2</li>\n</ul>', 'Mục 1')
                      }
                      className="p-1.5 hover:bg-white rounded-lg text-slate-700 border border-transparent hover:border-slate-200 cursor-pointer"
                      title="Danh sách gạch đầu dòng"
                    >
                      <List className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        insertFormatting('<a href="https://celeb24h.com" target="_blank">', '</a>', 'Văn bản liên kết')
                      }
                      className="p-1.5 hover:bg-white rounded-lg text-slate-700 border border-transparent hover:border-slate-200 cursor-pointer"
                      title="Chèn liên kết"
                    >
                      <Link2 className="w-4 h-4" />
                    </button>

                    {/* Nút tải ảnh chèn vào bài viết */}
                    <button
                      type="button"
                      onClick={() => inlineImageInputRef.current?.click()}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-800 border border-slate-200 rounded-lg text-xs font-bold cursor-pointer ml-1"
                      title="Tải ảnh từ máy tính lên WordPress và chèn vào bài viết"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
                      <span>+ Tải Ảnh Máy Tính Chèn Vào Bài</span>
                    </button>
                    <input
                      ref={inlineImageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleInlineImageUpload}
                      className="hidden"
                    />
                  </div>

                  {/* Nút chuyển chế độ Xem Trực Quan Có Ảnh / Song Song / Mã HTML */}
                  <div className="flex items-center space-x-1 bg-slate-200/70 p-0.5 rounded-lg text-xs">
                    <button
                      type="button"
                      onClick={() => setEditorViewMode('preview')}
                      className={`px-2.5 py-1 rounded-md font-bold cursor-pointer flex items-center space-x-1 ${
                        editorViewMode === 'preview'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-700 hover:bg-white/60'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Xem Bài &amp; Ảnh Đã Gắn</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorViewMode('split')}
                      className={`px-2.5 py-1 rounded-md font-bold cursor-pointer flex items-center space-x-1 ${
                        editorViewMode === 'split'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-700 hover:bg-white/60'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Sửa + Xem Ảnh Song Song</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorViewMode('visual')}
                      className={`px-2.5 py-1 rounded-md font-bold cursor-pointer flex items-center space-x-1 ${
                        editorViewMode === 'visual'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-700 hover:bg-white/60'
                      }`}
                    >
                      <Code className="w-3.5 h-3.5" />
                      <span>Sửa Mã HTML</span>
                    </button>
                  </div>
                </div>

                {editorViewMode === 'visual' ? (
                  <textarea
                    ref={contentTextareaRef}
                    rows={18}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    onPaste={handlePasteRichArticleContent}
                    placeholder="Nhập nội dung bài viết tại đây (hỗ trợ cả văn bản thường lẫn thẻ HTML <p>, <h2>, <h3>, <img>...)..."
                    className="w-full p-4 text-sm text-slate-800 font-sans leading-relaxed focus:outline-none resize-y"
                  />
                ) : editorViewMode === 'split' ? (
                  <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                    <textarea
                      ref={contentTextareaRef}
                      rows={20}
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      onPaste={handlePasteRichArticleContent}
                      placeholder="Sửa nội dung bài viết tại đây..."
                      className="w-full p-4 text-xs sm:text-sm text-slate-800 font-sans leading-relaxed focus:outline-none resize-y"
                    />
                    <div className="p-4 max-h-[600px] overflow-y-auto bg-white">
                      <h1 className="text-lg sm:text-xl font-black text-slate-900 mb-3">
                        {title || 'Tiêu đề bài viết'}
                      </h1>
                      {featuredImageUrl && (
                        <div className="mb-4">
                          <span className="inline-block text-[10px] font-black uppercase bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded mb-1">
                            Ảnh Đại Diện (Featured Image)
                          </span>
                          <img
                            src={featuredImageUrl}
                            alt={title}
                            referrerPolicy="no-referrer"
                            className="w-full max-h-64 object-cover rounded-xl border border-slate-200"
                          />
                        </div>
                      )}
                      <div
                        className="text-sm text-slate-800 space-y-3 leading-relaxed"
                        dangerouslySetInnerHTML={{
                          __html:
                            content ||
                            '<p class="text-slate-400 italic">Chưa có nội dung bài viết...</p>',
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-5 max-h-[680px] prose prose-slate max-w-none bg-white overflow-y-auto">
                    <h1 className="text-xl sm:text-2xl font-black text-slate-900 mb-3">
                      {title || 'Tiêu đề bài viết xem trước'}
                    </h1>
                    {featuredImageUrl && (
                      <div className="mb-5">
                        <span className="inline-block text-[10px] font-black uppercase bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded mb-1.5">
                          ⭐ Ảnh Đại Diện Bài Viết (Featured Image)
                        </span>
                        <img
                          src={featuredImageUrl}
                          alt={title}
                          referrerPolicy="no-referrer"
                          className="w-full max-h-96 object-cover rounded-xl border border-slate-200"
                        />
                      </div>
                    )}
                    <div
                      className="text-sm text-slate-800 space-y-3 leading-relaxed"
                      dangerouslySetInnerHTML={{
                        __html:
                          content ||
                          '<p class="text-slate-400 italic">Chưa có nội dung bài viết... Hãy dán Link bài báo ở mục 1 rồi bấm "Viết Lại 2.000–5.000 Từ + Lấy Ảnh Trong Bài & Gắn Vào Bài" để hệ thống tự động viết và gắn đầy đủ 5–7 ảnh vào bài.</p>',
                      }}
                    />
                  </div>
                )}

                <div className="bg-slate-50 border-t border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between text-xs text-slate-500">
                  <span>
                    Số từ: <strong className="text-slate-800">{seoAnalysis.words}</strong> từ · Ảnh gắn trong bài:{' '}
                    <strong className="text-emerald-700">{seoAnalysis.imageCount} ảnh</strong> · Thời gian đọc: ~
                    <strong className="text-slate-800">{seoAnalysis.readingMinutes}</strong> phút
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveLocalDraft}
                    className="text-emerald-700 hover:underline font-bold cursor-pointer"
                  >
                    💾 Lưu vào bộ nhớ nháp trình duyệt
                  </button>
                </div>
              </div>

              {/* TỐI ƯU META SEO & TỪ KHÓA */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-black text-slate-700 uppercase mb-1">
                    Từ Khóa Chính SEO (Focus Keyword)
                  </label>
                  <input
                    type="text"
                    value={focusKeyword}
                    onChange={(e) => setFocusKeyword(e.target.value)}
                    placeholder="VD: Beloved TV Host, Showbiz..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 uppercase mb-1">
                    Thẻ Tags (Cách nhau bằng dấu phẩy)
                  </label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="VD: Showbiz, Celebrity, Story..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-black text-slate-700 uppercase">
                    Mô Tả Ngắn / Meta Description (Excerpt)
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {excerpt.length} / 160 ký tự
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={excerpt}
                  onChange={(e) => setExcerpt(e.target.value)}
                  placeholder="Đoạn tóm tắt ngắn hiển thị trên Google và khi chia sẻ link lên Facebook Fanpage / Group..."
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800"
                />
              </div>
            </div>
            )}

            {/* BƯỚC 3: BẢNG KIỂM TRA ĐIỂM CHUẨN SEO */}
            {(editorSectionFilter === 'all' || editorSectionFilter === 'step3_seo') && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-black text-xs shrink-0">
                    B3
                  </span>
                  <div>
                    <h3 className="text-sm font-black text-slate-900">
                      Bước 3: Bảng Chấm Điểm Tối Ưu Chuẩn SEO (Real-time SEO Score)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Tự động đánh giá cấu trúc bài viết trước khi đẩy lên website
                    </p>
                  </div>
                </div>
                <div
                  className={`px-3.5 py-1.5 rounded-xl font-mono font-black text-sm ${
                    seoAnalysis.score >= 80
                      ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                      : seoAnalysis.score >= 50
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : 'bg-slate-100 text-slate-700 border border-slate-300'
                  }`}
                >
                  {seoAnalysis.score} / 100 điểm SEO
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {seoAnalysis.checks.map((chk, i) => (
                  <div
                    key={i}
                    className={`p-2.5 rounded-xl border flex items-start justify-between gap-2 ${
                      chk.passed
                        ? 'bg-emerald-50/50 border-emerald-200 text-emerald-950'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <div className="flex items-start space-x-2">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          chk.passed ? 'text-emerald-600' : 'text-slate-300'
                        }`}
                      />
                      <span>{chk.label}</span>
                    </div>
                    <span className="font-mono font-bold text-[11px] shrink-0">{chk.detail}</span>
                  </div>
                ))}
              </div>
            </div>
            )}
          </div>

          {/* CỘT PHẢI (1/3): CẤU HÌNH ĐẨY BÀI, MÃ NHÂN VIÊN, CHUYÊN MỤC & ẢNH ĐẠI DIỆN */}
          <div className="lg:col-span-1 space-y-5">
            {/* HỘP XUẤT BẢN & ĐẨY BÀI LÊN WEBSITE */}
            <div className="bg-white border-2 border-emerald-500 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center space-x-2">
                  <Send className="w-5 h-5 text-emerald-600" />
                  <div>
                    <h2 className="text-sm sm:text-base font-black text-slate-900">
                      Đẩy Bài Lên Website
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Đích:{' '}
                      {targetConfig.targetMode === 'default_wp'
                        ? siteUrl
                        : targetConfig.targetMode === 'yieldstudio_api'
                        ? `${siteUrl} (API v1)`
                        : targetConfig.targetMode}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-black text-emerald-700">Sẵn sàng</span>
              </div>

              {/* CHỌN MÃ NHÂN VIÊN & TÁC GIẢ TRÊN WEB */}
              <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
                <label className="text-xs font-black text-emerald-950 flex items-center space-x-1.5">
                  <UserCheck className="w-4 h-4 text-emerald-600" />
                  <span>Mã Nhân Viên Gắn Link & Tác Giả Web:</span>
                </label>
                <select
                  value={selectedEmployeeCode}
                  disabled={!isAdmin}
                  onChange={(e) => setSelectedEmployeeCode(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-black text-slate-900 disabled:bg-slate-100"
                >
                  {DEFAULT_WP_EMPLOYEE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label} ({opt.staffHint})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-emerald-800 leading-snug">
                  Sau khi đẩy bài, hệ thống tự động tạo link gắn đuôi{' '}
                  <strong className="font-mono">?{selectedEmployeeCode}</strong> để ghi nhận lượt xem
                  cho mã của bạn ở Bảng 10.
                </p>
              </div>

              {/* CHỌN CHUYÊN MỤC / CATALOG WEBSITE */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-black text-slate-800 uppercase flex items-center space-x-1.5">
                    <FolderOpen className="w-3.5 h-3.5 text-blue-600" />
                    <span>Chuyên Mục / Catalog Website</span>
                  </label>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowManualCatalogBox((prev) => !prev)}
                      className="text-[11px] font-bold text-amber-700 hover:underline cursor-pointer"
                    >
                      + Nhập tay Catalog
                    </button>
                    <button
                      type="button"
                      onClick={fetchRemoteWpData}
                      className="text-[11px] text-blue-600 hover:underline cursor-pointer"
                    >
                      Làm mới
                    </button>
                  </div>
                </div>

                {showManualCatalogBox && (
                  <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl space-y-1.5">
                    <input
                      type="text"
                      value={manualCatalogText}
                      onChange={(e) => setManualCatalogText(e.target.value)}
                      placeholder="Nhập Catalog cách nhau dấu phẩy (VD: Tin tức, Công nghệ, AI)..."
                      className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-semibold"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleSaveManualCatalogs()}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-black cursor-pointer"
                      >
                        ✅ Lưu Catalog
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 max-h-44 overflow-y-auto p-2 bg-slate-50 border border-slate-200 rounded-xl">
                  {categories.length === 0 ? (
                    <div className="col-span-2 text-center py-3 text-[11px] text-slate-500">
                      Chưa có Catalog tự động cho web này. Bấm{' '}
                      <button
                        type="button"
                        onClick={() => setShowManualCatalogBox(true)}
                        className="font-black text-amber-700 underline cursor-pointer"
                      >
                        + Nhập tay Catalog
                      </button>{' '}
                      để thêm ngay.
                    </div>
                  ) : (
                    categories.map((cat) => {
                      const checked = selectedCategories.includes(cat.id);
                      return (
                        <label
                          key={cat.id}
                          className={`flex items-center space-x-2 p-2 rounded-lg border text-xs font-bold cursor-pointer transition-all ${
                            checked
                              ? 'bg-blue-50 border-blue-400 text-blue-950'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedCategories((prev) => [...prev, cat.id]);
                              } else {
                                setSelectedCategories((prev) => prev.filter((id) => id !== cat.id));
                              }
                            }}
                            className="w-3.5 h-3.5 text-blue-600 rounded"
                          />
                          <span className="truncate">{cat.name}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* ẢNH ĐẠI DIỆN BÀI VIẾT (FEATURED IMAGE) */}
              <div className="space-y-2">
                <label className="text-xs font-black text-slate-800 uppercase flex items-center space-x-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-purple-600" />
                  <span>Ảnh Đại Diện Bài Viết (Featured Image)</span>
                </label>

                {featuredImageUrl ? (
                  <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                    <img
                      src={featuredImageUrl}
                      alt="Featured preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-40 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setFeaturedImageUrl('');
                        setFeaturedImageBase64('');
                        setFeaturedMediaId(0);
                      }}
                      className="absolute top-2 right-2 px-2.5 py-1 bg-slate-900/80 text-white rounded-lg text-[11px] font-bold cursor-pointer hover:bg-rose-600"
                    >
                      Xóa ảnh
                    </button>
                  </div>
                ) : (
                  <div
                    onClick={() => featuredFileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-4 text-center cursor-pointer bg-slate-50/70 hover:bg-emerald-50/40 transition-all"
                  >
                    <Upload className="w-6 h-6 text-slate-400 mx-auto mb-1" />
                    <span className="text-xs font-bold text-slate-700 block">
                      {uploadingMedia
                        ? 'Đang tải ảnh lên WordPress...'
                        : 'Bấm để tải ảnh đại diện từ máy tính'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Tự động upload lên thư viện Media của celeb24h.com
                    </span>
                  </div>
                )}

                <input
                  ref={featuredFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFeaturedFileSelect}
                  className="hidden"
                />

                <input
                  type="text"
                  value={featuredImageUrl.startsWith('data:') ? '' : featuredImageUrl}
                  onChange={(e) => {
                    setFeaturedImageUrl(e.target.value);
                    setFeaturedImageBase64('');
                    setFeaturedMediaId(0);
                  }}
                  placeholder="Hoặc dán trực tiếp URL ảnh đại diện (https://...)..."
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                />
              </div>

              {/* NÚT HÀNH ĐỘNG ĐẨY BÀI LÊN WEBSITE */}
              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  disabled={isPublishing || uploadingMedia}
                  onClick={() => handlePublishToWebsite('publish')}
                  className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-sm font-black shadow-md flex items-center justify-center space-x-2 cursor-pointer transition-all"
                >
                  {isPublishing ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Đang đẩy bài lên Website...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>
                        {editingPostId
                          ? 'Cập Nhật Bài Viết Lên Website'
                          : 'Đẩy Bài Lên Website Ngay (Publish)'}
                      </span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isPublishing || uploadingMedia}
                  onClick={() => handlePublishToWebsite('draft')}
                  className="w-full py-2 px-4 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 cursor-pointer transition-all"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Gửi Lưu Nháp Trên Website (Draft)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const cleanRaw = content.trim();
                    let formattedHtml =
                      cleanRaw.includes('<p') || cleanRaw.includes('<h') || cleanRaw.includes('<div')
                        ? cleanRaw
                        : cleanRaw
                            .split(/\n\s*\n/)
                            .filter(Boolean)
                            .map((para) => `<p style="margin: 0 0 22px 0; line-height: 1.85;">${para.trim().replace(/\n/g, '<br />')}</p>`)
                            .join('\n\n');
                    if (!/<img\b/i.test(formattedHtml) && extractedWebImages.length > 0) {
                      formattedHtml = distributeAndAttachImagesToHtml(
                        formattedHtml,
                        extractedWebImages,
                        title.trim()
                      );
                    }
                    const fullCopy = `<h1>${title.trim()}</h1>\n${excerpt.trim() ? `<p><em>${excerpt.trim()}</em></p>\n` : ''}${formattedHtml}`;
                    handleCopyText(fullCopy, 'manual_article_html');
                  }}
                  className="w-full py-2 px-4 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 rounded-xl text-xs font-black flex items-center justify-center space-x-1.5 cursor-pointer transition-all"
                >
                  <Copy className="w-3.5 h-3.5 text-amber-700" />
                  <span>
                    {copiedKey === 'manual_article_html'
                      ? '✅ Đã Copy HTML bài viết! Dán trực tiếp lên Web'
                      : '📋 Copy HTML bài viết (Dán tay lên Web)'}
                  </span>
                </button>
              </div>
            </div>

            {/* DANH SÁCH BẢN NHÁP LƯU TRÊN MÁY */}
            {localDrafts.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2.5">
                <h3 className="text-xs font-black text-slate-800 uppercase flex items-center space-x-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                  <span>Bản Nháp Đã Lưu Trên Máy ({localDrafts.length})</span>
                </h3>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {localDrafts.map((d) => (
                    <div
                      key={d.id}
                      className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2 text-xs"
                    >
                      <div
                        onClick={() => {
                          setTitle(d.title);
                          setSlug(d.slug);
                          setContent(d.content);
                          setExcerpt(d.excerpt);
                          setFocusKeyword(d.focusKeyword);
                          setTagsInput(d.tags);
                          setSelectedCategories(d.categories);
                          setFeaturedImageUrl(d.featuredImageUrl);
                        }}
                        className="min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="font-bold text-slate-900 truncate">{d.title}</div>
                        <div className="text-[10px] text-slate-500">{d.updatedAt}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteLocalDraft(d.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: DANH SÁCH BÀI VIẾT TRÊN WEBSITE (CELEB24H.COM) */}
      {/* =================================================================== */}
      {activeSubTab === 'posts' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900">
                Danh Sách Bài Viết Trên Website ({siteUrl})
              </h2>
              <p className="text-xs text-slate-500">
                Bấm <strong>Copy Link Mã NV ({selectedEmployeeCode})</strong> để lấy link có gắn mã nhân viên đi đăng Fanpage / Group
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={postSearch}
                  onChange={(e) => setPostSearch(e.target.value)}
                  placeholder="Tìm tiêu đề hoặc ID bài..."
                  className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900"
                />
              </div>

              <select
                value={postFilterEmployee}
                onChange={(e) => setPostFilterEmployee(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
              >
                <option value="ALL">Tất cả tác giả</option>
                {DEFAULT_WP_EMPLOYEE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                value={String(postFilterCategory)}
                onChange={(e) =>
                  setPostFilterCategory(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                }
                className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
              >
                <option value="ALL">Tất cả chuyên mục</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={fetchRemoteWpData}
                disabled={loadingRemote}
                className="inline-flex items-center space-x-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRemote ? 'animate-spin' : ''}`} />
                <span>Tải lại</span>
              </button>
            </div>
          </div>

          {remoteError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-bold">
              {remoteError}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-black uppercase border-b border-slate-200">
                <tr>
                  <th className="py-3 px-3 w-16">ID</th>
                  <th className="py-3 px-3">Bài Viết & Chuyên Mục</th>
                  <th className="py-3 px-3">Tác Giả Web</th>
                  <th className="py-3 px-3">Link Gắn Mã Nhân Viên ({selectedEmployeeCode})</th>
                  <th className="py-3 px-3 text-center">Trạng Thái</th>
                  <th className="py-3 px-3 text-right">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRemotePosts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      {loadingRemote
                        ? 'Đang tải danh sách bài viết từ celeb24h.com...'
                        : 'Không tìm thấy bài viết nào khớp bộ lọc.'}
                    </td>
                  </tr>
                ) : (
                  filteredRemotePosts.map((post) => {
                    const cleanUrl = post.link.replace(/\/+$/, '');
                    const myTrackingUrl = `${cleanUrl}${
                      cleanUrl.includes('?') ? '&' : '?'
                    }${selectedEmployeeCode}`;

                    return (
                      <tr key={post.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-3 font-mono font-bold text-slate-500">
                          #{post.id}
                        </td>
                        <td className="py-3 px-3 max-w-md">
                          <div className="flex items-start space-x-3">
                            {post.featuredImageUrl && (
                              <img
                                src={post.featuredImageUrl}
                                alt=""
                                className="w-12 h-12 rounded-lg object-cover shrink-0 border border-slate-200"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="font-black text-slate-900 text-xs sm:text-sm line-clamp-2">
                                {post.title}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {post.categoryNames.join(', ')} · {post.date.replace('T', ' ').slice(0, 16)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-bold text-slate-700">
                          {post.authorName}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center space-x-2">
                            <span className="font-mono text-xs text-emerald-800 font-bold truncate max-w-[230px]">
                              {myTrackingUrl}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyText(myTrackingUrl, `post-${post.id}`)}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-black cursor-pointer shrink-0"
                            >
                              {copiedKey === `post-${post.id}` ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>Đã Copy</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy Link ?{selectedEmployeeCode}</span>
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`font-bold ${
                              post.status === 'publish' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {post.status === 'publish' ? 'Đã đăng' : 'Bản nháp'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center space-x-1.5">
                            {onNavigateToTab && (
                              <button
                                type="button"
                                onClick={() => handleSendLinkToImageStudio(post.link)}
                                className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold cursor-pointer"
                                title="Đưa bài này sang Tab Làm Ảnh để tự động bóc ảnh & ghép 8 mẫu bài 3:4 + 4 mẫu Story 9:16"
                              >
                                🎨 Làm ảnh
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void handleInspectOrUpdateOldCeleb24hLinks(true, post.link)
                              }
                              className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-black cursor-pointer"
                              title="Tự động kiểm tra bài cũ trên celeb24h.com và bổ sung đầy đủ những phần còn thiếu (Nội dung 40-50 từ/đoạn, H2, Ảnh đại diện, 5-7 Ảnh, 2 Video YouTube, Excerpt, Tags)"
                            >
                              🛠️ Bù phần thiếu
                            </button>
                            <button
                              type="button"
                              onClick={() => handleLoadRemotePostToEdit(post)}
                              className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold cursor-pointer"
                            >
                              Sửa bài
                            </button>
                            <a
                              href={myTrackingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg border border-slate-200"
                              title="Xem trên web"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: CẤU HÌNH ĐÍCH ĐẨY BÀI (WORDPRESS & WEBHOOK API) */}
      {/* =================================================================== */}
      {activeSubTab === 'settings' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs max-w-3xl space-y-5">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900">
              Cấu Hình Kết Nối Website & Webhook API
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mặc định hệ thống đã kết nối trực tiếp với <strong>https://celeb24h.com</strong>. Bạn cũng có thể kết nối với <strong>https://yieldstudio.com</strong> hoặc WordPress cá nhân.
            </p>
          </div>

          {/* NÚT KẾT NỐI NHANH YIELDSTUDIO API V1 */}
          <div className="p-4 bg-violet-50 border border-violet-300 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-black text-violet-950 flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-violet-600" />
                <span>⚡ Kết Nối Yield Studio REST API v1 (https://yieldstudio.com/api/v1/)</span>
              </h3>
              <p className="text-[11px] text-violet-800 mt-0.5">
                Dùng Bearer token chính thức qua biến môi trường <strong>YIELDSTUDIO_API_TOKEN</strong> để đồng bộ domain/chuyên mục/bài viết và đăng bài trực tiếp mà không gặp CAPTCHA Turnstile.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const next: CustomTargetConfig = {
                  ...targetConfig,
                  targetMode: 'yieldstudio_api',
                  customWpUrl: 'https://yieldstudio.com',
                };
                setTargetConfig(next);
                localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                setSiteUrl('https://yieldstudio.com');
                setShowSiteAuthBox(true);
                void handleTestConnection(next);
              }}
              className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black cursor-pointer shadow-2xs shrink-0"
            >
              🔗 Dùng API v1
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => {
                const next = { ...targetConfig, targetMode: 'default_wp' as const };
                setTargetConfig(next);
                localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
              }}
              className={`p-3.5 rounded-xl border-2 text-left cursor-pointer transition-all ${
                targetConfig.targetMode === 'default_wp'
                  ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Globe className="w-5 h-5 text-emerald-600 mb-1" />
              <div className="text-xs font-black">WordPress Hệ Thống</div>
              <div className="text-[11px] opacity-80">celeb24h.com (Đã kết nối sẵn)</div>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = { ...targetConfig, targetMode: 'custom_wp' as const };
                setTargetConfig(next);
                localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
              }}
              className={`p-3.5 rounded-xl border-2 text-left cursor-pointer transition-all ${
                targetConfig.targetMode === 'custom_wp'
                  ? 'bg-blue-50 border-blue-500 text-blue-950'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Settings className="w-5 h-5 text-blue-600 mb-1" />
              <div className="text-xs font-black">Website Tùy Chỉnh / WP</div>
              <div className="text-[11px] opacity-80">Đăng nhập trực tiếp hoặc REST API</div>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = { ...targetConfig, targetMode: 'webhook' as const };
                setTargetConfig(next);
                localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
              }}
              className={`p-3.5 rounded-xl border-2 text-left cursor-pointer transition-all ${
                targetConfig.targetMode === 'webhook'
                  ? 'bg-purple-50 border-purple-500 text-purple-950'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Webhook className="w-5 h-5 text-purple-600 mb-1" />
              <div className="text-xs font-black">Webhook API</div>
              <div className="text-[11px] opacity-80">Đẩy JSON sang Endpoint bất kỳ</div>
            </button>
          </div>

          {targetConfig.targetMode === 'custom_wp' && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Địa chỉ Website (URL)
                  </label>
                  <input
                    type="text"
                    value={targetConfig.customWpUrl}
                    onChange={(e) => {
                      const next = { ...targetConfig, customWpUrl: e.target.value };
                      setTargetConfig(next);
                      localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                    }}
                    placeholder="https://example.com"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Link Trang Đăng Nhập (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={targetConfig.customWpLoginUrl || ''}
                    onChange={(e) => {
                      const next = { ...targetConfig, customWpLoginUrl: e.target.value };
                      setTargetConfig(next);
                      localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                    }}
                    placeholder="https://yieldstudio.com/dash/login"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Email / Username
                  </label>
                  <input
                    type="text"
                    value={targetConfig.customWpUser}
                    onChange={(e) => {
                      const next = { ...targetConfig, customWpUser: e.target.value };
                      setTargetConfig(next);
                      localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                    }}
                    placeholder="Nhập email hoặc username..."
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Mật khẩu (Password)
                  </label>
                  <input
                    type="password"
                    value={targetConfig.customWpAppPassword}
                    onChange={(e) => {
                      const next = { ...targetConfig, customWpAppPassword: e.target.value };
                      setTargetConfig(next);
                      localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                    }}
                    placeholder="Nhập mật khẩu đăng nhập web..."
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={loadingRemote}
                  onClick={() => void handleTestConnection(targetConfig)}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-black disabled:opacity-50 text-white text-xs font-black cursor-pointer shrink-0"
                >
                  🔌 Kiểm tra kết nối
                </button>
              </div>
            </div>
          )}

          {targetConfig.targetMode === 'webhook' && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Webhook Endpoint URL (POST)
                </label>
                <input
                  type="text"
                  value={targetConfig.webhookUrl}
                  onChange={(e) => {
                    const next = { ...targetConfig, webhookUrl: e.target.value };
                    setTargetConfig(next);
                    localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                  }}
                  placeholder="https://api.yourwebsite.com/webhook/publish"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Bearer Token / Secret Key (Tùy chọn)
                </label>
                <input
                  type="password"
                  value={targetConfig.webhookSecret}
                  onChange={(e) => {
                    const next = { ...targetConfig, webhookSecret: e.target.value };
                    setTargetConfig(next);
                    localStorage.setItem(LOCAL_TARGET_CONFIG_KEY, JSON.stringify(next));
                  }}
                  placeholder="Secret token..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
