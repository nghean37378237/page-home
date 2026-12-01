import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  X,
  RotateCcw,
  SlidersHorizontal,
  Check,
  RefreshCw,
  ArrowLeftRight,
  ZoomIn,
  Wand2,
  Cpu,
} from 'lucide-react';
import {
  ENHANCE_PRESETS,
  EnhanceEngineType,
  EnhanceParams,
  EnhancePresetId,
  enhanceOrRestoreImage,
  getPresetParams,
  isAiEnhancePreset,
} from '../utils/imageEnhancer';

interface ImageEnhanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  photos: string[];
  initialIndex: number;
  originalsMap: Record<string, string>;
  presetId: EnhancePresetId;
  params: EnhanceParams;
  onApplySingle: (
    photoIndex: number,
    enhancedDataUrl: string,
    originalSrc: string,
    nextPresetId: EnhancePresetId,
    nextParams: EnhanceParams
  ) => void;
  onApplyAll: (nextPresetId: EnhancePresetId, nextParams: EnhanceParams) => Promise<void> | void;
  onRevertSingle: (photoIndex: number) => void;
  isBusyBatch?: boolean;
  batchProgressLabel?: string;
}

interface PreviewState {
  enhancedUrl: string;
  origW: number;
  origH: number;
  outW: number;
  outH: number;
  engine: EnhanceEngineType;
}

const paramsMatch = (a: EnhanceParams, b: EnhanceParams) =>
  a.sharpen === b.sharpen &&
  a.clarity === b.clarity &&
  a.vibrance === b.vibrance &&
  a.autoTone === b.autoTone &&
  a.smoothSkin === b.smoothSkin &&
  a.upscaleMinLongSide === b.upscaleMinLongSide;

