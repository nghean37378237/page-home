import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  ImageTaskItem,
  AppUser,
  CollagePreset,
  CollageSlot,
  SlotTransform,
  TaskStatus,
} from '../types';
import {
  COLLAGE_PRESETS,
  COLLAGE_BACKGROUNDS,
  COLLAGE_RATIOS,
  SAMPLE_STUDIO_IMAGES,
  BackgroundPreset,
  RatioOption,
} from '../data/collageData';
import { QuizImageStudioPanel } from './QuizImageStudioPanel';
import { ImageEnhanceModal } from './ImageEnhanceModal';
import {
  ENHANCE_PRESETS,
  EnhanceParams,
  EnhancePresetId,
  enhanceImageSource,
  getCollageSlotPolishParams,
  getPresetParams,
  renderCrispCollageSlotCanvas,
} from '../utils/imageEnhancer';
import {
  SaveImageConfirmModal,
  PendingFallbackSaveData,
} from './SaveImageConfirmModal';
import {
  pickImageSaveTarget,
  pickZipSaveTarget,
  pickDirectorySaveTarget,
  writeBlobToPickedHandle,
  triggerDirectBlobDownload,
  canvasToImageBlob,
  urlOrDataUrlToBlob,
  sanitizeImageFileName,
} from '../utils/saveImageWithPicker';
import {
  buildBatchEntryFilename,
  buildBatchZipFilename,
  buildZipBlob,
  ZipEntryInput,
} from '../utils/zipBuilder';
import {
  Image,
  Sparkles,
  Layers,
  Sliders,
  Download,
  Copy,
  RefreshCw,
  Plus,
  Trash2,
  CheckCircle2,
  Clock,
  AlertCircle,
  Eye,
  User,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Move,
  Type,
  Palette,
  LayoutGrid,
  Check,
  ArrowRight,
  ExternalLink,
  Calendar,
  X,
  FileSpreadsheet,
  Upload,
  Crop,
  Smartphone,
  Square,
  Monitor,
  Maximize2,
  Minimize2,
  Search,
  Filter,
  Globe,
  Link2,
  Wand2,
  Shuffle,
  ArrowLeftRight,
  Star,
  Settings2,
  RotateCcw,
} from 'lucide-react';

interface ImageStudioTabProps {
  currentUser: AppUser;
  availableStaffNames: string[];
  tasks: ImageTaskItem[];
  onAddTask: (task: ImageTaskItem) => Promise<void> | void;
  onUpdateTask: (taskId: string, partial: Partial<ImageTaskItem>) => Promise<void> | void;
  onDeleteTask: (taskId: string) => Promise<void> | void;
  allPageNames?: string[];
  onNavigateToTab?: (tab: string) => void;
}

interface ExtractedWebImageItem {
  url: string;
  dataUrl: string;
  alt?: string;
  isFeatured?: boolean;
}

interface QuickWpArticleOption {
  id: number;
  title: string;
  link: string;
  employeeCode?: string;
}

interface CircleSlotOverride {
  dx: number;
  dy: number;
  sizeScale: number;
}

type CircleQuickSnapPos =
  | 'top_left'
  | 'top_right'
  | 'bottom_left'
  | 'bottom_right'
  | 'bottom_center'
  | 'center';

// Kiểm tra & tự động loại bỏ ảnh mẫu mặc định khi người dùng tải ảnh mới lên kho
const isDefaultSamplePhoto = (
  url: string,
  originalsMap: Record<string, string>
): boolean => {
  const orig = originalsMap[url] || url;
  return SAMPLE_STUDIO_IMAGES.includes(orig);
};

const stripDefaultSamplePhotos = (
  photos: string[],
  originalsMap: Record<string, string>
): string[] => photos.filter((url) => !isDefaultSamplePhoto(url, originalsMap));

// Danh sách toàn bộ các mẫu khung 3 ảnh cho bài viết (KHÔNG dùng khung tròn, bỏ 3 cột dọc, không gồm Story 9:16)
const POST_3_PHOTO_PRESETS: CollagePreset[] = COLLAGE_PRESETS.filter(
  (p) =>
    p.photoCount === 3 &&
    !p.id.startsWith('story-fb') &&
    !p.hasCircleAccent &&
    p.id !== '3-columns'
);

// Danh sách toàn bộ các mẫu Story FB 9:16 (KHÔNG dùng khung tròn)
const STORY_NO_CIRCLE_PRESETS: CollagePreset[] = COLLAGE_PRESETS.filter(
  (p) => p.id.startsWith('story-fb') && !p.hasCircleAccent
);

// Hàng 1: 10 mẫu khung 3 ảnh đa dạng bố cục cho bài viết — KHÔNG hình tròn (Kích thước ưu tiên mặc định: 3:4)
const AUTO_MULTI_FRAME_IDS: {
  presetId: string;
  ratioId: string;
  badge: string;
}[] = [
  {
    presetId: '3-right-hero-60-40',
    ratioId: '3:4',
    badge: '2 Xếp Trái 42% + 1 Lớn Phải 58%',
  },
  {
    presetId: '3-left-hero-60-40',
    ratioId: '3:4',
    badge: '1 Lớn Trái 58% + 2 Xếp Phải 42%',
  },
  {
    presetId: '3-left-big',
    ratioId: '3:4',
    badge: '1 Lớn Trái 50% + 2 Xếp Phải',
  },
  {
    presetId: '3-right-big',
    ratioId: '3:4',
    badge: '2 Xếp Trái + 1 Lớn Phải 50%',
  },
  {
    presetId: '3-top-big',
    ratioId: '3:4',
    badge: '1 Banner Trên + 2 Ô Dưới',
  },
  {
    presetId: '3-bottom-big',
    ratioId: '3:4',
    badge: '2 Ô Trên + 1 Banner Dưới',
  },
  {
    presetId: '3-top-tall-62-38',
    ratioId: '3:4',
    badge: '1 Ảnh Cao Trên 62% + 2 Ô Dưới',
  },
  {
    presetId: '3-asym-top-2-1-bottom',
    ratioId: '3:4',
    badge: '2 Ảnh Lệch Trên (62/38) + 1 Banner Dưới',
  },
  {
    presetId: '3-editorial-split-bottom-title',
    ratioId: '3:4',
    badge: '3 Ảnh Tạp Chí (2 Trái + 1 Phải)',
  },
  {
    presetId: '3-editorial-top-big-bottom-title',
    ratioId: '3:4',
    badge: '3 Ảnh Tạp Chí (1 Trên + 2 Dưới)',
  },
];

// Hàng 2: 5 mẫu ảnh Story (Kích thước mặc định: 9:16, không hình tròn)
const AUTO_STORY_FRAME_IDS: {
  presetId: string;
  ratioId: string;
  badge: string;
}[] = [
  {
    presetId: 'story-fb-before-after-classic',
    ratioId: '9:16',
    badge: 'Story FB: Before & After',
  },
  {
    presetId: 'story-fb-before-after-white-tag',
    ratioId: '9:16',
    badge: 'Story FB: Before/After Nền Trắng',
  },
  {
    presetId: 'story-fb-headline-now-then',
    ratioId: '9:16',
    badge: 'Story FB: Báo Chí Viral',
  },
  {
    presetId: 'story-fb-swipe-up-divider',
    ratioId: '9:16',
    badge: 'Story FB: Swipe Up 2 Ảnh',
  },
  {
    presetId: 'story-fb-trio-portrait',
    ratioId: '9:16',
    badge: 'Story FB: 3 Tầng Ảnh Đều 9:16',
  },
];

let _storyMeasureCtx: CanvasRenderingContext2D | null = null;
function getStoryMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!_storyMeasureCtx) {
    const c = document.createElement('canvas');
    _storyMeasureCtx = c.getContext('2d');
  }
  return _storyMeasureCtx;
}

const STORY_HEADER_FONT_FAMILY = '"Inter", "Segoe UI", Arial, sans-serif';

function wrapLinesForMeasure(
  ctx: CanvasRenderingContext2D | null,
  rawText: string,
  maxWidth: number,
  fontPx: number
): string[] {
  const cleaned = rawText.trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\r?\n/);
  const lines: string[] = [];

  if (ctx) {
    ctx.font = `900 ${fontPx}px ${STORY_HEADER_FONT_FAMILY}`;
  }

  for (const para of paragraphs) {
    const p = para.trim();
    if (!p) continue;
    const words = p.split(/\s+/);
    let currentLine = '';
    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      const measuredW = ctx
        ? ctx.measureText(testLine).width
        : testLine.length * fontPx * 0.58;
      if (measuredW > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) lines.push(currentLine);
  }
  return lines;
}

function computeStoryHeaderLayout(params: {
  mainText: string;
  redText: string;
  headerHeightPercent: number;
  ratioAspect: number;
  paddingVal: number;
  gapVal: number;
  fontScale: number;
}): {
  fontPx: number;
  lineHeightPx: number;
  mainLines: string[];
  redLines: string[];
} {
  const { mainText, redText, headerHeightPercent, ratioAspect, paddingVal, gapVal, fontScale } =
    params;

  const refW = 1080;
  const refH = Math.round(refW / ratioAspect);
  const spaceScale = Math.min(refW, refH) / 480;
  const padPx = paddingVal * spaceScale;
  const gapPx = gapVal * spaceScale;
  const innerW = refW - padPx * 2;
  const innerH = refH - padPx * 2;
  const headerW = Math.max(100, innerW - gapPx);
  const headerH = Math.max(40, (headerHeightPercent / 100) * innerH - gapPx);

  const maxTextW = headerW * 0.94;
  const maxTextH = headerH * 0.9;
  const ctx = getStoryMeasureCtx();

  // Default Image-2 large bold size (~76px on 1080x1920), auto-scaling down smoothly if long text needs more lines
  let candidatePx = Math.round(Math.max(24, Math.min(130, 76 * fontScale)));
  const minFitPx = Math.max(20, Math.round(24 * Math.min(1, fontScale)));

  let mainLines = wrapLinesForMeasure(ctx, mainText, maxTextW, candidatePx);
  let redLines = wrapLinesForMeasure(ctx, redText, maxTextW, candidatePx);

  while (candidatePx > minFitPx) {
    const totalLines = mainLines.length + redLines.length;
    const lineHeight = candidatePx * 1.13;
    const totalH = totalLines * lineHeight;

    let anyLineTooWide = false;
    if (ctx) {
      ctx.font = `900 ${candidatePx}px ${STORY_HEADER_FONT_FAMILY}`;
      for (const l of [...mainLines, ...redLines]) {
        if (ctx.measureText(l).width > maxTextW * 1.02) {
          anyLineTooWide = true;
          break;
        }
      }
    }

    if (totalH <= maxTextH && !anyLineTooWide) {
      break;
    }

    candidatePx -= 2;
    mainLines = wrapLinesForMeasure(ctx, mainText, maxTextW, candidatePx);
    redLines = wrapLinesForMeasure(ctx, redText, maxTextW, candidatePx);
  }

  return {
    fontPx: candidatePx,
    lineHeightPx: candidatePx * 1.13,
    mainLines,
    redLines,
  };
}

export function ImageStudioTab({
  currentUser,
  availableStaffNames,
  tasks,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
  allPageNames = [],
  onNavigateToTab,
}: ImageStudioTabProps) {
  // Main view mode: Studio Ghép Ảnh vs Làm Ảnh Quiz Đố Vui vs Phân Chia Việc Làm Ảnh
  const [activeSubTab, setActiveSubTab] = useState<'studio' | 'quiz' | 'tasks'>('studio');
  // Bộ lọc menu quy trình khoa học trong Xưởng Ghép Ảnh: Xem tất cả 3 bước hoặc tập trung từng bước
  const [studioSectionFilter, setStudioSectionFilter] = useState<
    'all' | 'step1_pool' | 'step2_auto' | 'step3_editor'
  >('all');
  // Menu tab cài đặt bên phải Bàn Chỉnh Sửa Lớn (mặc định mở Logo & Nhãn CTA để thấy ngay © CELEB24H.COM)
  const [editorSettingsTab, setEditorSettingsTab] = useState<'logo_cta' | 'ratio_border' | 'all'>(
    'logo_cta'
  );

  // Currently loaded task in Studio (if opened from a task)
  const [currentWorkingTask, setCurrentWorkingTask] = useState<ImageTaskItem | null>(null);

  // --- WEB LINK IMAGE EXTRACTION & CUSTOM REQUIREMENT STATE ---
  const [webArticleUrl, setWebArticleUrl] = useState<string>('');
  const [customRequirementText, setCustomRequirementText] = useState<string>('');
  const [selectedQuickRequirement, setSelectedQuickRequirement] = useState<
    'all_frames' | 'circle_pip' | 'story_fb' | 'feed_vertical' | '2_photos' | '3_photos' | '4_photos'
  >('all_frames');
  const [isExtractingWeb, setIsExtractingWeb] = useState<boolean>(false);
  const [webExtractError, setWebExtractError] = useState<string | null>(null);
  const [extractedArticleInfo, setExtractedArticleInfo] = useState<{
    title: string;
    sourceUrl: string;
    siteName: string;
    imageCount: number;
  } | null>(null);
  const [recentWpArticles, setRecentWpArticles] = useState<QuickWpArticleOption[]>([]);
  const [loadingWpArticles, setLoadingWpArticles] = useState<boolean>(false);
  const [showMultiFrameGallery, setShowMultiFrameGallery] = useState<boolean>(true);
  // Offset xoay vòng thứ tự ảnh cho từng khung trong bảng ghép đa khung
  const [multiFrameOffsets, setMultiFrameOffsets] = useState<Record<string, number>>({});
  // Chế độ phân bổ ảnh từ Kho Tự Ghép vào 8 khung bài viết & 4 khung Story
  const [poolDistributionMode, setPoolDistributionMode] = useState<
    'diverse_8_frames' | 'hero_lock_random' | 'same_set'
  >('diverse_8_frames');
  // Tổ hợp chỉ số ảnh riêng cho từng khung (khi bấm Tự Ghép Ngẫu Nhiên Phong Phú 8 Khung hoặc Đảo riêng từng khung)
  const [multiFrameCustomIndices, setMultiFrameCustomIndices] = useState<Record<string, number[]>>(
    {}
  );
  // Các ảnh trong Kho Tự Ghép tạm thời bỏ tích (không đưa vào đảo ngẫu nhiên)
  const [excludedPoolIndices, setExcludedPoolIndices] = useState<number[]>([]);
  // Mục Đảo Tổ Hợp Ảnh Ngẫu Nhiên Để Chọn & Tự Ghép ngay trong Kho Tự Ghép
  const [showRandomComboPicker, setShowRandomComboPicker] = useState<boolean>(true);
  const [randomComboPacks, setRandomComboPacks] = useState<number[][]>([]);
  const [activeSelectedComboIdx, setActiveSelectedComboIdx] = useState<number | null>(null);
  const [exportingPresetId, setExportingPresetId] = useState<string | null>(null);

  // --- HÀNG CHỜ ẢNH TƯƠNG TỰ TỰ ĐỘNG TÌM (ƯU TIÊN PINTEREST.COM) ĐỂ CHỌN VÔ KHO TỰ GHÉP ---
  const [pendingSimilarImages, setPendingSimilarImages] = useState<
    { url: string; alt: string; source?: 'pinterest' | 'web' }[]
  >([]);
  const [rejectedSimilarUrls, setRejectedSimilarUrls] = useState<string[]>([]);
  const [isSearchingSimilar, setIsSearchingSimilar] = useState<boolean>(false);
  const [similarSearchQuery, setSimilarSearchQuery] = useState<string>('');
  const [detectedSimilarActors, setDetectedSimilarActors] = useState<string[]>([]);
  const [similarSearchNotice, setSimilarSearchNotice] = useState<string | null>(null);
  const [extractedRawUrls, setExtractedRawUrls] = useState<string[]>([]);
  const [extractedArticleBodyText, setExtractedArticleBodyText] = useState<string>('');

  // --- HÀNG 1: 10 MẪU KHUNG 3 ẢNH ĐA DẠNG CHO BÀI VIẾT (KHÔNG HÌNH TRÒN, KHÔNG 3 CỘT DỌC, ƯU TIÊN 3:4) ---
  const favStorageKey = `celeb24h_fav10_post_3photo_nocircle_v7_${currentUser?.id || currentUser?.name || 'default'}`;
  const [favoritePresetIds, setFavoritePresetIds] = useState<string[]>(() => {
    const defaultIds = AUTO_MULTI_FRAME_IDS.map((item) => item.presetId);
    try {
      const savedV7 = localStorage.getItem(favStorageKey);
      if (savedV7) {
        const parsed = JSON.parse(savedV7);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Chỉ giữ lại đúng các khung 3 ảnh không hình tròn và đảm bảo đủ 10 khung khác nhau
          const validUnique = Array.from(
            new Set(
              parsed.filter((id: string) => POST_3_PHOTO_PRESETS.some((p) => p.id === id))
            )
          );
          for (const fallbackId of defaultIds) {
            if (validUnique.length >= 10) break;
            if (!validUnique.includes(fallbackId)) validUnique.push(fallbackId);
          }
          if (validUnique.length === 10) return validUnique;
        }
      }
    } catch {
      // ignore storage errors
    }
    return defaultIds;
  });

  // --- HÀNG 2: 5 MẪU ẢNH STORY (MẶC ĐỊNH 9:16, KHÔNG HÌNH TRÒN) ---
  const storyStorageKey = `celeb24h_fav5_story_nocircle_v4_${currentUser?.id || currentUser?.name || 'default'}`;
  const [favoriteStoryPresetIds, setFavoriteStoryPresetIds] = useState<string[]>(() => {
    const defaultStoryIds = AUTO_STORY_FRAME_IDS.map((item) => item.presetId);
    try {
      const savedV4 = localStorage.getItem(storyStorageKey);
      if (savedV4) {
        const parsed = JSON.parse(savedV4);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter((id: string) =>
            STORY_NO_CIRCLE_PRESETS.some((p) => p.id === id)
          );
          if (valid.length === 5) return valid;
        }
      }
    } catch {
      // ignore storage errors
    }
    return defaultStoryIds;
  });

  const [showFavoriteManager, setShowFavoriteManager] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(favStorageKey, JSON.stringify(favoritePresetIds));
    } catch {
      // ignore storage errors
    }
  }, [favoritePresetIds, favStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(storyStorageKey, JSON.stringify(favoriteStoryPresetIds));
    } catch {
      // ignore storage errors
    }
  }, [favoriteStoryPresetIds, storyStorageKey]);

  // Hàm bật/tắt 1 mẫu khung 3 ảnh vào danh sách 10 mẫu bài viết hay dùng nhất
  const handleToggleFavoritePreset = useCallback((presetId: string) => {
    const targetPreset = POST_3_PHOTO_PRESETS.find((p) => p.id === presetId);
    if (!targetPreset) {
      setExportNotice('Hàng 1 hiện đang ưu tiên chỉ ghim các mẫu Khung 3 Ảnh!');
      setTimeout(() => setExportNotice(null), 2500);
      return;
    }
    setFavoritePresetIds((prev) => {
      if (prev.includes(presetId)) {
        if (prev.length <= 1) {
          setExportNotice('Cần giữ ít nhất 1 mẫu trong danh sách khung 3 ảnh!');
          setTimeout(() => setExportNotice(null), 2500);
          return prev;
        }
        setExportNotice(`Đã bỏ "${targetPreset.name}" khỏi bộ 10 khung 3 ảnh.`);
        setTimeout(() => setExportNotice(null), 2500);
        return prev.filter((id) => id !== presetId);
      } else {
        if (prev.length >= 10) {
          const next = [...prev.slice(0, 9), presetId];
          setExportNotice(
            `Đã ghim "${targetPreset.name}" vào vị trí #10 trong Hàng 1 (10 khung 3 ảnh)!`
          );
          setTimeout(() => setExportNotice(null), 3000);
          return next;
        }
        const next = [...prev, presetId];
        setExportNotice(
          `Đã thêm "${targetPreset.name}" vào Hàng 1 (${next.length}/10 khung 3 ảnh)!`
        );
        setTimeout(() => setExportNotice(null), 2500);
        return next;
      }
    });
  }, []);

  // Hàm đổi mẫu tại đúng 1 ô cụ thể (từ #1 đến #10) trong Hàng 1 (10 mẫu khung 3 ảnh)
  const handleReplaceFavoriteSlot = useCallback((slotIndex: number, newPresetId: string) => {
    setFavoritePresetIds((prev) => {
      const next = [...prev];
      const existingIdx = next.indexOf(newPresetId);
      if (existingIdx !== -1 && existingIdx !== slotIndex) {
        const temp = next[slotIndex];
        next[slotIndex] = newPresetId;
        next[existingIdx] = temp;
      } else {
        next[slotIndex] = newPresetId;
      }
      return next.slice(0, 10);
    });
  }, []);

  // Hàm đổi mẫu tại đúng 1 ô cụ thể (từ Story #1 đến Story #5) trong Hàng 2 (5 mẫu Story)
  const handleReplaceStorySlot = useCallback((slotIndex: number, newPresetId: string) => {
    setFavoriteStoryPresetIds((prev) => {
      const next = [...prev];
      const existingIdx = next.indexOf(newPresetId);
      if (existingIdx !== -1 && existingIdx !== slotIndex) {
        const temp = next[slotIndex];
        next[slotIndex] = newPresetId;
        next[existingIdx] = temp;
      } else {
        next[slotIndex] = newPresetId;
      }
      return next.slice(0, 5);
    });
  }, []);

  const handleResetDefaultFavorites = useCallback(() => {
    setFavoritePresetIds(AUTO_MULTI_FRAME_IDS.map((item) => item.presetId));
    setFavoriteStoryPresetIds(AUTO_STORY_FRAME_IDS.map((item) => item.presetId));
    setExportNotice('Đã khôi phục mặc định: Hàng 1 (10 khung 3 ảnh đa dạng 3:4) & Hàng 2 (5 mẫu Story 9:16)!');
    setTimeout(() => setExportNotice(null), 2500);
  }, []);

  // --- STUDIO STATE ---
  const [uploadedPhotos, setUploadedPhotos] = useState<string[]>(SAMPLE_STUDIO_IMAGES);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('3-right-hero-60-40');
  const [selectedRatioId, setSelectedRatioId] = useState<string>('3:4');
  const [categoryFilter, setCategoryFilter] = useState<string>('favorites');

  // Spacing & Styling (mặc định viền mảnh gọn đẹp)
  const [padding, setPadding] = useState<number>(3);
  const [gap, setGap] = useState<number>(3);
  const [borderRadius, setBorderRadius] = useState<number>(6);
  const [selectedBackground, setSelectedBackground] = useState<BackgroundPreset>(COLLAGE_BACKGROUNDS[0]);

  // Watermark & Copyright Embossed Logo
  const [showWatermark, setShowWatermark] = useState<boolean>(true);
  const [watermarkText, setWatermarkText] = useState<string>('© CELEB24H.COM');
  const [watermarkStyle, setWatermarkStyle] = useState<
    'embossed_logo' | 'glass_badge' | 'diagonal_stamp' | 'solid_banner'
  >('embossed_logo');
  const [watermarkPosition, setWatermarkPosition] = useState<
    'center' | 'bottom_right' | 'bottom_left' | 'bottom' | 'top' | 'top_right'
  >('center');
  const [watermarkOpacity, setWatermarkOpacity] = useState<number>(48);
  const [watermarkBgColor, setWatermarkBgColor] = useState<string>('#e11d48');
  const [watermarkTextColor, setWatermarkTextColor] = useState<string>('#FFFFFF');
  const [watermarkFontSize, setWatermarkFontSize] = useState<number>(30);

  // Nhãn Kêu Gọi Góc Cuối Ảnh Bên Phải ("Full Comments 👇")
  // Ảnh bài viết mặc định BẬT, ảnh Story 9:16 mặc định TẮT (người dùng vẫn có thể bật thủ công nếu muốn)
  const [showCornerCta, setShowCornerCta] = useState<boolean>(true);
  const [showStoryCornerCta, setShowStoryCornerCta] = useState<boolean>(false);
  const [cornerCtaText, setCornerCtaText] = useState<string>('Full Comments 👇');
  const [cornerCtaPosition, setCornerCtaPosition] = useState<
    'bottom_right' | 'bottom_center' | 'bottom_left'
  >('bottom_right');
  const [cornerCtaFontSize, setCornerCtaFontSize] = useState<number>(28);

  // --- PHẦN VIẾT CHỮ TIÊU ĐỀ 2 DÒNG (ĐEN + ĐỎ) Ở KHOẢNG TRẮNG PHÍA TRÊN CỦA MẪU STORY ---
  const [storyTopText, setStoryTopText] = useState<string>('CAUGHT KISSING!\nGUESS WHO?');
  const [storyTopRedText, setStoryTopRedText] = useState<string>('SWIPE UP FOR MORE');
  // Cho phép sửa riêng chữ từng khung Story nếu muốn (mặc định đồng bộ với storyTopText / storyTopRedText)
  const [perStoryCustomTopText, setPerStoryCustomTopText] = useState<Record<string, string>>({});
  const [perStoryCustomTopRedText, setPerStoryCustomTopRedText] = useState<Record<string, string>>(
    {}
  );
  // Màu nền & màu chữ phần tiêu đề phía trên Story (mặc định Nền Trắng · Dòng Đen + Dòng Đỏ như mẫu ảnh 2)
  const [storyTopTheme, setStoryTopTheme] = useState<
    'white_black_red' | 'white_black' | 'white_red' | 'black_white' | 'black_yellow'
  >('white_black_red');
  const [storyTopCustomTextColor, setStoryTopCustomTextColor] = useState<string | null>(null);
  const [storyTopCustomAccentColor, setStoryTopCustomAccentColor] = useState<string | null>(null);
  const [storyTopCustomBgColor, setStoryTopCustomBgColor] = useState<string | null>(null);
  const [storyTopFontScale, setStoryTopFontScale] = useState<number>(1);
  // Cho phép bật/tắt phần viết chữ phía trên trên từng khung Story ('on' | 'off')
  const [storyHeaderToggleMap, setStoryHeaderToggleMap] = useState<Record<string, 'on' | 'off'>>(
    {}
  );
  const storyTopMainInputRef = useRef<HTMLTextAreaElement | null>(null);

  // --- PHẦN VIẾT CHỮ TẠP CHÍ PHỦ ĐÁY ẢNH (MẪU 3 ẢNH BÀI VIẾT: SERIF TRẮNG + TÔ VÀNG + CHỈ VÀNG) ---
  const [editorialBottomTitle, setEditorialBottomTitle] = useState<string>('');
  const [editorialHighlightText, setEditorialHighlightText] = useState<string>('');
  const [editorialTitleFontScale, setEditorialTitleFontScale] = useState<number>(1);
  const [showEditorialBottomOverlay, setShowEditorialBottomOverlay] = useState<boolean>(true);

  // Per-slot photo assignments and transform states
  const [slotAssignments, setSlotAssignments] = useState<Record<number, string>>({
    0: SAMPLE_STUDIO_IMAGES[0],
    1: SAMPLE_STUDIO_IMAGES[1],
  });
  const [slotTransforms, setSlotTransforms] = useState<Record<number, SlotTransform>>({});
  const [activeSlotId, setActiveSlotId] = useState<number | null>(null);

  // Export / copy status
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [pendingSaveDialog, setPendingSaveDialog] = useState<PendingFallbackSaveData | null>(null);

  // --- PRE-COLLAGE IMAGE SHARPENING & BEAUTY ENHANCEMENT STATE ---
  const [autoEnhanceOnUpload, setAutoEnhanceOnUpload] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('celeb24h_auto_enhance_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [enhancePresetId, setEnhancePresetId] = useState<EnhancePresetId>(() => {
    try {
      const saved = localStorage.getItem('celeb24h_enhance_preset_v2') as EnhancePresetId | null;
      if (
        saved === 'natural_pro' ||
        saved === 'net_cang_hd' ||
        saved === 'studio_beauty' ||
        saved === 'rescue_blur' ||
        saved === 'original_sharp'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'natural_pro';
  });
  const [customEnhanceParams, setCustomEnhanceParams] = useState<EnhanceParams>(() =>
    getPresetParams('natural_pro')
  );
  // Maps enhanced dataUrl -> untouched original src (never double-sharpen, enables instant 1-click revert)
  const [enhancedOriginalsMap, setEnhancedOriginalsMap] = useState<Record<string, string>>({});
  const [isEnhancingBatch, setIsEnhancingBatch] = useState<boolean>(false);
  const [enhanceProgressLabel, setEnhanceProgressLabel] = useState<string>('');
  const [enhanceModalIndex, setEnhanceModalIndex] = useState<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('celeb24h_auto_enhance_v1', autoEnhanceOnUpload ? '1' : '0');
    } catch {
      // ignore
    }
  }, [autoEnhanceOnUpload]);

  useEffect(() => {
    if (enhancePresetId !== 'custom') {
      try {
        localStorage.setItem('celeb24h_enhance_preset_v2', enhancePresetId);
      } catch {
        // ignore
      }
      setCustomEnhanceParams(getPresetParams(enhancePresetId));
    }
  }, [enhancePresetId]);

  // Dragging state for photo pan + natural aspect tracking so hidden cropped parts pan seamlessly without leaving blank edges
  const [draggingSlot, setDraggingSlot] = useState<number | null>(null);
  const [photoNaturalSizes, setPhotoNaturalSizes] = useState<
    Record<string, { w: number; h: number }>
  >({});
  const slotPanDragRef = useRef<{
    slotId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    scale: number;
    slotWidth: number;
    slotHeight: number;
    maxPanX: number;
    maxPanY: number;
  } | null>(null);

  // --- DI CHUYỂN & THU PHÓNG KHUNG ẢNH TRÒN (PIP) TRÁNH CHE ẢNH NỀN ---
  // Lưu vị trí & kích thước vòng tròn cho từng khung trong Bộ Sưu Tập 2 Hàng (key: offsetKey)
  const [multiFrameCircleOverrides, setMultiFrameCircleOverrides] = useState<
    Record<string, CircleSlotOverride>
  >({});
  // Lưu vị trí căn chỉnh ảnh (pan/zoom/rotate) của từng mẫu trong B2 khi người dùng tinh chỉnh ở B3
  const [multiFrameSlotTransforms, setMultiFrameSlotTransforms] = useState<
    Record<string, Record<number, SlotTransform>>
  >({});
  const [activeGalleryOffsetKey, setActiveGalleryOffsetKey] = useState<string | null>(null);
  // Trạng thái xuất & tải hàng loạt toàn bộ các mẫu trong B2 cùng 1 lúc
  const [batchExportState, setBatchExportState] = useState<{
    scope: 'post' | 'story' | 'all';
    delivery: 'zip' | 'files';
    current: number;
    total: number;
  } | null>(null);
  // Lưu vị trí & kích thước vòng tròn trên Bàn Chỉnh Sửa Lớn (key: slot.id)
  const [mainCircleOverrides, setMainCircleOverrides] = useState<
    Record<number, CircleSlotOverride>
  >({});

  // Tự động đồng bộ lại vị trí ảnh (pan/zoom/rotate) từ Bàn Chỉnh Sửa Lớn về đúng mẫu thẻ trong B2
  useEffect(() => {
    if (!activeGalleryOffsetKey) return;
    if (!activeGalleryOffsetKey.endsWith(`-${selectedPresetId}`)) return;
    setMultiFrameSlotTransforms((prev) => {
      if (Object.keys(slotTransforms).length === 0) {
        if (!prev[activeGalleryOffsetKey]) return prev;
        const next = { ...prev };
        delete next[activeGalleryOffsetKey];
        return next;
      }
      return {
        ...prev,
        [activeGalleryOffsetKey]: { ...slotTransforms },
      };
    });
  }, [activeGalleryOffsetKey, selectedPresetId, slotTransforms]);
  // Chế độ kéo trên bàn chỉnh sửa lớn đối với ô tròn: 'move_circle' (di chuyển vị trí vòng tròn) hoặc 'pan_photo' (chỉnh tâm ảnh trong vòng tròn)
  const [circleDragMode, setCircleDragMode] = useState<'move_circle' | 'pan_photo'>('move_circle');
  const [activeCircleDragKey, setActiveCircleDragKey] = useState<string | null>(null);
  const circleDragRef = useRef<{
    targetType: 'gallery' | 'main';
    targetKey: string;
    slotId: number;
    startClientX: number;
    startClientY: number;
    startDx: number;
    startDy: number;
    sizeScale: number;
    containerWidth: number;
    containerHeight: number;
    moved: boolean;
  } | null>(null);
  const suppressNextCardClickRef = useRef<boolean>(false);

  // Modal create/edit task
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ImageTaskItem | null>(null);
  const [taskWebUrlInput, setTaskWebUrlInput] = useState<string>('');
  const [isExtractingForTask, setIsExtractingForTask] = useState<boolean>(false);
  const [taskForm, setTaskForm] = useState({
    title: '',
    pageName: '',
    assignedStaff: availableStaffNames[0] || currentUser.name,
    deadline: '',
    presetId: '3-right-hero-60-40',
    aspectRatio: '3:4',
    referenceNote: '',
    sampleImages: '' as string,
  });

  // Task filtering
  const [taskFilterStaff, setTaskFilterStaff] = useState<string>('ALL');
  const [taskFilterStatus, setTaskFilterStatus] = useState<string>('ALL');
  const [taskSearchQuery, setTaskSearchQuery] = useState<string>('');

  // Tải danh sách bài viết mới trên celeb24h.com để người dùng có thể chọn nhanh 1 chạm
  const fetchQuickWpPosts = useCallback(async () => {
    setLoadingWpArticles(true);
    try {
      const res = await fetch('/api/wp-publish');
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.posts)) {
        setRecentWpArticles(
          data.posts.slice(0, 15).map((p: any) => ({
            id: Number(p.id),
            title: String(p.title || ''),
            link: String(p.link || `https://celeb24h.com/${p.id}`),
            employeeCode: String(p.employeeCode || ''),
          }))
        );
      }
    } catch {
      // Ignore silent error
    } finally {
      setLoadingWpArticles(false);
    }
  }, []);

  useEffect(() => {
    fetchQuickWpPosts();
  }, [fetchQuickWpPosts]);

  // Selected preset object
  const activePreset: CollagePreset = useMemo(() => {
    return (
      COLLAGE_PRESETS.find((p) => p.id === selectedPresetId) ||
      COLLAGE_PRESETS[0]
    );
  }, [selectedPresetId]);

  // Selected ratio object
  const activeRatio: RatioOption = useMemo(() => {
    return (
      COLLAGE_RATIOS.find((r) => r.id === selectedRatioId) ||
      COLLAGE_RATIOS[0]
    );
  }, [selectedRatioId]);

  const isStoryFrameContext = (preset: CollagePreset, ratioId: string): boolean =>
    preset.id.startsWith('story-fb') || preset.recommendedRatio === '9:16' || ratioId === '9:16';

  const shouldRenderCornerCta = (preset: CollagePreset, ratioId: string): boolean =>
    isStoryFrameContext(preset, ratioId) ? showStoryCornerCta : showCornerCta;

  const isActiveStoryContext = isStoryFrameContext(activePreset, activeRatio.id);
  const activeShowCornerCta = isActiveStoryContext ? showStoryCornerCta : showCornerCta;
  const setActiveShowCornerCta = (checked: boolean) => {
    if (isActiveStoryContext) {
      setShowStoryCornerCta(checked);
    } else {
      setShowCornerCta(checked);
    }
  };

  // Sync slots when preset changes (Ưu tiên mặc định 3:4 cho ảnh bài viết, 9:16 cho ảnh Story)
  useEffect(() => {
    if (activePreset) {
      if (activePreset.id.startsWith('story-fb') || activePreset.recommendedRatio === '9:16') {
        setSelectedRatioId('9:16');
      } else {
        setSelectedRatioId('3:4');
      }
      setSlotAssignments((prev) => {
        const next: Record<number, string> = {};
        activePreset.slots.forEach((slot, idx) => {
          if (prev[slot.id]) {
            next[slot.id] = prev[slot.id];
          } else if (uploadedPhotos[idx]) {
            next[slot.id] = uploadedPhotos[idx];
          } else {
            next[slot.id] = uploadedPhotos[idx % Math.max(1, uploadedPhotos.length)] || '';
          }
        });
        return next;
      });
    }
  }, [selectedPresetId, activePreset]);

  // Phân tích yêu cầu tùy chỉnh bằng chữ (Natural Language Requirement Parser)
  const applyCustomRequirementToStudio = useCallback(
    (reqText: string, photosToUse: string[], articleTitle?: string) => {
      const lower = reqText.trim().toLowerCase();
      const count = photosToUse.length;

      let chosenPresetId = selectedPresetId;
      let chosenRatioId = selectedRatioId;

      // 1. Theo nút chọn nhanh hoặc từ khóa trong yêu cầu
      if (
        lower.includes('story') ||
        lower.includes('9:16') ||
        selectedQuickRequirement === 'story_fb'
      ) {
        chosenPresetId =
          lower.includes('báo') || lower.includes('tiêu đề') || lower.includes('viral')
            ? 'story-fb-headline-now-then'
            : 'story-fb-before-after-classic';
        chosenRatioId = '9:16';
      } else if (
        lower.includes('tạp chí') ||
        lower.includes('chữ') ||
        selectedQuickRequirement === 'circle_pip'
      ) {
        chosenPresetId = lower.includes('trên')
          ? '3-editorial-top-big-bottom-title'
          : '3-editorial-split-bottom-title';
        chosenRatioId = lower.includes('vuông') || lower.includes('1:1') ? '1:1' : '3:4';
      } else if (lower.includes('3 ảnh') || selectedQuickRequirement === '3_photos') {
        chosenPresetId =
          lower.includes('trái')
            ? '3-left-hero-60-40'
            : lower.includes('dưới') || lower.includes('banner')
            ? '3-asym-top-2-1-bottom'
            : '3-right-hero-60-40';
        chosenRatioId = '3:4';
      } else if (selectedQuickRequirement === 'feed_vertical') {
        chosenPresetId = '3-right-hero-60-40';
        chosenRatioId = '4:5';
      } else {
        // Ưu tiên mặc định khung 3 ảnh chuẩn 3:4 (không hình tròn)
        chosenPresetId = count >= 1 ? '3-right-hero-60-40' : '3-top-big';
        chosenRatioId = '3:4';
      }

      // 2. Kiểm tra tỷ lệ khung nếu người dùng ghi rõ trong yêu cầu
      if (lower.includes('1:1') || lower.includes('vuông')) chosenRatioId = '1:1';
      else if (lower.includes('4:5')) chosenRatioId = '4:5';
      else if (lower.includes('3:4')) chosenRatioId = '3:4';
      else if (lower.includes('9:16')) chosenRatioId = '9:16';
      else if (lower.includes('16:9') || lower.includes('ngang')) chosenRatioId = '16:9';

      // 3. Kiểm tra màu nền nếu người dùng yêu cầu
      if (lower.includes('nền đen') || lower.includes('viền đen')) {
        const darkBg = COLLAGE_BACKGROUNDS.find((b) => b.value === '#18181B');
        if (darkBg) setSelectedBackground(darkBg);
      } else if (lower.includes('nền trắng') || lower.includes('viền trắng')) {
        setSelectedBackground(COLLAGE_BACKGROUNDS[0]);
      } else if (lower.includes('nền hồng')) {
        const pinkBg = COLLAGE_BACKGROUNDS.find((b) => b.value === '#FEE2E2');
        if (pinkBg) setSelectedBackground(pinkBg);
      }

      // 4. Kiểm tra bo góc / không viền
      if (lower.includes('không viền') || lower.includes('sát nhau')) {
        setPadding(0);
        setGap(4);
      } else if (lower.includes('bo góc') || lower.includes('bo tròn')) {
        setBorderRadius(18);
      }

      // 5. Kiểm tra yêu cầu chữ / tiêu đề đóng dấu
      if (lower.includes('không chữ') || lower.includes('ẩn chữ') || lower.includes('tắt chữ')) {
        setShowWatermark(false);
      } else {
        const quoteMatch = reqText.match(/["“]([^"”]+)["”]/);
        if (quoteMatch && quoteMatch[1]) {
          setShowWatermark(true);
          setWatermarkText(quoteMatch[1].trim());
        } else if (lower.includes('lấy tiêu đề bài') && articleTitle) {
          setShowWatermark(true);
          setWatermarkText(articleTitle.slice(0, 48));
        }
      }

      setSelectedPresetId(chosenPresetId);
      setSelectedRatioId(chosenRatioId);

      // Gán ảnh vào các ô của preset đã chọn
      const targetPreset =
        COLLAGE_PRESETS.find((p) => p.id === chosenPresetId) || COLLAGE_PRESETS[0];
      const nextAssignments: Record<number, string> = {};
      targetPreset.slots.forEach((slot, idx) => {
        nextAssignments[slot.id] = photosToUse[idx % Math.max(1, photosToUse.length)] || '';
      });
      setSlotAssignments(nextAssignments);
      setSlotTransforms({});
    },
    [selectedPresetId, selectedRatioId, selectedQuickRequirement]
  );

  // Tự động hoặc chủ động tìm ảnh tương tự ngoài web đưa vào Hàng Chờ để người dùng chọn vô kho tự ghép
  const handleSearchSimilarImagesToQueue = async (options?: {
    titleOverride?: string;
    articleTextOverride?: string;
    sourceUrlOverride?: string;
    existingRawUrlsOverride?: string[];
    replaceQueue?: boolean;
    customQueryOverride?: string;
  }) => {
    const resolvedSourceUrl = (
      options?.sourceUrlOverride ??
      extractedArticleInfo?.sourceUrl ??
      webArticleUrl
    ).trim();
    const resolvedTitle = (
      options?.titleOverride ??
      extractedArticleInfo?.title ??
      ''
    ).trim();
    const resolvedBodyText = (
      options?.articleTextOverride ??
      extractedArticleBodyText ??
      ''
    ).trim();
    const explicitQueryStr = (
      options?.customQueryOverride !== undefined
        ? options.customQueryOverride
        : similarSearchQuery
    ).trim();
    if (options?.customQueryOverride !== undefined) {
      setSimilarSearchQuery(options.customQueryOverride);
    }

    if (!explicitQueryStr && !resolvedTitle && !resolvedSourceUrl) {
      setSimilarSearchNotice(
        'Vui lòng dán Link bài viết hoặc nhập Tên diễn viên để tìm ảnh tương tự vào hàng chờ!'
      );
      return;
    }

    setIsSearchingSimilar(true);
    setSimilarSearchNotice('⏳ Đang ưu tiên tìm ảnh trên Pinterest.com theo nhân vật vào hàng chờ...');
    try {
      const rawOrigUrls = options?.existingRawUrlsOverride ?? extractedRawUrls;
      const replaceQueue = options?.replaceQueue ?? false;

      const excludedList = [
        ...rawOrigUrls.map((u) => ({ url: u, isExternal: false })),
        ...uploadedPhotos
          .filter((u) => u.startsWith('http'))
          .map((u) => ({ url: u, isExternal: false })),
        ...(replaceQueue
          ? []
          : pendingSimilarImages.map((x) => ({ url: x.url, alt: x.alt, isExternal: true }))),
        ...rejectedSimilarUrls.map((u) => ({ url: u, isExternal: true })),
      ];

      const res = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search_external_images',
          forceExternalSearch: true,
          explicitQuery: explicitQueryStr || undefined,
          query: explicitQueryStr || resolvedTitle || resolvedSourceUrl,
          sourceUrl: resolvedSourceUrl || undefined,
          title: resolvedTitle,
          articleText: resolvedBodyText.slice(0, 12000),
          existingImages: excludedList,
          limit: 8,
        }),
      });
      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      const rawExtList = Array.isArray(data?.externalImages)
        ? data.externalImages
        : Array.isArray(data?.images)
        ? data.images.filter((im: any) => im.isExternal !== false)
        : [];

      if (Array.isArray(data?.detectedPeople) && data.detectedPeople.length > 0) {
        setDetectedSimilarActors(
          data.detectedPeople.map((p: any) => String(p).trim()).filter(Boolean)
        );
      } else if (data?.primaryPerson) {
        setDetectedSimilarActors([String(data.primaryPerson).trim()]);
      }

      if (res.ok && data?.ok && rawExtList.length > 0) {
        if (data.primaryPerson && !explicitQueryStr) {
          setSimilarSearchQuery(String(data.primaryPerson));
        }

        const existingKeySet = new Set(
          [
            ...rawOrigUrls,
            ...uploadedPhotos.filter((u) => u.startsWith('http')),
            ...(replaceQueue ? [] : pendingSimilarImages.map((p) => p.url)),
          ].map((u) => u.split('?')[0].toLowerCase())
        );

        const freshItems: { url: string; alt: string; source?: 'pinterest' | 'web' }[] = [];
        for (const item of rawExtList) {
          const url = String(item?.url || '').trim();
          if (!url) continue;
          const key = url.split('?')[0].toLowerCase();
          if (existingKeySet.has(key)) continue;
          existingKeySet.add(key);
          const isPin = item?.source === 'pinterest' || /pinimg\.com|pinterest\./i.test(url);
          freshItems.push({
            url,
            alt: String(item?.alt || data?.primaryPerson || resolvedTitle || 'Ảnh tương tự'),
            source: isPin ? 'pinterest' : 'web',
          });
        }

        if (freshItems.length > 0) {
          if (replaceQueue) {
            setRejectedSimilarUrls((prev) => [
              ...Array.from(new Set([...prev, ...pendingSimilarImages.map((p) => p.url)])),
            ]);
            setPendingSimilarImages(freshItems);
          } else {
            setPendingSimilarImages((prev) => [...prev, ...freshItems]);
          }
          const pinCount = freshItems.filter((it) => it.source === 'pinterest').length;
          const sourceLabel =
            pinCount === freshItems.length
              ? 'từ Pinterest.com'
              : pinCount > 0
              ? `(${pinCount} ảnh Pinterest.com)`
              : '';
          setSimilarSearchNotice(
            `✅ Đã tìm thấy ${freshItems.length} ảnh tương tự ${sourceLabel}${
              data.primaryPerson ? ` — ${data.primaryPerson}` : ''
            } vào hàng chờ! Bấm "+ Vô kho" để đưa vào kho tự ghép.`
          );
        } else {
          setSimilarSearchNotice(
            'Đã lọc trùng với các ảnh hiện có. Hãy bấm "🔄 Đổi loạt khác" hoặc nhập thêm từ khóa cụ thể hơn!'
          );
        }
      } else {
        setSimilarSearchNotice(
          'Không tìm thấy thêm ảnh tương tự mới. Bạn có thể nhập tên nhân vật vào ô tìm kiếm bên dưới rồi bấm Tìm!'
        );
      }
    } catch {
      setSimilarSearchNotice('Lỗi kết nối khi tìm ảnh tương tự. Vui lòng thử lại!');
    } finally {
      setIsSearchingSimilar(false);
    }
  };

  // Tự động làm nét HD & chỉnh màu tự nhiên cho các ảnh vừa chọn từ Hàng Chờ (Pinterest/Web) đưa vào Kho
  const autoEnhanceSelectedSimilarUrls = async (rawUrls: string[]) => {
    if (!autoEnhanceOnUpload || rawUrls.length === 0) return;
    const targetParams = getPresetParams(enhancePresetId, customEnhanceParams);
    setIsEnhancingBatch(true);
    let enhancedDone = 0;
    try {
      for (let i = 0; i < rawUrls.length; i++) {
        const rawUrl = rawUrls[i];
        if (!rawUrl || enhancedOriginalsMap[rawUrl]) continue;
        setEnhanceProgressLabel(`Đang làm nét HD ảnh #${i + 1}/${rawUrls.length}...`);
        try {
          const res = await enhanceImageSource(rawUrl, targetParams);
          enhancedDone++;
          setEnhancedOriginalsMap((prev) => ({
            ...prev,
            [res.enhancedDataUrl]: rawUrl,
          }));
          setUploadedPhotos((prev) =>
            prev.map((p) => (p === rawUrl ? res.enhancedDataUrl : p))
          );
          setSlotAssignments((oldSlots) => {
            let changed = false;
            const next = { ...oldSlots };
            Object.keys(next).forEach((k) => {
              const sk = Number(k);
              if (next[sk] === rawUrl) {
                next[sk] = res.enhancedDataUrl;
                changed = true;
              }
            });
            return changed ? next : oldSlots;
          });
        } catch {
          // Giữ ảnh gốc nếu trình duyệt không đọc được nguồn ngoài; bước xuất 2K vẫn tự làm nét per-slot
        }
      }
      if (enhancedDone > 0) {
        setExportNotice(
          `✨ Đã tự động làm nét căng HD & chỉnh màu tự nhiên cho ${enhancedDone} ảnh trong kho!`
        );
        setTimeout(() => setExportNotice(null), 3500);
      }
    } finally {
      setIsEnhancingBatch(false);
      setEnhanceProgressLabel('');
    }
  };

  // Chọn 1 ảnh từ Hàng Chờ Ảnh Tương Tự đưa vào Kho Ảnh Tự Ghép
  const handleSelectSimilarToPool = (
    item: { url: string; alt: string },
    putAtFront: boolean = false
  ) => {
    setUploadedPhotos((prev) => {
      const cleanedPrev = stripDefaultSamplePhotos(prev, enhancedOriginalsMap);
      const removedSamples = cleanedPrev.length < prev.length;
      const filtered = cleanedPrev.filter((p) => p !== item.url);
      const nextPool = putAtFront ? [item.url, ...filtered] : [...filtered, item.url];
      setSlotAssignments((oldSlots) => {
        const nextSlots = { ...oldSlots };
        if (putAtFront || removedSamples) {
          activePreset.slots.forEach((slot, idx) => {
            nextSlots[slot.id] = nextPool[idx % Math.max(1, nextPool.length)] || '';
          });
        } else {
          activePreset.slots.forEach((slot, idx) => {
            if (!nextSlots[slot.id] || isDefaultSamplePhoto(nextSlots[slot.id], enhancedOriginalsMap)) {
              nextSlots[slot.id] = nextPool[idx % Math.max(1, nextPool.length)] || '';
            }
          });
        }
        return nextSlots;
      });
      if (removedSamples) {
        setExcludedPoolIndices([]);
        setMultiFrameCustomIndices({});
      }
      return nextPool;
    });
    setPendingSimilarImages((prev) => prev.filter((x) => x.url !== item.url));
    setShowMultiFrameGallery(true);
    setExportNotice(
      putAtFront
        ? 'Đã đưa ảnh tương tự lên vị trí #1 và đang tự động làm nét HD...'
        : 'Đã thêm ảnh vào Kho Tự Ghép và đang tự động làm nét HD...'
    );
    setTimeout(() => setExportNotice(null), 3000);
    void autoEnhanceSelectedSimilarUrls([item.url]);
  };

  // Chọn toàn bộ ảnh trong Hàng Chờ đưa vào Kho Ảnh Tự Ghép
  const handleSelectAllSimilarToPool = () => {
    if (pendingSimilarImages.length === 0) return;
    const urlsToAdd = pendingSimilarImages.map((x) => x.url);
    setUploadedPhotos((prev) => {
      const cleanedPrev = stripDefaultSamplePhotos(prev, enhancedOriginalsMap);
      const removedSamples = cleanedPrev.length < prev.length;
      const existing = new Set(cleanedPrev);
      const combined = [...cleanedPrev, ...urlsToAdd.filter((u) => !existing.has(u))];
      setSlotAssignments((oldSlots) => {
        const nextSlots = { ...oldSlots };
        activePreset.slots.forEach((slot, idx) => {
          if (
            removedSamples ||
            !nextSlots[slot.id] ||
            isDefaultSamplePhoto(nextSlots[slot.id], enhancedOriginalsMap)
          ) {
            nextSlots[slot.id] = combined[idx % Math.max(1, combined.length)] || '';
          }
        });
        return nextSlots;
      });
      if (removedSamples) {
        setExcludedPoolIndices([]);
        setMultiFrameCustomIndices({});
      }
      return combined;
    });
    setPendingSimilarImages([]);
    setShowMultiFrameGallery(true);
    setExportNotice(
      `Đã đưa toàn bộ ${urlsToAdd.length} ảnh vào Kho Tự Ghép — đang tự động làm nét HD & chỉnh màu tự nhiên...`
    );
    setTimeout(() => setExportNotice(null), 3500);
    void autoEnhanceSelectedSimilarUrls(urlsToAdd);
  };

  // Hàm trích xuất toàn bộ ảnh từ Link Web, tự động ghép khung VÀ tự động tìm ảnh tương tự vào hàng chờ
  const handleExtractImagesFromWebLink = async (overrideUrl?: string) => {
    const targetUrl = (overrideUrl ?? webArticleUrl).trim();
    if (!targetUrl) {
      setWebExtractError('Vui lòng dán đường dẫn (link) bài viết web cần lấy ảnh!');
      return;
    }

    setIsExtractingWeb(true);
    setWebExtractError(null);
    try {
      const res = await fetch('/api/extract-web-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });
      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        throw new Error(
          'Máy chủ phản hồi quá thời gian hoặc đường dẫn chặn truy cập. Vui lòng thử lại!'
        );
      }
      if (!res.ok || !data?.ok || !Array.isArray(data.images) || data.images.length === 0) {
        throw new Error(data?.error || 'Không tìm thấy ảnh nào trong đường dẫn này!');
      }

      const extractedPhotosRaw: string[] = data.images.map(
        (img: ExtractedWebImageItem) => img.dataUrl || img.url
      );
      const rawUrls: string[] = data.images
        .map((img: ExtractedWebImageItem) => img.url)
        .filter(Boolean);

      let finalPhotos = extractedPhotosRaw;
      if (autoEnhanceOnUpload && extractedPhotosRaw.length > 0) {
        const activeParams = getPresetParams(enhancePresetId, customEnhanceParams);
        setIsEnhancingBatch(true);
        setEnhanceProgressLabel(`Đang làm nét 0/${extractedPhotosRaw.length}...`);
        try {
          const { enhancedList, newOriginals } = await runEnhanceOnPhotoList(
            extractedPhotosRaw,
            activeParams,
            {},
            (done, total) => {
              setEnhanceProgressLabel(`Đang làm nét ${done}/${total}...`);
            }
          );
          finalPhotos = enhancedList;
          if (Object.keys(newOriginals).length > 0) {
            setEnhancedOriginalsMap((prev) => ({ ...prev, ...newOriginals }));
          }
        } finally {
          setIsEnhancingBatch(false);
          setEnhanceProgressLabel('');
        }
      }

      setUploadedPhotos(finalPhotos);
      setExtractedRawUrls(rawUrls);
      setExtractedArticleBodyText(String(data.articleText || data.excerpt || ''));
      setSimilarSearchQuery('');
      setDetectedSimilarActors([]);
      setPendingSimilarImages([]);
      setRejectedSimilarUrls([]);
      setExtractedArticleInfo({
        title: data.title || 'Bài viết Web',
        sourceUrl: data.sourceUrl || targetUrl,
        siteName: data.siteName || 'Website',
        imageCount: finalPhotos.length,
      });
      if (data.title && String(data.title).trim()) {
        const cleanedT = String(data.title).trim();
        setStoryTopText(cleanedT);
        setEditorialBottomTitle(cleanedT);
        setEditorialHighlightText('');
        setPerStoryCustomTopText({});
      }
      setShowMultiFrameGallery(true);
      setMultiFrameOffsets({});

      // Tự động áp dụng yêu cầu khung ghép của người dùng
      applyCustomRequirementToStudio(customRequirementText, finalPhotos, data.title);

      setExportNotice(
        autoEnhanceOnUpload
          ? `Đã lấy ${finalPhotos.length} ảnh & tự động làm nét HD trước khi ghép!`
          : `Đã tự động lấy ${finalPhotos.length} ảnh từ bài "${(data.title || '').slice(0, 45)}..." vào Kho Tự Ghép & đang tìm thêm ảnh tương tự vào hàng chờ!`
      );
      setTimeout(() => setExportNotice(null), 5000);

      // Tự động tìm luôn ảnh tương tự ngoài web đưa vào Hàng Chờ để người dùng chọn thêm vào kho
      void handleSearchSimilarImagesToQueue({
        titleOverride: data.title || '',
        articleTextOverride: String(data.articleText || data.excerpt || ''),
        sourceUrlOverride: data.sourceUrl || targetUrl,
        existingRawUrlsOverride: rawUrls,
        replaceQueue: true,
        customQueryOverride: '',
      });
    } catch (err: any) {
      setWebExtractError(err?.message || 'Lỗi khi lấy ảnh từ link bài viết web');
    } finally {
      setIsExtractingWeb(false);
    }
  };

  // Tự động nhận Link bài viết vừa đẩy từ Tab Viết Bài Web chuyển sang (nếu có)
  useEffect(() => {
    try {
      const pendingUrl = localStorage.getItem('celeb24h_pending_collage_url');
      if (pendingUrl && pendingUrl.trim()) {
        localStorage.removeItem('celeb24h_pending_collage_url');
        const clean = pendingUrl.trim();
        setWebArticleUrl(clean);
        setActiveSubTab('studio');
        setStudioSectionFilter('all');
        void handleExtractImagesFromWebLink(clean);
      }
    } catch {
      // ignore storage errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Xoay vòng (Đảo) thứ tự ảnh từ kho vào khung chính
  const handleShuffleMainSlots = () => {
    if (uploadedPhotos.length === 0) return;
    setSlotAssignments((prev) => {
      const currentFirst = prev[0];
      const startIndex = Math.max(0, uploadedPhotos.indexOf(currentFirst)) + 1;
      const next: Record<number, string> = {};
      activePreset.slots.forEach((slot, idx) => {
        next[slot.id] = uploadedPhotos[(startIndex + idx) % uploadedPhotos.length];
      });
      return next;
    });
    setSlotTransforms({});
  };

  // Đảo trực tiếp vị trí ảnh của 2 ô bất kỳ cho nhau ngay trong khung đang chỉnh
  const handleSwapTwoSlots = (slotIdA: number, slotIdB: number) => {
    setSlotAssignments((prev) => {
      const photoA = prev[slotIdA] || '';
      const photoB = prev[slotIdB] || '';
      return {
        ...prev,
        [slotIdA]: photoB,
        [slotIdB]: photoA,
      };
    });
    setSlotTransforms((prev) => {
      const next = { ...prev };
      delete next[slotIdA];
      delete next[slotIdB];
      return next;
    });
  };

  // Xoay vòng vị trí các ảnh đang có trong khung với nhau (#1 -> #2 -> #3 -> #1)
  const handleRotateSlotsInFrame = () => {
    const slots = activePreset.slots;
    if (slots.length < 2) return;
    if (slots.length === 2) {
      handleSwapTwoSlots(slots[0].id, slots[1].id);
      return;
    }
    setSlotAssignments((prev) => {
      const next = { ...prev };
      const lastPhoto = prev[slots[slots.length - 1].id] || '';
      for (let i = slots.length - 1; i > 0; i--) {
        next[slots[i].id] = prev[slots[i - 1].id] || '';
      }
      next[slots[0].id] = lastPhoto;
      return next;
    });
    setSlotTransforms({});
  };

  // --- HELPER: LÀM NÉT QUANG HỌC & LÀM ĐẸP DANH SÁCH ẢNH (GIỮ NGUYÊN 100% ẢNH GỐC) ---
  const runEnhanceOnPhotoList = async (
    photosToProcess: string[],
    paramsToUse: EnhanceParams,
    existingOriginals: Record<string, string> = {},
    onProgress?: (done: number, total: number) => void
  ): Promise<{
    enhancedList: string[];
    newOriginals: Record<string, string>;
    urlReplacements: Record<string, string>;
    successCount: number;
    lastError?: string;
  }> => {
    const newOriginals: Record<string, string> = {};
    const urlReplacements: Record<string, string> = {};
    const enhancedList = [...photosToProcess];
    let successCount = 0;
    let lastError: string | undefined;

    for (let idx = 0; idx < photosToProcess.length; idx++) {
      const curUrl = photosToProcess[idx];
      if (!curUrl) continue;
      const origUrl = existingOriginals[curUrl] || curUrl;
      // Nhường main thread ngắn để UI mượt mà và cập nhật tiến độ
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      try {
        const res = await enhanceImageSource(origUrl, paramsToUse);
        enhancedList[idx] = res.enhancedDataUrl;
        newOriginals[res.enhancedDataUrl] = origUrl;
        urlReplacements[curUrl] = res.enhancedDataUrl;
        successCount++;
      } catch (err) {
        lastError =
          err instanceof Error
            ? err.message
            : 'Không thể xử lý làm nét ảnh này.';
      } finally {
        onProgress?.(idx + 1, photosToProcess.length);
      }
    }

    return { enhancedList, newOriginals, urlReplacements, successCount, lastError };
  };

  // Làm nét & Đẹp toàn bộ ảnh hiện có trong Kho / Ảnh nguồn (từ ảnh gốc để không bị nét chồng nét)
  const handleEnhanceAllUploadedPhotos = async (
    presetOverride?: EnhancePresetId,
    paramsOverride?: EnhanceParams
  ) => {
    if (uploadedPhotos.length === 0 || isEnhancingBatch) return;
    const targetPresetId = presetOverride || enhancePresetId;
    const targetParams = paramsOverride || getPresetParams(targetPresetId, customEnhanceParams);

    if (presetOverride) setEnhancePresetId(presetOverride);
    if (paramsOverride) setCustomEnhanceParams(paramsOverride);

    setIsEnhancingBatch(true);
    setEnhanceProgressLabel(`Đang chỉnh màu & nét 0/${uploadedPhotos.length}...`);
    setExportNotice(
      `Đang chỉnh màu đẹp tự nhiên & làm nét HD cho ${uploadedPhotos.length} ảnh (giữ nguyên 100% ảnh gốc)...`
    );
    try {
      const snapshotPhotos = [...uploadedPhotos];
      const { enhancedList, newOriginals, urlReplacements, successCount, lastError } =
        await runEnhanceOnPhotoList(
          snapshotPhotos,
          targetParams,
          enhancedOriginalsMap,
          (done, total) => {
            setEnhanceProgressLabel(`Đang chỉnh màu & nét ${done}/${total}...`);
          }
        );

      if (successCount > 0) {
        setEnhancedOriginalsMap((prev) => ({ ...prev, ...newOriginals }));
        setUploadedPhotos(enhancedList);
        setSlotAssignments((oldSlots) => {
          const next = { ...oldSlots };
          Object.keys(next).forEach((k) => {
            const slotKey = Number(k);
            const cur = next[slotKey];
            if (cur && urlReplacements[cur]) {
              next[slotKey] = urlReplacements[cur];
            }
          });
          return next;
        });
        setExportNotice(
          `Đã chỉnh màu đẹp tự nhiên & làm nét HD cho ${successCount}/${snapshotPhotos.length} ảnh (giữ nguyên 100% ảnh gốc)!`
        );
      } else {
        setExportNotice(
          lastError || 'Không thể xử lý làm nét cho các ảnh này (lỗi đọc dữ liệu ảnh).'
        );
      }
      setTimeout(() => setExportNotice(null), 4000);
    } finally {
      setIsEnhancingBatch(false);
      setEnhanceProgressLabel('');
    }
  };

  // Làm nét 1 ảnh riêng lẻ trong Ảnh nguồn
  const handleEnhanceSinglePhotoByIndex = async (
    photoIndex: number,
    presetOverride?: EnhancePresetId,
    paramsOverride?: EnhanceParams
  ) => {
    const curUrl = uploadedPhotos[photoIndex];
    if (!curUrl || isEnhancingBatch) return;
    const origUrl = enhancedOriginalsMap[curUrl] || curUrl;
    const targetPresetId = presetOverride || enhancePresetId;
    const targetParams = paramsOverride || getPresetParams(targetPresetId, customEnhanceParams);

    setIsEnhancingBatch(true);
    setEnhanceProgressLabel(`Đang làm nét #${photoIndex + 1}...`);
    try {
      const res = await enhanceImageSource(origUrl, targetParams);
      setEnhancedOriginalsMap((prev) => ({ ...prev, [res.enhancedDataUrl]: origUrl }));
      setUploadedPhotos((prev) =>
        prev.map((p, idx) => (idx === photoIndex ? res.enhancedDataUrl : p))
      );
      setSlotAssignments((oldSlots) => {
        const next = { ...oldSlots };
        Object.keys(next).forEach((k) => {
          const sk = Number(k);
          if (next[sk] === curUrl) next[sk] = res.enhancedDataUrl;
        });
        return next;
      });
      setExportNotice(`Đã làm nét căng ảnh #${photoIndex + 1} (${res.outputWidth}×${res.outputHeight})!`);
      setTimeout(() => setExportNotice(null), 3200);
    } catch (err) {
      setExportNotice(
        err instanceof Error
          ? err.message
          : `Không thể làm nét ảnh #${photoIndex + 1}.`
      );
      setTimeout(() => setExportNotice(null), 3500);
    } finally {
      setIsEnhancingBatch(false);
      setEnhanceProgressLabel('');
    }
  };

  // Khôi phục 1 ảnh về bản gốc
  const handleRevertSinglePhotoToOriginal = (photoIndex: number) => {
    const curUrl = uploadedPhotos[photoIndex];
    if (!curUrl) return;
    const origUrl = enhancedOriginalsMap[curUrl];
    if (!origUrl) return;
    setUploadedPhotos((prev) => prev.map((p, idx) => (idx === photoIndex ? origUrl : p)));
    setSlotAssignments((oldSlots) => {
      const next = { ...oldSlots };
      Object.keys(next).forEach((k) => {
        const sk = Number(k);
        if (next[sk] === curUrl) next[sk] = origUrl;
      });
      return next;
    });
    setExportNotice(`Đã khôi phục ảnh gốc #${photoIndex + 1}.`);
    setTimeout(() => setExportNotice(null), 2500);
  };

  // Khôi phục toàn bộ ảnh về bản gốc
  const handleRevertAllPhotosToOriginal = () => {
    if (uploadedPhotos.length === 0) return;
    const replacementMap: Record<string, string> = {};
    const revertedList = uploadedPhotos.map((p) => {
      const orig = enhancedOriginalsMap[p];
      if (orig) {
        replacementMap[p] = orig;
        return orig;
      }
      return p;
    });
    if (Object.keys(replacementMap).length === 0) return;
    setUploadedPhotos(revertedList);
    setSlotAssignments((oldSlots) => {
      const next = { ...oldSlots };
      Object.keys(next).forEach((k) => {
        const sk = Number(k);
        if (next[sk] && replacementMap[next[sk]]) {
          next[sk] = replacementMap[next[sk]];
        }
      });
      return next;
    });
    setExportNotice('Đã khôi phục toàn bộ về ảnh gốc ban đầu.');
    setTimeout(() => setExportNotice(null), 2500);
  };

  // Paste image directly from clipboard (Ctrl+V) anywhere in window
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            const reader = new FileReader();
            reader.onload = async (event) => {
              const rawResult = event.target?.result as string;
              if (!rawResult) return;
              let finalResult = rawResult;
              let pasteError: string | null = null;
              if (autoEnhanceOnUpload) {
                try {
                  const res = await enhanceImageSource(
                    rawResult,
                    getPresetParams(enhancePresetId, customEnhanceParams)
                  );
                  finalResult = res.enhancedDataUrl;
                  setEnhancedOriginalsMap((prev) => ({
                    ...prev,
                    [res.enhancedDataUrl]: rawResult,
                  }));
                } catch (err) {
                  pasteError = err instanceof Error ? err.message : null;
                }
              }
              setUploadedPhotos((prev) => {
                const cleanedPrev = stripDefaultSamplePhotos(prev, enhancedOriginalsMap);
                const removedSamples = cleanedPrev.length < prev.length;
                const nextPool = [finalResult, ...cleanedPrev];
                if (removedSamples) {
                  setExcludedPoolIndices([]);
                  setMultiFrameCustomIndices({});
                  setSlotAssignments(() => {
                    const nextSlots: Record<number, string> = {};
                    activePreset.slots.forEach((slot, idx) => {
                      nextSlots[slot.id] = nextPool[idx % Math.max(1, nextPool.length)] || '';
                    });
                    return nextSlots;
                  });
                } else if (activeSlotId !== null) {
                  setSlotAssignments((prevSlots) => ({ ...prevSlots, [activeSlotId]: finalResult }));
                }
                return nextPool;
              });
              setExportNotice(
                pasteError
                  ? `Đã dán ảnh gốc (${pasteError})`
                  : autoEnhanceOnUpload
                    ? 'Đã dán & tự động chỉnh màu tự nhiên, làm nét HD ảnh từ Clipboard!'
                    : 'Đã dán ảnh từ Clipboard thành công!'
              );
              setTimeout(() => setExportNotice(null), 3500);
            };
            reader.readAsDataURL(file);
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [activeSlotId, activePreset.slots, autoEnhanceOnUpload, enhancePresetId, customEnhanceParams, enhancedOriginalsMap]);

  // Tự động bỏ viền đỏ chọn ô (activeSlotId) khi bấm ra ngoài ô ảnh hoặc nhấn Esc
  useEffect(() => {
    if (activeSlotId === null) return;
    const handleOutsideMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) {
        setActiveSlotId(null);
        return;
      }
      if (
        target.closest('[data-collage-slot="true"]') ||
        target.closest('[data-keep-slot-selection="true"]')
      ) {
        return;
      }
      setActiveSlotId(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveSlotId(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeSlotId]);

  // File Upload handler (hỗ trợ cả thêm vào kho hoặc thay mới toàn bộ kho ảnh + tự làm nét HD trước khi ghép)
  const handleFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    mode: 'append' | 'replace' = 'append'
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const rawPhotos: string[] = [];
    let loaded = 0;
    const totalFiles = files.length;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = async (event) => {
        const result = event.target?.result as string;
        if (result) rawPhotos.push(result);
        loaded++;
        if (loaded === totalFiles) {
          let finalPhotos = rawPhotos;
          if (autoEnhanceOnUpload && rawPhotos.length > 0) {
            setIsEnhancingBatch(true);
            setEnhanceProgressLabel(`Đang làm nét 0/${rawPhotos.length}...`);
            setExportNotice(`Đang tự động làm nét HD & tối ưu ${rawPhotos.length} ảnh trước khi ghép...`);
            try {
              const activeParams = getPresetParams(enhancePresetId, customEnhanceParams);
              const { enhancedList, newOriginals } = await runEnhanceOnPhotoList(
                rawPhotos,
                activeParams,
                {},
                (done, total) => {
                  setEnhanceProgressLabel(`Đang làm nét ${done}/${total}...`);
                }
              );
              finalPhotos = enhancedList;
              if (Object.keys(newOriginals).length > 0) {
                setEnhancedOriginalsMap((prev) => ({ ...prev, ...newOriginals }));
              }
            } finally {
              setIsEnhancingBatch(false);
              setEnhanceProgressLabel('');
            }
          }

          setUploadedPhotos((prev) => {
            const keptExisting =
              mode === 'replace' ? [] : stripDefaultSamplePhotos(prev, enhancedOriginalsMap);
            const removedSamples = mode !== 'replace' && keptExisting.length < prev.length;
            const combined = [...finalPhotos, ...keptExisting];
            setSlotAssignments((oldSlots) => {
              const next = removedSamples || mode === 'replace' ? {} : { ...oldSlots };
              activePreset.slots.forEach((slot, idx) => {
                if (finalPhotos[idx]) {
                  next[slot.id] = finalPhotos[idx];
                } else if (
                  mode === 'replace' ||
                  removedSamples ||
                  !next[slot.id] ||
                  isDefaultSamplePhoto(next[slot.id], enhancedOriginalsMap)
                ) {
                  next[slot.id] = combined[idx % Math.max(1, combined.length)] || '';
                }
              });
              return next;
            });
            if (removedSamples || mode === 'replace') {
              setExcludedPoolIndices([]);
              setMultiFrameCustomIndices({});
            }
            return combined;
          });
          setShowMultiFrameGallery(true);
          setMultiFrameOffsets({});
          setExportNotice(
            autoEnhanceOnUpload
              ? `Đã tải & tự động chỉnh màu tự nhiên, làm nét HD ${finalPhotos.length} ảnh (đã tự bỏ ảnh mẫu mặc định)!`
              : mode === 'replace'
              ? `Đã thay mới Kho Tự Ghép bằng ${finalPhotos.length} ảnh tải lên từ máy!`
              : `Đã tải ${finalPhotos.length} ảnh mới vào Kho Tự Ghép!`
          );
          setTimeout(() => setExportNotice(null), 3500);
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  // Helper for slot transform
  const getSlotTransform = (slotId: number): SlotTransform => {
    return (
      slotTransforms[slotId] || {
        scale: 1,
        panX: 0,
        panY: 0,
        rotate: 0,
      }
    );
  };

  const updateSlotTransform = (slotId: number, partial: Partial<SlotTransform>) => {
    setSlotTransforms((prev) => ({
      ...prev,
      [slotId]: {
        ...getSlotTransform(slotId),
        ...partial,
      },
    }));
  };

  // Tính toán tọa độ & kích thước thực tế của từng ô (đặc biệt hỗ trợ di chuyển & thu phóng ô ảnh tròn khỏi che ảnh nền)
  const getEffectiveSlotBounds = useCallback(
    (
      slot: CollageSlot,
      ratioAspect: number,
      override?: CircleSlotOverride
    ): { x: number; y: number; width: number; height: number } => {
      if (slot.shape !== 'circle') {
        return {
          x: slot.x,
          y: slot.y,
          width: slot.width,
          height: slot.height,
        };
      }
      const scale = override?.sizeScale ?? 1;
      const dx = override?.dx ?? 0;
      const dy = override?.dy ?? 0;

      // Chuẩn hóa chiều cao theo tỷ lệ khung để vòng tròn luôn tròn đều cả ở 3:4, 9:16 và 1:1
      const safeAspect = ratioAspect > 0 ? ratioAspect : 0.75;
      const baseW = slot.width;
      const baseH = slot.width * safeAspect;

      const origCenterX = slot.x + slot.width / 2;
      const origCenterY = slot.y + slot.height / 2;

      const width = Math.max(14, Math.min(85, baseW * scale));
      const height = Math.max(10, Math.min(85, baseH * scale));

      const rawX = origCenterX - width / 2 + dx;
      const rawY = origCenterY - height / 2 + dy;

      const x = Math.max(1, Math.min(99 - width, rawX));
      const y = Math.max(1, Math.min(99 - height, rawY));

      return { x, y, width, height };
    },
    []
  );

  // Tính toán nhanh dx, dy để nhảy vòng tròn tới các góc tránh che mặt nhân vật
  const computeSnapCircleOverride = useCallback(
    (
      slot: CollageSlot,
      ratioAspect: number,
      snapPos: CircleQuickSnapPos,
      currentScale = 1
    ): CircleSlotOverride => {
      const safeAspect = ratioAspect > 0 ? ratioAspect : 0.75;
      const width = Math.max(14, Math.min(85, slot.width * currentScale));
      const height = Math.max(10, Math.min(85, slot.width * safeAspect * currentScale));
      const origCenterX = slot.x + slot.width / 2;
      const origCenterY = slot.y + slot.height / 2;

      let targetX = slot.x;
      let targetY = slot.y;
      const margin = 3;

      if (snapPos === 'top_left') {
        targetX = margin;
        targetY = margin;
      } else if (snapPos === 'top_right') {
        targetX = 100 - width - margin;
        targetY = margin;
      } else if (snapPos === 'bottom_left') {
        targetX = margin;
        targetY = 96 - height;
      } else if (snapPos === 'bottom_right') {
        targetX = 100 - width - margin;
        targetY = 90 - height; // Chừa chỗ cho nhãn Full Comments 👇 ở góc dưới phải
      } else if (snapPos === 'bottom_center') {
        targetX = 50 - width / 2;
        targetY = 95 - height;
      } else if (snapPos === 'center') {
        targetX = 50 - width / 2;
        targetY = 50 - height / 2;
      }

      const targetCenterX = targetX + width / 2;
      const targetCenterY = targetY + height / 2;

      return {
        dx: targetCenterX - origCenterX,
        dy: targetCenterY - origCenterY,
        sizeScale: currentScale,
      };
    },
    []
  );

  // Lắng nghe kéo chuột toàn cục để di chuyển vòng tròn mượt mà trong cả ô nhỏ lẫn khung lớn
  useEffect(() => {
    const handleWindowMouseMove = (ev: MouseEvent) => {
      const drag = circleDragRef.current;
      if (!drag) return;

      const deltaPxX = ev.clientX - drag.startClientX;
      const deltaPxY = ev.clientY - drag.startClientY;
      if (Math.abs(deltaPxX) > 2 || Math.abs(deltaPxY) > 2) {
        drag.moved = true;
      }

      const deltaPercentX = (deltaPxX / Math.max(1, drag.containerWidth)) * 100;
      const deltaPercentY = (deltaPxY / Math.max(1, drag.containerHeight)) * 100;

      const nextOverride: CircleSlotOverride = {
        dx: drag.startDx + deltaPercentX,
        dy: drag.startDy + deltaPercentY,
        sizeScale: drag.sizeScale,
      };

      if (drag.targetType === 'gallery') {
        setMultiFrameCircleOverrides((prev) => ({
          ...prev,
          [drag.targetKey]: nextOverride,
        }));
      } else {
        setMainCircleOverrides((prev) => ({
          ...prev,
          [drag.slotId]: nextOverride,
        }));
      }
    };

    const handleWindowMouseUp = () => {
      if (circleDragRef.current) {
        if (circleDragRef.current.moved) {
          suppressNextCardClickRef.current = true;
          setTimeout(() => {
            suppressNextCardClickRef.current = false;
          }, 120);
        }
        circleDragRef.current = null;
        setActiveCircleDragKey(null);
      }
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, []);

  // Lắng nghe kéo chuột/cảm ứng toàn cục để kéo ảnh lên/xuống/trái/phải mượt mà ngay cả ở khung hẹp (như Before/After)
  useEffect(() => {
    const applySlotPanMove = (clientX: number, clientY: number) => {
      const drag = slotPanDragRef.current;
      if (!drag) return;
      const dx = clientX - drag.startClientX;
      const dy = clientY - drag.startClientY;
      const deltaPanX = (dx / Math.max(20, drag.slotWidth * drag.scale)) * 100;
      const deltaPanY = (dy / Math.max(20, drag.slotHeight * drag.scale)) * 100;
      const nextPanX = Math.max(-drag.maxPanX, Math.min(drag.maxPanX, drag.startPanX + deltaPanX));
      const nextPanY = Math.max(-drag.maxPanY, Math.min(drag.maxPanY, drag.startPanY + deltaPanY));

      setSlotTransforms((prev) => ({
        ...prev,
        [drag.slotId]: {
          ...(prev[drag.slotId] || { scale: 1, panX: 0, panY: 0, rotate: 0 }),
          panX: nextPanX,
          panY: nextPanY,
        },
      }));
    };

    const handlePanMouseMove = (ev: MouseEvent) => {
      if (!slotPanDragRef.current) return;
      applySlotPanMove(ev.clientX, ev.clientY);
    };

    const handlePanTouchMove = (ev: TouchEvent) => {
      if (!slotPanDragRef.current || ev.touches.length === 0) return;
      ev.preventDefault();
      applySlotPanMove(ev.touches[0].clientX, ev.touches[0].clientY);
    };

    const handlePanEnd = () => {
      if (slotPanDragRef.current) {
        slotPanDragRef.current = null;
        setDraggingSlot(null);
      }
    };

    window.addEventListener('mousemove', handlePanMouseMove);
    window.addEventListener('mouseup', handlePanEnd);
    window.addEventListener('touchmove', handlePanTouchMove, { passive: false });
    window.addEventListener('touchend', handlePanEnd);
    return () => {
      window.removeEventListener('mousemove', handlePanMouseMove);
      window.removeEventListener('mouseup', handlePanEnd);
      window.removeEventListener('touchmove', handlePanTouchMove);
      window.removeEventListener('touchend', handlePanEnd);
    };
  }, []);

  const getSlotCoverMetrics = useCallback(
    (slot: CollageSlot, photoUrl: string | undefined, scale = 1, rotate = 0) => {
      const ratioAspect = activeRatio.exportWidth / Math.max(1, activeRatio.exportHeight);
      const eff = getEffectiveSlotBounds(
        slot,
        ratioAspect,
        slot.shape === 'circle' ? mainCircleOverrides[slot.id] : undefined
      );
      const slotAspect = (eff.width / Math.max(0.01, eff.height)) * ratioAspect;
      const nat = photoUrl ? photoNaturalSizes[photoUrl] : undefined;

      let coverWPercent = 100;
      let coverHPercent = 100;
      if (nat && nat.w > 0 && nat.h > 0) {
        const imgAspect = nat.w / nat.h;
        if (imgAspect > slotAspect) {
          coverWPercent = (imgAspect / slotAspect) * 100;
        } else {
          coverHPercent = (slotAspect / imgAspect) * 100;
        }
      }

      const safeScale = Math.max(1, scale || 1);
      const isQuarterRotated = Math.abs(rotate % 180) === 90;
      let maxPanX = nat ? Math.max(0, (coverWPercent / 100 - 1 / safeScale) * 50) : 120;
      let maxPanY = nat ? Math.max(0, (coverHPercent / 100 - 1 / safeScale) * 50) : 120;
      if (isQuarterRotated) {
        const m = Math.max(maxPanX, maxPanY, 80);
        maxPanX = m;
        maxPanY = m;
      }

      return {
        hasNaturalSize: Boolean(nat && nat.w > 0 && nat.h > 0),
        coverWPercent,
        coverHPercent,
        maxPanX,
        maxPanY,
      };
    },
    [activeRatio, getEffectiveSlotBounds, mainCircleOverrides, photoNaturalSizes]
  );

  const handleStartGalleryCircleDrag = (
    e: React.MouseEvent<HTMLDivElement>,
    offsetKey: string,
    slotId: number
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const containerEl = e.currentTarget.parentElement;
    if (!containerEl) return;
    const rect = containerEl.getBoundingClientRect();
    const current = multiFrameCircleOverrides[offsetKey] || { dx: 0, dy: 0, sizeScale: 1 };
    circleDragRef.current = {
      targetType: 'gallery',
      targetKey: offsetKey,
      slotId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startDx: current.dx,
      startDy: current.dy,
      sizeScale: current.sizeScale,
      containerWidth: rect.width,
      containerHeight: rect.height,
      moved: false,
    };
    setActiveCircleDragKey(offsetKey);
  };

  const handleStartMainCircleDrag = (
    e: React.MouseEvent<HTMLDivElement>,
    slotId: number
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const containerEl = e.currentTarget.parentElement;
    if (!containerEl) return;
    const rect = containerEl.getBoundingClientRect();
    const current = mainCircleOverrides[slotId] || { dx: 0, dy: 0, sizeScale: 1 };
    circleDragRef.current = {
      targetType: 'main',
      targetKey: `main-${slotId}`,
      slotId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startDx: current.dx,
      startDy: current.dy,
      sizeScale: current.sizeScale,
      containerWidth: rect.width,
      containerHeight: rect.height,
      moved: false,
    };
    setActiveCircleDragKey(`main-${slotId}`);
  };

  // Áp dụng vị trí nhanh cho tất cả các khung có ảnh tròn trong Bộ Sưu Tập 2 Hàng
  const handleApplyGlobalCircleSnap = (snapPos: CircleQuickSnapPos | 'reset' | 'smaller' | 'larger') => {
    setMultiFrameCircleOverrides((prev) => {
      const next: Record<string, CircleSlotOverride> = { ...prev };
      const applyToList = (
        list: { preset: CollagePreset; ratio: RatioOption }[],
        prefix: 'post' | 'story'
      ) => {
        list.forEach((item, idx) => {
          const circleSlot = item.preset.slots.find((s) => s.shape === 'circle');
          if (!circleSlot) return;
          const key = `${prefix}-${idx}-${item.preset.id}`;
          const cur = prev[key] || { dx: 0, dy: 0, sizeScale: 1 };
          if (snapPos === 'reset') {
            delete next[key];
          } else if (snapPos === 'smaller') {
            next[key] = { ...cur, sizeScale: Math.max(0.55, Number((cur.sizeScale - 0.1).toFixed(2))) };
          } else if (snapPos === 'larger') {
            next[key] = { ...cur, sizeScale: Math.min(1.35, Number((cur.sizeScale + 0.1).toFixed(2))) };
          } else {
            next[key] = computeSnapCircleOverride(
              circleSlot,
              item.ratio.exportWidth / item.ratio.exportHeight,
              snapPos,
              cur.sizeScale
            );
          }
        });
      };
      applyToList(multiFrameVariations, 'post');
      applyToList(storyFrameVariations, 'story');
      return next;
    });

    // Đồng bộ luôn với khung chính nếu đang chọn mẫu có ảnh tròn
    const mainCircleSlot = activePreset.slots.find((s) => s.shape === 'circle');
    if (mainCircleSlot) {
      setMainCircleOverrides((prev) => {
        const cur = prev[mainCircleSlot.id] || { dx: 0, dy: 0, sizeScale: 1 };
        if (snapPos === 'reset') {
          const copy = { ...prev };
          delete copy[mainCircleSlot.id];
          return copy;
        }
        if (snapPos === 'smaller') {
          return {
            ...prev,
            [mainCircleSlot.id]: {
              ...cur,
              sizeScale: Math.max(0.55, Number((cur.sizeScale - 0.1).toFixed(2))),
            },
          };
        }
        if (snapPos === 'larger') {
          return {
            ...prev,
            [mainCircleSlot.id]: {
              ...cur,
              sizeScale: Math.min(1.35, Number((cur.sizeScale + 0.1).toFixed(2))),
            },
          };
        }
        return {
          ...prev,
          [mainCircleSlot.id]: computeSnapCircleOverride(
            mainCircleSlot,
            activeRatio.exportWidth / activeRatio.exportHeight,
            snapPos,
            cur.sizeScale
          ),
        };
      });
    }
  };

  // Filtered preset list by category (chỉ khung 3 ảnh không hình tròn + Story FB không hình tròn)
  const filteredPresets = useMemo(() => {
    if (categoryFilter === 'favorites') {
      return favoritePresetIds
        .map((id) => POST_3_PHOTO_PRESETS.find((p) => p.id === id))
        .filter((p): p is CollagePreset => Boolean(p));
    }
    if (categoryFilter === 'story') return STORY_NO_CIRCLE_PRESETS;
    if (categoryFilter === '3-photo') return POST_3_PHOTO_PRESETS;
    return POST_3_PHOTO_PRESETS;
  }, [categoryFilter, favoritePresetIds]);

  // HÀNG 1: Danh sách 10 mẫu khung 3 ảnh đa dạng cho bài viết (KHÔNG hình tròn, mặc định 3:4)
  const multiFrameVariations = useMemo(() => {
    const ratio34 = COLLAGE_RATIOS.find((r) => r.id === '3:4') || COLLAGE_RATIOS[3];
    const ratio45 = COLLAGE_RATIOS.find((r) => r.id === '4:5') || COLLAGE_RATIOS[1];

    const fallback3Photo = POST_3_PHOTO_PRESETS[0] || COLLAGE_PRESETS[0];
    let baseList = favoritePresetIds
      .map((presetId) => POST_3_PHOTO_PRESETS.find((p) => p.id === presetId))
      .filter((p): p is CollagePreset => Boolean(p))
      .slice(0, 10)
      .map((preset, idx) => {
        const defaultMeta = AUTO_MULTI_FRAME_IDS.find((m) => m.presetId === preset.id);
        return {
          slotIdx: idx,
          presetId: preset.id,
          ratioId: '3:4',
          badge: defaultMeta?.badge || preset.name,
          preset,
          ratio: ratio34,
        };
      });

    if (baseList.length === 0) {
      baseList = POST_3_PHOTO_PRESETS.slice(0, 10).map((preset, idx) => ({
        slotIdx: idx,
        presetId: preset.id,
        ratioId: '3:4',
        badge: preset.name,
        preset: preset || fallback3Photo,
        ratio: ratio34,
      }));
    }

    if (selectedQuickRequirement === 'circle_pip') {
      const editorial3Presets = POST_3_PHOTO_PRESETS.filter((p) => Boolean(p.bottomOverlay?.enabled));
      const list = editorial3Presets.length > 0 ? editorial3Presets : POST_3_PHOTO_PRESETS.slice(0, 10);
      baseList = list.map((preset, idx) => ({
        slotIdx: idx,
        presetId: preset.id,
        ratioId: '3:4',
        badge: preset.name,
        preset,
        ratio: ratio34,
      }));
    } else if (selectedQuickRequirement === '3_photos') {
      baseList = POST_3_PHOTO_PRESETS.slice(0, 10).map((preset, idx) => ({
        slotIdx: idx,
        presetId: preset.id,
        ratioId: '3:4',
        badge: preset.name,
        preset,
        ratio: ratio34,
      }));
    } else if (selectedQuickRequirement === 'feed_vertical') {
      baseList = baseList.map((item) => ({
        ...item,
        ratioId: '4:5',
        ratio: ratio45,
      }));
    }

    return baseList;
  }, [selectedQuickRequirement, favoritePresetIds]);

  // HÀNG 2: Danh sách 5 mẫu ảnh Story (Kích thước mặc định: 9:16)
  const storyFrameVariations = useMemo(() => {
    const ratio916 = COLLAGE_RATIOS.find((r) => r.id === '9:16') || COLLAGE_RATIOS[2];
    return favoriteStoryPresetIds.slice(0, 5).map((presetId, idx) => {
      const preset =
        COLLAGE_PRESETS.find((p) => p.id === presetId) ||
        COLLAGE_PRESETS.find((p) => p.id.startsWith('story-fb')) ||
        COLLAGE_PRESETS[0];
      const defaultMeta = AUTO_STORY_FRAME_IDS.find((m) => m.presetId === preset.id);
      return {
        slotIdx: idx,
        presetId: preset.id,
        ratioId: '9:16',
        badge: defaultMeta?.badge || preset.name,
        preset,
        ratio: ratio916,
      };
    });
  }, [favoriteStoryPresetIds]);

  // Danh sách chỉ số ảnh đang được bật chọn trong Kho Tự Ghép
  const activePoolPhotoIndices = useMemo(() => {
    const total = uploadedPhotos.length;
    if (total === 0) return [];
    const excludedSet = new Set(excludedPoolIndices);
    const filtered = Array.from({ length: total }, (_, i) => i).filter((i) => !excludedSet.has(i));
    return filtered.length > 0 ? filtered : Array.from({ length: total }, (_, i) => i);
  }, [uploadedPhotos.length, excludedPoolIndices]);

  // Hàm rút ngẫu nhiên k chỉ số ảnh không trùng nhau từ Kho Tự Ghép
  const pickRandomDistinctIndices = useCallback(
    (countNeeded: number, lockFirstIndex?: number, avoidFirstSet?: Set<number>): number[] => {
      const pool = activePoolPhotoIndices;
      if (pool.length === 0) return [0];
      const result: number[] = [];

      if (typeof lockFirstIndex === 'number' && lockFirstIndex >= 0 && lockFirstIndex < uploadedPhotos.length) {
        result.push(lockFirstIndex);
      }

      const candidates = pool.filter((idx) => !result.includes(idx));
      // Shuffle candidates using Fisher-Yates
      const shuffled = [...candidates];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = tmp;
      }

      // Ưu tiên ảnh đầu chưa bị trùng với khung trước đó để 8 khung phong phú nhất
      if (result.length === 0 && avoidFirstSet && shuffled.length > 1) {
        const nonUsedPos = shuffled.findIndex((idx) => !avoidFirstSet.has(idx));
        if (nonUsedPos > 0) {
          const picked = shuffled[nonUsedPos];
          shuffled.splice(nonUsedPos, 1);
          shuffled.unshift(picked);
        }
      }

      for (const idx of shuffled) {
        if (result.length >= countNeeded) break;
        result.push(idx);
      }

      while (result.length < countNeeded) {
        result.push(pool[result.length % pool.length]);
      }

      return result;
    },
    [activePoolPhotoIndices, uploadedPhotos.length]
  );

  // Tự động sinh 8 Bộ Tổ Hợp Ảnh Ngẫu Nhiên (Combo #1 -> #8) mỗi khi Kho Tự Ghép thay đổi
  const generateFreshRandomComboPacks = useCallback(
    (keepHeroFirst = false, autoApplyTo8Frames = false) => {
      const pool = activePoolPhotoIndices;
      if (pool.length === 0) {
        setRandomComboPacks([]);
        return;
      }
      const usedFirstSet = new Set<number>();
      const packs: number[][] = [];
      for (let i = 0; i < 8; i++) {
        if (usedFirstSet.size >= pool.length) usedFirstSet.clear();
        const combo = pickRandomDistinctIndices(
          Math.min(4, Math.max(2, pool.length)),
          keepHeroFirst ? pool[0] : undefined,
          usedFirstSet
        );
        usedFirstSet.add(combo[0]);
        packs.push(combo);
      }
      setRandomComboPacks(packs);
      setActiveSelectedComboIdx(null);

      if (autoApplyTo8Frames) {
        const nextCustom: Record<string, number[]> = {};
        multiFrameVariations.forEach((v, idx) => {
          const key = `post-${idx}-${v.preset.id}`;
          nextCustom[key] = packs[idx % packs.length];
        });
        storyFrameVariations.forEach((v, idx) => {
          const key = `story-${idx}-${v.preset.id}`;
          nextCustom[key] = pickRandomDistinctIndices(
            Math.max(2, v.preset.slots.length),
            keepHeroFirst ? pool[0] : undefined
          );
        });
        setMultiFrameCustomIndices(nextCustom);
        setMultiFrameOffsets({});
      }
    },
    [activePoolPhotoIndices, multiFrameVariations, storyFrameVariations, pickRandomDistinctIndices]
  );

  // Khi số lượng ảnh trong Kho Tự Ghép thay đổi, tự động tạo mới 8 Bộ Tổ Hợp Ngẫu Nhiên
  useEffect(() => {
    setExcludedPoolIndices((prev) => prev.filter((i) => i < uploadedPhotos.length));
    if (uploadedPhotos.length > 0) {
      generateFreshRandomComboPacks(
        poolDistributionMode === 'hero_lock_random',
        poolDistributionMode !== 'same_set' && uploadedPhotos.length >= 3
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadedPhotos.length]);

  // Đảo ngẫu nhiên phong phú toàn bộ 8 khung bài viết & 4 khung Story (mỗi khung 1 bộ ảnh khác nhau từ kho)
  const handleRandomizeAll8FramesRichly = useCallback(
    (modeOverride?: 'diverse_8_frames' | 'hero_lock_random' | 'same_set') => {
      const targetMode = modeOverride || poolDistributionMode;
      if (modeOverride) setPoolDistributionMode(modeOverride);

      if (targetMode === 'same_set') {
        // Đảo chọn 1 bộ ngẫu nhiên rồi áp đồng loạt cho cả 8 khung để so sánh mẫu
        const sharedCombo = pickRandomDistinctIndices(4);
        const nextCustom: Record<string, number[]> = {};
        multiFrameVariations.forEach((v, idx) => {
          nextCustom[`post-${idx}-${v.preset.id}`] = sharedCombo;
        });
        storyFrameVariations.forEach((v, idx) => {
          nextCustom[`story-${idx}-${v.preset.id}`] = sharedCombo;
        });
        setMultiFrameCustomIndices(nextCustom);
        setMultiFrameOffsets({});
        setExportNotice(
          `Đã đảo bộ ảnh chung (${sharedCombo.map((i) => `#${i + 1}`).join(', ')}) cho toàn bộ 8 khung để so sánh bố cục!`
        );
        setTimeout(() => setExportNotice(null), 3000);
        return;
      }

      const keepHero = targetMode === 'hero_lock_random';
      generateFreshRandomComboPacks(keepHero, true);
      setExportNotice(
        keepHero
          ? `📌 Đã giữ ảnh #${(activePoolPhotoIndices[0] ?? 0) + 1} làm ảnh chính và đảo ngẫu nhiên các ảnh phụ khác nhau cho 8 khung!`
          : `🎲 Đã đảo & tự ghép ngẫu nhiên 8 tổ hợp ảnh phong phú từ Kho (${activePoolPhotoIndices.length} ảnh) vào 8 khung bài viết & 4 khung Story!`
      );
      setTimeout(() => setExportNotice(null), 3500);
    },
    [
      poolDistributionMode,
      pickRandomDistinctIndices,
      multiFrameVariations,
      storyFrameVariations,
      generateFreshRandomComboPacks,
      activePoolPhotoIndices,
    ]
  );

  // Đảo ngẫu nhiên riêng 1 khung bất kỳ (lấy tổ hợp ảnh mới từ toàn bộ Kho Tự Ghép)
  const handleRandomizeSingleFrame = useCallback(
    (offsetKey: string, slotCount: number) => {
      const keepHero = poolDistributionMode === 'hero_lock_random';
      const currentCombo = multiFrameCustomIndices[offsetKey] || [];
      const avoidFirst = new Set<number>(currentCombo.length > 0 ? [currentCombo[0]] : []);
      const freshCombo = pickRandomDistinctIndices(
        Math.max(4, slotCount),
        keepHero ? activePoolPhotoIndices[0] : undefined,
        avoidFirst
      );
      setMultiFrameCustomIndices((prev) => ({
        ...prev,
        [offsetKey]: freshCombo,
      }));
    },
    [poolDistributionMode, multiFrameCustomIndices, pickRandomDistinctIndices, activePoolPhotoIndices]
  );

  // Áp dụng 1 Bộ Tổ Hợp Ngẫu Nhiên người dùng chọn vào toàn bộ 8 khung VÀ Bàn Chỉnh Sửa Lớn
  const handleApplySelectedComboPack = useCallback(
    (comboIndices: number[], packIdx: number, mode: 'all_8_frames' | 'single_frame' = 'all_8_frames') => {
      setActiveSelectedComboIdx(packIdx);
      if (mode === 'all_8_frames') {
        const nextCustom: Record<string, number[]> = {};
        multiFrameVariations.forEach((v, idx) => {
          nextCustom[`post-${idx}-${v.preset.id}`] = comboIndices;
        });
        storyFrameVariations.forEach((v, idx) => {
          nextCustom[`story-${idx}-${v.preset.id}`] = comboIndices;
        });
        setMultiFrameCustomIndices(nextCustom);
        setMultiFrameOffsets({});
      } else {
        setMultiFrameCustomIndices((prev) => {
          const targetIdx = packIdx % Math.max(1, multiFrameVariations.length);
          const v = multiFrameVariations[targetIdx];
          if (!v) return prev;
          return {
            ...prev,
            [`post-${targetIdx}-${v.preset.id}`]: comboIndices,
          };
        });
      }

      // Cập nhật luôn xuống Bàn Chỉnh Sửa Lớn
      const nextMainSlots: Record<number, string> = {};
      activePreset.slots.forEach((slot, sIdx) => {
        const pIdx = comboIndices[sIdx % comboIndices.length] ?? 0;
        nextMainSlots[slot.id] = uploadedPhotos[pIdx] || uploadedPhotos[0] || '';
      });
      setSlotAssignments(nextMainSlots);
      setSlotTransforms({});

      setExportNotice(
        mode === 'all_8_frames'
          ? `✅ Đã chọn Tổ hợp #${packIdx + 1} (${comboIndices.map((i) => `Ảnh #${i + 1}`).join(' + ')}) tự ghép đồng loạt vào 8 khung & Bàn sửa!`
          : `✅ Đã gán Tổ hợp #${packIdx + 1} (${comboIndices.map((i) => `Ảnh #${i + 1}`).join(' + ')}) vào Khung #${(packIdx % 8) + 1}!`
      );
      setTimeout(() => setExportNotice(null), 3200);
    },
    [multiFrameVariations, storyFrameVariations, activePreset, uploadedPhotos]
  );

  // Đảo ngẫu nhiên vị trí toàn bộ ảnh trong Kho Tự Ghép
  const handleShufflePoolPhotosOrder = useCallback(() => {
    if (uploadedPhotos.length <= 1) return;
    setUploadedPhotos((prev) => {
      const copy = [...prev];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      setSlotAssignments((oldSlots) => {
        const updated = { ...oldSlots };
        activePreset.slots.forEach((slot, sIdx) => {
          updated[slot.id] = copy[sIdx % copy.length] || '';
        });
        return updated;
      });
      return copy;
    });
    setExcludedPoolIndices([]);
    setTimeout(() => {
      generateFreshRandomComboPacks(poolDistributionMode === 'hero_lock_random', true);
    }, 30);
    setExportNotice('🔀 Đã đảo ngẫu nhiên thứ tự ảnh trong Kho Tự Ghép & làm mới toàn bộ 8 khung!');
    setTimeout(() => setExportNotice(null), 3000);
  }, [uploadedPhotos.length, activePreset.slots, generateFreshRandomComboPacks, poolDistributionMode]);

  // Tính toán danh sách ảnh cho từng ô của 1 khung (đảm bảo khi kho nhiều ảnh thì 8 khung luôn phong phú, đa dạng)
  const getFrameVariationSlotsAndIndices = useCallback(
    (
      offsetKey: string,
      preset: CollagePreset,
      frameIdx: number
    ): { variationSlots: Record<number, string>; usedPhotoIndices: number[] } => {
      const total = uploadedPhotos.length;
      if (total === 0) {
        return { variationSlots: {}, usedPhotoIndices: [] };
      }
      const pool = activePoolPhotoIndices.length > 0 ? activePoolPhotoIndices : [0];
      const offset = multiFrameOffsets[offsetKey] || 0;
      const customList = multiFrameCustomIndices[offsetKey];

      const variationSlots: Record<number, string> = {};
      const usedPhotoIndices: number[] = [];

      preset.slots.forEach((s, sIdx) => {
        let chosenPoolIdx = 0;
        if (customList && customList.length > 0) {
          const baseIdx = customList[(sIdx + offset) % customList.length];
          chosenPoolIdx = baseIdx < total ? baseIdx : pool[(sIdx + offset) % pool.length];
        } else if (poolDistributionMode === 'same_set') {
          chosenPoolIdx = pool[(sIdx + offset) % pool.length];
        } else if (poolDistributionMode === 'hero_lock_random') {
          if (sIdx === 0 && offset === 0) {
            chosenPoolIdx = pool[0];
          } else {
            const subPool = pool.length > 1 ? pool.slice(1) : pool;
            chosenPoolIdx = subPool[(frameIdx + sIdx - 1 + offset + subPool.length) % subPool.length];
          }
        } else {
          // 'diverse_8_frames': Phân bổ bước nhảy thông minh khắp kho ảnh để 8 khung không bị trùng lặp
          const step = pool.length >= 6 ? 2 : 1;
          let pos = (frameIdx * step + sIdx + offset) % pool.length;
          // Tránh trùng ảnh trong cùng 1 khung nếu kho đủ ảnh
          if (usedPhotoIndices.includes(pool[pos]) && pool.length > sIdx) {
            pos = (pos + 1) % pool.length;
          }
          chosenPoolIdx = pool[pos];
        }

        usedPhotoIndices.push(chosenPoolIdx);
        variationSlots[s.id] = uploadedPhotos[chosenPoolIdx] || uploadedPhotos[0] || '';
      });

      return { variationSlots, usedPhotoIndices };
    },
    [
      uploadedPhotos,
      activePoolPhotoIndices,
      multiFrameOffsets,
      multiFrameCustomIndices,
      poolDistributionMode,
    ]
  );

  // Helper xác định cấu hình Phần Viết Chữ Phía Trên (Story Header) và các ô ảnh đã chuẩn hóa cho từng khung
  const resolveStoryHeaderAndSlots = useCallback(
    (preset: CollagePreset, cardKey?: string) => {
      const defaultHasHeader = Boolean(
        preset.storyHeader?.enabled && (preset.storyHeader?.heightPercent || 0) > 0
      );
      const overrideState = cardKey ? storyHeaderToggleMap[cardKey] : undefined;
      const isHeaderActive =
        overrideState === 'on' ? true : overrideState === 'off' ? false : defaultHasHeader;

      const headerHeightPercent = isHeaderActive
        ? preset.storyHeader?.heightPercent || 22
        : 0;

      // Điều chỉnh tọa độ các ô ảnh:
      // - Nếu mẫu vốn có phần trắng trên đầu (y > 0) nhưng người dùng tắt phần chữ -> kéo ô trên cùng tràn lên y = 0
      // - Nếu mẫu vốn không có phần trắng trên đầu (y === 0) nhưng người dùng bật phần chữ -> đẩy ô trên xuống dưới phần chữ
      const minTopY = Math.min(...preset.slots.map((s) => s.y));
      const adjustedSlots: CollageSlot[] = preset.slots.map((s) => {
        if (s.shape === 'circle') return s;
        if (!isHeaderActive && minTopY > 0 && Math.abs(s.y - minTopY) < 1.5) {
          return {
            ...s,
            y: 0,
            height: s.height + minTopY,
          };
        }
        if (isHeaderActive && minTopY === 0 && s.y === 0) {
          return {
            ...s,
            y: headerHeightPercent,
            height: Math.max(15, s.height - headerHeightPercent),
          };
        }
        return s;
      });

      const resolvedText =
        (cardKey && perStoryCustomTopText[cardKey] !== undefined
          ? perStoryCustomTopText[cardKey]
          : storyTopText) || '';

      const resolvedRedText =
        (cardKey && perStoryCustomTopRedText[cardKey] !== undefined
          ? perStoryCustomTopRedText[cardKey]
          : storyTopRedText) || '';

      const baseThemeColors =
        storyTopTheme === 'white_black_red'
          ? { bg: '#FFFFFF', text: '#000000', accent: '#E60000', border: '#e2e8f0' }
          : storyTopTheme === 'white_red'
          ? { bg: '#FFFFFF', text: '#be123c', accent: '#E60000', border: '#fecdd3' }
          : storyTopTheme === 'black_white'
          ? { bg: '#111827', text: '#FFFFFF', accent: '#ef4444', border: '#374151' }
          : storyTopTheme === 'black_yellow'
          ? { bg: '#09090b', text: '#FFFFFF', accent: '#facc15', border: '#27272a' }
          : { bg: '#FFFFFF', text: '#000000', accent: '#000000', border: '#e2e8f0' };

      const themeColors = {
        bg: storyTopCustomBgColor || baseThemeColors.bg,
        text: storyTopCustomTextColor || baseThemeColors.text,
        accent: storyTopCustomAccentColor || baseThemeColors.accent,
        border: baseThemeColors.border,
      };

      return {
        isHeaderActive,
        headerHeightPercent,
        adjustedSlots,
        resolvedText,
        resolvedRedText,
        themeColors,
      };
    },
    [
      storyHeaderToggleMap,
      perStoryCustomTopText,
      perStoryCustomTopRedText,
      storyTopText,
      storyTopRedText,
      storyTopTheme,
      storyTopCustomTextColor,
      storyTopCustomAccentColor,
      storyTopCustomBgColor,
    ]
  );

  // Phân tích tiêu đề chân ảnh tạp chí (Serif trắng + tô vàng *cụm chữ* hoặc khớp highlightPhrase)
  const resolveEditorialOverlay = useCallback(
    (preset: CollagePreset) => {
      const cfg = preset.bottomOverlay;
      const isEnabled = Boolean(cfg?.enabled && showEditorialBottomOverlay);
      if (!isEnabled || !cfg) {
        return { isEnabled: false as const };
      }

      const customTitle = editorialBottomTitle.trim();
      const extractedTitle = extractedArticleInfo?.title?.trim() || '';
      const rawTitle = customTitle || extractedTitle || cfg.defaultTitle || '';

      const usingSampleDefault = !customTitle && !extractedTitle;
      const highlightPhrase =
        editorialHighlightText.trim() ||
        (usingSampleDefault
          ? cfg.defaultHighlight || ''
          : similarSearchQuery.trim() || detectedSimilarActors[0] || '');

      const highlightColor = cfg.highlightColor || '#F5C451';
      const accentLineColor = cfg.accentLineColor || '#E5B84B';
      const gradientHeightPercent = cfg.gradientHeightPercent ?? 44;
      const showAccentLines = cfg.showAccentLines !== false;

      // Tokenize text thành từng đoạn có đánh dấu isHighlight hoặc xuống dòng
      type StyledChunk = { text: string; isHighlight: boolean; isNewline?: boolean };
      const segments: StyledChunk[] = [];
      const linesRaw = rawTitle.split(/\r?\n/);

      linesRaw.forEach((lineStr, lineIdx) => {
        if (lineIdx > 0) {
          segments.push({ text: '', isHighlight: false, isNewline: true });
        }
        const starParts = lineStr.split(/(\*[^*]+\*)/g);
        for (const part of starParts) {
          if (!part) continue;
          if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
            segments.push({ text: part.slice(1, -1), isHighlight: true });
          } else if (highlightPhrase && highlightPhrase.length >= 2) {
            const escaped = highlightPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const splitRe = new RegExp(`(${escaped})`, 'gi');
            const subParts = part.split(splitRe);
            for (const sub of subParts) {
              if (!sub) continue;
              const isMatch = sub.toLowerCase() === highlightPhrase.toLowerCase();
              segments.push({ text: sub, isHighlight: isMatch });
            }
          } else {
            segments.push({ text: part, isHighlight: false });
          }
        }
      });

      return {
        isEnabled: true as const,
        rawTitle,
        highlightPhrase,
        highlightColor,
        accentLineColor,
        gradientHeightPercent,
        showAccentLines,
        segments,
      };
    },
    [
      showEditorialBottomOverlay,
      editorialBottomTitle,
      editorialHighlightText,
      extractedArticleInfo?.title,
      similarSearchQuery,
      detectedSimilarActors,
    ]
  );

  // Hàm vẽ Canvas dùng chung cho cả Khung Chính và từng Khung trong Bộ Sưu Tập Đa Khung
  const generateCanvasForConfig = async (options: {
    preset: CollagePreset;
    ratio: RatioOption;
    slotPhotos: Record<number, string>;
    transforms?: Record<number, SlotTransform>;
    circleOverrides?: Record<number, CircleSlotOverride>;
    storyCardKey?: string;
    exportRatioScale?: number;
  }): Promise<HTMLCanvasElement> => {
    const {
      preset,
      ratio,
      slotPhotos,
      transforms = {},
      circleOverrides = {},
      storyCardKey,
      exportRatioScale = 3,
    } = options;

    const canvas = document.createElement('canvas');
    const targetW = Math.round(ratio.exportWidth * (exportRatioScale / 2));
    const targetH = Math.round(ratio.exportHeight * (exportRatioScale / 2));
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot get 2d context');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1. Draw Background
    if (selectedBackground.type === 'color') {
      ctx.fillStyle = selectedBackground.value;
      ctx.fillRect(0, 0, targetW, targetH);
    } else {
      const grad = ctx.createLinearGradient(0, 0, targetW, targetH);
      if (selectedBackground.value.includes('#fdfcfb')) {
        grad.addColorStop(0, '#fdfcfb');
        grad.addColorStop(1, '#e2d1c3');
      } else if (selectedBackground.value.includes('#ff9a9e')) {
        grad.addColorStop(0, '#ff9a9e');
        grad.addColorStop(1, '#fecfef');
      } else if (selectedBackground.value.includes('#a1c4fd')) {
        grad.addColorStop(0, '#a1c4fd');
        grad.addColorStop(1, '#c2e9fb');
      } else if (selectedBackground.value.includes('#d4fc79')) {
        grad.addColorStop(0, '#d4fc79');
        grad.addColorStop(1, '#96e6a1');
      } else if (selectedBackground.value.includes('#2b5876')) {
        grad.addColorStop(0, '#2b5876');
        grad.addColorStop(1, '#4e4376');
      } else {
        grad.addColorStop(0, '#f6d365');
        grad.addColorStop(1, '#fda085');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, targetW, targetH);
    }

    // 2. Draw slots with padding, gap & borderRadius scaled identically to preview (480px short-side ref)
    const canvasSpaceScale = Math.min(targetW, targetH) / 480;
    const padPx = padding * canvasSpaceScale;
    const gapPx = gap * canvasSpaceScale;
    const cornerPx = borderRadius * canvasSpaceScale;

    const innerW = targetW - padPx * 2;
    const innerH = targetH - padPx * 2;
    const ratioAspect = targetW / targetH;

    const {
      isHeaderActive,
      headerHeightPercent,
      adjustedSlots,
      resolvedText,
      resolvedRedText,
      themeColors,
    } = resolveStoryHeaderAndSlots(preset, storyCardKey);

    const loadedImgs: Record<number, HTMLImageElement> = {};
    await Promise.all(
      adjustedSlots.map(
        (slot) =>
          new Promise<void>((resolve) => {
            const src = slotPhotos[slot.id];
            if (!src) {
              resolve();
              return;
            }
            const img = new window.Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
              loadedImgs[slot.id] = img;
              resolve();
            };
            img.onerror = () => {
              if (!src.startsWith('data:') && !src.includes('wsrv.nl')) {
                const proxyImg = new window.Image();
                proxyImg.crossOrigin = 'anonymous';
                proxyImg.onload = () => {
                  loadedImgs[slot.id] = proxyImg;
                  resolve();
                };
                proxyImg.onerror = () => {
                  const jpgFallback = new window.Image();
                  jpgFallback.crossOrigin = 'anonymous';
                  jpgFallback.onload = () => {
                    loadedImgs[slot.id] = jpgFallback;
                    resolve();
                  };
                  jpgFallback.onerror = () => resolve();
                  jpgFallback.src = `https://wsrv.nl/?url=${encodeURIComponent(src)}&output=jpg&q=98`;
                };
                proxyImg.src = `https://wsrv.nl/?url=${encodeURIComponent(src)}&output=png`;
              } else {
                resolve();
              }
            };
            img.src = src;
          })
      )
    );

    // 2A. Vẽ Phần Trắng Viết Chữ 2 Dòng (Đen + Đỏ) Phía Trên Cho Mẫu Story
    if (isHeaderActive && headerHeightPercent > 0) {
      ctx.save();
      const headerX = padPx + gapPx / 2;
      const headerY = padPx + gapPx / 2;
      const headerW = Math.max(1, innerW - gapPx);
      const headerH = Math.max(1, (headerHeightPercent / 100) * innerH - gapPx);
      const r = Math.min(cornerPx, headerW / 2, headerH / 2);

      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(headerX, headerY, headerW, headerH, r);
      } else {
        ctx.rect(headerX, headerY, headerW, headerH);
      }
      ctx.fillStyle = themeColors.bg;
      ctx.fill();

      const headerLayout = computeStoryHeaderLayout({
        mainText: resolvedText,
        redText: resolvedRedText,
        headerHeightPercent,
        ratioAspect,
        paddingVal: padding,
        gapVal: gap,
        fontScale: storyTopFontScale,
      });

      const allLinesCount = headerLayout.mainLines.length + headerLayout.redLines.length;
      if (allLinesCount > 0) {
        const exportScale = targetW / 1080;
        const drawFontPx = headerLayout.fontPx * exportScale;
        const lineHeight = headerLayout.lineHeightPx * exportScale;
        ctx.font = `900 ${drawFontPx}px ${STORY_HEADER_FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const totalTextH = allLinesCount * lineHeight;
        let startY = headerY + headerH / 2 - totalTextH / 2 + lineHeight / 2;

        ctx.fillStyle = themeColors.text;
        for (const line of headerLayout.mainLines) {
          ctx.fillText(line, headerX + headerW / 2, startY);
          startY += lineHeight;
        }

        ctx.fillStyle = themeColors.accent;
        for (const line of headerLayout.redLines) {
          ctx.fillText(line, headerX + headerW / 2, startY);
          startY += lineHeight;
        }
      }
      ctx.restore();
    }

    const sortedSlots = [...adjustedSlots].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

    for (const slot of sortedSlots) {
      const eff = getEffectiveSlotBounds(slot, ratioAspect, circleOverrides[slot.id]);
      const slotX = padPx + (eff.x / 100) * innerW + gapPx / 2;
      const slotY = padPx + (eff.y / 100) * innerH + gapPx / 2;
      const slotW = Math.max(1, (eff.width / 100) * innerW - gapPx);
      const slotH = Math.max(1, (eff.height / 100) * innerH - gapPx);

      ctx.save();

      ctx.beginPath();
      if (slot.shape === 'circle') {
        const radius = Math.min(slotW, slotH) / 2;
        const centerX = slotX + slotW / 2;
        const centerY = slotY + slotH / 2;
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
      } else {
        const r = Math.min(cornerPx, slotW / 2, slotH / 2);
        if (ctx.roundRect) {
          ctx.roundRect(slotX, slotY, slotW, slotH, r);
        } else {
          ctx.rect(slotX, slotY, slotW, slotH);
        }
      }
      ctx.clip();

      const img = loadedImgs[slot.id];
      if (img) {
        const transform = transforms[slot.id] || { scale: 1, panX: 0, panY: 0, rotate: 0 };
        const natW = Math.max(1, img.naturalWidth || img.width);
        const natH = Math.max(1, img.naturalHeight || img.height);
        const imgAspect = natW / natH;
        const slotAspect = slotW / slotH;
        let baseDrawW = slotW;
        let baseDrawH = slotH;
        if (imgAspect > slotAspect) {
          baseDrawW = slotH * imgAspect;
        } else {
          baseDrawH = slotW / imgAspect;
        }

        // Giới hạn panX/panY khớp chuẩn phần xem trước để không hở nền và không lệch khung
        const safeScale = Math.max(1, transform.scale || 1);
        const isQuarterRotated = Math.abs(transform.rotate % 180) === 90;
        let maxPanX = Math.max(0, (baseDrawW / slotW - 1 / safeScale) * 50);
        let maxPanY = Math.max(0, (baseDrawH / slotH - 1 / safeScale) * 50);
        if (isQuarterRotated) {
          const m = Math.max(maxPanX, maxPanY, 80);
          maxPanX = m;
          maxPanY = m;
        }
        const clampedPanX = Math.max(-maxPanX, Math.min(maxPanX, transform.panX));
        const clampedPanY = Math.max(-maxPanY, Math.min(maxPanY, transform.panY));

        // Render riêng từng ô ảnh theo đúng kích thước 2K bằng lấy mẫu nhiều bước + làm nét quang học & màu tự nhiên
        // trước khi ghép lên khung (giữ nguyên độ sắc nét tuyệt đối cho chữ, viền bo góc và logo)
        const slotSrc = slotPhotos[slot.id] || '';
        const isAlreadyEnhanced = Boolean(slotSrc && enhancedOriginalsMap[slotSrc]);
        const activeEnhanceParams = getPresetParams(enhancePresetId, customEnhanceParams);
        const polishParams = getCollageSlotPolishParams(isAlreadyEnhanced, activeEnhanceParams);

        const crispSlotCanvas = renderCrispCollageSlotCanvas({
          img,
          slotW,
          slotH,
          baseDrawW,
          baseDrawH,
          safeScale,
          clampedPanX,
          clampedPanY,
          rotateDeg: transform.rotate || 0,
          polishParams,
        });
        ctx.drawImage(crispSlotCanvas, slotX, slotY, slotW, slotH);
      } else {
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(slotX, slotY, slotW, slotH);
      }

      if (slot.badge?.text) {
        const badgeText = slot.badge.text.trim().toUpperCase();
        const isPill = slot.badge.style === 'pill';
        const badgeFontPx = Math.round(isPill ? targetW * 0.036 : targetW * 0.048);
        ctx.font = `900 ${badgeFontPx}px "Inter", "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const metrics = ctx.measureText(badgeText);
        const bPadX = isPill ? badgeFontPx * 0.65 : badgeFontPx * 0.24;
        const bPadY = isPill ? badgeFontPx * 0.28 : badgeFontPx * 0.14;
        const bW = metrics.width + bPadX * 2;
        const bH = badgeFontPx + bPadY * 2;

        const leftPct = slot.badge.leftOffsetPercent ?? (isPill ? 3 : 0);
        const topPct = slot.badge.topOffsetPercent ?? (isPill ? 4 : 0);
        const bX = slotX + (leftPct / 100) * slotW;
        const bY = slotY + (topPct / 100) * slotH;

        ctx.fillStyle = slot.badge.bg || '#FFFFFF';
        if (isPill && ctx.roundRect) {
          ctx.beginPath();
          ctx.roundRect(bX, bY, bW, bH, bH / 2);
          ctx.fill();
        } else {
          ctx.fillRect(bX, bY, bW, bH);
        }

        ctx.fillStyle = slot.badge.textColor || '#EF0000';
        ctx.fillText(badgeText, bX + bPadX, bY + bH / 2 + badgeFontPx * 0.03);
      }
      ctx.restore();

      if (slot.shape === 'circle' && slot.borderWidth) {
        ctx.save();
        ctx.beginPath();
        const radius = Math.min(slotW, slotH) / 2;
        const centerX = slotX + slotW / 2;
        const centerY = slotY + slotH / 2;
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.lineWidth = ((slot.borderWidth || 4) / 100) * Math.min(targetW, targetH);
        ctx.strokeStyle = slot.borderColor || '#FFFFFF';
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2B. Draw Divider Line & Optional Divider Text (e.g. Before/After seam or SWIPE UP)
    if (preset.dividerBadge?.enabled) {
      const divY = padPx + ((preset.dividerBadge.positionYPercent ?? 50) / 100) * innerH;
      const lineX = padPx + gapPx / 2;
      const lineW = Math.max(1, innerW - gapPx);
      if (preset.dividerBadge.showDividerLine) {
        ctx.save();
        const linePx = Math.max(
          2,
          ((preset.dividerBadge.dividerLineWidth || 4) / 1080) * targetW
        );
        ctx.fillStyle = preset.dividerBadge.dividerLineColor || '#FFFFFF';
        ctx.fillRect(lineX, divY - linePx / 2, lineW, linePx);
        ctx.restore();
      }
      if (preset.dividerBadge.text && preset.dividerBadge.text.trim()) {
        ctx.save();
        const divLabel = preset.dividerBadge.text.trim();
        const divFontPx = Math.round(targetW * 0.044);
        ctx.font = `900 ${divFontPx}px "Inter", "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const strokeW = Math.max(2, ((preset.dividerBadge.strokeWidth || 6) / 1080) * targetW);
        ctx.lineJoin = 'round';
        ctx.lineWidth = strokeW;
        ctx.strokeStyle = preset.dividerBadge.strokeColor || '#000000';
        ctx.strokeText(divLabel, targetW / 2, divY);
        ctx.fillStyle = preset.dividerBadge.textColor || '#FFE500';
        ctx.fillText(divLabel, targetW / 2, divY);
        ctx.restore();
      }
    }

    // 2C. Draw Editorial Bottom Gradient + Centered Bold Serif Headline (White + Gold Highlight) + Gold Line
    const edOverlay = resolveEditorialOverlay(preset);
    if (edOverlay.isEnabled && edOverlay.rawTitle) {
      ctx.save();
      const edX = padPx;
      const edW = innerW;
      const edH = (edOverlay.gradientHeightPercent / 100) * innerH;
      const edTop = padPx + innerH - edH;

      const grad = ctx.createLinearGradient(0, edTop, 0, padPx + innerH);
      grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      grad.addColorStop(0.32, 'rgba(0, 0, 0, 0.44)');
      grad.addColorStop(0.68, 'rgba(0, 0, 0, 0.84)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(edX, edTop, edW, edH);

      // Chuyển segments thành danh sách token từng từ (kèm khoảng trắng/xuống dòng) để căn giữa & tô vàng chuẩn xác
      type WordRun = { word: string; isHighlight: boolean; newline?: boolean };
      const wordRuns: WordRun[] = [];
      for (const seg of edOverlay.segments) {
        if (seg.isNewline) {
          wordRuns.push({ word: '', isHighlight: false, newline: true });
          continue;
        }
        const pieces = seg.text.trim().split(/\s+/).filter(Boolean);
        for (const p of pieces) {
          wordRuns.push({ word: p, isHighlight: seg.isHighlight });
        }
      }

      const plainLen = edOverlay.rawTitle.length;
      const autoAdjust = plainLen > 95 ? 0.82 : plainLen > 70 ? 0.92 : 1;
      const edScale = targetW / 1080;
      const edFontPx = Math.round(
        Math.max(
          24 * edScale,
          Math.min(72 * edScale, targetW * 0.047 * editorialTitleFontScale * autoAdjust)
        )
      );
      const normalFont = `700 ${edFontPx}px Georgia, "Times New Roman", serif`;
      const highlightFont = `italic 700 ${edFontPx}px Georgia, "Times New Roman", serif`;
      const maxTextW = edW * 0.9;

      ctx.font = normalFont;
      const spaceW = ctx.measureText(' ').width;

      const wrappedLines: WordRun[][] = [];
      let curLine: WordRun[] = [];
      let curLineW = 0;

      for (const run of wordRuns) {
        if (run.newline) {
          if (curLine.length > 0) wrappedLines.push(curLine);
          curLine = [];
          curLineW = 0;
          continue;
        }
        ctx.font = run.isHighlight ? highlightFont : normalFont;
        const wWidth = ctx.measureText(run.word).width;
        const nextW = curLine.length === 0 ? wWidth : curLineW + spaceW + wWidth;
        if (nextW > maxTextW && curLine.length > 0) {
          wrappedLines.push(curLine);
          curLine = [run];
          curLineW = wWidth;
        } else {
          curLine.push(run);
          curLineW = nextW;
        }
      }
      if (curLine.length > 0) wrappedLines.push(curLine);

      const finalLines = wrappedLines.slice(0, 5);
      const lineHeightPx = edFontPx * 1.18;
      const hasCornerCtaBottom =
        shouldRenderCornerCta(preset, ratio.id) && Boolean(cornerCtaText.trim());
      const bottomMarginPx =
        (edOverlay.showAccentLines ? targetH * 0.045 : targetH * 0.032) +
        (hasCornerCtaBottom ? targetH * 0.062 : 0);
      const firstBaselineY =
        padPx + innerH - bottomMarginPx - (finalLines.length - 1) * lineHeightPx;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
      ctx.shadowBlur = Math.max(6, edFontPx * 0.25);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(2, edFontPx * 0.06);

      finalLines.forEach((lineWords, lIdx) => {
        let totalLineW = 0;
        lineWords.forEach((rw, rIdx) => {
          ctx.font = rw.isHighlight ? highlightFont : normalFont;
          const needSpace = rIdx > 0 && !/^[,.;:!?)\]]/.test(rw.word);
          totalLineW += ctx.measureText(rw.word).width + (needSpace ? spaceW : 0);
        });
        let drawX = edX + (edW - totalLineW) / 2;
        const drawY = firstBaselineY + lIdx * lineHeightPx;

        lineWords.forEach((rw, rIdx) => {
          if (rIdx > 0 && !/^[,.;:!?)\]]/.test(rw.word)) drawX += spaceW;
          ctx.font = rw.isHighlight ? highlightFont : normalFont;
          ctx.fillStyle = rw.isHighlight ? edOverlay.highlightColor : '#FFFFFF';
          ctx.fillText(rw.word, drawX, drawY);
          drawX += ctx.measureText(rw.word).width;
        });
      });

      if (edOverlay.showAccentLines) {
        const barY = padPx + innerH - bottomMarginPx * 0.45;
        const barW = edW * 0.84;
        const barX = edX + (edW - barW) / 2;
        const barH = Math.max(2, Math.round(targetW * 0.0025));
        ctx.shadowBlur = 0;
        const goldGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
        goldGrad.addColorStop(0, 'rgba(229, 184, 75, 0)');
        goldGrad.addColorStop(0.2, edOverlay.accentLineColor);
        goldGrad.addColorStop(0.8, edOverlay.accentLineColor);
        goldGrad.addColorStop(1, 'rgba(229, 184, 75, 0)');
        ctx.fillStyle = goldGrad;
        ctx.fillRect(barX, barY - barH / 2, barW, barH);
      }
      ctx.restore();
    }

    // 3. Draw Watermark / Embossed 3D Copyright Logo
    if (showWatermark && watermarkText.trim()) {
      ctx.save();
      const text = watermarkText.trim();
      const alpha = Math.max(0.1, Math.min(1, watermarkOpacity / 100));
      const scaledFontSize = Math.round((watermarkFontSize / 1080) * targetW);
      ctx.font = `900 ${scaledFontSize}px "Inter", "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const textMetrics = ctx.measureText(text);
      const paddingX = scaledFontSize * 0.75;
      const paddingY = scaledFontSize * 0.38;
      const boxW = textMetrics.width + paddingX * 2;
      const boxH = scaledFontSize + paddingY * 2;

      const edgeMarginX = targetW * 0.045;
      const edgeMarginY = targetH * 0.045;
      let posX = targetW / 2;
      let posY = targetH / 2;

      if (watermarkPosition === 'top') {
        posX = targetW / 2;
        posY = Math.max(boxH / 2 + edgeMarginY, targetH * 0.09);
      } else if (watermarkPosition === 'bottom') {
        posX = targetW / 2;
        posY = Math.min(targetH - boxH / 2 - edgeMarginY, targetH * 0.91);
      } else if (watermarkPosition === 'bottom_right') {
        posX = targetW - boxW / 2 - edgeMarginX;
        posY = targetH - boxH / 2 - edgeMarginY;
      } else if (watermarkPosition === 'bottom_left') {
        posX = boxW / 2 + edgeMarginX;
        posY = targetH - boxH / 2 - edgeMarginY;
      } else if (watermarkPosition === 'top_right') {
        posX = targetW - boxW / 2 - edgeMarginX;
        posY = boxH / 2 + edgeMarginY;
      }

      ctx.translate(posX, posY);
      if (watermarkStyle === 'diagonal_stamp') {
        ctx.rotate((-18 * Math.PI) / 180);
      }

      if (watermarkStyle === 'embossed_logo' || watermarkStyle === 'diagonal_stamp') {
        // Hiệu ứng Logo Nổi 3D Bán Trong Suốt (Mờ nhưng sắc nét trên mọi nền sáng/tối)
        const bevelOffset = Math.max(1.5, scaledFontSize * 0.055);

        // Lớp 1: Viền ngoài tối mỏng tạo độ tương phản trên nền ảnh trắng/sáng
        ctx.globalAlpha = Math.min(1, alpha * 0.95);
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2.5, scaledFontSize * 0.14);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.strokeText(text, 0, 0);

        // Lớp 2: Bóng đổ khắc chìm phía dưới phải (3D Drop Emboss)
        ctx.globalAlpha = Math.min(1, alpha * 0.85);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.fillText(text, bevelOffset, bevelOffset);

        // Lớp 3: Ánh sáng gờ nổi phía trên trái (3D Top-Left Highlight)
        ctx.globalAlpha = Math.min(1, alpha * 0.9);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.fillText(text, -bevelOffset * 0.6, -bevelOffset * 0.6);

        // Lớp 4: Thân chữ Logo chính bán trong suốt
        ctx.globalAlpha = alpha;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = Math.max(4, scaledFontSize * 0.2);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.max(1, scaledFontSize * 0.05);
        ctx.fillStyle = watermarkTextColor;
        ctx.fillText(text, 0, 0);

        // Nếu là đóng dấu chéo: vẽ thêm khung viền con dấu mảnh nổi
        if (watermarkStyle === 'diagonal_stamp') {
          ctx.shadowBlur = 0;
          ctx.globalAlpha = alpha * 0.85;
          ctx.lineWidth = Math.max(2, scaledFontSize * 0.07);
          ctx.strokeStyle = watermarkTextColor;
          if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 10);
            ctx.stroke();
          } else {
            ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
          }
        }
      } else if (watermarkStyle === 'glass_badge') {
        // Huy hiệu kính mờ bán trong suốt kèm viền sáng nổi
        ctx.globalAlpha = alpha * 0.65;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        if (ctx.roundRect) {
          ctx.beginPath();
          ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, boxH / 2);
          ctx.fill();
        } else {
          ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
        }

        // Viền sáng khắc nổi quanh huy hiệu
        ctx.shadowBlur = 0;
        ctx.globalAlpha = Math.min(1, alpha * 0.9);
        ctx.lineWidth = Math.max(1.5, scaledFontSize * 0.055);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.stroke();

        // Chữ nổi bên trong
        ctx.globalAlpha = Math.min(1, alpha + 0.15);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillText(text, 1.5, 1.5);
        ctx.fillStyle = watermarkTextColor;
        ctx.fillText(text, 0, 0);
      } else {
        // Banner Tiêu Đề Nổi truyền thống
        ctx.globalAlpha = alpha;
        ctx.fillStyle = watermarkBgColor;
        if (ctx.roundRect) {
          ctx.beginPath();
          ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 10);
          ctx.fill();
        } else {
          ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
        }
        ctx.fillStyle = watermarkTextColor;
        ctx.fillText(text, 0, 0);
      }

      ctx.restore();
    }

    // 4. Draw Bottom-Right Pill Badge ("Full Comments 👇")
    if (shouldRenderCornerCta(preset, ratio.id) && cornerCtaText.trim()) {
      ctx.save();
      const ctaLabel = cornerCtaText.trim();
      const ctaScaledFont = Math.round((cornerCtaFontSize / 1080) * targetW);
      ctx.font = `800 ${ctaScaledFont}px "Inter", "Segoe UI", "Apple Color Emoji", "Segoe UI Emoji", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const metrics = ctx.measureText(ctaLabel);
      const padX = ctaScaledFont * 0.85;
      const padY = ctaScaledFont * 0.42;
      const pillW = metrics.width + padX * 2;
      const pillH = ctaScaledFont + padY * 2;

      const ctaMarginX = targetW * 0.032;
      const ctaMarginY = targetH * 0.032;
      let pillCenterX = targetW - pillW / 2 - ctaMarginX;
      if (cornerCtaPosition === 'bottom_center') {
        pillCenterX = targetW / 2;
      } else if (cornerCtaPosition === 'bottom_left') {
        pillCenterX = pillW / 2 + ctaMarginX;
      }
      const pillCenterY = targetH - pillH / 2 - ctaMarginY;

      // Đổ bóng nổi cho khung thuốc đen "Full Comments 👇"
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = Math.max(8, ctaScaledFont * 0.35);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(2, ctaScaledFont * 0.1);

      ctx.fillStyle = 'rgba(10, 10, 12, 0.86)';
      if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(
          pillCenterX - pillW / 2,
          pillCenterY - pillH / 2,
          pillW,
          pillH,
          pillH / 2
        );
        ctx.fill();
      } else {
        ctx.fillRect(pillCenterX - pillW / 2, pillCenterY - pillH / 2, pillW, pillH);
      }

      // Viền sáng mảnh nhẹ giống ảnh mẫu
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(1.5, ctaScaledFont * 0.06);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.stroke();

      // Chữ trắng đậm sắc nét
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(ctaLabel, pillCenterX, pillCenterY + ctaScaledFont * 0.03);
      ctx.restore();
    }

    return canvas;
  };

  // Export high resolution 2K Super-HD canvas for main editor
  const generateCanvas = async (exportRatioScale = 3): Promise<HTMLCanvasElement> => {
    return generateCanvasForConfig({
      preset: activePreset,
      ratio: activeRatio,
      slotPhotos: slotAssignments,
      transforms: slotTransforms,
      circleOverrides: mainCircleOverrides,
      storyCardKey: `main-${activePreset.id}`,
      exportRatioScale,
    });
  };

  // Tải nhanh 1 khung bất kỳ từ Bộ Sưu Tập Đa Khung (luôn hỏi vị trí lưu trước khi tải)
  const handleQuickDownloadVariation = async (
    preset: CollagePreset,
    ratio: RatioOption,
    slotPhotos: Record<number, string>,
    mode: 'download' | 'copy',
    circleOverrides?: Record<number, CircleSlotOverride>,
    storyCardKey?: string,
    transforms?: Record<number, SlotTransform>
  ) => {
    try {
      const timeStr = new Date().toISOString().slice(0, 10);
      const suggestedBaseName = `Ghep_Web_${preset.id}_${timeStr}`;
      let pickerResult: Awaited<ReturnType<typeof pickImageSaveTarget>> | null = null;

      if (mode === 'download') {
        pickerResult = await pickImageSaveTarget(suggestedBaseName, 'png');
        if (pickerResult.status === 'cancelled') return;
      }

      setExportingPresetId(preset.id);
      const canvas = await generateCanvasForConfig({
        preset,
        ratio,
        slotPhotos,
        transforms,
        circleOverrides,
        storyCardKey,
        exportRatioScale: 3,
      });

      if (mode === 'copy') {
        canvas.toBlob(async (blob) => {
          if (!blob) return;
          try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            setExportNotice(
              `Đã Copy ảnh nét 2K khung "${preset.name}" (${canvas.width}×${canvas.height}) vào Clipboard!`
            );
            setTimeout(() => setExportNotice(null), 3500);
          } catch {
            setExportNotice('Trình duyệt chưa hỗ trợ copy trực tiếp, hãy bấm nút Tải PNG!');
            setTimeout(() => setExportNotice(null), 3500);
          }
        }, 'image/png');
      } else {
        const blob = await canvasToImageBlob(canvas, 'png', 1);
        if (pickerResult && pickerResult.status === 'picked') {
          await writeBlobToPickedHandle(pickerResult.handle, blob);
          setExportNotice(
            `Đã lưu ảnh nét 2K "${pickerResult.handle.name}" (${canvas.width}×${canvas.height}) tại vị trí bạn đã chọn!`
          );
          setTimeout(() => setExportNotice(null), 3500);
        } else {
          setPendingSaveDialog({
            blob,
            suggestedName: sanitizeImageFileName(suggestedBaseName, 'png'),
            format: 'png',
          });
        }
      }
    } catch (err) {
      console.error(err);
      setExportNotice('Không thể xuất/lưu ảnh, vui lòng thử lại!');
      setTimeout(() => setExportNotice(null), 3500);
    } finally {
      setExportingPresetId(null);
    }
  };

  // Tải TẤT CẢ các mẫu trong Bước 2 cùng 1 lúc (giữ nguyên toàn bộ vị trí ảnh & khung đã chọn)
  const handleBatchDownloadGallery = async (
    scope: 'post' | 'story' | 'all',
    delivery: 'zip' | 'files' = 'zip'
  ) => {
    if (batchExportState || uploadedPhotos.length === 0) return;

    const timeStr = new Date().toISOString().slice(0, 10);
    interface BatchTarget {
      fileName: string;
      zipPath: string;
      preset: CollagePreset;
      ratio: RatioOption;
      slotPhotos: Record<number, string>;
      transforms?: Record<number, SlotTransform>;
      circleOverrides?: Record<number, CircleSlotOverride>;
      storyCardKey?: string;
    }

    const targets: BatchTarget[] = [];

    if (scope === 'post' || scope === 'all') {
      multiFrameVariations.forEach((item, idx) => {
        const offsetKey = `post-${idx}-${item.preset.id}`;
        const { variationSlots } = getFrameVariationSlotsAndIndices(offsetKey, item.preset, idx);
        const circleSlot = item.preset.slots.find((s) => s.shape === 'circle');
        const cardCircleOverride = multiFrameCircleOverrides[offsetKey];
        const cardCircleMap: Record<number, CircleSlotOverride> | undefined =
          circleSlot && cardCircleOverride ? { [circleSlot.id]: cardCircleOverride } : undefined;
        const baseFile = buildBatchEntryFilename(idx + 1, item.preset.id, timeStr);
        const zipPath =
          scope === 'all'
            ? buildBatchEntryFilename(idx + 1, item.preset.id, timeStr, 'Bai_Viet_3x4')
            : baseFile;

        targets.push({
          fileName: baseFile,
          zipPath,
          preset: item.preset,
          ratio: item.ratio,
          slotPhotos: variationSlots,
          transforms: multiFrameSlotTransforms[offsetKey],
          circleOverrides: cardCircleMap,
        });
      });
    }

    if (scope === 'story' || scope === 'all') {
      storyFrameVariations.forEach((item, idx) => {
        const offsetKey = `story-${idx}-${item.preset.id}`;
        const { variationSlots } = getFrameVariationSlotsAndIndices(
          offsetKey,
          item.preset,
          idx + 8
        );
        const { adjustedSlots } = resolveStoryHeaderAndSlots(item.preset, offsetKey);
        const circleSlot = adjustedSlots.find((s) => s.shape === 'circle');
        const cardCircleOverride = multiFrameCircleOverrides[offsetKey];
        const cardCircleMap: Record<number, CircleSlotOverride> | undefined =
          circleSlot && cardCircleOverride ? { [circleSlot.id]: cardCircleOverride } : undefined;
        const baseFile = buildBatchEntryFilename(idx + 1, `story_${item.preset.id}`, timeStr);
        const zipPath =
          scope === 'all'
            ? buildBatchEntryFilename(idx + 1, item.preset.id, timeStr, 'Story_9x16')
            : baseFile;

        targets.push({
          fileName: baseFile,
          zipPath,
          preset: item.preset,
          ratio: item.ratio,
          slotPhotos: variationSlots,
          transforms: multiFrameSlotTransforms[offsetKey],
          circleOverrides: cardCircleMap,
          storyCardKey: offsetKey,
        });
      });
    }

    if (targets.length === 0) return;

    const suggestedZipName = buildBatchZipFilename(scope, targets.length, timeStr);
    let zipPickerResult: Awaited<ReturnType<typeof pickZipSaveTarget>> | null = null;
    let dirPickerResult: Awaited<ReturnType<typeof pickDirectorySaveTarget>> | null = null;

    if (delivery === 'zip') {
      zipPickerResult = await pickZipSaveTarget(suggestedZipName);
      if (zipPickerResult.status === 'cancelled') return;
    } else {
      dirPickerResult = await pickDirectorySaveTarget();
      if (dirPickerResult.status === 'cancelled') return;
    }

    setBatchExportState({ scope, delivery, current: 0, total: targets.length });
    setExportNotice(
      `Đang xuất đồng loạt 0/${targets.length} mẫu ảnh ghép nét 2K (giữ nguyên vị trí đã chọn)...`
    );

    try {
      const zipEntries: ZipEntryInput[] = [];
      let savedCount = 0;

      for (let i = 0; i < targets.length; i++) {
        const target = targets[i];
        setBatchExportState({ scope, delivery, current: i + 1, total: targets.length });
        setExportNotice(
          `Đang xuất mẫu ${i + 1}/${targets.length}: ${target.preset.name} (Nét 2K)...`
        );
        // Nhường main thread ngắn để thanh tiến trình cập nhật mượt mà
        await new Promise((resolve) => window.setTimeout(resolve, 0));

        const canvas = await generateCanvasForConfig({
          preset: target.preset,
          ratio: target.ratio,
          slotPhotos: target.slotPhotos,
          transforms: target.transforms,
          circleOverrides: target.circleOverrides,
          storyCardKey: target.storyCardKey,
          exportRatioScale: 3,
        });
        const blob = await canvasToImageBlob(canvas, 'png', 1);

        if (delivery === 'zip') {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          zipEntries.push({ name: target.zipPath, data: bytes, lastModified: new Date() });
          savedCount++;
        } else if (dirPickerResult && dirPickerResult.status === 'picked') {
          const fileHandle = await dirPickerResult.dirHandle.getFileHandle(target.fileName, {
            create: true,
          });
          await writeBlobToPickedHandle(fileHandle, blob);
          savedCount++;
        } else {
          triggerDirectBlobDownload(blob, target.fileName);
          savedCount++;
          if (i < targets.length - 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 220));
          }
        }
      }

      if (delivery === 'zip' && zipEntries.length > 0) {
        const zipBlob = buildZipBlob(zipEntries);
        if (zipPickerResult && zipPickerResult.status === 'picked') {
          await writeBlobToPickedHandle(zipPickerResult.handle, zipBlob);
          setExportNotice(
            `Đã tải xong bộ ${savedCount} mẫu ảnh nét 2K vào "${zipPickerResult.handle.name}"!`
          );
        } else {
          triggerDirectBlobDownload(zipBlob, suggestedZipName);
          setExportNotice(
            `Đã tải xong bộ ${savedCount} mẫu ảnh nét 2K (${suggestedZipName}) về máy!`
          );
        }
      } else if (dirPickerResult && dirPickerResult.status === 'picked') {
        setExportNotice(
          `Đã lưu thẳng ${savedCount} ảnh PNG nét 2K vào thư mục "${dirPickerResult.dirHandle.name}"!`
        );
      } else {
        setExportNotice(`Đã gửi tải về toàn bộ ${savedCount} ảnh PNG nét 2K!`);
      }
      setTimeout(() => setExportNotice(null), 5000);
    } catch (err) {
      console.error(err);
      setExportNotice('Có lỗi khi xuất hàng loạt ảnh, vui lòng thử lại!');
      setTimeout(() => setExportNotice(null), 4000);
    } finally {
      setBatchExportState(null);
    }
  };

  // Download Image (luôn hỏi vị trí lưu trước khi tải)
  const handleDownloadImage = async (format: 'png' | 'jpeg') => {
    try {
      const timeStr = new Date().toISOString().slice(0, 10);
      const suggestedBaseName = `Ghep_Anh_${activePreset.id}_${timeStr}`;
      const pickerResult = await pickImageSaveTarget(suggestedBaseName, format);
      if (pickerResult.status === 'cancelled') return;

      setIsExporting(true);
      const canvas = await generateCanvas(3);
      const blob = await canvasToImageBlob(canvas, format, format === 'jpeg' ? 0.98 : 1);

      if (pickerResult.status === 'picked') {
        await writeBlobToPickedHandle(pickerResult.handle, blob);
        setExportNotice(
          `Đã lưu ảnh "${pickerResult.handle.name}" (${format.toUpperCase()}) tại vị trí bạn đã chọn!`
        );
        setTimeout(() => setExportNotice(null), 3500);
      } else {
        setPendingSaveDialog({
          blob,
          suggestedName: sanitizeImageFileName(suggestedBaseName, format),
          format,
        });
      }
    } catch (err) {
      console.error(err);
      setExportNotice('Không thể xuất ảnh, vui lòng thử lại!');
    } finally {
      setIsExporting(false);
    }
  };

  // Tải ảnh thành phẩm từ danh sách việc làm ảnh (luôn hỏi vị trí lưu trước khi tải)
  const handleDownloadTaskResultImage = async (task: ImageTaskItem) => {
    if (!task.resultImageUrl) return;
    try {
      const format = task.resultImageUrl.startsWith('data:image/png') ? 'png' : 'jpeg';
      const suggestedBaseName = task.title || 'anh_ket_qua';
      const pickerResult = await pickImageSaveTarget(suggestedBaseName, format);
      if (pickerResult.status === 'cancelled') return;

      const blob = await urlOrDataUrlToBlob(task.resultImageUrl);
      if (pickerResult.status === 'picked') {
        await writeBlobToPickedHandle(pickerResult.handle, blob);
        setExportNotice(`Đã lưu ảnh "${pickerResult.handle.name}" thành công!`);
        setTimeout(() => setExportNotice(null), 3500);
      } else {
        setPendingSaveDialog({
          blob,
          suggestedName: sanitizeImageFileName(suggestedBaseName, format),
          format,
        });
      }
    } catch (err) {
      console.error(err);
      setExportNotice('Không thể đọc ảnh kết quả để lưu, vui lòng thử lại!');
      setTimeout(() => setExportNotice(null), 3500);
    }
  };

  // Copy Image to Clipboard
  const handleCopyImage = async () => {
    try {
      setIsExporting(true);
      const canvas = await generateCanvas(3);
      canvas.toBlob(async (blob) => {
        if (!blob) return;
        try {
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': blob }),
          ]);
          setExportNotice(
            `Đã sao chép ảnh nét 2K (${canvas.width}×${canvas.height}) vào Clipboard! Dán ngay vào Facebook hoặc Zalo.`
          );
          setTimeout(() => setExportNotice(null), 4000);
        } catch {
          setExportNotice('Trình duyệt chưa hỗ trợ sao chép ảnh trực tiếp. Hãy bấm Tải Ảnh.');
          setTimeout(() => setExportNotice(null), 4000);
        }
      }, 'image/png');
    } catch (err) {
      console.error(err);
    } finally {
      setIsExporting(false);
    }
  };

  // Save Result to Current Task
  const handleSaveToTask = async () => {
    if (!currentWorkingTask) return;
    try {
      setIsExporting(true);
      const canvas = await generateCanvas(2.4);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.94);

      await onUpdateTask(currentWorkingTask.id, {
        resultImageUrl: dataUrl,
        status: 'completed',
        updatedAt: new Date().toLocaleDateString('vi-VN'),
      });

      setExportNotice(`Đã lưu ảnh thành phẩm và hoàn thành bài: "${currentWorkingTask.title}"!`);
      setTimeout(() => setExportNotice(null), 4000);
    } catch (err) {
      console.error(err);
    } finally {
      setIsExporting(false);
    }
  };

  // Open task into Studio
  const handleOpenTaskInStudio = (task: ImageTaskItem) => {
    setCurrentWorkingTask(task);
    if (task.presetId) setSelectedPresetId(task.presetId);
    if (task.aspectRatio) setSelectedRatioId(task.aspectRatio);
    if (task.sampleImages && task.sampleImages.length > 0) {
      setUploadedPhotos(task.sampleImages);
      const nextSlots: Record<number, string> = {};
      task.sampleImages.forEach((img, idx) => {
        nextSlots[idx] = img;
      });
      setSlotAssignments(nextSlots);
    }
    setActiveSubTab('studio');
    setExportNotice(`Đang làm nhiệm vụ: "${task.title}" (Giao cho: ${task.assignedStaff})`);
    setTimeout(() => setExportNotice(null), 4000);
  };

  // Filter tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (taskFilterStaff === 'MY_TASKS') {
        if (t.assignedStaff.trim().toLowerCase() !== currentUser.name.trim().toLowerCase()) return false;
      } else if (taskFilterStaff !== 'ALL') {
        if (t.assignedStaff !== taskFilterStaff) return false;
      }
      if (taskFilterStatus !== 'ALL' && t.status !== taskFilterStatus) return false;
      if (taskSearchQuery.trim()) {
        const q = taskSearchQuery.toLowerCase();
        const matchTitle = t.title.toLowerCase().includes(q);
        const matchPage = (t.pageName || '').toLowerCase().includes(q);
        const matchStaff = t.assignedStaff.toLowerCase().includes(q);
        if (!matchTitle && !matchPage && !matchStaff) return false;
      }
      return true;
    });
  }, [tasks, taskFilterStaff, taskFilterStatus, taskSearchQuery, currentUser]);

  // Task statistics
  const taskStats = useMemo(() => {
    return {
      total: tasks.length,
      pending: tasks.filter((t) => t.status === 'pending').length,
      inProgress: tasks.filter((t) => t.status === 'in_progress').length,
      completed: tasks.filter((t) => t.status === 'completed').length,
      myCount: tasks.filter((t) => t.assignedStaff.trim().toLowerCase() === currentUser.name.trim().toLowerCase()).length,
    };
  }, [tasks, currentUser]);

  return (
    <div className="w-full space-y-4 pb-12">
      {/* 1. THANH MENU CHÍNH & QUY TRÌNH KHOA HỌC 3 BƯỚC */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center space-x-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-rose-500 to-pink-600 flex items-center justify-center text-white shadow-md shadow-rose-500/20 shrink-0">
              <Image className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                  Bảng 9: Xưởng Ghép Ảnh Tự Động & Chia Việc Nhân Viên
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">
                  Logo mặc định: © CELEB24H.COM
                </span>
                {currentWorkingTask && (
                  <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                    <Clock className="w-3 h-3" />
                    <span>Đang làm: {currentWorkingTask.title.slice(0, 22)}...</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Quy trình 3 bước khoa học: <b>(1)</b> Hút ảnh từ Link Web / Tải ảnh máy & Chọn ảnh tương tự → <b>(2)</b> Tự ghép 2 Hàng (10 Khung 3 Ảnh 3:4 + 5 Story 9:16) → <b>(3)</b> Bàn chỉnh sửa chi tiết & Xuất ảnh.
              </p>
            </div>
          </div>

          {/* Cụm Menu Chuyển Chế Độ Chính & Liên Kết Sang Tab Viết Bài Web */}
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200/80 self-start lg:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setActiveSubTab('studio')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                activeSubTab === 'studio'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Xưởng Ghép Ảnh Tự Động</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('quiz')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                activeSubTab === 'quiz'
                  ? 'bg-gradient-to-r from-amber-500 to-rose-600 text-white shadow-xs'
                  : 'text-amber-900 bg-amber-50/80 hover:bg-white border border-amber-200/80'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              <span>🎯 Làm Ảnh Quiz Đố Vui (4 Ô A-B-C-D)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('tasks')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                activeSubTab === 'tasks'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Chia Việc Làm Ảnh</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  activeSubTab === 'tasks'
                    ? 'bg-white/25 text-white'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                {tasks.length}
              </span>
            </button>
            {onNavigateToTab && (
              <>
                <span className="text-slate-300 hidden sm:inline">|</span>
                <button
                  type="button"
                  onClick={() => onNavigateToTab('web_publish')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-all cursor-pointer flex items-center space-x-1"
                  title="Chuyển nhanh sang Tab Viết Bài Lên Web (celeb24h.com)"
                >
                  <Globe className="w-3.5 h-3.5 text-emerald-600" />
                  <span>✍️ Viết Bài Web →</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* THANH MENU QUY TRÌNH 3 BƯỚC KHOA HỌC (HIỂN THỊ KHI ĐANG Ở XƯỞNG GHÉP ẢNH) */}
        {activeSubTab === 'studio' && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider mr-1">
                Menu Quy Trình:
              </span>
              {[
                {
                  id: 'all' as const,
                  label: '⚡ Hiện Đầy Đủ Cả 3 Bước',
                  badge: 'Full',
                },
                {
                  id: 'step1_pool' as const,
                  label: 'Bước 1: Nguồn Ảnh & Hàng Chờ Tương Tự',
                  badge: `${uploadedPhotos.length} kho · ${pendingSimilarImages.length} chờ`,
                },
                {
                  id: 'step2_auto' as const,
                  label: 'Bước 2: Ghép Tự Động 2 Hàng (10 Khung 3 Ảnh + 5 Story 9:16)',
                  badge: '15 mẫu',
                },
                {
                  id: 'step3_editor' as const,
                  label: `Bước 3: Bàn Sửa Lớn, ${POST_3_PHOTO_PRESETS.length} Khung 3 Ảnh & Logo Nổi`,
                  badge: activeRatio.id,
                },
              ].map((step) => {
                const isActive = studioSectionFilter === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => {
                      setStudioSectionFilter(step.id);
                      if (step.id === 'step2_auto') {
                        setShowMultiFrameGallery(true);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                      isActive
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-slate-50 hover:bg-rose-50 text-slate-700 border-slate-200/90'
                    }`}
                  >
                    <span>{step.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-md text-[10px] font-black ${
                        isActive
                          ? 'bg-rose-500 text-white'
                          : 'bg-white text-slate-600 border border-slate-200'
                      }`}
                    >
                      {step.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Hiển thị nhanh trạng thái Logo mặc định & Nhãn góc */}
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setStudioSectionFilter('all');
                  setEditorSettingsTab('logo_cta');
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold cursor-pointer flex items-center gap-1"
                title="Bấm để mở phần chỉnh Logo Bản Quyền Nổi"
              >
                <Type className="w-3 h-3 text-rose-600" />
                <span>Logo: {showWatermark ? watermarkText : 'Đang tắt'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Thông báo thao tác / Export notification */}
        {exportNotice && (
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center justify-between animate-fadeIn">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{exportNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="text-emerald-700 hover:text-emerald-900 p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* ==================================================== */}
      {/* VIEW 1: XƯỞNG GHÉP ẢNH (COLLAGE STUDIO) */}
      {/* ==================================================== */}
      {activeSubTab === 'studio' && (
        <div className="space-y-5">
          {/* KHUNG BƯỚC 1 & BƯỚC 2 */}
          {(studioSectionFilter === 'all' ||
            studioSectionFilter === 'step1_pool' ||
            studioSectionFilter === 'step2_auto') && (
            <div className="bg-gradient-to-r from-rose-50/90 via-white to-indigo-50/70 rounded-2xl border-2 border-rose-200/90 shadow-xs p-4 sm:p-5 space-y-3.5">
              {(studioSectionFilter === 'all' || studioSectionFilter === 'step1_pool') && (
                <>
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
                        B1
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-black text-slate-900 flex flex-wrap items-center gap-2">
                          <span>Bước 1: Lấy Ảnh Từ Link Bài Viết, Tải Ảnh Máy & Hàng Chờ Ảnh Tương Tự</span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                            Hỗ trợ celeb24h.com & mọi web báo
                          </span>
                        </h3>
                        <p className="text-xs text-slate-600">
                          Dán link bài viết (hoặc tải ảnh từ máy lên kho), hệ thống tự bóc toàn bộ ảnh trong bài và tự tìm ảnh tương tự vào hàng chờ để bạn chọn vô kho tự ghép.
                        </p>
                      </div>
                    </div>

              {/* Chọn nhanh bài vừa đăng trên celeb24h.com */}
              {recentWpArticles.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-bold text-slate-600 whitespace-nowrap">
                    Bài mới trên web:
                  </span>
                  <select
                    value=""
                    onChange={(e) => {
                      const chosenLink = e.target.value;
                      if (chosenLink) {
                        setWebArticleUrl(chosenLink);
                        void handleExtractImagesFromWebLink(chosenLink);
                      }
                    }}
                    className="max-w-[260px] text-xs font-bold bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-slate-800 focus:outline-none focus:border-rose-500 cursor-pointer shadow-2xs"
                  >
                    <option value="">-- Chọn bài từ celeb24h.com để lấy ảnh ngay --</option>
                    {recentWpArticles.map((art) => (
                      <option key={art.id} value={art.link}>
                        #{art.id} [{art.employeeCode || 'Web'}] {art.title.slice(0, 48)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Hàng nhập Link Web + Yêu cầu ghép khung + Nút Lấy Ảnh & Tải Ảnh Từ Máy */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
              {/* Ô nhập Link bài viết */}
              <div className="lg:col-span-4 relative">
                <Link2 className="w-4 h-4 text-rose-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={webArticleUrl}
                  onChange={(e) => setWebArticleUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleExtractImagesFromWebLink();
                    }
                  }}
                  placeholder="Dán link bài viết web (VD: https://celeb24h.com/1159?H2000)..."
                  className="w-full pl-9 pr-8 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-2xs"
                />
                {webArticleUrl && (
                  <button
                    type="button"
                    onClick={() => setWebArticleUrl('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Ô nhập Yêu cầu ghép khung tùy ý */}
              <div className="lg:col-span-4 relative">
                <Wand2 className="w-4 h-4 text-indigo-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={customRequirementText}
                  onChange={(e) => setCustomRequirementText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (webArticleUrl.trim()) {
                        void handleExtractImagesFromWebLink();
                      } else {
                        applyCustomRequirementToStudio(
                          customRequirementText,
                          uploadedPhotos,
                          extractedArticleInfo?.title
                        );
                      }
                    }
                  }}
                  placeholder='Yêu cầu khung (VD: Ghép 3 ảnh khung tròn góc phải, nền đen, chữ "XEM NGAY")...'
                  className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-2xs"
                />
              </div>

              {/* Cụm nút: Lấy Ảnh & Tự Ghép + Tải Ảnh Từ Máy Lên Kho */}
              <div className="lg:col-span-4 flex items-center gap-2">
                <button
                  type="button"
                  disabled={isExtractingWeb}
                  onClick={() => void handleExtractImagesFromWebLink()}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition-all disabled:opacity-60 whitespace-nowrap"
                >
                  {isExtractingWeb ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Đang hút ảnh...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>Lấy Ảnh & Tự Ghép</span>
                    </>
                  )}
                </button>

                <label
                  title="Tải ảnh từ máy tính của bạn lên Kho Tự Ghép"
                  className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0"
                >
                  <Upload className="w-4 h-4" />
                  <span>Tải Ảnh Từ Máy Lên Kho</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={(e) => handleFileUpload(e, 'append')}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* Các nút chọn nhanh kiểu khung theo yêu cầu */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-extrabold text-slate-600 mr-1">
                  Yêu cầu ghép nhanh:
                </span>
                {[
                  { id: 'all_frames', label: `⭐ 10 Khung 3 Ảnh Đa Dạng (${favoritePresetIds.length}/10)` },
                  { id: 'circle_pip', label: '📰 3 Ảnh Tạp Chí + Chữ' },
                  { id: 'story_fb', label: '📱 Story FB 9:16 Viral' },
                  { id: 'feed_vertical', label: '📐 3 Ảnh Feed Dọc 4:5' },
                ].map((reqItem) => {
                  const isActive = selectedQuickRequirement === reqItem.id;
                  return (
                    <button
                      key={reqItem.id}
                      type="button"
                      onClick={() => {
                        setSelectedQuickRequirement(reqItem.id as any);
                        setShowMultiFrameGallery(true);
                        if (reqItem.id === 'all_frames' && favoritePresetIds[0]) {
                          setSelectedPresetId(favoritePresetIds[0]);
                          setSelectedRatioId('3:4');
                        } else if (reqItem.id === 'circle_pip') {
                          setSelectedPresetId('3-editorial-split-bottom-title');
                          setSelectedRatioId('3:4');
                        } else if (reqItem.id === 'story_fb') {
                          setSelectedPresetId('story-fb-before-after-classic');
                          setSelectedRatioId('9:16');
                        } else if (reqItem.id === 'feed_vertical') {
                          setSelectedPresetId(favoritePresetIds[0] || '3-right-hero-60-40');
                          setSelectedRatioId('4:5');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
                        isActive
                          ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                          : 'bg-white text-slate-700 hover:bg-rose-50 border-slate-200'
                      }`}
                    >
                      {reqItem.label}
                    </button>
                  );
                })}
              </div>

              {customRequirementText.trim() && (
                <button
                  type="button"
                  onClick={() =>
                    applyCustomRequirementToStudio(
                      customRequirementText,
                      uploadedPhotos,
                      extractedArticleInfo?.title
                    )
                  }
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                >
                  Áp dụng yêu cầu chữ ngay
                </button>
              )}
            </div>

            {/* Hiển thị lỗi hoặc thông tin bài viết vừa bóc tách */}
            {webExtractError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{webExtractError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setWebExtractError(null)}
                  className="text-red-600 hover:text-red-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {extractedArticleInfo && (
              <div className="p-2.5 rounded-xl bg-white/90 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-black text-[10px] shrink-0">
                    ĐÃ LẤY {extractedArticleInfo.imageCount} ẢNH TỪ WEB
                  </span>
                  <span className="font-extrabold text-slate-900 truncate">
                    {extractedArticleInfo.title}
                  </span>
                  <a
                    href={extractedArticleInfo.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 hover:underline inline-flex items-center gap-0.5 text-[11px] font-bold shrink-0"
                  >
                    <span>Mở bài gốc</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowWatermark(true);
                      setWatermarkText(extractedArticleInfo.title.slice(0, 46));
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px] cursor-pointer"
                  >
                    Chèn Tiêu Đề Bài Vào Ảnh
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMultiFrameGallery((prev) => !prev)}
                    className="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold text-[11px] cursor-pointer"
                  >
                    {showMultiFrameGallery ? 'Thu gọn bảng Đa Khung' : 'Hiện bảng Đa Khung'}
                  </button>
                </div>
              </div>
            )}

            {/* ================================================================================= */}
            {/* KHU VỰC KHO ẢNH TỰ GHÉP (TẢI TỪ MÁY LÊN KHO) & HÀNG CHỜ ẢNH TƯƠNG TỰ (CHỌN VÔ KHO) */}
            {/* ================================================================================= */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
              {/* CỘT 1 (6 COL): KHO ẢNH ĐANG DÙNG ĐỂ TỰ GHÉP + MỤC ĐẢO ẢNH GHÉP NGẪU NHIÊN ĐỂ CHỌN */}
              <div className="lg:col-span-6 bg-white/95 rounded-xl border border-emerald-200 p-3 space-y-2.5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-black uppercase">
                      Kho Tự Ghép ({activePoolPhotoIndices.length}/{uploadedPhotos.length} ảnh)
                    </span>
                    <span className="text-[11px] font-bold text-slate-700">
                      Bấm ảnh để Chọn/Bỏ hoặc Đặt #1
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {uploadedPhotos.length >= 2 && (
                      <button
                        type="button"
                        onClick={() => handleRandomizeAll8FramesRichly()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-rose-600 to-orange-500 hover:from-rose-700 hover:to-orange-600 text-white text-[11px] font-extrabold cursor-pointer shadow-2xs transition-all"
                        title="Đảo & tự ghép ngẫu nhiên toàn bộ ảnh trong kho thành 10 khung 3 ảnh khác nhau thật phong phú"
                      >
                        <Shuffle className="w-3 h-3" />
                        <span>🎲 Đảo Ghép Phong Phú 10 Khung</span>
                      </button>
                    )}

                    {uploadedPhotos.length >= 2 && (
                      <button
                        type="button"
                        onClick={handleShufflePoolPhotosOrder}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-[11px] font-bold cursor-pointer transition-colors"
                        title="Xáo trộn ngẫu nhiên thứ tự toàn bộ ảnh trong Kho Tự Ghép"
                      >
                        <RefreshCw className="w-3 h-3 text-emerald-700" />
                        <span>Đảo thứ tự kho</span>
                      </button>
                    )}

                    {uploadedPhotos.length > 0 && (
                      <>
                        <button
                          type="button"
                          disabled={isEnhancingBatch}
                          onClick={() => void handleEnhanceAllUploadedPhotos()}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50"
                          title="Chỉnh màu đẹp tự nhiên (khử ám, da hồng ấm trong trẻo) & làm nét HD (giữ nguyên 100% ảnh gốc) cho toàn bộ ảnh trong kho"
                        >
                          <Sparkles className={`w-3 h-3 text-indigo-600 ${isEnhancingBatch ? 'animate-spin' : ''}`} />
                          <span>
                            {isEnhancingBatch ? enhanceProgressLabel || 'Đang chỉnh...' : 'Màu Tự Nhiên & Nét HD'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEnhanceModalIndex(0)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold cursor-pointer transition-colors"
                          title="Mở bảng so sánh Trước / Sau để chỉnh màu tự nhiên & độ nét trực tiếp"
                        >
                          <Eye className="w-3 h-3 text-rose-600" />
                          <span>So sánh màu</span>
                        </button>
                      </>
                    )}

                    <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer shadow-2xs transition-colors">
                      <Upload className="w-3 h-3" />
                      <span>+ Tải Ảnh Máy</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        onChange={(e) => handleFileUpload(e, 'append')}
                        className="hidden"
                      />
                    </label>

                    <label
                      title="Xóa ảnh cũ và thay toàn bộ kho bằng ảnh tải từ máy lên"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold cursor-pointer transition-colors"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Thay Kho</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        onChange={(e) => handleFileUpload(e, 'replace')}
                        className="hidden"
                      />
                    </label>

                    {uploadedPhotos.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setUploadedPhotos([]);
                          setSlotAssignments({});
                          setMultiFrameCustomIndices({});
                          setExcludedPoolIndices([]);
                        }}
                        className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold cursor-pointer"
                        title="Xóa trống kho ảnh"
                      >
                        Xóa kho
                      </button>
                    )}
                  </div>
                </div>

                {/* Danh sách ảnh trong Kho Tự Ghép (hỗ trợ tích chọn/bỏ chọn để tham gia tự ghép ngẫu nhiên) */}
                {uploadedPhotos.length > 0 ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 scrollbar-thin">
                      {uploadedPhotos.map((photo, idx) => {
                        const isExcluded = excludedPoolIndices.includes(idx);
                        return (
                          <div
                            key={`pool-${idx}`}
                            className={`relative group shrink-0 w-20 h-20 rounded-xl overflow-hidden border-2 transition-all shadow-2xs ${
                              isExcluded
                                ? 'border-slate-300 opacity-45 grayscale bg-slate-100'
                                : idx === 0
                                ? 'border-amber-500 ring-2 ring-amber-400/30 bg-slate-100'
                                : 'border-emerald-300 hover:border-emerald-600 bg-slate-100'
                            }`}
                          >
                            <img
                              src={photo}
                              alt={`Kho #${idx + 1}`}
                              onClick={() => {
                                setExcludedPoolIndices((prev) =>
                                  prev.includes(idx)
                                    ? prev.filter((i) => i !== idx)
                                    : [...prev, idx]
                                );
                              }}
                              className="w-full h-full object-cover cursor-pointer"
                              title={
                                isExcluded
                                  ? 'Ảnh này đang tạm tắt khỏi tự ghép. Bấm để bật lại!'
                                  : 'Bấm vào ảnh để bật/tắt tham gia đảo ngẫu nhiên 8 khung'
                              }
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setExcludedPoolIndices((prev) =>
                                  prev.includes(idx)
                                    ? prev.filter((i) => i !== idx)
                                    : [...prev, idx]
                                );
                              }}
                              className={`absolute top-1 left-1 text-[9px] font-black px-1.5 py-0.2 rounded cursor-pointer flex items-center gap-0.5 ${
                                isExcluded
                                  ? 'bg-slate-700 text-slate-200'
                                  : idx === 0
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-emerald-700/90 text-white'
                              }`}
                              title="Bấm để tích chọn / bỏ chọn ảnh này khi tự ghép ngẫu nhiên"
                            >
                              <span>{isExcluded ? '☐' : '☑'}</span>
                              <span>#{idx + 1}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setUploadedPhotos((prev) => prev.filter((_, i) => i !== idx))
                              }
                              title="Xóa ảnh này khỏi kho"
                              className="absolute top-1 right-1 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center text-[10px] font-black opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                            >
                              ×
                            </button>
                            {enhancedOriginalsMap[photo] && (
                              <span
                                className="absolute bottom-6 left-1 px-1 py-0.2 rounded bg-emerald-600/90 text-white text-[8px] font-black pointer-events-none"
                                title="Đã làm nét & tối ưu HD"
                              >
                                HD✨
                              </span>
                            )}
                            <div className="absolute inset-x-0 bottom-0 bg-black/75 p-1 flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={() => void handleEnhanceSinglePhotoByIndex(idx)}
                                className="px-1 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-black cursor-pointer"
                                title="Làm nét & làm đẹp riêng ảnh này"
                              >
                                ✨
                              </button>
                              {idx !== 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUploadedPhotos((prev) => {
                                      const next = [
                                        prev[idx],
                                        ...prev.filter((_, i) => i !== idx),
                                      ];
                                      setSlotAssignments((oldSlots) => {
                                        const updated = { ...oldSlots };
                                        activePreset.slots.forEach((slot, sIdx) => {
                                          updated[slot.id] =
                                            next[sIdx % Math.max(1, next.length)] || '';
                                        });
                                        return updated;
                                      });
                                      return next;
                                    });
                                    setExcludedPoolIndices((prev) => prev.filter((i) => i !== idx));
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-black cursor-pointer"
                                  title="Đưa ảnh này lên vị trí #1 để làm ảnh chính cho toàn bộ mẫu ghép"
                                >
                                  Đặt #1
                                </button>
                              )}
                              <button
                                type="button"
                                data-keep-slot-selection="true"
                                onClick={() => {
                                  const targetSlot = activeSlotId !== null ? activeSlotId : 0;
                                  setSlotAssignments((prev) => ({ ...prev, [targetSlot]: photo }));
                                }}
                                className="px-1.5 py-0.5 rounded bg-white text-slate-900 text-[9px] font-black cursor-pointer"
                                title="Gán vào ô đang chọn ở bàn chỉnh sửa"
                              >
                                Gán ô
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* MỤC ĐẢO ẢNH GHÉP NGẪU NHIÊN ĐỂ CHỌN & TỰ GHÉP CHO PHONG PHÚ 8 KHUNG */}
                    {uploadedPhotos.length >= 2 && (
                      <div className="rounded-xl bg-gradient-to-r from-emerald-50/90 via-teal-50/80 to-amber-50/80 border border-emerald-200/90 p-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black">
                              🎲 ĐẢO ẢNH NGẪU NHIÊN ({randomComboPacks.length} BỘ ĐỀ XUẤT)
                            </span>
                            <span className="text-[11px] font-bold text-slate-700">
                              Chọn bộ ảnh bất kỳ hoặc bấm Tự Ghép Phong Phú 10 Khung 3 Ảnh
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleRandomizeAll8FramesRichly('diverse_8_frames')}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold cursor-pointer border transition-all ${
                                poolDistributionMode === 'diverse_8_frames'
                                  ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                                  : 'bg-white hover:bg-emerald-50 text-emerald-900 border-emerald-300'
                              }`}
                              title="Mỗi khung trong 10 khung 3 ảnh sẽ tự động lấy 1 tổ hợp ảnh ngẫu nhiên khác nhau từ kho để phong phú nhất"
                            >
                              ✨ Tự Ghép 10 Khung Khác Nhau
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRandomizeAll8FramesRichly('hero_lock_random')}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold cursor-pointer border transition-all ${
                                poolDistributionMode === 'hero_lock_random'
                                  ? 'bg-amber-500 text-white border-amber-600 shadow-2xs'
                                  : 'bg-white hover:bg-amber-50 text-amber-900 border-amber-300'
                              }`}
                              title="Giữ cố định Ảnh #1 làm ảnh chính và đảo ngẫu nhiên các ảnh phụ khác nhau cho 8 khung"
                            >
                              📌 Giữ Ảnh #1 + Đảo Ảnh Phụ
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                generateFreshRandomComboPacks(
                                  poolDistributionMode === 'hero_lock_random',
                                  true
                                )
                              }
                              className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold cursor-pointer shadow-2xs flex items-center gap-1"
                              title="Quay ngẫu nhiên 8 tổ hợp ảnh mới từ Kho Tự Ghép và cập nhật ngay xuống 8 khung"
                            >
                              <Shuffle className="w-2.5 h-2.5" />
                              <span>Đảo Loạt Mới</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowRandomComboPicker((prev) => !prev)}
                              className="px-1.5 py-0.5 rounded-md bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold cursor-pointer"
                            >
                              {showRandomComboPicker ? 'Thu gọn' : 'Hiện 8 bộ'}
                            </button>
                          </div>
                        </div>

                        {showRandomComboPicker && randomComboPacks.length > 0 && (
                          <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 scrollbar-thin">
                            {randomComboPacks.map((combo, packIdx) => {
                              const isSelectedPack = activeSelectedComboIdx === packIdx;
                              return (
                                <div
                                  key={`combo-pack-${packIdx}-${combo.join('-')}`}
                                  className={`shrink-0 rounded-xl border p-1.5 bg-white shadow-2xs transition-all flex flex-col gap-1 ${
                                    isSelectedPack
                                      ? 'border-rose-600 ring-2 ring-rose-500/25 bg-rose-50/30'
                                      : 'border-emerald-200 hover:border-rose-400'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-900 text-[9px] font-black">
                                      Bộ #{packIdx + 1}
                                    </span>
                                    <span className="text-[9px] font-mono font-bold text-slate-500">
                                      {combo.slice(0, 3).map((i) => `#${i + 1}`).join('•')}
                                    </span>
                                  </div>

                                  {/* 3 ảnh thu nhỏ trong Tổ hợp ngẫu nhiên */}
                                  <div
                                    onClick={() =>
                                      handleApplySelectedComboPack(combo, packIdx, 'all_8_frames')
                                    }
                                    className="flex items-center gap-1 cursor-pointer"
                                    title="Bấm để áp bộ ảnh ngẫu nhiên này vào toàn bộ 8 khung & Bàn sửa"
                                  >
                                    {combo.slice(0, 3).map((photoIndex, subIdx) => (
                                      <div
                                        key={`sub-${subIdx}`}
                                        className="relative w-10 h-10 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shrink-0"
                                      >
                                        {uploadedPhotos[photoIndex] && (
                                          <img
                                            src={uploadedPhotos[photoIndex]}
                                            alt=""
                                            className="w-full h-full object-cover"
                                          />
                                        )}
                                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-white text-[8px] font-black leading-tight">
                                          #{photoIndex + 1}
                                        </span>
                                      </div>
                                    ))}
                                  </div>

                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleApplySelectedComboPack(combo, packIdx, 'all_8_frames')
                                      }
                                      className="flex-1 py-0.5 px-1.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[9px] font-black cursor-pointer text-center"
                                      title="Dùng bộ ảnh này tự ghép cho cả 8 khung để chọn kiểu khung ưng ý"
                                    >
                                      Ghép 8 khung
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleApplySelectedComboPack(combo, packIdx, 'single_frame')
                                      }
                                      className="py-0.5 px-1.5 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-[9px] font-black cursor-pointer"
                                      title={`Gán riêng bộ ảnh này vào Khung #${packIdx + 1}`}
                                    >
                                      Khung #{packIdx + 1}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-4 px-3 text-center text-xs text-slate-500 border border-dashed border-emerald-300 rounded-lg bg-emerald-50/30">
                    Kho đang trống. Hãy dán Link bài viết hoặc bấm <b>&quot;+ Tải Ảnh Máy&quot;</b> (hoặc nhấn Ctrl+V dán ảnh) để đưa ảnh vào kho tự ghép!
                  </div>
                )}
              </div>

              {/* CỘT 2 (6 COL): HÀNG CHỜ ẢNH TƯƠNG TỰ TỰ ĐỘNG TÌM (CHỜ CHỌN VÔ KHO TỰ GHÉP) */}
              <div className="lg:col-span-6 bg-indigo-50/70 rounded-xl border border-indigo-200 p-3 space-y-2 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-black uppercase">
                      Hàng Chờ Ảnh Tương Tự ({pendingSimilarImages.length})
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold">
                      Ưu tiên Pinterest.com
                    </span>
                    <span className="text-[11px] font-bold text-indigo-950">
                      Bấm chọn để đưa vô Kho Tự Ghép
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {pendingSimilarImages.length > 0 && (
                      <button
                        type="button"
                        onClick={handleSelectAllSimilarToPool}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer shadow-2xs"
                      >
                        ✅ Chọn Tất Cả Vô Kho ({pendingSimilarImages.length})
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isSearchingSimilar}
                      onClick={() =>
                        void handleSearchSimilarImagesToQueue({
                          replaceQueue: pendingSimilarImages.length > 0,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold cursor-pointer shadow-2xs disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${isSearchingSimilar ? 'animate-spin' : ''}`}
                      />
                      <span>
                        {isSearchingSimilar
                          ? 'Đang tìm...'
                          : pendingSimilarImages.length > 0
                          ? '🔄 Tìm Loạt Tương Tự Khác'
                          : '🔍 Tìm Ảnh Tương Tự'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Thanh nhập từ khóa nhân vật / chủ đề để tìm ảnh tương tự theo ý muốn */}
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-indigo-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={similarSearchQuery}
                      onChange={(e) => setSimilarSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSearchSimilarImagesToQueue({
                            customQueryOverride: similarSearchQuery,
                            replaceQueue: false,
                          });
                        }
                      }}
                      placeholder="Nhập tên diễn viên muốn tìm trên Pinterest.com (hoặc để trống tự đọc từ bài)..."
                      className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-white border border-indigo-200 text-[11px] font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                    />
                    {similarSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setSimilarSearchQuery('')}
                        title="Xóa tên diễn viên để tự đọc từ bài viết"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs font-black cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isSearchingSimilar}
                    onClick={() =>
                      void handleSearchSimilarImagesToQueue({
                        customQueryOverride: similarSearchQuery,
                        replaceQueue: false,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-100 text-indigo-800 border border-indigo-300 text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    + Tìm thêm
                  </button>
                </div>

                {detectedSimilarActors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold text-indigo-900">Nhân vật đọc từ bài:</span>
                    {detectedSimilarActors.map((actorName) => {
                      const isSelected =
                        similarSearchQuery.trim().toLowerCase() === actorName.toLowerCase();
                      return (
                        <button
                          key={actorName}
                          type="button"
                          disabled={isSearchingSimilar}
                          onClick={() =>
                            void handleSearchSimilarImagesToQueue({
                              customQueryOverride: actorName,
                              replaceQueue: false,
                            })
                          }
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                            isSelected
                              ? 'bg-indigo-600 text-white border-indigo-700'
                              : 'bg-white text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                          }`}
                        >
                          {actorName}
                        </button>
                      );
                    })}
                  </div>
                )}

                {similarSearchNotice && (
                  <div className="text-[11px] font-semibold text-indigo-900 bg-white/80 px-2.5 py-1 rounded-lg border border-indigo-200/80">
                    {similarSearchNotice}
                  </div>
                )}

                {/* Danh sách ảnh tương tự đang nằm trong hàng chờ */}
                {pendingSimilarImages.length > 0 ? (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 scrollbar-thin">
                    {pendingSimilarImages.map((item, idx) => (
                      <div
                        key={`sim-${idx}-${item.url}`}
                        className="relative group shrink-0 w-24 rounded-xl overflow-hidden border-2 border-indigo-200 hover:border-indigo-600 bg-white shadow-2xs flex flex-col"
                      >
                        <div className="relative w-full h-16 bg-slate-100 overflow-hidden">
                          <img
                            src={item.url}
                            alt={item.alt}
                            className="w-full h-full object-cover"
                            onError={() => {
                              setPendingSimilarImages((prev) =>
                                prev.filter((x) => x.url !== item.url)
                              );
                            }}
                          />
                          {(item.source === 'pinterest' || /pinimg\.com|pinterest\./i.test(item.url)) && (
                            <span className="absolute top-1 left-1 px-1 py-0.2 rounded bg-rose-600/90 text-white text-[8px] font-black tracking-tight shadow-xs">
                              Pinterest
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setRejectedSimilarUrls((prev) => [...prev, item.url]);
                              setPendingSimilarImages((prev) =>
                                prev.filter((x) => x.url !== item.url)
                              );
                            }}
                            title="Bỏ qua ảnh này"
                            className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/70 hover:bg-red-600 text-white flex items-center justify-center text-[10px] font-black cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                        <div className="p-1 flex items-center gap-1 bg-white">
                          <button
                            type="button"
                            onClick={() => handleSelectSimilarToPool(item, false)}
                            className="flex-1 py-0.5 px-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[9px] font-black cursor-pointer text-center truncate"
                            title="Chọn đưa ảnh này vào Kho Tự Ghép"
                          >
                            + Vô kho
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectSimilarToPool(item, true)}
                            className="py-0.5 px-1 rounded bg-amber-400 hover:bg-amber-500 text-slate-950 text-[9px] font-black cursor-pointer shrink-0"
                            title="Chọn làm ảnh #1 chính cho toàn bộ mẫu ghép"
                          >
                            #1
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-3 px-3 text-center text-[11px] text-indigo-800/80 border border-dashed border-indigo-300 rounded-lg bg-white/50">
                    {isSearchingSimilar
                      ? '⏳ Hệ thống đang ưu tiên tìm ảnh tương tự trên Pinterest.com...'
                      : 'Khi bạn bấm "Lấy Ảnh & Tự Ghép" (hoặc bấm "🔍 Tìm Ảnh Tương Tự"), hệ thống sẽ ưu tiên tìm ảnh từ Pinterest.com hiện vào hàng chờ tại đây để bạn chọn vô kho tự ghép!'}
                  </div>
                )}
              </div>
            </div>
                </>
              )}

            {/* BỘ SƯU TẬP KHUNG GHÉP TỰ ĐỘNG 2 HÀNG: HÀNG 1 (8 MẪU BÀI VIẾT 3:4) + HÀNG 2 (4 MẪU STORY 9:16) */}
            {(studioSectionFilter === 'all' || studioSectionFilter === 'step2_auto') &&
              showMultiFrameGallery &&
              uploadedPhotos.length > 0 && (
              <div className="pt-2 border-t border-rose-200/60 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-black text-slate-800 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-rose-600 text-white flex items-center justify-center font-black text-[10px]">
                      B2
                    </span>
                    <span>
                      Bước 2: Ghép Ảnh Tự Động 2 Hàng — Hàng 1 (10 Khung 3 Ảnh • Mặc định 3:4) & Hàng 2 (5 Mẫu Story • Mặc định 9:16)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                      <button
                        type="button"
                        onClick={() => handleRandomizeAll8FramesRichly('diverse_8_frames')}
                        className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer transition-all ${
                          poolDistributionMode === 'diverse_8_frames'
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'text-slate-700 hover:text-slate-900'
                        }`}
                        title="Tự động chia các bộ ảnh khác nhau từ Kho Tự Ghép vào 10 khung 3 ảnh để mỗi khung phong phú nhất"
                      >
                        🎲 10 Khung Khác Nhau (Phong Phú)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRandomizeAll8FramesRichly('hero_lock_random')}
                        className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer transition-all ${
                          poolDistributionMode === 'hero_lock_random'
                            ? 'bg-amber-500 text-white shadow-2xs'
                            : 'text-slate-700 hover:text-slate-900'
                        }`}
                        title="Giữ Ảnh #1 làm ảnh chính ở mọi khung, chỉ đảo ngẫu nhiên các ảnh phụ / ảnh tròn"
                      >
                        📌 Giữ #1 + Đảo Ảnh Phụ
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRandomizeAll8FramesRichly('same_set')}
                        className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer transition-all ${
                          poolDistributionMode === 'same_set'
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'text-slate-700 hover:text-slate-900'
                        }`}
                        title="Dùng chung 1 bộ ảnh cho cả 8 khung để dễ so sánh bố cục"
                      >
                        🔢 Cùng Bộ Ảnh
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowFavoriteManager((prev) => !prev)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                        showFavoriteManager
                          ? 'bg-amber-500 text-white border-amber-600 shadow-2xs'
                          : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                      }`}
                    >
                      <Settings2 className="w-3 h-3" />
                      <span>{showFavoriteManager ? 'Đóng chọn mẫu' : '⭐ Chọn 10 Mẫu Bài & 5 Mẫu Story'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRandomizeAll8FramesRichly()}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-gradient-to-r from-rose-600 to-orange-500 hover:from-rose-700 hover:to-orange-600 text-white text-[11px] font-extrabold cursor-pointer shadow-xs transition-all"
                      title="Đảo ngẫu nhiên tổ hợp ảnh mới từ Kho Tự Ghép cho toàn bộ 10 khung Bài Viết & 5 khung Story"
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>🎲 Đảo Ngẫu Nhiên Khung</span>
                    </button>

                    <button
                      type="button"
                      id="btn-batch-download-all"
                      disabled={Boolean(batchExportState)}
                      onClick={() => void handleBatchDownloadGallery('all', 'zip')}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-black cursor-pointer shadow-xs transition-all tabular-nums"
                      title="Tải về toàn bộ tất cả các mẫu Bài Viết & Story cùng 1 lúc thành 1 file ZIP nét 2K (giữ nguyên vị trí đã chọn)"
                    >
                      {batchExportState?.scope === 'all' ? (
                        <>
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          <span>
                            Đang tải {batchExportState.current}/{batchExportState.total}...
                          </span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3 h-3" />
                          <span>
                            Tải Tất Cả ({multiFrameVariations.length + storyFrameVariations.length} Mẫu)
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* BẢNG TÙY CHỈNH NHANH 10 MẪU BÀI VIẾT + 5 MẪU STORY */}
                {showFavoriteManager && (
                  <div className="p-3 rounded-xl bg-amber-50/90 border border-amber-300 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                          <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                          <span>Thiết Lập 10 Mẫu Bài Viết (3:4) & 5 Mẫu Story (9:16)</span>
                        </p>
                        <p className="text-[11px] text-amber-800">
                          Chọn mẫu cho từng ô bên dưới. Hệ thống tự động lưu lại theo tài khoản của bạn.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleResetDefaultFavorites}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold cursor-pointer"
                      >
                        Khôi phục mặc định (10 + 5 mẫu)
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-extrabold text-amber-950">
                        Hàng 1 — 10 Mẫu Khung 3 Ảnh Đa Dạng Cho Bài Viết (Mặc định 3:4):
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
                        {Array.from({ length: 10 }).map((_, idx) => {
                          const currentId =
                            favoritePresetIds[idx] ||
                            POST_3_PHOTO_PRESETS[idx]?.id ||
                            POST_3_PHOTO_PRESETS[0].id;
                          return (
                            <div
                              key={idx}
                              className="flex items-center gap-1.5 bg-white p-1.5 rounded-lg border border-amber-200 shadow-2xs"
                            >
                              <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white font-black text-[10px] shrink-0">
                                #{idx + 1}
                              </span>
                              <select
                                value={currentId}
                                onChange={(e) => handleReplaceFavoriteSlot(idx, e.target.value)}
                                className="w-full text-[11px] font-bold text-slate-800 bg-transparent focus:outline-none cursor-pointer truncate"
                              >
                                {POST_3_PHOTO_PRESETS.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-1 border-t border-amber-200/80">
                      <div className="text-[11px] font-extrabold text-indigo-950">
                        Hàng 2 — 5 Mẫu Ảnh Story (Mặc định 9:16):
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2">
                        {Array.from({ length: 5 }).map((_, idx) => {
                          const currentId =
                            favoriteStoryPresetIds[idx] ||
                            AUTO_STORY_FRAME_IDS[idx]?.presetId ||
                            COLLAGE_PRESETS[0].id;
                          return (
                            <div
                              key={idx}
                              className="flex items-center gap-1.5 bg-white p-1.5 rounded-lg border border-indigo-200 shadow-2xs"
                            >
                              <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white font-black text-[10px] shrink-0">
                                Story #{idx + 1}
                              </span>
                              <select
                                value={currentId}
                                onChange={(e) => handleReplaceStorySlot(idx, e.target.value)}
                                className="w-full text-[11px] font-bold text-slate-800 bg-transparent focus:outline-none cursor-pointer truncate"
                              >
                                {STORY_NO_CIRCLE_PRESETS.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.photoCount} ảnh)
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Chỉ hiện thanh di chuyển ảnh tròn nếu có mẫu dùng khung tròn */}
                {multiFrameVariations.some((m) => m.preset.hasCircleAccent) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-50/90 border border-rose-200/80">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-950">
                      <Move className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span>
                        Di chuyển Ảnh Tròn (tránh che mặt ảnh sau):{' '}
                        <span className="font-normal text-rose-800">
                          Kéo trực tiếp hình tròn bằng chuột trên từng khung hoặc bấm nhảy góc nhanh:
                        </span>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          { id: 'top_left', label: '↖ Góc Trái Trên' },
                          { id: 'top_right', label: '↗ Góc Phải Trên' },
                          { id: 'bottom_left', label: '↙ Góc Trái Dưới' },
                          { id: 'bottom_right', label: '↘ Góc Phải Dưới' },
                          { id: 'bottom_center', label: '⬇ Giữa Dưới' },
                          { id: 'center', label: '⏺ Giữa' },
                        ] as const
                      ).map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => handleApplyGlobalCircleSnap(btn.id)}
                          className="px-2 py-0.5 rounded-md bg-white hover:bg-rose-600 hover:text-white text-slate-700 border border-rose-200 text-[10px] font-bold transition-colors cursor-pointer shadow-2xs"
                          title={`Đưa tất cả ảnh tròn về ${btn.label}`}
                        >
                          {btn.label}
                        </button>
                      ))}
                      <span className="text-rose-300 mx-0.5">|</span>
                      <button
                        type="button"
                        onClick={() => handleApplyGlobalCircleSnap('smaller')}
                        className="px-2 py-0.5 rounded-md bg-white hover:bg-slate-800 hover:text-white text-slate-700 border border-slate-300 text-[10px] font-bold cursor-pointer"
                        title="Thu nhỏ kích thước vòng tròn để đỡ che ảnh nền"
                      >
                        Thu nhỏ (-)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyGlobalCircleSnap('larger')}
                        className="px-2 py-0.5 rounded-md bg-white hover:bg-slate-800 hover:text-white text-slate-700 border border-slate-300 text-[10px] font-bold cursor-pointer"
                        title="Phóng to kích thước vòng tròn"
                      >
                        To hơn (+)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyGlobalCircleSnap('reset')}
                        className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 text-[10px] font-bold cursor-pointer"
                        title="Khôi phục vị trí & kích thước vòng tròn mặc định"
                      >
                        ↺ Mặc định
                      </button>
                    </div>
                  </div>
                )}

                {/* ========================================================= */}
                {/* HÀNG 1: 10 MẪU KHUNG 3 ẢNH ĐA DẠNG CHO BÀI VIẾT (3:4)     */}
                {/* ========================================================= */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black uppercase tracking-wide">
                        Hàng 1
                      </span>
                      <span className="text-xs font-extrabold text-slate-800">
                        {multiFrameVariations.length} Mẫu Khung 3 Ảnh Cho Bài Viết
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold font-mono">
                        Ưu tiên 100% khung 3 ảnh • 3:4 Nét 2K (1620×2160)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        id="btn-batch-download-post"
                        disabled={Boolean(batchExportState)}
                        onClick={() => void handleBatchDownloadGallery('post', 'zip')}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-[11px] font-black cursor-pointer shadow-xs transition-colors tabular-nums"
                        title={`Tải cùng lúc toàn bộ ${multiFrameVariations.length} mẫu bài viết 3:4 nét 2K vào 1 file .ZIP (giữ nguyên toàn bộ vị trí ảnh đã chọn)`}
                      >
                        {batchExportState?.scope === 'post' && batchExportState.delivery === 'zip' ? (
                          <>
                            <RefreshCw className="w-3 h-3 animate-spin" />
                            <span>
                              Đang xuất {batchExportState.current}/{batchExportState.total}...
                            </span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3 h-3" />
                            <span>Tải Tất Cả {multiFrameVariations.length} Mẫu (.ZIP)</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        id="btn-batch-download-post-files"
                        disabled={Boolean(batchExportState)}
                        onClick={() => void handleBatchDownloadGallery('post', 'files')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 disabled:opacity-60 text-rose-700 border border-rose-300 text-[11px] font-extrabold cursor-pointer transition-colors tabular-nums"
                        title={`Lưu rời từng ảnh PNG nét 2K cho cả ${multiFrameVariations.length} mẫu (chọn 1 thư mục để lưu thẳng nếu trình duyệt hỗ trợ)`}
                      >
                        {batchExportState?.scope === 'post' && batchExportState.delivery === 'files' ? (
                          <>
                            <RefreshCw className="w-3 h-3 animate-spin" />
                            <span>
                              Đang lưu {batchExportState.current}/{batchExportState.total}...
                            </span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3 h-3" />
                            <span>Tải Rời {multiFrameVariations.length} Ảnh</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 2xl:grid-cols-10 gap-2.5">
                    {multiFrameVariations.map((item, idx) => {
                      const offsetKey = `post-${idx}-${item.preset.id}`;
                      const { variationSlots, usedPhotoIndices } = getFrameVariationSlotsAndIndices(
                        offsetKey,
                        item.preset,
                        idx
                      );
                      const circleSlot = item.preset.slots.find((s) => s.shape === 'circle');
                      const cardCircleOverride = multiFrameCircleOverrides[offsetKey];
                      const cardCircleMap: Record<number, CircleSlotOverride> =
                        circleSlot && cardCircleOverride
                          ? { [circleSlot.id]: cardCircleOverride }
                          : {};
                      const ratioAspect = item.ratio.exportWidth / item.ratio.exportHeight;
                      const isCurrentPreset =
                        selectedPresetId === item.preset.id && selectedRatioId === item.ratio.id;
                      const isBusy = exportingPresetId === item.preset.id;

                      return (
                        <div
                          key={`post-${item.preset.id}-${idx}`}
                          className={`rounded-xl border p-2 bg-white flex flex-col justify-between transition-all ${
                            isCurrentPreset
                              ? 'border-rose-600 ring-2 ring-rose-500/20 shadow-sm'
                              : 'border-slate-200 hover:border-rose-300'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 font-black text-[9px] shrink-0">
                                #{idx + 1}
                              </span>
                              {selectedQuickRequirement === 'all_frames' ? (
                                <select
                                  value={item.preset.id}
                                  onChange={(e) => {
                                    const newId = e.target.value;
                                    handleReplaceFavoriteSlot(idx, newId);
                                    setSelectedPresetId(newId);
                                    setSelectedRatioId('3:4');
                                  }}
                                  title="Đổi sang kiểu khung 3 ảnh khác cho ô này"
                                  className="flex-1 min-w-0 text-[10px] font-extrabold text-slate-800 bg-slate-50 hover:bg-amber-50 border border-slate-200 rounded px-1 py-0.5 cursor-pointer truncate"
                                >
                                  {POST_3_PHOTO_PRESETS.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span
                                  className="text-[10px] font-extrabold text-slate-800 truncate"
                                  title={item.badge}
                                >
                                  {item.badge}
                                </span>
                              )}
                              <span className="text-[9px] font-mono font-bold px-1 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                                {item.ratio.id}
                              </span>
                            </div>

                            {/* Bản xem trước trực tiếp (Live Mini Collage - Chuẩn 3:4) */}
                            <div
                              onClick={() => {
                                if (suppressNextCardClickRef.current) return;
                                setActiveGalleryOffsetKey(offsetKey);
                                setSelectedPresetId(item.preset.id);
                                setSelectedRatioId(item.ratio.id);
                                setSlotAssignments(variationSlots);
                                setSlotTransforms(multiFrameSlotTransforms[offsetKey] || {});
                                setMainCircleOverrides(cardCircleMap);
                              }}
                              style={{
                                aspectRatio: '3/4',
                                background: selectedBackground.value,
                              }}
                              className="w-full rounded-lg relative overflow-hidden border border-slate-200 cursor-pointer group select-none"
                              title={
                                circleSlot
                                  ? 'Kéo trực tiếp ảnh tròn để di chuyển khỏi che mặt • Bấm vào nền để mở xuống bàn chỉnh sửa lớn'
                                  : 'Bấm để mở khung bài viết 3:4 này xuống bàn chỉnh sửa lớn'
                              }
                            >
                              {item.preset.slots.map((slot) => {
                                const photoSrc = variationSlots[slot.id];
                                const isCircle = slot.shape === 'circle';
                                const eff = getEffectiveSlotBounds(
                                  slot,
                                  ratioAspect,
                                  isCircle ? cardCircleOverride : undefined
                                );
                                const isDraggingThisCircle =
                                  isCircle && activeCircleDragKey === offsetKey;
                                const savedTransform = multiFrameSlotTransforms[offsetKey]?.[slot.id];

                                return (
                                  <div
                                    key={slot.id}
                                    onMouseDown={
                                      isCircle
                                        ? (e) =>
                                            handleStartGalleryCircleDrag(e, offsetKey, slot.id)
                                        : undefined
                                    }
                                    onClick={
                                      isCircle
                                        ? (e) => {
                                            e.stopPropagation();
                                          }
                                        : undefined
                                    }
                                    style={{
                                      left: `calc(${eff.x}% + 1.5px)`,
                                      top: `calc(${eff.y}% + 1.5px)`,
                                      width: `calc(${eff.width}% - 3px)`,
                                      height: `calc(${eff.height}% - 3px)`,
                                      borderRadius: isCircle ? '9999px' : '4px',
                                      zIndex: isCircle ? 25 : slot.zIndex || 1,
                                      border: isCircle
                                        ? isDraggingThisCircle
                                          ? '2.5px solid #f59e0b'
                                          : '2px solid #FFFFFF'
                                        : 'none',
                                      boxShadow: isCircle
                                        ? '0 4px 12px rgba(0,0,0,0.35)'
                                        : 'none',
                                    }}
                                    className={`absolute overflow-hidden bg-slate-200 ${
                                      isCircle
                                        ? 'cursor-grab active:cursor-grabbing hover:ring-2 hover:ring-amber-400 group/circle'
                                        : ''
                                    }`}
                                    title={
                                      isCircle
                                        ? 'Giữ chuột và kéo để di chuyển ảnh tròn khỏi che các ảnh phía sau'
                                        : undefined
                                    }
                                  >
                                    {photoSrc && (
                                      <img
                                        src={photoSrc}
                                        alt=""
                                        draggable={false}
                                        style={
                                          savedTransform
                                            ? {
                                                transform: `scale(${savedTransform.scale || 1}) translate(${savedTransform.panX || 0}%, ${savedTransform.panY || 0}%) rotate(${savedTransform.rotate || 0}deg)`,
                                              }
                                            : undefined
                                        }
                                        className="w-full h-full object-cover pointer-events-none select-none"
                                      />
                                    )}
                                    {slot.badge?.text && (
                                      <span
                                        style={{
                                          top: `${slot.badge.topOffsetPercent ?? (slot.badge.style === 'pill' ? 4 : 0)}%`,
                                          left: `${slot.badge.leftOffsetPercent ?? (slot.badge.style === 'pill' ? 3 : 0)}%`,
                                          backgroundColor: slot.badge.bg || '#FFFFFF',
                                          color: slot.badge.textColor || '#EF0000',
                                        }}
                                        className={`absolute z-20 pointer-events-none select-none font-black uppercase leading-none px-1 py-0.5 text-[7px] ${
                                          slot.badge.style === 'pill' ? 'rounded-full' : ''
                                        }`}
                                      >
                                        {slot.badge.text}
                                      </span>
                                    )}
                                    {isCircle && (
                                      <div className="absolute inset-x-0 bottom-0 bg-black/60 text-white text-[8px] font-bold py-0.5 text-center opacity-0 group-hover/circle:opacity-100 transition-opacity pointer-events-none flex items-center justify-center gap-0.5">
                                        <Move className="w-2.5 h-2.5 text-amber-300" />
                                        <span>Kéo di chuyển</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}

                              {item.preset.dividerBadge?.enabled &&
                                item.preset.dividerBadge.showDividerLine && (
                                  <div
                                    style={{
                                      top: `${item.preset.dividerBadge.positionYPercent ?? 50}%`,
                                      backgroundColor:
                                        item.preset.dividerBadge.dividerLineColor || '#FFFFFF',
                                      height: '2px',
                                    }}
                                    className="absolute left-0 right-0 -translate-y-1/2 z-20 pointer-events-none"
                                  />
                                )}

                              {showWatermark && watermarkText.trim() && (
                                <div
                                  style={{
                                    opacity: Math.max(0.18, Math.min(1, watermarkOpacity / 100)),
                                    ...(watermarkPosition === 'center'
                                      ? {
                                          top: '50%',
                                          left: '50%',
                                          transform: `translate(-50%, -50%) ${
                                            watermarkStyle === 'diagonal_stamp'
                                              ? 'rotate(-18deg)'
                                              : ''
                                          }`,
                                        }
                                      : watermarkPosition === 'top'
                                      ? { top: '10%', left: '50%', transform: 'translate(-50%, -50%)' }
                                      : watermarkPosition === 'bottom'
                                      ? { bottom: '6%', left: '50%', transform: 'translateX(-50%)' }
                                      : watermarkPosition === 'bottom_right'
                                      ? { bottom: '5%', right: '5%' }
                                      : watermarkPosition === 'bottom_left'
                                      ? { bottom: '5%', left: '5%' }
                                      : { top: '5%', right: '5%' }),
                                  }}
                                  className="absolute z-20 pointer-events-none select-none"
                                >
                                  <span
                                    style={{
                                      color: watermarkTextColor,
                                      backgroundColor:
                                        watermarkStyle === 'solid_banner'
                                          ? watermarkBgColor
                                          : watermarkStyle === 'glass_badge'
                                          ? 'rgba(15,23,42,0.45)'
                                          : 'transparent',
                                      textShadow:
                                        watermarkStyle === 'solid_banner'
                                          ? 'none'
                                          : '-0.5px -0.5px 0 rgba(255,255,255,0.85), 1px 1px 1.5px rgba(0,0,0,0.85), 0 0 4px rgba(0,0,0,0.55)',
                                      border:
                                        watermarkStyle === 'diagonal_stamp'
                                          ? `1px solid ${watermarkTextColor}`
                                          : watermarkStyle === 'glass_badge'
                                          ? '1px solid rgba(255,255,255,0.55)'
                                          : 'none',
                                    }}
                                    className="px-1.5 py-0.5 rounded text-[8px] font-black tracking-wider whitespace-nowrap block"
                                  >
                                    {watermarkText}
                                  </span>
                                </div>
                              )}

                              {(() => {
                                const miniEd = resolveEditorialOverlay(item.preset);
                                if (!miniEd.isEnabled || !miniEd.rawTitle) return null;
                                const miniHasCta =
                                  shouldRenderCornerCta(item.preset, item.ratio.id) &&
                                  Boolean(cornerCtaText.trim());
                                return (
                                  <div
                                    style={{
                                      height: `${miniEd.gradientHeightPercent}%`,
                                      background:
                                        'linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.44) 32%, rgba(0,0,0,0.84) 68%, rgba(0,0,0,0.96) 100%)',
                                    }}
                                    className={`absolute inset-x-0 bottom-0 z-25 pointer-events-none select-none flex flex-col justify-end items-center px-2 ${
                                      miniHasCta ? 'pb-4' : 'pb-1.5'
                                    }`}
                                  >
                                    <p
                                      style={{
                                        fontFamily: 'Georgia, "Times New Roman", serif',
                                        textShadow: '0 1px 3px rgba(0,0,0,0.95)',
                                      }}
                                      className="text-center font-bold text-white text-[7.5px] leading-[1.15] line-clamp-3"
                                    >
                                      {miniEd.segments.map((seg, sIdx) =>
                                        seg.isNewline ? (
                                          <br key={sIdx} />
                                        ) : (
                                          <span
                                            key={sIdx}
                                            style={
                                              seg.isHighlight
                                                ? {
                                                    color: miniEd.highlightColor,
                                                    fontStyle: 'italic',
                                                  }
                                                : undefined
                                            }
                                          >
                                            {seg.text}
                                          </span>
                                        )
                                      )}
                                    </p>
                                    {miniEd.showAccentLines && (
                                      <div
                                        style={{
                                          height: '1px',
                                          width: '85%',
                                          marginTop: '2px',
                                          background: `linear-gradient(90deg, transparent 0%, ${miniEd.accentLineColor} 20%, ${miniEd.accentLineColor} 80%, transparent 100%)`,
                                        }}
                                      />
                                    )}
                                  </div>
                                );
                              })()}

                              {shouldRenderCornerCta(item.preset, item.ratio.id) && cornerCtaText.trim() && (
                                <div
                                  style={{
                                    bottom: '4%',
                                    ...(cornerCtaPosition === 'bottom_right'
                                      ? { right: '4%' }
                                      : cornerCtaPosition === 'bottom_left'
                                      ? { left: '4%' }
                                      : { left: '50%', transform: 'translateX(-50%)' }),
                                  }}
                                  className="absolute z-20 pointer-events-none select-none"
                                >
                                  <span className="px-1.5 py-0.5 rounded-full bg-black/85 text-white border border-white/25 text-[7px] font-extrabold tracking-tight shadow whitespace-nowrap block">
                                    {cornerCtaText}
                                  </span>
                                </div>
                              )}

                              <div className="absolute top-1.5 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-30">
                                <span className="px-2 py-0.5 rounded-md bg-black/75 text-white font-bold text-[9px] shadow whitespace-nowrap">
                                  {circleSlot ? 'Kéo ảnh tròn hoặc bấm chọn' : 'Chọn Khung 3:4'}
                                </span>
                              </div>
                            </div>

                            {/* Thanh chỉnh nhanh vị trí & cỡ vòng tròn ngay dưới từng khung có ảnh tròn */}
                            {circleSlot && (
                              <div className="mt-1.5 px-1 py-1 rounded-lg bg-amber-50/80 border border-amber-200/80 flex items-center justify-between gap-0.5">
                                <div className="flex items-center gap-0.5">
                                  {(
                                    [
                                      { pos: 'top_left', label: '↖', title: 'Đưa ảnh tròn lên góc trái trên' },
                                      { pos: 'top_right', label: '↗', title: 'Đưa ảnh tròn lên góc phải trên' },
                                      { pos: 'bottom_left', label: '↙', title: 'Đưa ảnh tròn xuống góc trái dưới' },
                                      { pos: 'bottom_right', label: '↘', title: 'Đưa ảnh tròn xuống góc phải dưới' },
                                      { pos: 'bottom_center', label: '⬇', title: 'Đưa ảnh tròn xuống giữa dưới' },
                                    ] as const
                                  ).map((b) => (
                                    <button
                                      key={b.pos}
                                      type="button"
                                      onClick={() =>
                                        setMultiFrameCircleOverrides((prev) => ({
                                          ...prev,
                                          [offsetKey]: computeSnapCircleOverride(
                                            circleSlot,
                                            ratioAspect,
                                            b.pos,
                                            prev[offsetKey]?.sizeScale ?? 1
                                          ),
                                        }))
                                      }
                                      title={b.title}
                                      className="w-4 h-4 rounded bg-white hover:bg-rose-600 hover:text-white text-slate-700 border border-amber-200 text-[9px] font-black flex items-center justify-center cursor-pointer"
                                    >
                                      {b.label}
                                    </button>
                                  ))}
                                </div>
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setMultiFrameCircleOverrides((prev) => {
                                        const cur = prev[offsetKey] || { dx: 0, dy: 0, sizeScale: 1 };
                                        return {
                                          ...prev,
                                          [offsetKey]: {
                                            ...cur,
                                            sizeScale: Math.max(
                                              0.55,
                                              Number((cur.sizeScale - 0.1).toFixed(2))
                                            ),
                                          },
                                        };
                                      })
                                    }
                                    title="Thu nhỏ ảnh tròn"
                                    className="w-4 h-4 rounded bg-white hover:bg-slate-800 hover:text-white text-slate-700 border border-amber-200 text-[10px] font-black flex items-center justify-center cursor-pointer"
                                  >
                                    -
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setMultiFrameCircleOverrides((prev) => {
                                        const cur = prev[offsetKey] || { dx: 0, dy: 0, sizeScale: 1 };
                                        return {
                                          ...prev,
                                          [offsetKey]: {
                                            ...cur,
                                            sizeScale: Math.min(
                                              1.35,
                                              Number((cur.sizeScale + 0.1).toFixed(2))
                                            ),
                                          },
                                        };
                                      })
                                    }
                                    title="Phóng to ảnh tròn"
                                    className="w-4 h-4 rounded bg-white hover:bg-slate-800 hover:text-white text-slate-700 border border-amber-200 text-[10px] font-black flex items-center justify-center cursor-pointer"
                                  >
                                    +
                                  </button>
                                  {cardCircleOverride && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setMultiFrameCircleOverrides((prev) => {
                                          const copy = { ...prev };
                                          delete copy[offsetKey];
                                          return copy;
                                        })
                                      }
                                      title="Đặt lại vị trí ảnh tròn mặc định"
                                      className="w-4 h-4 rounded bg-rose-100 hover:bg-rose-600 hover:text-white text-rose-700 text-[9px] font-black flex items-center justify-center cursor-pointer"
                                    >
                                      ↺
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Nút Đảo ngẫu nhiên ảnh từ kho, Copy & Tải nhanh từng khung */}
                          <div className="flex items-center gap-1 mt-1.5 pt-1 border-t border-slate-100 min-w-0">
                            <button
                              type="button"
                              onClick={() =>
                                handleRandomizeSingleFrame(offsetKey, item.preset.slots.length)
                              }
                              className="px-1 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[9px] font-extrabold cursor-pointer flex items-center gap-0.5 min-w-0 truncate"
                              title={`Đảo bộ ảnh ngẫu nhiên khác từ Kho Tự Ghép cho khung #${idx + 1} (Đang ghép ảnh: ${usedPhotoIndices.map((i) => `#${i + 1}`).join(', ')})`}
                            >
                              <Shuffle className="w-2.5 h-2.5 text-emerald-700 shrink-0" />
                              <span className="truncate">{usedPhotoIndices.map((i) => `#${i + 1}`).join('•')}</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || Boolean(batchExportState)}
                              onClick={() =>
                                void handleQuickDownloadVariation(
                                  item.preset,
                                  item.ratio,
                                  variationSlots,
                                  'copy',
                                  cardCircleMap,
                                  undefined,
                                  multiFrameSlotTransforms[offsetKey]
                                )
                              }
                              className="py-1 px-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 text-[9.5px] font-bold flex items-center justify-center gap-0.5 cursor-pointer shrink-0"
                              title="Copy ảnh khung 3:4 này vào Clipboard"
                            >
                              <Copy className="w-2.5 h-2.5 shrink-0" />
                              <span>Copy</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || Boolean(batchExportState)}
                              onClick={() =>
                                void handleQuickDownloadVariation(
                                  item.preset,
                                  item.ratio,
                                  variationSlots,
                                  'download',
                                  cardCircleMap,
                                  undefined,
                                  multiFrameSlotTransforms[offsetKey]
                                )
                              }
                              className="py-1 px-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[9.5px] font-bold flex items-center justify-center gap-0.5 cursor-pointer shrink-0"
                              title="Tải ảnh PNG 3:4 khung này về máy"
                            >
                              <Download className="w-2.5 h-2.5 shrink-0" />
                              <span>Tải</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* ========================================================= */}
                {/* HÀNG 2: 5 MẪU ẢNH STORY (KÍCH THƯỚC MẶC ĐỊNH 9:16)        */}
                {/* ========================================================= */}
                <div className="space-y-2.5 pt-2 border-t border-rose-200/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-black uppercase tracking-wide">
                        Hàng 2
                      </span>
                      <span className="text-xs font-extrabold text-slate-800">
                        {storyFrameVariations.length} Mẫu Ảnh Story Facebook / Reels
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold font-mono">
                        Kích thước mặc định: 9:16 (1080×1920)
                      </span>
                      <button
                        type="button"
                        id="btn-batch-download-story"
                        disabled={Boolean(batchExportState)}
                        onClick={() => void handleBatchDownloadGallery('story', 'zip')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-[10.5px] font-black cursor-pointer shadow-xs transition-colors tabular-nums"
                        title={`Tải cùng lúc toàn bộ ${storyFrameVariations.length} mẫu Story 9:16 vào 1 file .ZIP`}
                      >
                        {batchExportState?.scope === 'story' ? (
                          <>
                            <RefreshCw className="w-3 h-3 animate-spin" />
                            <span>
                              Đang xuất {batchExportState.current}/{batchExportState.total}...
                            </span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3 h-3" />
                            <span>Tải Tất Cả {storyFrameVariations.length} Story (.ZIP)</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Thanh nhập & tùy chỉnh nhanh Chữ 2 Dòng (Đen + Đỏ) Phần Trắng Phía Trên cho các mẫu Story */}
                    <div className="flex flex-wrap items-center gap-1.5 bg-indigo-50/90 border border-indigo-200 px-2.5 py-1.5 rounded-xl flex-1 max-w-4xl">
                      <span className="text-[11px] font-black text-indigo-950 flex items-center gap-1 shrink-0">
                        <Type className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Chữ đầu Story:</span>
                      </span>
                      <textarea
                        rows={1}
                        value={storyTopText}
                        onChange={(e) => {
                          setStoryTopText(e.target.value);
                          setPerStoryCustomTopText({});
                        }}
                        placeholder="Dòng trên (Đen) — bấm Enter xuống dòng..."
                        className="flex-1 min-w-[160px] px-2 py-1 rounded-lg bg-white border border-slate-300 text-xs font-extrabold text-slate-950 placeholder:text-slate-400 focus:outline-none focus:border-indigo-600 resize-none leading-tight"
                      />
                      <input
                        type="text"
                        value={storyTopRedText}
                        onChange={(e) => {
                          setStoryTopRedText(e.target.value);
                          setPerStoryCustomTopRedText({});
                        }}
                        placeholder="Dòng dưới (Đỏ): SWIPE UP FOR MORE..."
                        className="w-44 px-2 py-1 rounded-lg bg-white border border-red-300 text-xs font-extrabold text-red-600 placeholder:text-red-300 focus:outline-none focus:border-red-600"
                        title="Dòng chữ nhấn mạnh màu đỏ ở bên dưới"
                      />
                      {extractedArticleInfo?.title && (
                        <button
                          type="button"
                          onClick={() => {
                            setStoryTopText(extractedArticleInfo.title);
                            setPerStoryCustomTopText({});
                          }}
                          className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold cursor-pointer shrink-0"
                          title="Lấy tiêu đề bài viết web điền vào dòng trên Story"
                        >
                          📋 Lấy tiêu đề bài
                        </button>
                      )}
                      <div className="flex items-center gap-1 shrink-0">
                        {(
                          [
                            { id: 'white_black_red', label: 'Trắng•Đen+Đỏ', cls: 'bg-white text-slate-900 border-red-400' },
                            { id: 'white_black', label: 'Trắng•Đen', cls: 'bg-white text-slate-900 border-slate-300' },
                            { id: 'white_red', label: 'Trắng•Đỏ', cls: 'bg-white text-red-600 border-red-300' },
                            { id: 'black_white', label: 'Đen•Trắng', cls: 'bg-slate-900 text-white border-slate-800' },
                            { id: 'black_yellow', label: 'Đen•Vàng', cls: 'bg-slate-950 text-amber-300 border-slate-800' },
                          ] as const
                        ).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setStoryTopTheme(t.id);
                              setStoryTopCustomTextColor(null);
                              setStoryTopCustomAccentColor(null);
                              setStoryTopCustomBgColor(null);
                            }}
                            className={`px-1.5 py-0.5 rounded text-[9px] font-black border cursor-pointer ${t.cls} ${
                              storyTopTheme === t.id &&
                              !storyTopCustomTextColor &&
                              !storyTopCustomAccentColor &&
                              !storyTopCustomBgColor
                                ? 'ring-2 ring-indigo-500'
                                : 'opacity-75 hover:opacity-100'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setStoryTopFontScale((prev) =>
                              Math.max(0.5, Number((prev - 0.1).toFixed(2)))
                            )
                          }
                          className="px-1.5 py-0.5 rounded bg-white border border-indigo-200 text-slate-700 text-[10px] font-black cursor-pointer hover:bg-slate-100"
                          title="Thu nhỏ cỡ chữ tiêu đề trên Story"
                        >
                          A-
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setStoryTopFontScale((prev) =>
                              Math.min(1.8, Number((prev + 0.1).toFixed(2)))
                            )
                          }
                          className="px-1.5 py-0.5 rounded bg-white border border-indigo-200 text-slate-700 text-[10px] font-black cursor-pointer hover:bg-slate-100"
                          title="Phóng to cỡ chữ tiêu đề trên Story"
                        >
                          A+
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                    {storyFrameVariations.map((item, idx) => {
                      const offsetKey = `story-${idx}-${item.preset.id}`;
                      const { variationSlots, usedPhotoIndices } = getFrameVariationSlotsAndIndices(
                        offsetKey,
                        item.preset,
                        idx + 8
                      );
                      const {
                        isHeaderActive,
                        headerHeightPercent,
                        adjustedSlots,
                        resolvedText,
                        resolvedRedText,
                        themeColors,
                      } = resolveStoryHeaderAndSlots(item.preset, offsetKey);

                      const circleSlot = adjustedSlots.find((s) => s.shape === 'circle');
                      const cardCircleOverride = multiFrameCircleOverrides[offsetKey];
                      const cardCircleMap: Record<number, CircleSlotOverride> =
                        circleSlot && cardCircleOverride
                          ? { [circleSlot.id]: cardCircleOverride }
                          : {};
                      const ratioAspect = item.ratio.exportWidth / item.ratio.exportHeight;
                      const isCurrentPreset =
                        selectedPresetId === item.preset.id && selectedRatioId === '9:16';
                      const isBusy = exportingPresetId === item.preset.id;

                      return (
                        <div
                          key={`story-${item.preset.id}-${idx}`}
                          className={`rounded-xl border p-2 bg-white flex flex-col justify-between transition-all ${
                            isCurrentPreset
                              ? 'border-indigo-600 ring-2 ring-indigo-500/20 shadow-sm'
                              : 'border-slate-200 hover:border-indigo-300'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-900 font-black text-[9px] shrink-0">
                                S#{idx + 1}
                              </span>
                              <select
                                value={item.preset.id}
                                onChange={(e) => {
                                  const newId = e.target.value;
                                  handleReplaceStorySlot(idx, newId);
                                  setSelectedPresetId(newId);
                                  setSelectedRatioId('9:16');
                                }}
                                title="Đổi mẫu Story 9:16 cho ô này"
                                className="flex-1 min-w-0 text-[10px] font-extrabold text-slate-800 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded px-1 py-0.5 cursor-pointer truncate"
                              >
                                {STORY_NO_CIRCLE_PRESETS.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  setStoryHeaderToggleMap((prev) => ({
                                    ...prev,
                                    [offsetKey]: isHeaderActive ? 'off' : 'on',
                                  }))
                                }
                                title={
                                  isHeaderActive
                                    ? 'Đang bật ô viết chữ phía trên • Bấm để bỏ ô chữ và kéo ảnh tràn lên kín khung'
                                    : 'Bấm để mở ô viết chữ tiêu đề ở phía trên khung Story này'
                                }
                                className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded border cursor-pointer shrink-0 transition-colors ${
                                  isHeaderActive
                                    ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                                    : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                                }`}
                              >
                                {isHeaderActive ? '✍️ Có chữ' : '+ Chữ đầu'}
                              </button>
                            </div>

                            {/* Bản xem trước trực tiếp (Live Mini Story - Chuẩn 9:16) */}
                            <div
                              onClick={() => {
                                if (suppressNextCardClickRef.current) return;
                                setActiveGalleryOffsetKey(offsetKey);
                                setSelectedPresetId(item.preset.id);
                                setSelectedRatioId('9:16');
                                setSlotAssignments(variationSlots);
                                setSlotTransforms(multiFrameSlotTransforms[offsetKey] || {});
                                setMainCircleOverrides(cardCircleMap);
                              }}
                              style={{
                                aspectRatio: '9/16',
                                background: selectedBackground.value,
                              }}
                              className="w-full rounded-lg relative overflow-hidden border border-slate-200 cursor-pointer group select-none"
                              title={
                                circleSlot
                                  ? 'Kéo trực tiếp ảnh tròn để di chuyển khỏi che mặt • Bấm vào nền để mở xuống bàn chỉnh sửa lớn'
                                  : 'Bấm để mở khung Story 9:16 này xuống bàn chỉnh sửa lớn'
                              }
                            >
                              {/* Ô HIỂN THỊ CHỮ 2 DÒNG (ĐEN + ĐỎ) Ở PHẦN TRẮNG PHÍA TRÊN CỦA MẪU STORY */}
                              {isHeaderActive && headerHeightPercent > 0 && (() => {
                                const miniLayout = computeStoryHeaderLayout({
                                  mainText: resolvedText,
                                  redText: resolvedRedText,
                                  headerHeightPercent,
                                  ratioAspect,
                                  paddingVal: padding,
                                  gapVal: gap,
                                  fontScale: storyTopFontScale,
                                });
                                const fontCqw = ((miniLayout.fontPx / 1080) * 100).toFixed(2);
                                return (
                                  <div
                                    style={{
                                      left: '1.5px',
                                      top: '1.5px',
                                      width: 'calc(100% - 3px)',
                                      height: `calc(${headerHeightPercent}% - 3px)`,
                                      backgroundColor: themeColors.bg,
                                      borderBottom: `1px solid ${themeColors.border}`,
                                      zIndex: 30,
                                      containerType: 'inline-size',
                                    }}
                                    className="absolute rounded-t-md overflow-hidden flex flex-col items-center justify-center px-1 py-0.5 group/header text-center"
                                  >
                                    <div
                                      style={{
                                        fontFamily: STORY_HEADER_FONT_FAMILY,
                                        fontSize: `${fontCqw}cqw`,
                                        lineHeight: 1.13,
                                      }}
                                      className="w-full font-black flex flex-col items-center justify-center"
                                    >
                                      {miniLayout.mainLines.map((line, lIdx) => (
                                        <span
                                          key={`m-${lIdx}`}
                                          style={{ color: themeColors.text }}
                                          className="block w-full truncate"
                                        >
                                          {line}
                                        </span>
                                      ))}
                                      {miniLayout.redLines.map((line, rIdx) => (
                                        <span
                                          key={`r-${rIdx}`}
                                          style={{ color: themeColors.accent }}
                                          className="block w-full truncate"
                                        >
                                          {line}
                                        </span>
                                      ))}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setStoryHeaderToggleMap((prev) => ({
                                          ...prev,
                                          [offsetKey]: 'off',
                                        }));
                                      }}
                                      title="Ẩn phần viết chữ phía trên để ảnh tràn kín khung"
                                      className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-black/50 hover:bg-red-600 text-white text-[8px] font-black flex items-center justify-center opacity-0 group-hover/header:opacity-100 transition-opacity cursor-pointer"
                                    >
                                      ×
                                    </button>
                                  </div>
                                );
                              })()}

                              {adjustedSlots.map((slot) => {
                                const photoSrc = variationSlots[slot.id];
                                const isCircle = slot.shape === 'circle';
                                const eff = getEffectiveSlotBounds(
                                  slot,
                                  ratioAspect,
                                  isCircle ? cardCircleOverride : undefined
                                );
                                const isDraggingThisCircle =
                                  isCircle && activeCircleDragKey === offsetKey;

                                return (
                                  <div
                                    key={slot.id}
                                    onMouseDown={
                                      isCircle
                                        ? (e) =>
                                            handleStartGalleryCircleDrag(e, offsetKey, slot.id)
                                        : undefined
                                    }
                                    onClick={
                                      isCircle
                                        ? (e) => {
                                            e.stopPropagation();
                                          }
                                        : undefined
                                    }
                                    style={{
                                      left: `calc(${eff.x}% + 1.5px)`,
                                      top: `calc(${eff.y}% + 1.5px)`,
                                      width: `calc(${eff.width}% - 3px)`,
                                      height: `calc(${eff.height}% - 3px)`,
                                      borderRadius: isCircle ? '9999px' : '4px',
                                      zIndex: isCircle ? 25 : slot.zIndex || 1,
                                      border: isCircle
                                        ? isDraggingThisCircle
                                          ? '2.5px solid #f59e0b'
                                          : '2px solid #FFFFFF'
                                        : 'none',
                                      boxShadow: isCircle
                                        ? '0 4px 12px rgba(0,0,0,0.35)'
                                        : 'none',
                                    }}
                                    className={`absolute overflow-hidden bg-slate-200 ${
                                      isCircle
                                        ? 'cursor-grab active:cursor-grabbing hover:ring-2 hover:ring-amber-400 group/circle'
                                        : ''
                                    }`}
                                    title={
                                      isCircle
                                        ? 'Giữ chuột và kéo để di chuyển ảnh tròn khỏi che các ảnh phía sau'
                                        : undefined
                                    }
                                  >
                                    {photoSrc && (
                                      <img
                                        src={photoSrc}
                                        alt=""
                                        draggable={false}
                                        style={
                                          multiFrameSlotTransforms[offsetKey]?.[slot.id]
                                            ? {
                                                transform: `scale(${multiFrameSlotTransforms[offsetKey][slot.id].scale || 1}) translate(${multiFrameSlotTransforms[offsetKey][slot.id].panX || 0}%, ${multiFrameSlotTransforms[offsetKey][slot.id].panY || 0}%) rotate(${multiFrameSlotTransforms[offsetKey][slot.id].rotate || 0}deg)`,
                                              }
                                            : undefined
                                        }
                                        className="w-full h-full object-cover pointer-events-none select-none"
                                      />
                                    )}
                                    {slot.badge?.text && (
                                      <span
                                        style={{
                                          top: `${slot.badge.topOffsetPercent ?? (slot.badge.style === 'pill' ? 4 : 0)}%`,
                                          left: `${slot.badge.leftOffsetPercent ?? (slot.badge.style === 'pill' ? 3 : 0)}%`,
                                          backgroundColor: slot.badge.bg || '#FFFFFF',
                                          color: slot.badge.textColor || '#EF0000',
                                        }}
                                        className={`absolute z-20 pointer-events-none select-none font-black uppercase leading-none px-1 py-0.5 text-[8px] shadow-2xs ${
                                          slot.badge.style === 'pill' ? 'rounded-full' : ''
                                        }`}
                                      >
                                        {slot.badge.text}
                                      </span>
                                    )}
                                    {isCircle && (
                                      <div className="absolute inset-x-0 bottom-0 bg-black/60 text-white text-[8px] font-bold py-0.5 text-center opacity-0 group-hover/circle:opacity-100 transition-opacity pointer-events-none flex items-center justify-center gap-0.5">
                                        <Move className="w-2.5 h-2.5 text-amber-300" />
                                        <span>Kéo di chuyển</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}

                              {item.preset.dividerBadge?.enabled && (
                                <>
                                  {item.preset.dividerBadge.showDividerLine && (
                                    <div
                                      style={{
                                        top: `${item.preset.dividerBadge.positionYPercent ?? 50}%`,
                                        backgroundColor:
                                          item.preset.dividerBadge.dividerLineColor || '#FFFFFF',
                                        height: '2px',
                                      }}
                                      className="absolute left-0 right-0 -translate-y-1/2 z-20 pointer-events-none"
                                    />
                                  )}
                                  {item.preset.dividerBadge.text?.trim() && (
                                    <div
                                      style={{
                                        top: `${item.preset.dividerBadge.positionYPercent ?? 50}%`,
                                        color: item.preset.dividerBadge.textColor || '#FFE500',
                                        textShadow: '0 1px 2px #000, 0 0 2px #000',
                                      }}
                                      className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 text-[7px] font-black tracking-tight pointer-events-none whitespace-nowrap"
                                    >
                                      {item.preset.dividerBadge.text}
                                    </div>
                                  )}
                                </>
                              )}

                              {showWatermark && watermarkText.trim() && (
                                <div
                                  style={{
                                    opacity: Math.max(0.18, Math.min(1, watermarkOpacity / 100)),
                                    ...(watermarkPosition === 'center'
                                      ? {
                                          top: '50%',
                                          left: '50%',
                                          transform: `translate(-50%, -50%) ${
                                            watermarkStyle === 'diagonal_stamp'
                                              ? 'rotate(-18deg)'
                                              : ''
                                          }`,
                                        }
                                      : watermarkPosition === 'top'
                                      ? { top: '10%', left: '50%', transform: 'translate(-50%, -50%)' }
                                      : watermarkPosition === 'bottom'
                                      ? { bottom: '6%', left: '50%', transform: 'translateX(-50%)' }
                                      : watermarkPosition === 'bottom_right'
                                      ? { bottom: '5%', right: '5%' }
                                      : watermarkPosition === 'bottom_left'
                                      ? { bottom: '5%', left: '5%' }
                                      : { top: '5%', right: '5%' }),
                                  }}
                                  className="absolute z-20 pointer-events-none select-none"
                                >
                                  <span
                                    style={{
                                      color: watermarkTextColor,
                                      backgroundColor:
                                        watermarkStyle === 'solid_banner'
                                          ? watermarkBgColor
                                          : watermarkStyle === 'glass_badge'
                                          ? 'rgba(15,23,42,0.45)'
                                          : 'transparent',
                                      textShadow:
                                        watermarkStyle === 'solid_banner'
                                          ? 'none'
                                          : '-0.5px -0.5px 0 rgba(255,255,255,0.85), 1px 1px 1.5px rgba(0,0,0,0.85), 0 0 4px rgba(0,0,0,0.55)',
                                      border:
                                        watermarkStyle === 'diagonal_stamp'
                                          ? `1px solid ${watermarkTextColor}`
                                          : watermarkStyle === 'glass_badge'
                                          ? '1px solid rgba(255,255,255,0.55)'
                                          : 'none',
                                    }}
                                    className="px-1.5 py-0.5 rounded text-[8px] font-black tracking-wider whitespace-nowrap block"
                                  >
                                    {watermarkText}
                                  </span>
                                </div>
                              )}

                              {shouldRenderCornerCta(item.preset, '9:16') && cornerCtaText.trim() && (
                                <div
                                  style={{
                                    bottom: '4%',
                                    ...(cornerCtaPosition === 'bottom_right'
                                      ? { right: '4%' }
                                      : cornerCtaPosition === 'bottom_left'
                                      ? { left: '4%' }
                                      : { left: '50%', transform: 'translateX(-50%)' }),
                                  }}
                                  className="absolute z-20 pointer-events-none select-none"
                                >
                                  <span className="px-1.5 py-0.5 rounded-full bg-black/85 text-white border border-white/25 text-[7px] font-extrabold tracking-tight shadow whitespace-nowrap block">
                                    {cornerCtaText}
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Thanh chỉnh nhanh vị trí & cỡ vòng tròn ngay dưới khung Story có ảnh tròn */}
                            {circleSlot && (
                              <div className="mt-1.5 px-1 py-1 rounded-lg bg-indigo-50/80 border border-indigo-200/80 flex items-center justify-between gap-0.5">
                                <div className="flex items-center gap-0.5">
                                  {(
                                    [
                                      { pos: 'top_left', label: '↖', title: 'Đưa ảnh tròn lên góc trái trên' },
                                      { pos: 'top_right', label: '↗', title: 'Đưa ảnh tròn lên góc phải trên' },
                                      { pos: 'bottom_left', label: '↙', title: 'Đưa ảnh tròn xuống góc trái dưới' },
                                      { pos: 'bottom_right', label: '↘', title: 'Đưa ảnh tròn xuống góc phải dưới' },
                                      { pos: 'bottom_center', label: '⬇', title: 'Đưa ảnh tròn xuống giữa dưới' },
                                    ] as const
                                  ).map((b) => (
                                    <button
                                      key={b.pos}
                                      type="button"
                                      onClick={() =>
                                        setMultiFrameCircleOverrides((prev) => ({
                                          ...prev,
                                          [offsetKey]: computeSnapCircleOverride(
                                            circleSlot,
                                            ratioAspect,
                                            b.pos,
                                            prev[offsetKey]?.sizeScale ?? 1
                                          ),
                                        }))
                                      }
                                      title={b.title}
                                      className="w-4 h-4 rounded bg-white hover:bg-indigo-600 hover:text-white text-slate-700 border border-indigo-200 text-[9px] font-black flex items-center justify-center cursor-pointer"
                                    >
                                      {b.label}
                                    </button>
                                  ))}
                                </div>
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setMultiFrameCircleOverrides((prev) => {
                                        const cur = prev[offsetKey] || { dx: 0, dy: 0, sizeScale: 1 };
                                        return {
                                          ...prev,
                                          [offsetKey]: {
                                            ...cur,
                                            sizeScale: Math.max(
                                              0.55,
                                              Number((cur.sizeScale - 0.1).toFixed(2))
                                            ),
                                          },
                                        };
                                      })
                                    }
                                    title="Thu nhỏ ảnh tròn"
                                    className="w-4 h-4 rounded bg-white hover:bg-slate-800 hover:text-white text-slate-700 border border-indigo-200 text-[10px] font-black flex items-center justify-center cursor-pointer"
                                  >
                                    -
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setMultiFrameCircleOverrides((prev) => {
                                        const cur = prev[offsetKey] || { dx: 0, dy: 0, sizeScale: 1 };
                                        return {
                                          ...prev,
                                          [offsetKey]: {
                                            ...cur,
                                            sizeScale: Math.min(
                                              1.35,
                                              Number((cur.sizeScale + 0.1).toFixed(2))
                                            ),
                                          },
                                        };
                                      })
                                    }
                                    title="Phóng to ảnh tròn"
                                    className="w-4 h-4 rounded bg-white hover:bg-slate-800 hover:text-white text-slate-700 border border-indigo-200 text-[10px] font-black flex items-center justify-center cursor-pointer"
                                  >
                                    +
                                  </button>
                                  {cardCircleOverride && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setMultiFrameCircleOverrides((prev) => {
                                          const copy = { ...prev };
                                          delete copy[offsetKey];
                                          return copy;
                                        })
                                      }
                                      title="Đặt lại vị trí ảnh tròn mặc định"
                                      className="w-4 h-4 rounded bg-indigo-100 hover:bg-indigo-600 hover:text-white text-indigo-700 text-[9px] font-black flex items-center justify-center cursor-pointer"
                                    >
                                      ↺
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Nút Đảo ảnh ngẫu nhiên từ kho, Copy & Tải nhanh từng khung Story */}
                          <div className="flex items-center justify-between gap-1 mt-1.5 pt-1 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() =>
                                handleRandomizeSingleFrame(offsetKey, item.preset.slots.length)
                              }
                              className="px-1.5 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[9px] font-extrabold cursor-pointer flex items-center gap-0.5 shrink-0"
                              title={`Đảo bộ ảnh ngẫu nhiên khác từ Kho Tự Ghép cho Story #${idx + 1} (Đang ghép ảnh: ${usedPhotoIndices.map((i) => `#${i + 1}`).join(', ')})`}
                            >
                              <Shuffle className="w-2.5 h-2.5 text-indigo-700" />
                              <span>{usedPhotoIndices.map((i) => `#${i + 1}`).join('•')}</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || Boolean(batchExportState)}
                              onClick={() =>
                                void handleQuickDownloadVariation(
                                  item.preset,
                                  item.ratio,
                                  variationSlots,
                                  'copy',
                                  cardCircleMap,
                                  offsetKey,
                                  multiFrameSlotTransforms[offsetKey]
                                )
                              }
                              className="flex-1 py-1 px-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-bold flex items-center justify-center gap-0.5 cursor-pointer"
                              title="Copy ảnh Story 9:16 này vào Clipboard"
                            >
                              <Copy className="w-2.5 h-2.5" />
                              <span>Copy</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || Boolean(batchExportState)}
                              onClick={() =>
                                void handleQuickDownloadVariation(
                                  item.preset,
                                  item.ratio,
                                  variationSlots,
                                  'download',
                                  cardCircleMap,
                                  offsetKey,
                                  multiFrameSlotTransforms[offsetKey]
                                )
                              }
                              className="flex-1 py-1 px-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold flex items-center justify-center gap-0.5 cursor-pointer"
                              title="Tải ảnh Story 9:16 PNG về máy"
                            >
                              <Download className="w-2.5 h-2.5" />
                              <span>Tải</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
          )}

          {(studioSectionFilter === 'all' || studioSectionFilter === 'step3_editor') && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* CỘT TRÁI & GIỮA (8 COL): KHUNG CANVAS + BỘ CHỌN PRESET */}
            <div className="lg:col-span-8 space-y-4">
              {/* Thanh tải ảnh & danh sách ảnh gốc + Chế độ Làm Nét & Đẹp Ảnh trước khi ghép */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-rose-600" />
                      Ảnh nguồn ({uploadedPhotos.length} ảnh)
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium">
                      (Bấm vào ảnh để gán vào ô đang chọn, hoặc bấm Đảo Ảnh để đổi vị trí)
                    </span>
                  </div>

                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={handleShuffleMainSlots}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:text-rose-800 px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>Đảo vị trí ảnh</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const applySamples = (list: string[]) => {
                          setUploadedPhotos(list);
                          setSlotAssignments((oldSlots) => {
                            const next = { ...oldSlots };
                            activePreset.slots.forEach((slot, sIdx) => {
                              next[slot.id] = list[sIdx % Math.max(1, list.length)] || '';
                            });
                            return next;
                          });
                        };
                        if (autoEnhanceOnUpload) {
                          setIsEnhancingBatch(true);
                          setEnhanceProgressLabel(`Đang làm nét 0/${SAMPLE_STUDIO_IMAGES.length}...`);
                          try {
                            const activeParams = getPresetParams(enhancePresetId, customEnhanceParams);
                            const { enhancedList, newOriginals, successCount, lastError } =
                              await runEnhanceOnPhotoList(
                                SAMPLE_STUDIO_IMAGES,
                                activeParams,
                                {},
                                (done, total) => {
                                  setEnhanceProgressLabel(`Đang làm nét ${done}/${total}...`);
                                }
                              );
                            setEnhancedOriginalsMap((prev) => ({ ...prev, ...newOriginals }));
                            applySamples(enhancedList);
                            if (successCount > 0) {
                              setExportNotice(
                                `Đã nạp & làm nét HD ${successCount}/${SAMPLE_STUDIO_IMAGES.length} ảnh mẫu (giữ nguyên ảnh gốc)!`
                              );
                              setTimeout(() => setExportNotice(null), 3500);
                            } else if (lastError) {
                              setExportNotice(lastError);
                              setTimeout(() => setExportNotice(null), 4000);
                            }
                          } finally {
                            setIsEnhancingBatch(false);
                            setEnhanceProgressLabel('');
                          }
                        } else {
                          applySamples(SAMPLE_STUDIO_IMAGES);
                        }
                      }}
                      className="text-[11px] font-bold text-slate-600 hover:text-rose-700 px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                    >
                      Dùng 4 ảnh mẫu
                    </button>
                    <label className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer shadow-2xs transition-colors">
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm ảnh</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </label>
                    {uploadedPhotos.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm('Xóa toàn bộ ảnh đang tải lên?')) {
                            setUploadedPhotos([]);
                            setSlotAssignments({});
                            setExtractedArticleInfo(null);
                          }
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Xóa tất cả ảnh"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* THANH CHẾ ĐỘ LÀM NÉT QUANG HỌC & LÀM ĐẸP ẢNH GỐC TRƯỚC KHI GHÉP */}
                {(() => {
                  const enhancedCount = uploadedPhotos.filter((p) =>
                    Boolean(enhancedOriginalsMap[p])
                  ).length;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/90">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          id="btn-toggle-auto-enhance"
                          onClick={() => setAutoEnhanceOnUpload((prev) => !prev)}
                          aria-pressed={autoEnhanceOnUpload}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                            autoEnhanceOnUpload
                              ? 'bg-emerald-600 text-white border-emerald-700'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                          title="Khi bật, mọi ảnh mới tải lên từ máy hoặc từ link web sẽ tự động được làm nét HD và làm đẹp tự nhiên (giữ nguyên 100% ảnh gốc) trước khi đưa vào khung ghép"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>
                            Tự chỉnh màu & nét: {autoEnhanceOnUpload ? 'BẬT' : 'TẮT'}
                          </span>
                        </button>

                        <div className="inline-flex items-center bg-white p-0.5 rounded-lg border border-slate-200 flex-wrap">
                          {ENHANCE_PRESETS.map((presetOpt) => {
                            const isSelected = enhancePresetId === presetOpt.id;
                            return (
                              <button
                                key={presetOpt.id}
                                type="button"
                                disabled={isEnhancingBatch}
                                onClick={() => {
                                  setEnhancePresetId(presetOpt.id);
                                  if (
                                    uploadedPhotos.length > 0 &&
                                    (autoEnhanceOnUpload || enhancedCount > 0)
                                  ) {
                                    void handleEnhanceAllUploadedPhotos(presetOpt.id);
                                  }
                                }}
                                title={presetOpt.description}
                                className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                                  isSelected
                                    ? presetOpt.id === 'natural_pro'
                                      ? 'bg-rose-600 text-white'
                                      : 'bg-slate-900 text-white'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                                }`}
                              >
                                {presetOpt.shortLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {uploadedPhotos.length > 0 && (
                          <>
                            <button
                              type="button"
                              id="btn-enhance-all-photos"
                              disabled={isEnhancingBatch}
                              onClick={() => void handleEnhanceAllUploadedPhotos()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white cursor-pointer transition-colors whitespace-nowrap tabular-nums"
                              title="Chỉnh màu đẹp tự nhiên, khử ám mờ, cân sáng trong trẻo và làm nét quang học HD cho toàn bộ ảnh nguồn"
                            >
                              {isEnhancingBatch ? (
                                <>
                                  <RefreshCw className="w-3 h-3 animate-spin" />
                                  <span>{enhanceProgressLabel || 'Đang chỉnh màu...'}</span>
                                </>
                              ) : enhancedCount === uploadedPhotos.length && enhancedCount > 0 ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>Đã đẹp tự nhiên ({enhancedCount}/{uploadedPhotos.length})</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3 h-3" />
                                  <span>Chỉnh màu & Nét ({uploadedPhotos.length} ảnh)</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              id="btn-open-enhance-compare"
                              onClick={() => setEnhanceModalIndex(0)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 cursor-pointer transition-colors whitespace-nowrap"
                              title="Mở bảng so sánh Trước / Sau (zoom 1x–3x) để xem màu tự nhiên, độ nét và tinh chỉnh trực tiếp"
                            >
                              <Eye className="w-3 h-3 text-rose-600" />
                              <span>So sánh & Tinh chỉnh</span>
                            </button>

                            {enhancedCount > 0 && (
                              <button
                                type="button"
                                id="btn-revert-original-photos"
                                onClick={handleRevertAllPhotosToOriginal}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-bold bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 cursor-pointer transition-colors whitespace-nowrap"
                                title="Khôi phục toàn bộ ảnh về ảnh gốc ban đầu"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Ảnh gốc</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Dải ảnh thumbnails cuộn ngang */}
                <div className="flex items-center space-x-2.5 overflow-x-auto pb-1.5 pt-0.5 scrollbar-thin">
                  {uploadedPhotos.map((photo, idx) => {
                    const isEnhanced = Boolean(enhancedOriginalsMap[photo]);
                    return (
                      <div
                        key={idx}
                        className={`relative group shrink-0 w-16 h-16 rounded-xl overflow-hidden border-2 shadow-2xs transition-all ${
                          isEnhanced
                            ? 'border-emerald-400 hover:border-rose-500'
                            : 'border-slate-200 hover:border-rose-500'
                        }`}
                      >
                        <img
                          src={photo}
                          alt={`Photo ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        {isEnhanced && (
                          <span
                            className="absolute top-0.5 left-0.5 bg-emerald-600/95 text-white text-[8px] font-black px-1 py-0.2 rounded shadow-2xs pointer-events-none"
                            title="Ảnh đã được làm nét & tối ưu HD"
                          >
                            HD✨
                          </span>
                        )}
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 p-1">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              data-keep-slot-selection="true"
                              onClick={() => {
                                const targetSlot = activeSlotId !== null ? activeSlotId : 0;
                                setSlotAssignments((prev) => ({ ...prev, [targetSlot]: photo }));
                              }}
                              className="px-1.5 py-0.5 rounded bg-white text-slate-800 text-[9px] font-black hover:bg-rose-600 hover:text-white cursor-pointer"
                              title="Gán vào ô đang chọn"
                            >
                              Gán
                            </button>
                            <button
                              type="button"
                              onClick={() => setEnhanceModalIndex(idx)}
                              className="p-1 rounded bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                              title="So sánh Trước/Sau & làm nét riêng ảnh này"
                            >
                              <Sparkles className="w-2.5 h-2.5" />
                            </button>
                          </div>
                          <div className="flex items-center gap-1">
                            {isEnhanced && (
                              <button
                                type="button"
                                onClick={() => handleRevertSinglePhotoToOriginal(idx)}
                                className="px-1 py-0.5 rounded bg-slate-800 text-white text-[8px] font-bold hover:bg-slate-700 cursor-pointer"
                                title="Khôi phục ảnh gốc"
                              >
                                Gốc
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setUploadedPhotos((prev) => prev.filter((_, i) => i !== idx));
                              }}
                              className="p-0.5 rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                              title="Xóa ảnh"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </div>
                        <span className="absolute bottom-0.5 right-0.5 bg-black/60 text-white text-[9px] px-1 rounded font-bold">
                          #{idx + 1}
                        </span>
                      </div>
                    );
                  })}

                  {uploadedPhotos.length === 0 && (
                    <div className="w-full py-4 text-center text-xs text-slate-400 border-2 border-dashed border-slate-200 rounded-xl">
                      Chưa có ảnh nào. Hãy dán link bài viết web ở trên hoặc bấm &quot;Thêm ảnh&quot; để bắt đầu!
                    </div>
                  )}
                </div>
              </div>

              {/* BỘ CHỌN PRESET BỐ CỤC (8 MẪU HAY DÙNG NHẤT & KHO 41 MẪU) */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4">
                <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <LayoutGrid className="w-3.5 h-3.5 text-rose-600" />
                      Mẫu bố cục ({filteredPresets.length}/{categoryFilter === 'story' ? STORY_NO_CIRCLE_PRESETS.length : POST_3_PHOTO_PRESETS.length} mẫu)
                    </span>
                    <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                      {activePreset.name}
                    </span>
                  </div>

                  {/* Filter tags */}
                  <div className="flex items-center space-x-1 overflow-x-auto text-xs font-bold">
                    {[
                      { id: 'favorites', label: `⭐ 10 Khung 3 Ảnh (${favoritePresetIds.length}/10)` },
                      { id: '3-photo', label: `Tất cả Khung 3 Ảnh (${POST_3_PHOTO_PRESETS.length})` },
                      { id: 'story', label: `Story FB (${STORY_NO_CIRCLE_PRESETS.length})` },
                    ].map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCategoryFilter(cat.id)}
                        className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                          categoryFilter === cat.id
                            ? cat.id === 'favorites'
                              ? 'bg-amber-500 text-white shadow-2xs'
                              : 'bg-rose-600 text-white shadow-2xs'
                            : cat.id === 'favorites'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Gợi ý nhanh cách chọn 10 khung 3 ảnh hay dùng */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 px-2.5 py-1.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-[11px] text-amber-900">
                  <div className="flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
                    <span>
                      {categoryFilter === 'favorites' ? (
                        <>
                          Đang hiển thị <b>10 khung 3 ảnh đa dạng hay dùng nhất</b>. Muốn đổi sang kiểu khung 3 ảnh khác, hãy bấm{' '}
                          <button
                            type="button"
                            onClick={() => setCategoryFilter('3-photo')}
                            className="font-black underline text-rose-700 cursor-pointer"
                          >
                            Tất cả Khung 3 Ảnh ({POST_3_PHOTO_PRESETS.length})
                          </button>{' '}
                          rồi bấm <b>⭐ Ghim</b> mẫu bạn thích!
                        </>
                      ) : (
                        <>
                          Bấm nút <b>⭐ Ghim</b> ở góc phải từng mẫu khung 3 ảnh bên dưới để đưa vào <b>10 mẫu Hàng 1</b>.
                        </>
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetDefaultFavorites}
                    className="text-[10px] font-bold text-amber-800 hover:text-amber-950 underline shrink-0 cursor-pointer"
                  >
                    Đặt lại 10 mẫu mặc định
                  </button>
                </div>

                {/* Lưới danh sách mẫu với preview trực quan + nút ⭐ Ghim vào 8 mẫu hay dùng */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-[275px] overflow-y-auto p-1 scrollbar-thin">
                  {filteredPresets.map((preset) => {
                    const isSelected = preset.id === selectedPresetId;
                    const favIndex = favoritePresetIds.indexOf(preset.id);
                    const isFav = favIndex !== -1;

                    return (
                      <div
                        key={preset.id}
                        onClick={() => setSelectedPresetId(preset.id)}
                        className={`relative flex flex-col p-2.5 rounded-xl border text-left transition-all cursor-pointer group ${
                          isSelected
                            ? 'border-rose-600 bg-rose-50/70 shadow-xs ring-2 ring-rose-500/20'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {/* Nút Ghim / Bỏ ghim khỏi 8 mẫu hay dùng nhất */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleFavoritePreset(preset.id);
                          }}
                          title={
                            isFav
                              ? `Đang là mẫu khung 3 ảnh #${favIndex + 1} (Bấm để bỏ khỏi 10 mẫu)`
                              : 'Bấm để thêm vào 10 mẫu khung 3 ảnh hay dùng nhất'
                          }
                          className={`absolute top-3.5 right-3.5 z-20 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-black shadow-xs transition-all cursor-pointer ${
                            isFav
                              ? 'bg-amber-400 text-slate-950 border border-amber-500'
                              : 'bg-white/90 text-slate-500 hover:text-amber-600 hover:bg-amber-50 border border-slate-200'
                          }`}
                        >
                          <Star
                            className={`w-2.5 h-2.5 ${
                              isFav ? 'fill-slate-950 text-slate-950' : 'text-amber-500'
                            }`}
                          />
                          <span>{isFav ? `#${favIndex + 1}` : 'Ghim'}</span>
                        </button>

                        {/* Mini visual diagram of slots */}
                        <div className="w-full aspect-[4/3] bg-slate-100 rounded-lg relative overflow-hidden mb-2 border border-slate-200/80">
                          {preset.slots.map((s, idx) => (
                            <div
                              key={idx}
                              style={{
                                left: `${s.x}%`,
                                top: `${s.y}%`,
                                width: `${s.width}%`,
                                height: `${s.height}%`,
                                borderRadius: s.shape === 'circle' ? '9999px' : '3px',
                                zIndex: s.zIndex || 1,
                                border:
                                  s.shape === 'circle'
                                    ? '2px solid white'
                                    : '1px solid rgba(255,255,255,0.7)',
                              }}
                                className={`absolute flex items-start justify-start overflow-hidden ${
                                  s.shape === 'circle'
                                    ? 'bg-rose-500 shadow-sm'
                                    : idx % 2 === 0
                                    ? 'bg-slate-300'
                                    : 'bg-slate-400'
                                }`}
                              >
                                {s.badge?.text && (
                                  <span
                                    style={{
                                      backgroundColor: s.badge.bg || '#FFFFFF',
                                      color: s.badge.textColor || '#EF0000',
                                    }}
                                    className="text-[6px] font-black leading-none px-0.5 py-[1px] m-[1px]"
                                  >
                                    {s.badge.text}
                                  </span>
                                )}
                              </div>
                            ))}
                            {preset.bottomOverlay?.enabled && (
                              <div className="absolute inset-x-0 bottom-0 h-[36%] bg-gradient-to-t from-black/95 via-black/70 to-transparent z-15 flex flex-col items-center justify-end pb-1 pointer-events-none">
                                <span className="text-[6px] font-serif font-bold text-amber-300 leading-none tracking-tight">
                                  Tiêu đề tạp chí
                                </span>
                                <div className="w-3/4 h-[1px] bg-amber-400/80 mt-0.5" />
                              </div>
                            )}
                          </div>

                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-black text-slate-800 line-clamp-1 group-hover:text-rose-700">
                            {preset.name}
                          </span>
                        </div>
                        <div className="flex items-center space-x-1 mt-1 text-[10px] text-slate-500 font-semibold">
                          <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700">
                            {preset.photoCount} ảnh
                          </span>
                          {preset.recommendedRatio && (
                            <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700">
                              {preset.recommendedRatio}
                            </span>
                          )}
                          {preset.hasCircleAccent && (
                            <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 font-bold">
                              ● PiP
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* KHUNG GHÉP ẢNH TƯƠNG TÁC (INTERACTIVE COLLAGE PREVIEW) */}
              <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 sm:p-6 flex flex-col items-center justify-center relative overflow-hidden min-h-[460px]">
                {/* Canvas header controls + Đảo vị trí ảnh trực tiếp */}
                <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-white/80 mb-3 px-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-white">Xem trước bố cục:</span>
                    <span className="px-2 py-0.5 rounded bg-white/10 text-white font-mono text-[11px]">
                      {activeRatio.id} ({activeRatio.exportWidth}x{activeRatio.exportHeight})
                    </span>

                    {activePreset.slots.length >= 2 && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-wrap items-center gap-1 bg-slate-800/90 border border-slate-700 rounded-lg px-1.5 py-0.5"
                      >
                        <button
                          type="button"
                          onClick={handleRotateSlotsInFrame}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-[11px] cursor-pointer transition-colors"
                          title={
                            activePreset.slots.length === 2
                              ? 'Đảo vị trí ảnh #1 và #2 cho nhau'
                              : 'Xoay vòng vị trí các ảnh đang có trong khung với nhau'
                          }
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          <span>
                            {activePreset.slots.length === 2
                              ? `Đảo #${activePreset.slots[0].id + 1} ↔ #${activePreset.slots[1].id + 1}`
                              : 'Đảo vị trí ảnh'}
                          </span>
                        </button>

                        {activePreset.slots.length === 3 && (
                          <>
                            {(
                              [
                                [activePreset.slots[0].id, activePreset.slots[1].id],
                                [activePreset.slots[1].id, activePreset.slots[2].id],
                                [activePreset.slots[0].id, activePreset.slots[2].id],
                              ] as const
                            ).map(([idA, idB]) => (
                              <button
                                key={`${idA}-${idB}`}
                                type="button"
                                onClick={() => handleSwapTwoSlots(idA, idB)}
                                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-100 font-bold text-[10px] cursor-pointer transition-colors"
                                title={`Đổi chỗ ảnh Ô #${idA + 1} và Ô #${idB + 1} cho nhau`}
                              >
                                #{idA + 1}↔#{idB + 1}
                              </button>
                            ))}
                          </>
                        )}

                        {activePreset.slots.length >= 4 && (
                          <>
                            {activePreset.slots.slice(0, 4).map((s, sIdx, arr) => {
                              const nextS = arr[(sIdx + 1) % arr.length];
                              return (
                                <button
                                  key={`${s.id}-${nextS.id}`}
                                  type="button"
                                  onClick={() => handleSwapTwoSlots(s.id, nextS.id)}
                                  className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-100 font-bold text-[10px] cursor-pointer transition-colors"
                                  title={`Đổi chỗ ảnh Ô #${s.id + 1} và Ô #${nextS.id + 1} cho nhau`}
                                >
                                  #{s.id + 1}↔#{nextS.id + 1}
                                </button>
                              );
                            })}
                          </>
                        )}

                        {uploadedPhotos.length > activePreset.slots.length && (
                          <button
                            type="button"
                            onClick={handleShuffleMainSlots}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-700 hover:bg-indigo-600 text-slate-100 font-bold text-[10px] cursor-pointer transition-colors"
                            title="Đổi sang bộ ảnh tiếp theo từ kho ảnh"
                          >
                            <Shuffle className="w-2.5 h-2.5" />
                            <span>Đổi ảnh kho</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center space-x-2 text-[11px]">
                    <span>Kéo rê ảnh trong ô để chỉnh vị trí</span>
                    {activeSlotId !== null && (
                      <button
                        type="button"
                        onClick={() => setActiveSlotId(null)}
                        className="text-rose-400 hover:text-rose-300 font-bold cursor-pointer"
                        title="Bấm để bỏ chọn ô hiện tại (hoặc bấm ra ngoài khung ảnh)"
                      >
                        (Đang chọn Ô #{activeSlotId + 1} · Bỏ chọn ✕)
                      </button>
                    )}
                  </div>
                </div>

                {/* THANH CHỈNH TRỰC QUAN CHỮ ĐẦU STORY (CỠ CHỮ TO/NHỎ + MÀU CHỮ + MÀU NỀN NGAY TẠI BÀN CHỈNH SỬA) */}
                {isActiveStoryContext && (() => {
                  const mainStoryCardKey = `main-${activePreset.id}`;
                  const mainStoryCtrl = resolveStoryHeaderAndSlots(activePreset, mainStoryCardKey);
                  return (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full mb-3 p-2.5 rounded-xl bg-slate-800/95 border border-indigo-400/40 space-y-2 text-[11px] text-white"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-black text-indigo-300 flex items-center gap-1.5">
                          <Type className="w-3.5 h-3.5" />
                          <span>Chữ Phần Trên Story:</span>
                        </span>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {extractedArticleInfo?.title && mainStoryCtrl.isHeaderActive && (
                            <button
                              type="button"
                              onClick={() => {
                                setStoryTopText(extractedArticleInfo.title);
                                setPerStoryCustomTopText((prev) => {
                                  const next = { ...prev };
                                  delete next[mainStoryCardKey];
                                  return next;
                                });
                              }}
                              className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-100 font-bold text-[10px] cursor-pointer"
                              title="Lấy tiêu đề bài viết điền vào phần trên Story"
                            >
                              📋 Lấy tiêu đề bài
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setStoryHeaderToggleMap((prev) => ({
                                ...prev,
                                [mainStoryCardKey]: mainStoryCtrl.isHeaderActive ? 'off' : 'on',
                              }))
                            }
                            className={`px-2 py-0.5 rounded font-bold text-[10px] cursor-pointer ${
                              mainStoryCtrl.isHeaderActive
                                ? 'bg-indigo-500 text-white'
                                : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                            }`}
                          >
                            {mainStoryCtrl.isHeaderActive ? '✍️ Đang Bật Chữ Đầu' : '+ Bật Chữ Đầu Story'}
                          </button>
                        </div>
                      </div>

                      {mainStoryCtrl.isHeaderActive && (
                        <>
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-start">
                            <div className="lg:col-span-5">
                              <label className="block text-[10px] font-bold text-slate-300 mb-0.5">
                                Dòng chữ trên (Đen — Enter để xuống 2 dòng):
                              </label>
                              <textarea
                                ref={storyTopMainInputRef}
                                rows={2}
                                value={mainStoryCtrl.resolvedText}
                                onChange={(e) => {
                                  setStoryTopText(e.target.value);
                                  setPerStoryCustomTopText((prev) => {
                                    const next = { ...prev };
                                    delete next[mainStoryCardKey];
                                    return next;
                                  });
                                }}
                                placeholder="VD: CAUGHT KISSING!&#10;GUESS WHO?"
                                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 focus:border-indigo-400 text-xs font-bold text-white placeholder:text-slate-400 focus:outline-none resize-none leading-snug"
                              />
                            </div>

                            <div className="lg:col-span-4">
                              <label className="block text-[10px] font-bold text-red-400 mb-0.5">
                                Dòng chữ dưới (Đỏ — CTA):
                              </label>
                              <input
                                type="text"
                                value={mainStoryCtrl.resolvedRedText}
                                onChange={(e) => {
                                  setStoryTopRedText(e.target.value);
                                  setPerStoryCustomTopRedText((prev) => {
                                    const next = { ...prev };
                                    delete next[mainStoryCardKey];
                                    return next;
                                  });
                                }}
                                placeholder="SWIPE UP FOR MORE (để trống nếu chỉ 1 dòng)"
                                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-red-500/50 focus:border-red-400 text-xs font-extrabold text-red-400 placeholder:text-slate-500 focus:outline-none"
                              />
                            </div>

                            {/* Thanh chỉnh cỡ chữ to / nhỏ trực quan */}
                            <div className="lg:col-span-3 flex flex-col justify-end h-full">
                              <label className="block text-[10px] font-bold text-slate-300 mb-0.5">
                                Cỡ chữ mặc định / Tùy chỉnh:
                              </label>
                              <div className="flex items-center gap-1 bg-slate-900/80 border border-slate-700/80 rounded-lg px-2 py-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStoryTopFontScale((s) =>
                                      Math.max(0.5, Number((s - 0.1).toFixed(2)))
                                    )
                                  }
                                  className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-black cursor-pointer shrink-0"
                                  title="Chữ nhỏ hơn"
                                >
                                  A-
                                </button>
                                <input
                                  type="range"
                                  min="0.5"
                                  max="1.8"
                                  step="0.05"
                                  value={storyTopFontScale}
                                  onChange={(e) => setStoryTopFontScale(Number(e.target.value))}
                                  className="flex-1 min-w-[46px] accent-indigo-400 cursor-pointer"
                                  title="Kéo để chỉnh chữ to / nhỏ"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStoryTopFontScale((s) =>
                                      Math.min(1.8, Number((s + 0.1).toFixed(2)))
                                    )
                                  }
                                  className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-black cursor-pointer shrink-0"
                                  title="Chữ to hơn"
                                >
                                  A+
                                </button>
                                <span className="text-[10px] font-mono font-bold text-indigo-300 w-9 text-right shrink-0">
                                  {Math.round(storyTopFontScale * 100)}%
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Chọn nhanh bộ màu + màu chữ chính + màu dòng dưới (đỏ) + màu nền */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <div className="flex flex-wrap items-center gap-1">
                              {(
                                [
                                  { id: 'white_black_red', label: 'Trắng•Đen+Đỏ', cls: 'bg-white text-slate-900 border-red-400' },
                                  { id: 'white_black', label: 'Trắng•Đen', cls: 'bg-white text-slate-900 border-slate-300' },
                                  { id: 'white_red', label: 'Trắng•Đỏ', cls: 'bg-white text-red-600 border-red-300' },
                                  { id: 'black_white', label: 'Đen•Trắng', cls: 'bg-slate-900 text-white border-slate-600' },
                                  { id: 'black_yellow', label: 'Đen•Vàng', cls: 'bg-slate-950 text-amber-300 border-slate-700' },
                                ] as const
                              ).map((t) => (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => {
                                    setStoryTopTheme(t.id);
                                    setStoryTopCustomTextColor(null);
                                    setStoryTopCustomAccentColor(null);
                                    setStoryTopCustomBgColor(null);
                                  }}
                                  className={`px-2 py-0.5 rounded text-[10px] font-black border cursor-pointer ${t.cls} ${
                                    storyTopTheme === t.id &&
                                    !storyTopCustomTextColor &&
                                    !storyTopCustomAccentColor &&
                                    !storyTopCustomBgColor
                                      ? 'ring-2 ring-indigo-400'
                                      : 'opacity-80 hover:opacity-100'
                                  }`}
                                >
                                  {t.label}
                                </button>
                              ))}
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5">
                              {/* Màu chữ dòng trên */}
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] text-slate-300 font-bold">Chữ trên:</span>
                                {['#000000', '#0f172a', '#be123c', '#1d4ed8', '#ffffff'].map(
                                  (hex) => (
                                    <button
                                      key={hex}
                                      type="button"
                                      onClick={() => setStoryTopCustomTextColor(hex)}
                                      style={{ backgroundColor: hex }}
                                      className={`w-4 h-4 rounded-full border cursor-pointer transition-transform ${
                                        mainStoryCtrl.themeColors.text.toLowerCase() === hex
                                          ? 'ring-2 ring-indigo-400 ring-offset-1 ring-offset-slate-800 scale-110 border-white'
                                          : 'border-slate-500 hover:scale-105'
                                      }`}
                                      title={`Đặt màu chữ trên ${hex}`}
                                    />
                                  )
                                )}
                                <input
                                  type="color"
                                  value={mainStoryCtrl.themeColors.text}
                                  onChange={(e) => setStoryTopCustomTextColor(e.target.value)}
                                  className="w-5 h-5 rounded bg-transparent border-0 p-0 cursor-pointer"
                                  title="Tự chọn màu chữ dòng trên bất kỳ"
                                />
                              </div>

                              {/* Màu chữ dòng dưới (đỏ/accent) */}
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] text-red-300 font-bold">Dòng đỏ:</span>
                                {['#e60000', '#dc2626', '#facc15', '#2563eb', '#000000'].map(
                                  (hex) => (
                                    <button
                                      key={hex}
                                      type="button"
                                      onClick={() => setStoryTopCustomAccentColor(hex)}
                                      style={{ backgroundColor: hex }}
                                      className={`w-4 h-4 rounded-full border cursor-pointer transition-transform ${
                                        mainStoryCtrl.themeColors.accent.toLowerCase() === hex
                                          ? 'ring-2 ring-red-400 ring-offset-1 ring-offset-slate-800 scale-110 border-white'
                                          : 'border-slate-500 hover:scale-105'
                                      }`}
                                      title={`Đặt màu dòng dưới ${hex}`}
                                    />
                                  )
                                )}
                                <input
                                  type="color"
                                  value={mainStoryCtrl.themeColors.accent}
                                  onChange={(e) => setStoryTopCustomAccentColor(e.target.value)}
                                  className="w-5 h-5 rounded bg-transparent border-0 p-0 cursor-pointer"
                                  title="Tự chọn màu dòng dưới bất kỳ"
                                />
                              </div>

                              {/* Màu nền ô chữ */}
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] text-slate-300 font-bold">Nền:</span>
                                <input
                                  type="color"
                                  value={mainStoryCtrl.themeColors.bg}
                                  onChange={(e) => setStoryTopCustomBgColor(e.target.value)}
                                  className="w-5 h-5 rounded bg-transparent border-0 p-0 cursor-pointer"
                                  title="Tự chọn màu nền ô chữ"
                                />
                              </div>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}

                {/* THANH SỬA NHANH CHỮ TIÊU ĐỀ TẠP CHÍ PHỦ ĐÁY ẢNH (KHI MẪU ĐANG CHỌN CÓ BOTTOM EDITORIAL OVERLAY) */}
                {activePreset.bottomOverlay?.enabled && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="w-full mb-3 p-2.5 rounded-xl bg-slate-800/95 border border-amber-400/40 space-y-2 text-[11px] text-white"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-amber-300 flex items-center gap-1.5">
                        <Type className="w-3.5 h-3.5" />
                        <span>Chữ Tiêu Đề Chân Ảnh (Serif Trắng + Tô Vàng):</span>
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {extractedArticleInfo?.title && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditorialBottomTitle(extractedArticleInfo.title);
                              setShowEditorialBottomOverlay(true);
                            }}
                            className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-100 font-bold text-[10px] cursor-pointer"
                            title="Điền lại tiêu đề bài viết đã tách từ link"
                          >
                            Lấy tiêu đề bài
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setEditorialTitleFontScale((s) => Math.max(0.7, Number((s - 0.1).toFixed(2))))
                          }
                          className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-black cursor-pointer"
                          title="Thu nhỏ cỡ chữ"
                        >
                          A-
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditorialTitleFontScale((s) => Math.min(1.5, Number((s + 0.1).toFixed(2))))
                          }
                          className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-black cursor-pointer"
                          title="Phóng to cỡ chữ"
                        >
                          A+
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowEditorialBottomOverlay((v) => !v)}
                          className={`px-2 py-0.5 rounded font-bold text-[10px] cursor-pointer ${
                            showEditorialBottomOverlay
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-700 text-slate-300'
                          }`}
                        >
                          {showEditorialBottomOverlay ? 'Đang Bật Chữ' : 'Đang Tắt Chữ'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <textarea
                          rows={2}
                          value={editorialBottomTitle}
                          onChange={(e) => setEditorialBottomTitle(e.target.value)}
                          placeholder={
                            extractedArticleInfo?.title ||
                            activePreset.bottomOverlay.defaultTitle ||
                            'Nhập dòng chữ tiêu đề dưới ảnh (bọc *chữ* hoặc dùng ô Tô vàng bên cạnh)...'
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 focus:border-amber-400 text-xs font-semibold text-white placeholder:text-slate-400 focus:outline-none resize-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <input
                          type="text"
                          value={editorialHighlightText}
                          onChange={(e) => setEditorialHighlightText(e.target.value)}
                          placeholder={
                            similarSearchQuery.trim() ||
                            detectedSimilarActors[0] ||
                            activePreset.bottomOverlay.defaultHighlight ||
                            'Cụm chữ tô vàng...'
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 focus:border-amber-400 text-xs font-bold text-amber-300 placeholder:text-slate-400 focus:outline-none"
                          title="Nhập tên nhân vật / bộ phim muốn tô màu vàng nổi bật trong câu tiêu đề"
                        />
                        <p className="text-[10px] text-slate-400 leading-tight">
                          Tự tô vàng tên này (hoặc bọc <span className="text-amber-300 font-bold">*chữ*</span>)
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Thanh điều khiển vị trí & kích thước Vòng Tròn trên Bàn Chỉnh Sửa Lớn */}
                {activePreset.slots.some((s) => s.shape === 'circle') && (
                  <div className="w-full mb-3 p-2.5 rounded-xl bg-slate-800/95 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-black text-amber-300 flex items-center gap-1">
                        <Move className="w-3.5 h-3.5" />
                        <span>Ảnh Tròn:</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setCircleDragMode('move_circle')}
                        className={`px-2 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                          circleDragMode === 'move_circle'
                            ? 'bg-amber-500 text-slate-950 shadow-2xs'
                            : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                        }`}
                        title="Khi kéo chuột vào hình tròn sẽ di chuyển cả khung tròn tới vị trí khác"
                      >
                        ✥ Kéo di chuyển khung tròn
                      </button>
                      <button
                        type="button"
                        onClick={() => setCircleDragMode('pan_photo')}
                        className={`px-2 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                          circleDragMode === 'pan_photo'
                            ? 'bg-rose-600 text-white shadow-2xs'
                            : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                        }`}
                        title="Khi kéo chuột vào hình tròn sẽ dịch chuyển tâm bức ảnh bên trong hình tròn"
                      >
                        🔍 Kéo chỉnh tâm ảnh trong vòng tròn
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {activePreset.slots
                        .filter((s) => s.shape === 'circle')
                        .map((circleSlot) => {
                          const curOverride = mainCircleOverrides[circleSlot.id] || {
                            dx: 0,
                            dy: 0,
                            sizeScale: 1,
                          };
                          const ratioAspect =
                            activeRatio.exportWidth / activeRatio.exportHeight;
                          return (
                            <React.Fragment key={circleSlot.id}>
                              {(
                                [
                                  { pos: 'top_left', label: '↖ Trái Trên' },
                                  { pos: 'top_right', label: '↗ Phải Trên' },
                                  { pos: 'bottom_left', label: '↙ Trái Dưới' },
                                  { pos: 'bottom_right', label: '↘ Phải Dưới' },
                                  { pos: 'bottom_center', label: '⬇ Giữa Dưới' },
                                  { pos: 'center', label: '⏺ Giữa' },
                                ] as const
                              ).map((b) => (
                                <button
                                  key={b.pos}
                                  type="button"
                                  onClick={() =>
                                    setMainCircleOverrides((prev) => ({
                                      ...prev,
                                      [circleSlot.id]: computeSnapCircleOverride(
                                        circleSlot,
                                        ratioAspect,
                                        b.pos,
                                        curOverride.sizeScale
                                      ),
                                    }))
                                  }
                                  className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-amber-500 hover:text-slate-950 text-slate-100 text-[10px] font-bold cursor-pointer transition-colors"
                                >
                                  {b.label}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  setMainCircleOverrides((prev) => ({
                                    ...prev,
                                    [circleSlot.id]: {
                                      ...curOverride,
                                      sizeScale: Math.max(
                                        0.55,
                                        Number((curOverride.sizeScale - 0.1).toFixed(2))
                                      ),
                                    },
                                  }))
                                }
                                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-amber-300 text-[10px] font-black cursor-pointer"
                                title="Thu nhỏ vòng tròn"
                              >
                                Cỡ -
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setMainCircleOverrides((prev) => ({
                                    ...prev,
                                    [circleSlot.id]: {
                                      ...curOverride,
                                      sizeScale: Math.min(
                                        1.35,
                                        Number((curOverride.sizeScale + 0.1).toFixed(2))
                                      ),
                                    },
                                  }))
                                }
                                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-amber-300 text-[10px] font-black cursor-pointer"
                                title="Phóng to vòng tròn"
                              >
                                Cỡ +
                              </button>
                              {mainCircleOverrides[circleSlot.id] && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMainCircleOverrides((prev) => {
                                      const copy = { ...prev };
                                      delete copy[circleSlot.id];
                                      return copy;
                                    })
                                  }
                                  className="px-1.5 py-0.5 rounded bg-rose-600/80 hover:bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  ↺ Mặc định
                                </button>
                              )}
                            </React.Fragment>
                          );
                        })}
                    </div>
                  </div>
                )}

                {/* CONTAINER GIỮ TỶ LỆ CHUẨN 1:1 VỚI ẢNH XUẤT RA */}
                {(() => {
                  const previewAspect = activeRatio.exportWidth / activeRatio.exportHeight;
                  const previewBoxW = Math.min(480, Math.round(620 * previewAspect));
                  const previewBoxH = Math.round(previewBoxW / previewAspect);
                  const previewSpaceScale = Math.min(previewBoxW, previewBoxH) / 480;
                  const previewPadPx = padding * previewSpaceScale;
                  const previewGapPx = gap * previewSpaceScale;
                  const previewCornerPx = borderRadius * previewSpaceScale;

                  return (
                    <div
                      style={{
                        width: '100%',
                        maxWidth: `${previewBoxW}px`,
                        aspectRatio: `${activeRatio.aspect}`,
                        background: selectedBackground.value,
                      }}
                      className="rounded-xl relative shadow-2xl overflow-hidden transition-all select-none"
                    >
                      {/* Vùng chứa nội dung bên trong (áp đúng outer padding giống 100% khi xuất Canvas) */}
                      <div
                        style={{
                          top: `${previewPadPx}px`,
                          right: `${previewPadPx}px`,
                          bottom: `${previewPadPx}px`,
                          left: `${previewPadPx}px`,
                        }}
                        className="absolute"
                      >
                        {(() => {
                          const mainStoryInfo = resolveStoryHeaderAndSlots(
                            activePreset,
                            `main-${activePreset.id}`
                          );
                          if (!mainStoryInfo.isHeaderActive || mainStoryInfo.headerHeightPercent <= 0) {
                            return null;
                          }
                          const mainHeaderLayout = computeStoryHeaderLayout({
                            mainText: mainStoryInfo.resolvedText,
                            redText: mainStoryInfo.resolvedRedText,
                            headerHeightPercent: mainStoryInfo.headerHeightPercent,
                            ratioAspect: previewAspect,
                            paddingVal: padding,
                            gapVal: gap,
                            fontScale: storyTopFontScale,
                          });
                          const previewScale = previewBoxW / 1080;
                          const previewFontPx = Math.max(8, mainHeaderLayout.fontPx * previewScale);
                          return (
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                storyTopMainInputRef.current?.focus();
                              }}
                              onMouseDown={(e) => e.stopPropagation()}
                              style={{
                                left: `calc(0% + ${previewGapPx / 2}px)`,
                                top: `calc(0% + ${previewGapPx / 2}px)`,
                                width: `calc(100% - ${previewGapPx}px)`,
                                height: `calc(${mainStoryInfo.headerHeightPercent}% - ${previewGapPx}px)`,
                                backgroundColor: mainStoryInfo.themeColors.bg,
                                borderBottom: `1px solid ${mainStoryInfo.themeColors.border}`,
                                borderRadius: `${previewCornerPx}px`,
                                zIndex: 30,
                              }}
                              className="absolute overflow-hidden flex flex-col items-center justify-center px-2 py-1 text-center cursor-text"
                              title="Bấm để chỉnh sửa nội dung 2 dòng Đen & Đỏ ngay phía trên"
                            >
                              <div
                                style={{
                                  fontFamily: STORY_HEADER_FONT_FAMILY,
                                  fontSize: `${previewFontPx.toFixed(2)}px`,
                                  lineHeight: 1.13,
                                }}
                                className="w-full font-black flex flex-col items-center justify-center"
                              >
                                {mainHeaderLayout.mainLines.map((line, lIdx) => (
                                  <span
                                    key={`pm-${lIdx}`}
                                    style={{ color: mainStoryInfo.themeColors.text }}
                                    className="block whitespace-nowrap"
                                  >
                                    {line}
                                  </span>
                                ))}
                                {mainHeaderLayout.redLines.map((line, rIdx) => (
                                  <span
                                    key={`pr-${rIdx}`}
                                    style={{ color: mainStoryInfo.themeColors.accent }}
                                    className="block whitespace-nowrap"
                                  >
                                    {line}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })()}

                        {/* RENDER CÁC Ô ẢNH THEO TỶ LỆ PHẦN TRĂM */}
                        {resolveStoryHeaderAndSlots(
                          activePreset,
                          `main-${activePreset.id}`
                        ).adjustedSlots.map((slot) => {
                          const assignedPhoto = slotAssignments[slot.id];
                          const transform = getSlotTransform(slot.id);
                          const coverMetrics = getSlotCoverMetrics(
                            slot,
                            assignedPhoto,
                            transform.scale,
                            transform.rotate
                          );
                          const effectivePanX = Math.max(
                            -coverMetrics.maxPanX,
                            Math.min(coverMetrics.maxPanX, transform.panX)
                          );
                          const effectivePanY = Math.max(
                            -coverMetrics.maxPanY,
                            Math.min(coverMetrics.maxPanY, transform.panY)
                          );
                          const isSelected = activeSlotId === slot.id;
                          const isCircle = slot.shape === 'circle';
                          const eff = getEffectiveSlotBounds(
                            slot,
                            activeRatio.exportWidth / activeRatio.exportHeight,
                            isCircle ? mainCircleOverrides[slot.id] : undefined
                          );

                          return (
                            <div
                              key={slot.id}
                              data-collage-slot="true"
                              onClick={() => setActiveSlotId(slot.id)}
                              onMouseDown={(e) => {
                                setActiveSlotId(slot.id);
                                if (isCircle && circleDragMode === 'move_circle') {
                                  handleStartMainCircleDrag(e, slot.id);
                                  return;
                                }
                                if (!assignedPhoto) return;
                                e.preventDefault();
                                const rect = e.currentTarget.getBoundingClientRect();
                                slotPanDragRef.current = {
                                  slotId: slot.id,
                                  startClientX: e.clientX,
                                  startClientY: e.clientY,
                                  startPanX: effectivePanX,
                                  startPanY: effectivePanY,
                                  scale: Math.max(1, transform.scale || 1),
                                  slotWidth: Math.max(20, rect.width),
                                  slotHeight: Math.max(20, rect.height),
                                  maxPanX: coverMetrics.maxPanX,
                                  maxPanY: coverMetrics.maxPanY,
                                };
                                setDraggingSlot(slot.id);
                              }}
                              onTouchStart={(e) => {
                                setActiveSlotId(slot.id);
                                if ((isCircle && circleDragMode === 'move_circle') || !assignedPhoto) {
                                  return;
                                }
                                if (e.touches.length === 0) return;
                                const touch = e.touches[0];
                                const rect = e.currentTarget.getBoundingClientRect();
                                slotPanDragRef.current = {
                                  slotId: slot.id,
                                  startClientX: touch.clientX,
                                  startClientY: touch.clientY,
                                  startPanX: effectivePanX,
                                  startPanY: effectivePanY,
                                  scale: Math.max(1, transform.scale || 1),
                                  slotWidth: Math.max(20, rect.width),
                                  slotHeight: Math.max(20, rect.height),
                                  maxPanX: coverMetrics.maxPanX,
                                  maxPanY: coverMetrics.maxPanY,
                                };
                                setDraggingSlot(slot.id);
                              }}
                              style={{
                                left: `calc(${eff.x}% + ${previewGapPx / 2}px)`,
                                top: `calc(${eff.y}% + ${previewGapPx / 2}px)`,
                                width: `calc(${eff.width}% - ${previewGapPx}px)`,
                                height: `calc(${eff.height}% - ${previewGapPx}px)`,
                                borderRadius: isCircle ? '9999px' : `${previewCornerPx}px`,
                                zIndex: isCircle ? 25 : slot.zIndex || 1,
                                border: isCircle
                                  ? `${slot.borderWidth || 4}px solid ${slot.borderColor || '#FFFFFF'}`
                                  : isSelected
                                  ? '2px solid #e11d48'
                                  : 'none',
                                boxShadow: isCircle ? '0 8px 24px rgba(0,0,0,0.4)' : 'none',
                              }}
                              className="absolute overflow-hidden cursor-move group transition-shadow"
                            >
                              {assignedPhoto ? (
                                <div className="w-full h-full relative">
                                  <div
                                    style={{
                                      transform: `scale(${transform.scale}) translate(${effectivePanX}%, ${effectivePanY}%) rotate(${transform.rotate}deg)`,
                                      transition:
                                        draggingSlot === slot.id ? 'none' : 'transform 0.12s ease-out',
                                    }}
                                    className="w-full h-full relative pointer-events-none select-none"
                                  >
                                    <img
                                      src={assignedPhoto}
                                      alt={`Slot ${slot.id}`}
                                      draggable={false}
                                      onLoad={(e) => {
                                        const el = e.currentTarget;
                                        if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                                          setPhotoNaturalSizes((prev) => {
                                            const cur = prev[assignedPhoto];
                                            if (
                                              cur &&
                                              cur.w === el.naturalWidth &&
                                              cur.h === el.naturalHeight
                                            ) {
                                              return prev;
                                            }
                                            return {
                                              ...prev,
                                              [assignedPhoto]: {
                                                w: el.naturalWidth,
                                                h: el.naturalHeight,
                                              },
                                            };
                                          });
                                        }
                                      }}
                                      style={
                                        coverMetrics.hasNaturalSize
                                          ? {
                                              position: 'absolute',
                                              left: '50%',
                                              top: '50%',
                                              width: `${coverMetrics.coverWPercent}%`,
                                              height: `${coverMetrics.coverHPercent}%`,
                                              maxWidth: 'none',
                                              maxHeight: 'none',
                                              transform: 'translate(-50%, -50%)',
                                            }
                                          : undefined
                                      }
                                      className={
                                        coverMetrics.hasNaturalSize
                                          ? 'pointer-events-none select-none'
                                          : 'w-full h-full object-cover pointer-events-none select-none'
                                      }
                                    />
                                  </div>

                                  {/* Quick overlay actions on hover hoặc khi đang chọn ô (tự đưa lên góc trên-phải nếu ô chạm vùng chữ dưới hoặc nhãn Full Comments để không bị che nút Đảo ảnh) */}
                                  {(() => {
                                    const activeEdCheck = resolveEditorialOverlay(activePreset);
                                    const hasBottomTextOverlay =
                                      activeEdCheck.isEnabled && Boolean(activeEdCheck.rawTitle);
                                    const overlapsBottomCta =
                                      shouldRenderCornerCta(activePreset, activeRatio.id) &&
                                      Boolean(cornerCtaText.trim()) &&
                                      cornerCtaPosition === 'bottom_right' &&
                                      eff.y + eff.height > 85 &&
                                      eff.x + eff.width > 65;
                                    const placeToolbarTopRight =
                                      !isCircle &&
                                      ((hasBottomTextOverlay && eff.y + eff.height > 62) ||
                                        overlapsBottomCta);
                                    return (
                                  <div
                                    className={`absolute ${
                                      placeToolbarTopRight
                                        ? 'top-1.5 right-1.5'
                                        : 'bottom-1.5 right-1.5'
                                    } z-30 transition-opacity flex items-center gap-1 ${
                                      draggingSlot === slot.id
                                        ? 'opacity-0 pointer-events-none'
                                        : isSelected
                                        ? 'opacity-100'
                                        : 'opacity-0 group-hover:opacity-100'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        updateSlotTransform(slot.id, {
                                          scale: Math.min(3, transform.scale + 0.15),
                                        });
                                      }}
                                      className="p-1.5 rounded-lg bg-white/95 hover:bg-white text-slate-800 shadow cursor-pointer"
                                      title="Phóng to ảnh"
                                    >
                                      <ZoomIn className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const nextScale = Math.max(1, transform.scale - 0.15);
                                        const nextMetrics = getSlotCoverMetrics(
                                          slot,
                                          assignedPhoto,
                                          nextScale,
                                          transform.rotate
                                        );
                                        updateSlotTransform(slot.id, {
                                          scale: nextScale,
                                          panX: Math.max(
                                            -nextMetrics.maxPanX,
                                            Math.min(nextMetrics.maxPanX, effectivePanX)
                                          ),
                                          panY: Math.max(
                                            -nextMetrics.maxPanY,
                                            Math.min(nextMetrics.maxPanY, effectivePanY)
                                          ),
                                        });
                                      }}
                                      className="p-1.5 rounded-lg bg-white/95 hover:bg-white text-slate-800 shadow cursor-pointer"
                                      title="Thu nhỏ ảnh"
                                    >
                                      <ZoomOut className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        updateSlotTransform(slot.id, {
                                          rotate: (transform.rotate + 90) % 360,
                                        });
                                      }}
                                      className="p-1.5 rounded-lg bg-white/95 hover:bg-white text-slate-800 shadow cursor-pointer"
                                      title="Xoay 90 độ"
                                    >
                                      <RotateCw className="w-3.5 h-3.5" />
                                    </button>
                                    {uploadedPhotos.length > 1 && (
                                      <button
                                        type="button"
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const curIdx = uploadedPhotos.indexOf(assignedPhoto);
                                          const nextPhoto =
                                            uploadedPhotos[(curIdx + 1) % uploadedPhotos.length];
                                          setSlotAssignments((prev) => ({
                                            ...prev,
                                            [slot.id]: nextPhoto,
                                          }));
                                          updateSlotTransform(slot.id, {
                                            scale: 1,
                                            panX: 0,
                                            panY: 0,
                                            rotate: 0,
                                          });
                                        }}
                                        className="p-1.5 rounded-lg bg-white/95 hover:bg-white text-rose-700 shadow cursor-pointer"
                                        title="Đổi sang ảnh tiếp theo trong bài"
                                      >
                                        <Shuffle className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSlotAssignments((prev) => ({ ...prev, [slot.id]: '' }));
                                      }}
                                      className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white shadow cursor-pointer"
                                      title="Xóa ảnh khỏi ô"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                    );
                                  })()}
                                </div>
                              ) : (
                                <div className="w-full h-full bg-slate-200/80 hover:bg-slate-300/80 flex flex-col items-center justify-center text-slate-500 cursor-pointer p-2">
                                  <Plus className="w-5 h-5 text-slate-400 group-hover:text-rose-600 transition-colors" />
                                  <span className="text-[10px] font-bold mt-1 text-center">
                                    Chọn ảnh ô #{slot.id + 1}
                                  </span>
                                </div>
                              )}

                              {slot.badge?.text && (
                                <span
                                  style={{
                                    top: `${slot.badge.topOffsetPercent ?? (slot.badge.style === 'pill' ? 4 : 0)}%`,
                                    left: `${slot.badge.leftOffsetPercent ?? (slot.badge.style === 'pill' ? 3 : 0)}%`,
                                    backgroundColor: slot.badge.bg || '#FFFFFF',
                                    color: slot.badge.textColor || '#EF0000',
                                    fontSize: `${Math.max(10, Math.round(previewBoxW * (slot.badge.style === 'pill' ? 0.036 : 0.048)))}px`,
                                  }}
                                  className={`absolute z-20 pointer-events-none select-none font-black uppercase leading-none px-1.5 py-0.5 shadow-xs ${
                                    slot.badge.style === 'pill' ? 'rounded-full' : ''
                                  }`}
                                >
                                  {slot.badge.text}
                                </span>
                              )}

                              {/* Number badge */}
                              <span
                                className={`absolute top-1 ${
                                  slot.badge?.text ? 'right-1' : 'left-1'
                                } bg-black/60 text-white text-[9px] font-bold px-1 rounded pointer-events-none`}
                              >
                                #{slot.id + 1}
                              </span>
                            </div>
                          );
                        })}

                        {/* DIVIDER LINE & OPTIONAL DIVIDER TEXT (BEFORE/AFTER SEAM OR SWIPE UP) */}
                        {activePreset.dividerBadge?.enabled && (
                          <>
                            {activePreset.dividerBadge.showDividerLine && (
                              <div
                                style={{
                                  top: `calc(${activePreset.dividerBadge.positionYPercent ?? 50}%)`,
                                  left: `${previewGapPx / 2}px`,
                                  right: `${previewGapPx / 2}px`,
                                  height: `${Math.max(2, Math.round(((activePreset.dividerBadge.dividerLineWidth || 4) / 1080) * previewBoxW))}px`,
                                  backgroundColor:
                                    activePreset.dividerBadge.dividerLineColor || '#FFFFFF',
                                }}
                                className="absolute -translate-y-1/2 z-25 pointer-events-none"
                              />
                            )}
                            {activePreset.dividerBadge.text?.trim() && (
                              <div
                                style={{
                                  top: `${activePreset.dividerBadge.positionYPercent ?? 50}%`,
                                  color: activePreset.dividerBadge.textColor || '#FFE500',
                                  fontSize: `${Math.max(11, Math.round(previewBoxW * 0.044))}px`,
                                  textShadow: `-1.5px -1.5px 0 ${activePreset.dividerBadge.strokeColor || '#000'}, 1.5px -1.5px 0 ${activePreset.dividerBadge.strokeColor || '#000'}, -1.5px 1.5px 0 ${activePreset.dividerBadge.strokeColor || '#000'}, 1.5px 1.5px 0 ${activePreset.dividerBadge.strokeColor || '#000'}`,
                                }}
                                className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 z-25 font-black tracking-wide pointer-events-none select-none whitespace-nowrap"
                              >
                                {activePreset.dividerBadge.text}
                              </div>
                            )}
                          </>
                        )}

                        {/* EDITORIAL GRADIENT OVERLAY + SERIF WHITE/GOLD HEADLINE + GOLD ACCENT LINE */}
                        {(() => {
                          const edOverlay = resolveEditorialOverlay(activePreset);
                          if (!edOverlay.isEnabled || !edOverlay.rawTitle) return null;
                          const plainLen = edOverlay.rawTitle.length;
                          const autoAdjust = plainLen > 95 ? 0.82 : plainLen > 70 ? 0.92 : 1;
                          const fontPx = Math.max(
                            11,
                            Math.round(previewBoxW * 0.047 * editorialTitleFontScale * autoAdjust)
                          );
                          const hasCornerCtaBottom =
                            shouldRenderCornerCta(activePreset, activeRatio.id) &&
                            Boolean(cornerCtaText.trim());
                          return (
                            <div
                              style={{
                                height: `${edOverlay.gradientHeightPercent}%`,
                                paddingBottom: hasCornerCtaBottom ? '10%' : '4%',
                                background:
                                  'linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.44) 32%, rgba(0,0,0,0.84) 68%, rgba(0,0,0,0.96) 100%)',
                              }}
                              className="absolute inset-x-0 bottom-0 z-25 pointer-events-none select-none flex flex-col justify-end items-center px-[5%]"
                            >
                              <p
                                style={{
                                  fontFamily: 'Georgia, "Times New Roman", serif',
                                  fontSize: `${fontPx}px`,
                                  lineHeight: 1.18,
                                  textShadow:
                                    '0 2px 8px rgba(0,0,0,0.92), 0 1px 2px rgba(0,0,0,0.95)',
                                }}
                                className="text-center font-bold text-white max-w-full"
                              >
                                {edOverlay.segments.map((seg, sIdx) =>
                                  seg.isNewline ? (
                                    <br key={sIdx} />
                                  ) : (
                                    <span
                                      key={sIdx}
                                      style={
                                        seg.isHighlight
                                          ? {
                                              color: edOverlay.highlightColor,
                                              fontStyle: 'italic',
                                            }
                                          : undefined
                                      }
                                    >
                                      {seg.text}
                                    </span>
                                  )
                                )}
                              </p>
                              {edOverlay.showAccentLines && (
                                <div
                                  style={{
                                    height: `${Math.max(1.5, Math.round(previewBoxW * 0.0025))}px`,
                                    width: '84%',
                                    marginTop: '2.5%',
                                    background: `linear-gradient(90deg, transparent 0%, ${edOverlay.accentLineColor} 20%, ${edOverlay.accentLineColor} 80%, transparent 100%)`,
                                  }}
                                />
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      {/* OVERLAY WATERMARK / EMBOSSED 3D COPYRIGHT LOGO */}
                      {showWatermark && watermarkText.trim() && (
                        <div
                          style={{
                            opacity: Math.max(0.15, Math.min(1, watermarkOpacity / 100)),
                            ...(watermarkPosition === 'center'
                              ? {
                                  top: '50%',
                                  left: '50%',
                                  transform: `translate(-50%, -50%) ${
                                    watermarkStyle === 'diagonal_stamp' ? 'rotate(-18deg)' : ''
                                  }`,
                                }
                              : watermarkPosition === 'top'
                              ? {
                                  top: '9%',
                                  left: '50%',
                                  transform: `translate(-50%, -50%) ${
                                    watermarkStyle === 'diagonal_stamp' ? 'rotate(-18deg)' : ''
                                  }`,
                                }
                              : watermarkPosition === 'bottom'
                              ? {
                                  top: '91%',
                                  left: '50%',
                                  transform: `translate(-50%, -50%) ${
                                    watermarkStyle === 'diagonal_stamp' ? 'rotate(-18deg)' : ''
                                  }`,
                                }
                              : watermarkPosition === 'bottom_right'
                              ? {
                                  bottom: '4.5%',
                                  right: '4.5%',
                                  transform: watermarkStyle === 'diagonal_stamp' ? 'rotate(-18deg)' : 'none',
                                }
                              : watermarkPosition === 'bottom_left'
                              ? {
                                  bottom: '4.5%',
                                  left: '4.5%',
                                  transform: watermarkStyle === 'diagonal_stamp' ? 'rotate(-18deg)' : 'none',
                                }
                              : {
                                  top: '4.5%',
                                  right: '4.5%',
                                  transform: watermarkStyle === 'diagonal_stamp' ? 'rotate(-18deg)' : 'none',
                                }),
                          }}
                          className="absolute z-30 pointer-events-none select-none transition-all"
                        >
                          <div
                            style={{
                              color: watermarkTextColor,
                              fontSize: `${Math.round((watermarkFontSize / 1080) * previewBoxW)}px`,
                              backgroundColor:
                                watermarkStyle === 'solid_banner'
                                  ? watermarkBgColor
                                  : watermarkStyle === 'glass_badge'
                                  ? 'rgba(15, 23, 42, 0.5)'
                                  : 'transparent',
                              backdropFilter: watermarkStyle === 'glass_badge' ? 'blur(4px)' : 'none',
                              border:
                                watermarkStyle === 'diagonal_stamp'
                                  ? `2px solid ${watermarkTextColor}`
                                  : watermarkStyle === 'glass_badge'
                                  ? '1.5px solid rgba(255, 255, 255, 0.65)'
                                  : 'none',
                              textShadow:
                                watermarkStyle === 'solid_banner'
                                  ? 'none'
                                  : '-1px -1px 0px rgba(255,255,255,0.85), 1.5px 1.5px 0px rgba(0,0,0,0.75), 0px 2px 6px rgba(0,0,0,0.6)',
                              WebkitTextStroke:
                                watermarkStyle === 'embossed_logo' || watermarkStyle === 'diagonal_stamp'
                                  ? '0.6px rgba(0,0,0,0.45)'
                                  : 'none',
                            }}
                            className={`px-3.5 py-1.5 font-black tracking-wider whitespace-nowrap text-center ${
                              watermarkStyle === 'glass_badge' ? 'rounded-full shadow-lg' : 'rounded-lg'
                            }`}
                          >
                            {watermarkText}
                          </div>
                        </div>
                      )}

                      {/* OVERLAY NHÃN GÓC CUỐI ẢNH BÊN PHẢI ("Full Comments 👇") */}
                      {shouldRenderCornerCta(activePreset, activeRatio.id) &&
                        cornerCtaText.trim() && (
                        <div
                          style={{
                            bottom: '3.2%',
                            ...(cornerCtaPosition === 'bottom_right'
                              ? { right: '3.2%' }
                              : cornerCtaPosition === 'bottom_left'
                              ? { left: '3.2%' }
                              : { left: '50%', transform: 'translateX(-50%)' }),
                          }}
                          className="absolute z-30 pointer-events-none select-none transition-all"
                        >
                          <div
                            style={{
                              fontSize: `${Math.round((cornerCtaFontSize / 1080) * previewBoxW)}px`,
                              backgroundColor: 'rgba(10, 10, 12, 0.86)',
                              border: '1.5px solid rgba(255, 255, 255, 0.25)',
                              boxShadow: '0 4px 14px rgba(0, 0, 0, 0.5)',
                            }}
                            className="px-3.5 py-1 rounded-full text-white font-extrabold tracking-tight whitespace-nowrap text-center"
                          >
                            {cornerCtaText}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* THANH TẢI ẢNH TRỰC TIẾP NGAY DƯỚI KHUNG CHỈNH ẢNH */}
                <div className="w-full mt-4 pt-3.5 border-t border-slate-800/90 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div className="text-[11px] text-slate-300 flex items-center gap-2 min-w-0">
                    {exportNotice ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold truncate">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{exportNotice}</span>
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        Chỉnh xong tải trực tiếp tại đây • Bấm ra ngoài ô để bỏ viền đỏ
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => {
                        setActiveSlotId(null);
                        void handleDownloadImage('png');
                      }}
                      className="px-3.5 py-2 rounded-xl font-black text-xs bg-rose-600 hover:bg-rose-500 active:scale-[0.98] text-white shadow-md shadow-rose-950/40 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isExporting ? 'Đang xuất...' : 'Tải Ảnh PNG'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => {
                        setActiveSlotId(null);
                        void handleDownloadImage('jpeg');
                      }}
                      className="px-3 py-2 rounded-xl font-bold text-xs bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tải JPG Nhẹ</span>
                    </button>

                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => {
                        setActiveSlotId(null);
                        void handleCopyImage();
                      }}
                      className="px-3 py-2 rounded-xl font-bold text-xs bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      title="Sao chép ảnh vào clipboard để dán Ctrl+V ngay"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Ảnh</span>
                    </button>

                    {currentWorkingTask && (
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => {
                          setActiveSlotId(null);
                          void handleSaveToTask();
                        }}
                        className="px-3 py-2 rounded-xl font-black text-xs bg-emerald-600 hover:bg-emerald-500 text-white transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Lưu Vào Bài</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* CỘT PHẢI (4 COL): THANH ĐIỀU CHỈNH THÔNG SỐ & XUẤT ẢNH */}
            <div className="lg:col-span-4 space-y-4">
              {/* THAO TÁC XUẤT & TẢI ẢNH (QUAN TRỌNG NHẤT) */}
              <div className="bg-gradient-to-br from-rose-500 via-rose-600 to-pink-600 rounded-2xl p-5 text-white shadow-lg shadow-rose-600/20">
                <h3 className="text-sm font-black uppercase tracking-wider flex items-center gap-2 mb-1">
                  <Download className="w-4 h-4" />
                  Xuất & Tải Ảnh Thành Phẩm
                </h3>
                <p className="text-xs text-rose-100 mb-4">
                  Độ phân giải siêu nét (Full HD / 2K), tối ưu hiển thị Facebook & TikTok.
                </p>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => handleDownloadImage('png')}
                    className="w-full py-2.5 px-4 rounded-xl font-black text-xs bg-white text-rose-700 hover:bg-rose-50 active:scale-[0.98] transition-all flex items-center justify-center space-x-2 shadow cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    <span>Tải Ảnh PNG (Nét Căng Chuẩn)</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => handleDownloadImage('jpeg')}
                      className="py-2 px-3 rounded-xl font-bold text-xs bg-rose-700/80 hover:bg-rose-700 text-white border border-rose-400/40 transition-all flex items-center justify-center space-x-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tải JPG Nhẹ</span>
                    </button>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={handleCopyImage}
                      className="py-2 px-3 rounded-xl font-bold text-xs bg-rose-700/80 hover:bg-rose-700 text-white border border-rose-400/40 transition-all flex items-center justify-center space-x-1.5 cursor-pointer disabled:opacity-50"
                      title="Sao chép ảnh vào clipboard để dán Ctrl+V ngay"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Ảnh</span>
                    </button>
                  </div>

                  {currentWorkingTask && (
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={handleSaveToTask}
                      className="w-full mt-2 py-2.5 px-4 rounded-xl font-black text-xs bg-emerald-500 hover:bg-emerald-600 active:scale-[0.98] text-white transition-all flex items-center justify-center space-x-2 shadow cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Lưu Vào Bài: {currentWorkingTask.title.slice(0, 18)}...</span>
                    </button>
                  )}
                </div>
              </div>

              {/* BẢNG TÙY CHỈNH THÔNG SỐ CÓ MENU KHOA HỌC 3 TAB */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-4">
                {/* Thanh Menu 3 Tab Tùy Chỉnh Khoa Học */}
                <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setEditorSettingsTab('logo_cta')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-black transition-all cursor-pointer text-center truncate ${
                      editorSettingsTab === 'logo_cta'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    🏷️ Logo & Nhãn
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorSettingsTab('ratio_border')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-black transition-all cursor-pointer text-center truncate ${
                      editorSettingsTab === 'ratio_border'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    📐 Khung & Nền
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorSettingsTab('all')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-black transition-all cursor-pointer text-center truncate ${
                      editorSettingsTab === 'all'
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    ⚙️ Hiện Tất Cả
                  </button>
                </div>

                {/* 1. TỶ LỆ KHUNG HÌNH */}
                {(editorSettingsTab === 'ratio_border' || editorSettingsTab === 'all') && (
                <div>
                  <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                    <Smartphone className="w-3.5 h-3.5 text-rose-600" />
                    Tỷ lệ khung hình
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {COLLAGE_RATIOS.map((ratio) => (
                      <button
                        key={ratio.id}
                        type="button"
                        onClick={() => setSelectedRatioId(ratio.id)}
                        className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                          selectedRatioId === ratio.id
                            ? 'border-rose-600 bg-rose-50/70 text-rose-900 font-bold ring-1 ring-rose-500'
                            : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="text-xs font-black">{ratio.label}</div>
                        <div className="text-[10px] text-slate-500 font-medium">{ratio.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>
                )}

                {/* 2. VIỀN & KHOẢNG CÁCH */}
                {(editorSettingsTab === 'ratio_border' || editorSettingsTab === 'all') && (
                <>
                <div className="pt-2 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-rose-600" />
                      Viền & Bo Góc
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPadding(3);
                        setGap(3);
                        setBorderRadius(6);
                      }}
                      className="text-[10px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-0.5 rounded-md cursor-pointer transition-colors"
                      title="Đặt lại viền mảnh mặc định (3px / 3px / 6px)"
                    >
                      Viền mảnh mặc định
                    </button>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-slate-600 mb-1">
                      <span>Viền ngoài (Padding)</span>
                      <span className="font-bold">{padding}px</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="28"
                      value={padding}
                      onChange={(e) => setPadding(Number(e.target.value))}
                      className="w-full accent-rose-600 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-slate-600 mb-1">
                      <span>Khoảng cách giữa các ô (Gap)</span>
                      <span className="font-bold">{gap}px</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="24"
                      value={gap}
                      onChange={(e) => setGap(Number(e.target.value))}
                      className="w-full accent-rose-600 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-slate-600 mb-1">
                      <span>Bo góc ảnh (Radius)</span>
                      <span className="font-bold">{borderRadius}px</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="32"
                      value={borderRadius}
                      onChange={(e) => setBorderRadius(Number(e.target.value))}
                      className="w-full accent-rose-600 cursor-pointer"
                    />
                  </div>
                </div>

                {/* 3. MÀU NỀN & GRADIENT */}
                <div className="pt-2 border-t border-slate-100">
                  <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center justify-between mb-2">
                    <span className="flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-rose-600" />
                      Màu nền khung ảnh
                    </span>
                    <span className="text-[10px] text-slate-500 font-semibold">
                      {selectedBackground.name}
                    </span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {COLLAGE_BACKGROUNDS.map((bg, idx) => {
                      const isSelected = selectedBackground.name === bg.name;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedBackground(bg)}
                          style={{ background: bg.value }}
                          className={`w-7 h-7 rounded-lg border transition-all cursor-pointer shadow-2xs relative ${
                            isSelected
                              ? 'ring-2 ring-rose-600 ring-offset-2 scale-110 border-white'
                              : 'border-slate-300 hover:scale-105'
                          }`}
                          title={bg.name}
                        >
                          {isSelected && (
                            <Check className="w-3 h-3 text-white drop-shadow-md mx-auto" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
                </>
                )}

                {/* 4. NHÃN GÓC CUỐI ẢNH BÊN PHẢI ("Full Comments 👇") */}
                {(editorSettingsTab === 'logo_cta' || editorSettingsTab === 'all') && (
                <>
                <div className="pt-2 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-rose-600" />
                      <span>Nhãn Góc Phải Cuối Ảnh</span>
                      <span
                        className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
                          isActiveStoryContext
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {isActiveStoryContext ? 'Story' : 'Bài viết'}
                      </span>
                    </label>
                    <label className="inline-flex items-center cursor-pointer relative">
                      <input
                        type="checkbox"
                        checked={activeShowCornerCta}
                        onChange={(e) => setActiveShowCornerCta(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-7 h-4 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-rose-600"></div>
                    </label>
                  </div>

                  {activeShowCornerCta && (
                    <div className="space-y-2 bg-slate-50/80 p-2.5 rounded-xl border border-slate-200/80">
                      <input
                        type="text"
                        value={cornerCtaText}
                        onChange={(e) => setCornerCtaText(e.target.value)}
                        placeholder="Full Comments 👇"
                        className="w-full text-xs font-bold px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                      />

                      <div className="flex flex-wrap gap-1">
                        {[
                          'Full Comments 👇',
                          'Link In Comments 👇',
                          'See Full Story 👇',
                          'Xem Full Ở Comment 👇',
                        ].map((presetLabel) => (
                          <button
                            key={presetLabel}
                            type="button"
                            onClick={() => setCornerCtaText(presetLabel)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                              cornerCtaText === presetLabel
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {presetLabel}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1 flex-1">
                          {(
                            [
                              { id: 'bottom_right', label: 'Cuối Phải (Chuẩn)' },
                              { id: 'bottom_center', label: 'Giữa Dưới' },
                              { id: 'bottom_left', label: 'Cuối Trái' },
                            ] as const
                          ).map((pos) => (
                            <button
                              key={pos.id}
                              type="button"
                              onClick={() => setCornerCtaPosition(pos.id)}
                              className={`flex-1 py-1 px-1.5 rounded-md border text-[10px] font-bold text-center transition-colors cursor-pointer ${
                                cornerCtaPosition === pos.id
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {pos.label}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center space-x-1 shrink-0">
                          <span className="text-[10px] text-slate-500 font-semibold">Cỡ:</span>
                          <input
                            type="number"
                            min="16"
                            max="52"
                            value={cornerCtaFontSize}
                            onChange={(e) => setCornerCtaFontSize(Number(e.target.value))}
                            className="w-12 text-xs font-bold px-1 py-0.5 bg-white border border-slate-300 rounded text-center"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 5. LOGO NỔI BẢN QUYỀN MỜ (EMBOSSED WATERMARK) & TIÊU ĐỀ */}
                <div className="pt-2 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Type className="w-3.5 h-3.5 text-rose-600" />
                      Logo Bản Quyền Nổi / Watermark
                    </label>
                    <label className="inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showWatermark}
                        onChange={(e) => setShowWatermark(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-7 h-4 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-rose-600"></div>
                    </label>
                  </div>

                  {showWatermark && (
                    <div className="space-y-2.5">
                      <div>
                        <input
                          type="text"
                          value={watermarkText}
                          onChange={(e) => setWatermarkText(e.target.value)}
                          placeholder="VD: © CELEB24H.COM hoặc Tên Fanpage..."
                          className="w-full text-xs font-bold px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                        />
                        {/* Gợi ý nhanh chữ đóng dấu bản quyền */}
                        <div className="flex flex-wrap items-center gap-1 mt-1.5">
                          {[
                            '© CELEB24H.COM',
                            '© CELEB24H',
                            ...(allPageNames.slice(0, 2).map((p) => `© ${p.toUpperCase()}`)),
                            'SWIPE UP ▶',
                          ].map((sample) => (
                            <button
                              key={sample}
                              type="button"
                              onClick={() => setWatermarkText(sample)}
                              className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                                watermarkText === sample
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {sample}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Kiểu hiển thị: Logo Nổi 3D Mờ vs Kính Mờ vs Con Dấu Chéo vs Banner */}
                      <div>
                        <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                          Kiểu đóng dấu bản quyền:
                        </span>
                        <div className="grid grid-cols-2 gap-1.5 text-[11px] font-bold">
                          {[
                            { id: 'embossed_logo', label: '✨ Logo Nổi 3D Mờ' },
                            { id: 'glass_badge', label: '🛡️ Kính Mờ Bản Quyền' },
                            { id: 'diagonal_stamp', label: '🔖 Đóng Dấu Chéo Giữa' },
                            { id: 'solid_banner', label: '📢 Banner Tiêu Đề Đậm' },
                          ].map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setWatermarkStyle(st.id as any)}
                              className={`py-1.5 px-2 rounded-lg border text-left transition-all cursor-pointer truncate ${
                                watermarkStyle === st.id
                                  ? 'bg-rose-50 border-rose-500 text-rose-900 ring-1 ring-rose-500/30 font-black'
                                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Vị trí đóng dấu */}
                      <div>
                        <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                          Vị trí trên khung ảnh:
                        </span>
                        <div className="grid grid-cols-3 gap-1 text-[10px] font-bold">
                          {(
                            [
                              { id: 'center', label: 'Giữa Ảnh (Chìm)' },
                              { id: 'bottom_right', label: 'Góc Dưới Phải' },
                              { id: 'bottom_left', label: 'Góc Dưới Trái' },
                              { id: 'bottom', label: 'Giữa Dưới' },
                              { id: 'top', label: 'Giữa Trên' },
                              { id: 'top_right', label: 'Góc Trên Phải' },
                            ] as const
                          ).map((pos) => (
                            <button
                              key={pos.id}
                              type="button"
                              onClick={() => setWatermarkPosition(pos.id)}
                              className={`py-1 px-1.5 rounded-md border text-center transition-colors cursor-pointer ${
                                watermarkPosition === pos.id
                                  ? 'bg-rose-100 border-rose-400 text-rose-900 font-black'
                                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {pos.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Thanh trượt Độ Mờ / Nổi (Opacity) */}
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                          <span>Độ rõ Logo nổi (Mờ xuyên thấu)</span>
                          <span className="font-black text-rose-700">{watermarkOpacity}%</span>
                        </div>
                        <input
                          type="range"
                          min="18"
                          max="100"
                          value={watermarkOpacity}
                          onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
                          className="w-full accent-rose-600 cursor-pointer"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center space-x-1.5">
                          <span className="text-[10px] text-slate-500 font-semibold">Màu chữ nổi:</span>
                          <input
                            type="color"
                            value={watermarkTextColor}
                            onChange={(e) => setWatermarkTextColor(e.target.value)}
                            className="w-6 h-6 rounded cursor-pointer border border-slate-300"
                          />
                        </div>
                        {watermarkStyle === 'solid_banner' && (
                          <div className="flex items-center space-x-1">
                            <span className="text-[10px] text-slate-500 font-semibold">Nền:</span>
                            <input
                              type="color"
                              value={watermarkBgColor.startsWith('#') ? watermarkBgColor : '#e11d48'}
                              onChange={(e) => setWatermarkBgColor(e.target.value)}
                              className="w-6 h-6 rounded cursor-pointer border border-slate-300"
                            />
                          </div>
                        )}
                        <div className="flex items-center space-x-1">
                          <span className="text-[10px] text-slate-500 font-semibold">Cỡ Logo:</span>
                          <input
                            type="number"
                            min="14"
                            max="72"
                            value={watermarkFontSize}
                            onChange={(e) => setWatermarkFontSize(Number(e.target.value))}
                            className="w-14 text-xs font-bold px-1.5 py-0.5 border border-slate-300 rounded text-center"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                </>
                )}
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {/* ==================================================== */}
      {/* VIEW 1B: LÀM ẢNH QUIZ ĐỐ VUI (4 Ô 1-2-3-4 & A-B-C-D) */}
      {/* ==================================================== */}
      {activeSubTab === 'quiz' && (
        <QuizImageStudioPanel
          sharedPoolPhotos={uploadedPhotos}
          defaultWatermarkText={watermarkText}
        />
      )}

      {/* ==================================================== */}
      {/* VIEW 2: PHÂN CHIA VIỆC CHO NHÂN VIÊN LÀM ẢNH */}
      {/* ==================================================== */}
      {activeSubTab === 'tasks' && (
        <div className="space-y-4">
          {/* 4 Thẻ KPI thống kê nhiệm vụ */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-black">
                {taskStats.total}
              </div>
              <div>
                <div className="text-xs text-slate-500 font-semibold">Tổng Nhiệm Vụ</div>
                <div className="text-base font-black text-slate-900">{taskStats.total} bài</div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center font-black">
                {taskStats.pending}
              </div>
              <div>
                <div className="text-xs text-slate-500 font-semibold">Chờ Thực Hiện</div>
                <div className="text-base font-black text-amber-800">{taskStats.pending} bài</div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center font-black">
                {taskStats.inProgress}
              </div>
              <div>
                <div className="text-xs text-slate-500 font-semibold">Đang Làm</div>
                <div className="text-base font-black text-orange-800">{taskStats.inProgress} bài</div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-black">
                {taskStats.completed}
              </div>
              <div>
                <div className="text-xs text-slate-500 font-semibold">Đã Hoàn Thành</div>
                <div className="text-base font-black text-emerald-800">{taskStats.completed} bài</div>
              </div>
            </div>
          </div>

          {/* Thanh công cụ lọc & nút tạo nhiệm vụ mới */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Nút lọc bài của tôi */}
              <button
                type="button"
                onClick={() =>
                  setTaskFilterStaff((prev) => (prev === 'MY_TASKS' ? 'ALL' : 'MY_TASKS'))
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                  taskFilterStaff === 'MY_TASKS'
                    ? 'bg-rose-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                <span>Bài của tôi ({taskStats.myCount})</span>
              </button>

              {/* Dropdown nhân viên */}
              <select
                value={taskFilterStaff}
                onChange={(e) => setTaskFilterStaff(e.target.value)}
                className="text-xs font-bold bg-white text-slate-800 border border-slate-300 rounded-xl py-1.5 px-3 focus:outline-none focus:ring-2 focus:ring-rose-500 cursor-pointer"
              >
                <option value="ALL">Tất cả nhân viên</option>
                <option value="MY_TASKS">-- Bài của tôi ({currentUser.name}) --</option>
                {availableStaffNames.map((name) => (
                  <option key={name} value={name}>
                    NV: {name}
                  </option>
                ))}
              </select>

              {/* Dropdown trạng thái */}
              <select
                value={taskFilterStatus}
                onChange={(e) => setTaskFilterStatus(e.target.value)}
                className="text-xs font-bold bg-white text-slate-800 border border-slate-300 rounded-xl py-1.5 px-3 focus:outline-none focus:ring-2 focus:ring-rose-500 cursor-pointer"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="pending">Chờ làm</option>
                <option value="in_progress">Đang làm</option>
                <option value="review">Cần sửa</option>
                <option value="completed">Đã xong</option>
              </select>

              {/* Tìm kiếm */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={taskSearchQuery}
                  onChange={(e) => setTaskSearchQuery(e.target.value)}
                  placeholder="Tìm theo tiêu đề, page..."
                  className="pl-8 pr-3 py-1.5 text-xs font-medium border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500 w-44 sm:w-56"
                />
              </div>
            </div>

            {/* Nút Giao việc mới */}
            <button
              type="button"
              onClick={() => {
                setEditingTask(null);
                setTaskWebUrlInput('');
                setTaskForm({
                  title: '',
                  pageName: allPageNames[0] || '',
                  assignedStaff: availableStaffNames[0] || currentUser.name,
                  deadline: 'Hôm nay',
                  presetId: '3-right-hero-60-40',
                  aspectRatio: '3:4',
                  referenceNote: '',
                  sampleImages: '',
                });
                setIsTaskModalOpen(true);
              }}
              className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white shadow-2xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>+ Giao Việc Làm Ảnh Mới</span>
            </button>
          </div>

          {/* BẢNG DANH SÁCH NHIỆM VỤ LÀM ẢNH */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-bold text-center w-12">#</th>
                    <th className="px-4 py-3 font-bold">Nhiệm Vụ & Fanpage</th>
                    <th className="px-4 py-3 font-bold">Nhân Viên Làm Ảnh</th>
                    <th className="px-4 py-3 font-bold">Mẫu Gợi Ý & Tỷ Lệ</th>
                    <th className="px-4 py-3 font-bold">Hạn Chót</th>
                    <th className="px-4 py-3 font-bold text-center">Trạng Thái</th>
                    <th className="px-4 py-3 font-bold text-center">Ảnh Thành Phẩm</th>
                    <th className="px-4 py-3 font-bold text-center">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredTasks.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        Không có nhiệm vụ nào phù hợp với bộ lọc. Bấm &quot;+ Giao Việc Làm Ảnh Mới&quot; để tạo nhiệm vụ!
                      </td>
                    </tr>
                  ) : (
                    filteredTasks.map((task, idx) => {
                      const isAssignedToMe =
                        task.assignedStaff.trim().toLowerCase() === currentUser.name.trim().toLowerCase();

                      return (
                        <tr
                          key={task.id}
                          className={`hover:bg-slate-50/80 transition-colors ${
                            isAssignedToMe ? 'bg-rose-50/25' : ''
                          }`}
                        >
                          <td className="px-4 py-3.5 text-center font-bold text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-bold text-slate-900">{task.title}</div>
                            {task.pageName && (
                              <div className="text-[11px] text-blue-600 font-semibold flex items-center gap-1 mt-0.5">
                                <FileSpreadsheet className="w-3 h-3" />
                                <span>{task.pageName}</span>
                              </div>
                            )}
                            {task.referenceNote && (
                              <div className="text-[11px] text-slate-500 mt-1 line-clamp-2 italic">
                                &quot;{task.referenceNote}&quot;
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center space-x-2">
                              <div className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center font-black text-[10px]">
                                {task.assignedStaff.charAt(0)}
                              </div>
                              <span className="font-bold text-slate-800">
                                {task.assignedStaff}
                              </span>
                            </div>
                            {isAssignedToMe && (
                              <span className="inline-block mt-1 px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 text-[9px] font-black">
                                Việc của bạn
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="text-[11px] font-bold text-slate-800">
                              {task.presetId || 'Mẫu tự do'}
                            </div>
                            <span className="inline-block mt-0.5 px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono">
                              {task.aspectRatio || '1:1'}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 font-bold text-slate-700">
                            {task.deadline || 'Hôm nay'}
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <select
                              value={task.status}
                              onChange={(e) =>
                                onUpdateTask(task.id, {
                                  status: e.target.value as TaskStatus,
                                  updatedAt: new Date().toLocaleDateString('vi-VN'),
                                })
                              }
                              className={`text-[11px] font-black rounded-lg px-2 py-1 border focus:outline-none cursor-pointer ${
                                task.status === 'completed'
                                  ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                  : task.status === 'in_progress'
                                  ? 'bg-orange-100 text-orange-900 border-orange-300'
                                  : task.status === 'review'
                                  ? 'bg-rose-100 text-rose-900 border-rose-300'
                                  : 'bg-amber-100 text-amber-900 border-amber-300'
                              }`}
                            >
                              <option value="pending">Chờ làm</option>
                              <option value="in_progress">Đang làm</option>
                              <option value="review">Cần sửa</option>
                              <option value="completed">Đã xong</option>
                            </select>
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            {task.resultImageUrl ? (
                              <div className="relative group inline-block">
                                <img
                                  src={task.resultImageUrl}
                                  alt="Result"
                                  className="w-12 h-12 object-cover rounded-lg border border-slate-300 shadow-2xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadTaskResultImage(task)}
                                  className="absolute inset-0 bg-black/50 text-white opacity-0 group-hover:opacity-100 transition-opacity rounded-lg flex items-center justify-center cursor-pointer"
                                  title="Chọn vị trí lưu và tải ảnh kết quả"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">Chưa có</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center space-x-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenTaskInStudio(task)}
                                className="px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center space-x-1 shadow-2xs transition-colors cursor-pointer"
                                title="Mở studio ghép ảnh bài này"
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>Ghép ảnh</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTask(task);
                                  setTaskWebUrlInput('');
                                  setTaskForm({
                                    title: task.title,
                                    pageName: task.pageName || '',
                                    assignedStaff: task.assignedStaff,
                                    deadline: task.deadline || '',
                                    presetId: task.presetId || '3-right-hero-60-40',
                                    aspectRatio: task.aspectRatio || '3:4',
                                    referenceNote: task.referenceNote || '',
                                    sampleImages: (task.sampleImages || []).join('\n'),
                                  });
                                  setIsTaskModalOpen(true);
                                }}
                                className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors"
                                title="Sửa thông tin nhiệm vụ"
                              >
                                <Sliders className="w-3.5 h-3.5" />
                              </button>

                              {(currentUser.role === 'admin' || isAssignedToMe) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (confirm(`Xóa nhiệm vụ "${task.title}"?`)) {
                                      onDeleteTask(task.id);
                                    }
                                  }}
                                  className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors"
                                  title="Xóa nhiệm vụ"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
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
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL GIAO VIỆC LÀM ẢNH MỚI / SỬA NHIỆM VỤ */}
      {/* ==================================================== */}
      {isTaskModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-rose-600" />
                <span>{editingTask ? 'Chỉnh Sửa Nhiệm Vụ Làm Ảnh' : 'Giao Việc Làm Ảnh Cho Nhân Viên'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsTaskModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Hút tự động từ Link Web ngay trong Modal Giao Việc */}
            <div className="mt-3 p-3 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2 text-xs">
              <label className="font-extrabold text-rose-950 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-rose-600" />
                <span>Dán link bài viết web để tự điền Tiêu đề & Ảnh trong bài:</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={taskWebUrlInput}
                  onChange={(e) => setTaskWebUrlInput(e.target.value)}
                  placeholder="https://celeb24h.com/1159..."
                  className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                />
                <button
                  type="button"
                  disabled={isExtractingForTask || !taskWebUrlInput.trim()}
                  onClick={async () => {
                    setIsExtractingForTask(true);
                    try {
                      const res = await fetch('/api/extract-web-images', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ url: taskWebUrlInput.trim() }),
                      });
                      const data = await res.json();
                      if (res.ok && data.ok && Array.isArray(data.images)) {
                        const urls = data.images.map((i: any) => i.dataUrl || i.url);
                        setTaskForm((prev) => ({
                          ...prev,
                          title: prev.title || data.title || 'Ghép ảnh bài viết web',
                          sampleImages: urls.join('\n'),
                        }));
                      }
                    } catch {}
                    setIsExtractingForTask(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isExtractingForTask ? 'Đang lấy...' : 'Lấy Ảnh Bài'}
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!taskForm.title.trim()) {
                  alert('Vui lòng nhập tên bài / chủ đề làm ảnh!');
                  return;
                }
                const sampleUrls = taskForm.sampleImages
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean);

                if (editingTask) {
                  onUpdateTask(editingTask.id, {
                    title: taskForm.title.trim(),
                    pageName: taskForm.pageName.trim(),
                    assignedStaff: taskForm.assignedStaff,
                    deadline: taskForm.deadline.trim(),
                    presetId: taskForm.presetId,
                    aspectRatio: taskForm.aspectRatio,
                    referenceNote: taskForm.referenceNote.trim(),
                    sampleImages: sampleUrls.length > 0 ? sampleUrls : editingTask.sampleImages,
                    updatedAt: new Date().toLocaleDateString('vi-VN'),
                  });
                } else {
                  const newTask: ImageTaskItem = {
                    id: `task-${Date.now()}`,
                    title: taskForm.title.trim(),
                    pageName: taskForm.pageName.trim(),
                    assignedStaff: taskForm.assignedStaff,
                    deadline: taskForm.deadline.trim() || 'Hôm nay',
                    presetId: taskForm.presetId,
                    aspectRatio: taskForm.aspectRatio,
                    referenceNote: taskForm.referenceNote.trim(),
                    sampleImages: sampleUrls.length > 0 ? sampleUrls : SAMPLE_STUDIO_IMAGES.slice(0, 2),
                    status: 'pending',
                    createdBy: currentUser.name,
                    createdAt: new Date().toLocaleDateString('vi-VN'),
                  };
                  onAddTask(newTask);
                }
                setIsTaskModalOpen(false);
              }}
              className="space-y-3.5 mt-3.5 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Tiêu đề bài viết / Chủ đề làm ảnh *
                </label>
                <input
                  type="text"
                  required
                  value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                  placeholder="VD: Ghép ảnh Story FB Before/After giới thiệu phim hành động"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500 font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Giao cho nhân viên làm ảnh *
                  </label>
                  <select
                    value={taskForm.assignedStaff}
                    onChange={(e) => setTaskForm({ ...taskForm, assignedStaff: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500 font-bold bg-white"
                  >
                    {availableStaffNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Thuộc Fanpage (nếu có)
                  </label>
                  <input
                    type="text"
                    value={taskForm.pageName}
                    onChange={(e) => setTaskForm({ ...taskForm, pageName: e.target.value })}
                    placeholder="VD: Action Overload Zone"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500 font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Hạn chót (Deadline)
                  </label>
                  <input
                    type="text"
                    value={taskForm.deadline}
                    onChange={(e) => setTaskForm({ ...taskForm, deadline: e.target.value })}
                    placeholder="VD: 15/10 hoặc 18h"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500 font-medium"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Gợi ý mẫu ghép
                  </label>
                  <select
                    value={taskForm.presetId}
                    onChange={(e) => setTaskForm({ ...taskForm, presetId: e.target.value })}
                    className="w-full px-2 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500 font-medium bg-white"
                  >
                    <option value="3-right-hero-60-40">2 Xếp Trái 42% + 1 Lớn Phải 58%</option>
                    <option value="3-left-hero-60-40">1 Lớn Trái 58% + 2 Xếp Phải 42%</option>
                    <option value="3-top-big">1 Banner trên + 2 Dưới</option>
                    <option value="3-bottom-big">2 Ô trên + 1 Banner dưới</option>
                    <option value="3-editorial-split-bottom-title">3 Ảnh Tạp Chí + Chữ Dưới</option>
                    <option value="story-fb-before-after-classic">Story FB (Before/After)</option>
                    <option value="story-fb-before-after-white-tag">Story FB (Before/After Nền Trắng)</option>
                    <option value="story-fb-headline-now-then">Story FB (Báo chí Viral)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Tỷ lệ khung
                  </label>
                  <select
                    value={taskForm.aspectRatio}
                    onChange={(e) => setTaskForm({ ...taskForm, aspectRatio: e.target.value })}
                    className="w-full px-2 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500 font-bold bg-white"
                  >
                    <option value="3:4">3:4 Chân dung</option>
                    <option value="4:5">4:5 Dọc Feed</option>
                    <option value="9:16">9:16 Story</option>
                    <option value="1:1">1:1 Vuông</option>
                    <option value="16:9">16:9 Ngang</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Yêu cầu chi tiết / Ghi chú cho nhân viên
                </label>
                <textarea
                  rows={2}
                  value={taskForm.referenceNote}
                  onChange={(e) => setTaskForm({ ...taskForm, referenceNote: e.target.value })}
                  placeholder="VD: Ghép ảnh sắc nét, bo góc 12px, chèn tiêu đề SWIPE UP đỏ nổi bật..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Link ảnh tư liệu / ảnh mẫu (mỗi link 1 dòng)
                </label>
                <textarea
                  rows={2}
                  value={taskForm.sampleImages}
                  onChange={(e) => setTaskForm({ ...taskForm, sampleImages: e.target.value })}
                  placeholder="https://images.unsplash.com/photo-..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500 font-mono text-[11px]"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsTaskModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black shadow cursor-pointer"
                >
                  {editingTask ? 'Cập Nhật' : 'Giao Việc Ngay'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ImageEnhanceModal
        isOpen={enhanceModalIndex !== null}
        onClose={() => setEnhanceModalIndex(null)}
        photos={uploadedPhotos}
        initialIndex={enhanceModalIndex ?? 0}
        originalsMap={enhancedOriginalsMap}
        presetId={enhancePresetId}
        params={customEnhanceParams}
        isBusyBatch={isEnhancingBatch}
        batchProgressLabel={enhanceProgressLabel}
        onApplySingle={(photoIdx, enhancedUrl, origSrc, nextPresetId, nextParams) => {
          setEnhancePresetId(nextPresetId);
          setCustomEnhanceParams(nextParams);
          const prevUrl = uploadedPhotos[photoIdx];
          setEnhancedOriginalsMap((prev) => ({ ...prev, [enhancedUrl]: origSrc }));
          setUploadedPhotos((prev) =>
            prev.map((p, idx) => (idx === photoIdx ? enhancedUrl : p))
          );
          if (prevUrl) {
            setSlotAssignments((oldSlots) => {
              const next = { ...oldSlots };
              Object.keys(next).forEach((k) => {
                const sk = Number(k);
                if (next[sk] === prevUrl) next[sk] = enhancedUrl;
              });
              return next;
            });
          }
          setExportNotice(`Đã áp dụng làm nét HD cho ảnh #${photoIdx + 1} (giữ nguyên ảnh gốc)!`);
          setTimeout(() => setExportNotice(null), 3200);
        }}
        onApplyAll={async (nextPresetId, nextParams) => {
          await handleEnhanceAllUploadedPhotos(nextPresetId, nextParams);
        }}
        onRevertSingle={handleRevertSinglePhotoToOriginal}
      />

      <SaveImageConfirmModal
        pendingSave={pendingSaveDialog}
        onClose={() => setPendingSaveDialog(null)}
        onSaved={(savedName) => {
          setExportNotice(`Đã tải ảnh "${savedName}" thành công!`);
          setTimeout(() => setExportNotice(null), 3500);
        }}
      />
    </div>
  );
}
