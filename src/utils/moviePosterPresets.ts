export type MoviePosterStyleId =
  | 'action_thriller'
  | 'gothic_horror'
  | 'epic_fantasy'
  | 'scifi_cyber';

export type MoviePosterAspectRatio = '2:3' | '3:4' | '9:16';

export type PosterSlotKey =
  | 'backdrop'
  | 'hero'
  | 'leftLead'
  | 'rightLead'
  | 'sideUpper'
  | 'sideLower'
  | 'bottomScene';

export interface PosterSlotGeometry {
  key: PosterSlotKey;
  label: string;
  roleHint: string;
  /** Center X in normalized poster width (0..1) */
  cx: number;
  /** Center Y in normalized poster height (0..1) */
  cy: number;
  /** Width in normalized poster width (0..1) */
  w: number;
  /** Height in normalized poster height (0..1) */
  h: number;
  /** Feather strength (0.15 = crisp, 0.55 = soft cinema fog blend) */
  feather: number;
  /** Z-order: lower drawn first, higher in front */
  zIndex: number;
  /** Mask shape */
  maskType: 'ellipse' | 'arch' | 'bottom_fade' | 'full';
}

export interface PosterLayerState {
  imageUrl: string;
  zoom: number;
  offsetX: number;
  offsetY: number;
  flipX: boolean;
  opacity: number;
  brightness: number;
  contrast: number;
}

export interface MoviePosterTextState {
  topTagline: string;
  topAccentWord: string;
  titleTop: string;
  titleMain: string;
  sequelNumber: string;
  subtitleLine: string;
  castNames: string[];
  bottomTagline: string;
  releaseLine: string;
  networkLine: string;
}

export interface MoviePosterStylePreset {
  id: MoviePosterStyleId;
  name: string;
  shortName: string;
  genreLabel: string;
  description: string;
  referenceImage: string;
  accentHex: string;
  palette: {
    bgTop: string;
    bgMid: string;
    bgBottom: string;
    fogTint: string;
    leftRim: string;
    rightRim: string;
    titlePrimaryStart: string;
    titlePrimaryEnd: string;
    titleAccentStart: string;
    titleAccentEnd: string;
    subtitleColor: string;
    taglineColor: string;
    taglineAccent: string;
  };
  typography: {
    displayFont: string;
    secondaryFont: string;
    titleYRatio: number;
    castPosition: 'below_title' | 'top_bar' | 'hidden';
    angledTitleDeg: number;
  };
  fx: 'sniper_crosshair' | 'occult_horror' | 'fire_ice_embers' | 'cyber_plasma';
  slots: PosterSlotGeometry[];
  defaults: MoviePosterTextState;
}

export const MOVIE_POSTER_ASPECT_RATIOS: {
  id: MoviePosterAspectRatio;
  label: string;
  width: number;
  height: number;
  hint: string;
}[] = [
  { id: '2:3', label: '2:3 Rạp Phim (1600×2400)', width: 1600, height: 2400, hint: 'Chuẩn Poster Hollywood' },
  { id: '3:4', label: '3:4 Facebook Feed (1620×2160)', width: 1620, height: 2160, hint: 'Đẹp trên Fanpage' },
  { id: '9:16', label: '9:16 Story / Reels (1080×1920)', width: 1080, height: 1920, hint: 'Dọc toàn màn hình' },
];

export function resolvePosterDimensions(ratio: MoviePosterAspectRatio): {
  width: number;
  height: number;
} {
  const found = MOVIE_POSTER_ASPECT_RATIOS.find((r) => r.id === ratio);
  return found ? { width: found.width, height: found.height } : { width: 1600, height: 2400 };
}

