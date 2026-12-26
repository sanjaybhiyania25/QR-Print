import React, {useEffect, useState} from 'react';
import {ArrowLeft, Moon, Sun} from 'lucide-react';
import {fetchPlatformSettings} from '../lib/adminService';
import {ShopRegistrationForm} from './ShopRegistrationForm';

interface ShopRegisterPageProps {
  darkMode: boolean;
  onToggleDark: () => void;
  onNavigate: (path: string) => void;
}

export function ShopRegisterPage({
  darkMode,
  onToggleDark,
  onNavigate,
}: ShopRegisterPageProps) {
  const [allowed, setAllowed] = useState(true);
  const [maintenanceNotice, setMaintenanceNotice] = useState('');

  useEffect(() => {
    fetchPlatformSettings().then((s) => {
      setAllowed(s.allowPublicRegistration);
      setMaintenanceNotice(s.maintenanceNotice);
    });
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
      <header className="w-full border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="text-lg font-bold tracking-tight text-stone-900 dark:text-stone-100 whitespace-nowrap shrink-0"
          >
            Smart QR Print
          </button>

          <div className="flex items-center gap-3 shrink-0">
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
              onClick={() => onNavigate('/login')}
              className="px-4 h-10 rounded-xl border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
            >
              लॉग-इन
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              वापस जाएँ
            </button>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
              नया दुकान पंजीकरण (Shop Registration)
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
              आवेदन जमा करने के बाद एडमिन सत्यापन होते ही आपका अलग QR कोड और डैशबोर्ड चालू हो जाएगा।
            </p>
          </div>
        </div>

        {maintenanceNotice && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-sm text-amber-800 dark:text-amber-200">
            {maintenanceNotice}
          </div>
        )}

        {allowed ? (
          <ShopRegistrationForm mode="public" />
        ) : (
          <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-8 text-center space-y-3">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              पब्लिक पंजीकरण अभी अस्थायी रूप से बंद है
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              नया दुकान खाता खुलवाने के लिए कृपया एडमिन से संपर्क करें।
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
