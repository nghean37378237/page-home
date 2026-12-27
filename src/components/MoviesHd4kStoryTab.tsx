import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  AppUser,
  UserAccount,
  DEFAULT_WP_EMPLOYEE_OPTIONS,
  resolveAccountWpEmployeeCode,
} from '../types';
import {
  BookOpen,
  Sparkles,
  Send,
  RefreshCw,
  ExternalLink,
  Copy,
  Check,
  Image as ImageIcon,
  Upload,
  Eye,
  Code,
  Columns,
  Heading2,
  Heading3,
  Bold,
  Italic,
  Quote,
  Settings,
  FileText,
  Trash2,
  Edit3,
  Link2,
  Clock,
  CheckCircle2,
  AlertCircle,
  Globe,
  Search,
  Plus,
  FolderOpen,
  Tag,
  UserCheck,
  Wand2,
  Youtube,
  Play,
  X,
  Shuffle,
} from 'lucide-react';
import {
  parseShortVideoUrl,
  isShortVideoUrl,
  ShortVideoPlatform,
} from '../utils/shortVideoUrl';
import {
  VideoFrameCandidate,
  pickRandomVideoFrame,
  isImageDataUrl,
} from '../utils/videoFramePicker';
import { formatStoryHtmlWithAiryBreaks } from '../utils/storyParagraphFormatter';
import {
  isGenericOrWeakStoryTitle,
  isBoilerplateStoryText,
  normalizeAndDeduplicateChapterHeadings,
  stripChapterHeadingPrefix,
} from '../utils/storyTitleHelper';

interface MoviesWpCategoryItem {
  id: number;
  name: string;
  slug: string;
  count: number;
}

interface MoviesWpPostItem {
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
  postType?: 'posts' | 'np_story' | 'np_chapter';
}

interface StoryImageCandidate {
  url: string;
  alt: string;
  label?: string;
  isInVideoFrame?: boolean;
  isFeatured?: boolean;
  isExternal?: boolean;
}

interface StoryChapterItem {
  chapterNumber: number;
  heading: string;
  slug: string;
  contentHtml: string;
  excerpt: string;
  wordCount: number;
  isMainContent: boolean;
  publishedPostId?: number;
  publishedLink?: string;
}

interface LocalStoryDraft {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string;
  tags: string;
  categories: number[];
  featuredImageUrl: string;
  employeeCode: string;
  storyStyle: StoryStyleKey;
  language: 'en' | 'vi';
  chapters?: StoryChapterItem[];
  updatedAt: string;
}

interface MoviesTargetConfig {
  targetMode: 'default_wp' | 'custom_wp' | 'webhook';
  customWpUrl: string;
  customWpUser: string;
  customWpAppPassword: string;
  webhookUrl: string;
  webhookSecret: string;
}

type StoryStyleKey =
  | 'emotional_drama'
  | 'movie_story'
  | 'mystery_twist'
  | 'romance_life'
  | 'celebrity_chronicle';

type StoryPovKey = 'third_person' | 'first_person';

interface MoviesHd4kStoryTabProps {
  currentUser: AppUser;
  accounts?: UserAccount[];
  onNavigateToTab?: (tab: string) => void;
}

const LOCAL_STORY_DRAFTS_KEY = 'movieshd4k_story_local_drafts_v1';
const LOCAL_MOVIES_CONFIG_KEY = 'movieshd4k_story_target_cfg_v1';

const STORY_STYLE_OPTIONS: { key: StoryStyleKey; label: string; hint: string }[] = [
  { key: 'emotional_drama', label: 'Cảm Động · Nhân Văn', hint: 'Chiều sâu tâm lý & cao trào chạm cảm xúc' },
  { key: 'movie_story', label: 'Kể Chuyện Phim', hint: 'Theo phân cảnh điện ảnh kịch tính' },
  { key: 'mystery_twist', label: 'Bí Ẩn · Plot Twist', hint: 'Cài cắm manh mối & cú bẻ lái bất ngờ' },
  { key: 'romance_life', label: 'Tình Cảm · Gia Đình', hint: 'Chân thật, ấm áp & những lựa chọn khó khăn' },
  { key: 'celebrity_chronicle', label: 'Hậu Trường · Hồi Ký', hint: 'Chuyện đời ngôi sao kể theo lối tự sự' },
];

