import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Newspaper,
  Download,
  Copy,
  Upload,
  Check,
  FlipHorizontal2,
  RotateCcw,
  ArrowLeftRight,
  FolderPlus,
  Archive,
  Link2,
  RefreshCw,
  Image as ImageIcon,
} from 'lucide-react';
import {
  NEWS_ASPECT_RATIOS,
  NEWS_BOTTOM_RIBBONS,
  NEWS_REFERENCE_IMAGE,
  NEWS_TEMPLATE_PRESETS,
  NewsAspectRatio,
  NewsBottomRibbonStyle,
  NewsInsetPosition,
  NewsPhotoSlotKey,
  NewsPhotoTransform,
  NewsTemplateId,
  NewsTemplateTextState,
  QUICK_BANNER_LABELS,
  createDefaultNewsPhotoTransform,
  getNewsTemplatePreset,
  resolveNewsDimensions,
} from '../utils/newsTemplatePresets';
import { renderNewsTemplateToCanvas } from '../utils/newsTemplateCanvas';
import {
  SaveImageConfirmModal,
  PendingFallbackSaveData,
} from './SaveImageConfirmModal';
import {
  pickImageSaveTarget,
  pickZipSaveTarget,
  writeBlobToPickedHandle,
  canvasToImageBlob,
  sanitizeImageFileName,
  triggerDirectBlobDownload,
} from '../utils/saveImageWithPicker';
import { buildZipBlob, ZipEntryInput } from '../utils/zipBuilder';

interface NewsImageStudioPanelProps {
  sharedPoolPhotos: string[];
  defaultWatermarkText?: string;
  onAddImageToPool?: (imageDataUrl: string, label: string) => void;
}

const INSET_BORDER_SWATCHES = [
  { hex: '#dc2626', label: 'Đỏ Tin Nóng' },
  { hex: '#ef4444', label: 'Đỏ Tươi' },
  { hex: '#facc15', label: 'Vàng Nổi' },
  { hex: '#ffffff', label: 'Trắng' },
];

