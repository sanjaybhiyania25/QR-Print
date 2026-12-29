import React, {useEffect, useMemo, useState} from 'react';
import {
  Banknote,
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
import {SmartIdMaker} from './SmartIdMaker';

interface CustomerPrintPageProps {
  shopId: string;
  darkMode: boolean;
  onToggleDark: () => void;
  onNavigate: (path: string) => void;
}

type PrintToolMode = 'document' | 'id-maker';

const MAX_MULTI_FILES = 10;

interface SelectedDocItem {
  id: string;
  file: File;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  pages: number;
  processedImg: ProcessedImageResult | null;
  processing: boolean;
}

interface SubmittedReceiptItem {
  orderNumber: string;
  fileName: string;
  pages: number;
  total: number;
}

interface SubmittedReceipt {
  name: string;
  copies: number;
  color: boolean;
  total: number;
  payMethod: PaymentMethod;
  items: SubmittedReceiptItem[];
}

export function CustomerPrintPage({
  shopId,
  darkMode,
  onToggleDark,
  onNavigate,
}: CustomerPrintPageProps) {
  const [shopStatus, setShopStatus] = useState<
    'loading' | 'ready' | 'missing' | 'inactive'
  >('loading');
  const [shopConfig, setShopConfig] =
    useState<ShopPublicConfig>(DEFAULT_SHOP_CONFIG);
  const [mode, setMode] = useState<PrintToolMode>('document');

  // Form fields
  const [customerName, setCustomerName] = useState('');
  const [selectedDocs, setSelectedDocs] = useState<SelectedDocItem[]>([]);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [autoEnhance, setAutoEnhance] = useState(false);
  const [compareView, setCompareView] = useState<'after' | 'before' | 'split'>(
    'split',
  );

  // Smart ID Maker output
  const [idSheetFile, setIdSheetFile] = useState<File | null>(null);
  const [idSheetPreviewUrl, setIdSheetPreviewUrl] = useState<string | null>(
    null,
  );

  // Print options
  const [pages, setPages] = useState(1);
  const [copies, setCopies] = useState(1);
  const [color, setColor] = useState(false);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadLabel, setUploadLabel] = useState('');
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<SubmittedReceipt | null>(null);

  const enhanceRunRef = React.useRef(0);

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
        if (
          (res.registrationStatus && res.registrationStatus !== 'approved') ||
          (res.accountStatus && res.accountStatus !== 'active')
        ) {
          setShopConfig(res.config);
          setShopStatus('inactive');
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

  // Re-process all selected image files whenever Auto Enhance toggle changes
  useEffect(() => {
    const imageItems = selectedDocs.filter((d) =>
      d.mimeType.startsWith('image/'),
    );
    if (imageItems.length === 0) return;

    const runId = ++enhanceRunRef.current;
    setSelectedDocs((prev) =>
      prev.map((d) =>
        d.mimeType.startsWith('image/') ? {...d, processing: true} : d,
      ),
    );

    imageItems.forEach((item) => {
      processImageForPrint(item.file, autoEnhance)
        .then((res) => {
          if (enhanceRunRef.current !== runId) return;
          setSelectedDocs((prev) =>
            prev.map((d) =>
              d.id === item.id ? {...d, processedImg: res, processing: false} : d,
            ),
          );
        })
        .catch(() => {
          if (enhanceRunRef.current !== runId) return;
          setSelectedDocs((prev) =>
            prev.map((d) =>
              d.id === item.id ? {...d, processing: false} : d,
            ),
          );
        });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoEnhance]);

  const anyProcessingImg = useMemo(
    () => mode === 'document' && selectedDocs.some((d) => d.processing),
    [mode, selectedDocs],
  );

  const hasAnyImage = useMemo(
    () => selectedDocs.some((d) => d.mimeType.startsWith('image/')),
    [selectedDocs],
  );

  const activePreviewDoc = useMemo(() => {
    const images = selectedDocs.filter((d) => d.mimeType.startsWith('image/'));
    if (images.length === 0) return null;
    return images.find((d) => d.id === previewDocId) ?? images[0];
  }, [selectedDocs, previewDocId]);

  const isMultiFileDoc = mode === 'document' && selectedDocs.length > 1;
  const effectiveTotalPages = useMemo(() => {
    if (mode === 'id-maker') return pages;
    if (selectedDocs.length === 0) return pages;
    return selectedDocs.reduce((sum, item) => sum + item.pages, 0);
  }, [mode, selectedDocs, pages]);

  const activeRate = color ? shopConfig.colorRate : shopConfig.bwRate;
  const totalAmount = useMemo(() => {
    return Math.max(1, effectiveTotalPages * copies * activeRate);
  }, [effectiveTotalPages, copies, activeRate]);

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

  const handleSelectDocuments = (fileList: FileList | File[]) => {
    setError('');
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = MAX_MULTI_FILES - selectedDocs.length;
    if (remainingSlots <= 0) {
      setError(`एक बार में अधिकतम ${MAX_MULTI_FILES} फ़ाइलें ही चुनी जा सकती हैं।`);
      return;
    }

    const warnings: string[] = [];
    const newItems: SelectedDocItem[] = [];

    for (const file of incoming) {
      if (newItems.length >= remainingSlots) {
        warnings.push(`अधिकतम ${MAX_MULTI_FILES} फ़ाइलें — बाकी फ़ाइलें छोड़ दी गईं।`);
        break;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        warnings.push(`"${file.name}" 20 MB से बड़ी है।`);
        continue;
      }
      const normalizedMime = normalizeUploadMime(file);
      if (!normalizedMime) {
        warnings.push(`"${file.name}" मान्य फ़ाइल (JPG/PNG/WebP/PDF) नहीं है।`);
        continue;
      }
      newItems.push({
        id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        mimeType: normalizedMime,
        pages: 1,
        processedImg: null,
        processing: normalizedMime.startsWith('image/'),
      });
    }

    if (warnings.length > 0) {
      setError(warnings.slice(0, 2).join(' '));
    }

    if (newItems.length === 0) return;

    setSelectedDocs((prev) => [...prev, ...newItems]);
    const firstNewImage = newItems.find((i) => i.mimeType.startsWith('image/'));
    if (firstNewImage && !previewDocId) {
      setPreviewDocId(firstNewImage.id);
    }

    const currentEnhance = autoEnhance;
    const runId = enhanceRunRef.current;
    newItems.forEach((item) => {
      if (!item.mimeType.startsWith('image/')) return;
      processImageForPrint(item.file, currentEnhance)
        .then((res) => {
          if (enhanceRunRef.current !== runId) return;
          setSelectedDocs((prev) =>
            prev.map((d) =>
              d.id === item.id ? {...d, processedImg: res, processing: false} : d,
            ),
          );
        })
        .catch(() => {
          if (enhanceRunRef.current !== runId) return;
          setSelectedDocs((prev) =>
            prev.map((d) =>
              d.id === item.id ? {...d, processing: false} : d,
            ),
          );
        });
    });
  };

  const handleRemoveDoc = (id: string) => {
    setSelectedDocs((prev) => {
      const next = prev.filter((d) => d.id !== id);
      if (previewDocId === id) {
        const nextImg = next.find((d) => d.mimeType.startsWith('image/'));
        setPreviewDocId(nextImg?.id ?? null);
      }
      return next;
    });
  };

  const handleUpdateDocPages = (id: string, nextPages: number) => {
    const clamped = Math.min(500, Math.max(1, nextPages || 1));
    setSelectedDocs((prev) =>
      prev.map((d) => (d.id === id ? {...d, pages: clamped} : d)),
    );
    if (selectedDocs.length === 1) {
      setPages(clamped);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanName = customerName.trim();
    if (!cleanName) {
      setError('कृपया अपना नाम लिखें।');
      return;
    }

    if (mode === 'id-maker') {
      if (!idSheetFile) {
        setError('कृपया पहले "प्रिंट-रेडी A4 ID शीट तैयार करें" बटन दबाएँ।');
        return;
      }
      setSubmitting(true);
      setUploadProgress(5);
      setUploadLabel('ID शीट अपलोड हो रही है...');
      try {
        const uploaded = await uploadCustomerFile(shopId, idSheetFile, (pct) =>
          setUploadProgress(pct),
        );
        const itemTotal = Math.max(1, pages * copies * activeRate);
        const {orderNumber} = await submitPrintOrder(shopId, {
          name: cleanName,
          upload: uploaded,
          pages,
          copies,
          color,
          total: itemTotal,
          payMethod,
        });
        setReceipt({
          name: cleanName,
          copies,
          color,
          total: itemTotal,
          payMethod,
          items: [
            {orderNumber, fileName: uploaded.fileName, pages, total: itemTotal},
          ],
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
        setUploadLabel('');
      }
      return;
    }

    if (selectedDocs.length === 0) {
      setError('कृपया प्रिंट करने के लिए एक या अधिक फ़ोटो या PDF फ़ाइल चुनें।');
      return;
    }

    setSubmitting(true);
    setUploadProgress(2);
    const totalFiles = selectedDocs.length;
    const submittedItems: SubmittedReceiptItem[] = [];
    const submittedIds = new Set<string>();

    try {
      for (let i = 0; i < totalFiles; i++) {
        const item = selectedDocs[i];
        const fileToUpload = item.processedImg?.file ?? item.file;
        setUploadLabel(
          totalFiles > 1
            ? `फ़ाइल ${i + 1} / ${totalFiles} अपलोड हो रही है...`
            : 'फ़ाइल अपलोड हो रही है...',
        );

        const uploaded = await uploadCustomerFile(
          shopId,
          fileToUpload,
          (pct) => {
            const overall = Math.round(((i + pct / 100) / totalFiles) * 100);
            setUploadProgress(Math.min(99, Math.max(2, overall)));
          },
        );

        const itemPages = item.pages;
        const itemTotal = Math.max(1, itemPages * copies * activeRate);
        const {orderNumber} = await submitPrintOrder(shopId, {
          name: cleanName,
          upload: uploaded,
          pages: itemPages,
          copies,
          color,
          total: itemTotal,
          payMethod,
        });

        submittedIds.add(item.id);
        submittedItems.push({
          orderNumber,
          fileName: uploaded.fileName,
          pages: itemPages,
          total: itemTotal,
        });
      }

      setUploadProgress(100);
      const grandTotal = submittedItems.reduce((sum, it) => sum + it.total, 0);
      setReceipt({
        name: cleanName,
        copies,
        color,
        total: grandTotal,
        payMethod,
        items: submittedItems,
      });
    } catch (err) {
      if (submittedIds.size > 0) {
        setSelectedDocs((prev) => prev.filter((d) => !submittedIds.has(d.id)));
      }
      const msg =
        err instanceof Error && /[\u0900-\u097F]/.test(err.message)
          ? err.message
          : getFriendlyHindiError(err);
      setError(
        submittedIds.size > 0
          ? `${submittedIds.size} फ़ाइलें भेजी जा चुकी हैं, पर आगे समस्या आई: ${msg}`
          : msg,
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(0);
      setUploadLabel('');
    }
  };

  const handleStartNewOrder = () => {
    setReceipt(null);
    setSelectedDocs([]);
    setPreviewDocId(null);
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

  // --- Missing / Invalid / Inactive Shop QR Link ---
  if (shopStatus === 'missing' || shopStatus === 'inactive') {
    const isInactive = shopStatus === 'inactive';
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
        <header className="sticky top-0 z-30 h-14 border-b border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-[#191c22]/95 backdrop-blur-sm">
          <div className="max-w-5xl mx-auto px-4 h-full flex items-center justify-between gap-4">
            <span className="text-base font-bold tracking-tight">
              {isInactive ? shopConfig.shopName : 'Smart QR Print'}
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
                {isInactive
                  ? 'यह दुकान अभी सक्रिय नहीं है'
                  : 'दुकान का सही QR कोड स्कैन करें'}
              </h1>
              <p className="text-sm text-stone-600 dark:text-stone-400 mt-2 leading-relaxed">
                {isInactive
                  ? 'यह दुकान अभी एडमिन द्वारा स्वीकृत या सक्रिय नहीं है। कृपया दुकानदार से संपर्क करें।'
                  : 'यह लिंक किसी सक्रिय प्रिंट दुकान से जुड़ा नहीं है। कृपया प्रिंट शॉप काउंटर पर लगा QR कोड अपने फ़ोन कैमरे से स्कैन करें।'}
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
              {receipt.items.length === 1 ? (
                <>
                  <div className="text-xs font-semibold text-stone-600 dark:text-stone-300">
                    आपका ऑर्डर नंबर
                  </div>
                  <div className="text-3xl sm:text-4xl font-bold font-mono tracking-wider text-[#f26b1d] tabular-nums mt-1">
                    {receipt.items[0].orderNumber}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-stone-600 dark:text-stone-300 mb-2">
                    आपके {receipt.items.length} ऑर्डर नंबर
                  </div>
                  <div className="space-y-1.5 text-left max-h-48 overflow-y-auto">
                    {receipt.items.map((item) => (
                      <div
                        key={item.orderNumber + item.fileName}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-[#191c22] border border-orange-200/70 dark:border-[#f26b1d]/20 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-[#f26b1d]">
                            {item.orderNumber}
                          </div>
                          <div className="text-stone-500 dark:text-stone-400 truncate">
                            {item.fileName} ({item.pages} पेज)
                          </div>
                        </div>
                        <span className="font-mono font-semibold tabular-nums shrink-0">
                          ₹{item.total}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Order Summary */}
            <div className="text-left rounded-xl border border-stone-200 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800 text-sm">
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-stone-500 dark:text-stone-400">नाम</span>
                <span className="font-semibold">{receipt.name}</span>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-stone-500 dark:text-stone-400">
                  {receipt.items.length > 1 ? 'कुल फ़ाइलें' : 'फ़ाइल'}
                </span>
                <span className="font-semibold truncate max-w-[60%]">
                  {receipt.items.length > 1
                    ? `${receipt.items.length} फ़ाइलें`
                    : receipt.items[0]?.fileName}
                </span>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-stone-500 dark:text-stone-400">विवरण</span>
                <span className="font-semibold tabular-nums">
                  {receipt.items.reduce((s, it) => s + it.pages, 0)} पेज ×{' '}
                  {receipt.copies} कॉपी ·{' '}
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
                  {selectedDocs.length === 0 ? (
                    <label className="flex flex-col items-center justify-center gap-3 p-7 rounded-2xl border-2 border-dashed border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] hover:border-[#f26b1d] cursor-pointer transition-colors text-center min-h-[168px]">
                      <div className="w-14 h-14 rounded-2xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center">
                        <Upload className="w-7 h-7" />
                      </div>
                      <div>
                        <div className="text-base font-bold text-stone-900 dark:text-stone-100">
                          एक या अधिक फ़ोटो / PDF चुनने के लिए टैप करें
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                          JPG, PNG, WebP या PDF · एक साथ अधिकतम {MAX_MULTI_FILES} फ़ाइलें (20 MB/फ़ाइल)
                        </div>
                      </div>
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        onChange={(e) => {
                          if (e.target.files) handleSelectDocuments(e.target.files);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  ) : (
                    <div className="space-y-4">
                      {/* Header bar with Add More & Clear All */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-stone-600 dark:text-stone-400 tabular-nums">
                          चयनित फ़ाइलें: {selectedDocs.length} / {MAX_MULTI_FILES}
                        </span>
                        <div className="flex items-center gap-2">
                          {selectedDocs.length < MAX_MULTI_FILES && (
                            <label className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-[#f26b1d]/10 text-[#f26b1d] hover:bg-[#f26b1d]/20 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap">
                              <Plus className="w-3.5 h-3.5" />
                              और फ़ाइलें जोड़ें
                              <input
                                type="file"
                                multiple
                                accept="image/jpeg,image/png,image/webp,application/pdf"
                                onChange={(e) => {
                                  if (e.target.files) handleSelectDocuments(e.target.files);
                                  e.target.value = '';
                                }}
                                className="hidden"
                              />
                            </label>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDocs([]);
                              setPreviewDocId(null);
                              setPages(1);
                            }}
                            className="px-3 h-9 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap"
                          >
                            सब हटाएँ
                          </button>
                        </div>
                      </div>

                      {/* Selected Files List */}
                      <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-0.5">
                        {selectedDocs.map((item) => {
                          const isPdf = item.mimeType === 'application/pdf';
                          const isSelectedPreview =
                            !isPdf && activePreviewDoc?.id === item.id;
                          return (
                            <div
                              key={item.id}
                              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border transition-colors ${
                                isSelectedPreview
                                  ? 'border-[#f26b1d] bg-orange-50/40 dark:bg-[#f26b1d]/5'
                                  : 'border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#111317]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isPdf) setPreviewDocId(item.id);
                                }}
                                className="flex items-center gap-3 min-w-0 flex-1 text-left"
                              >
                                {isPdf ? (
                                  <FileText className="w-6 h-6 text-red-500 shrink-0" />
                                ) : item.processedImg ? (
                                  <img
                                    src={item.processedImg.processedPreviewUrl}
                                    alt={item.file.name}
                                    className="w-10 h-10 rounded-lg object-cover border border-stone-200 dark:border-stone-700 bg-white shrink-0"
                                  />
                                ) : (
                                  <ImageIcon className="w-6 h-6 text-[#f26b1d] shrink-0" />
                                )}
                                <div className="min-w-0">
                                  <div className="text-sm font-bold truncate">
                                    {item.file.name}
                                  </div>
                                  <div className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                                    {item.processing ? (
                                      'प्रोसेस हो रही है...'
                                    ) : item.processedImg ? (
                                      <>
                                        {formatBytesHindi(item.processedImg.originalBytes)} →{' '}
                                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                          {formatBytesHindi(item.processedImg.compressedBytes)}
                                        </span>
                                      </>
                                    ) : (
                                      formatBytesHindi(item.file.size)
                                    )}
                                  </div>
                                </div>
                              </button>

                              <div className="flex items-center justify-end gap-2 shrink-0">
                                {/* Per-file page stepper (especially helpful for PDFs) */}
                                {isPdf && (
                                  <div className="flex items-center rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#191c22] overflow-hidden">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateDocPages(item.id, item.pages - 1)
                                      }
                                      className="w-8 h-8 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                                      aria-label="पेज घटाएँ"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="px-2 text-xs font-mono font-bold tabular-nums whitespace-nowrap">
                                      {item.pages} पेज
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateDocPages(item.id, item.pages + 1)
                                      }
                                      className="w-8 h-8 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                                      aria-label="पेज बढ़ाएँ"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleRemoveDoc(item.id)}
                                  className="w-8 h-8 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center shrink-0"
                                  aria-label={`${item.file.name} हटाएँ`}
                                  title="हटाएँ"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Image Auto Enhance Toggle + Before/After Preview */}
                      {hasAnyImage && (
                        <div className="space-y-3">
                          <label className="flex items-center justify-between gap-4 p-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#111317] cursor-pointer">
                            <div className="flex items-center gap-3">
                              <Sparkles className="w-5 h-5 text-[#f26b1d] shrink-0" />
                              <div>
                                <div className="text-sm font-bold text-stone-900 dark:text-stone-100">
                                  ऑटो एन्हांस (Auto Enhance)
                                </div>
                                <div className="text-xs text-stone-500 dark:text-stone-400">
                                  सभी चयनित फ़ोटो की चमक, कॉन्ट्रास्ट और शार्पनेस बढ़ाएँ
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

                          {activePreviewDoc?.processing ? (
                            <div className="h-52 rounded-xl bg-stone-100 dark:bg-[#111317] flex items-center justify-center text-sm text-stone-500">
                              फ़ोटो एन्हांस और कम्प्रैस हो रही है...
                            </div>
                          ) : activePreviewDoc?.processedImg ? (
                            <div className="space-y-2.5">
                              {autoEnhance && (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-stone-500 dark:text-stone-400 truncate">
                                    पहले / बाद में प्रीव्यू: {activePreviewDoc.file.name}
                                  </span>
                                  <div className="inline-flex gap-1 p-0.5 rounded-lg bg-stone-100 dark:bg-[#111317] shrink-0">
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
                                      src={activePreviewDoc.processedImg.originalPreviewUrl}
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
                                      src={activePreviewDoc.processedImg.processedPreviewUrl}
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
                                        ? activePreviewDoc.processedImg.originalPreviewUrl
                                        : activePreviewDoc.processedImg.processedPreviewUrl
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

                      {selectedDocs.some((d) => d.mimeType === 'application/pdf') && (
                        <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-[#111317] border border-stone-200 dark:border-stone-800 text-xs text-stone-600 dark:text-stone-400">
                          PDF दस्तावेज़ चयनित है। कृपया ऊपर फ़ाइल के सामने कुल पेजों की संख्या चुनें।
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
                    {isMultiFileDoc ? 'कुल पेज संख्या' : 'पेज संख्या'}
                  </label>
                  <div className="flex items-center rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] overflow-hidden">
                    <button
                      type="button"
                      disabled={isMultiFileDoc}
                      onClick={() => {
                        if (mode === 'document' && selectedDocs.length === 1) {
                          handleUpdateDocPages(
                            selectedDocs[0].id,
                            selectedDocs[0].pages - 1,
                          );
                        } else {
                          setPages((p) => Math.max(1, p - 1));
                        }
                      }}
                      className="min-w-[44px] h-11 flex items-center justify-center text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 disabled:opacity-40"
                      aria-label="पेज घटाएँ"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      id="pages-input"
                      type="number"
                      min={1}
                      max={500}
                      readOnly={isMultiFileDoc}
                      value={effectiveTotalPages}
                      onChange={(e) => {
                        const val = Math.min(
                          500,
                          Math.max(1, Number(e.target.value) || 1),
                        );
                        if (mode === 'document' && selectedDocs.length === 1) {
                          handleUpdateDocPages(selectedDocs[0].id, val);
                        } else {
                          setPages(val);
                        }
                      }}
                      className="w-full h-11 text-center bg-transparent font-mono font-bold tabular-nums text-base focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isMultiFileDoc}
                      onClick={() => {
                        if (mode === 'document' && selectedDocs.length === 1) {
                          handleUpdateDocPages(
                            selectedDocs[0].id,
                            selectedDocs[0].pages + 1,
                          );
                        } else {
                          setPages((p) => Math.min(500, p + 1));
                        }
                      }}
                      className="min-w-[44px] h-11 flex items-center justify-center text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 disabled:opacity-40"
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
                    {isMultiFileDoc ? `${selectedDocs.length} फ़ाइलें · ` : ''}
                    {effectiveTotalPages} पेज × {copies} कॉपी × ₹{activeRate}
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
                    <span>{uploadLabel || 'फ़ाइल अपलोड हो रही है...'}</span>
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
                disabled={submitting || anyProcessingImg}
                className="w-full h-13 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-bold text-base inline-flex items-center justify-center gap-2.5 transition-colors"
              >
                <Send className="w-5 h-5" />
                {submitting
                  ? 'ऑर्डर भेजा जा रहा है...'
                  : isMultiFileDoc
                    ? `${selectedDocs.length} फ़ाइलें भेजें · ₹${totalAmount}`
                    : `प्रिंट ऑर्डर भेजें · ₹${totalAmount}`}
              </button>

              <p className="text-[11px] text-stone-500 dark:text-stone-400 text-center leading-relaxed">
                आपकी फ़ाइल सुरक्षित है — प्रिंट पूरा होने के बाद सर्वर से हटा दी जाएगी।
              </p>
            </section>
          </div>
        </form>
      </main>
    </div>
  );
}
