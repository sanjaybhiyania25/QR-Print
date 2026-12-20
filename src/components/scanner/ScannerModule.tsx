import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Crop,
  FilePlus2,
  FileText,
  Flashlight,
  FlashlightOff,
  Image as ImageIcon,
  Images,
  Loader2,
  RefreshCw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {getLoadedOpenCv, loadOpenCv} from '../../lib/scanner/opencvLoader';
import {
  applyScannerFilter,
  buildScannedPdf,
  createPageId,
  dataUrlToCompressedJpegFile,
  detectDocumentQuadWithOpenCv,
  fileToNormalizedCanvas,
  getFullImageQuad,
  imageToCanvas,
  loadImageFromDataUrl,
  MAX_SCAN_LONG_SIDE,
  rotateCanvas90CW,
  SCAN_JPEG_QUALITY,
  type Point2D,
  type ScanFilterType,
  type ScannedPage,
  warpDocumentPerspective,
} from '../../lib/scanner/scannerUtils';
import {ManualCropStage} from './ManualCropStage';
import {getScannerStrings, type ScannerLang} from './scannerCopy';

export type ScanOutputMode = 'pdf' | 'images';

export interface ScanCompleteResult {
  outputMode: ScanOutputMode;
  files: File[];
  pageCount: number;
  previewUrls: string[];
}

interface ScannerModuleProps {
  open: boolean;
  initialLang?: ScannerLang;
  onClose: () => void;
  onComplete: (result: ScanCompleteResult) => void;
}

type ScannerStep = 'camera' | 'crop' | 'filter' | 'review';
type FacingMode = 'environment' | 'user';

interface ActiveDraft {
  editingPageId: string | null;
  sourceDataUrl: string;
  sourceWidth: number;
  sourceHeight: number;
  corners: [Point2D, Point2D, Point2D, Point2D];
  autoDetected: boolean;
  croppedDataUrl: string;
  filteredDataUrl: string;
  filter: ScanFilterType;
  brightness: number;
  contrast: number;
}

interface TorchCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
}

interface TorchConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
}

