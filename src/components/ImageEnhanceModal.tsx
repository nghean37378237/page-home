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
  ShieldCheck,
} from 'lucide-react';
import {
  ENHANCE_PRESETS,
  EnhanceParams,
  EnhancePresetId,
  enhanceImageSource,
  getPresetParams,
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
}

const paramsMatch = (a: EnhanceParams, b: EnhanceParams) =>
  a.sharpen === b.sharpen &&
  a.deblur === b.deblur &&
  a.clarity === b.clarity &&
  a.vibrance === b.vibrance &&
  a.autoTone === b.autoTone &&
  a.smoothSkin === b.smoothSkin &&
  a.naturalColor === b.naturalColor &&
  a.warmth === b.warmth &&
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

  const splitContainerRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!isOpen || !originalSrc) return;
    let cancelled = false;

    const matchesCurrentState =
      isAlreadyEnhanced && draftPresetId === presetId && paramsMatch(draftParams, params);

    if (matchesCurrentState) {
      setIsRenderingPreview(false);
      setPreviewError(null);
      const imgOrig = new window.Image();
      const imgOut = new window.Image();
      let origSize = { w: 0, h: 0 };
      let outSize = { w: 0, h: 0 };
      const syncSizes = () => {
        if (cancelled) return;
        setPreviewResult({
          enhancedUrl: currentPhoto,
          origW: origSize.w,
          origH: origSize.h,
          outW: outSize.w,
          outH: outSize.h,
        });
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
      });
      return () => {
        cancelled = true;
      };
    }

    setIsRenderingPreview(true);
    setPreviewError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await enhanceImageSource(originalSrc, draftParams);
        if (!cancelled) {
          setPreviewResult({
            enhancedUrl: res.enhancedDataUrl,
            origW: res.originalWidth,
            origH: res.originalHeight,
            outW: res.outputWidth,
            outH: res.outputHeight,
          });
        }
      } catch (err: any) {
        if (!cancelled) {
          setPreviewError(err?.message || 'Không thể xử lý làm nét ảnh này để xem trước.');
        }
      } finally {
        if (!cancelled) setIsRenderingPreview(false);
      }
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, originalSrc, currentPhoto, isAlreadyEnhanced, draftPresetId, draftParams, presetId, params]);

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
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <span>Chỉnh Màu Đẹp Tự Nhiên & Làm Nét HD Trước Khi Ghép</span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                  <ShieldCheck className="w-3 h-3" />
                  Giữ nguyên 100% ảnh gốc
                </span>
              </h3>
              <p className="text-[11px] text-slate-500">
                Khử ám xám/xanh, cân màu da hồng ấm trong trẻo, tăng độ nét quang học HD — tuyệt đối không vẽ lại hay thay đổi khuôn mặt & chi tiết ảnh
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 cursor-pointer transition-colors"
            aria-label="Đóng cửa sổ làm nét ảnh"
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
                      onClick={() => setSelectedIndex(idx)}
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
                alt="Sau khi làm nét"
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
                  SAU (Màu Tự Nhiên & Nét HD
                  {previewResult && previewResult.outW > 0
                    ? ` • ${previewResult.outW}×${previewResult.outH}`
                    : ''}
                  )
                </span>
              </div>

              {isRenderingPreview && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-slate-950/90 text-white text-[11px] font-bold flex items-center gap-2 shadow-lg pointer-events-none whitespace-nowrap">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-rose-400" />
                  <span>Đang tối ưu độ nét quang học...</span>
                </div>
              )}
            </div>

            {previewError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                {previewError}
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
                  <span>Chọn chế độ làm nét & đẹp ảnh gốc</span>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {ENHANCE_PRESETS.map((p) => {
                    const active = draftPresetId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setDraftPresetId(p.id);
                          setDraftParams(getPresetParams(p.id));
                        }}
                        className={`text-left px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-rose-50 border-rose-500 ring-1 ring-rose-500/25'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-extrabold text-slate-900">
                            {p.label}
                          </span>
                          {p.badge && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                                p.id === 'natural_pro'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-slate-900 text-white'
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

              {/* Fine-tune Sliders */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 text-[11px]">
                    Tinh chỉnh trực tiếp (Tức thì)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftPresetId('natural_pro');
                      setDraftParams(getPresetParams('natural_pro'));
                    }}
                    className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                  >
                    Mặc định Màu Tự Nhiên
                  </button>
                </div>

                {[
                  {
                    key: 'naturalColor' as const,
                    label: 'Màu đẹp tự nhiên (Khử ám + Da hồng ấm)',
                    min: 0,
                    max: 100,
                    unit: '%',
                  },
                  {
                    key: 'warmth' as const,
                    label: 'Tông ấm ánh nắng / Mát trong',
                    min: -50,
                    max: 50,
                    unit: '',
                  },
                  {
                    key: 'sharpen' as const,
                    label: 'Độ sắc nét (mắt, tóc, viền)',
                    min: 0,
                    max: 100,
                    unit: '%',
                  },
                  {
                    key: 'deblur' as const,
                    label: 'Khử mờ quang học (Deconvolution)',
                    min: 0,
                    max: 100,
                    unit: '%',
                  },
                  {
                    key: 'clarity' as const,
                    label: 'Độ trong & Khử sương mờ',
                    min: 0,
                    max: 100,
                    unit: '%',
                  },
                  {
                    key: 'autoTone' as const,
                    label: 'Cân bằng sáng & Mở vùng tối',
                    min: 0,
                    max: 100,
                    unit: '%',
                  },
                  {
                    key: 'vibrance' as const,
                    label: 'Độ tươi màu nền & trang phục',
                    min: 0,
                    max: 100,
                    unit: '%',
                  },
                  {
                    key: 'smoothSkin' as const,
                    label: 'Mịn da & Sạch nhiễu hạt',
                    min: 0,
                    max: 100,
                    unit: '%',
                  },
                ].map((s) => {
                  const val = draftParams[s.key];
                  const displayVal =
                    s.key === 'warmth'
                      ? val > 0
                        ? `+${val} Ấm`
                        : val < 0
                          ? `${val} Mát`
                          : '0 Cân bằng'
                      : `${val}${s.unit}`;
                  return (
                    <div key={s.key} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-700">{s.label}</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {displayVal}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={s.min}
                        max={s.max}
                        value={val}
                        onChange={(e) => updateSlider(s.key, Number(e.target.value))}
                        className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-rose-600"
                      />
                    </div>
                  );
                })}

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
            </div>
          </div>
        </div>

        {/* Sticky Footer Actions (Always visible without scrolling) */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            {isAlreadyEnhanced && (
              <button
                type="button"
                onClick={() => onRevertSingle(selectedIndex)}
                className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Khôi phục gốc #{selectedIndex + 1}</span>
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
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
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
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-black shadow-sm cursor-pointer transition-colors"
          >
            {isBusyBatch ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>
                  {batchProgressLabel || `Đang chỉnh màu & nét toàn bộ ${photos.length} ảnh...`}
                </span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Chỉnh Màu Tự Nhiên & Nét TẤT CẢ {photos.length} ảnh trước khi ghép</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