export const ImageEnhanceModal: React.FC<ImageEnhanceModalProps> = ({
  isOpen,
  onClose,
  photos,
  initialIndex,
  originalsMap,
  presetId,
  params,
  onApplySingle,
  onApplyAll,
  onRevertSingle,
  isBusyBatch = false,
  batchProgressLabel = '',
}) => {
  const [selectedIndex, setSelectedIndex] = useState<number>(initialIndex);
  const [draftPresetId, setDraftPresetId] = useState<EnhancePresetId>(presetId);
  const [draftParams, setDraftParams] = useState<EnhanceParams>(params);
  const [splitPercent, setSplitPercent] = useState<number>(52);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);
  const [zoomScale, setZoomScale] = useState<1 | 2 | 3>(1);
  const [zoomFocus, setZoomFocus] = useState<'top' | 'center' | 'bottom'>('top');
  const [previewResult, setPreviewResult] = useState<PreviewState | null>(null);
  const [isRenderingPreview, setIsRenderingPreview] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const aiCacheRef = useRef<Map<string, PreviewState>>(new Map());

  useEffect(() => {
    if (isOpen) {
      setSelectedIndex(Math.max(0, Math.min(photos.length - 1, initialIndex)));
      setDraftPresetId(presetId);
      setDraftParams(params);
      setSplitPercent(52);
      setZoomScale(1);
      setZoomFocus('top');
      setPreviewError(null);
    }
  }, [isOpen, initialIndex, presetId, params, photos.length]);

  const currentPhoto = photos[selectedIndex] || '';
  const originalSrc = currentPhoto ? originalsMap[currentPhoto] || currentPhoto : '';
  const isAlreadyEnhanced = Boolean(currentPhoto && originalsMap[currentPhoto]);
  const isDraftAi = isAiEnhancePreset(draftPresetId);

  useEffect(() => {
    if (!isOpen || !originalSrc) return;
    let cancelled = false;

    const cacheKey = isDraftAi ? `${originalSrc}::${draftPresetId}` : '';

    // 1. Instant reuse if already rendered in AI cache
    if (cacheKey && aiCacheRef.current.has(cacheKey) && retryNonce === 0) {
      setIsRenderingPreview(false);
      setPreviewError(null);
      setPreviewResult(aiCacheRef.current.get(cacheKey) || null);
      return;
    }

    // 2. Instant reuse if photo in gallery is already processed with matching preset & params
    const matchesCurrentState =
      isAlreadyEnhanced &&
      draftPresetId === presetId &&
      (isDraftAi || paramsMatch(draftParams, params));

    if (matchesCurrentState && retryNonce === 0) {
      setIsRenderingPreview(false);
      setPreviewError(null);
      const engineGuess: EnhanceEngineType = isDraftAi ? 'ai' : 'local';
      const imgOrig = new window.Image();
      const imgOut = new window.Image();
      let origSize = { w: 0, h: 0 };
      let outSize = { w: 0, h: 0 };
      const syncSizes = () => {
        if (cancelled) return;
        const resolved: PreviewState = {
          enhancedUrl: currentPhoto,
          origW: origSize.w,
          origH: origSize.h,
          outW: outSize.w,
          outH: outSize.h,
          engine: engineGuess,
        };
        if (cacheKey) aiCacheRef.current.set(cacheKey, resolved);
        setPreviewResult(resolved);
      };
      imgOrig.onload = () => {
        origSize = { w: imgOrig.naturalWidth, h: imgOrig.naturalHeight };
        if (outSize.w > 0) syncSizes();
      };
      imgOut.onload = () => {
        outSize = { w: imgOut.naturalWidth, h: imgOut.naturalHeight };
        if (origSize.w > 0) syncSizes();
      };
      imgOrig.src = originalSrc;
      imgOut.src = currentPhoto;
      setPreviewResult({
        enhancedUrl: currentPhoto,
        origW: 0,
        origH: 0,
        outW: 0,
        outH: 0,
        engine: engineGuess,
      });
      return () => {
        cancelled = true;
      };
    }

    setIsRenderingPreview(true);
    setPreviewError(null);

    const delayMs = isDraftAi ? 60 : 120;
    const timer = window.setTimeout(async () => {
      try {
        const res = await enhanceOrRestoreImage(originalSrc, draftPresetId, draftParams);
        if (!cancelled) {
          const nextState: PreviewState = {
            enhancedUrl: res.enhancedDataUrl,
            origW: res.originalWidth,
            origH: res.originalHeight,
            outW: res.outputWidth,
            outH: res.outputHeight,
            engine: res.engine,
          };
          if (cacheKey) aiCacheRef.current.set(cacheKey, nextState);
          setPreviewResult(nextState);
          setRetryNonce(0);
        }
      } catch (err: any) {
        if (!cancelled) {
          setPreviewError(err?.message || 'Không thể xử lý phục chế ảnh để xem trước.');
          setPreviewResult(null);
        }
      } finally {
        if (!cancelled) setIsRenderingPreview(false);
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    originalSrc,
    currentPhoto,
    isAlreadyEnhanced,
    draftPresetId,
    draftParams,
    presetId,
    params,
    isDraftAi,
    retryNonce,
  ]);

  useEffect(() => {
    if (!isDraggingSplit) return;
    const handleMove = (clientX: number) => {
      const el = splitContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.max(5, Math.min(95, pct)));
    };
    const onMouseMove = (e: MouseEvent) => handleMove(e.clientX);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) handleMove(e.touches[0].clientX);
    };
    const onUp = () => setIsDraggingSplit(false);

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('touchmove', onTouchMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchend', onUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchend', onUp);
    };
  }, [isDraggingSplit]);

  if (!isOpen || photos.length === 0) return null;

  const updateSlider = (key: keyof EnhanceParams, value: number) => {
    setDraftPresetId('custom');
    setDraftParams((prev) => ({ ...prev, [key]: value }));
  };

  const transformOriginStyle =
    zoomFocus === 'top' ? '50% 22%' : zoomFocus === 'bottom' ? '50% 80%' : '50% 50%';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50/80">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">
                Phục Chế Ảnh Gốc & Làm Nét Trước Khi Ghép
              </h3>
              <p className="text-[11px] text-slate-500">
                Kéo thanh chia dọc để so sánh Trước (Ảnh gốc) và Sau (AI Phục Chế 2K hoặc Studio nhanh)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 cursor-pointer transition-colors"
            aria-label="Đóng cửa sổ phục chế ảnh"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Before / After Comparison Preview */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            {/* Thumbnail selector strip */}
            {photos.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
                {photos.map((p, idx) => {
                  const isEnhanced = Boolean(originalsMap[p]);
                  return (
                    <button
                      key={`enh-thumb-${idx}`}
                      type="button"
                      onClick={() => {
                        setSelectedIndex(idx);
                        setRetryNonce(0);
                      }}
                      className={`relative w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                        selectedIndex === idx
                          ? 'border-rose-600 ring-2 ring-rose-500/25'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                      title={`Xem ảnh #${idx + 1}`}
                    >
                      <img src={p} alt={`#${idx + 1}`} className="w-full h-full object-cover" />
                      <span className="absolute bottom-0 right-0 bg-black/70 text-white text-[9px] font-bold px-1 rounded-tl">
                        #{idx + 1}
                      </span>
                      {isEnhanced && (
                        <span className="absolute top-0 left-0 bg-emerald-600 text-white text-[8px] font-black px-1 rounded-br">
                          HD
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Detail Zoom Loupe Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px]">
              <div className="flex items-center gap-1.5">
                <ZoomIn className="w-3.5 h-3.5 text-rose-600" />
                <span className="font-bold text-slate-700">Soi chi tiết mắt/tóc:</span>
                <div className="inline-flex items-center bg-white p-0.5 rounded-lg border border-slate-200">
                  {([1, 2, 3] as const).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZoomScale(z)}
                      className={`px-2 py-0.5 rounded text-[10.5px] font-bold cursor-pointer transition-colors ${
                        zoomScale === z
                          ? 'bg-rose-600 text-white'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      {z}x
                    </button>
                  ))}
                </div>
              </div>

              {zoomScale > 1 && (
                <div className="flex items-center gap-1">
                  <span className="text-[10.5px] font-semibold text-slate-500">Vùng soi:</span>
                  {(
                    [
                      { id: 'top', label: 'Mặt / Trên' },
                      { id: 'center', label: 'Giữa' },
                      { id: 'bottom', label: 'Dưới' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setZoomFocus(f.id)}
                      className={`px-2 py-0.5 rounded text-[10.5px] font-bold border cursor-pointer transition-colors ${
                        zoomFocus === f.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Split Before/After Canvas */}
            <div
              ref={splitContainerRef}
              onMouseDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width > 0) {
                  setSplitPercent(
                    Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100))
                  );
                }
                setIsDraggingSplit(true);
              }}
              onTouchStart={(e) => {
                if (e.touches[0]) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  if (rect.width > 0) {
                    setSplitPercent(
                      Math.max(
                        5,
                        Math.min(95, ((e.touches[0].clientX - rect.left) / rect.width) * 100)
                      )
                    );
                  }
                  setIsDraggingSplit(true);
                }
              }}
              className="relative w-full aspect-4/3 sm:aspect-square max-h-[460px] rounded-xl overflow-hidden bg-slate-900 border border-slate-300 select-none cursor-ew-resize flex items-center justify-center"
            >
              {/* After layer (full right/underneath) */}
              <img
                src={previewResult?.enhancedUrl || currentPhoto}
                alt="Sau khi phục chế"
                draggable={false}
                style={{
                  transform: `scale(${zoomScale})`,
                  transformOrigin: transformOriginStyle,
                }}
                className="w-full h-full object-contain pointer-events-none transition-transform duration-150"
              />

              {/* Before layer (clipped to left splitPercent%) */}
              <div
                style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                className="absolute inset-0 pointer-events-none"
              >
                <img
                  src={originalSrc}
                  alt="Ảnh gốc"
                  draggable={false}
                  style={{
                    transform: `scale(${zoomScale})`,
                    transformOrigin: transformOriginStyle,
                  }}
                  className="w-full h-full object-contain transition-transform duration-150"
                />
              </div>

              {/* Split divider line & handle */}
              <div
                style={{ left: `${splitPercent}%` }}
                className="absolute inset-y-0 -translate-x-1/2 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)] pointer-events-none"
              >
                <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-8 rounded-full bg-white text-slate-900 shadow-lg border border-slate-300 flex items-center justify-center">
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </div>
              </div>

              {/* Labels */}
              <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 text-white text-[10px] font-bold pointer-events-none">
                TRƯỚC (Ảnh gốc
                {previewResult && previewResult.origW > 0
                  ? ` • ${previewResult.origW}×${previewResult.origH}`
                  : ''}
                )
              </div>
              <div className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-emerald-600/95 text-white text-[10px] font-bold pointer-events-none flex items-center gap-1">
                <Sparkles className="w-2.5 h-2.5" />
                <span>
                  SAU (
                  {previewResult?.engine === 'ai' || isDraftAi
                    ? draftPresetId === 'ai_restore_pro'
                      ? 'AI Phục Chế 2K'
                      : 'AI Phục Chế HD'
                    : 'Nét Studio'}
                  {previewResult && previewResult.outW > 0
                    ? ` • ${previewResult.outW}×${previewResult.outH}`
                    : ''}
                  )
                </span>
              </div>

              {isRenderingPreview && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-slate-950/90 text-white text-[11px] font-bold flex items-center gap-2 shadow-lg pointer-events-none whitespace-nowrap">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-rose-400" />
                  <span>
                    {isDraftAi
                      ? 'AI đang phục chế chi tiết mắt, tóc, da sắc nét...'
                      : 'Đang làm nét Studio...'}
                  </span>
                </div>
              )}
            </div>

            {previewError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold flex-1">{previewError}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setRetryNonce((n) => n + 1)}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Thử lại
                  </button>
                  {isDraftAi && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftPresetId('studio_beauty');
                        setDraftParams(getPresetParams('studio_beauty'));
                        setRetryNonce(0);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold cursor-pointer"
                    >
                      Dùng Studio tại máy
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right: Preset & Fine-tune Sliders */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-3">
            <div className="space-y-3">
              {/* Presets */}
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-rose-600" />
                  <span>Chọn công nghệ phục chế & làm nét</span>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {ENHANCE_PRESETS.map((p) => {
                    const active = draftPresetId === p.id;
                    const isAi = p.engine === 'ai';
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setDraftPresetId(p.id);
                          setDraftParams(getPresetParams(p.id));
                          setRetryNonce(0);
                        }}
                        className={`text-left px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? isAi
                              ? 'bg-rose-50 border-rose-500 ring-1 ring-rose-500/25'
                              : 'bg-indigo-50/70 border-indigo-500 ring-1 ring-indigo-500/20'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                            {isAi ? (
                              <Wand2 className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            ) : (
                              <Cpu className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            )}
                            <span>{p.label}</span>
                          </span>
                          {p.badge && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                                p.id === 'ai_restore_pro'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {p.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-slate-500 mt-0.5 leading-snug">
                          {p.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Contextual Detail Panel: AI Info vs Local Sliders */}
              {isDraftAi ? (
                <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200/80 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-rose-900 text-[11.5px] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-rose-600" />
                      <span>AI Phục Chế Ảnh Gốc Chuẩn Studio</span>
                    </span>
                    <button
                      type="button"
                      disabled={isRenderingPreview}
                      onClick={() => {
                        aiCacheRef.current.delete(`${originalSrc}::${draftPresetId}`);
                        setRetryNonce((n) => n + 1);
                      }}
                      className="text-[10.5px] font-bold text-rose-700 hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      Chạy phục chế lại
                    </button>
                  </div>
                  <ul className="text-[11px] text-slate-700 space-y-1 leading-snug">
                    <li>• Tái tạo chi tiết thật (ánh mắt, hàng mi, sợi tóc, nếp vải) từ ảnh gốc mờ hoặc vỡ hạt.</li>
                    <li>• Giữ nguyên 100% khuôn mặt, biểu cảm, góc chụp và bố cục để ghép khung chuẩn xác.</li>
                    <li>• Tự cân bằng ánh sáng, khử sương mờ và giữ làn da tự nhiên không bị bệt.</li>
                  </ul>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700 text-[11px]">
                      Tinh chỉnh chi tiết tại máy (Tức thì)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftPresetId('studio_beauty');
                        setDraftParams(getPresetParams('studio_beauty'));
                      }}
                      className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                    >
                      Mặc định Studio
                    </button>
                  </div>

                  {[
                    { key: 'sharpen' as const, label: 'Độ sắc nét (mắt, tóc, viền)', max: 100 },
                    { key: 'clarity' as const, label: 'Độ trong & Xóa sương mù 3D', max: 100 },
                    { key: 'autoTone' as const, label: 'Cân bằng sáng & Vùng tối', max: 100 },
                    { key: 'vibrance' as const, label: 'Độ tươi màu tự nhiên', max: 100 },
                    { key: 'smoothSkin' as const, label: 'Mịn da & Giảm nhiễu hạt', max: 100 },
                  ].map((s) => (
                    <div key={s.key} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-700">{s.label}</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {draftParams[s.key]}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={s.max}
                        value={draftParams[s.key]}
                        onChange={(e) => updateSlider(s.key, Number(e.target.value))}
                        className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                      />
                    </div>
                  ))}

                  <div className="pt-1 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-200/80">
                    <span className="text-[11px] font-semibold text-slate-700">
                      Phân giải đầu ra:
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {[
                        { val: 0, label: 'Gốc' },
                        { val: 1600, label: '1600px' },
                        { val: 1800, label: '1800px' },
                        { val: 2048, label: '2K' },
                      ].map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() => updateSlider('upscaleMinLongSide', opt.val)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                            draftParams.upscaleMinLongSide === opt.val
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Actions */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="flex items-center gap-2">
                {isAlreadyEnhanced && (
                  <button
                    type="button"
                    onClick={() => onRevertSingle(selectedIndex)}
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Gốc #{selectedIndex + 1}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!previewResult?.enhancedUrl || isRenderingPreview}
                  onClick={() => {
                    if (!previewResult?.enhancedUrl) return;
                    onApplySingle(
                      selectedIndex,
                      previewResult.enhancedUrl,
                      originalSrc,
                      draftPresetId,
                      draftParams
                    );
                    onClose();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Áp dụng ảnh #{selectedIndex + 1}</span>
                </button>
              </div>

              <button
                type="button"
                disabled={isBusyBatch || isRenderingPreview}
                onClick={async () => {
                  await onApplyAll(draftPresetId, draftParams);
                  onClose();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-black shadow-sm cursor-pointer transition-colors"
              >
                {isBusyBatch ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      {batchProgressLabel || `Đang phục chế toàn bộ ${photos.length} ảnh...`}
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {isDraftAi
                        ? `AI Phục Chế TẤT CẢ ${photos.length} ảnh trước khi ghép`
                        : `Làm nét Studio TẤT CẢ ${photos.length} ảnh trước khi ghép`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
