import React, {useEffect, useState} from 'react';
import {
  CheckCircle2,
  Clock,
  ImagePlus,
  KeyRound,
  LogOut,
  Save,
  Store,
  XCircle,
} from 'lucide-react';
import {
  isSafeDisplayUrl,
  updateShopOwnerProfile,
  uploadShopLogoFile,
} from '../lib/adminService';
import {changeCurrentUserPassword, getFriendlyHindiError} from '../lib/firebase';
import {
  INDIAN_STATES,
  SHOP_CATEGORIES,
  type ShopPublicConfig,
  type ShopRecord,
} from '../types';

interface ShopProfilePanelProps {
  shop: ShopRecord;
  onProfileUpdated: (nextConfig: ShopPublicConfig, nextShop: ShopRecord) => void;
  onSignOut: () => void;
}

export function ShopProfilePanel({
  shop,
  onProfileUpdated,
  onSignOut,
}: ShopProfilePanelProps) {
  const [form, setForm] = useState({
    shopName: shop.shopName,
    ownerName: shop.ownerName,
    category: shop.category || SHOP_CATEGORIES[0],
    address: shop.address,
    city: shop.city,
    state: shop.state || 'Rajasthan',
    pincode: shop.pincode,
    gstNumber: shop.gstNumber,
    logoUrl: shop.logoUrl,
    bwRate: shop.bwRate,
    colorRate: shop.colorRate,
    upiId: shop.upiId,
  });

  const [logoUploading, setLogoUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [saveErr, setSaveErr] = useState('');

  // Password Change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');

  useEffect(() => {
    setForm({
      shopName: shop.shopName,
      ownerName: shop.ownerName,
      category: shop.category || SHOP_CATEGORIES[0],
      address: shop.address,
      city: shop.city,
      state: shop.state || 'Rajasthan',
      pincode: shop.pincode,
      gstNumber: shop.gstNumber,
      logoUrl: shop.logoUrl,
      bwRate: shop.bwRate,
      colorRate: shop.colorRate,
      upiId: shop.upiId,
    });
  }, [shop]);

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaveErr('');
    setSaveMsg('');
    setLogoUploading(true);
    try {
      const url = await uploadShopLogoFile(shop.shopId, file);
      setForm((prev) => ({...prev, logoUrl: url}));
      setSaveMsg('लोगो अपलोड हुआ। बदलाव सुरक्षित करने के लिए "प्रोफ़ाइल सहेजें" दबाएँ।');
    } catch (err) {
      setSaveErr(getFriendlyHindiError(err));
    } finally {
      setLogoUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveErr('');
    setSaveMsg('');
    if (!form.shopName.trim()) {
      setSaveErr('कृपया दुकान का नाम दर्ज करें।');
      return;
    }
    setSaving(true);
    try {
      await updateShopOwnerProfile(shop.shopId, form);
      const nextConfig: ShopPublicConfig = {
        shopName: form.shopName.trim(),
        bwRate: Math.min(500, Math.max(1, Number(form.bwRate) || 2)),
        colorRate: Math.min(500, Math.max(1, Number(form.colorRate) || 10)),
        upiId: form.upiId.trim(),
      };
      onProfileUpdated(nextConfig, {
        ...shop,
        ...form,
        ...nextConfig,
      });
      setSaveMsg('दुकान प्रोफ़ाइल सफलतापूर्वक सहेजी गई।');
    } catch (err) {
      setSaveErr(getFriendlyHindiError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr('');
    setPwMsg('');
    if (!currentPassword) {
      setPwErr('कृपया वर्तमान पासवर्ड दर्ज करें।');
      return;
    }
    if (newPassword.length < 6) {
      setPwErr('नया पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwErr('नया पासवर्ड और कन्फ़र्म पासवर्ड मेल नहीं खाते।');
      return;
    }
    setPwBusy(true);
    try {
      await changeCurrentUserPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg('पासवर्ड सफलतापूर्वक बदल दिया गया है।');
    } catch (err) {
      setPwErr(getFriendlyHindiError(err));
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      {/* Left 2 Columns: Shop Profile & Information */}
      <form
        onSubmit={handleSaveProfile}
        className="lg:col-span-2 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 sm:p-8 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-stone-200 dark:border-stone-800">
          <div className="flex items-center gap-4">
            {isSafeDisplayUrl(form.logoUrl) ? (
              <img
                src={form.logoUrl}
                alt={form.shopName}
                className="w-16 h-16 rounded-2xl object-cover border border-stone-200 dark:border-stone-700 bg-white"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center">
                <Store className="w-8 h-8" />
              </div>
            )}
            <div>
              <h2 className="text-lg font-bold">{shop.shopName}</h2>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                {shop.registrationStatus === 'approved' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                    <CheckCircle2 className="w-3 h-3" />
                    Approved
                  </span>
                ) : shop.registrationStatus === 'rejected' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-xs font-semibold">
                    <XCircle className="w-3 h-3" />
                    Rejected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-semibold">
                    <Clock className="w-3 h-3" />
                    Pending
                  </span>
                )}
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold ${
                    shop.accountStatus === 'active'
                      ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                      : 'bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  {shop.accountStatus === 'active' ? 'Active' : 'Inactive'}
                </span>
              </div>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 px-4 h-10 rounded-xl border border-stone-300 dark:border-stone-700 text-xs font-semibold cursor-pointer hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors">
            <ImagePlus className="w-4 h-4 text-[#f26b1d]" />
            {logoUploading ? 'अपलोड हो रहा है...' : 'लोगो बदलें'}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={logoUploading}
              onChange={handleLogoChange}
            />
          </label>
        </div>

        {saveErr && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 font-medium">
            {saveErr}
          </div>
        )}
        {saveMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
            {saveMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              दुकान का नाम
            </label>
            <input
              type="text"
              required
              value={form.shopName}
              onChange={(e) => setForm((p) => ({...p, shopName: e.target.value}))}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              मालिक का नाम
            </label>
            <input
              type="text"
              value={form.ownerName}
              onChange={(e) => setForm((p) => ({...p, ownerName: e.target.value}))}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              मोबाइल नंबर (सत्यापित)
            </label>
            <input
              type="text"
              disabled
              value={shop.mobile || '—'}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-100 dark:bg-stone-900/50 text-sm font-mono text-stone-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              ईमेल / यूज़रनेम
            </label>
            <input
              type="text"
              disabled
              value={`${shop.email || '—'}${shop.username ? ` (${shop.username})` : ''}`}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-100 dark:bg-stone-900/50 text-sm text-stone-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              दुकान की श्रेणी
            </label>
            <select
              value={form.category}
              onChange={(e) => setForm((p) => ({...p, category: e.target.value}))}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
            >
              {SHOP_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              GST नंबर (वैकल्पिक)
            </label>
            <input
              type="text"
              value={form.gstNumber}
              onChange={(e) =>
                setForm((p) => ({...p, gstNumber: e.target.value.toUpperCase()}))
              }
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              पूरा पता
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm((p) => ({...p, address: e.target.value}))}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              शहर
            </label>
            <input
              type="text"
              value={form.city}
              onChange={(e) => setForm((p) => ({...p, city: e.target.value}))}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              राज्य
            </label>
            <select
              value={form.state}
              onChange={(e) => setForm((p) => ({...p, state: e.target.value}))}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              पिन कोड
            </label>
            <input
              type="text"
              maxLength={6}
              value={form.pincode}
              onChange={(e) =>
                setForm((p) => ({...p, pincode: e.target.value.replace(/\D/g, '')}))
              }
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
              UPI ID
            </label>
            <input
              type="text"
              value={form.upiId}
              onChange={(e) => setForm((p) => ({...p, upiId: e.target.value}))}
              placeholder="shop@upi"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm font-mono"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center justify-center gap-2 px-6 h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
        >
          <Save className="w-4 h-4" />
          {saving ? 'सहेजा जा रहा है...' : 'प्रोफ़ाइल सहेजें'}
        </button>
      </form>

      {/* Right Column: Change Password & Account Controls */}
      <div className="space-y-6">
        <form
          onSubmit={handleChangePassword}
          className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-base font-bold">
            <KeyRound className="w-4 h-4 text-[#f26b1d]" />
            पासवर्ड बदलें
          </div>

          {pwErr && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {pwErr}
            </div>
          )}
          {pwMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
              {pwMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
              वर्तमान पासवर्ड
            </label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
              नया पासवर्ड
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
              नया पासवर्ड दोबारा लिखें
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={pwBusy}
            className="w-full h-11 rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-sm font-semibold disabled:opacity-60"
          >
            {pwBusy ? 'अपडेट हो रहा है...' : 'पासवर्ड अपडेट करें'}
          </button>
        </form>

        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 space-y-3">
          <div className="text-sm font-bold">खाता सत्र (Session)</div>
          <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
            सुरक्षा के लिए काम पूरा होने पर डैशबोर्ड से साइन-आउट करें। Shop ID:{' '}
            <span className="font-mono break-all">{shop.shopId}</span>
          </p>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full h-11 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            लॉग-आउट करें
          </button>
        </div>
      </div>
    </div>
  );
}
