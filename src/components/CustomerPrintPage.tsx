import React, {useEffect, useMemo, useState} from 'react';
import {
  Banknote,
  Camera,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Minus,
  Moon,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {getFriendlyHindiError} from '../lib/firebase';
import {
  formatBytesHindi,
  processImageForPrint,
  type ProcessedImageResult,
} from '../lib/imageTools';
import {
  getPublicShopConfig,
  isValidShopId,
  normalizeUploadMime,
  submitPrintOrder,
  uploadCustomerFile,
} from '../lib/ordersService';
import {
  DEFAULT_SHOP_CONFIG,
  MAX_UPLOAD_BYTES,
  type PaymentMethod,
  type ShopPublicConfig,
} from '../types';
import {QrCodeCanvas} from './QrCodeCanvas';
import {ScannerModule, type ScanCompleteResult} from './scanner/ScannerModule';
import {SmartIdMaker} from './SmartIdMaker';

interface CustomerPrintPageProps {
  shopId: string;
  darkMode: boolean;
  onToggleDark: () => void;
  onNavigate: (path: string) => void;
}

type PrintToolMode = 'document' | 'id-maker';

interface SubmittedReceipt {
  orderNumber: string;
  extraOrderNumbers?: string[];
  name: string;
  fileName: string;
  pages: number;
  copies: number;
  color: boolean;
  total: number;
  payMethod: PaymentMethod;
}

export function CustomerPrintPage({
  shopId,
  darkMode,
  onToggleDark,
  onNavigate,
}: CustomerPrintPageProps) {
  const [shopStatus, setShopStatus] = useState<'loading' | 'ready' | 'missing'>(
    'loading',
  );
  const [shopConfig, setShopConfig] =
    useState<ShopPublicConfig>(DEFAULT_SHOP_CONFIG);
  const [mode, setMode] = useState<PrintToolMode>('document');

  // Form fields
  const [customerName, setCustomerName] = useState('');
  const [rawFile, setRawFile] = useState<File | null>(null);
  const [autoEnhance, setAutoEnhance] = useState(false);
  const [processedImg, setProcessedImg] = useState<ProcessedImageResult | null>(
    null,
  );
  const [processingImg, setProcessingImg] = useState(false);
  const [compareView, setCompareView] = useState<'after' | 'before' | 'split'>(
    'split',
  );

  // Smart ID Maker output
  const [idSheetFile, setIdSheetFile] = useState<File | null>(null);
  const [idSheetPreviewUrl, setIdSheetPreviewUrl] = useState<string | null>(
    null,
  );

  // Camera Document Scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedBatch, setScannedBatch] = useState<{
    files: File[];
    previewUrls: string[];
  } | null>(null);
  const [skipAutoEnhanceOnce, setSkipAutoEnhanceOnce] = useState(false);

  // Print options
  const [pages, setPages] = useState(1);
  const [copies, setCopies] = useState(1);
  const [color, setColor] = useState(false);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<SubmittedReceipt | null>(null);

  // Fetch this specific shop's rates & UPI config from Firestore (/shops/{shopId})
  useEffect(() => {
    let cancelled = false;
    const cleanId = shopId.trim();
    if (!cleanId || !isValidShopId(cleanId)) {
      setShopStatus('missing');
      return;
    }

    setShopStatus('loading');
    getPublicShopConfig(cleanId)
      .then((res) => {
        if (cancelled) return;
        if (!res.exists) {
          setShopStatus('missing');
          return;
        }
        setShopConfig(res.config);
        setPayMethod(res.config.upiId.trim() ? 'UPI' : 'CASH');
        setShopStatus('ready');
      })
      .catch(() => {
        if (!cancelled) {
          setShopStatus('missing');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [shopId]);

  // Process image (4G compression + optional Auto Enhance) whenever image or toggle changes
  useEffect(() => {
    if (!rawFile || !rawFile.type.startsWith('image/')) {
      setProcessedImg(null);
      return;
    }

    if (skipAutoEnhanceOnce && !autoEnhance) {
      const url = URL.createObjectURL(rawFile);
      setProcessedImg({
        originalPreviewUrl: url,
        processedPreviewUrl: url,
        file: rawFile,
        originalBytes: rawFile.size,
        compressedBytes: rawFile.size,
      });
      setProcessingImg(false);
      return () => {
        URL.revokeObjectURL(url);
      };
    }

    let cancelled = false;
    setProcessingImg(true);
    setError('');

    processImageForPrint(rawFile, autoEnhance)
      .then((res) => {
        if (!cancelled) {
          setProcessedImg(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'फ़ोटो प्रोसेस करने में त्रुटि हुई।',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setProcessingImg(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rawFile, autoEnhance, skipAutoEnhanceOnce]);

  const activeRate = color ? shopConfig.colorRate : shopConfig.bwRate;
  const totalAmount = useMemo(() => {
    return Math.max(1, pages * copies * activeRate);
  }, [pages, copies, activeRate]);

  const upiLink = useMemo(() => {
    if (!shopConfig.upiId.trim()) return '';
    const params = new URLSearchParams({
      pa: shopConfig.upiId.trim(),
      pn: shopConfig.shopName.trim(),
      am: totalAmount.toFixed(2),
      cu: 'INR',
      tn: 'Smart QR Print',
    });
    return `upi://pay?${params.toString()}`;
  }, [shopConfig.upiId, shopConfig.shopName, totalAmount]);

  const activeFileToUpload: File | null = useMemo(() => {
    if (mode === 'id-maker') {
      return idSheetFile;
    }
    if (!rawFile) return null;
    if (rawFile.type.startsWith('image/')) {
      return processedImg?.file ?? rawFile;
    }
    return rawFile;
  }, [mode, idSheetFile, rawFile, processedImg]);

  const handleSelectDocument = (file: File) => {
    setError('');
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('फ़ाइल 20 MB से बड़ी है। कृपया 20 MB से छोटी फ़ाइल चुनें।');
      return;
    }
    const normalizedMime = normalizeUploadMime(file);
    if (!normalizedMime) {
      setError('कृपया केवल JPG, PNG, WebP फ़ोटो या PDF फ़ाइल चुनें।');
      return;
    }
    setScannedBatch(null);
    setSkipAutoEnhanceOnce(false);
    setRawFile(file);
    if (normalizedMime.startsWith('image/')) {
      setPages(1);
    }
  };

  const handleScanComplete = (result: ScanCompleteResult) => {
    setError('');
    setMode('document');
    setAutoEnhance(false);

    if (result.outputMode === 'pdf' || result.files.length === 1) {
      setScannedBatch(null);
      const file = result.files[0];
      setSkipAutoEnhanceOnce(file.type.startsWith('image/'));
      setRawFile(file);
      setPages(Math.max(1, result.pageCount));
      return;
    }

    // Multiple individual scanned JPEG images
    setRawFile(null);
    setProcessedImg(null);
    setSkipAutoEnhanceOnce(false);
    setScannedBatch({
      files: result.files,
      previewUrls: result.previewUrls,
    });
    setPages(result.files.length);
  };

  const handleRemoveScannedBatchItem = (idx: number) => {
    setScannedBatch((prev) => {
      if (!prev) return null;
      const nextFiles = prev.files.filter((_, i) => i !== idx);
      const nextPreviews = prev.previewUrls.filter((_, i) => i !== idx);
      if (nextFiles.length === 0) {
        setPages(1);
        return null;
      }
      if (nextFiles.length === 1) {
        setSkipAutoEnhanceOnce(true);
        setRawFile(nextFiles[0]);
        setPages(1);
        return null;
      }
      setPages(nextFiles.length);
      return {files: nextFiles, previewUrls: nextPreviews};
    });
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanName = customerName.trim();
    if (!cleanName) {
      setError('कृपया अपना नाम लिखें।');
      return;
    }

    // Handle multi-image batch from Document Scanner ("Individual images")
    if (mode === 'document' && scannedBatch && scannedBatch.files.length > 0) {
      setSubmitting(true);
      setUploadProgress(5);
      try {
        const orderNumbers: string[] = [];
        const totalFiles = scannedBatch.files.length;
        const perImageTotal = Math.max(1, copies * activeRate);

        for (let i = 0; i < totalFiles; i++) {
          const imgFile = scannedBatch.files[i];
          const basePct = (i / totalFiles) * 100;
          const span = 100 / totalFiles;
          const uploaded = await uploadCustomerFile(shopId, imgFile, (pct) =>
            setUploadProgress(Math.min(99, Math.round(basePct + (pct / 100) * span))),
          );
          const {orderNumber} = await submitPrintOrder(shopId, {
            name: cleanName,
            upload: uploaded,
            pages: 1,
            copies,
            color,
            total: perImageTotal,
            payMethod,
          });
          orderNumbers.push(orderNumber);
        }

        setUploadProgress(100);
        setReceipt({
          orderNumber: orderNumbers[0],
          extraOrderNumbers: orderNumbers.slice(1),
          name: cleanName,
          fileName: `${totalFiles} स्कैन की गई फ़ोटो`,
          pages: totalFiles,
          copies,
          color,
          total: perImageTotal * totalFiles,
          payMethod,
        });
      } catch (err) {
        setError(
          err instanceof Error && /[\u0900-\u097F]/.test(err.message)
            ? err.message
            : getFriendlyHindiError(err),
        );
      } finally {
        setSubmitting(false);
        setUploadProgress(0);
      }
      return;
    }

    if (!activeFileToUpload) {
      setError(
        mode === 'id-maker'
          ? 'कृपया पहले "प्रिंट-रेडी A4 ID शीट तैयार करें" बटन दबाएँ।'
          : 'कृपया प्रिंट करने के लिए फ़ोटो/PDF चुनें या दस्तावेज़ स्कैन करें।',
      );
      return;
    }

    setSubmitting(true);
    setUploadProgress(5);
    try {
      const uploaded = await uploadCustomerFile(
        shopId,
        activeFileToUpload,
        (pct) => setUploadProgress(pct),
      );
      const {orderNumber} = await submitPrintOrder(shopId, {
        name: cleanName,
        upload: uploaded,
        pages,
        copies,
        color,
        total: totalAmount,
        payMethod,
      });

      setReceipt({
        orderNumber,
        name: cleanName,
        fileName: uploaded.fileName,
        pages,
        copies,
        color,
        total: totalAmount,
        payMethod,
      });
    } catch (err) {
      setError(
        err instanceof Error && /[\u0900-\u097F]/.test(err.message)
          ? err.message
          : getFriendlyHindiError(err),
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(0);
    }
  };

  const handleStartNewOrder = () => {
    setReceipt(null);
    setRawFile(null);
    setProcessedImg(null);
    setScannedBatch(null);
    setSkipAutoEnhanceOnce(false);
    setIdSheetFile(null);
    setIdSheetPreviewUrl(null);
    setPages(1);
    setCopies(1);
    setAutoEnhance(false);
    setError('');
  };

  // --- Loading Shop Info ---
  if (shopStatus === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8f7f5] dark:bg-[#111317] text-stone-600 dark:text-stone-400 text-sm">
        दुकान की जानकारी लोड हो रही है...
      </div>
    );
  }

  // --- Missing or Invalid Shop QR Link ---
  if (shopStatus === 'missing') {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
        <header className="sticky top-0 z-30 h-14 border-b border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-[#191c22]/95 backdrop-blur-sm">
          <div className="max-w-5xl mx-auto px-4 h-full flex items-center justify-between gap-4">
            <span className="text-base font-bold tracking-tight">
              Smart QR Print
            </span>
            <button
              type="button"
              onClick={onToggleDark}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300"
              aria-label={darkMode ? 'लाइट मोड' : 'डार्क मोड'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 sm:p-8 text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center mx-auto">
              <QrCode className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
                दुकान का सही QR कोड स्कैन करें
              </h1>
              <p className="text-sm text-stone-600 dark:text-stone-400 mt-2 leading-relaxed">
                यह लिंक किसी सक्रिय प्रिंट दुकान से जुड़ा नहीं है। कृपया प्रिंट शॉप काउंटर पर लगा QR कोड अपने फ़ोन कैमरे से स्कैन करें।
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="w-full h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white font-semibold text-sm transition-colors"
            >
              शॉप ओनर डैशबोर्ड पर जाएँ
            </button>
          </div>
        </main>
      </div>
    );
  }

  // --- Confirmation Screen ("ऑर्डर भेज दिया ✓") ---
  if (receipt) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
        <header className="sticky top-0 z-30 h-14 border-b border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-[#191c22]/95 backdrop-blur-sm">
          <div className="max-w-5xl mx-auto px-4 h-full flex items-center justify-between gap-4">
            <span className="text-base font-bold truncate">
              {shopConfig.shopName}
            </span>
            <button
              type="button"
              onClick={onToggleDark}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300"
              aria-label={darkMode ? 'लाइट मोड' : 'डार्क मोड'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-lg rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 sm:p-8 text-center space-y-6">
            <div className="w-16 h-16 rounded-2xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>

            <div>
              <h1 className="text-2xl font-bold text-stone-900 dark:text-stone-100">
                ऑर्डर भेज दिया ✓
              </h1>
              <p className="text-sm text-stone-600 dark:text-stone-400 mt-1.5">
                काउंटर पर नीचे दिया गया ऑर्डर नंबर बताकर अपना प्रिंट प्राप्त करें।
              </p>
            </div>

            <div className="py-5 px-4 rounded-2xl bg-orange-50 dark:bg-[#f26b1d]/10 border border-orange-200 dark:border-[#f26b1d]/30">
              <div className="text-xs font-semibold text-stone-600 dark:text-stone-300">
                {receipt.extraOrderNumbers && receipt.extraOrderNumbers.length > 0
                  ? 'आपके ऑर्डर नंबर'
                  : 'आपका ऑर्डर नंबर'}
              </div>
              <div className="text-3xl sm:text-4xl font-bold font-mono tracking-wider text-[#f26b1d] tabular-nums mt-1">
                {receipt.orderNumber}
              </div>
              {receipt.extraOrderNumbers && receipt.extraOrderNumbers.length > 0 && (
                <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                  {receipt.extraOrderNumbers.map((num) => (
                    <span
                      key={num}
                      className="px-2.5 py-0.5 rounded-lg bg-white/80 dark:bg-[#191c22] border border-orange-200 dark:border-[#f26b1d]/40 font-mono text-xs font-bold text-[#f26b1d] tabular-nums"
                    >
                      {num}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Order Summary */}
            <div className="text-left rounded-xl border border-stone-200 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800 text-sm">
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-stone-500 dark:text-stone-400">नाम</span>
                <span className="font-semibold">{receipt.name}</span>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-stone-500 dark:text-stone-400">फ़ाइल</span>
                <span className="font-semibold truncate max-w-[60%]">
                  {receipt.fileName}
                </span>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-stone-500 dark:text-stone-400">विवरण</span>
                <span className="font-semibold tabular-nums">
                  {receipt.pages} पेज × {receipt.copies} कॉपी ·{' '}
                  {receipt.color ? 'रंगीन' : 'ब्लैक एंड व्हाइट'}
                </span>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-stone-500 dark:text-stone-400">
                  कुल राशि ({receipt.payMethod === 'UPI' ? 'UPI' : 'कैश'})
                </span>
                <span className="font-mono font-bold text-base text-[#f26b1d] tabular-nums">
                  ₹{receipt.total}
                </span>
              </div>
            </div>

            {/* Privacy Assurance */}
            <div className="flex items-start gap-2.5 text-left p-3.5 rounded-xl bg-stone-50 dark:bg-[#111317] border border-stone-200 dark:border-stone-800">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                <strong>गोपनीयता सुरक्षा:</strong> प्रिंट पूरा होते ही आपकी फ़ाइल सर्वर से स्थायी रूप से हटा दी जाती है। अप्रिंटेड फ़ाइलें भी 24 घंटे में स्वतः डिलीट हो जाती हैं।
              </p>
            </div>

            <button
              type="button"
              onClick={handleStartNewOrder}
              className="w-full h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              नया प्रिंट ऑर्डर भेजें
            </button>
          </div>
        </main>
      </div>
    );
  }

  // --- Main Customer Print Form (/print) ---
  return (
    <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
      {/* Compact Mobile-First Sticky Top Bar (<= 56px, well within 15% mobile cap) */}
      <header className="sticky top-0 z-30 h-14 border-b border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-[#191c22]/95 backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-4 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#f26b1d] text-white flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4" />
            </span>
            <span className="text-base font-bold tracking-tight truncate">
              {shopConfig.shopName}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
              aria-label={darkMode ? 'लाइट मोड' : 'डार्क मोड'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-3 h-10 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
            >
              शॉप लॉग-इन
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-5 sm:py-8 pb-10">
        {/* Intro Heading + Rates Line */}
        <div className="mb-5">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            फ़ोटो या PDF भेजें और तुरंत प्रिंट पाएं
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-stone-500 dark:text-stone-400 tabular-nums">
            <span>ब्लैक एंड व्हाइट: ₹{shopConfig.bwRate}/पेज</span>
            <span aria-hidden="true">·</span>
            <span>रंगीन: ₹{shopConfig.colorRate}/पेज</span>
            <span aria-hidden="true">·</span>
            <span>बिना लॉग-इन सीधे प्रिंट</span>
          </div>
        </div>

        <form
          onSubmit={handleSubmitOrder}
          className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start"
        >
          {/* LEFT / PRIMARY COLUMN: Name, Mode Switch, Upload / Smart ID Maker */}
          <div className="space-y-5 min-w-0">
            {/* Step 1: Customer Name */}
            <section className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5">
              <label
                htmlFor="customer-name"
                className="block text-sm font-bold text-stone-900 dark:text-stone-100 mb-2"
              >
                1. आपका नाम
              </label>
              <input
                id="customer-name"
                type="text"
                maxLength={80}
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="अपना नाम लिखें (जैसे: राहुल शर्मा)"
                className="w-full h-12 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-base focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </section>

            {/* Step 2: Document Upload OR Smart ID Maker */}
            <section className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  2. दस्तावेज़ चुनें
                </h2>

                {/* Segmented Mode Switcher */}
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-100 dark:bg-[#111317]">
                  <button
                    type="button"
                    onClick={() => setMode('document')}
                    className={`h-10 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      mode === 'document'
                        ? 'bg-white dark:bg-[#191c22] text-[#f26b1d] shadow-xs'
                        : 'text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    फ़ोटो / PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('id-maker');
                      setPages(1);
                    }}
                    className={`h-10 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      mode === 'id-maker'
                        ? 'bg-white dark:bg-[#191c22] text-[#f26b1d] shadow-xs'
                        : 'text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    स्मार्ट ID मेकर
                  </button>
                </div>
              </div>

              {mode === 'document' ? (
                <div className="space-y-4">
                  {scannedBatch && scannedBatch.files.length > 0 ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-stone-50 dark:bg-[#111317] border border-stone-200 dark:border-stone-800">
                        <div>
                          <div className="text-sm font-bold text-stone-900 dark:text-stone-100">
                            {scannedBatch.files.length} स्कैन किए गए पेज तैयार हैं
                          </div>
                          <div className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                            कुल साइज़:{' '}
                            {formatBytesHindi(
                              scannedBatch.files.reduce((acc, f) => acc + f.size, 0),
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setScannerOpen(true)}
                            className="px-3 h-9 rounded-lg border border-[#f26b1d] text-[#f26b1d] hover:bg-[#f26b1d]/10 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            दोबारा स्कैन
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setScannedBatch(null);
                              setPages(1);
                            }}
                            className="px-3 h-9 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap"
                          >
                            हटाएँ
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                        {scannedBatch.previewUrls.map((url, idx) => (
                          <div
                            key={`${idx}_${scannedBatch.files[idx]?.name ?? ''}`}
                            className="relative rounded-xl border border-stone-200 dark:border-stone-800 bg-white overflow-hidden aspect-[3/4] p-1"
                          >
                            <img
                              src={url}
                              alt={`स्कैन पेज ${idx + 1}`}
                              className="w-full h-full object-contain"
                            />
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-mono font-bold">
                              {idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveScannedBatchItem(idx)}
                              aria-label="पेज हटाएँ"
                              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-red-600/90 text-white flex items-center justify-center hover:bg-red-700"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : !rawFile ? (
                    <div className="space-y-3">
                      <label className="flex flex-col items-center justify-center gap-3 p-7 rounded-2xl border-2 border-dashed border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] hover:border-[#f26b1d] cursor-pointer transition-colors text-center min-h-[168px]">
                        <div className="w-14 h-14 rounded-2xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center">
                          <Upload className="w-7 h-7" />
                        </div>
                        <div>
                          <div className="text-base font-bold text-stone-900 dark:text-stone-100">
                            फ़ोटो या PDF अपलोड करने के लिए टैप करें
                          </div>
                          <div className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                            JPG, PNG, WebP या PDF · अधिकतम साइज़ 20 MB
                          </div>
                        </div>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleSelectDocument(f);
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => setScannerOpen(true)}
                        className="w-full h-13 px-4 rounded-2xl border-2 border-[#f26b1d] bg-orange-50/70 dark:bg-[#f26b1d]/10 hover:bg-orange-100/80 dark:hover:bg-[#f26b1d]/20 text-[#f26b1d] font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2.5 transition-colors"
                      >
                        <Camera className="w-5 h-5" />
                        <span>दस्तावेज़ स्कैन करें (Scan Document)</span>
                      </button>
                      <p className="text-[11px] text-center text-stone-500 dark:text-stone-400 -mt-1">
                        कैमरे से फ़ोटो लें — ऑटो किनारे पहचान, क्रॉप, फ़िल्टर और A4 PDF बनाएं
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* File Header Row */}
                      <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-stone-50 dark:bg-[#111317] border border-stone-200 dark:border-stone-800">
                        <div className="flex items-center gap-3 min-w-0">
                          {rawFile.type === 'application/pdf' ? (
                            <FileText className="w-6 h-6 text-red-500 shrink-0" />
                          ) : (
                            <ImageIcon className="w-6 h-6 text-[#f26b1d] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-bold truncate">
                              {rawFile.name}
                            </div>
                            <div className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                              {processedImg && !skipAutoEnhanceOnce ? (
                                <>
                                  4G कम्प्रेशन: {formatBytesHindi(processedImg.originalBytes)} →{' '}
                                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                    {formatBytesHindi(processedImg.compressedBytes)}
                                  </span>
                                </>
                              ) : (
                                formatBytesHindi(rawFile.size)
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setScannerOpen(true)}
                            className="px-2.5 h-9 rounded-lg border border-[#f26b1d] text-[#f26b1d] hover:bg-[#f26b1d]/10 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            स्कैन
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRawFile(null);
                              setProcessedImg(null);
                              setSkipAutoEnhanceOnce(false);
                            }}
                            className="px-3 h-9 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap"
                          >
                            बदलें
                          </button>
                        </div>
                      </div>

                      {/* Image Auto Enhance Toggle + Before/After Preview */}
                      {rawFile.type.startsWith('image/') && (
                        <div className="space-y-3">
                          <label className="flex items-center justify-between gap-4 p-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#111317] cursor-pointer">
                            <div className="flex items-center gap-3">
                              <Sparkles className="w-5 h-5 text-[#f26b1d] shrink-0" />
                              <div>
                                <div className="text-sm font-bold text-stone-900 dark:text-stone-100">
                                  ऑटो एन्हांस (Auto Enhance)
                                </div>
                                <div className="text-xs text-stone-500 dark:text-stone-400">
                                  चमक, कॉन्ट्रास्ट और शार्पनेस बढ़ाकर प्रिंट साफ़ करें
                                </div>
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={autoEnhance}
                              onChange={(e) => setAutoEnhance(e.target.checked)}
                              className="w-5 h-5 accent-[#f26b1d] rounded"
                            />
                          </label>

                          {processingImg ? (
                            <div className="h-52 rounded-xl bg-stone-100 dark:bg-[#111317] flex items-center justify-center text-sm text-stone-500">
                              फ़ोटो एन्हांस और कम्प्रैस हो रही है...
                            </div>
                          ) : processedImg ? (
                            <div className="space-y-2.5">
                              {autoEnhance && (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                                    पहले / बाद में प्रीव्यू
                                  </span>
                                  <div className="inline-flex gap-1 p-0.5 rounded-lg bg-stone-100 dark:bg-[#111317]">
                                    {(
                                      [
                                        {id: 'split', label: 'दोनों देखें'},
                                        {id: 'before', label: 'असली'},
                                        {id: 'after', label: 'एन्हांस'},
                                      ] as const
                                    ).map((v) => (
                                      <button
                                        key={v.id}
                                        type="button"
                                        onClick={() => setCompareView(v.id)}
                                        className={`px-2.5 h-8 rounded-md text-xs font-semibold transition-colors ${
                                          compareView === v.id
                                            ? 'bg-white dark:bg-[#191c22] text-[#f26b1d] shadow-xs'
                                            : 'text-stone-600 dark:text-stone-400'
                                        }`}
                                      >
                                        {v.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {autoEnhance && compareView === 'split' ? (
                                <div className="grid grid-cols-2 gap-3">
                                  <div className="space-y-1 text-center">
                                    <div className="text-xs font-semibold text-stone-500">
                                      पहले (असली)
                                    </div>
                                    <img
                                      src={processedImg.originalPreviewUrl}
                                      alt="असली फ़ोटो"
                                      referrerPolicy="no-referrer"
                                      className="w-full h-52 object-contain rounded-xl border border-stone-200 dark:border-stone-800 bg-white"
                                    />
                                  </div>
                                  <div className="space-y-1 text-center">
                                    <div className="text-xs font-semibold text-[#f26b1d]">
                                      बाद में (ऑटो एन्हांस)
                                    </div>
                                    <img
                                      src={processedImg.processedPreviewUrl}
                                      alt="एन्हांस की गई फ़ोटो"
                                      referrerPolicy="no-referrer"
                                      className="w-full h-52 object-contain rounded-xl border-2 border-[#f26b1d] bg-white"
                                    />
                                  </div>
                                </div>
                              ) : (
                                <div className="flex justify-center">
                                  <img
                                    src={
                                      autoEnhance && compareView === 'before'
                                        ? processedImg.originalPreviewUrl
                                        : processedImg.processedPreviewUrl
                                    }
                                    alt="दस्तावेज़ प्रीव्यू"
                                    referrerPolicy="no-referrer"
                                    className="max-h-72 rounded-xl border border-stone-200 dark:border-stone-800 bg-white object-contain"
                                  />
                                </div>
                              )}
                            </div>
                          ) : null}
                        </div>
                      )}

                      {rawFile.type === 'application/pdf' && (
                        <div className="p-4 rounded-xl bg-stone-50 dark:bg-[#111317] border border-stone-200 dark:border-stone-800 text-xs text-stone-600 dark:text-stone-400">
                          PDF दस्तावेज़ चयनित है। कृपया नीचे अपने PDF में मौजूद कुल पेजों की संख्या चुनें।
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <SmartIdMaker
                  readyPreviewUrl={idSheetPreviewUrl}
                  onSheetReady={(file, previewUrl) => {
                    setIdSheetFile(file);
                    setIdSheetPreviewUrl(previewUrl);
                    setPages(1);
                  }}
                  onClearSheet={() => {
                    setIdSheetFile(null);
                    setIdSheetPreviewUrl(null);
                  }}
                />
              )}
            </section>
          </div>

          {/* RIGHT / SECOND COLUMN: Print Options, Live Price, Payment & Submit */}
          <div className="space-y-5">
            {/* Step 3: Pages, Copies, B/W or Color */}
            <section className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5 space-y-5">
              <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                3. प्रिंट विकल्प और कुल कीमत
              </h2>

              {/* Pages & Copies Steppers */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="pages-input"
                    className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5"
                  >
                    पेज संख्या
                  </label>
                  <div className="flex items-center rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setPages((p) => Math.max(1, p - 1))}
                      className="min-w-[44px] h-11 flex items-center justify-center text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800"
                      aria-label="पेज घटाएँ"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      id="pages-input"
                      type="number"
                      min={1}
                      max={500}
                      value={pages}
                      onChange={(e) =>
                        setPages(
                          Math.min(500, Math.max(1, Number(e.target.value) || 1)),
                        )
                      }
                      className="w-full h-11 text-center bg-transparent font-mono font-bold tabular-nums text-base focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setPages((p) => Math.min(500, p + 1))}
                      className="min-w-[44px] h-11 flex items-center justify-center text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800"
                      aria-label="पेज बढ़ाएँ"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="copies-input"
                    className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5"
                  >
                    कॉपी संख्या
                  </label>
                  <div className="flex items-center rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setCopies((c) => Math.max(1, c - 1))}
                      className="min-w-[44px] h-11 flex items-center justify-center text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800"
                      aria-label="कॉपी घटाएँ"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      id="copies-input"
                      type="number"
                      min={1}
                      max={200}
                      value={copies}
                      onChange={(e) =>
                        setCopies(
                          Math.min(200, Math.max(1, Number(e.target.value) || 1)),
                        )
                      }
                      className="w-full h-11 text-center bg-transparent font-mono font-bold tabular-nums text-base focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setCopies((c) => Math.min(200, c + 1))}
                      className="min-w-[44px] h-11 flex items-center justify-center text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800"
                      aria-label="कॉपी बढ़ाएँ"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* B/W vs Color Selector */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setColor(false)}
                  className={`p-3.5 rounded-xl border-2 text-left transition-colors ${
                    !color
                      ? 'border-[#f26b1d] bg-orange-50/70 dark:bg-[#f26b1d]/10'
                      : 'border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#111317]'
                  }`}
                >
                  <div className="text-sm font-bold text-stone-900 dark:text-stone-100">
                    ब्लैक एंड व्हाइट
                  </div>
                  <div className="text-xs font-mono font-semibold text-stone-600 dark:text-stone-400 tabular-nums mt-0.5">
                    ₹{shopConfig.bwRate} / पेज
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setColor(true)}
                  className={`p-3.5 rounded-xl border-2 text-left transition-colors ${
                    color
                      ? 'border-[#f26b1d] bg-orange-50/70 dark:bg-[#f26b1d]/10'
                      : 'border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#111317]'
                  }`}
                >
                  <div className="text-sm font-bold text-stone-900 dark:text-stone-100">
                    रंगीन (Color)
                  </div>
                  <div className="text-xs font-mono font-semibold text-[#f26b1d] tabular-nums mt-0.5">
                    ₹{shopConfig.colorRate} / पेज
                  </div>
                </button>
              </div>

              {/* Live Price Summary */}
              <div className="pt-4 border-t border-stone-200 dark:border-stone-800 flex items-center justify-between">
                <div>
                  <div className="text-xs text-stone-500 dark:text-stone-400">
                    कुल देय राशि
                  </div>
                  <div className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                    {pages} पेज × {copies} कॉपी × ₹{activeRate}
                  </div>
                </div>
                <div className="text-3xl font-bold font-mono text-[#f26b1d] tabular-nums">
                  ₹{totalAmount}
                </div>
              </div>
            </section>

            {/* Step 4: Payment Choice (UPI or Cash) */}
            <section className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5 space-y-4">
              <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                4. भुगतान का तरीका
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPayMethod('UPI')}
                  className={`h-12 px-3 rounded-xl border-2 inline-flex items-center justify-center gap-2 text-sm font-bold transition-colors ${
                    payMethod === 'UPI'
                      ? 'border-[#f26b1d] bg-orange-50/70 dark:bg-[#f26b1d]/10 text-[#f26b1d]'
                      : 'border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                  UPI भुगतान
                </button>

                <button
                  type="button"
                  onClick={() => setPayMethod('CASH')}
                  className={`h-12 px-3 rounded-xl border-2 inline-flex items-center justify-center gap-2 text-sm font-bold transition-colors ${
                    payMethod === 'CASH'
                      ? 'border-[#f26b1d] bg-orange-50/70 dark:bg-[#f26b1d]/10 text-[#f26b1d]'
                      : 'border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  <Banknote className="w-4 h-4" />
                  काउंटर पर कैश
                </button>
              </div>

              {payMethod === 'UPI' && (
                <div className="pt-2">
                  {shopConfig.upiId.trim() ? (
                    <div className="rounded-xl bg-stone-50 dark:bg-[#111317] border border-stone-200 dark:border-stone-800 p-4 text-center space-y-3">
                      <div className="text-xs font-semibold text-stone-600 dark:text-stone-400">
                        ₹{totalAmount} भुगतान के लिए UPI QR स्कैन करें
                      </div>
                      <QrCodeCanvas
                        value={upiLink}
                        size={170}
                        label="UPI भुगतान QR कोड"
                      />
                      <div className="text-xs font-mono text-stone-500 dark:text-stone-400 break-all">
                        UPI ID: {shopConfig.upiId}
                      </div>
                      <a
                        href={upiLink}
                        className="w-full h-11 rounded-xl border border-[#f26b1d] text-[#f26b1d] hover:bg-[#f26b1d]/10 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                        UPI ऐप (GPay / PhonePe / Paytm) में ₹{totalAmount} दें
                      </a>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300">
                      दुकान की UPI ID अभी सेट नहीं है। आप ऑर्डर भेजकर काउंटर पर UPI या कैश से भुगतान कर सकते हैं।
                    </div>
                  )}
                </div>
              )}

              {error && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              {submitting && uploadProgress > 0 && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold text-stone-600 dark:text-stone-400 tabular-nums">
                    <span>फ़ाइल अपलोड हो रही है...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
                    <div
                      className="h-full bg-[#f26b1d] transition-all duration-150"
                      style={{width: `${uploadProgress}%`}}
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || processingImg}
                className="w-full h-13 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-bold text-base inline-flex items-center justify-center gap-2.5 transition-colors"
              >
                <Send className="w-5 h-5" />
                {submitting
                  ? 'ऑर्डर भेजा जा रहा है...'
                  : `प्रिंट ऑर्डर भेजें · ₹${totalAmount}`}
              </button>

              <p className="text-[11px] text-stone-500 dark:text-stone-400 text-center leading-relaxed">
                आपकी फ़ाइल सुरक्षित है — प्रिंट पूरा होने के बाद सर्वर से हटा दी जाएगी।
              </p>
            </section>
          </div>
        </form>
      </main>

      <ScannerModule
        open={scannerOpen}
        initialLang="hi"
        onClose={() => setScannerOpen(false)}
        onComplete={handleScanComplete}
      />
    </div>
  );
}