function slugifyStoryText(input: string): string {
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

function stripTagsPlain(html: string): string {
  return (html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function countPlainWords(html: string): number {
  const plain = stripTagsPlain(html);
  return plain ? plain.split(/\s+/).filter(Boolean).length : 0;
}

function formatHtmlIntoShortLines(html: string): string {
  return formatStoryHtmlWithAiryBreaks(html);
}

function stripSharedCoverFromChapterHtml(html: string): string {
  return String(html || '')
    .replace(/<figure\b[^>]*class=["'][^"']*story-shared-cover[^"']*["'][^>]*>[\s\S]*?<\/figure>\s*/gi, '')
    .trim();
}

async function parseJsonSafe(res: Response): Promise<any> {
  const raw = await res.text();
  if (!raw) {
    throw new Error(`Máy chủ không trả về dữ liệu (HTTP ${res.status})`);
  }
  try {
    return JSON.parse(raw);
  } catch {
    const cleanSnippet = raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    throw new Error(
      `API không trả về JSON hợp lệ (HTTP ${res.status})${cleanSnippet ? `: ${cleanSnippet}` : ''}`
    );
  }
}

export const MoviesHd4kStoryTab: React.FC<MoviesHd4kStoryTabProps> = ({
  currentUser,
  accounts = [],
  onNavigateToTab,
}) => {
  const isAdmin = currentUser.role === 'admin';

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
      ) || (isAdmin ? 'A0006' : 'M2001')
    );
  }, [viewerMatchedAccount, currentUser, isAdmin]);

  // Sub-tabs
  const [activeSubTab, setActiveSubTab] = useState<'editor' | 'posts' | 'drafts' | 'settings'>('editor');

  // Remote WordPress state
  const [siteUrl, setSiteUrl] = useState('https://movieshd4k.com');
  const [loginUrl, setLoginUrl] = useState('https://movieshd4k.com/nghean3737');
  const [authConnected, setAuthConnected] = useState(false);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [authWarning, setAuthWarning] = useState<string | null>(null);
  const [categories, setCategories] = useState<MoviesWpCategoryItem[]>([
    { id: 12, name: 'Story', slug: 'story', count: 1 },
    { id: 7, name: 'Film', slug: 'film', count: 86 },
    { id: 6, name: 'showbiz', slug: 'new', count: 5 },
    { id: 11, name: 'Hotnew', slug: 'hotnew', count: 0 },
    { id: 14, name: 'Post', slug: 'post', count: 0 },
  ]);
  const [remotePosts, setRemotePosts] = useState<MoviesWpPostItem[]>([]);
  const [remoteChapters, setRemoteChapters] = useState<MoviesWpPostItem[]>([]);
  const [remotePostFilter, setRemotePostFilter] = useState<'all' | 'np_story' | 'np_chapter' | 'posts'>('all');
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [postSearch, setPostSearch] = useState('');

  // Editor state
  const [editingPostId, setEditingPostId] = useState<number | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [autoSlug, setAutoSlug] = useState(true);
  const [content, setContent] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [tagsInput, setTagsInput] = useState('Story, MoviesHD4K');
  const [postType, setPostType] = useState<'np_story' | 'posts'>('np_story');
  const [genres, setGenres] = useState<MoviesWpCategoryItem[]>([]);
  const [selectedGenres, setSelectedGenres] = useState<number[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<number[]>([12]); // Default Story
  const [selectedEmployeeCode, setSelectedEmployeeCode] = useState<string>(defaultEmployeeCode);
  const [publishStatus, setPublishStatus] = useState<'publish' | 'draft'>('publish');
  const [editorViewMode, setEditorViewMode] = useState<'preview' | 'split' | 'html'>('preview');

  // Featured & story images
  const [featuredMediaId, setFeaturedMediaId] = useState<number>(0);
  const [featuredImageUrl, setFeaturedImageUrl] = useState('');
  const [featuredImageBase64, setFeaturedImageBase64] = useState('');
  const [featuredImageAlt, setFeaturedImageAlt] = useState('');
  const [manualImageUrlInput, setManualImageUrlInput] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [storyImages, setStoryImages] = useState<StoryImageCandidate[]>([]);

  // AI Story Studio controls (Free Tier Gemini)
  const [aiMode, setAiMode] = useState<'from_youtube' | 'from_idea' | 'from_url' | 'rewrite_draft'>('from_youtube');
  const [aiYoutubeUrl, setAiYoutubeUrl] = useState('');
  const [youtubePreviewMeta, setYoutubePreviewMeta] = useState<{
    platform: ShortVideoPlatform;
    videoId: string;
    title: string;
    authorName: string;
    authorHandle?: string;
    durationSeconds?: number;
    description: string;
    thumbnailUrl: string;
    videoFrames?: VideoFrameCandidate[];
    isShorts: boolean;
  } | null>(null);
  const [loadingYoutubeMeta, setLoadingYoutubeMeta] = useState(false);
  const [youtubePlotSummary, setYoutubePlotSummary] = useState('');
  const lastAutoFramedVideoKeyRef = useRef<string>('');
  const [aiTopic, setAiTopic] = useState('');
  const [aiSourceUrl, setAiSourceUrl] = useState('');
  const [aiKeyword, setAiKeyword] = useState('');
  const [storyStyle, setStoryStyle] = useState<StoryStyleKey>('emotional_drama');
  const [storyPov, setStoryPov] = useState<StoryPovKey>('third_person');
  const [chapterCount, setChapterCount] = useState<number>(4);
  const [aiLanguage, setAiLanguage] = useState<'en' | 'vi'>('en');
  const [aiLoading, setAiLoading] = useState(false);
  const [generatingTitle, setGeneratingTitle] = useState(false);
  const [extractingSource, setExtractingSource] = useState(false);
  const [searchingImages, setSearchingImages] = useState(false);

  const parsedShortVideo = useMemo(() => parseShortVideoUrl(aiYoutubeUrl), [aiYoutubeUrl]);

  useEffect(() => {
    if (!parsedShortVideo) {
      setYoutubePreviewMeta(null);
      setLoadingYoutubeMeta(false);
      lastAutoFramedVideoKeyRef.current = '';
      return;
    }

    const videoKey = `${parsedShortVideo.platform}:${parsedShortVideo.videoId}`;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoadingYoutubeMeta(true);
      try {
        const res = await fetch('/api/movieshd4k-publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'extract_short_video',
            videoUrl: parsedShortVideo.canonicalUrl,
          }),
          signal: controller.signal,
        });
        const data = await parseJsonSafe(res);
        if (!controller.signal.aborted && res.ok && data?.ok && data.video) {
          const extractedFrames: VideoFrameCandidate[] = Array.isArray(data.videoFrames)
            ? data.videoFrames
            : Array.isArray(data.video.videoFrames)
            ? data.video.videoFrames
            : [];
          const pickedFrameUrl = String(
            data.featuredImageUrl ||
              data.video.pickedFrameUrl ||
              data.video.bestThumbnailUrl ||
              data.video.thumbnailUrl ||
              (parsedShortVideo.platform === 'youtube' ? parsedShortVideo.thumbnailUrl : '')
          ).trim();

          setYoutubePreviewMeta({
            platform: (data.video.platform || parsedShortVideo.platform) as ShortVideoPlatform,
            videoId: String(data.video.videoId || parsedShortVideo.videoId),
            title: String(data.video.title || ''),
            authorName: String(data.video.authorName || ''),
            authorHandle: data.video.authorHandle ? String(data.video.authorHandle) : undefined,
            durationSeconds:
              typeof data.video.durationSeconds === 'number' ? data.video.durationSeconds : undefined,
            description: String(data.video.description || ''),
            thumbnailUrl: pickedFrameUrl,
            videoFrames: extractedFrames,
            isShorts:
              parsedShortVideo.platform === 'tiktok' ? true : Boolean(parsedShortVideo.isShorts),
          });

          if (Array.isArray(data.images) && data.images.length > 0) {
            setStoryImages(data.images);
          }

          // Automatically pick 1 real in-video frame as the post Featured Image for each new video
          // and clear stale title/slug/postId from any previous story so each video gets its own title
          if (lastAutoFramedVideoKeyRef.current !== videoKey) {
            const hadPreviousVideo = Boolean(lastAutoFramedVideoKeyRef.current);
            lastAutoFramedVideoKeyRef.current = videoKey;
            if (hadPreviousVideo || isGenericOrWeakStoryTitle(title)) {
              setEditingPostId(undefined);
              setPublishedResult(null);
              setTitle('');
              setSlug('');
              setAutoSlug(true);
              setYoutubePlotSummary('');
            }
            if (pickedFrameUrl) {
              setFeaturedImageUrl(pickedFrameUrl);
              setFeaturedImageBase64(isImageDataUrl(pickedFrameUrl) ? pickedFrameUrl : '');
              setFeaturedMediaId(0);
              setFeaturedImageAlt(
                String(data.video.title || '') ||
                  (parsedShortVideo.platform === 'tiktok'
                    ? 'Ảnh cắt từ video TikTok'
                    : 'Ảnh cắt từ video YouTube Shorts')
              );
            }
          }
        }
      } catch {
        // Ignore abort / preview metadata errors; instant preview still displays
      } finally {
        if (!controller.signal.aborted) {
          setLoadingYoutubeMeta(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [parsedShortVideo]);

  // Multi-chapter state (Chapter 1 = Main Story, Chapters 2..N = Linked Chapters, ~500 words each)
  const [storyChapters, setStoryChapters] = useState<StoryChapterItem[]>([]);
  const [activeChapterIndex, setActiveChapterIndex] = useState<number>(0);
  const [previewAllChapters, setPreviewAllChapters] = useState<boolean>(false);

  // Publishing & feedback
  const [publishing, setPublishing] = useState(false);
  const [publishProgress, setPublishProgress] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [publishedResult, setPublishedResult] = useState<{
    postId?: number;
    link?: string;
    trackingLink?: string;
    status?: string;
    chapters?: { chapterNumber: number; heading: string; postId: number; link: string; trackingLink: string }[];
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Local drafts
  const [localDrafts, setLocalDrafts] = useState<LocalStoryDraft[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_STORY_DRAFTS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Target connection config
  const [targetConfig, setTargetConfig] = useState<MoviesTargetConfig>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_MOVIES_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          targetMode: parsed.targetMode || 'default_wp',
          customWpUrl: parsed.customWpUrl || 'https://movieshd4k.com',
          customWpUser: parsed.customWpUser || '',
          customWpAppPassword: parsed.customWpAppPassword || '',
          webhookUrl: parsed.webhookUrl || '',
          webhookSecret: parsed.webhookSecret || '',
        };
      }
    } catch {}
    return {
      targetMode: 'default_wp',
      customWpUrl: 'https://movieshd4k.com',
      customWpUser: '',
      customWpAppPassword: '',
      webhookUrl: '',
      webhookSecret: '',
    };
  });

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSelectedEmployeeCode(defaultEmployeeCode);
  }, [defaultEmployeeCode]);

  useEffect(() => {
    if (autoSlug && title) {
      setSlug(slugifyStoryText(title));
    }
  }, [title, autoSlug]);

  const saveDraftsToStorage = useCallback((next: LocalStoryDraft[]) => {
    setLocalDrafts(next);
    try {
      localStorage.setItem(LOCAL_STORY_DRAFTS_KEY, JSON.stringify(next));
    } catch {}
  }, []);

  const saveTargetConfig = useCallback((next: MoviesTargetConfig) => {
    setTargetConfig(next);
    try {
      localStorage.setItem(LOCAL_MOVIES_CONFIG_KEY, JSON.stringify(next));
    } catch {}
  }, []);

  const loadRemoteData = useCallback(async () => {
    setLoadingRemote(true);
    setRemoteError(null);
    try {
      const res = await fetch('/api/movieshd4k-publish');
      const data = await parseJsonSafe(res);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Không thể tải dữ liệu từ movieshd4k.com');
      }
      if (data.siteUrl) setSiteUrl(data.siteUrl);
      if (data.loginUrl) setLoginUrl(data.loginUrl);
      setAuthConnected(Boolean(data.authConnected));
      if (typeof data.aiConfigured === 'boolean') {
        setAiConfigured(data.aiConfigured);
      }
      setAuthWarning(data.authWarning || null);
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        setCategories(data.categories);
        const storyCat = data.categories.find(
          (c: MoviesWpCategoryItem) => c.slug === 'story' || c.name.toLowerCase() === 'story'
        );
        if (storyCat && selectedCategories.length === 0) {
          setSelectedCategories([storyCat.id]);
        }
      }
      if (Array.isArray(data.genres)) {
        setGenres(data.genres);
      }
      if (Array.isArray(data.posts)) {
        setRemotePosts(data.posts);
      }
      if (Array.isArray(data.chapters)) {
        setRemoteChapters(data.chapters);
      }
    } catch (err: any) {
      setRemoteError(err?.message || 'Lỗi kết nối tới movieshd4k.com');
    } finally {
      setLoadingRemote(false);
    }
  }, [selectedCategories.length]);

  useEffect(() => {
    void loadRemoteData();
  }, [loadRemoteData]);

  const handleCopyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {}
  };

  const syncSharedCoverImageAcrossChapters = useCallback(() => {
    setContent((prev) => stripSharedCoverFromChapterHtml(prev));
    setStoryChapters((prev) =>
      prev.map((ch) => {
        const updatedHtml = stripSharedCoverFromChapterHtml(ch.contentHtml);
        return {
          ...ch,
          contentHtml: updatedHtml,
          wordCount: countPlainWords(updatedHtml),
        };
      })
    );
  }, []);

  const applySelectedCoverImage = useCallback(
    (url: string, altText?: string) => {
      const cleanUrl = String(url || '').trim();
      if (!cleanUrl) return;
      setFeaturedImageUrl(cleanUrl);
      setFeaturedImageBase64(isImageDataUrl(cleanUrl) ? cleanUrl : '');
      setFeaturedMediaId(0);
      if (altText !== undefined) {
        setFeaturedImageAlt(altText);
      }
      syncSharedCoverImageAcrossChapters();
    },
    [syncSharedCoverImageAcrossChapters]
  );

  const handlePickRandomVideoFrame = useCallback(() => {
    const frames = youtubePreviewMeta?.videoFrames || [];
    if (frames.length === 0) return;
    const inVideoOnly = frames.filter((f) => f.isInVideoFrame);
    const pool = inVideoOnly.length >= 2 ? inVideoOnly : frames;
    const currentIdx = pool.findIndex((f) => f.url === featuredImageUrl);
    const picked = pickRandomVideoFrame(pool, currentIdx >= 0 ? currentIdx : undefined);
    if (!picked) return;
    const chosen = picked.item;
    applySelectedCoverImage(chosen.url, chosen.alt || youtubePreviewMeta?.title || title);
    setYoutubePreviewMeta((prev) => (prev ? { ...prev, thumbnailUrl: chosen.url } : prev));
    const labelText = chosen.label || 'khung hình khác trong video';
    const noticeLabel = labelText.toLowerCase().includes('trong video')
      ? labelText
      : `${labelText} trong video`;
    setNotice({
      type: 'success',
      message: `Đã đổi ngẫu nhiên sang ${noticeLabel} làm ảnh đại diện cho bài.`,
    });
  }, [youtubePreviewMeta, featuredImageUrl, applySelectedCoverImage, title]);

  const handleUpdateActiveContent = useCallback(
    (nextHtml: string) => {
      setContent(nextHtml);
      setStoryChapters((prev) => {
        if (prev.length === 0 || activeChapterIndex < 0 || activeChapterIndex >= prev.length) {
          return prev;
        }
        return prev.map((ch, idx) =>
          idx === activeChapterIndex
            ? { ...ch, contentHtml: nextHtml, wordCount: countPlainWords(nextHtml) }
            : ch
        );
      });
    },
    [activeChapterIndex]
  );

  const handleUpdateActiveChapterHeading = useCallback(
    (nextHeading: string) => {
      setStoryChapters((prev) =>
        prev.map((ch, idx) =>
          idx === activeChapterIndex ? { ...ch, heading: nextHeading } : ch
        )
      );
    },
    [activeChapterIndex]
  );

  const handleSelectChapterTab = useCallback(
    (idx: number) => {
      setPreviewAllChapters(false);
      setActiveChapterIndex(idx);
      const target = storyChapters[idx];
      if (target) {
        setContent(target.contentHtml);
      }
    },
    [storyChapters]
  );

  const handleAddChapterTab = useCallback(() => {
    const nextNum = storyChapters.length === 0 ? 2 : storyChapters.length + 1;
    const baseSlug = slug || slugifyStoryText(title) || `story-${Date.now()}`;
    const baseChapters: StoryChapterItem[] =
      storyChapters.length > 0
        ? storyChapters
        : [
            {
              chapterNumber: 1,
              heading:
                aiLanguage === 'vi'
                  ? 'Chương 1 (Nội dung chính)'
                  : 'Chapter 1 (Main Story)',
              slug: baseSlug,
              contentHtml: content,
              excerpt: excerpt || title,
              wordCount: countPlainWords(content),
              isMainContent: true,
            },
          ];

    const newHtml = '<p></p>';
    const nextChapter: StoryChapterItem = {
      chapterNumber: nextNum,
      heading: '',
      slug: `${baseSlug}-chuong-${nextNum}`,
      contentHtml: newHtml,
      excerpt: '',
      wordCount: countPlainWords(newHtml),
      isMainContent: false,
    };
    const nextList = normalizeAndDeduplicateChapterHeadings([...baseChapters, nextChapter], {
      storyTitle: title,
      language: aiLanguage,
    });
    setStoryChapters(nextList);
    setActiveChapterIndex(nextList.length - 1);
    setPreviewAllChapters(false);
    setContent(newHtml);
  }, [storyChapters, slug, title, aiLanguage, content, excerpt]);

  const handleRemoveChapterTab = useCallback(
    (idxToRemove: number) => {
      if (idxToRemove <= 0) return; // Chương 1 (Nội dung câu chuyện) luôn được giữ
      const filtered = storyChapters
        .filter((_, idx) => idx !== idxToRemove)
        .map((ch, i) => ({
          ...ch,
          chapterNumber: i + 1,
          isMainContent: i === 0,
        }));
      setStoryChapters(filtered);
      const nextIdx = Math.max(0, Math.min(activeChapterIndex, filtered.length - 1));
      setActiveChapterIndex(nextIdx);
      if (filtered[nextIdx]) {
        setContent(filtered[nextIdx].contentHtml);
      }
    },
    [storyChapters, activeChapterIndex]
  );

  const handleAutoSplitStoryIntoChapters = useCallback(() => {
    const rawHtml =
      storyChapters.length > 0
        ? storyChapters.map((ch, idx) => (idx === activeChapterIndex ? content : ch.contentHtml)).join('\n')
        : content;
    const strippedWithoutCover = rawHtml
      .replace(/<figure\b[^>]*class=["'][^"']*story-shared-cover[^"']*["'][^>]*>[\s\S]*?<\/figure>\s*/gi, '')
      .replace(/<hr class="wp-block-separator" \/>\s*<div class="story-chapter-navigation"[\s\S]*$/i, '')
      .trim();

    if (!strippedWithoutCover) {
      setNotice({ type: 'error', message: 'Chưa có nội dung để tách thành các chương (~500 từ/chương).' });
      return;
    }

    const paragraphMatches = [...strippedWithoutCover.matchAll(/<(p|h2|h3|blockquote)\b[^>]*>[\s\S]*?<\/\1>/gi)].map(
      (m) => m[0]
    );
    const blocks =
      paragraphMatches.length > 0
        ? paragraphMatches
        : strippedWithoutCover
            .split(/\n{2,}/)
            .map((p) => p.trim())
            .filter(Boolean)
            .map((p) => (p.startsWith('<') ? p : `<p>${p}</p>`));

    const buckets: { heading: string; htmlParts: string[] }[] = [];
    let currentParts: string[] = [];
    let currentWords = 0;
    let currentHeading = '';

    for (const block of blocks) {
      const isHeading = /^<h[23]\b/i.test(block);
      const blockWords = countPlainWords(block);

      if (isHeading && currentWords >= 220 && currentParts.length > 0) {
        buckets.push({
          heading: currentHeading,
          htmlParts: currentParts,
        });
        currentParts = [block];
        currentHeading = stripTagsPlain(block);
        currentWords = blockWords;
        continue;
      }

      if (isHeading && !currentHeading && currentWords < 60) {
        currentHeading = stripTagsPlain(block);
      }

      currentParts.push(block);
      currentWords += blockWords;

      if (currentWords >= 480) {
        buckets.push({
          heading: currentHeading,
          htmlParts: currentParts,
        });
        currentParts = [];
        currentHeading = '';
        currentWords = 0;
      }
    }

    if (currentParts.length > 0) {
      if (buckets.length > 0 && currentWords < 180) {
        buckets[buckets.length - 1].htmlParts.push(...currentParts);
      } else {
        buckets.push({ heading: currentHeading, htmlParts: currentParts });
      }
    }

    if (buckets.length < 2) {
      setNotice({
        type: 'info',
        message: 'Nội dung hiện tại chưa đủ dài để tách nhiều chương (cần hơn ~500 từ) hoặc bấm "+ Thêm Chương" để tự viết Chương 2.',
      });
      return;
    }

    const baseSlug = slug || slugifyStoryText(title) || `story-${Date.now()}`;
    const nextChapters: StoryChapterItem[] = buckets.map((b, idx) => {
      const chNum = idx + 1;
      const isMain = chNum === 1;
      const defaultHeading =
        b.heading ||
        (aiLanguage === 'vi'
          ? isMain
            ? 'Chương 1 (Nội dung chính)'
            : `Chương ${chNum}: Diễn biến tiếp theo`
          : isMain
          ? 'Chapter 1 (Main Story)'
          : `Chapter ${chNum}: Continuation`);
      const rawWithoutDupHeading =
        b.heading && b.htmlParts[0] && /^<h[23]\b/i.test(b.htmlParts[0])
          ? b.htmlParts.slice(1).join('\n\n')
          : b.htmlParts.join('\n\n');
      const chClean = stripSharedCoverFromChapterHtml(rawWithoutDupHeading);
      return {
        chapterNumber: chNum,
        heading: defaultHeading,
        slug: isMain ? baseSlug : `${baseSlug}-chuong-${chNum}`,
        contentHtml: chClean,
        excerpt: stripTagsPlain(chClean).slice(0, 155),
        wordCount: countPlainWords(chClean),
        isMainContent: isMain,
        publishedPostId: storyChapters[idx]?.publishedPostId,
        publishedLink: storyChapters[idx]?.publishedLink,
      };
    });

    const dedupedChapters = normalizeAndDeduplicateChapterHeadings(nextChapters, {
      storyTitle: title,
      language: aiLanguage,
    });
    setStoryChapters(dedupedChapters);
    setActiveChapterIndex(0);
    setPreviewAllChapters(false);
    setContent(dedupedChapters[0].contentHtml);
    setNotice({
      type: 'success',
      message: `Đã tách thành ${nextChapters.length} chương: Chương 1 giữ trong Stories (Nội dung chính), Chương 2..${nextChapters.length} sẽ lưu vào mục Chapters (np_chapter) trên movieshd4k.com.`,
    });
  }, [storyChapters, activeChapterIndex, content, slug, title, aiLanguage, featuredImageUrl]);

  const wordStats = useMemo(() => {
    if (storyChapters.length > 0) {
      const activeCh = storyChapters[activeChapterIndex] || storyChapters[0];
      const currentWords = countPlainWords(content);
      const totalWords = storyChapters.reduce(
        (sum, ch, idx) => sum + (idx === activeChapterIndex ? currentWords : ch.wordCount),
        0
      );
      const minutes = Math.max(1, Math.round(totalWords / 200));
      return {
        words: currentWords,
        totalWords,
        chapters: storyChapters.length,
        activeChapterNum: activeCh.chapterNumber,
        images: featuredImageUrl ? 1 : 0,
        minutes,
      };
    }
    const words = countPlainWords(content);
    const chapters = (content.match(/<h[23]\b[^>]*>/gi) || []).length;
    const images = (content.match(/<img\b/gi) || []).length;
    const minutes = Math.max(1, Math.round(words / 200));
    return {
      words,
      totalWords: words,
      chapters,
      activeChapterNum: 1,
      images,
      minutes,
    };
  }, [storyChapters, activeChapterIndex, content, featuredImageUrl]);

  const combinedAllChaptersHtml = useMemo(() => {
    if (storyChapters.length === 0) return content;
    return storyChapters
      .map((ch, idx) => {
        const html = idx === activeChapterIndex ? content : ch.contentHtml;
        const badge =
          ch.chapterNumber === 1
            ? `<p style="font-size:12px;font-weight:700;color:#4338ca;text-transform:uppercase;letter-spacing:0.04em;">★ Chương 1 — Nội dung chính (${
                idx === activeChapterIndex ? countPlainWords(content) : ch.wordCount
              } từ)</p>`
            : `<p style="font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.04em;">Chương ${ch.chapterNumber} — Liên kết tiếp theo (${
                idx === activeChapterIndex ? countPlainWords(content) : ch.wordCount
              } từ)</p>`;
        return `${badge}\n${html}`;
      })
      .join('\n<hr style="margin:28px 0;border:none;border-top:2px dashed #cbd5e1;" />\n');
  }, [storyChapters, activeChapterIndex, content]);

  const previewTrackingUrl = useMemo(() => {
    const base = siteUrl.replace(/\/+$/, '');
    const pathSlug = (slug || slugifyStoryText(title) || 'story-slug').replace(/^\/+/, '');
    const code = (selectedEmployeeCode || '').trim().toUpperCase();
    return code ? `${base}/${pathSlug}?${code}` : `${base}/${pathSlug}`;
  }, [siteUrl, slug, title, selectedEmployeeCode]);

  const insertHtmlSnippet = (before: string, after = '') => {
    const el = textareaRef.current;
    if (!el) {
      handleUpdateActiveContent(`${content}\n${before}${after}`);
      return;
    }
    const start = el.selectionStart || 0;
    const end = el.selectionEnd || 0;
    const selected = content.slice(start, end);
    const nextVal = `${content.slice(0, start)}${before}${selected || (after ? 'Nội dung...' : '')}${after}${content.slice(end)}`;
    handleUpdateActiveContent(nextVal);
    if (editorViewMode === 'preview') setEditorViewMode('split');
    setTimeout(() => {
      el.focus();
      const pos = start + before.length + (selected ? selected.length : 0);
      el.setSelectionRange(pos, pos);
    }, 10);
  };

  const handleFormatShortStoryLines = () => {
    if (!content.trim() && storyChapters.length === 0) {
      setNotice({ type: 'error', message: 'Chưa có nội dung để ngắt dòng kiểu truyện.' });
      return;
    }
    const formattedActive = formatHtmlIntoShortLines(content);
    if (storyChapters.length > 0) {
      const formattedAll = storyChapters.map((ch, idx) => {
        const nextHtml = idx === activeChapterIndex ? formattedActive : formatHtmlIntoShortLines(ch.contentHtml);
        return {
          ...ch,
          contentHtml: nextHtml,
          wordCount: countPlainWords(nextHtml),
        };
      });
      setStoryChapters(formattedAll);
      setContent(formattedAll[activeChapterIndex]?.contentHtml || formattedActive);
      setNotice({
        type: 'success',
        message: `Đã tự động tách dòng & tách lời thoại kiểu truyện thoáng mắt cho toàn bộ ${formattedAll.length} chương.`,
      });
    } else {
      handleUpdateActiveContent(formattedActive);
      setNotice({
        type: 'success',
        message: 'Đã tự động tách dòng, tách riêng từng câu thoại & nhịp cảm xúc kiểu truyện thoáng mắt.',
      });
    }
  };

  const handleEditorTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData?.getData('text/plain') || '';
    if (!pasted.trim() || /<[a-z][\s\S]*>/i.test(pasted)) {
      return;
    }
    const hasMultipleUnits = /[.!?…]\s+\S|\r?\n/.test(pasted.trim());
    if (!hasMultipleUnits) return;

    e.preventDefault();
    const formattedChunk = formatHtmlIntoShortLines(pasted);
    const el = e.currentTarget;
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const prefix = content.slice(0, start);
    const suffix = content.slice(end);
    const needsLeadingGap = prefix.trim().length > 0 && !prefix.endsWith('\n\n');
    const needsTrailingGap = suffix.trim().length > 0 && !suffix.startsWith('\n\n');
    const nextHtml = `${prefix}${needsLeadingGap ? '\n\n' : ''}${formattedChunk}${needsTrailingGap ? '\n\n' : ''}${suffix}`;
    handleUpdateActiveContent(nextHtml);
  };

  const handleExtractSourceUrl = async () => {
    const cleanUrl = aiSourceUrl.trim();
    if (!cleanUrl || !cleanUrl.startsWith('http')) {
      setNotice({ type: 'error', message: 'Vui lòng nhập đường dẫn URL hợp lệ bắt đầu bằng http/https.' });
      return;
    }
    setExtractingSource(true);
    setNotice(null);
    try {
      const res = await fetch('/api/movieshd4k-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'extract_source', sourceUrl: cleanUrl }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Không thể lấy nội dung từ link này');
      }
      if (data.title && !aiTopic.trim()) {
        setAiTopic(data.title);
      }
      if (data.articleText) {
        setAiTopic((prev) =>
          prev.trim()
            ? `${prev.trim()}\n\n--- Tư liệu trích xuất từ link ---\n${data.articleText.slice(0, 6000)}`
            : `${data.title ? `${data.title}\n\n` : ''}${data.articleText.slice(0, 6000)}`
        );
      }
      if (Array.isArray(data.images) && data.images.length > 0) {
        setStoryImages(data.images);
        const preferredCover = String(data.featuredImageUrl || data.images[0]?.url || '').trim();
        if (preferredCover && (data.isShortVideo || !featuredImageUrl)) {
          applySelectedCoverImage(preferredCover, data.images[0]?.alt || data.title || '');
        }
      }
      setNotice({
        type: 'success',
        message: `Đã trích xuất nội dung và ${data.images?.length || 0} ảnh từ link nguồn.`,
      });
    } catch (err: any) {
      setNotice({ type: 'error', message: err?.message || 'Lỗi khi lấy dữ liệu từ link' });
    } finally {
      setExtractingSource(false);
    }
  };

  const handleSearchRelatedImages = async () => {
    const q = (aiKeyword || title || aiTopic).trim();
    if (!q) {
      setNotice({ type: 'error', message: 'Nhập tiêu đề hoặc từ khóa truyện trước khi tìm ảnh.' });
      return;
    }
    setSearchingImages(true);
    setNotice(null);
    try {
      const res = await fetch('/api/movieshd4k-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search_external_images',
          query: q,
          title: title || q,
          articleText: content || aiTopic,
          existingImages: storyImages,
          limit: 6,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Không tìm thấy ảnh liên quan');
      }
      const found: StoryImageCandidate[] = Array.isArray(data.images) ? data.images : [];
      if (found.length > 0) {
        setStoryImages((prev) => {
          const seen = new Set(prev.map((p) => p.url));
          const merged = [...prev];
          found.forEach((im) => {
            if (im.url && !seen.has(im.url)) {
              seen.add(im.url);
              merged.push(im);
            }
          });
          return merged;
        });
        if (!featuredImageUrl) {
          setFeaturedImageUrl(found[0].url);
          setFeaturedImageAlt(found[0].alt || title || '');
        }
      }
      setNotice({
        type: 'success',
        message: `Đã tìm thấy thêm ${found.length} ảnh minh họa phù hợp với câu chuyện.`,
      });
    } catch (err: any) {
      setNotice({ type: 'error', message: err?.message || 'Lỗi khi tìm ảnh minh họa' });
    } finally {
      setSearchingImages(false);
    }
  };

  const handleGenerateStoryWithAi = async () => {
    const activeShortVideoRaw =
      aiMode === 'from_youtube'
        ? aiYoutubeUrl.trim()
        : aiMode === 'from_url' && isShortVideoUrl(aiSourceUrl)
        ? aiSourceUrl.trim()
        : '';
    const parsedActiveVideo = activeShortVideoRaw ? parseShortVideoUrl(activeShortVideoRaw) : null;
    const isUsingShortVideo = aiMode === 'from_youtube' || Boolean(parsedActiveVideo);
    const activePlatformLabel =
      parsedActiveVideo?.platform === 'tiktok' ? 'TikTok' : 'YouTube Shorts';

    if (aiMode === 'from_youtube') {
      if (!aiYoutubeUrl.trim()) {
        setNotice({
          type: 'error',
          message:
            'Vui lòng dán 1 link video YouTube Shorts hoặc TikTok (ví dụ: youtube.com/shorts/... hoặc tiktok.com/@.../video/...).',
        });
        return;
      }
      if (!parsedActiveVideo) {
        setNotice({
          type: 'error',
          message:
            'Link video không hợp lệ. Vui lòng dán link YouTube Shorts (youtube.com/shorts/..., youtu.be/...) hoặc TikTok (tiktok.com/@.../video/..., vm.tiktok.com/...).',
        });
        return;
      }
    }
    if (aiMode === 'from_url' && !aiSourceUrl.trim() && !aiTopic.trim()) {
      setNotice({ type: 'error', message: 'Vui lòng dán Link bài viết/phim hoặc nhập cốt truyện.' });
      return;
    }
    if (aiMode === 'from_idea' && !aiTopic.trim()) {
      setNotice({ type: 'error', message: 'Vui lòng nhập ý tưởng, tên phim hoặc tóm tắt câu chuyện.' });
      return;
    }
    if (aiMode === 'rewrite_draft' && !content.trim() && !aiTopic.trim()) {
      setNotice({ type: 'error', message: 'Chưa có nội dung bản nháp để chuyển sang văn phong truyện.' });
      return;
    }

    const totalTargetChapters = Math.max(2, Math.min(30, Math.round(Number(chapterCount) || 5)));
    const BATCH_SIZE = totalTargetChapters <= 3 ? totalTargetChapters : 3;

    setAiLoading(true);
    setNotice(null);
    setPublishProgress(null);
    if (isUsingShortVideo) {
      setYoutubePlotSummary('');
    }

    try {
      const catNames = categories
        .filter((c) => selectedCategories.includes(c.id))
        .map((c) => c.name)
        .join(', ');

      // Every new story (from_youtube / from_idea / from_url) must get its OWN fresh title, slug, excerpt & chapters
      const isFreshStoryGeneration = isUsingShortVideo || aiMode !== 'rewrite_draft';
      const previousTitleSnapshot = title.trim();
      if (isFreshStoryGeneration) {
        setEditingPostId(undefined);
        setPublishedResult(null);
        setTitle('');
        setSlug('');
        setExcerpt('');
        setStoryChapters([]);
        setActiveChapterIndex(0);
        setPreviewAllChapters(false);
        setContent('');
        setAutoSlug(true);
      }

      // For a fresh Short Video generation, keep the already-extracted video frame if present;
      // otherwise let the server pick a real in-video frame automatically.
      const currentFrameBelongsToActiveVideo = Boolean(
        isUsingShortVideo &&
          featuredImageUrl &&
          youtubePreviewMeta?.videoFrames?.some((f) => f.url === featuredImageUrl)
      );
      let lockedTitle =
        !isFreshStoryGeneration && previousTitleSnapshot && !isGenericOrWeakStoryTitle(previousTitleSnapshot)
          ? previousTitleSnapshot
          : '';
      let lockedSlug = !isFreshStoryGeneration && lockedTitle ? slug.trim() || '' : '';
      let lockedCoverUrl = isUsingShortVideo
        ? currentFrameBelongsToActiveVideo || Boolean(featuredImageBase64)
          ? featuredImageUrl
          : ''
        : featuredImageUrl || '';
      let lockedImages: StoryImageCandidate[] =
        isUsingShortVideo && !currentFrameBelongsToActiveVideo ? [] : [...storyImages];
      let lockedVideoPlotSummary = '';
      let lastModel = 'gemini-4-hydrogen';
      const batchWarnings: string[] = [];
      const accumulatedChapters: StoryChapterItem[] = [];

      for (let batchStart = 1; batchStart <= totalTargetChapters; batchStart += BATCH_SIZE) {
        const batchEnd = Math.min(totalTargetChapters, batchStart + BATCH_SIZE - 1);
        setPublishProgress(
          isUsingShortVideo && batchStart === 1
            ? totalTargetChapters > 5
              ? `AI đang xem video ${activePlatformLabel} & sáng tác Chương ${batchStart}–${batchEnd} / ${totalTargetChapters}...`
              : `AI đang xem video ${activePlatformLabel} & sáng tác trọn bộ ${totalTargetChapters} chương (~500 từ/chương)...`
            : totalTargetChapters > 5
            ? `Đang sáng tác Chương ${batchStart}–${batchEnd} / ${totalTargetChapters} (~500 từ/chương)...`
            : `Đang sáng tác trọn bộ ${totalTargetChapters} chương (~500 từ/chương)...`
        );

        const prevTailContext =
          accumulatedChapters.length > 0
            ? [
                `Các chương đã viết: ${accumulatedChapters
                  .map((c) => `Ch.${c.chapterNumber}: ${c.heading}`)
                  .join(' | ')}`,
                `Đoạn kết gần nhất (Chương ${accumulatedChapters[accumulatedChapters.length - 1].chapterNumber}): ${stripTagsPlain(
                  accumulatedChapters[accumulatedChapters.length - 1].contentHtml
                ).slice(-1200)}`,
              ].join('\n')
            : undefined;

        const res = await fetch('/api/movieshd4k-publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'ai_story',
            mode: isUsingShortVideo ? 'from_short_video' : aiMode,
            topic: aiTopic,
            sourceUrl: aiMode === 'from_url' ? aiSourceUrl.trim() : undefined,
            videoUrl: isUsingShortVideo ? activeShortVideoRaw : undefined,
            youtubeUrl: isUsingShortVideo ? activeShortVideoRaw : undefined,
            videoPlotSummary: lockedVideoPlotSummary || undefined,
            storyStyle,
            storyPov,
            chapterCount: totalTargetChapters,
            batchStartChapter: batchStart,
            batchEndChapter: batchEnd,
            previousStoryContext: prevTailContext,
            existingChapterHeadings:
              accumulatedChapters.length > 0
                ? accumulatedChapters.map((c) => c.heading)
                : undefined,
            sharedCoverImageUrl: lockedCoverUrl || undefined,
            existingSlug: lockedSlug || undefined,
            language: aiLanguage,
            categoryName: catNames || 'Story',
            keyword: aiKeyword.trim() || undefined,
            existingTitle: lockedTitle || undefined,
            avoidTitle: batchStart === 1 && !lockedTitle && previousTitleSnapshot ? previousTitleSnapshot : undefined,
            existingContent: batchStart === 1 && aiMode === 'rewrite_draft' ? content : undefined,
            existingImages: lockedImages,
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || `Không thể tạo Chương ${batchStart}–${batchEnd} từ AI`);
        }

        if (data.model) lastModel = String(data.model);
        if (data.warning) batchWarnings.push(String(data.warning));

        if (batchStart === 1) {
          if (data.videoPlotSummary) {
            lockedVideoPlotSummary = String(data.videoPlotSummary).trim();
            setYoutubePlotSummary(lockedVideoPlotSummary);
          }
          const returnedMeta = data.shortVideoMeta || data.youtubeMeta;
          if (returnedMeta && returnedMeta.videoId) {
            const returnedFrames: VideoFrameCandidate[] = Array.isArray(returnedMeta.videoFrames)
              ? returnedMeta.videoFrames
              : [];
            setYoutubePreviewMeta((prev) => ({
              platform: (returnedMeta.platform || parsedActiveVideo?.platform || prev?.platform || 'youtube') as ShortVideoPlatform,
              videoId: String(returnedMeta.videoId),
              title: String(returnedMeta.title || prev?.title || ''),
              authorName: String(returnedMeta.authorName || prev?.authorName || ''),
              authorHandle: returnedMeta.authorHandle || prev?.authorHandle,
              durationSeconds:
                typeof returnedMeta.durationSeconds === 'number'
                  ? returnedMeta.durationSeconds
                  : prev?.durationSeconds,
              description: prev?.description || '',
              thumbnailUrl: String(
                lockedCoverUrl ||
                  returnedMeta.pickedFrameUrl ||
                  returnedMeta.thumbnailUrl ||
                  prev?.thumbnailUrl ||
                  ''
              ),
              videoFrames: returnedFrames.length > 0 ? returnedFrames : prev?.videoFrames,
              isShorts: Boolean(returnedMeta.isShorts ?? true),
            }));
          }
          if (data.title) {
            lockedTitle = String(data.title).trim();
            setTitle(lockedTitle);
          }
          if (data.slug || lockedTitle) {
            lockedSlug = String(data.slug || slugifyStoryText(lockedTitle));
            setAutoSlug(true);
            setSlug(lockedSlug);
          }
          if (data.excerpt) setExcerpt(String(data.excerpt));
          if (Array.isArray(data.tags) && data.tags.length > 0) {
            setTagsInput(data.tags.join(', '));
          }
          const chosenCover = lockedCoverUrl || data.featuredImageUrl || data.images?.[0]?.url || '';
          if (Array.isArray(data.images) && data.images.length > 0) {
            lockedImages = data.images;
            setStoryImages(lockedImages);
          }
          if (chosenCover) {
            lockedCoverUrl = chosenCover;
            applySelectedCoverImage(chosenCover, lockedTitle || '');
          }
        }

        if (Array.isArray(data.chapters) && data.chapters.length > 0) {
          const normalizedBatch: StoryChapterItem[] = data.chapters.map((ch: any, idx: number) => {
            const chNum = Number(ch.chapterNumber || batchStart + idx);
            const chHtml = formatHtmlIntoShortLines(
              stripSharedCoverFromChapterHtml(String(ch.contentHtml || ''))
            );
            return {
              chapterNumber: chNum,
              heading: String(ch.heading || `Chương ${chNum}`),
              slug: String(ch.slug || (chNum === 1 ? lockedSlug : `${lockedSlug}-chuong-${chNum}`)),
              contentHtml: chHtml,
              excerpt: String(ch.excerpt || ''),
              wordCount: countPlainWords(chHtml),
              isMainContent: chNum === 1 || Boolean(ch.isMainContent),
            };
          });
          accumulatedChapters.push(...normalizedBatch);
          const dedupedSoFar = normalizeAndDeduplicateChapterHeadings(accumulatedChapters, {
            storyTitle: lockedTitle,
            language: aiLanguage,
          });
          accumulatedChapters.splice(0, accumulatedChapters.length, ...dedupedSoFar);
          setStoryChapters([...accumulatedChapters]);
          if (batchStart === 1 && accumulatedChapters[0]) {
            setActiveChapterIndex(0);
            setPreviewAllChapters(false);
            setContent(accumulatedChapters[0].contentHtml);
          }
        } else if (batchStart === 1 && data.content) {
          setStoryChapters([]);
          setActiveChapterIndex(0);
          setContent(formatHtmlIntoShortLines(String(data.content)));
        }
      }

      // Bước hoàn tất sau khi viết xong toàn bộ câu chuyện:
      // AI đọc lại toàn bộ các chương đã viết để TÓM TẮT CÂU CHUYỆN, ĐẶT TIÊU ĐỀ TỔNG TRUYỆN & ĐỒNG BỘ TÊN RIÊNG TỪNG CHƯƠNG
      if (accumulatedChapters.length > 0 || content.trim()) {
        setPublishProgress(
          'Đang đọc lại toàn bộ truyện đã viết để tóm tắt nội dung, đặt tiêu đề tổng & phân biệt tên từng chương...'
        );
        try {
          const finalizeRes = await fetch('/api/movieshd4k-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'summarize_and_title',
              chapters: accumulatedChapters.map((c) => ({
                chapterNumber: c.chapterNumber,
                heading: c.heading,
                contentHtml: c.contentHtml,
              })),
              content: accumulatedChapters.length === 0 ? content : '',
              topic: aiTopic,
              videoPlotSummary: lockedVideoPlotSummary,
              videoTitle: youtubePreviewMeta?.title || '',
              currentTitle: previousTitleSnapshot || '',
              language: aiLanguage,
              storyStyle,
            }),
          });
          const finalizeData = await parseJsonSafe(finalizeRes);
          if (finalizeRes.ok && finalizeData?.ok) {
            const finalTitle = finalizeData.title ? String(finalizeData.title).trim() : lockedTitle;
            const finalSlug = String(finalizeData.slug || slugifyStoryText(finalTitle));
            if (finalTitle) {
              lockedTitle = finalTitle;
              lockedSlug = finalSlug;
              setTitle(finalTitle);
              setSlug(finalSlug);
              setAutoSlug(true);
            }
            if (accumulatedChapters.length > 0) {
              const headingByNum = new Map<number, string>(
                Array.isArray(finalizeData.chapterHeadings)
                  ? finalizeData.chapterHeadings.map((h: any) => [
                      Number(h.chapterNumber),
                      String(h.heading || '').trim(),
                    ])
                  : []
              );
              const syncedChapters = normalizeAndDeduplicateChapterHeadings(
                accumulatedChapters.map((ch) => ({
                  ...ch,
                  heading: headingByNum.get(ch.chapterNumber) || ch.heading,
                  slug: ch.chapterNumber === 1 ? finalSlug : `${finalSlug}-chuong-${ch.chapterNumber}`,
                })),
                { storyTitle: finalTitle, language: aiLanguage }
              );
              accumulatedChapters.splice(0, accumulatedChapters.length, ...syncedChapters);
              setStoryChapters([...syncedChapters]);
            }
            const finalSummary = String(finalizeData.summary || finalizeData.excerpt || '').trim();
            if (finalSummary) {
              setExcerpt(finalSummary);
            }
          }
        } catch {
          // Keep the initial title/excerpt if the finalization call fails transiently
        }
      }

      setNotice({
        type: batchWarnings.length > 0 ? 'info' : 'success',
        message:
          batchWarnings.length > 0
            ? `${batchWarnings[0]} · Đã tóm tắt & đặt tiêu đề: "${lockedTitle || title}"`
            : isUsingShortVideo
            ? `Đã viết xong ${accumulatedChapters.length || totalTargetChapters} chương từ video ${activePlatformLabel}, tự tóm tắt nội dung & đặt tiêu đề: "${lockedTitle || title}".`
            : `Đã viết xong ${accumulatedChapters.length || totalTargetChapters} chương (~500 từ/chương), tự tóm tắt nội dung & đặt tiêu đề: "${lockedTitle || title}".`,
      });
    } catch (err: any) {
      setNotice({ type: 'error', message: err?.message || 'Lỗi khi viết truyện AI' });
    } finally {
      setAiLoading(false);
      setPublishProgress(null);
    }
  };

  const handleGenerateTitleOnly = async () => {
    const syncedChapters = storyChapters.map((ch, idx) =>
      idx === activeChapterIndex ? { ...ch, contentHtml: content } : ch
    );
    const combinedStoryText =
      syncedChapters.length > 0
        ? syncedChapters.map((ch) => ch.contentHtml).join('\n')
        : content;

    if (
      !stripTagsPlain(combinedStoryText) &&
      !aiTopic.trim() &&
      !youtubePlotSummary.trim() &&
      !youtubePreviewMeta?.title
    ) {
      setNotice({
        type: 'error',
        message: 'Hãy nhập nội dung truyện, ý tưởng hoặc dán link video trước để AI tóm tắt & đặt tiêu đề riêng.',
      });
      return;
    }

    setGeneratingTitle(true);
    setNotice(null);
    try {
      const res = await fetch('/api/movieshd4k-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'summarize_and_title',
          chapters:
            syncedChapters.length > 0
              ? syncedChapters.map((c) => ({
                  chapterNumber: c.chapterNumber,
                  heading: c.heading,
                  contentHtml: c.contentHtml,
                }))
              : undefined,
          content: syncedChapters.length === 0 ? combinedStoryText : '',
          topic: aiTopic,
          videoPlotSummary: youtubePlotSummary,
          videoTitle: youtubePreviewMeta?.title || '',
          currentTitle: title.trim(),
          language: aiLanguage,
          storyStyle,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok || !data?.ok || !data.title) {
        throw new Error(data?.error || 'Không thể tóm tắt và đặt tiêu đề truyện mới');
      }
      const nextTitle = String(data.title).trim();
      const nextSlug = String(data.slug || slugifyStoryText(nextTitle));
      const nextSummary = String(data.summary || data.excerpt || '').trim();
      setTitle(nextTitle);
      setSlug(nextSlug);
      setAutoSlug(true);
      if (nextSummary) {
        setExcerpt(nextSummary);
      }
      if (storyChapters.length > 0) {
        const headingByNum = new Map<number, string>(
          Array.isArray(data.chapterHeadings)
            ? data.chapterHeadings.map((h: any) => [
                Number(h.chapterNumber),
                String(h.heading || '').trim(),
              ])
            : []
        );
        setStoryChapters((prev) =>
          normalizeAndDeduplicateChapterHeadings(
            prev.map((ch) => ({
              ...ch,
              heading: headingByNum.get(ch.chapterNumber) || ch.heading,
              slug: nextSlug
                ? ch.chapterNumber === 1
                  ? nextSlug
                  : `${nextSlug}-chuong-${ch.chapterNumber}`
                : ch.slug,
            })),
            { storyTitle: nextTitle, language: aiLanguage }
          )
        );
      }
      setNotice({
        type: data.warning ? 'info' : 'success',
        message: data.warning
          ? `${data.warning} · Đã tách tên chương riêng & đặt tiêu đề: "${nextTitle}"`
          : `Đã tóm tắt câu chuyện, đặt tiêu đề mới: "${nextTitle}" & tách tên riêng cho từng chương.`,
      });
    } catch (err: any) {
      setNotice({ type: 'error', message: err?.message || 'Lỗi khi tóm tắt & đặt tiêu đề tự động' });
    } finally {
      setGeneratingTitle(false);
    }
  };

  const handleUploadLocalImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = String(reader.result || '');
      if (!base64) return;
      setFeaturedImageBase64(base64);
      setFeaturedImageUrl(base64);
      setFeaturedImageAlt(title || file.name);
      setUploadingMedia(true);
      try {
        const res = await fetch('/api/movieshd4k-publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'upload_media',
            base64Data: base64,
            fileName: file.name,
            altText: title || file.name,
            customWpUrl: targetConfig.targetMode === 'custom_wp' ? targetConfig.customWpUrl : undefined,
            customWpUser: targetConfig.targetMode === 'custom_wp' ? targetConfig.customWpUser : undefined,
            customWpAppPassword:
              targetConfig.targetMode === 'custom_wp' ? targetConfig.customWpAppPassword : undefined,
          }),
        });
        const data = await parseJsonSafe(res);
        if (res.ok && data?.ok && data.mediaId) {
          setFeaturedMediaId(Number(data.mediaId));
          if (data.mediaUrl) {
            setFeaturedImageUrl(data.mediaUrl);
            syncSharedCoverImageAcrossChapters();
          }
          setNotice({
            type: 'success',
            message: `Đã tải 1 ảnh đại diện duy nhất lên movieshd4k.com (#${data.mediaId}) và áp dụng chung cho tất cả chương.`,
          });
        }
      } catch {
        // Fallback: upload on publish
      } finally {
        setUploadingMedia(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddManualImageUrl = () => {
    const u = manualImageUrlInput.trim();
    if (!u || !u.startsWith('http')) {
      setNotice({ type: 'error', message: 'Vui lòng nhập URL ảnh hợp lệ.' });
      return;
    }
    const candidate: StoryImageCandidate = { url: u, alt: title || 'Story cover', isFeatured: true };
    setStoryImages((prev) => (prev.some((p) => p.url === u) ? prev : [candidate, ...prev]));
    setFeaturedImageUrl(u);
    setFeaturedImageBase64('');
    setFeaturedImageAlt(title || '');
    setFeaturedMediaId(0);
    syncSharedCoverImageAcrossChapters();
    setManualImageUrlInput('');
    setNotice({
      type: 'success',
      message: 'Đã chọn 1 ảnh đại diện duy nhất áp dụng chung cho toàn bộ các chương.',
    });
  };

  const handleSaveDraft = () => {
    if (!title.trim() && !content.trim()) {
      setNotice({ type: 'error', message: 'Cần có tiêu đề hoặc nội dung để lưu bản nháp.' });
      return;
    }
    const syncedChapters = storyChapters.map((ch, idx) =>
      idx === activeChapterIndex
        ? { ...ch, contentHtml: content, wordCount: countPlainWords(content) }
        : ch
    );
    const draft: LocalStoryDraft = {
      id: `story-draft-${Date.now()}`,
      title: title.trim() || 'Truyện chưa đặt tên',
      slug: slug || slugifyStoryText(title),
      content,
      excerpt,
      tags: tagsInput,
      categories: selectedCategories,
      featuredImageUrl,
      employeeCode: selectedEmployeeCode,
      storyStyle,
      language: aiLanguage,
      chapters: syncedChapters.length > 0 ? syncedChapters : undefined,
      updatedAt: new Date().toLocaleString('vi-VN'),
    };
    const next = [draft, ...localDrafts].slice(0, 30);
    saveDraftsToStorage(next);
    setNotice({ type: 'success', message: 'Đã lưu bản nháp truyện vào bộ nhớ trình duyệt.' });
  };

  const handleLoadDraft = (draft: LocalStoryDraft) => {
    setEditingPostId(undefined);
    setTitle(draft.title);
    setSlug(draft.slug);
    setAutoSlug(false);
    setExcerpt(draft.excerpt);
    setTagsInput(draft.tags);
    setSelectedCategories(draft.categories.length > 0 ? draft.categories : [12]);
    setFeaturedImageUrl(draft.featuredImageUrl);
    setFeaturedImageBase64(isImageDataUrl(draft.featuredImageUrl) ? draft.featuredImageUrl : '');
    setFeaturedMediaId(0);
    setSelectedEmployeeCode(draft.employeeCode || defaultEmployeeCode);
    setStoryStyle(draft.storyStyle || 'emotional_drama');
    setAiLanguage(draft.language || 'en');
    if (Array.isArray(draft.chapters) && draft.chapters.length > 0) {
      setStoryChapters(draft.chapters);
      setActiveChapterIndex(0);
      setPreviewAllChapters(false);
      setContent(draft.chapters[0].contentHtml);
    } else {
      setStoryChapters([]);
      setActiveChapterIndex(0);
      setContent(draft.content);
    }
    setActiveSubTab('editor');
    setNotice({ type: 'info', message: `Đã nạp lại bản nháp "${draft.title}".` });
  };

  const handleLoadRemotePostForEdit = async (post: MoviesWpPostItem, openForAddingChapter = false) => {
    setEditingPostId(post.id);
    setPostType(post.postType === 'posts' ? 'posts' : 'np_story');
    setTitle(post.title);
    setSlug(post.slug);
    setAutoSlug(false);
    setPreviewAllChapters(false);
    setExcerpt(post.excerpt);
    if (post.postType === 'posts') {
      setSelectedCategories(post.categories.length > 0 ? post.categories : [12]);
    } else {
      setSelectedGenres(post.categories);
    }
    setFeaturedMediaId(post.featuredMediaId || 0);
    setFeaturedImageUrl(post.featuredImageUrl || '');
    setFeaturedImageBase64('');
    setSelectedEmployeeCode(post.employeeCode || defaultEmployeeCode);
    setPublishStatus(post.status === 'draft' ? 'draft' : 'publish');

    const baseSlug = post.slug || slugifyStoryText(post.title) || `story-${post.id}`;
    const ch1Item: StoryChapterItem = {
      chapterNumber: 1,
      heading: aiLanguage === 'vi' ? 'Chương 1 (Nội dung chính)' : 'Chapter 1 (Main Story)',
      slug: baseSlug,
      contentHtml: post.content,
      excerpt: post.excerpt,
      wordCount: countPlainWords(post.content),
      isMainContent: true,
      publishedPostId: post.id,
      publishedLink: post.link,
    };

    let loadedChapters: StoryChapterItem[] = [ch1Item];
    if (post.postType !== 'posts') {
      try {
        const res = await fetch('/api/movieshd4k-publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'get_story_chapters',
            storyId: post.id,
            storyLink: post.link,
          }),
        });
        const data = await parseJsonSafe(res);
        if (res.ok && data?.ok && Array.isArray(data.chapters) && data.chapters.length > 0) {
          loadedChapters = [
            ch1Item,
            ...data.chapters.map((c: any, idx: number) => ({
              chapterNumber: Number(c.chapterNumber || idx + 2),
              heading: String(c.heading || `Chương ${idx + 2}`),
              slug: String(c.slug || `${baseSlug}-chuong-${idx + 2}`),
              contentHtml: String(c.contentHtml || ''),
              excerpt: '',
              wordCount: countPlainWords(String(c.contentHtml || '')),
              isMainContent: false,
              publishedPostId: Number(c.postId),
              publishedLink: String(c.link || ''),
            })),
          ];
        }
      } catch {}
    }

    if (openForAddingChapter) {
      const nextNum = loadedChapters.length + 1;
      const newHeading =
        aiLanguage === 'vi'
          ? `Chương ${nextNum}: Diễn biến tiếp theo`
          : `Chapter ${nextNum}: The Next Turning Point`;
      const newHtml = '<p></p>';
      loadedChapters.push({
        chapterNumber: nextNum,
        heading: newHeading,
        slug: `${baseSlug}-chuong-${nextNum}`,
        contentHtml: newHtml,
        excerpt: '',
        wordCount: countPlainWords(newHtml),
        isMainContent: false,
      });
    }

    setStoryChapters(loadedChapters);
    const focusIdx = openForAddingChapter ? loadedChapters.length - 1 : 0;
    setActiveChapterIndex(focusIdx);
    setContent(loadedChapters[focusIdx]?.contentHtml || post.content);
    setActiveSubTab('editor');
    setNotice({
      type: 'info',
      message: openForAddingChapter
        ? `Đang soạn Chương ${loadedChapters.length} (mục Chapters np_chapter) cho truyện #${post.id} — Chương 1 giữ nguyên nội dung câu chuyện.`
        : `Đang chỉnh sửa truyện #${post.id} (${loadedChapters.length} chương): "${post.title}".`,
    });
  };

  const handleResetEditor = () => {
    setEditingPostId(undefined);
    setTitle('');
    setSlug('');
    setAutoSlug(true);
    setStoryChapters([]);
    setActiveChapterIndex(0);
    setPreviewAllChapters(false);
    setContent('');
    setExcerpt('');
    setFeaturedMediaId(0);
    setFeaturedImageUrl('');
    setFeaturedImageBase64('');
    setStoryImages([]);
    setPublishedResult(null);
    setPublishProgress(null);
    setNotice(null);
  };

  const handlePublishStory = async () => {
    const rawSyncedChapters = storyChapters.map((ch, idx) =>
      idx === activeChapterIndex
        ? { ...ch, contentHtml: content, wordCount: countPlainWords(content) }
        : ch
    );
    const hasMultiChapters = rawSyncedChapters.length >= 2 && targetConfig.targetMode !== 'webhook';
    const mainChapterContent = hasMultiChapters ? rawSyncedChapters[0].contentHtml : content;

    if (!mainChapterContent.trim()) {
      setNotice({ type: 'error', message: 'Nội dung Chương 1 (Nội dung chính) đang trống.' });
      return;
    }

    if (isBoilerplateStoryText(mainChapterContent)) {
      setNotice({
        type: 'error',
        message:
          'Nội dung hiện tại là văn mẫu cũ (từ lỗi AI trước đó), không thể đăng lên movieshd4k.com. Hãy bấm "+ Truyện Mới" và tạo lại truyện thật.',
      });
      return;
    }

    setPublishing(true);
    setNotice(null);
    setPublishedResult(null);
    setPublishProgress(null);

    try {
      // Nếu tiêu đề còn trống/chưa hoàn chỉnh hoặc tóm tắt trống -> tự động đọc lại toàn bộ truyện để tóm tắt & đặt tiêu đề hoàn chỉnh trước khi đăng
      let resolvedTitle = title.trim();
      let resolvedSlug = slug.trim();
      let resolvedExcerpt = excerpt.trim();
      let activeSyncedChapters = normalizeAndDeduplicateChapterHeadings(rawSyncedChapters, {
        storyTitle: resolvedTitle,
        language: aiLanguage,
      });
      const needsAutoSummaryOrTitle =
        !resolvedTitle ||
        isGenericOrWeakStoryTitle(resolvedTitle) ||
        !resolvedExcerpt ||
        isBoilerplateStoryText(resolvedExcerpt);

      if (needsAutoSummaryOrTitle) {
        setPublishProgress('Đang tự động tóm tắt câu chuyện & đặt tiêu đề hoàn chỉnh trước khi xuất bản...');
        try {
          const titleRes = await fetch('/api/movieshd4k-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'summarize_and_title',
              chapters:
                activeSyncedChapters.length > 0
                  ? activeSyncedChapters.map((c) => ({
                      chapterNumber: c.chapterNumber,
                      heading: c.heading,
                      contentHtml: c.contentHtml,
                    }))
                  : undefined,
              content: activeSyncedChapters.length === 0 ? mainChapterContent : '',
              topic: aiTopic,
              videoPlotSummary: youtubePlotSummary,
              videoTitle: youtubePreviewMeta?.title || '',
              currentTitle: resolvedTitle,
              language: aiLanguage,
              storyStyle,
            }),
          });
          const titleData = await parseJsonSafe(titleRes);
          if (titleRes.ok && titleData?.ok) {
            if ((!resolvedTitle || isGenericOrWeakStoryTitle(resolvedTitle)) && titleData.title) {
              resolvedTitle = String(titleData.title).trim();
              resolvedSlug = String(titleData.slug || slugifyStoryText(resolvedTitle));
              setTitle(resolvedTitle);
              setSlug(resolvedSlug);
              setAutoSlug(true);
            }
            const nextSummary = String(titleData.summary || titleData.excerpt || '').trim();
            if (nextSummary && (!resolvedExcerpt || /the room fell completely silent/i.test(resolvedExcerpt))) {
              resolvedExcerpt = nextSummary;
              setExcerpt(nextSummary);
            }
            if (Array.isArray(titleData.chapterHeadings) && activeSyncedChapters.length > 0) {
              const headingByNum = new Map<number, string>(
                titleData.chapterHeadings.map((h: any) => [
                  Number(h.chapterNumber),
                  String(h.heading || '').trim(),
                ])
              );
              activeSyncedChapters = normalizeAndDeduplicateChapterHeadings(
                activeSyncedChapters.map((ch) => ({
                  ...ch,
                  heading: headingByNum.get(ch.chapterNumber) || ch.heading,
                })),
                { storyTitle: resolvedTitle, language: aiLanguage }
              );
              setStoryChapters(activeSyncedChapters);
            }
          }
        } catch {
          // Will validate resolvedTitle below
        }
      }

      if (activeSyncedChapters.length > 0) {
        activeSyncedChapters = normalizeAndDeduplicateChapterHeadings(activeSyncedChapters, {
          storyTitle: resolvedTitle,
          language: aiLanguage,
        });
      }

      if (!resolvedTitle || isGenericOrWeakStoryTitle(resolvedTitle)) {
        setNotice({
          type: 'error',
          message: 'Tiêu đề tổng truyện chưa hợp lệ hoặc còn chung chung — vui lòng nhập tiêu đề riêng cho câu chuyện này.',
        });
        return;
      }
      if (!resolvedSlug) {
        resolvedSlug = slugifyStoryText(resolvedTitle);
      }

      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      let sharedMediaId = featuredMediaId;
      let sharedMediaUrl = featuredImageUrl;

      // Bước 1: Upload 1 ảnh đại diện duy nhất lên movieshd4k.com để dùng chung cho tất cả chương
      if (
        targetConfig.targetMode !== 'webhook' &&
        sharedMediaId <= 0 &&
        (featuredImageBase64 || (featuredImageUrl && !featuredImageUrl.startsWith('data:')))
      ) {
        setPublishProgress('Bước 1/4: Đang tải 1 ảnh đại diện duy nhất lên movieshd4k.com...');
        try {
          const upRes = await fetch('/api/movieshd4k-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'upload_media',
              base64Data: featuredImageBase64 || undefined,
              imageUrl: !featuredImageBase64 ? featuredImageUrl : undefined,
              altText: featuredImageAlt || title,
              customWpUrl: targetConfig.targetMode === 'custom_wp' ? targetConfig.customWpUrl : undefined,
              customWpUser: targetConfig.targetMode === 'custom_wp' ? targetConfig.customWpUser : undefined,
              customWpAppPassword:
                targetConfig.targetMode === 'custom_wp' ? targetConfig.customWpAppPassword : undefined,
            }),
          });
          const upJson = await parseJsonSafe(upRes);
          if (upRes.ok && upJson?.ok && upJson.mediaId) {
            sharedMediaId = Number(upJson.mediaId);
            sharedMediaUrl = upJson.mediaUrl || sharedMediaUrl;
            setFeaturedMediaId(sharedMediaId);
            if (sharedMediaUrl) {
              setFeaturedImageUrl(sharedMediaUrl);
              setFeaturedImageBase64('');
              syncSharedCoverImageAcrossChapters();
            }
          }
        } catch {
          // Continue publishing even if external hotlink upload failed
        }
      }

      // Gỡ ảnh chèn trùng & tự động chuẩn hóa xuống dòng thoáng mắt kiểu truyện trước khi đăng
      const finalMainHtml = formatHtmlIntoShortLines(
        stripSharedCoverFromChapterHtml(mainChapterContent)
      );

      // Bước 2: Đăng Chương 1 làm Nội dung chính (np_story hoặc posts)
      setPublishProgress(
        hasMultiChapters
          ? 'Bước 2/4: Đang đăng Chương 1 (Nội dung chính của truyện)...'
          : 'Đang đẩy bài truyện lên movieshd4k.com...'
      );

      const mainRes = await fetch('/api/movieshd4k-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'publish',
          postId: editingPostId,
          postType,
          title: resolvedTitle,
          content: finalMainHtml,
          excerpt: resolvedExcerpt,
          slug: resolvedSlug,
          status: publishStatus,
          categories: selectedCategories.length > 0 ? selectedCategories : [12],
          genres: selectedGenres,
          tags,
          employeeCode: selectedEmployeeCode,
          featuredMediaId: sharedMediaId || undefined,
          featuredImageAlt: featuredImageAlt || resolvedTitle,
          targetMode: targetConfig.targetMode,
          customWpUrl: targetConfig.customWpUrl,
          customWpUser: targetConfig.customWpUser,
          customWpAppPassword: targetConfig.customWpAppPassword,
          webhookUrl: targetConfig.webhookUrl,
          webhookSecret: targetConfig.webhookSecret,
        }),
      });

      const mainData = await parseJsonSafe(mainRes);
      if (!mainRes.ok || !mainData?.ok) {
        throw new Error(mainData?.error || 'Không thể đăng Chương 1 lên movieshd4k.com');
      }

      const mainStoryId = Number(mainData.postId || 0);
      const mainStoryLink = String(mainData.link || '');
      const mainTrackingLink = String(mainData.trackingLink || mainStoryLink);
      if (mainStoryId > 0) setEditingPostId(mainStoryId);

      const publishedChaptersList: {
        chapterNumber: number;
        heading: string;
        postId: number;
        link: string;
        trackingLink: string;
        baseContentHtml: string;
        isMainContent: boolean;
      }[] = [
        {
          chapterNumber: 1,
          heading: activeSyncedChapters[0]?.heading || 'Chương 1 (Nội dung chính)',
          postId: mainStoryId,
          link: mainStoryLink,
          trackingLink: mainTrackingLink,
          baseContentHtml: finalMainHtml,
          isMainContent: true,
        },
      ];

      // Bước 3: Đăng các chương tiếp theo (Chương 2..N) liên kết tới Chương 1 & dùng chung 1 Ảnh đại diện
      if (hasMultiChapters && mainStoryId > 0) {
        for (let i = 1; i < activeSyncedChapters.length; i++) {
          const ch = activeSyncedChapters[i];
          setPublishProgress(
            `Bước 3/4: Đang đăng & gắn ảnh chung cho Chương ${ch.chapterNumber}/${activeSyncedChapters.length}...`
          );
          const chBaseHtml = formatHtmlIntoShortLines(
            stripSharedCoverFromChapterHtml(ch.contentHtml)
          );

          const chRes = await fetch('/api/movieshd4k-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'publish_chapter',
              chapterPostId: ch.publishedPostId || undefined,
              storyId: mainStoryId,
              chapterNumber: ch.chapterNumber,
              postType,
              storyTitle: resolvedTitle,
              chapterHeading: ch.heading,
              language: aiLanguage,
              slug: `${resolvedSlug}-chuong-${ch.chapterNumber}`,
              contentHtml: chBaseHtml,
              excerpt: ch.excerpt || '',
              status: publishStatus,
              categories: selectedCategories.length > 0 ? selectedCategories : [12],
              tags,
              employeeCode: selectedEmployeeCode,
              featuredMediaId: sharedMediaId || undefined,
              featuredImageUrl: sharedMediaUrl || undefined,
            }),
          });
          const chData = await parseJsonSafe(chRes);
          if (!chRes.ok || !chData?.ok) {
            throw new Error(chData?.error || `Lỗi khi đăng Chương ${ch.chapterNumber}`);
          }
          publishedChaptersList.push({
            chapterNumber: ch.chapterNumber,
            heading: ch.heading,
            postId: Number(chData.postId),
            link: String(chData.link || ''),
            trackingLink: String(chData.trackingLink || chData.link || ''),
            baseContentHtml: chBaseHtml,
            isMainContent: false,
          });
        }

        // Bước 4: Gắn liên kết giữa tất cả các chương theo từng nhóm 5 chương (Mục lục + Chương trước/sau + Về Chương 1)
        const allChaptersSummary = publishedChaptersList.map((pc) => ({
          chapterNumber: pc.chapterNumber,
          postId: pc.postId,
          heading: pc.heading,
          link: pc.link,
          isMainContent: pc.isMainContent,
        }));
        for (let k = 0; k < publishedChaptersList.length; k += 5) {
          const chunk = publishedChaptersList.slice(k, k + 5);
          setPublishProgress(
            `Bước 4/4: Đang liên kết Chương ${chunk[0].chapterNumber}–${chunk[chunk.length - 1].chapterNumber} / ${publishedChaptersList.length}...`
          );
          const linkRes = await fetch('/api/movieshd4k-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'link_chapters',
              postType,
              language: aiLanguage,
              featuredMediaId: sharedMediaId || undefined,
              allChapters: allChaptersSummary,
              chapters: chunk.map((pc) => ({
                chapterNumber: pc.chapterNumber,
                postId: pc.postId,
                heading: pc.heading,
                link: pc.link,
                baseContentHtml: pc.baseContentHtml,
                isMainContent: pc.isMainContent,
              })),
            }),
          });
          await parseJsonSafe(linkRes).catch(() => null);
        }

        setStoryChapters((prev) =>
          prev.map((ch) => {
            const matched = publishedChaptersList.find((p) => p.chapterNumber === ch.chapterNumber);
            return matched
              ? { ...ch, publishedPostId: matched.postId, publishedLink: matched.link }
              : ch;
          })
        );
      }

      setPublishedResult({
        postId: mainStoryId,
        link: mainStoryLink,
        trackingLink: mainTrackingLink,
        status: mainData.status,
        chapters: publishedChaptersList.map((c) => ({
          chapterNumber: c.chapterNumber,
          heading: c.heading,
          postId: c.postId,
          link: c.link,
          trackingLink: c.trackingLink,
        })),
      });

      setNotice({
        type: 'success',
        message: hasMultiChapters
          ? `Đã xuất bản trọn bộ ${publishedChaptersList.length} chương liên kết (dùng chung 1 ảnh đại diện #${
              sharedMediaId || 'URL'
            }, Chương 1 là Nội dung chính) lên movieshd4k.com!`
          : mainData.message || 'Đã đẩy truyện lên movieshd4k.com!',
      });
      void loadRemoteData();
    } catch (err: any) {
      setNotice({ type: 'error', message: err?.message || 'Lỗi khi đăng truyện' });
    } finally {
      setPublishing(false);
      setPublishProgress(null);
    }
  };

  const handleSendToImageStudio = (urlToSend: string) => {
    if (urlToSend) {
      try {
        localStorage.setItem('celeb24h_pending_collage_url', urlToSend);
      } catch {}
    }
    if (onNavigateToTab) {
      onNavigateToTab('image_studio');
    }
  };

  const filteredRemotePosts = useMemo(() => {
    const combined: MoviesWpPostItem[] =
      remotePostFilter === 'np_chapter'
        ? remoteChapters
        : remotePostFilter === 'np_story'
        ? remotePosts.filter((p) => p.postType === 'np_story')
        : remotePostFilter === 'posts'
        ? remotePosts.filter((p) => p.postType === 'posts')
        : [...remotePosts, ...remoteChapters].sort(
            (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
          );

    const q = postSearch.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.categoryNames.some((c) => c.toLowerCase().includes(q))
    );
  }, [remotePosts, remoteChapters, remotePostFilter, postSearch]);

  return (
    <div className="space-y-4">
      {/* HEADER BAR CHUYÊN BIỆT CHO MOVIESHD4K.COM */}
      <div className="bg-slate-900 text-white rounded-xl border border-slate-800 shadow-sm px-4 py-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
                  Story Studio · movieshd4k.com
                </h2>
                <span className="text-xs font-mono text-indigo-300">{siteUrl}</span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded ${
                    authConnected
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      authConnected ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  {authConnected ? 'Đã kết nối WP Admin' : 'Chưa xác thực phiên'}
                </span>
                {aiConfigured !== null && (
                  <span
                    onClick={() => {
                      if (!aiConfigured) setActiveSubTab('settings');
                    }}
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded ${
                      aiConfigured
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-rose-500/20 text-rose-200 border border-rose-400/40 cursor-pointer hover:bg-rose-500/30'
                    }`}
                    title={aiConfigured ? 'GEMINI_API_KEY đã được cấu hình trên máy chủ' : 'Bấm để xem hướng dẫn thêm GEMINI_API_KEY trên Vercel'}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        aiConfigured ? 'bg-emerald-400' : 'bg-rose-400'
                      }`}
                    />
                    {aiConfigured ? 'AI sẵn sàng' : 'Chưa cấu hình AI'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Tab tách riêng để sáng tác & viết lại bài theo <strong>dạng truyện kể nhiều chương</strong>, đẩy thẳng lên WordPress{' '}
                <a
                  href={siteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-indigo-300 underline hover:text-indigo-200"
                >
                  movieshd4k.com
                </a>
                .
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={`${siteUrl.replace(/\/+$/, '')}/wp-admin/edit.php?post_type=np_chapter`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-900/80 hover:bg-indigo-800 border border-indigo-700 text-xs font-semibold text-indigo-100 whitespace-nowrap transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>WP Chapters ({remoteChapters.length})</span>
            </a>

            <a
              href={loginUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 whitespace-nowrap transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Mở WP Admin (/nghean3737)</span>
            </a>

            {onNavigateToTab && (
              <button
                type="button"
                onClick={() => onNavigateToTab('web_publish')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700/90 hover:bg-emerald-600 text-xs font-semibold text-white whitespace-nowrap cursor-pointer transition-colors"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Sang B11: celeb24h.com</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void loadRemoteData()}
              disabled={loadingRemote}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRemote ? 'animate-spin' : ''}`} />
              <span>Đồng bộ Web</span>
            </button>
          </div>
        </div>

        {/* SUB-TAB NAVIGATION */}
        <div className="mt-3 pt-2.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveSubTab('editor')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                activeSubTab === 'editor'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Soạn Truyện (AI Story)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('posts')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                activeSubTab === 'posts'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>
                Stories & Chapters ({remotePosts.length} · {remoteChapters.length} Chương)
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('drafts')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                activeSubTab === 'drafts'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Bản Nháp ({localDrafts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('settings')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                activeSubTab === 'settings'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Cài Đặt Kết Nối</span>
            </button>
          </div>

          <div className="text-[11px] text-slate-400 font-medium">
            Chế độ AI: <span className="text-emerald-300 font-semibold">Gemini Free Tier</span> · Mã NV:{' '}
            <span className="text-indigo-300 font-mono font-bold">{selectedEmployeeCode}</span>
          </div>
        </div>
      </div>

      {/* ALERTS */}
      {aiConfigured === false && (
        <div className="bg-rose-50 border border-rose-200 text-rose-900 rounded-xl px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>
              <strong>Chưa cấu hình GEMINI_API_KEY trên máy chủ Vercel:</strong> Hãy vào{' '}
              <span className="font-semibold">Vercel → Project Settings → Environment Variables</span>, thêm biến{' '}
              <code className="px-1 py-0.5 rounded bg-rose-100 font-mono text-[11px]">GEMINI_API_KEY</code> (chọn đủ Production/Preview/Development), lưu lại rồi bấm <strong>Redeploy</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveSubTab('settings')}
            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px] shrink-0 cursor-pointer"
          >
            Xem hướng dẫn
          </button>
        </div>
      )}

      {(remoteError || authWarning) && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-2.5 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Lưu ý kết nối movieshd4k.com:</strong> {remoteError || authWarning}
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs border flex items-start justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-indigo-50 border-indigo-200 text-indigo-900'
          }`}
        >
          <div className="flex items-start gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-slate-500 hover:text-slate-800 font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {(publishing || aiLoading) && publishProgress && (
        <div className="bg-indigo-950 text-white rounded-xl px-4 py-3 border border-indigo-800 flex items-center gap-3">
          <RefreshCw className="w-4 h-4 text-indigo-300 animate-spin shrink-0" />
          <div className="text-xs font-semibold text-indigo-100">{publishProgress}</div>
        </div>
      )}

      {publishedResult && (
        <div className="bg-emerald-950 text-white rounded-xl p-4 border border-emerald-800 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {publishedResult.chapters && publishedResult.chapters.length > 1
                    ? `Đã xuất bản trọn bộ ${publishedResult.chapters.length} chương liên kết lên movieshd4k.com (Chương 1 ID #${publishedResult.postId || 'new'})`
                    : `Đã xuất bản thành công lên movieshd4k.com (ID #${publishedResult.postId || 'new'})`}
                </span>
              </div>
              <div className="text-xs font-mono text-emerald-100 break-all">
                Link Tracking NV (Chương 1 - Nội dung chính): {publishedResult.trackingLink}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {publishedResult.trackingLink && (
                <button
                  type="button"
                  onClick={() => void handleCopyText(publishedResult.trackingLink!, 'pub_track')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {copiedKey === 'pub_track' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'pub_track' ? 'Đã chép' : 'Copy Link NV'}</span>
                </button>
              )}
              {publishedResult.link && (
                <>
                  <a
                    href={publishedResult.link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-emerald-950 hover:bg-emerald-50 text-xs font-bold whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Xem Truyện Trên Web</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleSendToImageStudio(publishedResult.link!)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Sang B9 Làm Ảnh</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {publishedResult.chapters && publishedResult.chapters.length > 1 && (
            <div className="pt-2.5 border-t border-emerald-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {publishedResult.chapters.map((ch) => (
                <div
                  key={`${ch.chapterNumber}-${ch.postId}`}
                  className="rounded-lg bg-emerald-900/60 border border-emerald-800 px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-emerald-200 truncate">
                      {ch.chapterNumber === 1 ? '★ Chương 1 (Nội dung chính)' : `Chương ${ch.chapterNumber}`} · #{ch.postId}
                    </div>
                    <div className="text-[10px] font-mono text-emerald-100/80 truncate">
                      {ch.heading}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {ch.link && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(ch.trackingLink || ch.link, `ch_copy_${ch.chapterNumber}`)}
                          className="px-2 py-1 rounded bg-emerald-800 hover:bg-emerald-700 text-[10px] font-semibold cursor-pointer"
                        >
                          {copiedKey === `ch_copy_${ch.chapterNumber}` ? 'Đã chép' : 'Copy'}
                        </button>
                        <a
                          href={ch.link}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2 py-1 rounded bg-white text-emerald-950 hover:bg-emerald-50 text-[10px] font-bold"
                        >
                          Mở
                        </a>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 1: TRÌNH SOẠN TRUYỆN */}
      {activeSubTab === 'editor' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* CỘT TRÁI (8/12): AI STORY GENERATOR + SOẠN THẢO + PREVIEW */}
          <div className="xl:col-span-8 space-y-4">
            {/* KHỐI 1: TRỢ LÝ SÁNG TÁC DẠNG TRUYỆN (FREE GEMINI) */}
            <div className="bg-white rounded-xl border border-indigo-200 shadow-xs overflow-hidden">
              <div className="px-4 py-3 bg-indigo-50/70 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-indigo-700" />
                  <h3 className="text-sm font-bold text-indigo-950">
                    1. Trợ Lý Viết Dạng Truyện (AI Free Mode)
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'from_youtube', label: 'Từ YouTube / TikTok', isShortVideo: true },
                      { id: 'from_idea', label: 'Từ Ý Tưởng / Cốt Truyện', isShortVideo: false },
                      { id: 'from_url', label: 'Từ Link Bài / Phim', isShortVideo: false },
                      { id: 'rewrite_draft', label: 'Chuyển Bản Nháp Thành Truyện', isShortVideo: false },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAiMode(m.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        aiMode === m.id
                          ? m.isShortVideo
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'bg-indigo-600 text-white'
                          : m.isShortVideo
                          ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                          : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {m.isShortVideo && <Youtube className="w-3.5 h-3.5" />}
                      <span>{m.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 space-y-3">
                {aiMode === 'from_youtube' && (
                  <div className="space-y-2.5">
                    <div>
                      <label
                        htmlFor="yt-shorts-url-input"
                        className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-800 mb-1.5"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Youtube className="w-4 h-4 text-rose-600" />
                          <span>Dán 1 link YouTube Shorts hoặc TikTok — AI tự xem video &amp; viết truyện luôn</span>
                        </span>
                        <span className="text-[11px] font-medium text-slate-500">
                          Hỗ trợ youtube.com/shorts/..., tiktok.com/@.../video/..., vm.tiktok.com/...
                        </span>
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Play className="w-4 h-4 text-rose-500 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            id="yt-shorts-url-input"
                            type="url"
                            value={aiYoutubeUrl}
                            onChange={(e) => setAiYoutubeUrl(e.target.value)}
                            placeholder="https://www.youtube.com/shorts/... hoặc https://www.tiktok.com/@.../video/..."
                            className="w-full pl-9 pr-8 py-2.5 text-xs font-medium rounded-lg border border-rose-300 bg-rose-50/30 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-rose-500"
                          />
                          {aiYoutubeUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setAiYoutubeUrl('');
                                setYoutubePreviewMeta(null);
                                setYoutubePlotSummary('');
                              }}
                              aria-label="Xóa link video"
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleGenerateStoryWithAi()}
                          disabled={aiLoading}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap cursor-pointer shadow-xs"
                        >
                          <Sparkles className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                          <span>{aiLoading ? 'Đang xem video & viết truyện...' : 'Viết Truyện Từ Video Này'}</span>
                        </button>
                      </div>
                      {aiYoutubeUrl.trim() && !parsedShortVideo && (
                        <p className="mt-1.5 text-[11px] font-medium text-rose-600 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Link chưa đúng định dạng YouTube Shorts hoặc TikTok. Hãy dán link dạng youtube.com/shorts/..., youtu.be/... hoặc tiktok.com/@.../video/...
                          </span>
                        </p>
                      )}
                    </div>

                    {parsedShortVideo && (
                      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="relative w-28 h-20 rounded-md overflow-hidden bg-slate-900 shrink-0 border border-slate-300 flex items-center justify-center">
                          {(youtubePreviewMeta?.thumbnailUrl ||
                            (parsedShortVideo.platform === 'youtube' ? parsedShortVideo.thumbnailUrl : '')) ? (
                            <img
                              src={
                                youtubePreviewMeta?.thumbnailUrl ||
                                (parsedShortVideo.platform === 'youtube' ? parsedShortVideo.thumbnailUrl : '')
                              }
                              alt={youtubePreviewMeta?.title || 'Short video thumbnail'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                const img = e.currentTarget;
                                if (
                                  parsedShortVideo.platform === 'youtube' &&
                                  img.src !== parsedShortVideo.thumbnailUrl
                                ) {
                                  img.src = parsedShortVideo.thumbnailUrl;
                                }
                              }}
                            />
                          ) : (
                            <Play className="w-6 h-6 text-slate-400" />
                          )}
                          <span
                            className={`absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-white text-[10px] font-bold tracking-wide ${
                              parsedShortVideo.platform === 'tiktok'
                                ? 'bg-slate-950/90 border border-cyan-400/70'
                                : 'bg-rose-600/95'
                            }`}
                          >
                            {parsedShortVideo.platform === 'tiktok'
                              ? 'TIKTOK'
                              : parsedShortVideo.isShorts
                              ? 'SHORTS'
                              : 'YOUTUBE'}
                          </span>
                          {youtubePreviewMeta?.durationSeconds ? (
                            <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 text-white text-[9px] font-mono tabular-nums">
                              {youtubePreviewMeta.durationSeconds}s
                            </span>
                          ) : null}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-slate-900 line-clamp-1">
                              {youtubePreviewMeta?.title ||
                                (loadingYoutubeMeta
                                  ? parsedShortVideo.platform === 'tiktok'
                                    ? 'Đang lấy thông tin video từ TikTok...'
                                    : 'Đang lấy tiêu đề video từ YouTube...'
                                  : parsedShortVideo.platform === 'tiktok'
                                  ? `Video TikTok (${parsedShortVideo.videoId})`
                                  : `Video YouTube (${parsedShortVideo.videoId})`)}
                            </span>
                            {loadingYoutubeMeta && (
                              <RefreshCw className="w-3 h-3 text-slate-400 animate-spin shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            {youtubePreviewMeta?.authorName && (
                              <span className="font-semibold text-slate-700">
                                Kênh: {youtubePreviewMeta.authorName}
                                {youtubePreviewMeta.authorHandle ? ` (@${youtubePreviewMeta.authorHandle})` : ''}
                              </span>
                            )}
                            <span className="font-mono text-[10px] text-slate-500">
                              ID: {youtubePreviewMeta?.videoId || parsedShortVideo.videoId}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {youtubePreviewMeta?.videoFrames && youtubePreviewMeta.videoFrames.length > 1 ? (
                              <button
                                type="button"
                                onClick={handlePickRandomVideoFrame}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold cursor-pointer shadow-xs"
                              >
                                <Shuffle className="w-3 h-3" />
                                <span>Đổi Ảnh Ngẫu Nhiên Trong Video</span>
                              </button>
                            ) : (youtubePreviewMeta?.thumbnailUrl ||
                              (parsedShortVideo.platform === 'youtube' ? parsedShortVideo.thumbnailUrl : '')) ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const thumb =
                                    youtubePreviewMeta?.thumbnailUrl ||
                                    (parsedShortVideo.platform === 'youtube'
                                      ? parsedShortVideo.thumbnailUrl
                                      : '');
                                  if (!thumb) return;
                                  applySelectedCoverImage(
                                    thumb,
                                    youtubePreviewMeta?.title ||
                                      title ||
                                      (parsedShortVideo.platform === 'tiktok'
                                        ? 'TikTok Story Cover'
                                        : 'YouTube Shorts Cover')
                                  );
                                  setNotice({
                                    type: 'success',
                                    message: `Đã chọn ảnh cắt từ video ${
                                      parsedShortVideo.platform === 'tiktok' ? 'TikTok' : 'YouTube Shorts'
                                    } làm ảnh đại diện cho bài.`,
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-semibold cursor-pointer"
                              >
                                <ImageIcon className="w-3 h-3" />
                                <span>Dùng làm ảnh bìa</span>
                              </button>
                            ) : null}
                            <a
                              href={parsedShortVideo.canonicalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Mở video gốc</span>
                            </a>
                          </div>

                          {/* Dải khung hình cắt trực tiếp từ video — tự động chọn sẵn 1 ảnh làm ảnh đại diện */}
                          {youtubePreviewMeta?.videoFrames && youtubePreviewMeta.videoFrames.length > 0 ? (
                            <div className="pt-2 mt-1 border-t border-slate-200/80 space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-semibold text-slate-700">
                                  Đã tự cắt {youtubePreviewMeta.videoFrames.length} cảnh trong video &amp; chọn sẵn 1 ảnh làm ảnh đại diện:
                                </span>
                                <span className="text-emerald-700 font-semibold hidden sm:inline">
                                  Bấm vào cảnh bất kỳ để đổi
                                </span>
                              </div>
                              <div className="grid grid-cols-4 gap-1.5" data-testid="video-frame-strip">
                                {youtubePreviewMeta.videoFrames.slice(0, 4).map((frame, fIdx) => {
                                  const isSelectedFrame = featuredImageUrl === frame.url;
                                  return (
                                    <button
                                      key={`${frame.label || fIdx}-${fIdx}`}
                                      type="button"
                                      onClick={() => {
                                        applySelectedCoverImage(
                                          frame.url,
                                          frame.alt || youtubePreviewMeta.title || title
                                        );
                                        setYoutubePreviewMeta((prev) =>
                                          prev ? { ...prev, thumbnailUrl: frame.url } : prev
                                        );
                                      }}
                                      aria-label={`Chọn ${frame.label || `Cảnh ${fIdx + 1}`} làm ảnh đại diện`}
                                      className={`relative rounded-md overflow-hidden border text-left transition-all cursor-pointer group ${
                                        isSelectedFrame
                                          ? 'border-indigo-600 ring-2 ring-indigo-300 shadow-xs'
                                          : 'border-slate-200 hover:border-indigo-400 opacity-85 hover:opacity-100'
                                      }`}
                                    >
                                      <img
                                        src={frame.url}
                                        alt={frame.alt || `Cảnh ${fIdx + 1}`}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-16 object-cover object-[50%_22%] bg-slate-900"
                                      />
                                      <span className="absolute bottom-0 inset-x-0 px-1 py-0.5 bg-slate-950/75 text-white text-[9px] font-medium truncate">
                                        {frame.label || `Cảnh ${fIdx + 1}`}
                                      </span>
                                      {isSelectedFrame && (
                                        <span className="absolute top-1 right-1 px-1 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-bold leading-none shadow-xs">
                                          ✓ Bìa
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : loadingYoutubeMeta ? (
                            <p className="text-[11px] text-slate-500 pt-1">
                              Đang trích xuất ảnh ngẫu nhiên từ bên trong video để làm ảnh đại diện...
                            </p>
                          ) : null}
                        </div>
                      </div>
                    )}

                    {youtubePlotSummary && (
                      <div className="p-3 rounded-lg bg-indigo-50/80 border border-indigo-200 text-xs text-indigo-950 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold inline-flex items-center gap-1.5 text-indigo-900">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>
                              Tóm tắt nội dung AI đã xem từ video{' '}
                              {youtubePreviewMeta?.platform === 'tiktok' ? 'TikTok' : 'YouTube Shorts'}:
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setYoutubePlotSummary('')}
                            aria-label="Ẩn tóm tắt video"
                            className="text-indigo-400 hover:text-indigo-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[11px] leading-relaxed text-slate-700">{youtubePlotSummary}</p>
                      </div>
                    )}
                  </div>
                )}

                {aiMode === 'from_url' && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="url"
                        value={aiSourceUrl}
                        onChange={(e) => setAiSourceUrl(e.target.value)}
                        placeholder="Dán link bài viết, tóm tắt phim, YouTube Shorts hoặc TikTok (https://...)"
                        className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleExtractSourceUrl()}
                      disabled={extractingSource}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${extractingSource ? 'animate-spin' : ''}`} />
                      <span>{extractingSource ? 'Đang lấy...' : 'Lấy Nội Dung & Ảnh'}</span>
                    </button>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {aiMode === 'from_youtube'
                      ? 'Ghi chú thêm cho AI (không bắt buộc — có thể bỏ trống, AI sẽ tự xem video và viết truyện):'
                      : aiMode === 'rewrite_draft'
                      ? 'Ghi chú định hướng viết lại câu chuyện (tuỳ chọn):'
                      : 'Nhập tên phim, cốt truyện, nhân vật hoặc nội dung nguồn:'}
                  </label>
                  <textarea
                    rows={aiMode === 'from_youtube' ? 2 : 3}
                    value={aiTopic}
                    onChange={(e) => setAiTopic(e.target.value)}
                    placeholder={
                      aiMode === 'from_youtube'
                        ? 'Để trống nếu muốn AI tự xem video và viết truyện 100% theo diễn biến trong Short. Hoặc ghi thêm: đổi tên nhân vật, nhấn mạnh đoạn kết...'
                        : 'Ví dụ: Một người cha câm lặng làm bảo vệ suốt 20 năm để nuôi con gái thành bác sĩ, ngày tốt nghiệp cô phát hiện sự thật về chiếc áo bảo vệ...'
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {/* CẤU HÌNH VĂN PHONG TRUYỆN */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Thể loại truyện
                    </label>
                    <select
                      value={storyStyle}
                      onChange={(e) => setStoryStyle(e.target.value as StoryStyleKey)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-medium text-slate-800"
                    >
                      {STORY_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Ngôi kể
                    </label>
                    <select
                      value={storyPov}
                      onChange={(e) => setStoryPov(e.target.value as StoryPovKey)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-medium text-slate-800"
                    >
                      <option value="third_person">Ngôi thứ 3 (Kể chuyện)</option>
                      <option value="first_person">Ngôi thứ 1 (Tôi / Tự thuật)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Số chương (~500 từ / chương)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={[3, 4, 5, 6, 8, 10, 12, 15, 20].includes(chapterCount) ? chapterCount : 'custom'}
                        onChange={(e) => {
                          if (e.target.value !== 'custom') {
                            setChapterCount(Number(e.target.value));
                          }
                        }}
                        className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-medium text-slate-800"
                      >
                        <option value={3}>3 Chương</option>
                        <option value={4}>4 Chương</option>
                        <option value={5}>5 Chương (Chuẩn)</option>
                        <option value={6}>6 Chương</option>
                        <option value={8}>8 Chương</option>
                        <option value={10}>10 Chương (~5.000 từ)</option>
                        <option value={12}>12 Chương (~6.000 từ)</option>
                        <option value={15}>15 Chương (~7.500 từ)</option>
                        <option value={20}>20 Chương (~10.000 từ)</option>
                        {![3, 4, 5, 6, 8, 10, 12, 15, 20].includes(chapterCount) && (
                          <option value="custom">{chapterCount} Chương (Tuỳ chỉnh)</option>
                        )}
                      </select>
                      <input
                        type="number"
                        min={2}
                        max={30}
                        value={chapterCount}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isNaN(v)) {
                            setChapterCount(Math.max(2, Math.min(30, Math.round(v))));
                          }
                        }}
                        title="Nhập số chương tuỳ chọn từ 2 đến 30"
                        className="w-14 px-2 py-1.5 text-xs text-center font-bold rounded-lg border border-slate-300 bg-white text-indigo-900 tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Ngôn ngữ xuất bản
                    </label>
                    <select
                      value={aiLanguage}
                      onChange={(e) => setAiLanguage(e.target.value as 'en' | 'vi')}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-medium text-slate-800"
                    >
                      <option value="en">English (Quốc tế)</option>
                      <option value="vi">Tiếng Việt</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <input
                    type="text"
                    value={aiKeyword}
                    onChange={(e) => setAiKeyword(e.target.value)}
                    placeholder="Từ khóa chính / tên nhân vật (tìm ảnh chuẩn hơn)..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSearchRelatedImages()}
                      disabled={searchingImages}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>{searchingImages ? 'Đang tìm...' : 'Tìm Ảnh Minh Họa'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleGenerateStoryWithAi()}
                      disabled={aiLoading}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap cursor-pointer shadow-xs ${
                        aiMode === 'from_youtube'
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : 'bg-indigo-600 hover:bg-indigo-700'
                      }`}
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                      <span>
                        {aiLoading
                          ? aiMode === 'from_youtube'
                            ? 'Đang xem video & viết truyện...'
                            : 'Đang sáng tác truyện...'
                          : aiMode === 'from_youtube'
                          ? 'Viết Truyện Từ YouTube / TikTok'
                          : 'Viết Dạng Truyện (AI)'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* KHỐI 2: TRÌNH SOẠN THẢO & XEM TRƯỚC TRUYỆN */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                <div className="flex items-center gap-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    2. Trình Biên Tập Truyện {editingPostId ? `(#${editingPostId})` : ''}
                  </h3>
                  <div className="text-xs text-slate-600 font-medium tabular-nums">
                    {storyChapters.length > 0 ? (
                      <>
                        Chương {wordStats.activeChapterNum}/{wordStats.chapters}:{' '}
                        <span
                          className={
                            wordStats.words >= 420 && wordStats.words <= 650
                              ? 'text-emerald-700 font-bold'
                              : 'text-indigo-700 font-bold'
                          }
                        >
                          {wordStats.words} từ
                        </span>{' '}
                        (~500 từ) · Tổng {wordStats.totalWords} từ · 1 ảnh chung · ~{wordStats.minutes} phút đọc
                      </>
                    ) : (
                      <>
                        {wordStats.words} từ · {wordStats.chapters} chương · {wordStats.images} ảnh · ~
                        {wordStats.minutes} phút đọc
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditorViewMode('preview')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      editorViewMode === 'preview'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 border border-slate-200'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Xem Truyện</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorViewMode('split')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      editorViewMode === 'split'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 border border-slate-200'
                    }`}
                  >
                    <Columns className="w-3.5 h-3.5" />
                    <span>Song Song</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorViewMode('html')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      editorViewMode === 'html'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 border border-slate-200'
                    }`}
                  >
                    <Code className="w-3.5 h-3.5" />
                    <span>HTML</span>
                  </button>
                  {editingPostId && (
                    <button
                      type="button"
                      onClick={handleResetEditor}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer"
                    >
                      + Truyện Mới
                    </button>
                  )}
                </div>
              </div>

              <div className="p-4 space-y-3">
                {/* Tiêu đề, Tóm tắt & Slug */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="story-title-input"
                      className="text-[11px] font-bold text-slate-700"
                    >
                      Tiêu Đề Tổng Truyện (Đăng bài gốc Stories · Riêng biệt hoàn toàn với tên từng Chương 1..N)
                    </label>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="story-title-input"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      data-testid="story-title-input"
                      placeholder="Tiêu đề tổng của câu chuyện (tự tóm tắt & đặt tiêu đề hoàn chỉnh sau khi viết xong...)"
                      className="flex-1 min-w-0 px-3.5 py-2.5 text-sm font-bold rounded-lg border border-slate-300 text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => void handleGenerateTitleOnly()}
                      disabled={generatingTitle || aiLoading}
                      aria-label="AI tóm tắt câu chuyện và đặt tiêu đề"
                      title="AI đọc toàn bộ truyện đã viết để tóm tắt nội dung, đặt tiêu đề tổng & tách tên riêng cho từng chương"
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap cursor-pointer transition-colors shrink-0 shadow-xs"
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${generatingTitle ? 'animate-spin' : ''}`} />
                      <span>{generatingTitle ? 'Đang tóm tắt & đặt tiêu đề...' : 'Tóm Tắt & Đặt Tiêu Đề'}</span>
                    </button>
                  </div>

                  {/* Tóm tắt câu chuyện (tự động điền sau khi viết xong & dùng làm Sapo/Excerpt khi đăng) */}
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="story-summary-input"
                        className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Tóm Tắt Câu Chuyện (Tự động sau khi viết xong · Dùng làm mô tả đăng bài)</span>
                      </label>
                      {excerpt.trim() && (
                        <span className="text-[10px] font-medium text-emerald-700">
                          {excerpt.trim().split(/\s+/).filter(Boolean).length} từ
                        </span>
                      )}
                    </div>
                    <textarea
                      id="story-summary-input"
                      data-testid="story-summary-input"
                      rows={2}
                      value={excerpt}
                      onChange={(e) => setExcerpt(e.target.value)}
                      placeholder="Sau khi viết xong truyện, AI sẽ tự tóm tắt mạch truyện & đặt tiêu đề hoàn chỉnh ở trên..."
                      className="w-full px-2.5 py-1.5 text-xs leading-relaxed rounded-md border border-slate-200 bg-white text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-slate-500 font-medium">Slug:</span>
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => {
                        setAutoSlug(false);
                        setSlug(e.target.value);
                      }}
                      placeholder="duong-dan-truyen"
                      className="flex-1 min-w-[200px] px-2.5 py-1 rounded border border-slate-300 font-mono text-xs text-slate-800"
                    />
                    <label className="inline-flex items-center gap-1 text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoSlug}
                        onChange={(e) => setAutoSlug(e.target.checked)}
                        className="rounded text-indigo-600"
                      />
                      <span>Tự tạo theo tiêu đề</span>
                    </label>
                  </div>
                </div>

                {/* THANH CHUYỂN CHƯƠNG (CHƯƠNG 1 = NỘI DUNG STORIES · CHƯƠNG THÊM = MỤC CHAPTERS np_chapter) */}
                <div className="p-2.5 rounded-lg bg-indigo-50/70 border border-indigo-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-bold text-indigo-950">
                      Chương 1 = Nội dung câu chuyện (mục <span className="underline">Stories</span>) → Chương thêm = Mục <span className="underline">Chapters (np_chapter)</span> · ~500 từ/chương · 1 ảnh chung
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {storyChapters.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setPreviewAllChapters((prev) => !prev)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                            previewAllChapters
                              ? 'bg-indigo-700 text-white'
                              : 'bg-white text-indigo-800 border border-indigo-200 hover:bg-indigo-100'
                          }`}
                        >
                          {previewAllChapters ? 'Đang Xem Toàn Bộ' : `Xem Toàn Bộ (${storyChapters.length})`}
                        </button>
                      )}
                      {countPlainWords(content) >= 450 && (
                        <button
                          type="button"
                          onClick={handleAutoSplitStoryIntoChapters}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                          title="Tự tách nội dung đang có thành từng chương ~500 từ (Chương 1 giữ ở Stories, Chương 2..N sang mục Chapters)"
                        >
                          Tách (~500 từ/chương)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleAddChapterTab}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Thêm Chương (Chapters)</span>
                      </button>
                      <a
                        href={`${siteUrl.replace(/\/+$/, '')}/wp-admin/edit.php?post_type=np_chapter`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-semibold"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Mục Chapters WP</span>
                      </a>
                    </div>
                  </div>

                  {storyChapters.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 bg-white/80 px-2.5 py-1.5 rounded border border-indigo-100">
                      <span>
                        Đang soạn <strong>★ Chương 1 (Nội dung câu chuyện · mục Stories)</strong>. Bấm{' '}
                        <strong>+ Thêm Chương (Chapters)</strong> hoặc dùng AI để tạo thêm Chương 2, 3... trong mục{' '}
                        <span className="font-mono text-indigo-800">post_type=np_chapter</span>.
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {storyChapters.map((ch, idx) => {
                          const isCurrent = idx === activeChapterIndex && !previewAllChapters;
                          const chWords = idx === activeChapterIndex ? countPlainWords(content) : ch.wordCount;
                          return (
                            <div
                              key={`${ch.chapterNumber}-${idx}`}
                              className={`inline-flex items-center rounded-md border text-xs font-semibold transition-colors ${
                                isCurrent
                                  ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleSelectChapterTab(idx)}
                                title={ch.heading}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 cursor-pointer"
                              >
                                <span>
                                  {ch.chapterNumber === 1
                                    ? '★ Chương 1 (Stories)'
                                    : `Chương ${ch.chapterNumber} (Chapters)`}
                                </span>
                                {stripChapterHeadingPrefix(ch.heading) && (
                                  <span
                                    className={`max-w-[115px] truncate text-[10px] font-medium ${
                                      isCurrent ? 'text-indigo-100' : 'text-slate-500'
                                    }`}
                                  >
                                    · {stripChapterHeadingPrefix(ch.heading)}
                                  </span>
                                )}
                                <span
                                  className={`text-[10px] font-mono ${
                                    isCurrent ? 'text-indigo-100' : 'text-slate-400'
                                  }`}
                                >
                                  {chWords}t{ch.publishedPostId ? `·#${ch.publishedPostId}` : ''}
                                </span>
                              </button>
                              {ch.chapterNumber > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveChapterTab(idx)}
                                  className={`pr-2 pl-0.5 py-1.5 text-[11px] font-bold cursor-pointer ${
                                    isCurrent ? 'text-indigo-200 hover:text-white' : 'text-slate-400 hover:text-rose-600'
                                  }`}
                                  title="Xóa chương này"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {!previewAllChapters && storyChapters[activeChapterIndex] && (
                        <div className="space-y-1.5 pt-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                              {storyChapters[activeChapterIndex].chapterNumber === 1
                                ? '★ Tên Chương 1 (Riêng cho Chương 1 · Mục lục):'
                                : `Tên Chương ${storyChapters[activeChapterIndex].chapterNumber} (Riêng cho Chương ${storyChapters[activeChapterIndex].chapterNumber} · np_chapter):`}
                            </span>
                            <input
                              type="text"
                              data-testid="active-chapter-heading-input"
                              value={storyChapters[activeChapterIndex].heading}
                              onChange={(e) => handleUpdateActiveChapterHeading(e.target.value)}
                              className="flex-1 min-w-[220px] px-2.5 py-1 text-xs font-semibold rounded border border-indigo-200 bg-white text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Thanh công cụ định dạng truyện */}
                <div className="flex flex-wrap items-center gap-1.5 py-1.5 px-2 bg-slate-50 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => insertHtmlSnippet('<h2>Chương: ', '</h2>\n')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <Heading2 className="w-3.5 h-3.5" />
                    <span>Chương (H2)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertHtmlSnippet('<h3>Cảnh: ', '</h3>\n')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <Heading3 className="w-3.5 h-3.5" />
                    <span>Cảnh (H3)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertHtmlSnippet('<strong>', '</strong>')}
                    className="p-1.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                    title="In đậm"
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertHtmlSnippet('<em>', '</em>')}
                    className="p-1.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                    title="In nghiêng"
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertHtmlSnippet('<blockquote><p>', '</p></blockquote>\n')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <Quote className="w-3.5 h-3.5" />
                    <span>Lời Thoại / Trích Dẫn</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertHtmlSnippet('\n<p style="text-align:center;opacity:0.6;">* * *</p>\n')}
                    className="px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Ngắt Cảnh (* * *)
                  </button>
                  <button
                    type="button"
                    onClick={handleFormatShortStoryLines}
                    className="px-2.5 py-1 rounded bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-xs font-bold text-indigo-800 cursor-pointer"
                    title="Tự động tách từng câu thoại, nhịp ngắn & đoạn thoáng mắt kiểu web-novel"
                  >
                    Tự Động Xuống Dòng Truyện
                  </button>
                </div>

                {/* Khung Nội dung: HTML / Split / Preview */}
                <div
                  className={
                    editorViewMode === 'split'
                      ? 'grid grid-cols-1 lg:grid-cols-2 gap-3'
                      : 'block'
                  }
                >
                  {(editorViewMode === 'html' || editorViewMode === 'split') && (
                    <textarea
                      ref={textareaRef}
                      rows={20}
                      value={content}
                      onChange={(e) => handleUpdateActiveContent(e.target.value)}
                      onPaste={handleEditorTextareaPaste}
                      placeholder="Nội dung chương truyện HTML sẽ hiển thị ở đây sau khi AI sáng tác hoặc bạn tự dán vào (tự động xuống dòng từng đoạn & lời thoại)..."
                      className="w-full px-3 py-2.5 text-xs font-mono leading-relaxed rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    />
                  )}

                  {(editorViewMode === 'preview' || editorViewMode === 'split') && (
                    <div className="rounded-lg border border-slate-200 bg-[#fcfbf9] p-6 sm:p-8 min-h-[420px] max-h-[680px] overflow-y-auto">
                      {!content.trim() && !(previewAllChapters && combinedAllChaptersHtml.trim()) ? (
                        <div className="h-full min-h-[320px] flex flex-col items-center justify-center text-center text-slate-400">
                          <BookOpen className="w-10 h-10 mb-2 text-slate-300" />
                          <p className="text-sm font-semibold text-slate-500">
                            Chưa có nội dung truyện để xem trước
                          </p>
                          <p className="text-xs text-slate-400 mt-1 max-w-md">
                            Nhập ý tưởng hoặc dán link bài viết ở khung phía trên rồi nhấn{' '}
                            <strong>Viết Dạng Truyện (AI)</strong>.
                          </p>
                        </div>
                      ) : (
                        <article className="max-w-2xl mx-auto text-slate-800">
                          {title && (
                            <h1 className="text-2xl font-extrabold text-slate-950 mb-5 leading-snug">
                              {title}
                            </h1>
                          )}
                          {featuredImageUrl && (
                            <div className="mb-6">
                              <img
                                src={featuredImageUrl}
                                alt={featuredImageAlt || title}
                                referrerPolicy="no-referrer"
                                className="w-full max-h-80 object-cover object-[50%_22%] rounded-lg border border-slate-200"
                              />
                              <p className="text-[11px] text-slate-500 text-center mt-1.5">
                                Ảnh đại diện duy nhất (được gắn đồng bộ cho tất cả {Math.max(1, storyChapters.length)} chương)
                              </p>
                            </div>
                          )}
                          <div
                            data-testid="story-preview-body"
                            className="[&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-indigo-950 [&_h2]:mt-8 [&_h2]:mb-4 [&_h3]:text-lg [&_h3]:font-bold [&_h3]:text-slate-900 [&_h3]:mt-6 [&_h3]:mb-3 [&_p]:text-[16.5px] [&_p]:leading-[1.85] [&_p]:mb-5 [&_p]:text-slate-800 [&_blockquote]:border-l-4 [&_blockquote]:border-indigo-400 [&_blockquote]:pl-4 [&_blockquote]:my-5 [&_blockquote]:italic [&_blockquote]:text-slate-700 [&_figure]:my-5 [&_img]:rounded-lg [&_img]:max-h-96 [&_img]:mx-auto [&_figcaption]:text-center [&_figcaption]:text-xs [&_figcaption]:text-slate-500 [&_figcaption]:mt-1"
                            dangerouslySetInnerHTML={{
                              __html: previewAllChapters ? combinedAllChaptersHtml : content,
                            }}
                          />
                        </article>
                      )}
                    </div>
                  )}
                </div>

                {/* Tóm tắt (Excerpt) & Thư viện ảnh nguồn */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Lời dẫn / Mô tả ngắn (Excerpt)
                    </label>
                    <textarea
                      rows={2}
                      value={excerpt}
                      onChange={(e) => setExcerpt(e.target.value)}
                      placeholder="Đoạn mở đầu kích thích tò mò người đọc..."
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Thẻ Tag truyện (cách nhau dấu phẩy)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <input
                        type="text"
                        value={tagsInput}
                        onChange={(e) => setTagsInput(e.target.value)}
                        placeholder="Story, Movie Story, Emotional, MoviesHD4K"
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Bộ sưu tập ảnh tìm được — chọn 1 ảnh đại diện duy nhất chung toàn bộ chương */}
                {storyImages.length > 0 && (
                  <div className="pt-2 border-t border-slate-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-800">
                        Kho ảnh gợi ý ({storyImages.length})
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Chọn 1 ảnh đại diện duy nhất dùng chung cho tất cả các chương
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                      {storyImages.map((img, idx) => {
                        const isCover = featuredImageUrl === img.url;
                        return (
                          <div
                            key={`${img.label || idx}-${idx}`}
                            className={`rounded-lg border overflow-hidden bg-slate-50 ${
                              isCover ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-200'
                            }`}
                          >
                            <div className="relative">
                              <img
                                src={img.url}
                                alt={img.alt || 'Story'}
                                referrerPolicy="no-referrer"
                                className="w-full h-24 object-cover"
                              />
                              {img.label && (
                                <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-white text-[9px] font-semibold">
                                  {img.label}
                                </span>
                              )}
                            </div>
                            <div className="p-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  applySelectedCoverImage(img.url, img.alt || title);
                                }}
                                className={`w-full py-1 rounded text-[10px] font-bold cursor-pointer ${
                                  isCover
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                {isCover ? '✓ Ảnh Đại Diện Chung' : 'Chọn Làm Ảnh Chung'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* CỘT PHẢI (4/12): CÀI ĐẶT XUẤT BẢN LÊN MOVIESHD4K.COM */}
          <div className="xl:col-span-4 space-y-4">
            {/* 1. Xuất bản & Lưu nháp */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Xuất Bản · movieshd4k.com</h3>
                <span className="text-[11px] font-semibold text-indigo-700">WordPress REST</span>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Mục đăng trên movieshd4k.com
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPostType('np_story')}
                    className={`py-2 px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      postType === 'np_story'
                        ? 'bg-indigo-600 text-white border-indigo-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Truyện (/truyen/)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPostType('posts')}
                    className={`py-2 px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      postType === 'posts'
                        ? 'bg-indigo-600 text-white border-indigo-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Bài Viết (Story/Film)
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Trạng thái đăng bài
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPublishStatus('publish')}
                    className={`py-2 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                      publishStatus === 'publish'
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Công Khai Ngay
                  </button>
                  <button
                    type="button"
                    onClick={() => setPublishStatus('draft')}
                    className={`py-2 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                      publishStatus === 'draft'
                        ? 'bg-amber-600 text-white border-amber-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Lưu Nháp WP
                  </button>
                </div>
              </div>

              {/* Mã Nhân Viên Tracking */}
              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Mã Nhân Viên gắn Link Tracking</span>
                </label>
                <select
                  value={selectedEmployeeCode}
                  onChange={(e) => setSelectedEmployeeCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-800"
                >
                  {DEFAULT_WP_EMPLOYEE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label} ({opt.staffHint})
                    </option>
                  ))}
                </select>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Link Tracking dự kiến:</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyText(previewTrackingUrl, 'preview_track')}
                      className="text-indigo-700 font-semibold hover:underline cursor-pointer"
                    >
                      {copiedKey === 'preview_track' ? 'Đã chép' : 'Copy'}
                    </button>
                  </div>
                  <div className="text-[11px] font-mono text-slate-800 break-all">
                    {previewTrackingUrl}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  className="py-2.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  Lưu Nháp Tạm
                </button>
                <button
                  type="button"
                  onClick={() => void handlePublishStory()}
                  disabled={publishing}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer shadow-xs"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {publishing
                      ? 'Đang xuất bản...'
                      : editingPostId
                      ? storyChapters.length > 1
                        ? `Cập Nhật ${storyChapters.length} Chương`
                        : 'Cập Nhật Truyện'
                      : storyChapters.length > 1
                      ? `Đăng ${storyChapters.length} Chương Liên Kết`
                      : 'Đăng Lên Web'}
                  </span>
                </button>
              </div>
              {storyChapters.length > 1 && (
                <p className="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                  Sẽ đăng Chương 1 làm <strong>Nội dung chính</strong>, đăng kèm {storyChapters.length - 1} chương liên kết tiếp theo và dùng chung <strong>1 ảnh đại diện duy nhất</strong>.
                </p>
              )}
            </div>

            {/* 2. Chuyên mục / Thể loại trên movieshd4k.com */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <FolderOpen className="w-4 h-4 text-indigo-600" />
                  <span>
                    {postType === 'np_story' && genres.length > 0
                      ? 'Thể Loại Truyện (np_genre)'
                      : 'Chuyên Mục movieshd4k.com'}
                  </span>
                </h3>
                <span className="text-[11px] text-slate-500">
                  {postType === 'np_story' ? 'Mục /truyen/' : 'Mục Bài Viết'}
                </span>
              </div>
              {postType === 'np_story' && genres.length > 0 ? (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {genres.map((g) => {
                    const checked = selectedGenres.includes(g.id);
                    return (
                      <label
                        key={g.id}
                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-950 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedGenres((prev) =>
                                prev.includes(g.id) ? prev.filter((id) => id !== g.id) : [...prev, g.id]
                              );
                            }}
                            className="rounded text-indigo-600"
                          />
                          <span>{g.name}</span>
                        </div>
                        <span className="text-[11px] text-slate-400 tabular-nums">{g.count}</span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {categories.map((cat) => {
                    const checked = selectedCategories.includes(cat.id);
                    return (
                      <label
                        key={cat.id}
                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-950 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedCategories((prev) =>
                                prev.includes(cat.id)
                                  ? prev.length > 1
                                    ? prev.filter((id) => id !== cat.id)
                                    : prev
                                  : [...prev, cat.id]
                              );
                            }}
                            className="rounded text-indigo-600"
                          />
                          <span>{cat.name}</span>
                        </div>
                        <span className="text-[11px] text-slate-400 tabular-nums">{cat.count}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. Ảnh đại diện duy nhất (Dùng chung tất cả các chương) */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-indigo-600" />
                  <span>Ảnh Đại Diện Duy Nhất (Tất Cả Chương)</span>
                </h3>
                {featuredMediaId > 0 && (
                  <span className="text-[11px] font-mono text-emerald-700 font-semibold">
                    Media #{featuredMediaId}
                  </span>
                )}
              </div>

              {featuredImageUrl ? (
                <div className="relative rounded-lg overflow-hidden border border-slate-200" data-testid="featured-cover-preview">
                  <img
                    src={featuredImageUrl}
                    alt={featuredImageAlt || title || 'Ảnh đại diện bài viết'}
                    referrerPolicy="no-referrer"
                    className="w-full h-48 object-cover object-[50%_22%]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setFeaturedImageUrl('');
                      setFeaturedImageBase64('');
                      setFeaturedMediaId(0);
                      syncSharedCoverImageAcrossChapters();
                    }}
                    className="absolute top-2 right-2 px-2 py-1 rounded bg-slate-900/75 text-white text-[10px] font-semibold hover:bg-slate-900 cursor-pointer"
                  >
                    Bỏ ảnh
                  </button>
                </div>
              ) : (
                <div className="h-32 rounded-lg border-2 border-dashed border-slate-200 flex flex-col items-center justify-center text-slate-400 text-xs">
                  <ImageIcon className="w-6 h-6 mb-1" />
                  <span>Chưa chọn ảnh bìa truyện</span>
                </div>
              )}

              {youtubePreviewMeta?.videoFrames && youtubePreviewMeta.videoFrames.length > 1 && (
                <button
                  type="button"
                  onClick={handlePickRandomVideoFrame}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Đổi Ảnh Ngẫu Nhiên Trong Video</span>
                </button>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadLocalImage}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingMedia}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingMedia ? 'Đang tải ảnh lên WP...' : 'Tải Ảnh Từ Máy Tính'}</span>
              </button>

              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={manualImageUrlInput}
                  onChange={(e) => setManualImageUrlInput(e.target.value)}
                  placeholder="Hoặc dán URL ảnh (https://...)"
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300"
                />
                <button
                  type="button"
                  onClick={handleAddManualImageUrl}
                  className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BÀI ĐÃ ĐĂNG TRÊN MOVIESHD4K.COM */}
      {activeSubTab === 'posts' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Danh sách trên {siteUrl} ({filteredRemotePosts.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: `Tất cả (${remotePosts.length + remoteChapters.length})` },
                    { id: 'np_story', label: `Stories · Chương 1 (${remotePosts.filter((p) => p.postType === 'np_story').length})` },
                    { id: 'np_chapter', label: `Chapters · np_chapter (${remoteChapters.length})` },
                    { id: 'posts', label: `Bài Viết (${remotePosts.filter((p) => p.postType === 'posts').length})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setRemotePostFilter(f.id)}
                    className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      remotePostFilter === f.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={postSearch}
                onChange={(e) => setPostSearch(e.target.value)}
                placeholder="Tìm tiêu đề, slug, chuyên mục..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300"
              />
            </div>
          </div>

          {filteredRemotePosts.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              {loadingRemote
                ? 'Đang tải Stories & Chapters từ movieshd4k.com...'
                : 'Chưa có bài viết hoặc chương nào phù hợp bộ lọc.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-bold">ID</th>
                    <th className="py-2.5 px-3 font-bold">Tiêu đề truyện / Chương</th>
                    <th className="py-2.5 px-3 font-bold">Loại / Chuyên mục</th>
                    <th className="py-2.5 px-3 font-bold">Trạng thái</th>
                    <th className="py-2.5 px-3 font-bold">Ngày đăng</th>
                    <th className="py-2.5 px-3 font-bold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRemotePosts.map((post) => (
                    <tr key={`${post.postType || 'post'}-${post.id}`} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-3 font-mono text-slate-500">#{post.id}</td>
                      <td className="py-2.5 px-3 max-w-md">
                        <div className="font-semibold text-slate-900 line-clamp-1">
                          {post.title || '(Không tiêu đề)'}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {post.link}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold mr-1 ${
                            post.postType === 'np_chapter'
                              ? 'bg-indigo-100 text-indigo-800'
                              : post.postType === 'np_story'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {post.postType === 'np_chapter'
                            ? 'Chapters (np_chapter)'
                            : post.postType === 'np_story'
                            ? 'Stories (Chương 1)'
                            : 'Posts'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                            post.status === 'publish'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {post.status === 'publish' ? 'Công khai' : post.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 tabular-nums">
                        {post.date ? new Date(post.date).toLocaleDateString('vi-VN') : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {post.postType === 'np_chapter' ? (
                            <a
                              href={`${siteUrl.replace(/\/+$/, '')}/wp-admin/post.php?post=${post.id}&action=edit`}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold"
                            >
                              Sửa WP
                            </a>
                          ) : (
                            <>
                              {post.postType === 'np_story' && (
                                <button
                                  type="button"
                                  onClick={() => void handleLoadRemotePostForEdit(post, true)}
                                  className="px-2.5 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 font-semibold cursor-pointer"
                                >
                                  + Thêm Chương
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleLoadRemotePostForEdit(post, false)}
                                className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold cursor-pointer"
                              >
                                Sửa
                              </button>
                            </>
                          )}
                          <a
                            href={post.link}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2.5 py-1 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-semibold"
                          >
                            Mở Web
                          </a>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: BẢN NHÁP LƯU TẠM */}
      {activeSubTab === 'drafts' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Bản Nháp Truyện Đã Lưu ({localDrafts.length})
            </h3>
          </div>
          {localDrafts.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Chưa có bản nháp nào. Hãy bấm <strong>Lưu Nháp Tạm</strong> trong trình soạn truyện.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {localDrafts.map((d) => (
                <div
                  key={d.id}
                  className="p-3 rounded-lg border border-slate-200 flex items-start justify-between gap-3 hover:border-indigo-300"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-xs text-slate-900 truncate">{d.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Cập nhật: {d.updatedAt} · Mã NV: {d.employeeCode}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleLoadDraft(d)}
                      className="px-2.5 py-1 rounded bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      Mở Sửa
                    </button>
                    <button
                      type="button"
                      onClick={() => saveDraftsToStorage(localDrafts.filter((x) => x.id !== d.id))}
                      className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Xóa bản nháp"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: CÀI ĐẶT KẾT NỐI MOVIESHD4K.COM */}
      {activeSubTab === 'settings' && (
        <div className="space-y-4 max-w-2xl">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Trạng Thái API Viết Truyện (GEMINI_API_KEY)
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                  aiConfigured
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : aiConfigured === false
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    aiConfigured ? 'bg-emerald-500' : aiConfigured === false ? 'bg-rose-500' : 'bg-slate-400'
                  }`}
                />
                {aiConfigured
                  ? 'Đã cấu hình trên máy chủ'
                  : aiConfigured === false
                  ? 'Chưa cấu hình trên máy chủ'
                  : 'Đang kiểm tra...'}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Để bảo mật tuyệt đối, khóa API chỉ được lưu ở <strong>biến môi trường phía máy chủ</strong> (không nhập trực tiếp trên giao diện trình duyệt). Máy chủ hiện hỗ trợ các tên biến:{' '}
              <code className="px-1 py-0.5 rounded bg-slate-100 font-mono text-[11px]">GEMINI_API_KEY</code>{' '}
              (khuyên dùng) hoặc{' '}
              <code className="px-1 py-0.5 rounded bg-slate-100 font-mono text-[11px]">GOOGLE_GENAI_API_KEY</code>.
            </p>
            {aiConfigured === false && (
              <ol className="text-xs text-slate-700 bg-rose-50/70 border border-rose-200 rounded-lg p-3 space-y-1.5 list-decimal list-inside">
                <li>
                  Mở <strong>Vercel Dashboard</strong> → chọn project của bạn (<strong>page-home-phi</strong>) → <strong>Settings</strong> → <strong>Environment Variables</strong>.
                </li>
                <li>
                  Bấm <strong>Add New</strong>, điền Key là <code className="px-1 rounded bg-white border border-rose-200 font-mono text-[11px]">GEMINI_API_KEY</code>, Value là API key của bạn, tick chọn đủ <strong>Production, Preview, Development</strong> rồi bấm <strong>Save</strong>.
                </li>
                <li>
                  Vào tab <strong>Deployments</strong> → bấm <strong>Redeploy</strong> ở bản mới nhất để máy chủ nhận biến môi trường và kích hoạt viết truyện.
                </li>
              </ol>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Cấu Hình Kết Nối WordPress · https://movieshd4k.com/
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Mặc định hệ thống tự động đăng nhập qua cổng bảo mật{' '}
              <span className="font-mono text-slate-700">{loginUrl}</span>. Nếu bạn muốn dùng
              Application Password riêng hoặc đẩy qua Webhook, chọn chế độ bên dưới.
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">Chế độ kết nối</label>
            <select
              value={targetConfig.targetMode}
              onChange={(e) =>
                saveTargetConfig({
                  ...targetConfig,
                  targetMode: e.target.value as MoviesTargetConfig['targetMode'],
                })
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="default_wp">
                Mặc định (Tự động kết nối https://movieshd4k.com/nghean3737)
              </option>
              <option value="custom_wp">WordPress REST + Application Password riêng</option>
              <option value="webhook">Webhook JSON API tùy chỉnh</option>
            </select>
          </div>

          {targetConfig.targetMode === 'custom_wp' && (
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <input
                type="url"
                value={targetConfig.customWpUrl}
                onChange={(e) => saveTargetConfig({ ...targetConfig, customWpUrl: e.target.value })}
                placeholder="https://movieshd4k.com"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
              />
              <input
                type="text"
                value={targetConfig.customWpUser}
                onChange={(e) => saveTargetConfig({ ...targetConfig, customWpUser: e.target.value })}
                placeholder="WordPress Username"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
              />
              <input
                type="password"
                value={targetConfig.customWpAppPassword}
                onChange={(e) =>
                  saveTargetConfig({ ...targetConfig, customWpAppPassword: e.target.value })
                }
                placeholder="WordPress Application Password (xxxx xxxx xxxx xxxx)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
              />
            </div>
          )}

          {targetConfig.targetMode === 'webhook' && (
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <input
                type="url"
                value={targetConfig.webhookUrl}
                onChange={(e) => saveTargetConfig({ ...targetConfig, webhookUrl: e.target.value })}
                placeholder="Webhook Endpoint URL (https://...)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
              />
              <input
                type="password"
                value={targetConfig.webhookSecret}
                onChange={(e) => saveTargetConfig({ ...targetConfig, webhookSecret: e.target.value })}
                placeholder="X-Webhook-Secret (nếu có)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
              />
            </div>
          )}
          </div>
        </div>
      )}
    </div>
  );
};