export function ScannerModule({
  open,
  initialLang = 'hi',
  onClose,
  onComplete,
}: ScannerModuleProps) {
  const [lang, setLang] = useState<ScannerLang>(initialLang);
  const t = getScannerStrings(lang);

  const [step, setStep] = useState<ScannerStep>('camera');
  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [outputMode, setOutputMode] = useState<ScanOutputMode>('pdf');
  const [draft, setDraft] = useState<ActiveDraft | null>(null);

  // OpenCV engine status
  const [cvStatus, setCvStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectLoopTimerRef = useRef<number | null>(null);
  const lastLiveQuadRef = useRef<[Point2D, Point2D, Point2D, Point2D] | null>(null);

  const [facingMode, setFacingMode] = useState<FacingMode>('environment');
  const [cameraError, setCameraError] = useState<'none' | 'denied' | 'unsupported'>('none');
  const [cameraStarting, setCameraStarting] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [liveDocDetected, setLiveDocDetected] = useState(false);

  // Processing / progress states
  const [statusMessage, setStatusMessage] = useState('');
  const [cropNotice, setCropNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportError, setExportError] = useState('');

  // Keep a ref to the active cropped canvas so slider/filter updates feel instantaneous
  const croppedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const filterRenderTokenRef = useRef(0);

  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);

  // Stop camera stream & detection loop cleanly
  const stopCamera = useCallback(() => {
    if (detectLoopTimerRef.current !== null) {
      window.clearInterval(detectLoopTimerRef.current);
      detectLoopTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    const overlay = overlayCanvasRef.current;
    if (overlay) {
      const ctx = overlay.getContext('2d');
      ctx?.clearRect(0, 0, overlay.width, overlay.height);
    }
    setTorchOn(false);
    setTorchSupported(false);
    setLiveDocDetected(false);
    lastLiveQuadRef.current = null;
  }, []);

  // Reset modal state whenever opened or closed
  useEffect(() => {
    if (!open) {
      stopCamera();
      setStep('camera');
      setPages([]);
      setDraft(null);
      setStatusMessage('');
      setCropNotice('');
      setExportError('');
      setBusy(false);
      setExportProgress(0);
      setCameraError('none');
      croppedCanvasRef.current = null;
      return;
    }

    // Lock body scrolling while scanner modal is open
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Load OpenCV.js lazily from CDN once
    if (getLoadedOpenCv()) {
      setCvStatus('ready');
    } else {
      setCvStatus('loading');
      loadOpenCv()
        .then(() => setCvStatus('ready'))
        .catch(() => setCvStatus('failed'));
    }

    return () => {
      document.body.style.overflow = prevOverflow;
      stopCamera();
    };
  }, [open, stopCamera]);

  // Draw live green outline over the detected document in real time
  const drawLiveQuadOverlay = useCallback(
    (quad: [Point2D, Point2D, Point2D, Point2D] | null) => {
      const canvas = overlayCanvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video) return;

      const rect = video.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, targetW, targetH);

      if (!quad || video.videoWidth <= 0 || video.videoHeight <= 0) return;

      // Map normalized video coordinates onto the object-cover viewport
      const videoRatio = video.videoWidth / video.videoHeight;
      const viewRatio = targetW / targetH;
      let renderW = targetW;
      let renderH = targetH;
      let offsetX = 0;
      let offsetY = 0;
      if (videoRatio > viewRatio) {
        renderH = targetH;
        renderW = targetH * videoRatio;
        offsetX = (targetW - renderW) / 2;
      } else {
        renderW = targetW;
        renderH = targetW / videoRatio;
        offsetY = (targetH - renderH) / 2;
      }

      const mapped = quad.map((p) => ({
        x: offsetX + p.x * renderW,
        y: offsetY + p.y * renderH,
      }));

      ctx.beginPath();
      ctx.moveTo(mapped[0].x, mapped[0].y);
      ctx.lineTo(mapped[1].x, mapped[1].y);
      ctx.lineTo(mapped[2].x, mapped[2].y);
      ctx.lineTo(mapped[3].x, mapped[3].y);
      ctx.closePath();

      ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
      ctx.fill();
      ctx.lineWidth = Math.max(3, 3.2 * dpr);
      ctx.strokeStyle = '#22c55e';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Crisp corner dots
      for (const pt of mapped) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = '#22c55e';
        ctx.fill();
        ctx.lineWidth = 2 * dpr;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
    },
    [],
  );

  // Start rear camera stream whenever step === 'camera'
  useEffect(() => {
    if (!open || step !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCameraStarting(true);
    setCameraError('none');

    const startStream = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('unsupported');
        setCameraStarting(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: {ideal: facingMode},
            width: {ideal: 1920},
            height: {ideal: 1080},
          },
        });

        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }

        // Check Torch / Flash support
        const [track] = stream.getVideoTracks();
        if (track && typeof track.getCapabilities === 'function') {
          try {
            const caps = track.getCapabilities() as TorchCapabilities;
            setTorchSupported(Boolean(caps.torch));
          } catch {
            setTorchSupported(false);
          }
        } else {
          setTorchSupported(false);
        }

        // Real-time document edge detection loop (~5 fps)
        const analysisCanvas = document.createElement('canvas');
        detectLoopTimerRef.current = window.setInterval(() => {
          const v = videoRef.current;
          const cv = getLoadedOpenCv();
          if (!v || !cv || v.readyState < 2 || v.videoWidth <= 0) {
            return;
          }

          const maxAnalysis = 320;
          const scale = Math.min(maxAnalysis / v.videoWidth, maxAnalysis / v.videoHeight);
          const aw = Math.max(40, Math.round(v.videoWidth * scale));
          const ah = Math.max(40, Math.round(v.videoHeight * scale));
          analysisCanvas.width = aw;
          analysisCanvas.height = ah;
          const actx = analysisCanvas.getContext('2d', {willReadFrequently: true});
          if (!actx) return;
          actx.drawImage(v, 0, 0, aw, ah);

          const detected = detectDocumentQuadWithOpenCv(analysisCanvas, cv, 0.14);
          lastLiveQuadRef.current = detected;
          setLiveDocDetected(Boolean(detected));
          drawLiveQuadOverlay(detected);
        }, 220);
      } catch (err) {
        if (!cancelled) {
          const name = err instanceof Error ? err.name : '';
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            setCameraError('denied');
          } else {
            setCameraError('unsupported');
          }
        }
      } finally {
        if (!cancelled) setCameraStarting(false);
      }
    };

    startStream();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, step, facingMode, stopCamera, drawLiveQuadOverlay]);

  const handleToggleTorch = async () => {
    const stream = streamRef.current;
    if (!stream) return;
    const [track] = stream.getVideoTracks();
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{torch: next} as TorchConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  // Process a captured or chosen canvas -> run OpenCV edge detection -> open Manual Adjust screen
  const processCapturedCanvas = useCallback(
    async (canvas: HTMLCanvasElement, hintQuad?: [Point2D, Point2D, Point2D, Point2D] | null) => {
      stopCamera();
      setBusy(true);
      setStatusMessage(t.detectingEdges);
      setCropNotice('');

      const sourceDataUrl = canvas.toDataURL('image/jpeg', 0.88);
      let detectedQuad: [Point2D, Point2D, Point2D, Point2D] | null = hintQuad ?? null;

      try {
        if (!detectedQuad) {
          const cv = getLoadedOpenCv();
          if (cv) {
            detectedQuad = detectDocumentQuadWithOpenCv(canvas, cv, 0.12);
          }
        }
      } catch {
        detectedQuad = null;
      }

      const autoDetected = Boolean(detectedQuad);
      const corners = detectedQuad ?? getFullImageQuad();
      if (!autoDetected) {
        setCropNotice(t.noEdgesFallback);
      }

      setDraft({
        editingPageId: null,
        sourceDataUrl,
        sourceWidth: canvas.width,
        sourceHeight: canvas.height,
        corners,
        autoDetected,
        croppedDataUrl: sourceDataUrl,
        filteredDataUrl: sourceDataUrl,
        filter: 'auto',
        brightness: 0,
        contrast: 0,
      });

      setBusy(false);
      setStatusMessage('');
      setStep('crop');
    },
    [stopCamera, t.detectingEdges, t.noEdgesFallback],
  );

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth <= 0) return;
    const capturedCanvas = imageToCanvas(video, MAX_SCAN_LONG_SIDE);
    const liveHint = lastLiveQuadRef.current;
    await processCapturedCanvas(capturedCanvas, liveHint);
  };

  const handleFallbackFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setStatusMessage(t.detectingEdges);
    try {
      const normalized = await fileToNormalizedCanvas(file, MAX_SCAN_LONG_SIDE);
      await processCapturedCanvas(normalized, null);
    } catch {
      setBusy(false);
      setStatusMessage('');
      setExportError(t.doneReadyError);
    }
  };

  // Rotate captured photo 90 degrees clockwise on the crop screen
  const handleRotateDraft = async () => {
    if (!draft) return;
    setBusy(true);
    setStatusMessage(t.detectingEdges);
    try {
      const img = await loadImageFromDataUrl(draft.sourceDataUrl);
      const srcCanvas = imageToCanvas(img, MAX_SCAN_LONG_SIDE);
      const rotated = rotateCanvas90CW(srcCanvas);
      const nextUrl = rotated.toDataURL('image/jpeg', 0.88);
      const cv = getLoadedOpenCv();
      const detected = cv ? detectDocumentQuadWithOpenCv(rotated, cv, 0.12) : null;

      setDraft({
        ...draft,
        sourceDataUrl: nextUrl,
        sourceWidth: rotated.width,
        sourceHeight: rotated.height,
        corners: detected ?? getFullImageQuad(),
        autoDetected: Boolean(detected),
      });
      setCropNotice(detected ? '' : t.noEdgesFallback);
    } finally {
      setBusy(false);
      setStatusMessage('');
    }
  };

  // Apply perspective crop and jump to enhancement filter screen
  const handleApplyCrop = async () => {
    if (!draft) return;
    setBusy(true);
    setStatusMessage(t.applyingFilter);
    try {
      const img = await loadImageFromDataUrl(draft.sourceDataUrl);
      const srcCanvas = imageToCanvas(img, MAX_SCAN_LONG_SIDE);
      const warped = warpDocumentPerspective(srcCanvas, draft.corners, MAX_SCAN_LONG_SIDE);
      croppedCanvasRef.current = warped;

      const croppedDataUrl = warped.toDataURL('image/jpeg', 0.86);
      const filteredCanvas = applyScannerFilter(
        warped,
        draft.filter,
        draft.brightness,
        draft.contrast,
      );
      const filteredDataUrl = filteredCanvas.toDataURL('image/jpeg', SCAN_JPEG_QUALITY);

      setDraft({
        ...draft,
        croppedDataUrl,
        filteredDataUrl,
      });
      setStep('filter');
    } finally {
      setBusy(false);
      setStatusMessage('');
    }
  };

  // Re-apply active filter whenever filter type or brightness/contrast sliders change
  useEffect(() => {
    if (step !== 'filter' || !draft) return;
    const token = ++filterRenderTokenRef.current;

    const timer = window.setTimeout(async () => {
      let baseCanvas = croppedCanvasRef.current;
      if (!baseCanvas) {
        const img = await loadImageFromDataUrl(draft.croppedDataUrl);
        baseCanvas = imageToCanvas(img, MAX_SCAN_LONG_SIDE);
        croppedCanvasRef.current = baseCanvas;
      }
      if (filterRenderTokenRef.current !== token) return;

      const out = applyScannerFilter(
        baseCanvas,
        draft.filter,
        draft.brightness,
        draft.contrast,
      );
      if (filterRenderTokenRef.current !== token) return;

      const nextUrl = out.toDataURL('image/jpeg', SCAN_JPEG_QUALITY);
      setDraft((prev) => (prev ? {...prev, filteredDataUrl: nextUrl} : null));
    }, 60);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, draft?.filter, draft?.brightness, draft?.contrast]);

  const handleSaveCurrentPage = () => {
    if (!draft) return;
    const pageRecord: ScannedPage = {
      id: draft.editingPageId ?? createPageId(),
      sourceDataUrl: draft.sourceDataUrl,
      corners: draft.corners,
      croppedDataUrl: draft.croppedDataUrl,
      filteredDataUrl: draft.filteredDataUrl,
      filter: draft.filter,
      brightness: draft.brightness,
      contrast: draft.contrast,
      autoDetected: draft.autoDetected,
      width: draft.sourceWidth,
      height: draft.sourceHeight,
    };

    setPages((prev) => {
      if (draft.editingPageId) {
        return prev.map((p) => (p.id === draft.editingPageId ? pageRecord : p));
      }
      return [...prev, pageRecord];
    });
    setDraft(null);
    croppedCanvasRef.current = null;
    setCropNotice('');
    setStep('review');
  };

  const handleEditPageCrop = (page: ScannedPage) => {
    croppedCanvasRef.current = null;
    setDraft({
      editingPageId: page.id,
      sourceDataUrl: page.sourceDataUrl,
      sourceWidth: page.width,
      sourceHeight: page.height,
      corners: page.corners,
      autoDetected: page.autoDetected,
      croppedDataUrl: page.croppedDataUrl,
      filteredDataUrl: page.filteredDataUrl,
      filter: page.filter,
      brightness: page.brightness,
      contrast: page.contrast,
    });
    setCropNotice('');
    setStep('crop');
  };

  const handleEditPageFilter = async (page: ScannedPage) => {
    const img = await loadImageFromDataUrl(page.croppedDataUrl);
    croppedCanvasRef.current = imageToCanvas(img, MAX_SCAN_LONG_SIDE);
    setDraft({
      editingPageId: page.id,
      sourceDataUrl: page.sourceDataUrl,
      sourceWidth: page.width,
      sourceHeight: page.height,
      corners: page.corners,
      autoDetected: page.autoDetected,
      croppedDataUrl: page.croppedDataUrl,
      filteredDataUrl: page.filteredDataUrl,
      filter: page.filter,
      brightness: page.brightness,
      contrast: page.contrast,
    });
    setStep('filter');
  };

  const handleMovePage = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleDeletePage = (pageId: string) => {
    setPages((prev) => prev.filter((p) => p.id !== pageId));
  };

  const handleFinalize = async () => {
    if (pages.length === 0) {
      setExportError(t.emptyPages);
      return;
    }

    setBusy(true);
    setExportError('');
    setExportProgress(5);

    try {
      if (outputMode === 'pdf') {
        setStatusMessage(t.buildingPdf);
        const pdfFile = await buildScannedPdf(pages, 'scanned_document', (pct) =>
          setExportProgress(pct),
        );
        onComplete({
          outputMode: 'pdf',
          files: [pdfFile],
          pageCount: pages.length,
          previewUrls: [pages[0].filteredDataUrl],
        });
      } else {
        setStatusMessage(t.compressingImages);
        const files: File[] = [];
        const previewUrls: string[] = [];
        for (let i = 0; i < pages.length; i++) {
          const p = pages[i];
          const jpegFile = await dataUrlToCompressedJpegFile(
            p.filteredDataUrl,
            `scan_page_${i + 1}.jpg`,
            MAX_SCAN_LONG_SIDE,
            SCAN_JPEG_QUALITY,
          );
          files.push(jpegFile);
          previewUrls.push(p.filteredDataUrl);
          setExportProgress(Math.round(((i + 1) / pages.length) * 100));
        }
        onComplete({
          outputMode: 'images',
          files,
          pageCount: pages.length,
          previewUrls,
        });
      }
      onClose();
    } catch {
      setExportError(t.doneReadyError);
    } finally {
      setBusy(false);
      setStatusMessage('');
      setExportProgress(0);
    }
  };

  if (!open) return null;

  const filterOptions: Array<{id: ScanFilterType; label: string; badge?: string}> = [
    {id: 'original', label: t.filterOriginal},
    {id: 'auto', label: t.filterAuto},
    {id: 'bw', label: t.filterBw},
    {id: 'grayscale', label: t.filterGray},
    {id: 'magic', label: t.filterMagic},
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0b0d11] text-white flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
    >
      {/* Hidden native camera & gallery file inputs (also used for permission fallback) */}
      <input
        ref={cameraFileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFallbackFilePicked}
      />
      <input
        ref={galleryFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFallbackFilePicked}
      />

      {/* Top Scanner Header Bar */}
      <header className="h-14 px-3 sm:px-5 shrink-0 flex items-center justify-between gap-2 bg-[#111317]/95 border-b border-white/10">
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onClose();
          }}
          className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold transition-colors"
        >
          <X className="w-4 h-4" />
          <span>{t.cancel}</span>
        </button>

        <div className="text-sm font-bold truncate text-center">
          {step === 'camera'
            ? t.title
            : step === 'crop'
              ? t.cropTitle
              : step === 'filter'
                ? t.filterTitle
                : `${t.reviewTitle} (${pages.length})`}
        </div>

        <button
          type="button"
          onClick={() => setLang((prev) => (prev === 'hi' ? 'en' : 'hi'))}
          className="min-h-[36px] px-2.5 rounded-lg border border-white/20 text-[11px] font-bold tracking-wide hover:bg-white/10 transition-colors shrink-0"
          aria-label="Toggle Hindi / English"
        >
          {lang === 'hi' ? 'EN' : 'हिं'}
        </button>
      </header>

      {/* Main Step Viewport */}
      <div className="flex-1 relative min-h-0 flex flex-col">
        {/* Busy / Progress Overlay */}
        {busy && (
          <div className="absolute inset-0 z-40 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center gap-4">
            <Loader2 className="w-10 h-10 text-[#f26b1d] animate-spin" />
            <div className="text-sm font-semibold text-white">
              {statusMessage || t.detectingEdges}
            </div>
            {exportProgress > 0 && (
              <div className="w-full max-w-xs space-y-1.5">
                <div className="h-2 rounded-full bg-white/20 overflow-hidden">
                  <div
                    className="h-full bg-[#f26b1d] transition-all duration-150"
                    style={{width: `${exportProgress}%`}}
                  />
                </div>
                <div className="text-xs font-mono tabular-nums text-white/80">
                  {exportProgress}%
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- STEP 1: FULL-SCREEN LIVE CAMERA --- */}
        {step === 'camera' && (
          <div className="flex-1 relative flex flex-col min-h-0 bg-black">
            {cameraError === 'none' ? (
              <>
                <div className="flex-1 relative overflow-hidden">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  <canvas
                    ref={overlayCanvasRef}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  />

                  {/* Subtle top status pill inside viewfinder */}
                  <div className="absolute top-3 inset-x-0 flex flex-col items-center gap-1.5 px-4 pointer-events-none">
                    <div
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold backdrop-blur-md transition-colors ${
                        liveDocDetected
                          ? 'bg-emerald-600/90 text-white'
                          : 'bg-black/60 text-white/90'
                      }`}
                    >
                      {cameraStarting
                        ? t.loadingEngine
                        : liveDocDetected
                          ? t.documentDetected
                          : t.holdSteady}
                    </div>
                    {cvStatus === 'loading' && (
                      <div className="px-2.5 py-1 rounded-full bg-black/60 text-[11px] text-white/80 inline-flex items-center gap-1.5">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        {t.loadingEngine}
                      </div>
                    )}
                    {cvStatus === 'failed' && (
                      <div className="px-2.5 py-1 rounded-full bg-amber-600/85 text-[11px] text-white">
                        {t.engineFallback}
                      </div>
                    )}
                  </div>

                  {/* Quick link back to reviewed pages if user already scanned some */}
                  {pages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        stopCamera();
                        setStep('review');
                      }}
                      className="absolute bottom-4 right-4 px-3.5 h-10 rounded-xl bg-black/70 border border-white/25 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-black/85"
                    >
                      <FileText className="w-4 h-4 text-[#f26b1d]" />
                      <span>
                        {pages.length} {t.pagesUnit}
                      </span>
                    </button>
                  )}
                </div>

                {/* Camera Bottom Control Bar */}
                <div className="shrink-0 bg-[#111317] border-t border-white/10 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <div className="max-w-md mx-auto flex items-center justify-between gap-3">
                    {/* Left: Gallery fallback */}
                    <button
                      type="button"
                      onClick={() => galleryFileInputRef.current?.click()}
                      className="min-w-[56px] flex flex-col items-center gap-1 text-[11px] font-semibold text-white/85 hover:text-white"
                    >
                      <span className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center">
                        <Images className="w-5 h-5" />
                      </span>
                      <span>{t.uploadInstead}</span>
                    </button>

                    {/* Torch / Flash (only when supported) */}
                    {torchSupported && (
                      <button
                        type="button"
                        onClick={handleToggleTorch}
                        className={`min-w-[52px] flex flex-col items-center gap-1 text-[11px] font-semibold ${
                          torchOn ? 'text-[#f26b1d]' : 'text-white/85 hover:text-white'
                        }`}
                      >
                        <span
                          className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                            torchOn ? 'bg-[#f26b1d]/25 border border-[#f26b1d]' : 'bg-white/10'
                          }`}
                        >
                          {torchOn ? (
                            <Flashlight className="w-5 h-5" />
                          ) : (
                            <FlashlightOff className="w-5 h-5" />
                          )}
                        </span>
                        <span>{torchOn ? t.flashOn : t.flashOff}</span>
                      </button>
                    )}

                    {/* Primary Shutter Capture Button */}
                    <button
                      type="button"
                      onClick={handleCaptureFrame}
                      disabled={cameraStarting}
                      aria-label={t.capture}
                      className="w-[74px] h-[74px] rounded-full border-4 border-white bg-white/15 p-1.5 flex items-center justify-center active:scale-95 transition-transform disabled:opacity-50"
                    >
                      <span
                        className={`w-full h-full rounded-full transition-colors ${
                          liveDocDetected ? 'bg-emerald-500' : 'bg-[#f26b1d]'
                        }`}
                      />
                    </button>

                    {/* Switch Front/Rear Camera */}
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((prev) =>
                          prev === 'environment' ? 'user' : 'environment',
                        )
                      }
                      className="min-w-[56px] flex flex-col items-center gap-1 text-[11px] font-semibold text-white/85 hover:text-white"
                    >
                      <span className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center">
                        <RefreshCw className="w-5 h-5" />
                      </span>
                      <span>{t.switchCamera}</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              /* Camera Permission Denied / Unsupported Fallback */
              <div className="flex-1 flex items-center justify-center p-6">
                <div className="w-full max-w-sm rounded-2xl bg-[#191c22] border border-white/10 p-6 text-center space-y-5">
                  <div className="w-14 h-14 rounded-2xl bg-[#f26b1d]/15 text-[#f26b1d] flex items-center justify-center mx-auto">
                    <Camera className="w-7 h-7" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold text-white">
                      {cameraError === 'denied'
                        ? t.cameraDeniedTitle
                        : t.title}
                    </h2>
                    <p className="text-sm text-stone-300 leading-relaxed">
                      {cameraError === 'denied'
                        ? t.cameraDeniedBody
                        : t.cameraUnsupported}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => cameraFileInputRef.current?.click()}
                      className="w-full h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white font-bold text-sm inline-flex items-center justify-center gap-2"
                    >
                      <Camera className="w-4 h-4" />
                      {t.useCameraInput}
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryFileInputRef.current?.click()}
                      className="w-full h-11 rounded-xl border border-white/20 text-white hover:bg-white/10 font-semibold text-sm inline-flex items-center justify-center gap-2"
                    >
                      <Images className="w-4 h-4" />
                      {t.chooseFromGallery}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- STEP 2: MANUAL ADJUST & CROP --- */}
        {step === 'crop' && draft && (
          <div className="flex-1 flex flex-col min-h-0 bg-[#0b0d11]">
            <div className="px-4 py-2 text-center text-xs text-stone-300 bg-[#111317] border-b border-white/10 shrink-0">
              {cropNotice ? (
                <span className="text-amber-400 font-medium">{cropNotice}</span>
              ) : (
                <span>{t.cropHint}</span>
              )}
            </div>

            <div className="flex-1 min-h-0">
              <ManualCropStage
                imageUrl={draft.sourceDataUrl}
                imageWidth={draft.sourceWidth}
                imageHeight={draft.sourceHeight}
                corners={draft.corners}
                autoDetected={draft.autoDetected}
                onCornersChange={(corners) => setDraft({...draft, corners})}
              />
            </div>

            <div className="shrink-0 bg-[#111317] border-t border-white/10 px-4 py-3.5 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
              <div className="max-w-lg mx-auto grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(null);
                    setCropNotice('');
                    setStep('camera');
                  }}
                  className="h-12 rounded-xl border border-white/20 text-white hover:bg-white/10 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"
                >
                  <Camera className="w-4 h-4" />
                  <span>{t.retake}</span>
                </button>

                <button
                  type="button"
                  onClick={handleRotateDraft}
                  className="h-12 rounded-xl border border-white/20 text-white hover:bg-white/10 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"
                >
                  <RotateCw className="w-4 h-4" />
                  <span>{t.rotate90}</span>
                </button>

                <button
                  type="button"
                  onClick={handleApplyCrop}
                  className="h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{t.applyCrop}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* --- STEP 3: ENHANCEMENT FILTERS --- */}
        {step === 'filter' && draft && (
          <div className="flex-1 flex flex-col min-h-0 bg-[#0b0d11]">
            <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden">
              <img
                src={draft.filteredDataUrl}
                alt="Enhanced scan preview"
                className="max-w-full max-h-full object-contain rounded-lg shadow-2xl bg-white"
              />
            </div>

            <div className="shrink-0 bg-[#111317] border-t border-white/10 px-4 py-3.5 space-y-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <div className="max-w-xl mx-auto space-y-3.5">
                {/* Filter Chips Row */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {filterOptions.map((opt) => {
                    const active = draft.filter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDraft({...draft, filter: opt.id})}
                        className={`h-10 px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                          active
                            ? 'bg-[#f26b1d] border-[#f26b1d] text-white'
                            : 'bg-white/5 border-white/15 text-stone-200 hover:bg-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Brightness & Contrast Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] font-semibold text-stone-300 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <SlidersHorizontal className="w-3 h-3" />
                        {t.brightness}
                      </span>
                      <span>{draft.brightness > 0 ? `+${draft.brightness}` : draft.brightness}</span>
                    </div>
                    <input
                      type="range"
                      min={-50}
                      max={50}
                      value={draft.brightness}
                      onChange={(e) =>
                        setDraft({...draft, brightness: Number(e.target.value)})
                      }
                      className="w-full accent-[#f26b1d]"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] font-semibold text-stone-300 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        {t.contrast}
                      </span>
                      <span>{draft.contrast > 0 ? `+${draft.contrast}` : draft.contrast}</span>
                    </div>
                    <input
                      type="range"
                      min={-50}
                      max={50}
                      value={draft.contrast}
                      onChange={(e) =>
                        setDraft({...draft, contrast: Number(e.target.value)})
                      }
                      className="w-full accent-[#f26b1d]"
                    />
                  </label>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStep('crop')}
                    className="h-12 px-4 rounded-xl border border-white/20 text-white hover:bg-white/10 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Crop className="w-4 h-4" />
                    <span>{t.adjustCrop}</span>
                  </button>

                  {(draft.brightness !== 0 || draft.contrast !== 0) && (
                    <button
                      type="button"
                      onClick={() => setDraft({...draft, brightness: 0, contrast: 0})}
                      className="h-12 px-3 rounded-xl border border-white/15 text-stone-300 hover:bg-white/10 text-xs font-semibold shrink-0"
                    >
                      {t.resetSliders}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleSaveCurrentPage}
                    className="flex-1 h-12 px-4 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white font-bold text-sm inline-flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4" />
                    <span>{t.savePage}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* --- STEP 4: MULTI-PAGE REVIEW & EXPORT --- */}
        {step === 'review' && (
          <div className="flex-1 flex flex-col min-h-0 bg-[#111317]">
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="max-w-3xl mx-auto space-y-5">
                {pages.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/20 p-10 text-center space-y-4">
                    <p className="text-sm text-stone-300">{t.emptyPages}</p>
                    <button
                      type="button"
                      onClick={() => setStep('camera')}
                      className="px-5 h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white font-bold text-sm inline-flex items-center gap-2"
                    >
                      <Camera className="w-4 h-4" />
                      {t.addAnotherPage}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                    {pages.map((p, idx) => (
                      <div
                        key={p.id}
                        className="rounded-xl bg-[#191c22] border border-white/10 overflow-hidden flex flex-col"
                      >
                        <div className="relative aspect-[3/4] bg-white p-1.5 flex items-center justify-center">
                          <img
                            src={p.filteredDataUrl}
                            alt={`${t.pageLabel} ${idx + 1}`}
                            className="w-full h-full object-contain"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/75 text-white text-[11px] font-mono font-bold tabular-nums">
                            {idx + 1}
                          </span>
                        </div>

                        <div className="p-2 space-y-1.5">
                          <div className="grid grid-cols-3 gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMovePage(idx, -1)}
                              aria-label={t.movePrev}
                              className="h-9 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === pages.length - 1}
                              onClick={() => handleMovePage(idx, 1)}
                              aria-label={t.moveNext}
                              className="h-9 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePage(p.id)}
                              aria-label={t.deletePage}
                              className="h-9 rounded-lg bg-red-500/20 hover:bg-red-500/35 text-red-300 flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() => handleEditPageCrop(p)}
                              className="h-8 rounded-lg border border-white/15 hover:bg-white/10 text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                            >
                              <Crop className="w-3 h-3" />
                              {t.reCrop}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditPageFilter(p)}
                              className="h-8 rounded-lg border border-white/15 hover:bg-white/10 text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                            >
                              <Sparkles className="w-3 h-3" />
                              {t.editFilter}
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}

                    {/* Add Another Page Tile */}
                    <button
                      type="button"
                      onClick={() => setStep('camera')}
                      className="rounded-xl border-2 border-dashed border-white/25 hover:border-[#f26b1d] bg-white/5 hover:bg-[#f26b1d]/10 flex flex-col items-center justify-center gap-2 p-4 min-h-[200px] transition-colors text-center"
                    >
                      <span className="w-11 h-11 rounded-xl bg-[#f26b1d]/20 text-[#f26b1d] flex items-center justify-center">
                        <FilePlus2 className="w-5 h-5" />
                      </span>
                      <span className="text-xs font-bold text-white">
                        {t.addAnotherPage}
                      </span>
                    </button>
                  </div>
                )}

                {/* Output Mode Selector */}
                {pages.length > 0 && (
                  <div className="space-y-2.5 pt-2">
                    <div className="text-xs font-semibold text-stone-400">
                      {t.outputFormat}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setOutputMode('pdf')}
                        className={`p-3.5 rounded-xl border-2 text-left transition-colors flex items-start gap-3 ${
                          outputMode === 'pdf'
                            ? 'border-[#f26b1d] bg-[#f26b1d]/15'
                            : 'border-white/10 bg-[#191c22]'
                        }`}
                      >
                        <FileText className="w-5 h-5 text-[#f26b1d] shrink-0 mt-0.5" />
                        <div>
                          <div className="text-sm font-bold text-white">{t.outputPdf}</div>
                          <div className="text-xs text-stone-400 mt-0.5">{t.outputPdfSub}</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setOutputMode('images')}
                        className={`p-3.5 rounded-xl border-2 text-left transition-colors flex items-start gap-3 ${
                          outputMode === 'images'
                            ? 'border-[#f26b1d] bg-[#f26b1d]/15'
                            : 'border-white/10 bg-[#191c22]'
                        }`}
                      >
                        <ImageIcon className="w-5 h-5 text-[#f26b1d] shrink-0 mt-0.5" />
                        <div>
                          <div className="text-sm font-bold text-white">{t.outputImages}</div>
                          <div className="text-xs text-stone-400 mt-0.5">{t.outputImagesSub}</div>
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {exportError && (
                  <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-xs text-red-200 font-medium">
                    {exportError}
                  </div>
                )}
              </div>
            </div>

            {/* Sticky Bottom Bar */}
            <div className="shrink-0 bg-[#191c22] border-t border-white/10 px-4 py-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <div className="max-w-3xl mx-auto flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep('camera')}
                  className="h-12 px-5 rounded-xl border border-white/20 text-white hover:bg-white/10 font-semibold text-sm inline-flex items-center justify-center gap-2 sm:w-auto"
                >
                  <FilePlus2 className="w-4 h-4" />
                  {t.addAnotherPage}
                </button>

                <button
                  type="button"
                  disabled={pages.length === 0 || busy}
                  onClick={handleFinalize}
                  className="flex-1 h-12 px-6 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-50 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
                >
                  <Check className="w-5 h-5" />
                  {t.done} ({pages.length} {t.pagesUnit})
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