export const MOVIE_POSTER_PRESETS: MoviePosterStylePreset[] = [
  {
    id: 'action_thriller',
    name: 'Mẫu 1: Điệp Viên & Hành Động',
    shortName: 'Hành Động Điệp Viên',
    genreLabel: 'Spy Action Thriller',
    description: 'Sương lạnh xanh thép, chữ đỏ sờn mạnh mẽ, tâm ngắm bắn tỉa & dải cast dọc.',
    referenceImage: '/assets/aistudio/932563160_2435075047236953_543933750531207025_n_4831f8c2.jfif',
    accentHex: '#dc2626',
    palette: {
      bgTop: '#0d1a22',
      bgMid: '#142630',
      bgBottom: '#060a0e',
      fogTint: 'rgba(13, 28, 36, 0.72)',
      leftRim: 'rgba(56, 189, 248, 0.24)',
      rightRim: 'rgba(220, 38, 38, 0.22)',
      titlePrimaryStart: '#ffffff',
      titlePrimaryEnd: '#cbd5e1',
      titleAccentStart: '#ff2b2b',
      titleAccentEnd: '#991b1b',
      subtitleColor: '#f8fafc',
      taglineColor: '#e2e8f0',
      taglineAccent: '#ef4444',
    },
    typography: {
      displayFont: '"Bebas Neue", "Oswald", sans-serif',
      secondaryFont: '"Oswald", "Plus Jakarta Sans", sans-serif',
      titleYRatio: 0.675,
      castPosition: 'below_title',
      angledTitleDeg: 0,
    },
    fx: 'sniper_crosshair',
    slots: [
      {
        key: 'backdrop',
        label: 'Nền Thành Phố / Bối Cảnh',
        roleHint: 'Ảnh thành phố sương mù, trực thăng, cầu đêm...',
        cx: 0.5,
        cy: 0.35,
        w: 1.0,
        h: 0.78,
        feather: 0.2,
        zIndex: 0,
        maskType: 'full',
      },
      {
        key: 'leftLead',
        label: 'Nhân Vật Phụ Trái (#2)',
        roleHint: 'Chân dung nữ chính / cộng sự bên trái',
        cx: 0.2,
        cy: 0.35,
        w: 0.46,
        h: 0.44,
        feather: 0.46,
        zIndex: 2,
        maskType: 'ellipse',
      },
      {
        key: 'sideUpper',
        label: 'Nhân Vật Phải Trên (#3)',
        roleHint: 'Chân dung nhân vật phản diện / chỉ huy',
        cx: 0.81,
        cy: 0.21,
        w: 0.38,
        h: 0.29,
        feather: 0.48,
        zIndex: 1,
        maskType: 'ellipse',
      },
      {
        key: 'rightLead',
        label: 'Nhân Vật Phải Giữa (#4)',
        roleHint: 'Chân dung đặc vụ / đồng minh',
        cx: 0.84,
        cy: 0.38,
        w: 0.36,
        h: 0.28,
        feather: 0.48,
        zIndex: 2,
        maskType: 'ellipse',
      },
      {
        key: 'sideLower',
        label: 'Nhân Vật Phải Dưới (#5)',
        roleHint: 'Chân dung thanh tra / điệp viên',
        cx: 0.85,
        cy: 0.54,
        w: 0.35,
        h: 0.27,
        feather: 0.48,
        zIndex: 3,
        maskType: 'ellipse',
      },
      {
        key: 'hero',
        label: 'Nhân Vật Chính Trung Tâm (#1)',
        roleHint: 'Chân dung cận mặt nam/nữ chính nổi bật nhất',
        cx: 0.49,
        cy: 0.36,
        w: 0.72,
        h: 0.58,
        feather: 0.42,
        zIndex: 4,
        maskType: 'arch',
      },
      {
        key: 'bottomScene',
        label: 'Cảnh Hành Động Đáy Poster',
        roleHint: 'Ảnh phố mưa, bóng lưng bước đi, xe rượt đuổi...',
        cx: 0.5,
        cy: 0.89,
        w: 1.0,
        h: 0.26,
        feather: 0.45,
        zIndex: 5,
        maskType: 'bottom_fade',
      },
    ],
    defaults: {
      topTagline: 'HE ESCAPED THE HUNT. BUT THE PAST NEVER MISSES ITS TARGET.',
      topAccentWord: 'TARGET.',
      titleTop: 'THE DAY OF THE',
      titleMain: 'JACKAL',
      sequelNumber: '',
      subtitleLine: 'SEASON 2',
      castNames: ['EDDIE REDMAYNE', 'ÚRSULA CORBERÓ', 'MATT BOMER', 'PABLO SCHREIBER', 'WERUCHE OPIA'],
      bottomTagline: 'THE HUNT CONTINUES IN 2027',
      releaseLine: 'SPRING 2027',
      networkLine: 'SKY | PEACOCK',
    },
  },
  {
    id: 'gothic_horror',
    name: 'Mẫu 2: Kinh Dị Siêu Nhiên',
    shortName: 'Kinh Dị Ma Ám',
    genreLabel: 'Gothic Supernatural Horror',
    description: 'Trăng rằm lạnh xanh đêm, chữ bạc cổ điển rùng rợn & vòng tròn ma thuật đỏ thẫm.',
    referenceImage: '/assets/aistudio/934979308_2290333221823584_5103791177006703706_n_c57d9f62.jfif',
    accentHex: '#991b1b',
    palette: {
      bgTop: '#050814',
      bgMid: '#0d192b',
      bgBottom: '#040509',
      fogTint: 'rgba(6, 12, 26, 0.76)',
      leftRim: 'rgba(147, 197, 253, 0.28)',
      rightRim: 'rgba(185, 28, 28, 0.28)',
      titlePrimaryStart: '#f8fafc',
      titlePrimaryEnd: '#94a3b8',
      titleAccentStart: '#f1f5f9',
      titleAccentEnd: '#64748b',
      subtitleColor: '#e2e8f0',
      taglineColor: '#cbd5e1',
      taglineAccent: '#dc2626',
    },
    typography: {
      displayFont: '"Cinzel", "Cormorant Garamond", serif',
      secondaryFont: '"Cinzel", serif',
      titleYRatio: 0.805,
      castPosition: 'hidden',
      angledTitleDeg: 0,
    },
    fx: 'occult_horror',
    slots: [
      {
        key: 'backdrop',
        label: 'Biệt Thự Ma Ám / Bầu Trời Trăng',
        roleHint: 'Nhà cổ bỏ hoang, trăng tròn, mây đen u ám',
        cx: 0.5,
        cy: 0.34,
        w: 1.0,
        h: 0.72,
        feather: 0.22,
        zIndex: 0,
        maskType: 'full',
      },
      {
        key: 'sideUpper',
        label: 'Bóng Ma / Phản Diện Trên Trái (#4)',
        roleHint: 'Nhân vật bí ẩn phía sau bên trái',
        cx: 0.22,
        cy: 0.36,
        w: 0.36,
        h: 0.32,
        feather: 0.52,
        zIndex: 1,
        maskType: 'ellipse',
      },
      {
        key: 'sideLower',
        label: 'Bóng Ma / Phản Diện Trên Phải (#5)',
        roleHint: 'Nhân vật bí ẩn phía sau bên phải',
        cx: 0.78,
        cy: 0.36,
        w: 0.36,
        h: 0.32,
        feather: 0.52,
        zIndex: 1,
        maskType: 'ellipse',
      },
      {
        key: 'leftLead',
        label: 'Nhân Vật Trái (#2)',
        roleHint: 'Nam phụ / nạn nhân bên trái',
        cx: 0.22,
        cy: 0.62,
        w: 0.42,
        h: 0.36,
        feather: 0.45,
        zIndex: 2,
        maskType: 'ellipse',
      },
      {
        key: 'rightLead',
        label: 'Nhân Vật Phải (#3)',
        roleHint: 'Nữ phụ / nạn nhân bên phải',
        cx: 0.79,
        cy: 0.63,
        w: 0.42,
        h: 0.36,
        feather: 0.45,
        zIndex: 2,
        maskType: 'ellipse',
      },
      {
        key: 'hero',
        label: 'Nhân Vật Chính Trung Tâm (#1)',
        roleHint: 'Gương mặt hoảng sợ trung tâm nổi bật nhất',
        cx: 0.5,
        cy: 0.56,
        w: 0.64,
        h: 0.52,
        feather: 0.4,
        zIndex: 4,
        maskType: 'arch',
      },
      {
        key: 'bottomScene',
        label: 'Cổng Nghĩa Trang / Sương Khói Đáy',
        roleHint: 'Hàng rào sắt, khói mờ, lối vào u ám',
        cx: 0.5,
        cy: 0.91,
        w: 1.0,
        h: 0.24,
        feather: 0.48,
        zIndex: 5,
        maskType: 'bottom_fade',
      },
    ],
    defaults: {
      topTagline: '13 GHOSTS. 13 TRAGIC STORIES. 1 CURSED HOUSE.',
      topAccentWord: 'CURSED',
      titleTop: 'THIRTEEN',
      titleMain: 'GHOSTS',
      sequelNumber: '',
      subtitleLine: 'THE ANTHOLOGY SERIES',
      castNames: [],
      bottomTagline: 'DISCOVER THE PAIN... FEAR THE CURSE.',
      releaseLine: '(2026)',
      networkLine: '',
    },
  },
  {
    id: 'epic_fantasy',
    name: 'Mẫu 3: Sử Thi Rồng & Ngai Vàng',
    shortName: 'Sử Thi Giả Tưởng',
    genreLabel: 'Epic Medieval Fantasy',
    description: 'Ánh sáng Băng & Lửa đối lập, chữ Vàng Đồng chạm khắc nổi + số phần lớn & tàn lửa bay.',
    referenceImage: '/assets/aistudio/933165206_1460580358970730_4183732983428103069_n_25e81b0e.jfif',
    accentHex: '#d97706',
    palette: {
      bgTop: '#0f172a',
      bgMid: '#1e1b18',
      bgBottom: '#0c0a09',
      fogTint: 'rgba(18, 16, 15, 0.68)',
      leftRim: 'rgba(96, 165, 250, 0.32)',
      rightRim: 'rgba(249, 115, 22, 0.36)',
      titlePrimaryStart: '#fef3c7',
      titlePrimaryEnd: '#b45309',
      titleAccentStart: '#fde68a',
      titleAccentEnd: '#92400e',
      subtitleColor: '#fde68a',
      taglineColor: '#f8fafc',
      taglineAccent: '#f59e0b',
    },
    typography: {
      displayFont: '"Cinzel", "Cormorant Garamond", serif',
      secondaryFont: '"Cinzel", serif',
      titleYRatio: 0.645,
      castPosition: 'hidden',
      angledTitleDeg: 0,
    },
    fx: 'fire_ice_embers',
    slots: [
      {
        key: 'backdrop',
        label: 'Lâu Đài / Rồng Lửa & Bầu Trời',
        roleHint: 'Thành trì tuyết phủ, rồng phun lửa, bầu trời bão',
        cx: 0.5,
        cy: 0.32,
        w: 1.0,
        h: 0.72,
        feather: 0.2,
        zIndex: 0,
        maskType: 'full',
      },
      {
        key: 'sideUpper',
        label: 'Nhân Vật Đỉnh Tháp (#1 Trên)',
        roleHint: 'Nữ hoàng / vị vua uy quyền ở đỉnh bố cục',
        cx: 0.5,
        cy: 0.2,
        w: 0.48,
        h: 0.34,
        feather: 0.45,
        zIndex: 2,
        maskType: 'ellipse',
      },
      {
        key: 'leftLead',
        label: 'Chiến Binh Trái (#2)',
        roleHint: 'Nam chính mặc áo choàng lông bên trái',
        cx: 0.23,
        cy: 0.36,
        w: 0.48,
        h: 0.42,
        feather: 0.44,
        zIndex: 3,
        maskType: 'ellipse',
      },
      {
        key: 'rightLead',
        label: 'Chiến Binh Phải (#3)',
        roleHint: 'Nữ chiến binh / đồng minh bên phải',
        cx: 0.76,
        cy: 0.38,
        w: 0.46,
        h: 0.4,
        feather: 0.44,
        zIndex: 3,
        maskType: 'ellipse',
      },
      {
        key: 'sideLower',
        label: 'Nhân Vật Phụ Góc Phải (#5)',
        roleHint: 'Quân sư / nhân vật phụ góc dưới phải',
        cx: 0.89,
        cy: 0.5,
        w: 0.28,
        h: 0.26,
        feather: 0.48,
        zIndex: 2,
        maskType: 'ellipse',
      },
      {
        key: 'hero',
        label: 'Nhân Vật Chính Giữa (#4 Trung Tâm)',
        roleHint: 'Nữ hoàng / anh hùng trung tâm đội vương miện',
        cx: 0.5,
        cy: 0.44,
        w: 0.54,
        h: 0.4,
        feather: 0.4,
        zIndex: 4,
        maskType: 'arch',
      },
      {
        key: 'bottomScene',
        label: 'Đại Quân & Chiến Trường Đáy',
        roleHint: 'Bóng lưng chiến binh trước quân đoàn & cờ chiến',
        cx: 0.5,
        cy: 0.89,
        w: 1.0,
        h: 0.28,
        feather: 0.42,
        zIndex: 5,
        maskType: 'bottom_fade',
      },
    ],
    defaults: {
      topTagline: 'THE THRONE IS GONE... BUT THE GAME NEVER ENDS.',
      topAccentWord: 'GAME',
      titleTop: 'GAME OF',
      titleMain: 'THRONES',
      sequelNumber: '9',
      subtitleLine: '(2026)',
      castNames: [],
      bottomTagline: 'FIRE AND BLOOD... ONCE MORE.',
      releaseLine: '2026',
      networkLine: '',
    },
  },
  {
    id: 'scifi_cyber',
    name: 'Mẫu 4: Sci-Fi Cyberpunk Hành Động',
    shortName: 'Sci-Fi Viễn Tưởng',
    genreLabel: 'Sci-Fi Cyberpunk Action',
    description: 'Ánh xanh điện tử rực lửa, vệt kiếm plasma chéo, chữ nghiêng ánh kim + số phần đỏ rực.',
    referenceImage: '/assets/aistudio/935782908_1467559711490733_5901521404870267088_n_ce522ef6.jfif',
    accentHex: '#0284c7',
    palette: {
      bgTop: '#08203e',
      bgMid: '#0c2d57',
      bgBottom: '#060c18',
      fogTint: 'rgba(7, 25, 52, 0.64)',
      leftRim: 'rgba(56, 189, 248, 0.36)',
      rightRim: 'rgba(239, 68, 68, 0.3)',
      titlePrimaryStart: '#ffffff',
      titlePrimaryEnd: '#93c5fd',
      titleAccentStart: '#ff3b30',
      titleAccentEnd: '#b91c1c',
      subtitleColor: '#facc15',
      taglineColor: '#f8fafc',
      taglineAccent: '#facc15',
    },
    typography: {
      displayFont: '"Oswald", "Bebas Neue", sans-serif',
      secondaryFont: '"Oswald", sans-serif',
      titleYRatio: 0.65,
      castPosition: 'top_bar',
      angledTitleDeg: -8,
    },
    fx: 'cyber_plasma',
    slots: [
      {
        key: 'backdrop',
        label: 'Thành Phố Tương Lai / Bầu Trời Xanh',
        roleHint: 'Thành phố bay, tháp cyberpunk, bầu trời mây xanh',
        cx: 0.5,
        cy: 0.34,
        w: 1.0,
        h: 0.72,
        feather: 0.2,
        zIndex: 0,
        maskType: 'full',
      },
      {
        key: 'leftLead',
        label: 'Cố Vấn / Đồng Minh Trái (#2)',
        roleHint: 'Nhân vật đồng hành bên trái',
        cx: 0.2,
        cy: 0.29,
        w: 0.44,
        h: 0.4,
        feather: 0.44,
        zIndex: 2,
        maskType: 'ellipse',
      },
      {
        key: 'rightLead',
        label: 'Phản Diện / Đối Thủ Phải (#3)',
        roleHint: 'Nhân vật phản diện cyborg bên phải',
        cx: 0.82,
        cy: 0.39,
        w: 0.46,
        h: 0.44,
        feather: 0.44,
        zIndex: 2,
        maskType: 'ellipse',
      },
      {
        key: 'hero',
        label: 'Nữ / Nam Chiến Binh Trung Tâm (#1)',
        roleHint: 'Nhân vật chính cầm vũ khí / nhìn hướng lên',
        cx: 0.48,
        cy: 0.35,
        w: 0.68,
        h: 0.58,
        feather: 0.38,
        zIndex: 4,
        maskType: 'arch',
      },
      {
        key: 'bottomScene',
        label: 'Đấu Trường / Đại Chiến Đáy Poster',
        roleHint: 'Đấu trường, robot chiến đấu, bóng lưng anh hùng',
        cx: 0.5,
        cy: 0.87,
        w: 1.0,
        h: 0.3,
        feather: 0.42,
        zIndex: 5,
        maskType: 'bottom_fade',
      },
    ],
    defaults: {
      topTagline: 'ALITA RETURNS. THE BATTLE FOR ZALEM HAS ONLY JUST BEGUN!',
      topAccentWord: 'BATTLE',
      titleTop: '',
      titleMain: 'ALITA',
      sequelNumber: '2',
      subtitleLine: 'BATTLE ANGEL',
      castNames: ['ROSA SALAZAR', 'CHRISTOPH WALTZ', 'ED SKREIN'],
      bottomTagline: 'HER PAST MADE HER A WEAPON. HER FUTURE WILL MAKE HER A LEGEND.',
      releaseLine: '2027',
      networkLine: '',
    },
  },
];

