import React, {useState} from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  Printer,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import {
  getFriendlyHindiError,
  sendOwnerPasswordReset,
  signInShopOwner,
  signInShopOwnerWithEmail,
  signUpShopOwnerWithEmail,
} from '../lib/firebase';

interface OwnerAuthCardProps {
  onNavigatePrint: () => void;
}

type AuthMode = 'login' | 'signup';

function GoogleLogoSvg() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function OwnerAuthCard({onNavigatePrint}: OwnerAuthCardProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError('');
    setInfoMsg('');
  };

  const handleGoogleAuth = async () => {
    setError('');
    setInfoMsg('');
    setGoogleLoading(true);
    try {
      await signInShopOwner();
    } catch (err) {
      setError(getFriendlyHindiError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('कृपया सही ईमेल पता दर्ज करें।');
      return;
    }
    if (password.length < 6) {
      setError('पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।');
      return;
    }

    if (mode === 'signup') {
      if (!name.trim()) {
        setError('कृपया दुकान मालिक का नाम दर्ज करें।');
        return;
      }
      if (password !== confirmPassword) {
        setError('दोनों पासवर्ड मेल नहीं खाते। कृपया एक जैसा पासवर्ड लिखें।');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await signInShopOwnerWithEmail(cleanEmail, password);
      } else {
        await signUpShopOwnerWithEmail(name.trim(), cleanEmail, password);
      }
    } catch (err) {
      setError(getFriendlyHindiError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError('');
    setInfoMsg('');
    if (!email.trim() || !email.includes('@')) {
      setError('पासवर्ड रीसेट लिंक पाने के लिए पहले ऊपर अपना ईमेल पता लिखें।');
      return;
    }
    setLoading(true);
    try {
      await sendOwnerPasswordReset(email.trim());
      setInfoMsg(
        'पासवर्ड रीसेट लिंक आपके ईमेल पर भेज दिया गया है। कृपया अपना इनबॉक्स जाँचें।',
      );
    } catch (err) {
      setError(getFriendlyHindiError(err));
    } finally {
      setLoading(false);
    }
  };

  const busy = loading || googleLoading;

  return (
    <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 sm:p-8">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-11 h-11 rounded-xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center shrink-0">
          <Printer className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100 leading-tight">
            {mode === 'login' ? 'शॉप डैशबोर्ड लॉग-इन' : 'नया शॉप खाता बनाएँ'}
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            {mode === 'login'
              ? 'लाइव प्रिंट क्यू और सेटिंग्स प्रबंधित करें'
              : 'ईमेल या Google से नया खाता शुरू करें'}
          </p>
        </div>
      </div>

      {/* Segmented Login / Signup Switch */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-100 dark:bg-[#111317] mb-5">
        <button
          type="button"
          onClick={() => switchMode('login')}
          className={`h-10 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            mode === 'login'
              ? 'bg-white dark:bg-[#191c22] text-[#f26b1d] shadow-xs'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
          }`}
        >
          <LogIn className="w-4 h-4" />
          लॉग-इन
        </button>
        <button
          type="button"
          onClick={() => switchMode('signup')}
          className={`h-10 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            mode === 'signup'
              ? 'bg-white dark:bg-[#191c22] text-[#f26b1d] shadow-xs'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
          }`}
        >
          <UserPlus className="w-4 h-4" />
          साइन-अप
        </button>
      </div>

      {/* Google Quick Login / Signup Button */}
      <button
        type="button"
        onClick={handleGoogleAuth}
        disabled={busy}
        className="w-full h-12 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#111317] hover:bg-stone-50 dark:hover:bg-stone-800/80 disabled:opacity-60 text-stone-800 dark:text-stone-100 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors"
      >
        <GoogleLogoSvg />
        {googleLoading
          ? 'Google से जुड़ रहे हैं...'
          : mode === 'login'
            ? 'Google से लॉग-इन करें'
            : 'Google से साइन-अप करें'}
      </button>

      {/* Hairline Divider */}
      <div className="my-5 flex items-center gap-3 text-xs text-stone-400">
        <span className="h-px flex-1 bg-stone-200 dark:bg-stone-800" />
        <span>या ईमेल से जारी रखें</span>
        <span className="h-px flex-1 bg-stone-200 dark:bg-stone-800" />
      </div>

      {/* Email / Password Form */}
      <form onSubmit={handleEmailSubmit} className="space-y-4">
        {mode === 'signup' && (
          <div>
            <label
              htmlFor="auth-name"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              दुकान मालिक का नाम
            </label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="auth-name"
                type="text"
                maxLength={80}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="जैसे: संजय कुमार"
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
          >
            ईमेल पता
          </label>
          <div className="relative">
            <Mail className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="yourshop@example.com"
              className="w-full h-11 pl-10 pr-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="auth-password"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300"
            >
              पासवर्ड
            </label>
            {mode === 'login' && (
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={busy}
                className="text-xs font-semibold text-[#f26b1d] hover:underline"
              >
                पासवर्ड भूल गए?
              </button>
            )}
          </div>
          <div className="relative">
            <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="auth-password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete={
                mode === 'login' ? 'current-password' : 'new-password'
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="कम से कम 6 अक्षर"
              className="w-full h-11 pl-10 pr-11 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
              aria-label={showPassword ? 'पासवर्ड छुपाएँ' : 'पासवर्ड दिखाएँ'}
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {mode === 'signup' && (
          <div>
            <label
              htmlFor="auth-confirm-password"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              पासवर्ड की पुष्टि करें
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="auth-confirm-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="पासवर्ड दोबारा लिखें"
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>
          </div>
        )}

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
          disabled={busy}
          className="w-full h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
        >
          {mode === 'login' ? (
            <>
              <LogIn className="w-4 h-4" />
              {loading ? 'लॉग-इन हो रहा है...' : 'ईमेल से लॉग-इन करें'}
            </>
          ) : (
            <>
              <UserPlus className="w-4 h-4" />
              {loading ? 'खाता बन रहा है...' : 'नया खाता बनाएँ (साइन-अप)'}
            </>
          )}
        </button>
      </form>

      <div className="mt-6 pt-5 border-t border-stone-200 dark:border-stone-800 flex items-center justify-between gap-4 text-xs text-stone-500 dark:text-stone-400">
        <span>ग्राहकों के लिए लॉग-इन ज़रूरी नहीं है</span>
        <button
          type="button"
          onClick={onNavigatePrint}
          className="font-semibold text-[#f26b1d] hover:underline whitespace-nowrap"
        >
          प्रिंट पेज खोलें →
        </button>
      </div>
    </div>
  );
}
