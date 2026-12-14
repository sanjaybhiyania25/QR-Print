import React, {useEffect, useRef, useState} from 'react';
import {
  CheckCircle2,
  CreditCard,
  RotateCcw,
  Sparkles,
  Upload,
  ZoomIn,
} from 'lucide-react';
import {
  buildSmartIdA4Sheet,
  getDefaultIdCrop,
  ID_CARD_ASPECT,
  loadImageFromFile,
  type CropRect,
} from '../lib/imageTools';
import {MAX_UPLOAD_BYTES} from '../types';

interface IdSideState {
  file: File;
  previewUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  crop: CropRect;
}

interface SmartIdMakerProps {
  onSheetReady: (file: File, previewUrl: string) => void;
  readyPreviewUrl: string | null;
  onClearSheet: () => void;
}

interface IdCropBoxProps {
  label: string;
  side: IdSideState | null;
  onSelectFile: (file: File) => void;
  onChangeCrop: (next: CropRect) => void;
  onClear: () => void;
}

function IdCropBox({
  label,
  side,
  onSelectFile,
  onChangeCrop,
  onClear,
}: IdCropBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) onSelectFile(f);
    e.target.value = '';
  };

  if (!side) {
    return (
      <label className="flex flex-col items-center justify-center gap-2.5 p-6 rounded-2xl border-2 border-dashed border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] hover:border-[#f26b1d] cursor-pointer transition-colors min-h-[150px] text-center">
        <div className="w-11 h-11 rounded-xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center">
          <Upload className="w-5 h-5" />
        </div>
        <div>
          <div className="text-sm font-bold text-stone-900 dark:text-stone-100">
            {label}
          </div>
          <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            कैमरा या गैलरी से फ़ोटो चुनें
          </div>
        </div>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />
      </label>
    );
  }

  const {crop, naturalWidth, naturalHeight} = side;
  const imgAspect = naturalWidth / naturalHeight;

  // Determine zoom range where crop box stays inside image bounds with ID card aspect
  const maxW = imgAspect > ID_CARD_ASPECT ? (ID_CARD_ASPECT / imgAspect) * 0.98 : 0.98;
  const minW = Math.min(maxW, Math.max(0.28, maxW * 0.35));
  const zoomRatio =
    maxW > minW ? Math.round(((maxW - crop.w) / (maxW - minW)) * 100) : 0;

  const updateZoom = (pct: number) => {
    const t = pct / 100;
    const nextW = maxW - t * (maxW - minW);
    const nextH = (nextW * naturalWidth) / (ID_CARD_ASPECT * naturalHeight);
    const centerX = crop.x + crop.w / 2;
    const centerY = crop.y + crop.h / 2;
    const clampedW = Math.min(1, nextW);
    const clampedH = Math.min(1, nextH);
    const nextX = Math.max(0, Math.min(1 - clampedW, centerX - clampedW / 2));
    const nextY = Math.max(0, Math.min(1 - clampedH, centerY - clampedH / 2));
    onChangeCrop({x: nextX, y: nextY, w: clampedW, h: clampedH});
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: crop.x,
      origY: crop.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - dragRef.current.startX) / rect.width;
    const dy = (e.clientY - dragRef.current.startY) / rect.height;

    const nextX = Math.max(0, Math.min(1 - crop.w, dragRef.current.origX + dx));
    const nextY = Math.max(0, Math.min(1 - crop.h, dragRef.current.origY + dy));
    onChangeCrop({...crop, x: nextX, y: nextY});
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#111317] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-stone-900 dark:text-stone-100">
          {label}
        </span>
        <button
          type="button"
          onClick={onClear}
          className="text-xs font-semibold text-stone-500 hover:text-red-600 dark:hover:text-red-400 inline-flex items-center gap-1"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          बदलें
        </button>
      </div>

      {/* Interactive Crop Frame */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative w-full overflow-hidden rounded-xl bg-stone-900 select-none touch-none cursor-grab active:cursor-grabbing"
        style={{aspectRatio: `${naturalWidth} / ${naturalHeight}`}}
      >
        <img
          src={side.previewUrl}
          alt={label}
          referrerPolicy="no-referrer"
          draggable={false}
          className="w-full h-full object-contain pointer-events-none"
        />

        {/* Darkened crop mask via box-shadow around ID card crop box */}
        <div
          className="absolute border-2 border-[#f26b1d] rounded-sm pointer-events-none"
          style={{
            left: `${crop.x * 100}%`,
            top: `${crop.y * 100}%`,
            width: `${crop.w * 100}%`,
            height: `${crop.h * 100}%`,
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.52)',
          }}
        >
          <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#f26b1d] text-white text-[10px] font-bold whitespace-nowrap">
            ID कार्ड फ्रेम (खींचकर सेट करें)
          </span>
        </div>
      </div>

      {/* Zoom / Crop Size Control */}
      <div className="flex items-center gap-3 pt-1">
        <ZoomIn className="w-4 h-4 text-stone-500 shrink-0" />
        <label className="text-xs font-medium text-stone-600 dark:text-stone-400 whitespace-nowrap">
          क्रॉप ज़ूम
        </label>
        <input
          type="range"
          min={0}
          max={100}
          value={zoomRatio}
          onChange={(e) => updateZoom(Number(e.target.value))}
          className="flex-1 accent-[#f26b1d] h-2"
          aria-label={`${label} क्रॉप ज़ूम`}
        />
      </div>
    </div>
  );
}

