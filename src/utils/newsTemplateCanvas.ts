import { loadPosterImage } from './moviePosterCanvas';
import {
  NewsAspectRatio,
  NewsBottomRibbonStyle,
  NewsInsetPosition,
  NewsPhotoTransform,
  NewsTemplateId,
  NewsTemplateTextState,
  getNewsTemplatePreset,
  matchesHighlightToken,
  normalizeBannerLabel,
  resolveNewsDimensions,
  wrapNewsHeadlineLines,
} from './newsTemplatePresets';

export interface RenderNewsTemplateOptions {
  templateId: NewsTemplateId;
  aspectRatio: NewsAspectRatio;
  primaryPhotoUrl: string;
  secondaryPhotoUrl?: string;
  primaryTransform: NewsPhotoTransform;
  secondaryTransform?: NewsPhotoTransform;
  text: NewsTemplateTextState;
  bottomRibbon: NewsBottomRibbonStyle;
  showSirens?: boolean;
  bannerYRatio?: number;
  insetGrayscale?: boolean; // Template 3: B&W inset portrait (default true matching reference!)
  insetPosition?: NewsInsetPosition; // Template 3: 'left' | 'right'
  insetBorderColor?: string; // Template 3: default '#dc2626'
  showWatermark?: boolean;
  watermarkText?: string;
  renderScale?: number; // 0.35 thumbnails, 0.55 live preview, 1.0 for 2K export
}

