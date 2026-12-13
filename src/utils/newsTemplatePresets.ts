export type NewsTemplateId = 'breaking_siren_flag' | 'breaking_split_two' | 'breaking_inset_box';

export type NewsAspectRatio = '4:5' | '1:1' | '3:4' | '9:16';

export type NewsBottomRibbonStyle = 'us_flag' | 'vn_flag' | 'red_ticker' | 'none';

export type NewsInsetPosition = 'left' | 'right';

export type NewsPhotoSlotKey = 'primary' | 'secondary';

export interface NewsPhotoTransform {
  zoom: number; // 0.6..2.5
  offsetX: number; // -50..50 (% of slot width)
  offsetY: number; // -50..50 (% of slot height)
  flipX: boolean;
}

export interface NewsTemplateTextState {
  bannerLabel: string; // e.g., "BREAKING", "BREAKING NEWS", "JUST IN", "TIN NÓNG"
  headline: string; // Optional sub-headline if user wants text below/above
  highlightWord: string; // Optional accent word highlighted in yellow
  tickerText: string; // Optional ticker when bottomRibbon === 'red_ticker'
}

export interface NewsTemplatePreset {
  id: NewsTemplateId;
  name: string;
  shortLabel: string;
  subtitle: string;
  photoSlots: 1 | 2;
  primarySlotLabel: string;
  secondarySlotLabel?: string;
  defaultAspectRatio: NewsAspectRatio;
  accentHex: string;
  defaults: NewsTemplateTextState;
  defaultRibbon: NewsBottomRibbonStyle;
  defaultBannerY: number; // 0..1 normalized center Y of BREAKING bar
}

export const NEWS_ASPECT_RATIOS: {
  id: NewsAspectRatio;
  label: string;
  width: number;
  height: number;
  hint: string;
}[] = [
  { id: '4:5', label: '4:5 Tin Nóng Chuẩn (1600×2000)', width: 1600, height: 2000, hint: 'Giống mẫu 1 & mẫu 3' },
  { id: '1:1', label: '1:1 Vuông Chia Đôi (1600×1600)', width: 1600, height: 1600, hint: 'Giống hệt mẫu 2' },
  { id: '3:4', label: '3:4 Facebook Feed (1620×2160)', width: 1620, height: 2160, hint: 'Chuẩn bài viết Fanpage' },
  { id: '9:16', label: '9:16 Story / Reels (1080×1920)', width: 1080, height: 1920, hint: 'Dọc toàn màn hình' },
];

export const NEWS_BOTTOM_RIBBONS: {
  id: NewsBottomRibbonStyle;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'us_flag', label: 'Cờ Mỹ Lượn Sóng (Giống mẫu 1)', shortLabel: 'Cờ Mỹ' },
  { id: 'vn_flag', label: 'Cờ Việt Nam Lượn Sóng', shortLabel: 'Cờ VN' },
  { id: 'red_ticker', label: 'Dải Đỏ Chạy Tin', shortLabel: 'Dải Đỏ' },
  { id: 'none', label: 'Không hiện dải đáy', shortLabel: 'Tắt' },
];

export const QUICK_BANNER_LABELS = [
  'BREAKING',
  'BREAKING NEWS',
  'JUST IN',
  'URGENT',
  'TIN NÓNG',
  'KHẨN CẤP',
] as const;

export const NEWS_REFERENCE_IMAGE = '/assets/aistudio/image_dd87bca5.png';

