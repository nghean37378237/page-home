import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Film,
  Sparkles,
  Download,
  Copy,
  Upload,
  Check,
  RefreshCw,
  Trash2,
  FlipHorizontal2,
  RotateCcw,
  Layers,
  Type,
  Wand2,
  Search,
  FolderPlus,
  Image as ImageIcon,
} from 'lucide-react';
import {
  MOVIE_POSTER_PRESETS,
  MOVIE_POSTER_ASPECT_RATIOS,
  MoviePosterAspectRatio,
  MoviePosterStyleId,
  MoviePosterTextState,
  PosterLayerState,
  PosterSlotKey,
  buildPosterAiArtPrompt,
  createDefaultLayerState,
  getMoviePosterPreset,
  parseCastNamesInput,
  resolvePosterDimensions,
} from '../utils/moviePosterPresets';
import { renderMoviePosterToCanvas } from '../utils/moviePosterCanvas';
import {
  SaveImageConfirmModal,
  PendingFallbackSaveData,
} from './SaveImageConfirmModal';
import {
  pickImageSaveTarget,
  writeBlobToPickedHandle,
  canvasToImageBlob,
  sanitizeImageFileName,
} from '../utils/saveImageWithPicker';

interface PosterCandidatePhoto {
  url: string;
  alt: string;
  source?: string;
}

interface MoviePosterStudioPanelProps {
  sharedPoolPhotos?: string[];
  defaultWatermarkText?: string;
  onAddPosterToPool?: (posterDataUrl: string, title: string) => void;
}