export const NewsImageStudioPanel: React.FC<NewsImageStudioPanelProps> = ({
  sharedPoolPhotos,
  defaultWatermarkText = '',
  onAddImageToPool,
}) => {
  const [templateId, setTemplateId] = useState<NewsTemplateId>('breaking_siren_flag');
  const [aspectRatio, setAspectRatio] = useState<NewsAspectRatio>('4:5');
  const [activeSlot, setActiveSlot] = useState<NewsPhotoSlotKey>('primary');

  // Photos for primary (Main / Left) and secondary (Right / Inset) slots
  const [primaryPhotoUrl, setPrimaryPhotoUrl] = useState<string>(() => {
    const valid = sharedPoolPhotos.filter((u) => typeof u === 'string' && u.trim().length > 0);
    return valid[0] || NEWS_REFERENCE_IMAGE;
  });
  const [secondaryPhotoUrl, setSecondaryPhotoUrl] = useState<string>(() => {
    const valid = sharedPoolPhotos.filter((u) => typeof u === 'string' && u.trim().length > 0);
    return valid[1] || valid[0] || NEWS_REFERENCE_IMAGE;
  });

  const [primaryTransform, setPrimaryTransform] = useState<NewsPhotoTransform>(
    createDefaultNewsPhotoTransform
  );
  const [secondaryTransform, setSecondaryTransform] = useState<NewsPhotoTransform>(
    createDefaultNewsPhotoTransform
  );

  // News graphic text & styling controls
  const [textState, setTextState] = useState<NewsTemplateTextState>(() => ({
    ...getNewsTemplatePreset('breaking_siren_flag').defaults,
  }));
  const [bottomRibbon, setBottomRibbon] = useState<NewsBottomRibbonStyle>('us_flag');
  const [showSirens, setShowSirens] = useState(true);
  const [bannerYRatio, setBannerYRatio] = useState<number>(0.69);
  const [insetGrayscale, setInsetGrayscale] = useState<boolean>(true);
  const [insetPosition, setInsetPosition] = useState<NewsInsetPosition>('left');
  const [insetBorderColor, setInsetBorderColor] = useState<string>('#dc2626');
  const [showWatermark, setShowWatermark] = useState<boolean>(false);
  const [watermarkText, setWatermarkText] = useState<string>(defaultWatermarkText || 'CELEB24H.COM');

  // Local uploaded + extracted extra photo tray
  const [localPhotos, setLocalPhotos] = useState<string[]>([]);
  const [extractUrlInput, setExtractUrlInput] = useState('');
  const [isExtractingWeb, setIsExtractingWeb] = useState(false);

  // Export & feedback states
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingBatch, setIsExportingBatch] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [pendingSaveDialog, setPendingSaveDialog] = useState<PendingFallbackSaveData | null>(null);
  const [fontsReadyTick, setFontsReadyTick] = useState(0);

  useEffect(() => {
    let active = true;
    if (typeof document !== 'undefined' && document.fonts) {
      Promise.all([
        document.fonts.load('900 48px "Bebas Neue"').catch(() => []),
        document.fonts.load('700 32px "Oswald"').catch(() => []),
        document.fonts.ready.catch(() => undefined),
      ]).then(() => {
        if (active) setFontsReadyTick((n) => n + 1);
      });
    }
    return () => {
      active = false;
    };
  }, []);

  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbCanvasRefs = useRef<Record<NewsTemplateId, HTMLCanvasElement | null>>({
    breaking_siren_flag: null,
    breaking_split_two: null,
    breaking_inset_box: null,
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    slot: NewsPhotoSlotKey;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({
    active: false,
    slot: 'primary',
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
  });

  const preset = useMemo(() => getNewsTemplatePreset(templateId), [templateId]);
  const fullDimensions = useMemo(() => resolveNewsDimensions(aspectRatio), [aspectRatio]);

  const showToast = useCallback((type: 'success' | 'error', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3800);
  }, []);

  // Combined photo gallery available to pick into either slot
  const availablePhotos = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    const add = (url: string) => {
      const clean = String(url || '').trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      merged.push(clean);
    };
    localPhotos.forEach(add);
    sharedPoolPhotos.forEach(add);
    add(NEWS_REFERENCE_IMAGE);
    return merged.slice(0, 24);
  }, [localPhotos, sharedPoolPhotos]);

  // Switch between the 3 templates while keeping user's photos intact
  const handleSelectTemplate = (nextId: NewsTemplateId) => {
    const nextPreset = getNewsTemplatePreset(nextId);
    setTemplateId(nextId);
    setAspectRatio(nextPreset.defaultAspectRatio);
    setBottomRibbon(nextPreset.defaultRibbon);
    setBannerYRatio(nextPreset.defaultBannerY);
    if (nextPreset.photoSlots === 1) {
      setActiveSlot('primary');
    }
  };

  // Render main interactive preview canvas
  useEffect(() => {
    let cancelled = false;
    const canvas = mainCanvasRef.current;
    if (!canvas) return;

    const timer = setTimeout(() => {
      if (cancelled) return;
      void renderNewsTemplateToCanvas(canvas, {
        templateId,
        aspectRatio,
        primaryPhotoUrl,
        secondaryPhotoUrl,
        primaryTransform,
        secondaryTransform,
        text: textState,
        bottomRibbon,
        showSirens,
        bannerYRatio,
        insetGrayscale,
        insetPosition,
        insetBorderColor,
        showWatermark,
        watermarkText,
        renderScale: 0.55,
      });
    }, 35);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    templateId,
    aspectRatio,
    primaryPhotoUrl,
    secondaryPhotoUrl,
    primaryTransform,
    secondaryTransform,
    textState,
    bottomRibbon,
    showSirens,
    bannerYRatio,
    insetGrayscale,
    insetPosition,
    insetBorderColor,
    showWatermark,
    watermarkText,
    fontsReadyTick,
  ]);

  // Render live mini-previews of all 3 templates at the top so user sees all 3 immediately
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      NEWS_TEMPLATE_PRESETS.forEach((item) => {
        const thumbCanvas = thumbCanvasRefs.current[item.id];
        if (!thumbCanvas) return;
        const isCurrent = item.id === templateId;
        void renderNewsTemplateToCanvas(thumbCanvas, {
          templateId: item.id,
          aspectRatio: isCurrent ? aspectRatio : item.defaultAspectRatio,
          primaryPhotoUrl,
          secondaryPhotoUrl,
          primaryTransform,
          secondaryTransform,
          text: textState,
          bottomRibbon: isCurrent ? bottomRibbon : item.defaultRibbon,
          showSirens,
          bannerYRatio: isCurrent ? bannerYRatio : item.defaultBannerY,
          insetGrayscale,
          insetPosition,
          insetBorderColor,
          showWatermark,
          watermarkText,
          renderScale: 0.28,
        });
      });
    }, 60);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    templateId,
    aspectRatio,
    primaryPhotoUrl,
    secondaryPhotoUrl,
    primaryTransform,
    secondaryTransform,
    textState,
    bottomRibbon,
    showSirens,
    bannerYRatio,
    insetGrayscale,
    insetPosition,
    insetBorderColor,
    showWatermark,
    watermarkText,
    fontsReadyTick,
  ]);

  // Ctrl+V paste image directly into active slot
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = typeof reader.result === 'string' ? reader.result : '';
            if (!dataUrl) return;
            setLocalPhotos((prev) => [dataUrl, ...prev]);
            if (activeSlot === 'secondary' && preset.photoSlots === 2) {
              setSecondaryPhotoUrl(dataUrl);
              setSecondaryTransform(createDefaultNewsPhotoTransform());
            } else {
              setPrimaryPhotoUrl(dataUrl);
              setPrimaryTransform(createDefaultNewsPhotoTransform());
            }
            showToast('success', 'Đã dán ảnh từ Clipboard vào khung đang chọn!');
          };
          reader.readAsDataURL(file);
          break;
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [activeSlot, preset.photoSlots, showToast]);

  const handleUploadFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const validFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) {
      showToast('error', 'Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP).');
      return;
    }

    Promise.all(
      validFiles.map(
        (file) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
          })
      )
    ).then((urls) => {
      const clean = urls.filter(Boolean);
      if (clean.length === 0) return;
      setLocalPhotos((prev) => [...clean, ...prev]);

      if (clean.length >= 2 && preset.photoSlots === 2) {
        setPrimaryPhotoUrl(clean[0]);
        setSecondaryPhotoUrl(clean[1]);
        setPrimaryTransform(createDefaultNewsPhotoTransform());
        setSecondaryTransform(createDefaultNewsPhotoTransform());
        showToast('success', `Đã gắn ${clean.length} ảnh tự động vào cả 2 khung!`);
      } else if (activeSlot === 'secondary' && preset.photoSlots === 2) {
        setSecondaryPhotoUrl(clean[0]);
        setSecondaryTransform(createDefaultNewsPhotoTransform());
        showToast('success', `Đã gắn ảnh vào ${preset.secondarySlotLabel || 'Khung #2'}!`);
      } else {
        setPrimaryPhotoUrl(clean[0]);
        setPrimaryTransform(createDefaultNewsPhotoTransform());
        showToast('success', `Đã gắn ảnh vào ${preset.primarySlotLabel}!`);
      }
    });
  };

  const handleAssignPhotoFromTray = (url: string) => {
    if (activeSlot === 'secondary' && preset.photoSlots === 2) {
      setSecondaryPhotoUrl(url);
      setSecondaryTransform(createDefaultNewsPhotoTransform());
    } else {
      setPrimaryPhotoUrl(url);
      setPrimaryTransform(createDefaultNewsPhotoTransform());
    }
  };

  const handleSwapTwoSlots = () => {
    const oldPrimary = primaryPhotoUrl;
    const oldSecondary = secondaryPhotoUrl;
    const oldPrimaryT = primaryTransform;
    const oldSecondaryT = secondaryTransform;
    setPrimaryPhotoUrl(oldSecondary);
    setSecondaryPhotoUrl(oldPrimary);
    setPrimaryTransform(oldSecondaryT);
    setSecondaryTransform(oldPrimaryT);
  };

  const handleExtractFromWeb = async () => {
    const cleanUrl = extractUrlInput.trim();
    if (!cleanUrl) {
      showToast('error', 'Vui lòng dán đường dẫn bài viết web chứa ảnh.');
      return;
    }
    setIsExtractingWeb(true);
    try {
      const res = await fetch('/api/extract-web-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanUrl }),
      });
      const data = await res.json();
      const extracted: string[] = Array.isArray(data?.images)
        ? data.images
            .map((item: any) => (typeof item === 'string' ? item : item?.url || ''))
            .filter(Boolean)
        : [];
      if (!res.ok || extracted.length === 0) {
        showToast('error', data?.error || 'Không tìm thấy ảnh hợp lệ từ liên kết này.');
        return;
      }
      setLocalPhotos((prev) => [...extracted.slice(0, 12), ...prev]);
      setPrimaryPhotoUrl(extracted[0]);
      if (extracted[1]) setSecondaryPhotoUrl(extracted[1]);
      setPrimaryTransform(createDefaultNewsPhotoTransform());
      setSecondaryTransform(createDefaultNewsPhotoTransform());
      showToast('success', `Đã lấy ${extracted.length} ảnh từ bài viết — bấm vào ảnh bên dưới để đổi khung.`);
    } catch {
      showToast('error', 'Không thể kết nối lấy ảnh từ liên kết web lúc này.');
    } finally {
      setIsExtractingWeb(false);
    }
  };

  // Interactive drag-to-pan directly on canvas (auto-targets clicked half / inset box on 2-photo templates)
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);

    let targetSlot: NewsPhotoSlotKey = activeSlot;
    if (templateId === 'breaking_split_two') {
      targetSlot = relX >= 0.5 ? 'secondary' : 'primary';
      setActiveSlot(targetSlot);
    } else if (templateId === 'breaking_inset_box') {
      const inInsetX = insetPosition === 'left' ? relX <= 0.43 : relX >= 0.57;
      const inInsetY = relY >= 0.24 && relY <= 0.69;
      targetSlot = inInsetX && inInsetY ? 'secondary' : 'primary';
      setActiveSlot(targetSlot);
    } else {
      targetSlot = 'primary';
    }

    const currentT = targetSlot === 'secondary' ? secondaryTransform : primaryTransform;
    dragStateRef.current = {
      active: true,
      slot: targetSlot,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: currentT.offsetX,
      origOffsetY: currentT.offsetY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStateRef.current.active) return;
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dxPct = ((e.clientX - dragStateRef.current.startX) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - dragStateRef.current.startY) / Math.max(1, rect.height)) * 100;
    const nextX = Math.max(-50, Math.min(50, Math.round(dragStateRef.current.origOffsetX + dxPct)));
    const nextY = Math.max(-50, Math.min(50, Math.round(dragStateRef.current.origOffsetY + dyPct)));

    if (dragStateRef.current.slot === 'secondary') {
      setSecondaryTransform((prev) => ({ ...prev, offsetX: nextX, offsetY: nextY }));
    } else {
      setPrimaryTransform((prev) => ({ ...prev, offsetX: nextX, offsetY: nextY }));
    }
  };

  const handleCanvasPointerUp = () => {
    dragStateRef.current.active = false;
  };

  const currentTransform =
    activeSlot === 'secondary' && preset.photoSlots === 2 ? secondaryTransform : primaryTransform;

  const updateCurrentTransform = (patch: Partial<NewsPhotoTransform>) => {
    if (activeSlot === 'secondary' && preset.photoSlots === 2) {
      setSecondaryTransform((prev) => ({ ...prev, ...patch }));
    } else {
      setPrimaryTransform((prev) => ({ ...prev, ...patch }));
    }
  };

  // Full 2K offscreen canvas renderer for export
  const renderFullResolutionCanvas = async (overrideTemplateId?: NewsTemplateId): Promise<HTMLCanvasElement> => {
    const targetId = overrideTemplateId || templateId;
    const targetPreset = getNewsTemplatePreset(targetId);
    const isCurrent = targetId === templateId;
    const outCanvas = document.createElement('canvas');
    await renderNewsTemplateToCanvas(outCanvas, {
      templateId: targetId,
      aspectRatio: isCurrent ? aspectRatio : targetPreset.defaultAspectRatio,
      primaryPhotoUrl,
      secondaryPhotoUrl,
      primaryTransform,
      secondaryTransform,
      text: textState,
      bottomRibbon: isCurrent ? bottomRibbon : targetPreset.defaultRibbon,
      showSirens,
      bannerYRatio: isCurrent ? bannerYRatio : targetPreset.defaultBannerY,
      insetGrayscale,
      insetPosition,
      insetBorderColor,
      showWatermark,
      watermarkText,
      renderScale: 1,
    });
    return outCanvas;
  };

  const handleDownloadSingle = async (format: 'png' | 'jpeg' = 'png') => {
    setIsExporting(true);
    try {
      const rawBase = `TinNong_${templateId}_${textState.bannerLabel || 'BREAKING'}_${aspectRatio.replace(':', 'x')}`;
      const filename = sanitizeImageFileName(rawBase, format);
      const picked = await pickImageSaveTarget(rawBase, format);
      if (picked.status === 'cancelled') return;

      const outCanvas = await renderFullResolutionCanvas();
      const blob = await canvasToImageBlob(outCanvas, format, format === 'jpeg' ? 0.95 : undefined);

      if (picked.status === 'picked') {
        await writeBlobToPickedHandle(picked.handle, blob);
        showToast('success', `Đã lưu ảnh tin tức 2K "${picked.handle.name || filename}"!`);
      } else {
        setPendingSaveDialog({
          blob,
          suggestedName: filename,
          format,
        });
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Không thể xuất file ảnh tin tức.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadAllThreeZip = async () => {
    setIsExportingBatch(true);
    try {
      const dateStr = new Date().toISOString().slice(0, 10);
      const zipName = `Bo_3_Mau_Anh_Tin_Tuc_Breaking_${dateStr}.zip`;
      const picked = await pickZipSaveTarget(zipName);
      if (picked.status === 'cancelled') return;

      const entries: ZipEntryInput[] = [];
      for (let i = 0; i < NEWS_TEMPLATE_PRESETS.length; i++) {
        const item = NEWS_TEMPLATE_PRESETS[i];
        const outCanvas = await renderFullResolutionCanvas(item.id);
        const blob = await canvasToImageBlob(outCanvas, 'png');
        const bytes = new Uint8Array(await blob.arrayBuffer());
        entries.push({
          name: `0${i + 1}_${item.id}_${dateStr}.png`,
          data: bytes,
        });
      }

      const zipBlob = buildZipBlob(entries);
      if (picked.status === 'picked') {
        await writeBlobToPickedHandle(picked.handle, zipBlob);
        showToast('success', `Đã lưu cả 3 mẫu tin tức 2K vào "${picked.handle.name || zipName}"!`);
      } else {
        triggerDirectBlobDownload(zipBlob, zipName);
        showToast('success', `Đã tải xuống tệp ZIP chứa cả 3 mẫu ảnh tin tức 2K!`);
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Không thể xuất gói ZIP 3 mẫu tin tức.');
    } finally {
      setIsExportingBatch(false);
    }
  };

  const handleCopyToClipboard = async () => {
    setIsExporting(true);
    try {
      const outCanvas = await renderFullResolutionCanvas();
      const blob = await canvasToImageBlob(outCanvas, 'png');
      if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast('success', 'Đã copy ảnh tin tức 2K vào Clipboard — có thể Ctrl+V đăng ngay!');
      } else {
        showToast('error', 'Trình duyệt không hỗ trợ copy trực tiếp, hãy bấm nút Tải Ảnh 2K PNG.');
      }
    } catch {
      showToast('error', 'Không thể copy ảnh vào Clipboard, hãy dùng nút Tải Ảnh 2K PNG.');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePushToB9Pool = async () => {
    if (!onAddImageToPool) return;
    setIsExporting(true);
    try {
      const outCanvas = await renderFullResolutionCanvas();
      const dataUrl = outCanvas.toDataURL('image/jpeg', 0.94);
      onAddImageToPool(dataUrl, `${preset.shortLabel}`);
      showToast('success', `Đã đưa ${preset.shortLabel} vào Kho Ảnh B9!`);
    } catch {
      showToast('error', 'Không thể chuyển ảnh vào Kho Ảnh B9.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="news-image-studio">
      {/* Toast notice */}
      {toast && (
        <div
          role="status"
          className={`px-4 py-2.5 rounded-xl text-xs font-bold border flex items-center justify-between ${
            toast.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          <span>{toast.msg}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-current opacity-70 hover:opacity-100 ml-3 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* BƯỚC 1: CHỌN 1 TRONG 3 MẪU TIN TỨC BREAKING NEWS (XEM TRỰC TIẾP CẢ 3 MẪU) */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-rose-600 shrink-0" />
              <span>1. Chọn 1 Trong 3 Mẫu Tin Tức Breaking News</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Cả 3 mẫu đều tự động cập nhật trực tiếp theo ảnh bạn chọn · Bấm vào mẫu muốn chỉnh hoặc tải trọn bộ 3 mẫu cùng lúc.
            </p>
          </div>
          <button
            type="button"
            data-testid="btn-download-all-3-news"
            disabled={isExportingBatch}
            onClick={() => void handleDownloadAllThreeZip()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>{isExportingBatch ? 'Đang nén 3 mẫu 2K...' : 'Tải Cả 3 Mẫu (ZIP 2K)'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {NEWS_TEMPLATE_PRESETS.map((item) => {
            const isSelected = templateId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`news-template-card-${item.id}`}
                onClick={() => handleSelectTemplate(item.id)}
                className={`group text-left rounded-xl border p-3 transition-all cursor-pointer flex flex-col gap-2.5 ${
                  isSelected
                    ? 'border-rose-600 bg-rose-50/40 ring-2 ring-rose-500/20'
                    : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="relative w-full aspect-[4/4.6] rounded-lg overflow-hidden bg-slate-950 flex items-center justify-center">
                  <canvas
                    ref={(el) => {
                      thumbCanvasRefs.current[item.id] = el;
                    }}
                    className="max-w-full max-h-full w-auto h-auto object-contain"
                  />
                  {isSelected && (
                    <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900">{item.name}</span>
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">
                      {item.photoSlots} ảnh · {item.defaultAspectRatio}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">{item.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* BƯỚC 2 & 3: BÀN XEM TRỰC TIẾP 2K & BẢNG ĐIỀU KHIỂN CHỈNH ẢNH */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* CỘT TRÁI: CANVAS LIVE PREVIEW 2K & XUẤT FILE */}
        <section className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 space-y-3.5 xl:sticky xl:top-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-black text-slate-900">{preset.shortLabel}</h4>
              <p className="text-[11px] text-slate-500 tabular-nums">
                Xuất 2K: {fullDimensions.width}×{fullDimensions.height}px · Kéo trực tiếp trên ảnh để căn mặt
              </p>
            </div>
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
              {NEWS_ASPECT_RATIOS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setAspectRatio(r.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    aspectRatio === r.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r.id}
                </button>
              ))}
            </div>
          </div>

          <div className="w-full rounded-xl bg-slate-950 border border-slate-200 overflow-hidden flex items-center justify-center p-2">
            <canvas
              ref={mainCanvasRef}
              data-testid="news-studio-canvas"
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              className="max-w-full max-h-[560px] w-auto h-auto rounded-lg cursor-grab active:cursor-grabbing touch-none select-none"
            />
          </div>

          <div className="space-y-2">
            <button
              type="button"
              data-testid="btn-download-news-png"
              disabled={isExporting}
              onClick={() => void handleDownloadSingle('png')}
              className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>
                {isExporting
                  ? 'Đang kết xuất ảnh 2K...'
                  : `Tải Ảnh Tin Tức 2K PNG (${fullDimensions.width}×${fullDimensions.height})`}
              </span>
            </button>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleDownloadSingle('jpeg')}
                className="py-2 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tải JPG</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleCopyToClipboard()}
                className="py-2 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Ảnh</span>
              </button>
              <button
                type="button"
                disabled={isExporting || !onAddImageToPool}
                onClick={() => void handlePushToB9Pool()}
                className="py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Đưa Vào Kho</span>
              </button>
            </div>
          </div>
        </section>

        {/* CỘT PHẢI: CHỌN ẢNH, CĂN KHUNG, CHỮ BREAKING & TÙY CHỈNH MẪU */}
        <div className="xl:col-span-7 space-y-4">
          {/* 2. Gắn ảnh vào khung & căn chỉnh */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-rose-600" />
                <span>2. Chọn Ảnh Nhân Vật &amp; Căn Khung (Hỗ trợ dán Ctrl+V)</span>
              </h4>
              <div className="flex items-center gap-2">
                {preset.photoSlots === 2 && (
                  <button
                    type="button"
                    data-testid="btn-swap-news-slots"
                    onClick={handleSwapTwoSlots}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Đổi 2 Ảnh</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Tải Ảnh Từ Máy</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleUploadFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            {/* Chọn khung ảnh đang chỉnh (với mẫu 2 ảnh) */}
            {preset.photoSlots === 2 && (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="news-slot-primary"
                  onClick={() => setActiveSlot('primary')}
                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    activeSlot === 'primary'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-white'
                  }`}
                >
                  <img
                    src={primaryPhotoUrl}
                    alt={preset.primarySlotLabel}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-lg object-cover shrink-0 bg-slate-800"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{preset.primarySlotLabel}</div>
                    <div
                      className={`text-[11px] ${
                        activeSlot === 'primary' ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      Đang chọn để thay / căn
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="news-slot-secondary"
                  onClick={() => setActiveSlot('secondary')}
                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    activeSlot === 'secondary'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-white'
                  }`}
                >
                  <img
                    src={secondaryPhotoUrl}
                    alt={preset.secondarySlotLabel || 'Ảnh phụ'}
                    referrerPolicy="no-referrer"
                    className={`w-10 h-10 rounded-lg object-cover shrink-0 bg-slate-800 ${
                      templateId === 'breaking_inset_box' && insetGrayscale ? 'grayscale' : ''
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">
                      {preset.secondarySlotLabel || 'Ảnh #2'}
                    </div>
                    <div
                      className={`text-[11px] ${
                        activeSlot === 'secondary' ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      Bấm để thay / căn ảnh này
                    </div>
                  </div>
                </button>
              </div>
            )}

            {/* Hút ảnh nhanh từ Link bài viết */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={extractUrlInput}
                  onChange={(e) => setExtractUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleExtractFromWeb();
                    }
                  }}
                  placeholder="Hoặc dán link bài báo / bài viết web để tự hút ảnh..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                />
              </div>
              <button
                type="button"
                disabled={isExtractingWeb}
                onClick={() => void handleExtractFromWeb()}
                className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isExtractingWeb ? 'animate-spin' : ''}`} />
                <span>{isExtractingWeb ? 'Đang lấy...' : 'Lấy Ảnh Web'}</span>
              </button>
            </div>

            {/* Khay chọn nhanh từ Kho Ảnh B9 & Ảnh đã tải */}
            <div>
              <div className="text-[11px] font-semibold text-slate-500 mb-2">
                Bấm vào ảnh bên dưới để gắn ngay vào{' '}
                <span className="text-slate-900 font-bold">
                  {activeSlot === 'secondary' && preset.photoSlots === 2
                    ? preset.secondarySlotLabel
                    : preset.primarySlotLabel}
                </span>
                :
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1.5">
                {availablePhotos.map((url, idx) => {
                  const isAssigned =
                    activeSlot === 'secondary' && preset.photoSlots === 2
                      ? secondaryPhotoUrl === url
                      : primaryPhotoUrl === url;
                  return (
                    <button
                      key={`${url.slice(0, 48)}-${idx}`}
                      type="button"
                      onClick={() => handleAssignPhotoFromTray(url)}
                      className={`relative w-14 h-16 rounded-lg overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                        isAssigned
                          ? 'border-rose-600 ring-2 ring-rose-500/25'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <img
                        src={url}
                        alt={`Ảnh kho ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Thanh trượt phóng to & dịch chuyển cho khung đang chọn */}
            <div className="pt-2 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  Căn chỉnh:{' '}
                  {activeSlot === 'secondary' && preset.photoSlots === 2
                    ? preset.secondarySlotLabel
                    : preset.primarySlotLabel}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateCurrentTransform({ flipX: !currentTransform.flipX })}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                      currentTransform.flipX
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3 h-3" />
                    <span>Lật ngang</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateCurrentTransform(createDefaultNewsPhotoTransform())}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Đặt lại</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1 block">
                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span>Phóng to</span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {Math.round(currentTransform.zoom * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={250}
                    value={Math.round(currentTransform.zoom * 100)}
                    onChange={(e) =>
                      updateCurrentTransform({ zoom: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </label>

                <label className="space-y-1 block">
                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span>Trái / Phải</span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {currentTransform.offsetX}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    value={currentTransform.offsetX}
                    onChange={(e) => updateCurrentTransform({ offsetX: Number(e.target.value) })}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </label>

                <label className="space-y-1 block">
                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span>Lên / Xuống</span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {currentTransform.offsetY}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    value={currentTransform.offsetY}
                    onChange={(e) => updateCurrentTransform({ offsetY: Number(e.target.value) })}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* 3. Chữ thanh BREAKING, Đèn còi, Cờ sóng & Khung phụ viền đỏ */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <h4 className="text-sm font-black text-slate-900">
              3. Chữ Thanh Breaking, Đèn Còi &amp; Tùy Chỉnh Giao Diện
            </h4>

            {/* Nhập chữ trên thanh đen BREAKING */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700" htmlFor="news-banner-label">
                Chữ chính trên thanh đen (mặc định: BREAKING)
              </label>
              <input
                id="news-banner-label"
                data-testid="news-banner-label-input"
                type="text"
                value={textState.bannerLabel}
                onChange={(e) =>
                  setTextState((prev) => ({ ...prev, bannerLabel: e.target.value }))
                }
                placeholder="BREAKING"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 uppercase focus:outline-none focus:border-rose-500"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_BANNER_LABELS.map((lbl) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => setTextState((prev) => ({ ...prev, bannerLabel: lbl }))}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                      textState.bannerLabel.trim().toUpperCase() === lbl
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {/* Tùy chọn riêng cho Mẫu 3 (Khung phụ viền đỏ đen trắng) */}
            {templateId === 'breaking_inset_box' && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-900">
                    Tùy Chỉnh Khung Ảnh Phụ Viền Đỏ (Mẫu 3)
                  </span>
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="toggle-inset-grayscale"
                      checked={insetGrayscale}
                      onChange={(e) => setInsetGrayscale(e.target.checked)}
                      className="rounded accent-rose-600 cursor-pointer"
                    />
                    <span>Chuyển ảnh phụ sang Đen Trắng (giống mẫu)</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                      Vị trí khung phụ
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setInsetPosition('left')}
                        className={`py-1.5 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                          insetPosition === 'left'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        Bên Trái
                      </button>
                      <button
                        type="button"
                        onClick={() => setInsetPosition('right')}
                        className={`py-1.5 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                          insetPosition === 'right'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        Bên Phải
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                      Màu viền khung phụ
                    </div>
                    <div className="flex items-center gap-2">
                      {INSET_BORDER_SWATCHES.map((swatch) => (
                        <button
                          key={swatch.hex}
                          type="button"
                          title={swatch.label}
                          aria-label={swatch.label}
                          onClick={() => setInsetBorderColor(swatch.hex)}
                          className={`w-7 h-7 rounded-lg border-2 cursor-pointer transition-transform ${
                            insetBorderColor === swatch.hex
                              ? 'border-slate-900 scale-110'
                              : 'border-slate-300'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Chọn dải đáy (Cờ Mỹ / Cờ Việt Nam / Dải Đỏ / Tắt) */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700">
                Dải trang trí dưới đáy ảnh
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {NEWS_BOTTOM_RIBBONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`news-ribbon-${opt.id}`}
                    onClick={() => setBottomRibbon(opt.id)}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      bottomRibbon === opt.id
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>
              {bottomRibbon === 'red_ticker' && (
                <input
                  type="text"
                  value={textState.tickerText}
                  onChange={(e) =>
                    setTextState((prev) => ({ ...prev, tickerText: e.target.value }))
                  }
                  placeholder="Nội dung dòng chạy tin màu đỏ đáy (VD: DEVELOPING STORY • LIVE UPDATES)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                />
              )}
            </div>

            {/* Vị trí cao/thấp thanh BREAKING (với Mẫu 1 & Mẫu 3) */}
            {templateId !== 'breaking_split_two' && (
              <label className="space-y-1 block">
                <div className="flex items-center justify-between text-xs text-slate-700">
                  <span className="font-bold">Vị trí cao / thấp của thanh BREAKING</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {Math.round(bannerYRatio * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={templateId === 'breaking_inset_box' ? 68 : 16}
                  max={templateId === 'breaking_inset_box' ? 90 : 76}
                  value={Math.round(bannerYRatio * 100)}
                  onChange={(e) => setBannerYRatio(Number(e.target.value) / 100)}
                  className="w-full accent-rose-600 cursor-pointer"
                />
              </label>
            )}

            {/* Tiêu đề phụ tùy chọn */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Dòng tiêu đề phụ (tùy chọn — bỏ trống để giữ sạch giống ảnh mẫu)
                </label>
                <input
                  type="text"
                  data-testid="news-headline-input"
                  value={textState.headline}
                  onChange={(e) =>
                    setTextState((prev) => ({ ...prev, headline: e.target.value }))
                  }
                  placeholder="VD: MAJOR ANNOUNCEMENT SHOCKS EVERYONE"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Từ tô vàng nổi bật
                </label>
                <input
                  type="text"
                  value={textState.highlightWord}
                  onChange={(e) =>
                    setTextState((prev) => ({ ...prev, highlightWord: e.target.value }))
                  }
                  placeholder="VD: SHOCKS"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                />
              </div>
            </div>

            {/* Công tắc đèn còi & logo góc */}
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSirens}
                  onChange={(e) => setShowSirens(e.target.checked)}
                  className="rounded accent-rose-600 cursor-pointer"
                />
                <span>Hiện đôi đèn còi đỏ phát sáng</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showWatermark}
                  onChange={(e) => setShowWatermark(e.target.checked)}
                  className="rounded accent-slate-900 cursor-pointer"
                />
                <span>Logo góc:</span>
              </label>
              {showWatermark && (
                <input
                  type="text"
                  value={watermarkText}
                  onChange={(e) => setWatermarkText(e.target.value)}
                  placeholder="CELEB24H.COM"
                  className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-bold text-slate-900 w-36 focus:outline-none focus:border-slate-500"
                />
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Fallback Save Modal */}
      <SaveImageConfirmModal
        pendingSave={pendingSaveDialog}
        onClose={() => setPendingSaveDialog(null)}
        onSaved={(name) => showToast('success', `Đã lưu "${name}" thành công!`)}
      />
    </div>
  );
};