export const NEWS_TEMPLATE_PRESETS: NewsTemplatePreset[] = [
  {
    id: 'breaking_siren_flag',
    name: 'Mẫu 1: 1 Ảnh + Đèn Còi + Cờ Sóng',
    shortLabel: 'Mẫu 1 · Cờ Sóng',
    subtitle: '1 ảnh chân dung toàn khung, dải đen BREAKING đôi đèn còi đỏ, vạch laser đỏ & cờ lượn sóng đáy.',
    photoSlots: 1,
    primarySlotLabel: 'Ảnh Chính Toàn Khung',
    defaultAspectRatio: '4:5',
    accentHex: '#dc2626',
    defaults: {
      bannerLabel: 'BREAKING',
      headline: '',
      highlightWord: '',
      tickerText: '',
    },
    defaultRibbon: 'us_flag',
    defaultBannerY: 0.69,
  },
  {
    id: 'breaking_split_two',
    name: 'Mẫu 2: Chia Đôi 2 Ảnh Trái / Phải',
    shortLabel: 'Mẫu 2 · Chia Đôi 2 Ảnh',
    subtitle: 'Ghép 2 chân dung trái – phải cân đối có vạch ngăn giữa, thanh đen BREAKING đèn còi đỏ nằm sát đáy.',
    photoSlots: 2,
    primarySlotLabel: 'Ảnh Bên Trái (#1)',
    secondarySlotLabel: 'Ảnh Bên Phải (#2)',
    defaultAspectRatio: '1:1',
    accentHex: '#b91c1c',
    defaults: {
      bannerLabel: 'BREAKING',
      headline: '',
      highlightWord: '',
      tickerText: '',
    },
    defaultRibbon: 'none',
    defaultBannerY: 0.89,
  },
  {
    id: 'breaking_inset_box',
    name: 'Mẫu 3: Ảnh Lớn + Khung Phụ Viền Đỏ',
    shortLabel: 'Mẫu 3 · Khung Viền Đỏ',
    subtitle: '1 ảnh nhân vật chính toàn khung + 1 khung ảnh phụ viền đỏ nổi bật (tùy chọn đen trắng) + thanh BREAKING.',
    photoSlots: 2,
    primarySlotLabel: 'Ảnh Nhân Vật Chính (Nền)',
    secondarySlotLabel: 'Ảnh Phụ Khung Viền Đỏ',
    defaultAspectRatio: '4:5',
    accentHex: '#dc2626',
    defaults: {
      bannerLabel: 'BREAKING',
      headline: '',
      highlightWord: '',
      tickerText: '',
    },
    defaultRibbon: 'none',
    defaultBannerY: 0.8,
  },
];

export function getNewsTemplatePreset(id: NewsTemplateId): NewsTemplatePreset {
  return NEWS_TEMPLATE_PRESETS.find((p) => p.id === id) || NEWS_TEMPLATE_PRESETS[0];
}

export function resolveNewsDimensions(ratio: NewsAspectRatio): { width: number; height: number } {
  const found = NEWS_ASPECT_RATIOS.find((r) => r.id === ratio);
  return found ? { width: found.width, height: found.height } : { width: 1600, height: 2000 };
}

export function createDefaultNewsPhotoTransform(): NewsPhotoTransform {
  return {
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    flipX: false,
  };
}

export function normalizeBannerLabel(raw: string, fallback = 'BREAKING'): string {
  const cleaned = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  if (!cleaned) return fallback;
  return cleaned.slice(0, 28);
}

/**
 * Splits a news headline cleanly into balanced lines (up to `maxLines`) respecting max characters per line.
 */
export function wrapNewsHeadlineLines(
  rawText: string,
  maxCharsPerLine = 26,
  maxLines = 3
): string[] {
  const cleaned = String(rawText || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const safeLimit = Math.max(8, maxCharsPerLine);
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
      continue;
    }
    if (`${current} ${word}`.length <= safeLimit) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        break;
      }
    }
  }

  const consumedWords =
    lines.reduce((acc, l) => acc + l.split(' ').length, 0) + (current ? current.split(' ').length : 0);
  if (consumedWords < words.length) {
    const rest = words.slice(consumedWords).join(' ');
    current = current ? `${current} ${rest}` : rest;
  }

  if (current) {
    lines.push(current);
  }

  return lines.slice(0, maxLines);
}

export function matchesHighlightToken(token: string, highlightWord: string): boolean {
  const cleanTarget = String(highlightWord || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9À-Ỹ]/gi, '');
  if (!cleanTarget) return false;
  const cleanToken = String(token || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9À-Ỹ]/gi, '');
  return cleanToken.length > 0 && cleanToken === cleanTarget;
}