export function getMoviePosterPreset(styleId: MoviePosterStyleId): MoviePosterStylePreset {
  return (
    MOVIE_POSTER_PRESETS.find((p) => p.id === styleId) || MOVIE_POSTER_PRESETS[0]
  );
}

export function createDefaultLayerState(imageUrl = ''): PosterLayerState {
  return {
    imageUrl,
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    flipX: false,
    opacity: 1,
    brightness: 100,
    contrast: 106,
  };
}

export function parseCastNamesInput(raw: string, maxCast = 5): string[] {
  return String(raw || '')
    .split(/[,|\n•/]+/)
    .map((s) => s.replace(/\s+/g, ' ').trim().toUpperCase())
    .filter((s) => s.length >= 2)
    .slice(0, maxCast);
}

export function buildPosterAiArtPrompt(params: {
  styleId: MoviePosterStyleId;
  text: MoviePosterTextState;
  extraNotes?: string;
}): string {
  const preset = getMoviePosterPreset(params.styleId);
  const fullTitle = [params.text.titleTop, params.text.titleMain, params.text.sequelNumber]
    .filter((s) => Boolean(s && s.trim()))
    .join(' ')
    .trim();
  const castBlock =
    params.text.castNames.length > 0
      ? `Starring cast ensemble: ${params.text.castNames.join(', ')}.`
      : '';

  const styleDirection: Record<MoviePosterStyleId, string> = {
    action_thriller:
      'High-budget Hollywood spy action thriller theatrical poster. Dominant close-up center hero holding tactical rifle, flanked by 3-4 intense supporting portraits melting into cold steel-blue storm fog. Iconic city skyline and helicopter above, wet rain-slicked street silhouette with sports car below. Distressed bold red and white blockbuster title typography with subtle sniper crosshair overlay.',
    gothic_horror:
      'Supernatural gothic horror anthology theatrical poster. Terrified trio of protagonists in center foreground with eerie ghostly figures trapped inside translucent glass containment chambers stacked behind them. Towering haunted Victorian mansion silhouetted against a luminous full moon and shadowy skull clouds. Ornate etched metallic silver serif typography with glowing crimson occult emblem and cemetery iron gates below.',
    epic_fantasy:
      'Grand epic medieval fantasy blockbuster theatrical poster. Royal ensemble cast arranged in classic pyramid formation with dramatic split fire-and-ice rim lighting (blizzard blue left, blazing dragon-fire orange right). Roaring dragon emerging from embers and icy mountain castle behind. Sculpted embossed gold and bronze metallic serif display typography with massive sequel numeral. Lone cloaked warrior facing a vast army with fluttering banners along the bottom horizon.',
    scifi_cyber:
      'High-octane sci-fi cyberpunk blockbuster theatrical poster. Dynamic armored hero center-frame wielding a glowing electric-blue plasma blade diagonally across the chest, flanked by mentor and cybernetic rival. Towering futuristic metropolis and floating sky-city under dramatic azure clouds. Angled chrome-silver and fiery crimson numeral typography with electric lens flare. Action-packed futuristic arena battle with mechs along the bottom.',
  };

  return [
    styleDirection[preset.id],
    fullTitle ? `Exact main title text: "${fullTitle}"${params.text.subtitleLine ? ` — "${params.text.subtitleLine}"` : ''}.` : '',
    params.text.topTagline ? `Top tagline: "${params.text.topTagline}".` : '',
    castBlock,
    params.text.bottomTagline ? `Bottom tagline: "${params.text.bottomTagline}".` : '',
    params.text.releaseLine ? `Release credit: "${params.text.releaseLine}"${params.text.networkLine ? ` | ${params.text.networkLine}` : ''}.` : '',
    params.extraNotes?.trim() ? `Additional art direction: ${params.extraNotes.trim()}.` : '',
    'Ultra-detailed 8K theatrical key art, photorealistic cinema lighting, IMAX official release poster composition, 2:3 vertical aspect ratio.',
  ]
    .filter(Boolean)
    .join(' ');
}

