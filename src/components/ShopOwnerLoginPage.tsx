import React, {useState} from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Moon,
  Printer,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import {fetchShopRecord, resolveLoginEmail} from '../lib/adminService';
import {
  getFriendlyHindiError,
  sendOwnerPasswordReset,
  signInShopOwnerWithEmail,
  signOutShopOwner,
} from '../lib/firebase';

interface ShopOwnerLoginPageProps {
  darkMode: boolean;
  onToggleDark: () => void;
  onNavigate: (path: string) => void;
}

export function ShopOwnerLoginPage({
  darkMode,
  onToggleDark,
  onNavigate,
}: ShopOwnerLoginPageProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberSession, setRememberSession] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    if (!identifier.trim()) {
      setError('कृपया यूज़रनेम, मोबाइल नंबर या ईमेल दर्ज करें।');
      return;
    }
    if (!password || password.length < 6) {
      setError('कृपया अपना सही पासवर्ड दर्ज करें।');
      return;
    }

    setLoading(true);
    try {
      const resolvedEmail = await resolveLoginEmail(identifier);
      const cred = await signInShopOwnerWithEmail(
        resolvedEmail,
        password,
        rememberSession,
      );

      // Verify approval and active account status before redirecting to dashboard
      const shop = await fetchShopRecord(cred.user.uid);
      if (shop && !shop.isLegacy) {
        if (shop.registrationStatus === 'pending') {
          await signOutShopOwner();
          setError(
            'आपका दुकान पंजीकरण अभी लंबित (Pending) है। एडमिन की स्वीकृति के बाद ही आप लॉग-इन कर सकेंगे।',
          );
          return;
        }
        if (shop.registrationStatus === 'rejected') {
          await signOutShopOwner();
          setError(
            `आपका दुकान आवेदन अस्वीकृत किया गया है।${shop.rejectionReason ? ` कारण: ${shop.rejectionReason}` : ''}`,
          );
          return;
        }
        if (shop.accountStatus === 'inactive') {
          await signOutShopOwner();
          setError(
            'आपका दुकान खाता अभी निष्क्रिय (Inactive) है। कृपया एडमिन से संपर्क करें।',
          );
          return;
        }
      }

      onNavigate('/');
    } catch (err) {
      setError(getFriendlyHindiError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError('');
    setInfoMsg('');
    if (!identifier.trim()) {
      setError(
        'पासवर्ड रीसेट करने के लिए पहले ऊपर अपना यूज़रनेम, मोबाइल नंबर या ईमेल लिखें।',
      );
      return;
    }
    setLoading(true);
    try {
      const resolvedEmail = await resolveLoginEmail(identifier);
      await sendOwnerPasswordReset(resolvedEmail);
      setInfoMsg(
        `पासवर्ड रीसेट लिंक ${resolvedEmail} पर भेज दिया गया है। कृपया अपना ईमेल इनबॉक्स या स्पैम फ़ोल्डर देखें।`,
      );
    } catch (err) {
      setError(getFriendlyHindiError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
      <header className="w-full border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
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
              onClick={() => onNavigate('/register')}
              className="px-4 h-10 rounded-xl border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
            >
              नई दुकान रजिस्टर करें
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md space-y-5">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            मुख्य पृष्ठ पर वापस जाएँ
          </button>

          <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center shrink-0">
                <Printer className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100 leading-tight">
                  शॉप ओनर लॉग-इन
                </h1>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  यूज़रनेम, मोबाइल नंबर या ईमेल से लॉग-इन करें
                </p>
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="shop-login-id"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
                >
                  यूज़रनेम / मोबाइल नंबर / ईमेल
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="shop-login-id"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="जैसे: ganesh_print या 9876543210"
                    className="w-full h-11 pl-10 pr-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="shop-login-password"
                    className="block text-xs font-semibold text-stone-700 dark:text-stone-300"
                  >
                    पासवर्ड
                  </label>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={loading}
                    className="text-xs font-semibold text-[#f26b1d] hover:underline"
                  >
                    पासवर्ड भूल गए?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="shop-login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="अपना पासवर्ड दर्ज करें"
                    className="w-full h-11 pl-10 pr-11 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'पासवर्ड छुपाएँ' : 'पासवर्ड दिखाएँ'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-stone-600 dark:text-stone-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberSession}
                  onChange={(e) => setRememberSession(e.target.checked)}
                  className="w-4 h-4 accent-[#f26b1d] rounded"
                />
                <span>सत्र याद रखें (Remember Session)</span>
              </label>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-300 leading-relaxed">
                  {error}
                </div>
              )}

              {infoMsg && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-start gap-2 leading-relaxed">
                  <Check className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <LogIn className="w-4 h-4" />
                {loading ? 'जांच हो रही है...' : 'लॉग-इन करें'}
              </button>
            </form>

            <div className="pt-4 border-t border-stone-200 dark:border-stone-800 text-center space-y-2">
              <p className="text-xs text-stone-500 dark:text-stone-400">
                अभी तक दुकान पंजीकृत नहीं की है?
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="text-sm font-semibold text-[#f26b1d] hover:underline"
              >
                नया दुकान पंजीकरण आवेदन भरें
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