export function SmartIdMaker({
  onSheetReady,
  readyPreviewUrl,
  onClearSheet,
}: SmartIdMakerProps) {
  const [front, setFront] = useState<IdSideState | null>(null);
  const [back, setBack] = useState<IdSideState | null>(null);
  const [enhance, setEnhance] = useState(true);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      if (front?.previewUrl) URL.revokeObjectURL(front.previewUrl);
      if (back?.previewUrl) URL.revokeObjectURL(back.previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadSide = async (file: File, target: 'front' | 'back') => {
    setError('');
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('फ़ोटो 20 MB से बड़ी है। कृपया छोटी फ़ोटो चुनें।');
      return;
    }
    if (!file.type.startsWith('image/')) {
      setError('स्मार्ट ID मेकर में कृपया केवल फ़ोटो (JPG/PNG) चुनें।');
      return;
    }
    try {
      const img = await loadImageFromFile(file);
      const previewUrl = URL.createObjectURL(file);
      const crop = getDefaultIdCrop(img.naturalWidth, img.naturalHeight);
      const state: IdSideState = {
        file,
        previewUrl,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        crop,
      };
      onClearSheet();
      if (target === 'front') {
        if (front?.previewUrl) URL.revokeObjectURL(front.previewUrl);
        setFront(state);
      } else {
        if (back?.previewUrl) URL.revokeObjectURL(back.previewUrl);
        setBack(state);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'फ़ोटो लोड करने में समस्या आई।',
      );
    }
  };

  const handleBuildA4Sheet = async () => {
    if (!front || !back) {
      setError('कृपया ID कार्ड के आगे और पीछे दोनों भाग की फ़ोटो चुनें।');
      return;
    }
    setError('');
    setBuilding(true);
    try {
      const result = await buildSmartIdA4Sheet({
        frontFile: front.file,
        backFile: back.file,
        frontCrop: front.crop,
        backCrop: back.crop,
        autoEnhance: enhance,
      });
      onSheetReady(result.file, result.previewDataUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'A4 शीट तैयार करने में समस्या आई। कृपया पुनः प्रयास करें।',
      );
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 p-3.5 rounded-xl bg-orange-50/80 dark:bg-[#f26b1d]/10 border border-orange-200/80 dark:border-[#f26b1d]/25">
        <CreditCard className="w-5 h-5 text-[#f26b1d] shrink-0 mt-0.5" />
        <p className="text-xs text-stone-700 dark:text-stone-300 leading-relaxed">
          आधार, पैन या वोटर ID के <strong>आगे</strong> और <strong>पीछे</strong> की फ़ोटो चुनें, फ्रेम खींचकर क्रॉप करें और एक ही A4 पेज पर प्रिंट-रेडी शीट बनाएँ।
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <IdCropBox
          label="1. आगे का भाग (Front)"
          side={front}
          onSelectFile={(f) => loadSide(f, 'front')}
          onChangeCrop={(next) => {
            if (front) setFront({...front, crop: next});
            onClearSheet();
          }}
          onClear={() => {
            if (front?.previewUrl) URL.revokeObjectURL(front.previewUrl);
            setFront(null);
            onClearSheet();
          }}
        />

        <IdCropBox
          label="2. पीछे का भाग (Back)"
          side={back}
          onSelectFile={(f) => loadSide(f, 'back')}
          onChangeCrop={(next) => {
            if (back) setBack({...back, crop: next});
            onClearSheet();
          }}
          onClear={() => {
            if (back?.previewUrl) URL.revokeObjectURL(back.previewUrl);
            setBack(null);
            onClearSheet();
          }}
        />
      </div>

      {/* Auto Enhance toggle for ID cards */}
      <label className="flex items-center justify-between gap-4 p-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#111317] cursor-pointer">
        <div className="flex items-center gap-3">
          <Sparkles className="w-5 h-5 text-[#f26b1d] shrink-0" />
          <div>
            <div className="text-sm font-bold text-stone-900 dark:text-stone-100">
              ऑटो एन्हांस (Auto Enhance)
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400">
              ID कार्ड का टेक्स्ट साफ़ और चमकदार बनाएँ
            </div>
          </div>
        </div>
        <input
          type="checkbox"
          checked={enhance}
          onChange={(e) => {
            setEnhance(e.target.checked);
            onClearSheet();
          }}
          className="w-5 h-5 accent-[#f26b1d] rounded"
        />
      </label>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={handleBuildA4Sheet}
        disabled={!front || !back || building}
        className="w-full h-12 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white dark:text-stone-900 disabled:opacity-45 text-white font-semibold text-sm transition-colors"
      >
        {building ? 'A4 शीट बन रही है...' : 'प्रिंट-रेडी A4 ID शीट तैयार करें'}
      </button>

      {readyPreviewUrl && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
            <span>A4 ID शीट प्रिंट के लिए तैयार है</span>
          </div>
          <div className="flex justify-center">
            <img
              src={readyPreviewUrl}
              alt="तैयार A4 ID शीट प्रीव्यू"
              referrerPolicy="no-referrer"
              className="max-h-72 rounded-xl border border-stone-200 bg-white shadow-xs object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