export interface PosterDirectorResult {
  topTagline: string;
  topAccentWord: string;
  titleTop: string;
  titleMain: string;
  sequelNumber: string;
  subtitleLine: string;
  castNames: string[];
  bottomTagline: string;
  releaseLine: string;
  networkLine: string;
  imageSearchQueries: string[];
  aiArtPrompt: string;
}

export function sanitizePosterDirectorPayload(
  raw: any,
  fallbackStyleId: MoviePosterStyleId,
  fallbackMovieName: string
): PosterDirectorResult {
  const preset = getMoviePosterPreset(fallbackStyleId);
  const cleanStr = (val: any, maxLen: number, fallback = ''): string => {
    const s = String(val ?? '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
    return s || fallback;
  };

  const titleMain = cleanStr(
    raw?.titleMain,
    42,
    fallbackMovieName.trim().toUpperCase().slice(0, 42) || preset.defaults.titleMain
  ).toUpperCase();
  const titleTop = cleanStr(raw?.titleTop, 36, '').toUpperCase();
  const sequelNumber = cleanStr(raw?.sequelNumber, 12, '').toUpperCase();
  const subtitleLine = cleanStr(raw?.subtitleLine, 42, preset.defaults.subtitleLine).toUpperCase();
  const topTagline = cleanStr(raw?.topTagline, 110, preset.defaults.topTagline).toUpperCase();
  const topAccentWord = cleanStr(raw?.topAccentWord, 24, '').toUpperCase();
  const bottomTagline = cleanStr(raw?.bottomTagline, 110, preset.defaults.bottomTagline).toUpperCase();
  const releaseLine = cleanStr(raw?.releaseLine, 28, preset.defaults.releaseLine).toUpperCase();
  const networkLine = cleanStr(raw?.networkLine, 36, preset.defaults.networkLine).toUpperCase();

  const rawCast = Array.isArray(raw?.castNames)
    ? raw.castNames.map((c: any) => String(c || '').trim().toUpperCase()).filter(Boolean).slice(0, 5)
    : parseCastNamesInput(String(raw?.castNames || ''), 5);

  const imageSearchQueries = Array.isArray(raw?.imageSearchQueries)
    ? raw.imageSearchQueries
        .map((q: any) => String(q || '').replace(/\s+/g, ' ').trim().slice(0, 90))
        .filter((q: string) => q.length >= 3)
        .slice(0, 4)
    : [`${fallbackMovieName.trim() || titleMain} movie cast portrait`];

  const textState: MoviePosterTextState = {
    topTagline,
    topAccentWord,
    titleTop,
    titleMain,
    sequelNumber,
    subtitleLine,
    castNames: rawCast,
    bottomTagline,
    releaseLine,
    networkLine,
  };

  const aiArtPrompt = cleanStr(
    raw?.aiArtPrompt,
    1200,
    buildPosterAiArtPrompt({ styleId: fallbackStyleId, text: textState })
  );

  return {
    ...textState,
    imageSearchQueries,
    aiArtPrompt,
  };
}
