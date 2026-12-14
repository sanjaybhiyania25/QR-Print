import {useEffect, useRef, useState} from 'react';
import {CheckCircle2, ExternalLink, FileText, Printer, X} from 'lucide-react';
import type {PrintOrder} from '../types';

interface PrintPreviewModalProps {
  order: PrintOrder | null;
  onClose: () => void;
  onMarkPrinted: (order: PrintOrder) => Promise<void>;
  markingId: string | null;
}

export function PrintPreviewModal({
  order,
  onClose,
  onMarkPrinted,
  markingId,
}: PrintPreviewModalProps) {
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState('');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    setPrintError('');
    setPrinting(false);
  }, [order?.id]);

  if (!order) return null;

  const isPdf = order.fileMimeType === 'application/pdf';
  const isMarking = markingId === order.id;

  const handlePrintNow = () => {
    setPrintError('');
    setPrinting(true);

    try {
      const iframe = iframeRef.current;
      if (!iframe) {
        setPrinting(false);
        return;
      }

      if (isPdf) {
        iframe.onload = () => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            setPrintError(
              'सीधा प्रिंट डायलॉग नहीं खुल सका। कृपया ऊपर "नए टैब में खोलें" बटन दबाएँ।',
            );
          } finally {
            setPrinting(false);
          }
        };
        iframe.src = order.fileUrl;
      } else {
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (!doc) {
          setPrinting(false);
          return;
        }
        doc.open();
        doc.write(`<!doctype html>
          <html>
            <head>
              <title>${order.orderNumber} - ${order.fileName}</title>
              <style>
                @page { size: A4; margin: 8mm; }
                html, body { margin: 0; padding: 0; background: #fff; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
                img { max-width: 100%; max-height: 100vh; object-fit: contain; display: block; }
              </style>
            </head>
            <body>
              <img id="print-img" src="${order.fileUrl}" />
            </body>
          </html>`);
        doc.close();
        const imgEl = doc.getElementById('print-img') as HTMLImageElement | null;
        const triggerPrint = () => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            setPrintError(
              'प्रिंट डायलॉग खोलने में दिक्कत आई। कृपया "नए टैब में खोलें" का उपयोग करें।',
            );
          } finally {
            setPrinting(false);
          }
        };
        if (imgEl) {
          if (imgEl.complete) {
            triggerPrint();
          } else {
            imgEl.onload = triggerPrint;
            imgEl.onerror = () => {
              setPrintError('फ़ाइल लोड नहीं हो सकी। शायद यह पहले ही हटा दी गई है।');
              setPrinting(false);
            };
          }
        } else {
          setPrinting(false);
        }
      }
    } catch {
      setPrintError('प्रिंट शुरू करने में समस्या आई। कृपया नए टैब में खोलकर प्रिंट करें।');
      setPrinting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="दस्तावेज़ प्रिंट प्रीव्यू"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-stone-200 dark:border-stone-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
              <span className="font-mono font-semibold text-[#f26b1d]">
                {order.orderNumber}
              </span>
              <span aria-hidden="true">·</span>
              <span>{order.name}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {order.pages} पेज × {order.copies} कॉपी
              </span>
              <span aria-hidden="true">·</span>
              <span>{order.color ? 'रंगीन' : 'ब्लैक एंड व्हाइट'}</span>
            </div>
            <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 truncate mt-0.5">
              {order.fileName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            aria-label="बंद करें"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Preview Body */}
        <div className="flex-1 overflow-auto bg-stone-100 dark:bg-[#111317] p-4 flex items-center justify-center min-h-[340px]">
          {isPdf ? (
            <div className="w-full h-[60vh] flex flex-col items-center justify-center">
              <iframe
                src={order.fileUrl}
                title={order.fileName}
                className="w-full h-full rounded-xl border border-stone-200 dark:border-stone-800 bg-white"
              />
            </div>
          ) : (
            <img
              src={order.fileUrl}
              alt={order.fileName}
              referrerPolicy="no-referrer"
              className="max-h-[60vh] max-w-full rounded-xl border border-stone-200 dark:border-stone-800 bg-white object-contain"
            />
          )}
        </div>

        {printError && (
          <div className="px-6 py-2.5 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-medium border-t border-red-200 dark:border-red-900">
            {printError}
          </div>
        )}

        {/* Action Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22]">
          <div className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300">
            <FileText className="w-4 h-4 text-stone-400" />
            <span>कुल राशि:</span>
            <span className="font-mono font-bold text-stone-900 dark:text-stone-100 tabular-nums">
              ₹{order.total}
            </span>
            <span aria-hidden="true">·</span>
            <span>{order.payMethod === 'UPI' ? 'UPI' : 'कैश'}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={order.fileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-800 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold text-sm transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" />
              नए टैब में खोलें
            </a>

            <button
              type="button"
              onClick={handlePrintNow}
              disabled={printing}
              className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-semibold text-sm transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              {printing ? 'प्रिंट तैयार हो रहा है...' : 'प्रिंट डायलॉग खोलें'}
            </button>

            {order.status === 'new' && (
              <button
                type="button"
                disabled={isMarking}
                onClick={async () => {
                  await onMarkPrinted(order);
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                {isMarking ? 'हटा रहे हैं...' : 'प्रिंट हो गया ✓'}
              </button>
            )}
          </div>
        </div>

        {/* Hidden print iframe */}
        <iframe
          ref={iframeRef}
          title="print-frame"
          className="hidden"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
