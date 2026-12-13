import {
  MoviePosterAspectRatio,
  MoviePosterStyleId,
  MoviePosterStylePreset,
  MoviePosterTextState,
  PosterLayerState,
  PosterSlotGeometry,
  PosterSlotKey,
  getMoviePosterPreset,
  resolvePosterDimensions,
} from './moviePosterPresets';

export interface RenderMoviePosterOptions {
  styleId: MoviePosterStyleId;
  aspectRatio: MoviePosterAspectRatio;
  layers: Partial<Record<PosterSlotKey, PosterLayerState>>;
  text: MoviePosterTextState;
  showWatermark?: boolean;
  watermarkText?: string;
  fxIntensity?: number; // 0..100, default 85
  useReferenceFallback?: boolean;
  /** Optional lower resolution scale for fast interactive preview (e.g. 0.5) */
  renderScale?: number;
}

const imageElementCache = new Map<string, Promise<HTMLImageElement | null>>();

function toSafeCanvasImageUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith(window.location.origin)
  ) {
    return trimmed;
  }
  return `/api/poster-image-proxy?url=${encodeURIComponent(trimmed)}`;
}

function loadSingleImageUrl(url: string): Promise<HTMLImageElement | null> {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function loadPosterImage(rawUrl: string): Promise<HTMLImageElement | null> {
  const trimmed = String(rawUrl || '').trim();
  const safeUrl = toSafeCanvasImageUrl(trimmed);
  if (!safeUrl) return Promise.resolve(null);
  const existing = imageElementCache.get(safeUrl);
  if (existing) return existing;

  const promise = (async () => {
    const primary = await loadSingleImageUrl(safeUrl);
    if (primary) return primary;

    // Fallback to public image CDN proxy if source blocks server fetch
    if (/^https?:\/\//i.test(trimmed)) {
      const fallbackUrl = `https://wsrv.nl/?url=${encodeURIComponent(trimmed)}&output=png`;
      const fallback = await loadSingleImageUrl(fallbackUrl);
      if (fallback) return fallback;
    }

    imageElementCache.delete(safeUrl);
    return null;
  })();

  imageElementCache.set(safeUrl, promise);
  return promise;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  layer: PosterLayerState,
  anchorTopBias = false
) {
  const natW = img.naturalWidth || w;
  const natH = img.naturalHeight || h;
  const imgAspect = natW / natH;
  const boxAspect = w / h;

  let baseW = w;
  let baseH = h;
  if (imgAspect > boxAspect) {
    baseW = h * imgAspect;
  } else {
    baseH = w / imgAspect;
  }

  const safeZoom = Math.max(0.5, Math.min(3, layer.zoom || 1));
  const drawW = baseW * safeZoom;
  const drawH = baseH * safeZoom;
  const shiftX = ((layer.offsetX || 0) / 100) * w;
  // Bias vertical portrait framing slightly upward so heads & eyes sit cleanly inside floating-head slots
  const portraitTopShift = anchorTopBias && drawH > h ? (drawH - h) * 0.24 : 0;
  const shiftY = ((layer.offsetY || 0) / 100) * h + portraitTopShift;

  ctx.save();
  ctx.translate(w / 2 + shiftX, h / 2 + shiftY);
  if (layer.flipX) ctx.scale(-1, 1);
  const bright = Math.max(50, Math.min(160, layer.brightness ?? 100));
  const contr = Math.max(60, Math.min(160, layer.contrast ?? 106));
  ctx.filter = `brightness(${bright}%) contrast(${contr}%)`;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function renderFeatheredSlot(
  img: HTMLImageElement,
  slot: PosterSlotGeometry,
  layer: PosterLayerState,
  boxW: number,
  boxH: number
): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = Math.max(4, Math.round(boxW));
  off.height = Math.max(4, Math.round(boxH));
  const octx = off.getContext('2d');
  if (!octx) return off;

  const isPortraitMask = slot.maskType === 'ellipse' || slot.maskType === 'arch';
  drawCoverImage(octx, img, off.width, off.height, layer, isPortraitMask);

  // Soft cinematic edge blending mask (so floating heads fuse seamlessly into poster fog)
  octx.save();
  octx.globalCompositeOperation = 'destination-in';

  if (slot.maskType === 'full') {
    const grad = octx.createLinearGradient(0, 0, 0, off.height);
    grad.addColorStop(0, 'rgba(255,255,255,0.96)');
    grad.addColorStop(0.68, 'rgba(255,255,255,0.88)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    octx.fillStyle = grad;
    octx.fillRect(0, 0, off.width, off.height);
  } else if (slot.maskType === 'bottom_fade') {
    const grad = octx.createLinearGradient(0, 0, 0, off.height);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.32, 'rgba(255,255,255,0.88)');
    grad.addColorStop(1, 'rgba(255,255,255,1)');
    octx.fillStyle = grad;
    octx.fillRect(0, 0, off.width, off.height);
  } else {
    // Elliptical / arched floating-head feather mask
    const cx = off.width * 0.5;
    const cy = slot.maskType === 'arch' ? off.height * 0.44 : off.height * 0.46;
    const rx = off.width * 0.49;
    const ry = off.height * 0.49;
    const innerRatio = Math.max(0.24, 1 - (slot.feather || 0.42) * 1.25);

    octx.save();
    octx.translate(cx, cy);
    octx.scale(1, ry / Math.max(1, rx));
    const rad = octx.createRadialGradient(0, 0, rx * innerRatio, 0, 0, rx);
    rad.addColorStop(0, 'rgba(255,255,255,1)');
    rad.addColorStop(0.58, 'rgba(255,255,255,0.94)');
    rad.addColorStop(0.82, 'rgba(255,255,255,0.42)');
    rad.addColorStop(1, 'rgba(255,255,255,0)');
    octx.fillStyle = rad;
    octx.beginPath();
    octx.arc(0, 0, rx, 0, Math.PI * 2);
    octx.fill();
    octx.restore();

    // Full-height vertical destination-in fade so torso melts seamlessly into title area without clipping top
    const bottomFade = octx.createLinearGradient(0, 0, 0, off.height);
    bottomFade.addColorStop(0, 'rgba(255,255,255,1)');
    bottomFade.addColorStop(0.62, 'rgba(255,255,255,1)');
    bottomFade.addColorStop(0.86, 'rgba(255,255,255,0.42)');
    bottomFade.addColorStop(1, 'rgba(255,255,255,0)');
    octx.fillStyle = bottomFade;
    octx.fillRect(0, 0, off.width, off.height);
  }

  octx.restore();
  return off;
}

function drawStyleAtmosphericFx(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  preset: MoviePosterStylePreset,
  intensity: number
) {
  const alphaScale = Math.max(0, Math.min(1.2, intensity / 100));
  if (alphaScale <= 0.02) return;

  ctx.save();

  // Dual cinematic split rim lighting (left cold / right warm or accent)
  const leftGlow = ctx.createRadialGradient(W * 0.06, H * 0.34, 0, W * 0.06, H * 0.34, W * 0.65);
  leftGlow.addColorStop(0, preset.palette.leftRim);
  leftGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = 0.9 * alphaScale;
  ctx.fillStyle = leftGlow;
  ctx.fillRect(0, 0, W, H);

  const rightGlow = ctx.createRadialGradient(W * 0.94, H * 0.34, 0, W * 0.94, H * 0.34, W * 0.68);
  rightGlow.addColorStop(0, preset.palette.rightRim);
  rightGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rightGlow;
  ctx.fillRect(0, 0, W, H);

  // Cinema dark vignette & lower title readability scrim
  const titleScrim = ctx.createLinearGradient(0, H * 0.48, 0, H);
  titleScrim.addColorStop(0, 'rgba(0,0,0,0)');
  titleScrim.addColorStop(0.28, preset.palette.fogTint);
  titleScrim.addColorStop(0.55, 'rgba(4,7,12,0.82)');
  titleScrim.addColorStop(0.84, 'rgba(4,7,12,0.48)');
  titleScrim.addColorStop(1, 'rgba(2,4,8,0.88)');
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = titleScrim;
  ctx.fillRect(0, H * 0.48, W, H * 0.52);

  // Top tagline scrim
  const topScrim = ctx.createLinearGradient(0, 0, 0, H * 0.14);
  topScrim.addColorStop(0, 'rgba(2,5,12,0.82)');
  topScrim.addColorStop(1, 'rgba(2,5,12,0)');
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, W, H * 0.14);

  // Signature genre FX
  if (preset.fx === 'sniper_crosshair') {
    const cx = W * 0.5;
    const cy = H * (preset.typography.titleYRatio - 0.045);
    const r = W * 0.11;
    ctx.globalAlpha = 0.62 * alphaScale;
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = Math.max(2, W * 0.0022);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    // Crosshair lines
    ctx.beginPath();
    ctx.moveTo(cx - r * 1.45, cy);
    ctx.lineTo(cx + r * 1.45, cy);
    ctx.moveTo(cx, cy - r * 1.45);
    ctx.lineTo(cx, cy + r * 1.45);
    ctx.stroke();
  } else if (preset.fx === 'occult_horror') {
    // Eerie moon halo top-right
    const moonX = W * 0.82;
    const moonY = H * 0.11;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, W * 0.02, moonX, moonY, W * 0.24);
    moonGlow.addColorStop(0, 'rgba(226, 232, 240, 0.45)');
    moonGlow.addColorStop(0.35, 'rgba(147, 197, 253, 0.22)');
    moonGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.85 * alphaScale;
    ctx.fillStyle = moonGlow;
    ctx.fillRect(moonX - W * 0.25, 0, W * 0.5, H * 0.35);

    // Crimson occult circle & star behind title
    const cx = W * 0.5;
    const cy = H * (preset.typography.titleYRatio + 0.01);
    const r = W * 0.22;
    ctx.globalAlpha = 0.48 * alphaScale;
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = Math.max(2.5, W * 0.003);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.86, 0, Math.PI * 2);
    ctx.stroke();
    // 5-point gothic star
    ctx.beginPath();
    for (let i = 0; i <= 5; i++) {
      const idx = (i * 2) % 5;
      const angle = -Math.PI / 2 + (idx * Math.PI * 2) / 5;
      const px = cx + Math.cos(angle) * r * 0.85;
      const py = cy + Math.sin(angle) * r * 0.85;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } else if (preset.fx === 'fire_ice_embers') {
    // Deterministic floating embers on right & snow flakes on left
    ctx.globalAlpha = 0.8 * alphaScale;
    for (let i = 0; i < 65; i++) {
      const seed = (i * 9301 + 49297) % 233280;
      const rx = (seed / 233280);
      const ry = (((i * 4517 + 12345) % 99991) / 99991);
      const size = (1.5 + (i % 4) * 1.1) * (W / 1200);
      if (rx > 0.45) {
        // Glowing fire ember
        ctx.fillStyle = i % 2 === 0 ? 'rgba(251, 146, 60, 0.88)' : 'rgba(253, 224, 71, 0.82)';
        ctx.shadowColor = '#f97316';
        ctx.shadowBlur = size * 3;
      } else {
        // Cold winter snow particle
        ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
        ctx.shadowColor = '#93c5fd';
        ctx.shadowBlur = size * 1.5;
      }
      ctx.beginPath();
      ctx.arc(rx * W, ry * H, size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
  } else if (preset.fx === 'cyber_plasma') {
    // Diagonal electric blue plasma blade light-streak across center-bottom
    const yStart = H * 0.64;
    const yEnd = H * 0.51;
    ctx.globalAlpha = 0.9 * alphaScale;
    const beam = ctx.createLinearGradient(0, yStart, W, yEnd);
    beam.addColorStop(0, 'rgba(56, 189, 248, 0)');
    beam.addColorStop(0.25, 'rgba(56, 189, 248, 0.78)');
    beam.addColorStop(0.55, 'rgba(255, 255, 255, 0.95)');
    beam.addColorStop(0.82, 'rgba(14, 165, 233, 0.72)');
    beam.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.strokeStyle = beam;
    ctx.lineWidth = Math.max(4, W * 0.0085);
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = W * 0.025;
    ctx.beginPath();
    ctx.moveTo(W * 0.04, yStart);
    ctx.lineTo(W * 0.96, yEnd);
    ctx.stroke();

    // Inner bright core line
    ctx.lineWidth = Math.max(1.8, W * 0.0025);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.moveTo(W * 0.14, yStart - (yStart - yEnd) * 0.12);
    ctx.lineTo(W * 0.88, yEnd + (yStart - yEnd) * 0.08);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  ctx.restore();
}

function drawHighlightedTagline(
  ctx: CanvasRenderingContext2D,
  text: string,
  accentWord: string,
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  fontFamily: string,
  baseColor: string,
  accentColor: string,
  align: CanvasTextAlign = 'center'
) {
  const clean = text.trim();
  if (!clean) return;
  ctx.save();
  ctx.font = `700 ${fontSize}px ${fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = fontSize * 0.45;
  ctx.shadowOffsetY = 2;

  // Wrap into up to 2 lines cleanly
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  const finalLines = lines.slice(0, 2);

  const accentUpper = accentWord.trim().toUpperCase();
  const lineHeight = fontSize * 1.32;

  finalLines.forEach((line, lIdx) => {
    const lineY = y + lIdx * lineHeight;
    const tokens = line.split(' ');
    const spaceW = ctx.measureText(' ').width;
    const totalW =
      tokens.reduce((acc, tok) => acc + ctx.measureText(tok).width, 0) +
      Math.max(0, tokens.length - 1) * spaceW;

    let cursorX =
      align === 'center' ? x - totalW / 2 : align === 'right' ? x - totalW : x;

    ctx.textAlign = 'left';
    tokens.forEach((tok, tIdx) => {
      const isAcc =
        Boolean(accentUpper) &&
        tok.toUpperCase().replace(/[^A-Z0-9À-Ỹ]/gi, '') ===
          accentUpper.replace(/[^A-Z0-9À-Ỹ]/gi, '');
      ctx.fillStyle = isAcc ? accentColor : baseColor;
      ctx.fillText(tok, cursorX, lineY);
      cursorX += ctx.measureText(tok).width + (tIdx < tokens.length - 1 ? spaceW : 0);
    });
  });

  ctx.restore();
}

function drawCastBillingStrip(
  ctx: CanvasRenderingContext2D,
  castNames: string[],
  W: number,
  y: number,
  preset: MoviePosterStylePreset,
  mode: 'top_bar' | 'below_title'
) {
  const list = castNames.filter((c) => c.trim().length > 0).slice(0, 5);
  if (list.length === 0) return;

  ctx.save();
  const fontSize = Math.round(W * (mode === 'top_bar' ? 0.024 : 0.021));
  ctx.font = `700 ${fontSize}px ${preset.typography.secondaryFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.92)';
  ctx.shadowBlur = fontSize * 0.4;

  const usableW = W * 0.86;
  const startX = W * 0.07;
  const colW = usableW / list.length;

  list.forEach((name, idx) => {
    const cx = startX + colW * idx + colW / 2;
    const parts = name.trim().split(/\s+/);
    ctx.fillStyle = '#f8fafc';

    if (mode === 'below_title' && parts.length >= 2) {
      const firstLine = parts.slice(0, -1).join(' ');
      const lastLine = parts[parts.length - 1];
      ctx.font = `600 ${Math.round(fontSize * 0.88)}px ${preset.typography.secondaryFont}`;
      ctx.fillText(firstLine, cx, y - fontSize * 0.55, colW * 0.9);
      ctx.font = `700 ${Math.round(fontSize * 1.06)}px ${preset.typography.secondaryFont}`;
      ctx.fillText(lastLine, cx, y + fontSize * 0.52, colW * 0.9);
    } else {
      ctx.fillText(name, cx, y, colW * 0.9);
    }

    if (idx < list.length - 1) {
      const divX = startX + colW * (idx + 1);
      ctx.strokeStyle =
        mode === 'below_title' ? preset.palette.taglineAccent : 'rgba(248,250,252,0.55)';
      ctx.lineWidth = Math.max(1.5, W * 0.002);
      ctx.beginPath();
      ctx.moveTo(divX, y - fontSize * 0.95);
      ctx.lineTo(divX, y + fontSize * 0.95);
      ctx.stroke();
    }
  });

  ctx.restore();
}

function drawTheatricalTitleBlock(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  preset: MoviePosterStylePreset,
  text: MoviePosterTextState
) {
  const centerX = W * 0.5;
  const baseY = H * preset.typography.titleYRatio;

  ctx.save();
  if (preset.typography.angledTitleDeg !== 0) {
    ctx.translate(centerX, baseY);
    ctx.rotate((preset.typography.angledTitleDeg * Math.PI) / 180);
    ctx.translate(-centerX, -baseY);
  }

  // 1. Optional Upper Title Line (e.g., "THE DAY OF THE", "THIRTEEN", "GAME OF")
  if (text.titleTop.trim()) {
    const topSize = Math.round(
      W * (preset.id === 'epic_fantasy' ? 0.095 : preset.id === 'gothic_horror' ? 0.068 : 0.064)
    );
    ctx.font = `800 ${topSize}px ${preset.typography.displayFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const topY = baseY - W * (preset.id === 'epic_fantasy' ? 0.11 : 0.105);
    const topGrad = ctx.createLinearGradient(0, topY - topSize * 0.55, 0, topY + topSize * 0.55);
    topGrad.addColorStop(0, preset.palette.titlePrimaryStart);
    topGrad.addColorStop(1, preset.palette.titlePrimaryEnd);

    ctx.shadowColor = 'rgba(0,0,0,0.92)';
    ctx.shadowBlur = topSize * 0.28;
    ctx.shadowOffsetY = topSize * 0.07;
    ctx.fillStyle = topGrad;
    ctx.fillText(text.titleTop.trim().toUpperCase(), centerX, topY, W * 0.86);

    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(1.2, topSize * 0.018);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.strokeText(text.titleTop.trim().toUpperCase(), centerX, topY, W * 0.86);
  }

  // 2. Massive Hero Main Title + Optional Giant Sequel Numeral ("JACKAL", "GHOSTS", "THRONES 9", "ALITA 2")
  const mainText = (text.titleMain || preset.defaults.titleMain).trim().toUpperCase();
  const sequel = (text.sequelNumber || '').trim().toUpperCase();
  const baseMainSize = Math.round(
    W *
      (preset.id === 'action_thriller'
        ? 0.21
        : preset.id === 'scifi_cyber'
          ? 0.185
          : preset.id === 'gothic_horror'
            ? 0.145
            : 0.125)
  );
  // Auto-fit font size when title is longer
  const lengthScale = mainText.length > 9 ? Math.max(0.56, 9 / mainText.length) : 1;
  const mainSize = Math.round(baseMainSize * lengthScale);
  const sequelSize = Math.round(mainSize * (preset.id === 'epic_fantasy' ? 1.48 : 1.24));

  ctx.textBaseline = 'middle';
  ctx.font = `900 ${mainSize}px ${preset.typography.displayFont}`;
  const mainMetricsW = Math.min(W * (sequel ? 0.72 : 0.88), ctx.measureText(mainText).width);

  ctx.font = `900 ${sequelSize}px ${preset.typography.displayFont}`;
  const sequelW = sequel ? Math.min(W * 0.22, ctx.measureText(sequel).width) : 0;
  const gap = sequel ? W * 0.022 : 0;
  const combinedW = mainMetricsW + gap + sequelW;
  const mainCenterX = sequel ? centerX - combinedW / 2 + mainMetricsW / 2 : centerX;
  const sequelCenterX = sequel ? centerX - combinedW / 2 + mainMetricsW + gap + sequelW / 2 : centerX;

  // Draw Main Title
  ctx.font = `900 ${mainSize}px ${preset.typography.displayFont}`;
  ctx.textAlign = 'center';
  const mainGrad = ctx.createLinearGradient(0, baseY - mainSize * 0.55, 0, baseY + mainSize * 0.55);
  if (preset.id === 'action_thriller') {
    mainGrad.addColorStop(0, preset.palette.titleAccentStart);
    mainGrad.addColorStop(0.55, '#dc2626');
    mainGrad.addColorStop(1, preset.palette.titleAccentEnd);
  } else {
    mainGrad.addColorStop(0, preset.palette.titlePrimaryStart);
    mainGrad.addColorStop(0.52, preset.id === 'epic_fantasy' ? '#e5b869' : '#e2e8f0');
    mainGrad.addColorStop(1, preset.palette.titlePrimaryEnd);
  }

  // Deep multi-layer cinema drop shadow
  ctx.shadowColor = 'rgba(0,0,0,0.95)';
  ctx.shadowBlur = mainSize * 0.24;
  ctx.shadowOffsetY = mainSize * 0.06;
  ctx.fillStyle = mainGrad;
  ctx.fillText(mainText, mainCenterX, baseY, W * (sequel ? 0.72 : 0.88));

  // Crisp metallic edge bevel
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = Math.max(1.5, mainSize * 0.016);
  ctx.strokeStyle =
    preset.id === 'action_thriller'
      ? 'rgba(255, 190, 190, 0.35)'
      : preset.id === 'epic_fantasy'
        ? 'rgba(254, 243, 199, 0.58)'
        : 'rgba(255,255,255,0.48)';
  ctx.strokeText(mainText, mainCenterX, baseY, W * (sequel ? 0.72 : 0.88));

  // Draw Giant Sculpted Sequel Numeral (e.g., "9" in GoT 9, "2" in Alita 2, "5" in John Wick 5)
  if (sequel) {
    ctx.font = `900 ${sequelSize}px ${preset.typography.displayFont}`;
    const seqY = baseY - (preset.id === 'epic_fantasy' ? mainSize * 0.08 : 0);
    const seqGrad = ctx.createLinearGradient(0, seqY - sequelSize * 0.55, 0, seqY + sequelSize * 0.55);
    const isCrimsonSequel = preset.id === 'scifi_cyber' || preset.id === 'action_thriller';
    seqGrad.addColorStop(0, preset.palette.titleAccentStart);
    seqGrad.addColorStop(0.55, isCrimsonSequel ? '#dc2626' : '#f59e0b');
    seqGrad.addColorStop(1, preset.palette.titleAccentEnd);

    ctx.shadowColor = isCrimsonSequel ? 'rgba(239,68,68,0.75)' : 'rgba(217,119,6,0.72)';
    ctx.shadowBlur = sequelSize * 0.22;
    ctx.fillStyle = seqGrad;
    ctx.fillText(sequel, sequelCenterX, seqY, W * 0.24);

    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(2, sequelSize * 0.015);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.strokeText(sequel, sequelCenterX, seqY, W * 0.24);
  }

  // 3. Subtitle / Season / Year Line
  if (text.subtitleLine.trim()) {
    const subY = baseY + mainSize * 0.62;
    const subSize = Math.round(W * (preset.id === 'scifi_cyber' ? 0.058 : 0.044));
    ctx.font = `700 ${subSize}px ${preset.typography.secondaryFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.92)';
    ctx.shadowBlur = subSize * 0.35;
    ctx.fillStyle = preset.palette.subtitleColor;

    const subText = text.subtitleLine.trim().toUpperCase();
    ctx.fillText(subText, centerX, subY, W * 0.78);

    // Flank with crisp cinema rules for Season / Year feel
    const textW = Math.min(W * 0.78, ctx.measureText(subText).width);
    const ruleGap = W * 0.025;
    const ruleLen = Math.min(W * 0.14, Math.max(W * 0.04, (W * 0.76 - textW) / 2 - ruleGap));
    if (ruleLen > W * 0.03) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle =
        preset.id === 'action_thriller' ? '#f8fafc' : preset.palette.subtitleColor;
      ctx.lineWidth = Math.max(2, W * 0.0028);
      ctx.beginPath();
      ctx.moveTo(centerX - textW / 2 - ruleGap - ruleLen, subY);
      ctx.lineTo(centerX - textW / 2 - ruleGap, subY);
      ctx.moveTo(centerX + textW / 2 + ruleGap, subY);
      ctx.lineTo(centerX + textW / 2 + ruleGap + ruleLen, subY);
      ctx.stroke();
    }
  }

  // Optional Secondary Year below Subtitle for Sci-Fi style ("— 2027 —")
  if (preset.id === 'scifi_cyber' && text.releaseLine.trim()) {
    const yrY = baseY + mainSize * 0.62 + W * 0.068;
    const yrSize = Math.round(W * 0.042);
    ctx.font = `600 ${yrSize}px ${preset.typography.secondaryFont}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 10;
    ctx.fillText(`—  ${text.releaseLine.trim().toUpperCase()}  —`, centerX, yrY, W * 0.7);
  }

  ctx.restore();
}

export async function renderMoviePosterToCanvas(
  canvas: HTMLCanvasElement,
  options: RenderMoviePosterOptions
): Promise<void> {
  const preset = getMoviePosterPreset(options.styleId);
  const fullDim = resolvePosterDimensions(options.aspectRatio);
  const scale = Math.max(0.25, Math.min(1, options.renderScale ?? 1));
  const W = Math.round(fullDim.width * scale);
  const H = Math.round(fullDim.height * scale);

  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 1. Rich Theatrical Atmospheric Base Gradient
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, preset.palette.bgTop);
  bgGrad.addColorStop(0.55, preset.palette.bgMid);
  bgGrad.addColorStop(1, preset.palette.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Check if user has assigned any custom photos; if none and fallback enabled, softly show reference silhouette mood
  const hasAnyLayerImage = preset.slots.some((s) => Boolean(options.layers[s.key]?.imageUrl));

  if (!hasAnyLayerImage && options.useReferenceFallback) {
    const refImg = await loadPosterImage(preset.referenceImage);
    if (refImg) {
      ctx.save();
      ctx.globalAlpha = 0.34;
      ctx.filter = 'blur(4px) brightness(78%) contrast(112%)';
      drawCoverImage(ctx, refImg, W, H, {
        imageUrl: preset.referenceImage,
        zoom: 1.03,
        offsetX: 0,
        offsetY: 0,
        flipX: false,
        opacity: 0.34,
        brightness: 78,
        contrast: 112,
      });
      ctx.restore();
    }
  }

  // 2. Load & composite all populated layers in strict cinema zIndex order
  const sortedSlots = [...preset.slots].sort((a, b) => a.zIndex - b.zIndex);
  const loadedPairs = await Promise.all(
    sortedSlots.map(async (slot) => {
      const layer = options.layers[slot.key];
      if (!layer || !layer.imageUrl) return { slot, layer: null, img: null };
      const img = await loadPosterImage(layer.imageUrl);
      return { slot, layer, img };
    })
  );

  for (const { slot, layer, img } of loadedPairs) {
    if (!img || !layer) continue;
    const boxW = slot.w * W;
    const boxH = slot.h * H;
    const drawX = slot.cx * W - boxW / 2;
    const drawY = slot.cy * H - boxH / 2;

    const feathered = renderFeatheredSlot(img, slot, layer, boxW, boxH);
    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, layer.opacity ?? 1));
    ctx.drawImage(feathered, drawX, drawY, boxW, boxH);
    ctx.restore();
  }

  // 3. Apply signature cinema lighting, rim glow, fog & genre VFX
  drawStyleAtmosphericFx(ctx, W, H, preset, options.fxIntensity ?? 85);

  // 4. Top Cast Bar (Sci-Fi style) OR Top Tagline
  if (preset.typography.castPosition === 'top_bar' && options.text.castNames.length > 0) {
    drawCastBillingStrip(ctx, options.text.castNames, W, H * 0.036, preset, 'top_bar');
    if (options.text.topTagline.trim()) {
      drawHighlightedTagline(
        ctx,
        options.text.topTagline,
        options.text.topAccentWord,
        W * 0.94,
        H * 0.095,
        W * 0.38,
        Math.round(W * 0.022),
        preset.typography.secondaryFont,
        preset.palette.taglineColor,
        preset.palette.taglineAccent,
        'right'
      );
    }
  } else if (options.text.topTagline.trim()) {
    drawHighlightedTagline(
      ctx,
      options.text.topTagline,
      options.text.topAccentWord,
      W * 0.5,
      H * 0.036,
      W * 0.84,
      Math.round(W * 0.022),
      preset.typography.secondaryFont,
      preset.palette.taglineColor,
      preset.palette.taglineAccent,
      'center'
    );
  }

  // 5. Main Theatrical Title + Sequel Number + Subtitle
  drawTheatricalTitleBlock(ctx, W, H, preset, options.text);

  // 6. Below-Title Cast Billing Strip (Spy Thriller style)
  if (preset.typography.castPosition === 'below_title' && options.text.castNames.length > 0) {
    drawCastBillingStrip(ctx, options.text.castNames, W, H * 0.812, preset, 'below_title');
  }

  // 7. Bottom Tagline & Release / Network Credits
  if (options.text.bottomTagline.trim()) {
    const bottomTagY =
      preset.id === 'action_thriller'
        ? H * 0.942
        : preset.id === 'epic_fantasy'
          ? H * 0.778
          : preset.id === 'gothic_horror'
            ? H * 0.958
            : H * 0.948;
    const bottomColor =
      preset.id === 'action_thriller' ? preset.palette.taglineAccent : preset.palette.taglineColor;
    drawHighlightedTagline(
      ctx,
      options.text.bottomTagline,
      '',
      W * 0.5,
      bottomTagY,
      W * 0.86,
      Math.round(W * (preset.id === 'action_thriller' ? 0.028 : 0.021)),
      preset.typography.secondaryFont,
      bottomColor,
      preset.palette.taglineAccent,
      'center'
    );
  }

  if (preset.id !== 'scifi_cyber' && (options.text.releaseLine.trim() || options.text.networkLine.trim())) {
    const creditParts = [options.text.releaseLine.trim(), options.text.networkLine.trim()]
      .filter(Boolean)
      .join('  |  ')
      .toUpperCase();
    const creditY = preset.id === 'gothic_horror' ? H * 0.916 : H * 0.974;
    ctx.save();
    ctx.font = `700 ${Math.round(W * (preset.id === 'gothic_horror' ? 0.032 : 0.022))}px ${preset.typography.secondaryFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = preset.id === 'gothic_horror' ? '#ef4444' : '#e2e8f0';
    ctx.shadowColor = 'rgba(0,0,0,0.92)';
    ctx.shadowBlur = 8;
    ctx.fillText(creditParts, W * 0.5, creditY, W * 0.88);
    ctx.restore();
  }

  // 8. Optional Subtle Brand Watermark
  if (options.showWatermark && options.watermarkText?.trim()) {
    ctx.save();
    const wmSize = Math.round(W * 0.017);
    ctx.font = `700 ${wmSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 6;
    ctx.fillText(options.watermarkText.trim().toUpperCase(), W * 0.97, H * 0.992);
    ctx.restore();
  }
}
