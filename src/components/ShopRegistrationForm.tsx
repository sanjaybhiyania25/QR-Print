import React, {useState} from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  ImagePlus,
  Lock,
  Mail,
  MapPin,
  Phone,
  Store,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  registerNewShop,
  validateShopRegistrationInput,
  type RegisterShopResult,
} from '../lib/adminService';
import {getFriendlyHindiError} from '../lib/firebase';
import {
  INDIAN_STATES,
  SHOP_CATEGORIES,
  type ShopRegistrationInput,
} from '../types';

interface ShopRegistrationFormProps {
  mode: 'admin' | 'public';
  onSuccess?: (result: RegisterShopResult, input: ShopRegistrationInput) => void;
}

const INITIAL_FORM: ShopRegistrationInput = {
  shopName: '',
  ownerName: '',
  mobile: '',
  email: '',
  category: SHOP_CATEGORIES[0],
  address: '',
  city: '',
  state: 'Rajasthan',
  pincode: '',
  gstNumber: '',
  logoUrl: '',
  username: '',
  password: '',
  confirmPassword: '',
};

export function ShopRegistrationForm({
  mode,
  onSuccess,
}: ShopRegistrationFormProps) {
  const [form, setForm] = useState<ShopRegistrationInput>(INITIAL_FORM);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string>('');
  const [autoApprove, setAutoApprove] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successInfo, setSuccessInfo] = useState<{
    shopName: string;
    username: string;
    approved: boolean;
  } | null>(null);

  const updateField = <K extends keyof ShopRegistrationInput>(
    key: K,
    value: ShopRegistrationInput[K],
  ) => {
    setForm((prev) => ({...prev, [key]: value}));
  };

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('कृपया केवल JPG, PNG या WebP इमेज चुनें।');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('लोगो इमेज 5 MB से छोटी होनी चाहिए।');
      return;
    }
    setError('');
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
  };

  const clearLogo = () => {
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(null);
    setLogoPreview('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const validationError = validateShopRegistrationInput(form);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const result = await registerNewShop(form, {
        byAdmin: mode === 'admin',
        autoApprove: mode === 'admin' && autoApprove,
        logoFile,
      });

      setSuccessInfo({
        shopName: form.shopName.trim(),
        username: form.username.trim().toLowerCase(),
        approved: result.registrationStatus === 'approved',
      });
      onSuccess?.(result, form);
      setForm(INITIAL_FORM);
      clearLogo();
      setAutoApprove(false);
    } catch (err) {
      setError(getFriendlyHindiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (successInfo) {
    return (
      <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 sm:p-8 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <h3 className="text-xl font-bold text-stone-900 dark:text-stone-100">
          {successInfo.approved
            ? 'दुकान पंजीकृत एवं स्वीकृत हो गई'
            : 'दुकान पंजीकरण सफलतापूर्वक जमा हुआ'}
        </h3>
        <p className="text-sm text-stone-600 dark:text-stone-400 max-w-md mx-auto leading-relaxed">
          <strong className="text-stone-900 dark:text-stone-100">
            {successInfo.shopName}
          </strong>{' '}
          (यूज़रनेम: <span className="font-mono font-semibold">{successInfo.username}</span>){' '}
          {successInfo.approved
            ? 'अब सक्रिय है। दुकान मालिक अपने यूज़रनेम, मोबाइल या ईमेल से लॉग-इन कर सकते हैं।'
            : 'की स्थिति अभी Pending (लंबित) रखी गई है। एडमिन द्वारा स्वीकृत होने के बाद ही दुकान मालिक डैशबोर्ड में लॉग-इन कर सकेंगे।'}
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setSuccessInfo(null)}
            className="h-11 px-6 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white text-sm font-semibold transition-colors"
          >
            एक और दुकान पंजीकृत करें
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5 sm:p-8 space-y-8"
      noValidate
    >
      {/* Section 1: Shop Information */}
      <div className="space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-stone-200 dark:border-stone-800">
          <Store className="w-5 h-5 text-[#f26b1d] shrink-0" />
          <div>
            <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100">
              दुकान की जानकारी (Shop Information)
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              कृपया सभी अनिवार्य (*) फ़ील्ड सही से भरें
            </p>
          </div>
        </div>

        {/* Shop Logo Upload */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-20 h-20 rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] flex items-center justify-center overflow-hidden shrink-0">
            {logoPreview ? (
              <img
                src={logoPreview}
                alt="Shop logo preview"
                className="w-full h-full object-cover"
              />
            ) : (
              <Store className="w-7 h-7 text-stone-400" />
            )}
          </div>
          <div className="space-y-2">
            <div className="text-sm font-semibold text-stone-800 dark:text-stone-200">
              दुकान का लोगो / प्रोफ़ाइल इमेज (वैकल्पिक)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="h-9 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-xs font-semibold text-stone-700 dark:text-stone-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                <ImagePlus className="w-3.5 h-3.5" />
                इमेज चुनें
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleLogoChange}
                  className="hidden"
                />
              </label>
              {logoFile && (
                <button
                  type="button"
                  onClick={clearLogo}
                  className="h-9 px-3 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  हटाएँ
                </button>
              )}
            </div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              JPG, PNG या WebP · अधिकतम 5 MB (स्वतः छोटा होकर सुरक्षित अपलोड होगा)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          <div>
            <label
              htmlFor="reg-shop-name"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              दुकान का नाम (Shop Name) *
            </label>
            <input
              id="reg-shop-name"
              type="text"
              required
              maxLength={100}
              value={form.shopName}
              onChange={(e) => updateField('shopName', e.target.value)}
              placeholder="जैसे: श्री गणेश डिजिटल प्रिंट"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
            />
          </div>

          <div>
            <label
              htmlFor="reg-owner-name"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              मालिक का नाम (Owner Name) *
            </label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reg-owner-name"
                type="text"
                required
                maxLength={100}
                value={form.ownerName}
                onChange={(e) => updateField('ownerName', e.target.value)}
                placeholder="पूरा नाम लिखें"
                className="w-full h-11 pl-9 pr-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-mobile"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              मोबाइल नंबर (Mobile Number) *
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reg-mobile"
                type="tel"
                inputMode="numeric"
                required
                maxLength={10}
                value={form.mobile}
                onChange={(e) =>
                  updateField('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))
                }
                placeholder="10 अंकों का नंबर"
                className="w-full h-11 pl-9 pr-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-email"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              ईमेल पता (Email Address) *
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reg-email"
                type="email"
                required
                maxLength={160}
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                placeholder="shop@example.com"
                className="w-full h-11 pl-9 pr-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-category"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              दुकान श्रेणी (Shop Category) *
            </label>
            <select
              id="reg-category"
              value={form.category}
              onChange={(e) => updateField('category', e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
            >
              {SHOP_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="reg-gst"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              GST नंबर (वैकल्पिक)
            </label>
            <input
              id="reg-gst"
              type="text"
              maxLength={20}
              value={form.gstNumber}
              onChange={(e) =>
                updateField('gstNumber', e.target.value.toUpperCase())
              }
              placeholder="उदाहरण: 08ABCDE1234F1Z5"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="reg-address"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              पूरा पता (Complete Shop Address) *
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-stone-400 absolute left-3 top-3.5 pointer-events-none" />
              <textarea
                id="reg-address"
                required
                rows={2}
                maxLength={300}
                value={form.address}
                onChange={(e) => updateField('address', e.target.value)}
                placeholder="दुकान नंबर, बाज़ार / मुख्य सड़क, नज़दीकी पहचान"
                className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-city"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              शहर (City) *
            </label>
            <input
              id="reg-city"
              type="text"
              required
              maxLength={80}
              value={form.city}
              onChange={(e) => updateField('city', e.target.value)}
              placeholder="जैसे: नैनवा / बूंदी"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="reg-state"
                className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
              >
                राज्य (State) *
              </label>
              <select
                id="reg-state"
                value={form.state}
                onChange={(e) => updateField('state', e.target.value)}
                className="w-full h-11 px-2.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="reg-pincode"
                className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
              >
                पिन कोड *
              </label>
              <input
                id="reg-pincode"
                type="text"
                inputMode="numeric"
                required
                maxLength={6}
                value={form.pincode}
                onChange={(e) =>
                  updateField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))
                }
                placeholder="323801"
                className="w-full h-11 px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Login Credentials */}
      <div className="space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-stone-200 dark:border-stone-800">
          <Lock className="w-5 h-5 text-[#f26b1d] shrink-0" />
          <div>
            <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100">
              लॉग-इन जानकारी (Login Information)
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              पासवर्ड Firebase Authentication में सुरक्षित रहता है — कहीं भी सादे टेक्स्ट में सेव नहीं होता
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
          <div>
            <label
              htmlFor="reg-username"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              यूज़रनेम (Username) *
            </label>
            <input
              id="reg-username"
              type="text"
              required
              maxLength={32}
              autoComplete="username"
              value={form.username}
              onChange={(e) =>
                updateField(
                  'username',
                  e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''),
                )
              }
              placeholder="ganesh_print"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
            />
          </div>

          <div>
            <label
              htmlFor="reg-password"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              पासवर्ड (Password) *
            </label>
            <div className="relative">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => updateField('password', e.target.value)}
                placeholder="कम से कम 6 अक्षर"
                className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'पासवर्ड छुपाएँ' : 'पासवर्ड दिखाएँ'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-confirm-password"
              className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              पासवर्ड की पुष्टि करें *
            </label>
            <input
              id="reg-confirm-password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={(e) => updateField('confirmPassword', e.target.value)}
              placeholder="दोबारा लिखें"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
            />
          </div>
        </div>

        {mode === 'admin' && (
          <label className="flex items-center gap-3 p-3.5 rounded-xl bg-stone-50 dark:bg-[#111317] border border-stone-200 dark:border-stone-800 cursor-pointer">
            <input
              type="checkbox"
              checked={autoApprove}
              onChange={(e) => setAutoApprove(e.target.checked)}
              className="w-4 h-4 accent-[#f26b1d] rounded"
            />
            <span className="text-xs sm:text-sm font-medium text-stone-700 dark:text-stone-300">
              इस दुकान को तुरंत स्वीकृत और सक्रिय करें (अनचेक रहने पर स्थिति Pending रहेगी)
            </span>
          </label>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 font-medium leading-relaxed">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <button
          type="submit"
          disabled={submitting}
          className="h-12 px-7 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white text-sm font-bold transition-colors whitespace-nowrap"
        >
          {submitting
            ? 'पंजीकरण सहेजा जा रहा है...'
            : 'Submit Registration (पंजीकरण जमा करें)'}
        </button>
      </div>
    </form>
  );
}
