import React, {useEffect, useState} from 'react';
import {Check, KeyRound, Save, Store} from 'lucide-react';
import {getFriendlyHindiError} from '../lib/firebase';
import {saveShopSettings, sha256Hex} from '../lib/ordersService';
import type {ShopPublicConfig} from '../types';

interface ShopSettingsPanelProps {
  shopId: string;
  config: ShopPublicConfig;
  onConfigSaved: (nextConfig: ShopPublicConfig, newPinHash?: string) => void;
}

export function ShopSettingsPanel({
  shopId,
  config,
  onConfigSaved,
}: ShopSettingsPanelProps) {
  const [shopName, setShopName] = useState(config.shopName);
  const [bwRate, setBwRate] = useState(String(config.bwRate));
  const [colorRate, setColorRate] = useState(String(config.colorRate));
  const [upiId, setUpiId] = useState(config.upiId);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    setShopName(config.shopName);
    setBwRate(String(config.bwRate));
    setColorRate(String(config.colorRate));
    setUpiId(config.upiId);
  }, [config]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedMsg('');

    const cleanShopName = shopName.trim();
    const parsedBw = Number(bwRate);
    const parsedColor = Number(colorRate);
    const cleanUpi = upiId.trim();

    if (!cleanShopName) {
      setError('कृपया दुकान का नाम लिखें।');
      return;
    }
    if (!Number.isFinite(parsedBw) || parsedBw < 1 || parsedBw > 500) {
      setError('ब्लैक एंड व्हाइट दर ₹1 से ₹500 के बीच होनी चाहिए।');
      return;
    }
    if (!Number.isFinite(parsedColor) || parsedColor < 1 || parsedColor > 500) {
      setError('रंगीन प्रिंट दर ₹1 से ₹500 के बीच होनी चाहिए।');
      return;
    }
    if (cleanUpi && !cleanUpi.includes('@')) {
      setError('कृपया सही UPI ID दर्ज करें (जैसे: yourshop@upi)।');
      return;
    }
    if (newPin.trim()) {
      if (!/^\d{4,8}$/.test(newPin.trim())) {
        setError('डैशबोर्ड PIN केवल 4 से 8 अंकों का होना चाहिए।');
        return;
      }
      if (newPin.trim() !== confirmPin.trim()) {
        setError('दोनों PIN मेल नहीं खाते। कृपया एक जैसा PIN दर्ज करें।');
        return;
      }
    }

    setSaving(true);
    try {
      const nextConfig: ShopPublicConfig = {
        shopName: cleanShopName,
        bwRate: parsedBw,
        colorRate: parsedColor,
        upiId: cleanUpi,
      };
      const cleanNewPin = newPin.trim();
      await saveShopSettings(shopId, nextConfig, cleanNewPin || undefined);
      const nextPinHash = cleanNewPin ? await sha256Hex(cleanNewPin) : undefined;
      onConfigSaved(nextConfig, nextPinHash);
      setNewPin('');
      setConfirmPin('');
      setSavedMsg(
        'सेटिंग्स सफलतापूर्वक सहेजी गईं। आपकी दुकान का ग्राहक प्रिंट पेज और A4 QR पोस्टर तुरंत अपडेट हो गए हैं।',
      );
    } catch (err) {
      setError(getFriendlyHindiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl">
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 sm:p-8 space-y-8"
      >
        {/* Shop Info Section */}
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <Store className="w-5 h-5 text-[#f26b1d]" />
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              दुकान एवं प्रिंट दर सेटिंग्स
            </h2>
          </div>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            ये दरें और दुकान का नाम केवल आपके यूनिक QR कोड से खुलने वाले ग्राहक पेज और A4 पोस्टर पर तुरंत दिखाई देते हैं।
          </p>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="sm:col-span-2">
              <label
                htmlFor="shop-name"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
              >
                दुकान / CSC केंद्र का नाम
              </label>
              <input
                id="shop-name"
                type="text"
                maxLength={100}
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="जैसे: शर्मा डिजिटल प्रिंट एवं CSC केंद्र"
                className="w-full h-12 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>

            <div>
              <label
                htmlFor="bw-rate"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
              >
                ब्लैक एंड व्हाइट दर (₹ / पेज)
              </label>
              <input
                id="bw-rate"
                type="number"
                min={1}
                max={500}
                step="0.5"
                value={bwRate}
                onChange={(e) => setBwRate(e.target.value)}
                className="w-full h-12 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono tabular-nums text-base focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>

            <div>
              <label
                htmlFor="color-rate"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
              >
                रंगीन प्रिंट दर (₹ / पेज)
              </label>
              <input
                id="color-rate"
                type="number"
                min={1}
                max={500}
                step="0.5"
                value={colorRate}
                onChange={(e) => setColorRate(e.target.value)}
                className="w-full h-12 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono tabular-nums text-base focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="upi-id"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
              >
                दुकान की UPI ID (ऑनलाइन भुगतान के लिए)
              </label>
              <input
                id="upi-id"
                type="text"
                maxLength={100}
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="उदाहरण: sharmaprint@okicici या 9876543210@ybl"
                className="w-full h-12 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1.5">
                ग्राहक के UPI चुनने पर इसी UPI ID और सटीक ₹ राशि के साथ QR कोड और भुगतान लिंक बनता है।
              </p>
            </div>
          </div>
        </div>

        <hr className="border-stone-200 dark:border-stone-800" />

        {/* Owner PIN Section */}
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <KeyRound className="w-5 h-5 text-[#f26b1d]" />
            <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
              डैशबोर्ड सुरक्षा PIN बदलें (वैकल्पिक)
            </h3>
          </div>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            यदि PIN नहीं बदलना है तो नीचे के बॉक्स खाली छोड़ दें।
          </p>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label
                htmlFor="new-pin"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
              >
                नया PIN (4–8 अंक)
              </label>
              <input
                id="new-pin"
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                className="w-full h-12 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono tracking-widest text-base focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>

            <div>
              <label
                htmlFor="confirm-pin"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
              >
                नया PIN दोबारा लिखें
              </label>
              <input
                id="confirm-pin"
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                className="w-full h-12 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono tracking-widest text-base focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 font-medium">
            {error}
          </div>
        )}

        {savedMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{savedMsg}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 px-6 h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-semibold text-sm transition-colors whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            {saving ? 'सहेजा जा रहा है...' : 'सेटिंग्स सहेजें'}
          </button>
        </div>
      </form>
    </div>
  );
}