function drawCoverPhotoInRect(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  rectX: number,
  rectY: number,
  rectW: number,
  rectH: number,
  transform: NewsPhotoTransform,
  options?: { grayscale?: boolean; cornerRadius?: number }
) {
  const natW = img.naturalWidth || rectW;
  const natH = img.naturalHeight || rectH;
  const imgAspect = natW / natH;
  const boxAspect = rectW / rectH;

  let baseW = rectW;
  let baseH = rectH;
  if (imgAspect > boxAspect) {
    baseW = rectH * imgAspect;
  } else {
    baseH = rectW / imgAspect;
  }

  const safeZoom = Math.max(0.6, Math.min(2.8, transform.zoom || 1));
  const drawW = baseW * safeZoom;
  const drawH = baseH * safeZoom;
  const shiftX = ((transform.offsetX || 0) / 100) * rectW;
  const shiftY = ((transform.offsetY || 0) / 100) * rectH;

  ctx.save();
  if (options?.cornerRadius && options.cornerRadius > 0) {
    const r = Math.min(options.cornerRadius, rectW / 2, rectH / 2);
    ctx.beginPath();
    ctx.moveTo(rectX + r, rectY);
    ctx.lineTo(rectX + rectW - r, rectY);
    ctx.quadraticCurveTo(rectX + rectW, rectY, rectX + rectW, rectY + r);
    ctx.lineTo(rectX + rectW, rectY + rectH - r);
    ctx.quadraticCurveTo(rectX + rectW, rectY + rectH, rectX + rectW - r, rectY + rectH);
    ctx.lineTo(rectX + r, rectY + rectH);
    ctx.quadraticCurveTo(rectX, rectY + rectH, rectX, rectY + rectH - r);
    ctx.lineTo(rectX, rectY + r);
    ctx.quadraticCurveTo(rectX, rectY, rectX + r, rectY);
    ctx.closePath();
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(rectX, rectY, rectW, rectH);
    ctx.clip();
  }

  ctx.translate(rectX + rectW / 2 + shiftX, rectY + rectH / 2 + shiftY);
  if (transform.flipX) ctx.scale(-1, 1);
  if (options?.grayscale) {
    ctx.filter = 'grayscale(100%) contrast(108%)';
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function drawSlotPlaceholder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string
) {
  ctx.save();
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, '#1e293b');
  grad.addColorStop(1, '#0f172a');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = 'rgba(148,163,184,0.28)';
  ctx.lineWidth = Math.max(1.5, Math.min(w, h) * 0.004);
  ctx.setLineDash([8, 8]);
  ctx.strokeRect(x + 12, y + 12, w - 24, h - 24);
  ctx.setLineDash([]);

  ctx.fillStyle = 'rgba(226,232,240,0.72)';
  ctx.font = `700 ${Math.round(Math.min(w, h) * 0.055)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2, w * 0.84);
  ctx.restore();
}

/**
 * Draws a photorealistic 3D red emergency siren beacon with metallic base and bright starburst flash.
 */
function drawEmergencySirenBeacon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number
) {
  const w = size * 0.88;
  const h = size;
  const topY = cy - h * 0.5;
  const bottomY = cy + h * 0.5;

  ctx.save();

  // 1. Soft crimson ambient glow radiating onto the dark banner behind the siren
  const halo = ctx.createRadialGradient(cx, cy - h * 0.08, size * 0.06, cx, cy - h * 0.06, size * 0.88);
  halo.addColorStop(0, 'rgba(255, 55, 55, 0.62)');
  halo.addColorStop(0.45, 'rgba(220, 38, 38, 0.25)');
  halo.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy - h * 0.06, size * 0.88, 0, Math.PI * 2);
  ctx.fill();

  // 2. Tapered rounded glass dome silhouette
  const domeTopW = w * 0.66;
  const domeBotW = w * 0.86;
  const domeTopY = topY + h * 0.04;
  const domeBotY = bottomY - h * 0.19;
  const topR = domeTopW * 0.28;

  ctx.beginPath();
  ctx.moveTo(cx - domeBotW / 2, domeBotY);
  ctx.lineTo(cx - domeTopW / 2, domeTopY + topR);
  ctx.quadraticCurveTo(cx - domeTopW / 2, domeTopY, cx - domeTopW / 2 + topR, domeTopY);
  ctx.lineTo(cx + domeTopW / 2 - topR, domeTopY);
  ctx.quadraticCurveTo(cx + domeTopW / 2, domeTopY, cx + domeTopW / 2, domeTopY + topR);
  ctx.lineTo(cx + domeBotW / 2, domeBotY);
  ctx.closePath();

  const domeGrad = ctx.createLinearGradient(cx - domeBotW / 2, domeTopY, cx + domeBotW / 2, domeBotY);
  domeGrad.addColorStop(0, '#7f1d1d');
  domeGrad.addColorStop(0.22, '#dc2626');
  domeGrad.addColorStop(0.5, '#ef4444');
  domeGrad.addColorStop(0.78, '#b91c1c');
  domeGrad.addColorStop(1, '#5c0b0b');
  ctx.fillStyle = domeGrad;
  ctx.fill();

  ctx.save();
  ctx.clip();

  const crownGrad = ctx.createLinearGradient(cx, domeTopY, cx, domeTopY + h * 0.22);
  crownGrad.addColorStop(0, 'rgba(255, 228, 230, 0.58)');
  crownGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = crownGrad;
  ctx.fillRect(cx - domeBotW / 2, domeTopY, domeBotW, h * 0.22);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fillRect(cx - domeTopW * 0.42, domeTopY + h * 0.08, domeTopW * 0.1, domeBotY - domeTopY - h * 0.12);
  ctx.fillStyle = 'rgba(255, 200, 200, 0.22)';
  ctx.fillRect(cx + domeTopW * 0.3, domeTopY + h * 0.08, domeTopW * 0.08, domeBotY - domeTopY - h * 0.12);

  const innerShade = ctx.createLinearGradient(cx, domeBotY - h * 0.16, cx, domeBotY);
  innerShade.addColorStop(0, 'rgba(0,0,0,0)');
  innerShade.addColorStop(1, 'rgba(25, 0, 0, 0.65)');
  ctx.fillStyle = innerShade;
  ctx.fillRect(cx - domeBotW / 2, domeBotY - h * 0.16, domeBotW, h * 0.16);

  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 195, 195, 0.55)';
  ctx.lineWidth = Math.max(1.2, size * 0.018);
  ctx.stroke();

  // 3. Metallic black/silver base pedestal
  const baseTopW = w * 0.94;
  const baseBotW = w * 1.02;
  const baseTopY = domeBotY - h * 0.02;
  const baseBotY = bottomY - h * 0.03;

  ctx.beginPath();
  ctx.moveTo(cx - baseTopW / 2, baseTopY);
  ctx.lineTo(cx + baseTopW / 2, baseTopY);
  ctx.lineTo(cx + baseBotW / 2, baseBotY);
  ctx.lineTo(cx - baseBotW / 2, baseBotY);
  ctx.closePath();

  const baseGrad = ctx.createLinearGradient(cx - baseBotW / 2, baseTopY, cx + baseBotW / 2, baseTopY);
  baseGrad.addColorStop(0, '#09090b');
  baseGrad.addColorStop(0.24, '#3f3f46');
  baseGrad.addColorStop(0.45, '#18181b');
  baseGrad.addColorStop(0.75, '#52525b');
  baseGrad.addColorStop(1, '#09090b');
  ctx.fillStyle = baseGrad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = Math.max(1, size * 0.014);
  ctx.stroke();

  const ridgeGrad = ctx.createLinearGradient(cx - baseTopW / 2, baseTopY, cx + baseTopW / 2, baseTopY);
  ridgeGrad.addColorStop(0, '#27272a');
  ridgeGrad.addColorStop(0.35, '#d4d4d8');
  ridgeGrad.addColorStop(0.65, '#71717a');
  ridgeGrad.addColorStop(1, '#18181b');
  ctx.fillStyle = ridgeGrad;
  ctx.fillRect(cx - baseTopW * 0.48, baseTopY - h * 0.015, baseTopW * 0.96, h * 0.045);

  // 4. Intense incandescent white-core 8-point starburst flash inside the dome
  const flashX = cx;
  const flashY = domeTopY + (domeBotY - domeTopY) * 0.48;

  const coreGlow = ctx.createRadialGradient(flashX, flashY, 0, flashX, flashY, size * 0.36);
  coreGlow.addColorStop(0, 'rgba(255, 255, 255, 1)');
  coreGlow.addColorStop(0.28, 'rgba(255, 240, 240, 0.92)');
  coreGlow.addColorStop(0.55, 'rgba(255, 120, 120, 0.42)');
  coreGlow.addColorStop(1, 'rgba(255, 40, 40, 0)');
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(flashX, flashY, size * 0.36, 0, Math.PI * 2);
  ctx.fill();

  const drawRay = (angleRad: number, len: number, width: number, alpha: number) => {
    ctx.save();
    ctx.translate(flashX, flashY);
    ctx.rotate(angleRad);
    const rg = ctx.createLinearGradient(-len, 0, len, 0);
    rg.addColorStop(0, 'rgba(255,255,255,0)');
    rg.addColorStop(0.42, `rgba(255,255,255,${alpha})`);
    rg.addColorStop(0.5, 'rgba(255,255,255,1)');
    rg.addColorStop(0.58, `rgba(255,255,255,${alpha})`);
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.lineTo(0, -width);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, width);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  drawRay(0, size * 0.34, size * 0.035, 0.9);
  drawRay(Math.PI / 2, size * 0.34, size * 0.035, 0.9);
  drawRay(Math.PI / 4, size * 0.24, size * 0.025, 0.8);
  drawRay(-Math.PI / 4, size * 0.24, size * 0.025, 0.8);

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(flashX, flashY, size * 0.065, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Draws the luminous horizontal red neon laser streak beneath the BREAKING bar.
 */
function drawRedLaserLine(ctx: CanvasRenderingContext2D, W: number, y: number, thickness: number) {
  ctx.save();

  const bloomH = thickness * 4.5;
  const bloomGrad = ctx.createLinearGradient(W * 0.03, y, W * 0.97, y);
  bloomGrad.addColorStop(0, 'rgba(220, 38, 38, 0)');
  bloomGrad.addColorStop(0.14, 'rgba(220, 38, 38, 0.68)');
  bloomGrad.addColorStop(0.5, 'rgba(239, 68, 68, 0.96)');
  bloomGrad.addColorStop(0.86, 'rgba(220, 38, 38, 0.68)');
  bloomGrad.addColorStop(1, 'rgba(220, 38, 38, 0)');

  ctx.shadowColor = '#ef4444';
  ctx.shadowBlur = thickness * 3.8;
  ctx.fillStyle = bloomGrad;
  ctx.fillRect(W * 0.03, y - bloomH * 0.24, W * 0.94, bloomH * 0.48);

  const coreGrad = ctx.createLinearGradient(W * 0.07, y, W * 0.93, y);
  coreGrad.addColorStop(0, 'rgba(255, 200, 200, 0)');
  coreGrad.addColorStop(0.22, 'rgba(255, 165, 165, 0.88)');
  coreGrad.addColorStop(0.5, 'rgba(255, 245, 245, 0.98)');
  coreGrad.addColorStop(0.78, 'rgba(255, 165, 165, 0.88)');
  coreGrad.addColorStop(1, 'rgba(255, 200, 200, 0)');
  ctx.shadowBlur = 0;
  ctx.fillStyle = coreGrad;
  ctx.fillRect(W * 0.07, y - thickness * 0.34, W * 0.86, thickness * 0.68);

  ctx.restore();
}

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Draws the wavy holographic US Flag, VN Flag, or Red News Ticker ribbon along the bottom.
 */
function drawBottomFlagRibbon(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  style: NewsBottomRibbonStyle,
  tickerText: string
) {
  if (style === 'none') return;

  if (style === 'red_ticker') {
    const barH = Math.round(H * 0.068);
    const barY = H - barH;
    ctx.save();
    const grad = ctx.createLinearGradient(0, barY, W, barY);
    grad.addColorStop(0, '#991b1b');
    grad.addColorStop(0.5, '#dc2626');
    grad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, barY, W, barH);

    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, barY, W, Math.max(3, Math.round(H * 0.004)));

    const displayTicker = (tickerText || 'BREAKING NEWS  •  DEVELOPING STORY  •  LIVE UPDATES')
      .trim()
      .toUpperCase();
    const fontSize = Math.round(barH * 0.44);
    ctx.font = `700 ${fontSize}px "Oswald", "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(displayTicker, W * 0.5, barY + barH * 0.54, W * 0.92);
    ctx.restore();
    return;
  }

  const baseTopY = H * 0.895;
  const waveAmp = H * 0.028;
  const waveY = (x: number) => {
    const t = x / W;
    return (
      baseTopY -
      Math.sin(t * Math.PI * 1.45 + 0.35) * waveAmp -
      Math.pow(Math.max(0, t - 0.72), 2) * H * 0.18
    );
  };

  const traceWaveShape = (yOffset: number) => {
    ctx.beginPath();
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const x = -W * 0.02 + (W * 1.04 * i) / steps;
      const y = waveY(x) + yOffset;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(W * 1.02, H + 12);
    ctx.lineTo(-W * 0.02, H + 12);
    ctx.closePath();
  };

  ctx.save();

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.72)';
  ctx.shadowBlur = Math.round(W * 0.024);
  ctx.shadowOffsetY = -Math.round(H * 0.004);
  traceWaveShape(-Math.round(H * 0.015));
  const rimGrad = ctx.createLinearGradient(0, baseTopY - waveAmp, W, baseTopY + waveAmp);
  rimGrad.addColorStop(0, '#cbd5e1');
  rimGrad.addColorStop(0.25, '#f8fafc');
  rimGrad.addColorStop(0.5, '#94a3b8');
  rimGrad.addColorStop(0.78, '#e2e8f0');
  rimGrad.addColorStop(1, '#cbd5e1');
  ctx.fillStyle = rimGrad;
  ctx.fill();
  ctx.restore();

  traceWaveShape(-Math.round(H * 0.005));
  ctx.fillStyle = '#09090b';
  ctx.fill();

  ctx.save();
  traceWaveShape(Math.round(H * 0.005));
  ctx.clip();

  if (style === 'us_flag') {
    const cantonW = W * 0.395;
    const stripeCount = 5;
    const stripeH = (H - (baseTopY - waveAmp)) / stripeCount;

    for (let s = 0; s < stripeCount + 2; s++) {
      ctx.beginPath();
      const steps = 64;
      const yStartOffset = s * stripeH;
      for (let i = 0; i <= steps; i++) {
        const x = -W * 0.02 + (W * 1.04 * i) / steps;
        const y = waveY(x) + Math.round(H * 0.005) + yStartOffset;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = steps; i >= 0; i--) {
        const x = -W * 0.02 + (W * 1.04 * i) / steps;
        const y = waveY(x) + Math.round(H * 0.005) + yStartOffset + stripeH + 2;
        ctx.lineTo(x, y);
      }
      ctx.closePath();

      if (s % 2 === 0) {
        const redGrad = ctx.createLinearGradient(cantonW, baseTopY, W, H);
        redGrad.addColorStop(0, '#dc2626');
        redGrad.addColorStop(0.55, '#ef4444');
        redGrad.addColorStop(1, '#b91c1c');
        ctx.fillStyle = redGrad;
      } else {
        const whiteGrad = ctx.createLinearGradient(cantonW, baseTopY, W, H);
        whiteGrad.addColorStop(0, '#d8e4ec');
        whiteGrad.addColorStop(0.28, '#f1f5f9');
        whiteGrad.addColorStop(0.52, '#cbd5e1');
        whiteGrad.addColorStop(0.76, '#e0f2fe');
        whiteGrad.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = whiteGrad;
      }
      ctx.fill();
    }

    const cantonGrad = ctx.createLinearGradient(0, baseTopY - waveAmp, cantonW, H);
    cantonGrad.addColorStop(0, '#3a72a6');
    cantonGrad.addColorStop(0.55, '#2b5984');
    cantonGrad.addColorStop(1, '#1e3f63');
    ctx.fillStyle = cantonGrad;
    ctx.fillRect(0, baseTopY - waveAmp - 20, cantonW, H - (baseTopY - waveAmp) + 40);

    const starCols = 6;
    const starRows = 4;
    const starSpacingX = cantonW / (starCols + 0.4);
    const starSpacingY = (H - (baseTopY - waveAmp * 0.5)) / (starRows - 0.1);
    const starR = Math.min(starSpacingX, starSpacingY) * 0.28;

    for (let row = 0; row < starRows; row++) {
      const isOffsetRow = row % 2 === 1;
      const colsInRow = isOffsetRow ? starCols - 1 : starCols;
      for (let col = 0; col < colsInRow; col++) {
        const sx = starSpacingX * (0.62 + col + (isOffsetRow ? 0.5 : 0));
        const sy = waveY(sx) + H * 0.026 + row * starSpacingY * 0.78;
        ctx.fillStyle = (row + col) % 3 === 0 ? '#e0f2fe' : '#f1f5f9';
        drawFivePointStar(ctx, sx, sy, starR, starR * 0.42);
      }
    }
  } else if (style === 'vn_flag') {
    const vnGrad = ctx.createLinearGradient(0, baseTopY - waveAmp, W, H);
    vnGrad.addColorStop(0, '#dc2626');
    vnGrad.addColorStop(0.5, '#ef4444');
    vnGrad.addColorStop(1, '#b91c1c');
    ctx.fillStyle = vnGrad;
    ctx.fillRect(0, baseTopY - waveAmp - 20, W, H - (baseTopY - waveAmp) + 40);

    const starCx = W * 0.5;
    const starCy = waveY(starCx) + (H - waveY(starCx)) * 0.54;
    const starR = Math.min(W * 0.055, (H - waveY(starCx)) * 0.44);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#fde047';
    drawFivePointStar(ctx, starCx, starCy, starR, starR * 0.4);
    ctx.restore();
  }

  const sheen = ctx.createLinearGradient(0, baseTopY, W, baseTopY);
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(0.22, 'rgba(0,0,0,0.08)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  sheen.addColorStop(0.7, 'rgba(0,0,0,0.12)');
  sheen.addColorStop(0.88, 'rgba(255,255,255,0.2)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.1)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, baseTopY - waveAmp - 20, W, H - (baseTopY - waveAmp) + 40);

  ctx.restore();
  ctx.restore();
}

/**
 * Renders optional bold news headline line with highlighted accent word.
 */
function drawOptionalHeadline(
  ctx: CanvasRenderingContext2D,
  text: string,
  highlightWord: string,
  cx: number,
  topY: number,
  maxWidth: number,
  fontSize: number
) {
  const lines = wrapNewsHeadlineLines(text.toUpperCase(), 26, 2);
  if (lines.length === 0) return;

  ctx.save();
  ctx.font = `800 ${fontSize}px "Oswald", "Plus Jakarta Sans", sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.95)';
  ctx.shadowBlur = fontSize * 0.28;
  ctx.shadowOffsetY = Math.max(2, fontSize * 0.06);

  const lineHeight = fontSize * 1.18;

  lines.forEach((line, idx) => {
    const lineY = topY + idx * lineHeight;
    const tokens = line.split(' ');
    const spaceW = ctx.measureText(' ').width;
    const naturalW =
      tokens.reduce((acc, tok) => acc + ctx.measureText(tok).width, 0) +
      Math.max(0, tokens.length - 1) * spaceW;

    const scale = naturalW > maxWidth ? maxWidth / naturalW : 1;
    ctx.save();
    ctx.translate(cx, lineY);
    if (scale < 1) ctx.scale(scale, 1);

    let cursorX = -naturalW / 2;
    ctx.textAlign = 'left';

    tokens.forEach((tok, tIdx) => {
      const isHot = matchesHighlightToken(tok, highlightWord);
      ctx.fillStyle = isHot ? '#fde047' : '#ffffff';
      ctx.lineWidth = Math.max(2, fontSize * 0.06);
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(tok, cursorX, 0);
      ctx.fillText(tok, cursorX, 0);
      cursorX += ctx.measureText(tok).width + (tIdx < tokens.length - 1 ? spaceW : 0);
    });

    ctx.restore();
  });

  ctx.restore();
}

/**
 * Draws the iconic pitch-black BREAKING banner strip with twin 3D red sirens & crimson neon laser line.
 */
function drawBlackBreakingBannerStrip(
  ctx: CanvasRenderingContext2D,
  W: number,
  bandTopY: number,
  bandH: number,
  label: string,
  showSirens: boolean
) {
  ctx.save();

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, bandTopY, W, bandH);

  const sirenSize = showSirens ? bandH * 0.74 : 0;
  const sideMargin = W * 0.014;
  const sirenLeftCx = sideMargin + sirenSize * 0.46;
  const sirenRightCx = W - sideMargin - sirenSize * 0.46;
  const contentCy = bandTopY + bandH * 0.46;

  if (showSirens) {
    drawEmergencySirenBeacon(ctx, sirenLeftCx, contentCy, sirenSize);
    drawEmergencySirenBeacon(ctx, sirenRightCx, contentCy, sirenSize);
  }

  const maxTextW = showSirens ? W - (sideMargin + sirenSize) * 2 - W * 0.03 : W * 0.92;
  const cleanLabel = normalizeBannerLabel(label, 'BREAKING');

  let fontSize = Math.round(bandH * 0.94);
  ctx.font = `900 ${fontSize}px "Bebas Neue", "Oswald", Impact, sans-serif`;
  const measuredW = ctx.measureText(cleanLabel).width;
  if (measuredW > maxTextW && measuredW > 0) {
    fontSize = Math.max(24, Math.floor(fontSize * (maxTextW / measuredW)));
    ctx.font = `900 ${fontSize}px "Bebas Neue", "Oswald", Impact, sans-serif`;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.2, fontSize * 0.024);
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = Math.max(4, fontSize * 0.06);
  ctx.strokeText(cleanLabel, W * 0.5, contentCy + fontSize * 0.035, maxTextW);
  ctx.fillText(cleanLabel, W * 0.5, contentCy + fontSize * 0.035, maxTextW);

  const laserY = bandTopY + bandH * 0.91;
  drawRedLaserLine(ctx, W, laserY, Math.max(3, bandH * 0.025));

  ctx.restore();
}

export async function renderNewsTemplateToCanvas(
  canvas: HTMLCanvasElement,
  options: RenderNewsTemplateOptions
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    } catch {
      // ignore font loading timeout
    }
  }
  const preset = getNewsTemplatePreset(options.templateId);
  const fullDim = resolveNewsDimensions(options.aspectRatio);
  const scale = Math.max(0.2, Math.min(1, options.renderScale ?? 1));
  const W = Math.round(fullDim.width * scale);
  const H = Math.round(fullDim.height * scale);

  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Clean black base
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  const [primaryImg, secondaryImg] = await Promise.all([
    options.primaryPhotoUrl ? loadPosterImage(options.primaryPhotoUrl) : Promise.resolve(null),
    options.secondaryPhotoUrl ? loadPosterImage(options.secondaryPhotoUrl) : Promise.resolve(null),
  ]);

  const showSirens = options.showSirens !== false;
  const bannerLabel = normalizeBannerLabel(options.text.bannerLabel, preset.defaults.bannerLabel);
  const headline = (options.text.headline || '').trim();
  const highlightWord = (options.text.highlightWord || '').trim();
  const tickerText = (options.text.tickerText || '').trim();
  const secondaryTransform = options.secondaryTransform || options.primaryTransform;

  if (options.templateId === 'breaking_siren_flag') {
    // =================================================================
    // MẪU 1: 1 Ảnh Toàn Khung + Thanh BREAKING Đèn Còi + Cờ Lượn Sóng Đáy
    // =================================================================
    if (primaryImg) {
      drawCoverPhotoInRect(ctx, primaryImg, 0, 0, W, H, options.primaryTransform);
    } else {
      drawSlotPlaceholder(ctx, 0, 0, W, H, 'Chọn hoặc tải ảnh chính lên');
    }

    const bandH = Math.round(H * 0.184);
    const centerRatio = Math.max(0.14, Math.min(0.76, options.bannerYRatio ?? preset.defaultBannerY));
    const bandTopY = Math.round(H * centerRatio - bandH / 2);

    drawBlackBreakingBannerStrip(ctx, W, bandTopY, bandH, bannerLabel, showSirens);

    if (headline) {
      const scrimH = Math.round(H * 0.12);
      const subScrim = ctx.createLinearGradient(0, bandTopY + bandH, 0, bandTopY + bandH + scrimH);
      subScrim.addColorStop(0, 'rgba(0,0,0,0.74)');
      subScrim.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = subScrim;
      ctx.fillRect(0, bandTopY + bandH, W, scrimH);
      drawOptionalHeadline(
        ctx,
        headline,
        highlightWord,
        W * 0.5,
        bandTopY + bandH + Math.round(H * 0.036),
        W * 0.9,
        Math.round(W * 0.044)
      );
    }

    drawBottomFlagRibbon(ctx, W, H, options.bottomRibbon, tickerText);
  } else if (options.templateId === 'breaking_split_two') {
    // =================================================================
    // MẪU 2: Chia Đôi 2 Ảnh Trái / Phải + Vạch Ngăn Giữa + Thanh BREAKING Sát Đáy
    // =================================================================
    const bandH = Math.round(H * (options.aspectRatio === '1:1' ? 0.222 : 0.184));
    const photoAreaH = H - bandH;
    const dividerW = Math.max(4, Math.round(W * 0.012));
    const leftW = Math.floor((W - dividerW) / 2);
    const rightX = leftW + dividerW;
    const rightW = W - rightX;

    if (primaryImg) {
      drawCoverPhotoInRect(ctx, primaryImg, 0, 0, leftW, photoAreaH, options.primaryTransform);
    } else {
      drawSlotPlaceholder(ctx, 0, 0, leftW, photoAreaH, 'Ảnh Trái (#1)');
    }

    if (secondaryImg) {
      drawCoverPhotoInRect(ctx, secondaryImg, rightX, 0, rightW, photoAreaH, secondaryTransform);
    } else if (primaryImg) {
      drawCoverPhotoInRect(ctx, primaryImg, rightX, 0, rightW, photoAreaH, {
        ...secondaryTransform,
        flipX: !secondaryTransform.flipX,
      });
    } else {
      drawSlotPlaceholder(ctx, rightX, 0, rightW, photoAreaH, 'Ảnh Phải (#2)');
    }

    // Crisp metallic-charcoal center vertical divider between Left & Right portraits (matching reference!)
    const divGrad = ctx.createLinearGradient(leftW, 0, rightX, 0);
    divGrad.addColorStop(0, '#27272a');
    divGrad.addColorStop(0.5, '#52525b');
    divGrad.addColorStop(1, '#18181b');
    ctx.fillStyle = divGrad;
    ctx.fillRect(leftW, 0, dividerW, photoAreaH);

    // Optional compact headline above the bottom BREAKING banner
    if (headline) {
      const scrimH = Math.round(photoAreaH * 0.22);
      const scrim = ctx.createLinearGradient(0, photoAreaH - scrimH, 0, photoAreaH);
      scrim.addColorStop(0, 'rgba(0,0,0,0)');
      scrim.addColorStop(1, 'rgba(0,0,0,0.88)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, photoAreaH - scrimH, W, scrimH);
      drawOptionalHeadline(
        ctx,
        headline,
        highlightWord,
        W * 0.5,
        photoAreaH - Math.round(H * 0.048),
        W * 0.92,
        Math.round(W * 0.048)
      );
    }

    // Flush bottom pitch-black BREAKING banner with twin 3D red sirens & crimson laser line
    drawBlackBreakingBannerStrip(ctx, W, photoAreaH, bandH, bannerLabel, showSirens);

    if (options.bottomRibbon !== 'none') {
      drawBottomFlagRibbon(ctx, W, H, options.bottomRibbon, tickerText);
    }
  } else {
    // =================================================================
    // MẪU 3: Ảnh Nhân Vật Chính Toàn Khung + Khung Ảnh Phụ Viền Đỏ (Đen Trắng) + Thanh BREAKING
    // =================================================================
    if (primaryImg) {
      drawCoverPhotoInRect(ctx, primaryImg, 0, 0, W, H, options.primaryTransform);
    } else {
      drawSlotPlaceholder(ctx, 0, 0, W, H, 'Ảnh Chính Toàn Khung');
    }

    // Rectangular portrait inset box with bold crimson red border (matching reference!)
    const insetW = Math.round(W * 0.398);
    const insetH = Math.round(H * 0.422);
    const sidePad = Math.round(W * 0.016);
    const insetPos: NewsInsetPosition = options.insetPosition === 'right' ? 'right' : 'left';
    const insetX = insetPos === 'left' ? sidePad : W - sidePad - insetW;
    const insetY = Math.round(H * 0.256);
    const borderW = Math.max(5, Math.round(W * 0.0115));
    const cornerR = Math.round(W * 0.008);
    const borderColor = options.insetBorderColor || '#dc2626';
    const isInsetBw = options.insetGrayscale !== false;

    // Subtle elevation shadow behind the red-framed inset photo
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.78)';
    ctx.shadowBlur = Math.round(W * 0.024);
    ctx.shadowOffsetY = Math.round(H * 0.006);
    ctx.fillStyle = borderColor;
    ctx.beginPath();
    ctx.roundRect(
      insetX - borderW,
      insetY - borderW,
      insetW + borderW * 2,
      insetH + borderW * 2,
      cornerR + borderW * 0.4
    );
    ctx.fill();
    ctx.restore();

    // Inner photo inside the red frame (Black & White by default, matching the reference!)
    if (secondaryImg) {
      drawCoverPhotoInRect(ctx, secondaryImg, insetX, insetY, insetW, insetH, secondaryTransform, {
        grayscale: isInsetBw,
        cornerRadius: cornerR,
      });
    } else if (primaryImg) {
      drawCoverPhotoInRect(ctx, primaryImg, insetX, insetY, insetW, insetH, secondaryTransform, {
        grayscale: isInsetBw,
        cornerRadius: cornerR,
      });
    } else {
      drawSlotPlaceholder(ctx, insetX, insetY, insetW, insetH, 'Ảnh Phụ Viền Đỏ');
    }

    // Crisp red border stroke over edges so seam is razor sharp
    ctx.save();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderW;
    ctx.beginPath();
    ctx.roundRect(
      insetX - borderW / 2,
      insetY - borderW / 2,
      insetW + borderW,
      insetH + borderW,
      cornerR + borderW * 0.2
    );
    ctx.stroke();
    ctx.restore();

    // Signature pitch-black BREAKING banner below the red inset box (y ≈ 71%..89%, leaving subtle dark collar underneath!)
    const bandH = Math.round(H * 0.18);
    const centerRatio = Math.max(0.68, Math.min(0.9, options.bannerYRatio ?? preset.defaultBannerY));
    const bandTopY = Math.round(H * centerRatio - bandH / 2);

    drawBlackBreakingBannerStrip(ctx, W, bandTopY, bandH, bannerLabel, showSirens);

    if (headline) {
      drawOptionalHeadline(
        ctx,
        headline,
        highlightWord,
        W * 0.5,
        Math.min(H - Math.round(H * 0.045), bandTopY + bandH + Math.round(H * 0.048)),
        W * 0.92,
        Math.round(W * 0.044)
      );
    }

    if (options.bottomRibbon !== 'none') {
      drawBottomFlagRibbon(ctx, W, H, options.bottomRibbon, tickerText);
    }
  }

  // Optional subtle brand watermark
  if (options.showWatermark && options.watermarkText?.trim()) {
    ctx.save();
    const wmSize = Math.round(W * 0.02);
    ctx.font = `700 ${wmSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(255,255,255,0.58)';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 6;
    ctx.fillText(options.watermarkText.trim().toUpperCase(), W * 0.965, H * 0.018);
    ctx.restore();
  }
}