export function MoviePosterStudioPanel({
  sharedPoolPhotos = [],
  defaultWatermarkText = '© CELEB24H.COM',
  onAddPosterToPool,
}: MoviePosterStudioPanelProps) {
  const [styleId, setStyleId] = useState<MoviePosterStyleId>('action_thriller');
  const [aspectRatio, setAspectRatio] = useState<MoviePosterAspectRatio>('2:3');
  const preset = useMemo(() => getMoviePosterPreset(styleId), [styleId]);

  const [textState, setTextState] = useState<MoviePosterTextState>(() => ({
    ...MOVIE_POSTER_PRESETS[0].defaults,
  }));
  const [castInputText, setCastInputText] = useState<string>(
    MOVIE_POSTER_PRESETS[0].defaults.castNames.join(', ')
  );

  const [layers, setLayers] = useState<Partial<Record<PosterSlotKey, PosterLayerState>>>({});
  const [activeSlotKey, setActiveSlotKey] = useState<PosterSlotKey>('hero');
  const [fxIntensity, setFxIntensity] = useState<number>(88);
  const [showWatermark, setShowWatermark] = useState<boolean>(false);
  const [watermarkText, setWatermarkText] = useState<string>(defaultWatermarkText);
  const [useRefMoodBackdrop, setUseRefMoodBackdrop] = useState<boolean>(true);

  // Free-tier AI Poster Director + Pinterest/Web Photo Search
  const [movieIdea, setMovieIdea] = useState<string>('');
  const [aiLanguage, setAiLanguage] = useState<'en' | 'vi'>('en');
  const [isDirecting, setIsDirecting] = useState<boolean>(false);
  const [aiArtPrompt, setAiArtPrompt] = useState<string>(() =>
    buildPosterAiArtPrompt({
      styleId: 'action_thriller',
      text: MOVIE_POSTER_PRESETS[0].defaults,
    })
  );
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [searchedImages, setSearchedImages] = useState<PosterCandidatePhoto[]>([]);
  const [manualSearchQuery, setManualSearchQuery] = useState<string>('');
  const [isSearchingPhotos, setIsSearchingPhotos] = useState<boolean>(false);

  // Canvas & Export UI state
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isRenderingPreview, setIsRenderingPreview] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingSaveDialog, setPendingSaveDialog] = useState<PendingFallbackSaveData | null>(null);
  const [fontsLoadedTick, setFontsLoadedTick] = useState<number>(0);

  // Drag-to-pan directly on poster canvas for the currently active layer
  const dragRef = useRef<{
    startX: number;
    startY: number;
    initOffsetX: number;
    initOffsetY: number;
  } | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4200);
  }, []);

  // Re-render once Google cinema display fonts finish loading
  useEffect(() => {
    let active = true;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (active) setFontsLoadedTick((t) => t + 1);
      });
    }
    return () => {
      active = false;
    };
  }, []);

  // Ensure activeSlotKey always exists in the current style's slots
  useEffect(() => {
    const valid = preset.slots.some((s) => s.key === activeSlotKey);
    if (!valid && preset.slots.length > 0) {
      setActiveSlotKey('hero');
    }
  }, [preset, activeSlotKey]);

  // Keep synchronized art prompt up to date when text/style changes (unless overridden by AI director)
  const syncLivePrompt = useCallback(
    (nextStyle: MoviePosterStyleId, nextText: MoviePosterTextState) => {
      setAiArtPrompt(buildPosterAiArtPrompt({ styleId: nextStyle, text: nextText }));
    },
    []
  );

  // Switch between the 4 Hollywood reference styles
  const handleSelectStyle = (nextStyleId: MoviePosterStyleId, loadSampleText = true) => {
    const nextPreset = getMoviePosterPreset(nextStyleId);
    setStyleId(nextStyleId);
    if (loadSampleText) {
      const nextText = { ...nextPreset.defaults };
      setTextState(nextText);
      setCastInputText(nextText.castNames.join(', '));
      syncLivePrompt(nextStyleId, nextText);
    } else {
      syncLivePrompt(nextStyleId, textState);
    }
  };

  // Render interactive preview canvas whenever inputs change
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    setIsRenderingPreview(true);

    const timer = window.setTimeout(async () => {
      if (cancelled || !previewCanvasRef.current) return;
      try {
        await renderMoviePosterToCanvas(previewCanvasRef.current, {
          styleId,
          aspectRatio,
          layers,
          text: textState,
          showWatermark,
          watermarkText,
          fxIntensity,
          useReferenceFallback: useRefMoodBackdrop,
          renderScale: 0.55,
        });
      } finally {
        if (!cancelled) setIsRenderingPreview(false);
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    styleId,
    aspectRatio,
    layers,
    textState,
    showWatermark,
    watermarkText,
    fxIntensity,
    useRefMoodBackdrop,
    fontsLoadedTick,
  ]);

  const activeLayer: PosterLayerState =
    layers[activeSlotKey] || createDefaultLayerState('');

  const updateActiveLayer = (patch: Partial<PosterLayerState>) => {
    setLayers((prev) => ({
      ...prev,
      [activeSlotKey]: {
        ...(prev[activeSlotKey] || createDefaultLayerState('')),
        ...patch,
      },
    }));
  };

  const assignPhotoToSlot = (slotKey: PosterSlotKey, url: string) => {
    setLayers((prev) => ({
      ...prev,
      [slotKey]: {
        ...(prev[slotKey] || createDefaultLayerState(url)),
        imageUrl: url,
      },
    }));
  };

  // Auto-populate poster slots cleanly from a list of photos
  const autoFillSlotsFromPhotos = useCallback(
    (photoUrls: string[], overwriteExisting = false) => {
      if (photoUrls.length === 0) return;
      const priorityOrder: PosterSlotKey[] = [
        'hero',
        'leftLead',
        'rightLead',
        'backdrop',
        'sideUpper',
        'sideLower',
        'bottomScene',
      ];
      const availableKeys = priorityOrder.filter((k) =>
        preset.slots.some((s) => s.key === k)
      );

      setLayers((prev) => {
        const next = { ...prev };
        let urlCursor = 0;
        for (const key of availableKeys) {
          if (urlCursor >= photoUrls.length) break;
          if (!overwriteExisting && next[key]?.imageUrl) continue;
          const url = photoUrls[urlCursor++];
          next[key] = {
            ...(next[key] || createDefaultLayerState(url)),
            imageUrl: url,
          };
        }
        return next;
      });
    },
    [preset.slots]
  );

  // Upload local photo(s) into active slot or auto-fill multiple slots
  const handleUploadPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const loadedUrls: string[] = [];
    let done = 0;
    const total = files.length;

    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = String(ev.target?.result || '');
        if (dataUrl) loadedUrls.push(dataUrl);
        done++;
        if (done === total && loadedUrls.length > 0) {
          if (loadedUrls.length === 1) {
            assignPhotoToSlot(activeSlotKey, loadedUrls[0]);
            showToast('success', 'Đã đặt ảnh tự nhiên vào lớp đang chọn.');
          } else {
            autoFillSlotsFromPhotos(loadedUrls, true);
            showToast('success', `Đã tự xếp ${loadedUrls.length} ảnh vào các lớp poster.`);
          }
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  // Free-tier AI Poster Director (gemini-4-hydrogen + Pinterest/Web cast & scene photo search)
  const handleRunAiDirector = async () => {
    const cleanIdea = movieIdea.trim();
    if (cleanIdea.length < 2) {
      showToast('error', 'Hãy nhập tên phim hoặc ý tưởng poster trước (VD: John Wick 5, Avatar 3...).');
      return;
    }

    setIsDirecting(true);
    setNotice(null);
    try {
      const res = await fetch('/api/movie-poster-director', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          movieIdea: cleanIdea,
          styleId,
          language: aiLanguage,
          fetchImages: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.director) {
        throw new Error(data?.error || 'Không thể tạo kịch bản poster lúc này.');
      }

      const dir = data.director;
      const nextText: MoviePosterTextState = {
        topTagline: dir.topTagline || '',
        topAccentWord: dir.topAccentWord || '',
        titleTop: dir.titleTop || '',
        titleMain: dir.titleMain || cleanIdea.toUpperCase(),
        sequelNumber: dir.sequelNumber || '',
        subtitleLine: dir.subtitleLine || '',
        castNames: Array.isArray(dir.castNames) ? dir.castNames : [],
        bottomTagline: dir.bottomTagline || '',
        releaseLine: dir.releaseLine || '',
        networkLine: dir.networkLine || '',
      };

      setTextState(nextText);
      setCastInputText(nextText.castNames.join(', '));
      setAiArtPrompt(dir.aiArtPrompt || buildPosterAiArtPrompt({ styleId, text: nextText }));

      const foundImgs: PosterCandidatePhoto[] = Array.isArray(data.images) ? data.images : [];
      if (foundImgs.length > 0) {
        setSearchedImages(foundImgs);
        autoFillSlotsFromPhotos(
          foundImgs.map((x) => x.url),
          false
        );
      }

      showToast(
        'success',
        foundImgs.length > 0
          ? `Đã soạn trọn bộ chữ poster "${nextText.titleMain}" & tìm được ${foundImgs.length} ảnh diễn viên/bối cảnh!`
          : `Đã soạn trọn bộ chữ poster "${nextText.titleMain}" chuẩn phong cách ${preset.shortName}!`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Lỗi kết nối AI đạo diễn poster.');
    } finally {
      setIsDirecting(false);
    }
  };

  // Manual Pinterest/Web image search for specific actors or backdrops
  const handleManualPhotoSearch = async () => {
    const q = manualSearchQuery.trim() || movieIdea.trim() || textState.titleMain;
    if (!q) return;
    setIsSearchingPhotos(true);
    try {
      const res = await fetch('/api/wp-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search_external_images',
          query: q,
          explicitQuery: q,
          title: q,
          limit: 12,
          forceExternalSearch: true,
        }),
      });
      const data = await res.json();
      const items: PosterCandidatePhoto[] = Array.isArray(data?.images)
        ? data.images
            .filter((img: any) => img?.url)
            .map((img: any) => ({
              url: String(img.url),
              alt: String(img.alt || q),
              source: img.source ? String(img.source) : undefined,
            }))
        : [];
      setSearchedImages(items);
      if (items.length === 0) {
        showToast('error', `Không tìm thấy ảnh mới cho "${q}". Hãy thử từ khóa tiếng Anh (VD: Eddie Redmayne portrait).`);
      } else {
        showToast('success', `Tìm thấy ${items.length} ảnh cho "${q}" — bấm vào ảnh để gắn vào lớp đang chọn.`);
      }
    } catch {
      showToast('error', 'Không thể tìm ảnh lúc này. Bạn có thể tải ảnh từ máy lên.');
    } finally {
      setIsSearchingPhotos(false);
    }
  };

  // Render full 2K offscreen canvas for Export / Copy / Push to B9 Pool
  const renderFullResolutionPosterCanvas = async (): Promise<HTMLCanvasElement> => {
    const outCanvas = document.createElement('canvas');
    await renderMoviePosterToCanvas(outCanvas, {
      styleId,
      aspectRatio,
      layers,
      text: textState,
      showWatermark,
      watermarkText,
      fxIntensity,
      useReferenceFallback: useRefMoodBackdrop,
      renderScale: 1,
    });
    return outCanvas;
  };

  const handleDownloadPoster = async (format: 'png' | 'jpeg' = 'png') => {
    setIsExporting(true);
    try {
      const rawBaseName = `Poster_${textState.titleMain || preset.shortName}_${aspectRatio.replace(':', 'x')}`;
      const filename = sanitizeImageFileName(rawBaseName, format);

      const picked = await pickImageSaveTarget(rawBaseName, format);
      if (picked.status === 'cancelled') return;

      const outCanvas = await renderFullResolutionPosterCanvas();
      const blob = await canvasToImageBlob(outCanvas, format, format === 'jpeg' ? 0.95 : undefined);

      if (picked.status === 'picked') {
        await writeBlobToPickedHandle(picked.handle, blob);
        showToast('success', `Đã lưu Poster 2K "${picked.handle.name || filename}" thành công!`);
      } else {
        setPendingSaveDialog({
          blob,
          suggestedName: filename,
          format,
        });
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Không thể xuất file poster.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyPosterToClipboard = async () => {
    setIsExporting(true);
    try {
      const outCanvas = await renderFullResolutionPosterCanvas();
      const blob = await canvasToImageBlob(outCanvas, 'png');
      if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast('success', 'Đã copy Poster 2K vào Clipboard — có thể Ctrl+V dán thẳng lên Facebook!');
      } else {
        showToast('error', 'Trình duyệt không hỗ trợ copy ảnh trực tiếp, hãy bấm nút Tải Poster 2K.');
      }
    } catch {
      showToast('error', 'Không thể copy ảnh vào Clipboard, hãy dùng nút Tải Poster 2K.');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePushPosterToB9Pool = async () => {
    if (!onAddPosterToPool) return;
    setIsExporting(true);
    try {
      const outCanvas = await renderFullResolutionPosterCanvas();
      const dataUrl = outCanvas.toDataURL('image/jpeg', 0.94);
      onAddPosterToPool(dataUrl, textState.titleMain || preset.shortName);
      showToast('success', 'Đã đưa Poster 2K vào Kho Ảnh B9!');
    } catch {
      showToast('error', 'Không thể chuyển poster sang Kho Ảnh B9.');
    } finally {
      setIsExporting(false);
    }
  };

  // Interactive pointer drag on canvas to reposition the active layer smoothly
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeLayer.imageUrl) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initOffsetX: activeLayer.offsetX,
      initOffsetY: activeLayer.offsetY,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || !previewCanvasRef.current) return;
    const rect = previewCanvasRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxPct = ((e.clientX - dragRef.current.startX) / rect.width) * 140;
    const dyPct = ((e.clientY - dragRef.current.startY) / rect.height) * 140;
    updateActiveLayer({
      offsetX: Math.max(-80, Math.min(80, Math.round(dragRef.current.initOffsetX + dxPct))),
      offsetY: Math.max(-80, Math.min(80, Math.round(dragRef.current.initOffsetY + dyPct))),
    });
  };

  const handleCanvasPointerUp = () => {
    dragRef.current = null;
  };

  const activeDim = resolvePosterDimensions(aspectRatio);
  const populatedSlotCount = preset.slots.filter((s) => Boolean(layers[s.key]?.imageUrl)).length;

  return (
    <div className="space-y-5" data-testid="movie-poster-studio">
      {notice && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs font-semibold ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer text-xs font-bold"
          >
            Đóng
          </button>
        </div>
      )}

      {/* SECTION 1: 4 REFERENCE HOLLYWOOD POSTER STYLE CARDS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              1. Chọn Phong Cách Poster Phim Điện Ảnh (4 Mẫu Hollywood)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Bấm chọn mẫu để áp dụng bố cục dàn nhân vật hòa sương, ánh sáng điện ảnh và kiểu chữ rạp chiếu phim tương ứng.
            </p>
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            <span>{activeDim.width}×{activeDim.height}px</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{populatedSlotCount}/{preset.slots.length} lớp ảnh đã gắn</span>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {MOVIE_POSTER_PRESETS.map((item) => {
            const isSelected = item.id === styleId;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`poster-style-card-${item.id}`}
                onClick={() => handleSelectStyle(item.id, true)}
                className={`group text-left rounded-xl border transition-all overflow-hidden cursor-pointer flex flex-col ${
                  isSelected
                    ? 'border-slate-900 ring-2 ring-slate-900/15 bg-slate-950 text-white'
                    : 'border-slate-200 hover:border-slate-400 bg-white text-slate-900'
                }`}
              >
                <div className="relative aspect-[2/3] w-full bg-slate-900 overflow-hidden">
                  <img
                    src={item.referenceImage}
                    alt={item.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
                  <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-white truncate">
                      {item.shortName}
                    </span>
                    {isSelected && (
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-white text-slate-950 shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </div>
                <div className="p-2.5 space-y-0.5">
                  <div
                    className={`text-xs font-bold leading-snug ${
                      isSelected ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    {item.name}
                  </div>
                  <div
                    className={`text-[11px] leading-snug line-clamp-2 ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {item.description}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 2: FREE AI POSTER DIRECTOR BAR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              2. AI Soạn Kịch Bản Poster & Tự Tìm Ảnh Diễn Viên (Miễn Phí)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Nhập tên phim hoặc phần tiếp theo (VD: John Wick 5, Game of Thrones 9, Alita 2...) — AI sẽ tự viết tiêu đề, khẩu hiệu, dàn diễn viên và tìm ảnh từ Pinterest/Web.
            </p>
          </div>
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setAiLanguage('en')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                aiLanguage === 'en' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              English (Hollywood)
            </button>
            <button
              type="button"
              onClick={() => setAiLanguage('vi')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                aiLanguage === 'vi' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Tiếng Việt
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            data-testid="poster-movie-idea-input"
            value={movieIdea}
            onChange={(e) => setMovieIdea(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleRunAiDirector();
              }
            }}
            placeholder="Nhập tên phim hoặc ý tưởng poster (VD: The Day of the Jackal Season 2, John Wick 5, Avatar 4...)"
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/20 focus:border-slate-900"
          />
          <button
            type="button"
            data-testid="btn-poster-ai-direct"
            disabled={isDirecting}
            onClick={() => void handleRunAiDirector()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {isDirecting ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Đang soạn & tìm ảnh...</span>
              </>
            ) : (
              <>
                <Wand2 className="w-3.5 h-3.5" />
                <span>AI Soạn Poster & Tìm Ảnh</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* SECTION 3: 2-COLUMN WORKSPACE — LIVE 2K POSTER PREVIEW (LEFT) + LAYERS & TYPOGRAPHY (RIGHT) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: STICKY LIVE POSTER CANVAS & EXPORT */}
        <div className="lg:col-span-5 lg:sticky lg:top-4 bg-white rounded-2xl border border-slate-200 p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              {MOVIE_POSTER_ASPECT_RATIOS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setAspectRatio(r.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    aspectRatio === r.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r.id}
                </button>
              ))}
            </div>

            <div className="text-xs text-slate-500">
              {isRenderingPreview ? 'Đang dựng...' : 'Kéo trên ảnh để dịch lớp đang chọn'}
            </div>
          </div>

          <div className="relative w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
            <canvas
              ref={previewCanvasRef}
              data-testid="movie-poster-canvas"
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              className={`w-full h-auto max-h-[680px] object-contain block select-none ${
                activeLayer.imageUrl ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
              }`}
            />
          </div>

          {/* FX & Watermark Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
            <label className="flex items-center gap-2 flex-1 min-w-[160px] text-slate-700 font-medium">
              <span className="whitespace-nowrap">Ánh sáng & VFX:</span>
              <input
                type="range"
                min={0}
                max={100}
                value={fxIntensity}
                onChange={(e) => setFxIntensity(Number(e.target.value))}
                className="flex-1 accent-slate-900 cursor-pointer"
              />
              <span className="w-8 text-right tabular-nums text-slate-500">{fxIntensity}%</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showWatermark}
                onChange={(e) => setShowWatermark(e.target.checked)}
                className="rounded border-slate-300 accent-slate-900"
              />
              <span>Logo góc</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useRefMoodBackdrop}
                onChange={(e) => setUseRefMoodBackdrop(e.target.checked)}
                className="rounded border-slate-300 accent-slate-900"
              />
              <span>Nền mẫu mờ</span>
            </label>
          </div>

          {showWatermark && (
            <input
              type="text"
              value={watermarkText}
              onChange={(e) => setWatermarkText(e.target.value)}
              placeholder="© CELEB24H.COM"
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800"
            />
          )}

          {/* Export Primary Actions */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              data-testid="btn-download-movie-poster"
              disabled={isExporting}
              onClick={() => void handleDownloadPoster('png')}
              className="col-span-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>
                {isExporting
                  ? 'Đang xuất Poster 2K...'
                  : `Tải Poster 2K PNG (${activeDim.width}×${activeDim.height})`}
              </span>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleCopyPosterToClipboard()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Ảnh</span>
            </button>

            {onAddPosterToPool ? (
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handlePushPosterToB9Pool()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Đưa Vào Kho B9</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleDownloadPoster('jpeg')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tải JPG Nhẹ</span>
              </button>
            )}
          </div>
        </div>

        {/* RIGHT: LAYERS + SEARCHED PHOTOS + TYPOGRAPHY + AI PROMPT */}
        <div className="lg:col-span-7 space-y-5">
          {/* PANEL A: FLOATING-HEAD CHARACTER & BACKDROP LAYERS */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-slate-700" />
                <h4 className="text-sm font-bold text-slate-900">
                  3. Gắn Ảnh Nhân Vật & Bối Cảnh (Hòa Sương Tự Động)
                </h4>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Tải Ảnh Máy</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={handleUploadPhotos}
                    className="hidden"
                  />
                </label>

                {sharedPoolPhotos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      autoFillSlotsFromPhotos(sharedPoolPhotos, true);
                      showToast('success', 'Đã lấy ảnh từ Kho B9 ghép tự động vào Poster!');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Điền từ Kho B9 ({sharedPoolPhotos.length})</span>
                  </button>
                )}

                {populatedSlotCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setLayers({})}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa ảnh</span>
                  </button>
                )}
              </div>
            </div>

            {/* Layer Selector Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {preset.slots.map((slot) => {
                const layer = layers[slot.key];
                const isSelected = activeSlotKey === slot.key;
                return (
                  <button
                    key={slot.key}
                    type="button"
                    onClick={() => setActiveSlotKey(slot.key)}
                    className={`flex items-center gap-2 p-2 rounded-xl border text-left cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 hover:border-slate-400 bg-slate-50/70 text-slate-800'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-200 shrink-0 flex items-center justify-center">
                      {layer?.imageUrl ? (
                        <img
                          src={layer.imageUrl}
                          alt={slot.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className={`w-4 h-4 ${isSelected ? 'text-slate-400' : 'text-slate-400'}`} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold truncate">{slot.label}</div>
                      <div
                        className={`text-[10px] truncate ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {layer?.imageUrl ? 'Đã gắn ảnh' : slot.roleHint}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Per-Layer Fine Tuning Controls */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800">
                  Tinh chỉnh lớp: {preset.slots.find((s) => s.key === activeSlotKey)?.label}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!activeLayer.imageUrl}
                    onClick={() => updateActiveLayer({ flipX: !activeLayer.flipX })}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-xs text-slate-700 font-medium cursor-pointer"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>Lật ngang</span>
                  </button>
                  <button
                    type="button"
                    disabled={!activeLayer.imageUrl}
                    onClick={() =>
                      updateActiveLayer({
                        zoom: 1,
                        offsetX: 0,
                        offsetY: 0,
                        flipX: false,
                        opacity: 1,
                        brightness: 100,
                        contrast: 106,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-xs text-slate-700 font-medium cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Đặt lại</span>
                  </button>
                  {activeLayer.imageUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setLayers((prev) => {
                          const next = { ...prev };
                          delete next[activeSlotKey];
                          return next;
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-medium cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Bỏ ảnh</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <div className="flex justify-between text-slate-600">
                    <span>Phóng to</span>
                    <span className="tabular-nums font-semibold">{Math.round(activeLayer.zoom * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={250}
                    value={Math.round(activeLayer.zoom * 100)}
                    disabled={!activeLayer.imageUrl}
                    onChange={(e) => updateActiveLayer({ zoom: Number(e.target.value) / 100 })}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-slate-600">
                    <span>Trái / Phải</span>
                    <span className="tabular-nums font-semibold">{activeLayer.offsetX}%</span>
                  </div>
                  <input
                    type="range"
                    min={-70}
                    max={70}
                    value={activeLayer.offsetX}
                    disabled={!activeLayer.imageUrl}
                    onChange={(e) => updateActiveLayer({ offsetX: Number(e.target.value) })}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-slate-600">
                    <span>Lên / Xuống</span>
                    <span className="tabular-nums font-semibold">{activeLayer.offsetY}%</span>
                  </div>
                  <input
                    type="range"
                    min={-70}
                    max={70}
                    value={activeLayer.offsetY}
                    disabled={!activeLayer.imageUrl}
                    onChange={(e) => updateActiveLayer({ offsetY: Number(e.target.value) })}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-slate-600">
                    <span>Độ sáng</span>
                    <span className="tabular-nums font-semibold">{activeLayer.brightness}%</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={145}
                    value={activeLayer.brightness}
                    disabled={!activeLayer.imageUrl}
                    onChange={(e) => updateActiveLayer({ brightness: Number(e.target.value) })}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-slate-600">
                    <span>Tương phản</span>
                    <span className="tabular-nums font-semibold">{activeLayer.contrast}%</span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={150}
                    value={activeLayer.contrast}
                    disabled={!activeLayer.imageUrl}
                    onChange={(e) => updateActiveLayer({ contrast: Number(e.target.value) })}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-slate-600">
                    <span>Hòa nền</span>
                    <span className="tabular-nums font-semibold">{Math.round(activeLayer.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={Math.round(activeLayer.opacity * 100)}
                    disabled={!activeLayer.imageUrl}
                    onChange={(e) => updateActiveLayer({ opacity: Number(e.target.value) / 100 })}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            {/* Quick Actor / Backdrop Photo Search Strip */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualSearchQuery}
                  onChange={(e) => setManualSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleManualPhotoSearch();
                    }
                  }}
                  placeholder="Tìm thêm ảnh diễn viên / cảnh phim trên Pinterest (VD: Keanu Reeves, dragon castle...)"
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
                />
                <button
                  type="button"
                  disabled={isSearchingPhotos}
                  onClick={() => void handleManualPhotoSearch()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Search className={`w-3.5 h-3.5 ${isSearchingPhotos ? 'animate-spin' : ''}`} />
                  <span>{isSearchingPhotos ? 'Đang tìm...' : 'Tìm Ảnh'}</span>
                </button>
              </div>

              {(searchedImages.length > 0 || sharedPoolPhotos.length > 0) && (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-slate-500">
                    Bấm vào ảnh bên dưới để gắn ngay vào lớp{' '}
                    <span className="font-semibold text-slate-800">
                      {preset.slots.find((s) => s.key === activeSlotKey)?.label}
                    </span>
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {searchedImages.map((img, idx) => (
                      <button
                        key={`s-${idx}`}
                        type="button"
                        onClick={() => assignPhotoToSlot(activeSlotKey, img.url)}
                        title={img.alt}
                        className="relative shrink-0 w-16 h-20 rounded-lg overflow-hidden border border-slate-200 hover:border-slate-900 cursor-pointer bg-slate-100"
                      >
                        <img
                          src={img.url}
                          alt={img.alt}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                    {sharedPoolPhotos.map((url, idx) => (
                      <button
                        key={`p-${idx}`}
                        type="button"
                        onClick={() => assignPhotoToSlot(activeSlotKey, url)}
                        title={`Ảnh Kho B9 #${idx + 1}`}
                        className="relative shrink-0 w-16 h-20 rounded-lg overflow-hidden border border-emerald-300 hover:border-slate-900 cursor-pointer bg-slate-100"
                      >
                        <img
                          src={url}
                          alt={`Kho B9 #${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* PANEL B: HOLLYWOOD TYPOGRAPHY & CAST BILLING */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Type className="w-4 h-4 text-slate-700" />
                <h4 className="text-sm font-bold text-slate-900">
                  4. Chữ Poster, Dàn Diễn Viên & Lịch Chiếu
                </h4>
              </div>
              <button
                type="button"
                onClick={() => handleSelectStyle(styleId, true)}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Khôi phục chữ mẫu
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Dòng trên tiêu đề (VD: THE DAY OF THE)</span>
                <input
                  type="text"
                  value={textState.titleTop}
                  onChange={(e) => {
                    const next = { ...textState, titleTop: e.target.value };
                    setTextState(next);
                    syncLivePrompt(styleId, next);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900"
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
                <label className="col-span-2 space-y-1">
                  <span className="font-semibold text-slate-700">Tên phim chính</span>
                  <input
                    type="text"
                    data-testid="poster-title-main-input"
                    value={textState.titleMain}
                    onChange={(e) => {
                      const next = { ...textState, titleMain: e.target.value };
                      setTextState(next);
                      syncLivePrompt(styleId, next);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-bold text-slate-900"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Số phần</span>
                  <input
                    type="text"
                    value={textState.sequelNumber}
                    onChange={(e) => {
                      const next = { ...textState, sequelNumber: e.target.value };
                      setTextState(next);
                      syncLivePrompt(styleId, next);
                    }}
                    placeholder="2, 9..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-bold text-slate-900"
                  />
                </label>
              </div>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Phụ đề / Mùa (VD: SEASON 2, (2026))</span>
                <input
                  type="text"
                  value={textState.subtitleLine}
                  onChange={(e) => {
                    const next = { ...textState, subtitleLine: e.target.value };
                    setTextState(next);
                    syncLivePrompt(styleId, next);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Dàn diễn viên (cách nhau dấu phẩy)</span>
                <input
                  type="text"
                  value={castInputText}
                  onChange={(e) => {
                    setCastInputText(e.target.value);
                    const next = {
                      ...textState,
                      castNames: parseCastNamesInput(e.target.value, 5),
                    };
                    setTextState(next);
                    syncLivePrompt(styleId, next);
                  }}
                  placeholder="EDDIE REDMAYNE, ÚRSULA CORBERÓ..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Khẩu hiệu trên cùng (Top Tagline)</span>
                <input
                  type="text"
                  value={textState.topTagline}
                  onChange={(e) => {
                    const next = { ...textState, topTagline: e.target.value };
                    setTextState(next);
                    syncLivePrompt(styleId, next);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Từ tô màu nhấn trong Top Tagline</span>
                <input
                  type="text"
                  value={textState.topAccentWord}
                  onChange={(e) => {
                    const next = { ...textState, topAccentWord: e.target.value };
                    setTextState(next);
                    syncLivePrompt(styleId, next);
                  }}
                  placeholder="VD: TARGET., BATTLE, CURSED"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900"
                />
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="font-semibold text-slate-700">Khẩu hiệu đáy (Bottom Tagline)</span>
                <input
                  type="text"
                  value={textState.bottomTagline}
                  onChange={(e) => {
                    const next = { ...textState, bottomTagline: e.target.value };
                    setTextState(next);
                    syncLivePrompt(styleId, next);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Lịch chiếu / Năm (VD: SPRING 2027)</span>
                <input
                  type="text"
                  value={textState.releaseLine}
                  onChange={(e) => {
                    const next = { ...textState, releaseLine: e.target.value };
                    setTextState(next);
                    syncLivePrompt(styleId, next);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Hãng phim / Kênh (VD: SKY | PEACOCK)</span>
                <input
                  type="text"
                  value={textState.networkLine}
                  onChange={(e) => {
                    const next = { ...textState, networkLine: e.target.value };
                    setTextState(next);
                    syncLivePrompt(styleId, next);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900"
                />
              </label>
            </div>
          </div>

          {/* PANEL C: READY-TO-COPY HOLLYWOOD AI ART PROMPT */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Sparkles className="w-3.5 h-3.5 text-slate-600" />
                <span>Prompt Vẽ Poster Chuẩn Điện Ảnh (Dùng thêm ở Midjourney / Gemini / Leonardo)</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(aiArtPrompt);
                    setCopiedPrompt(true);
                    window.setTimeout(() => setCopiedPrompt(false), 2000);
                  } catch {
                    showToast('error', 'Không thể copy prompt tự động, hãy bôi đen để copy.');
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 cursor-pointer shrink-0"
              >
                {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPrompt ? 'Đã Copy' : 'Copy Prompt'}</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={aiArtPrompt}
              onChange={(e) => setAiArtPrompt(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 leading-relaxed focus:outline-none focus:border-slate-500"
            />
          </div>
        </div>
      </div>

      <SaveImageConfirmModal
        pendingSave={pendingSaveDialog}
        onClose={() => setPendingSaveDialog(null)}
        onSaved={(savedName) => showToast('success', `Đã lưu Poster "${savedName}" thành công!`)}
      />
    </div>
  );
}
