import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Lock,
  LogOut,
  Mail,
  Moon,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  UserCircle,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type {User} from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {playNewOrderBeep} from '../lib/audioAlert';
import {
  db,
  getFriendlyHindiError,
  handleFirestoreError,
  OperationType,
  resendOwnerVerificationEmail,
  signOutShopOwner,
} from '../lib/firebase';
import {
  cleanupExpiredUnprintedOrders,
  deleteOrderRecord,
  ensureInitialShopDocs,
  markOrderPrinted,
  sha256Hex,
} from '../lib/ordersService';
import {downloadA4Poster} from '../lib/posterGenerator';
import {
  fetchShopNotifications,
  fetchShopRecord,
  markNotificationRead,
} from '../lib/adminService';
import {
  DEFAULT_OWNER_PIN,
  DEFAULT_SHOP_CONFIG,
  type PrintOrder,
  type ShopNotification,
  type ShopPublicConfig,
  type ShopRecord,
} from '../types';
import {OwnerAuthCard} from './OwnerAuthCard';
import {PrintPreviewModal} from './PrintPreviewModal';
import {QrCodeCanvas} from './QrCodeCanvas';
import {ShopProfilePanel} from './ShopProfilePanel';
import {ShopSettingsPanel} from './ShopSettingsPanel';

interface ShopDashboardProps {
  user: User | null;
  authReady: boolean;
  darkMode: boolean;
  isAdminUser?: boolean;
  onToggleDark: () => void;
  onNavigate?: (path: string) => void;
}

type DashboardTab = 'queue' | 'poster' | 'settings' | 'profile' | 'notifications';
type QueueFilter = 'all' | 'new' | 'printed';

function getPinSessionKey(uid: string): string {
  return `sqp_owner_pin_unlocked_${uid}`;
}

export function ShopDashboard({
  user,
  authReady,
  darkMode,
  isAdminUser = false,
  onToggleDark,
  onNavigate,
}: ShopDashboardProps) {
  const uid = user?.uid ?? '';

  const [activeTab, setActiveTab] = useState<DashboardTab>('queue');
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Per-account PIN gate state
  const [pinUnlocked, setPinUnlocked] = useState<boolean>(false);
  const [expectedPinHash, setExpectedPinHash] = useState<string>('');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [isDefaultPinActive, setIsDefaultPinActive] = useState(false);

  // Auth / email verification state
  const [emailVerifiedFlag, setEmailVerifiedFlag] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState('');
  const [verifyErr, setVerifyErr] = useState('');

  const [actionError, setActionError] = useState('');
  const [cleanupNotice, setCleanupNotice] = useState('');

  // Per-shop isolated data state
  const [shopConfig, setShopConfig] =
    useState<ShopPublicConfig>(DEFAULT_SHOP_CONFIG);
  const [shopRecord, setShopRecord] = useState<ShopRecord | null>(null);
  const [shopRecordLoading, setShopRecordLoading] = useState(false);
  const [notifications, setNotifications] = useState<ShopNotification[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [orders, setOrders] = useState<PrintOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [previewOrder, setPreviewOrder] = useState<PrintOrder | null>(null);
  const [posterBusy, setPosterBusy] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const initialSnapshotDoneRef = useRef(false);
  const autoCleanupRanRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  // Unique customer print URL tied strictly to this owner's login credentials (UID)
  const printUrl = useMemo(() => {
    if (typeof window === 'undefined' || !uid) return '';
    return `${window.location.origin}/print/${uid}`;
  }, [uid]);

  // Reset per-account session state whenever the signed-in user switches
  useEffect(() => {
    setEmailVerifiedFlag(Boolean(user?.emailVerified));
    setVerifyMsg('');
    setVerifyErr('');
    setPinInput('');
    setPinError('');
    setActionError('');
    setCleanupNotice('');
    setPreviewOrder(null);
    setUnreadCount(0);
    setActiveTab('queue');
    autoCleanupRanRef.current = false;

    if (!uid) {
      setPinUnlocked(false);
      setShopConfig(DEFAULT_SHOP_CONFIG);
      setShopRecord(null);
      setNotifications([]);
      return;
    }

    try {
      setPinUnlocked(sessionStorage.getItem(getPinSessionKey(uid)) === 'true');
    } catch {
      setPinUnlocked(false);
    }
  }, [user, uid]);

  // Initialize & load this account's own shop settings, full record, notifications, and private PIN
  useEffect(() => {
    if (!authReady || !user || !uid || !emailVerifiedFlag) {
      setExpectedPinHash('');
      setShopRecord(null);
      setNotifications([]);
      return;
    }

    let cancelled = false;
    setPinLoading(true);
    setShopRecordLoading(true);
    setPinError('');

    ensureInitialShopDocs(uid, user.displayName)
      .then(async (data) => {
        if (cancelled) return;
        setShopConfig(data.config);
        setExpectedPinHash(data.pinHash);
        setIsDefaultPinActive(data.isDefaultPin);

        const [rec, notifs] = await Promise.all([
          fetchShopRecord(uid).catch(() => null),
          fetchShopNotifications(uid).catch(() => []),
        ]);
        if (!cancelled) {
          setShopRecord(rec);
          setNotifications(notifs);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setPinError(getFriendlyHindiError(err));
      })
      .finally(() => {
        if (!cancelled) {
          setPinLoading(false);
          setShopRecordLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, uid, emailVerifiedFlag]);

  const handleRefreshShopStatus = async () => {
    if (!uid) return;
    setShopRecordLoading(true);
    try {
      const [rec, notifs] = await Promise.all([
        fetchShopRecord(uid).catch(() => null),
        fetchShopNotifications(uid).catch(() => []),
      ]);
      setShopRecord(rec);
      setNotifications(notifs);
    } finally {
      setShopRecordLoading(false);
    }
  };

  const handleRefreshNotifications = async () => {
    if (!uid) return;
    setNotifLoading(true);
    try {
      const list = await fetchShopNotifications(uid);
      setNotifications(list);
    } finally {
      setNotifLoading(false);
    }
  };

  const handleMarkNotifRead = async (notifId: string) => {
    if (!uid) return;
    try {
      await markNotificationRead(uid, notifId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? {...n, read: true} : n)),
      );
    } catch {
      // Ignore transient errors
    }
  };

  // Attach live Firestore print queue listener scoped strictly to this shop (/shops/{uid}/orders)
  useEffect(() => {
    if (!authReady || !uid || !emailVerifiedFlag || !pinUnlocked) {
      setOrders([]);
      setOrdersLoading(false);
      initialSnapshotDoneRef.current = false;
      knownOrderIdsRef.current.clear();
      return;
    }

    setOrdersLoading(true);
    const ordersPath = `shops/${uid}/orders`;
    const q = query(
      collection(db, 'shops', uid, 'orders'),
      orderBy('createdAt', 'desc'),
      limit(100),
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const nextOrders: PrintOrder[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            shopId: String(d.shopId ?? uid),
            name: String(d.name ?? ''),
            orderNumber: String(d.orderNumber ?? ''),
            fileName: String(d.fileName ?? ''),
            fileUrl: String(d.fileUrl ?? ''),
            fileId: String(d.fileId ?? ''),
            fileMimeType: d.fileMimeType ?? 'image/jpeg',
            pages: Number(d.pages ?? 1),
            copies: Number(d.copies ?? 1),
            color: Boolean(d.color),
            total: Number(d.total ?? 0),
            payMethod: d.payMethod === 'UPI' ? 'UPI' : 'CASH',
            status: d.status === 'printed' ? 'printed' : 'new',
            fileDeleted: Boolean(d.fileDeleted),
            createdAt: d.createdAt ?? null,
            printedAt: d.printedAt ?? null,
          };
        });

        // Detect newly arrived orders after initial snapshot
        if (initialSnapshotDoneRef.current) {
          let newlyArrived = 0;
          for (const ord of nextOrders) {
            if (!knownOrderIdsRef.current.has(ord.id) && ord.status === 'new') {
              newlyArrived += 1;
            }
          }
          if (newlyArrived > 0) {
            setUnreadCount((prev) => prev + newlyArrived);
            if (soundEnabledRef.current) {
              playNewOrderBeep();
            }
          }
        } else {
          initialSnapshotDoneRef.current = true;
          const newCount = nextOrders.filter((o) => o.status === 'new').length;
          setUnreadCount(newCount);

          // Run 24-hour auto-cleanup once on dashboard load for this shop
          if (!autoCleanupRanRef.current) {
            autoCleanupRanRef.current = true;
            cleanupExpiredUnprintedOrders(uid, nextOrders)
              .then((cleanedCount) => {
                if (cleanedCount > 0) {
                  setCleanupNotice(
                    `24 घंटे से पुरानी ${cleanedCount} अप्रिंटेड फ़ाइलें सुरक्षा हेतु स्वतः हटा दी गईं।`,
                  );
                }
              })
              .catch(() => {});
          }
        }

        knownOrderIdsRef.current = new Set(nextOrders.map((o) => o.id));
        setOrders(nextOrders);
        setOrdersLoading(false);
      },
      (error) => {
        setOrdersLoading(false);
        setActionError(getFriendlyHindiError(error));
        handleFirestoreError(error, OperationType.LIST, ordersPath);
      },
    );

    return unsubscribe;
  }, [authReady, uid, emailVerifiedFlag, pinUnlocked]);

  const handleRecheckVerification = async () => {
    if (!user) return;
    setVerifyBusy(true);
    setVerifyErr('');
    setVerifyMsg('');
    try {
      await user.reload();
      await user.getIdToken(true);
      if (user.emailVerified) {
        setEmailVerifiedFlag(true);
      } else {
        setVerifyErr(
          'ईमेल अभी वेरिफाई नहीं हुआ है। कृपया अपने इनबॉक्स (या स्पैम फ़ोल्डर) में आए लिंक पर क्लिक करें।',
        );
      }
    } catch (err) {
      setVerifyErr(getFriendlyHindiError(err));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setVerifyBusy(true);
    setVerifyErr('');
    setVerifyMsg('');
    try {
      await resendOwnerVerificationEmail();
      setVerifyMsg('वेरिफिकेशन ईमेल दोबारा भेज दिया गया है। कृपया इनबॉक्स जाँचें।');
    } catch (err) {
      setVerifyErr(getFriendlyHindiError(err));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleUnlockPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    if (!pinInput.trim()) {
      setPinError('कृपया डैशबोर्ड PIN दर्ज करें।');
      return;
    }
    const enteredHash = await sha256Hex(pinInput.trim());
    if (expectedPinHash && enteredHash === expectedPinHash) {
      setPinUnlocked(true);
      setPinInput('');
      if (uid) {
        try {
          sessionStorage.setItem(getPinSessionKey(uid), 'true');
        } catch {
          // Ignore session storage errors
        }
      }
    } else {
      setPinError('गलत PIN। कृपया सही ओनर PIN दर्ज करें।');
    }
  };

  const handleLockDashboard = () => {
    setPinUnlocked(false);
    if (uid) {
      try {
        sessionStorage.removeItem(getPinSessionKey(uid));
      } catch {
        // Ignore
      }
    }
  };

  const handleSignOut = async () => {
    handleLockDashboard();
    await signOutShopOwner();
  };

  const handleMarkPrinted = async (order: PrintOrder) => {
    if (!uid) return;
    setActionError('');
    setMarkingId(order.id);
    try {
      await markOrderPrinted(uid, order);
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      setActionError(getFriendlyHindiError(err));
    } finally {
      setMarkingId(null);
    }
  };

  const handleDeleteOrder = async (order: PrintOrder) => {
    if (!uid) return;
    setActionError('');
    setMarkingId(order.id);
    try {
      await deleteOrderRecord(uid, order);
    } catch (err) {
      setActionError(getFriendlyHindiError(err));
    } finally {
      setMarkingId(null);
    }
  };

  const handleManualCleanup = async () => {
    if (!uid) return;
    setActionError('');
    setCleanupNotice('');
    try {
      const count = await cleanupExpiredUnprintedOrders(uid, orders);
      if (count > 0) {
        setCleanupNotice(
          `24 घंटे से पुरानी ${count} अप्रिंटेड फ़ाइलें सफलतापूर्वक हटा दी गईं।`,
        );
      } else {
        setCleanupNotice('24 घंटे से पुरानी कोई अप्रिंटेड फ़ाइल शेष नहीं है।');
      }
    } catch (err) {
      setActionError(getFriendlyHindiError(err));
    }
  };

  const handleDownloadPoster = async () => {
    setPosterBusy(true);
    setActionError('');
    try {
      await downloadA4Poster({
        shopName: shopConfig.shopName,
        printUrl,
        bwRate: shopConfig.bwRate,
        colorRate: shopConfig.colorRate,
      });
    } catch (err) {
      setActionError(getFriendlyHindiError(err));
    } finally {
      setPosterBusy(false);
    }
  };

  const handleCopyPrintUrl = async () => {
    try {
      await navigator.clipboard.writeText(printUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const filteredOrders = useMemo(() => {
    return orders.filter((ord) => {
      if (filter === 'new' && ord.status !== 'new') return false;
      if (filter === 'printed' && ord.status !== 'printed') return false;
      if (searchTerm.trim()) {
        const needle = searchTerm.trim().toLowerCase();
        const hay = `${ord.name} ${ord.orderNumber} ${ord.fileName}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [orders, filter, searchTerm]);

  const stats = useMemo(() => {
    const totalOrders = orders.length;
    const pendingCount = orders.filter((o) => o.status === 'new').length;
    const printedCount = orders.filter((o) => o.status === 'printed').length;
    const totalRevenue = orders.reduce((acc, o) => acc + o.total, 0);
    return {totalOrders, pendingCount, printedCount, totalRevenue};
  }, [orders]);

  const formatOrderTime = (order: PrintOrder) => {
    if (!order.createdAt) return 'अभी';
    const d = order.createdAt.toDate();
    return d.toLocaleTimeString('hi-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // --- Gate 1: Auth loading ---
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8f7f5] dark:bg-[#111317] text-stone-600 dark:text-stone-400 text-sm">
        डैशबोर्ड लोड हो रहा है...
      </div>
    );
  }

  // --- Gate 2: Owner Login / Sign-Up (Google + Email/Password) ---
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317]">
        <header className="w-full border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
            <span className="text-lg font-bold tracking-tight text-stone-900 dark:text-stone-100 whitespace-nowrap shrink-0">
              Smart QR Print
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onToggleDark}
                className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                aria-label={darkMode ? 'लाइट मोड' : 'डार्क मोड'}
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
          <div className="w-full grid grid-cols-1 lg:grid-cols-[1fr_minmax(360px,440px)] gap-10 lg:gap-16 items-center">
            {/* Right Center on Desktop (Top on Mobile): Shop Dashboard Login / Sign-Up Card */}
            <div className="w-full flex flex-col items-center lg:items-end gap-3 order-1 lg:order-2">
              <OwnerAuthCard />
              {onNavigate && (
                <div className="w-full max-w-[440px] flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs font-semibold text-stone-600 dark:text-stone-400">
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="hover:text-[#f26b1d] transition-colors"
                  >
                    शॉप ओनर लॉग-इन
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/register')}
                    className="hover:text-[#f26b1d] transition-colors"
                  >
                    नई दुकान रजिस्टर करें
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin')}
                    className="hover:text-[#f26b1d] transition-colors"
                  >
                    एडमिन पैनल
                  </button>
                </div>
              )}
            </div>

            {/* Left Center on Desktop: Landing Page Description & Highlights */}
            <section className="w-full max-w-xl mx-auto lg:mx-0 space-y-6 order-2 lg:order-1">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#f26b1d] tracking-wide">
                  Smart QR Print · प्रिंट और CSC शॉप के लिए
                </p>
                <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight leading-[1.2] text-stone-900 dark:text-stone-100 [text-wrap:balance]">
                  हर दुकान के लिए अपना तेज़ और सुरक्षित QR प्रिंट काउंटर
                </h2>
                <p className="text-sm sm:text-base text-stone-600 dark:text-stone-400 leading-relaxed max-w-[62ch]">
                  ग्राहक अपने मोबाइल कैमरे से आपकी दुकान का QR कोड स्कैन करके बिना किसी ऐप या लॉग-इन के फ़ोटो, PDF और ID कार्ड सीधे आपके लाइव प्रिंट क्यू में भेज सकते हैं। WhatsApp या केबल से फ़ाइल लेने की झंझट खत्म करें।
                </p>
              </div>

              {/* Clean Editorial Numbered Highlights */}
              <div className="border-t border-stone-200 dark:border-stone-800 divide-y divide-stone-200 dark:divide-stone-800">
                <div className="py-3.5 flex items-baseline gap-4">
                  <span className="font-mono text-xs font-semibold text-[#f26b1d] tabular-nums shrink-0">
                    01.
                  </span>
                  <div className="space-y-0.5 min-w-0">
                    <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                      हर लॉग-इन के लिए अलग QR कोड और डैशबोर्ड
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                      आपके खाते का QR कोड स्कैन होते ही ग्राहक के सभी प्रिंट ऑर्डर केवल आपके ही डैशबोर्ड में दिखाई देते हैं।
                    </p>
                  </div>
                </div>

                <div className="py-3.5 flex items-baseline gap-4">
                  <span className="font-mono text-xs font-semibold text-[#f26b1d] tabular-nums shrink-0">
                    02.
                  </span>
                  <div className="space-y-0.5 min-w-0">
                    <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                      स्मार्ट ID मेकर और 4G ऑटो इमेज एन्हांस
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                      ग्राहक खुद आधार या PAN कार्ड का फ्रंट-बैक A4 शीट पर सेट कर सकते हैं और फ़ोटो की चमक व शार्पनेस बढ़ाकर भेज सकते हैं।
                    </p>
                  </div>
                </div>

                <div className="py-3.5 flex items-baseline gap-4">
                  <span className="font-mono text-xs font-semibold text-[#f26b1d] tabular-nums shrink-0">
                    03.
                  </span>
                  <div className="space-y-0.5 min-w-0">
                    <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                      ऑटो रेट कैलकुलेशन और UPI भुगतान
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                      अपने हिसाब से B&amp;W व कलर रेट और UPI ID सेट करें — पेज और कॉपी के अनुसार कुल राशि अपने आप जुड़ जाती है।
                    </p>
                  </div>
                </div>

                <div className="py-3.5 flex items-baseline gap-4">
                  <span className="font-mono text-xs font-semibold text-[#f26b1d] tabular-nums shrink-0">
                    04.
                  </span>
                  <div className="space-y-0.5 min-w-0">
                    <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                      गोपनीयता सुरक्षा और ऑटो फ़ाइल डिलीशन
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                      प्रिंट पूरा होते ही ग्राहक के दस्तावेज़ सर्वर से स्थायी रूप से हट जाते हैं; अप्रिंटेड फ़ाइलें 24 घंटे में स्वतः साफ़ हो जाती हैं।
                    </p>
                  </div>
                </div>
              </div>

              {/* Quiet Workflow Line */}
              <div className="pt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-stone-500 dark:text-stone-400">
                <span>1. QR पोस्टर लगाएँ</span>
                <span aria-hidden="true">·</span>
                <span>2. ग्राहक फ़ाइल भेजे</span>
                <span aria-hidden="true">·</span>
                <span>3. तुरंत प्रिंट निकालें</span>
              </div>
            </section>
          </div>
        </main>
      </div>
    );
  }

  // --- Gate 2b: Email Verification Required (after Email/Password Signup) ---
  if (!emailVerifiedFlag) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317]">
        <header className="w-full border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
            <span className="text-lg font-bold tracking-tight text-stone-900 dark:text-stone-100 whitespace-nowrap shrink-0">
              Smart QR Print
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 h-10 rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
            >
              साइन-आउट
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-8 space-y-5">
            <div className="w-12 h-12 rounded-xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center">
              <Mail className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
                अपना ईमेल वेरिफाई करें
              </h1>
              <p className="text-sm text-stone-600 dark:text-stone-400 mt-1.5 leading-relaxed">
                हमने <strong className="text-stone-900 dark:text-stone-100">{user.email}</strong> पर वेरिफिकेशन लिंक भेजा है। लिंक पर क्लिक करने के बाद नीचे वाला बटन दबाएँ।
              </p>
            </div>

            {verifyErr && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-300">
                {verifyErr}
              </div>
            )}

            {verifyMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {verifyMsg}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleRecheckVerification}
                disabled={verifyBusy}
                className="w-full h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                {verifyBusy ? 'जांच हो रही है...' : 'मैंने वेरिफाई कर लिया — आगे बढ़ें'}
              </button>

              <button
                type="button"
                onClick={handleResendVerification}
                disabled={verifyBusy}
                className="w-full h-11 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-800 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold text-sm transition-colors"
              >
                वेरिफिकेशन ईमेल दोबारा भेजें
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // --- Gate 2c: Shop Registration Approval / Active Status Gate (non-legacy shops) ---
  if (
    shopRecord &&
    !shopRecord.isLegacy &&
    (shopRecord.registrationStatus !== 'approved' ||
      shopRecord.accountStatus !== 'active') &&
    !isAdminUser
  ) {
    const isRejected = shopRecord.registrationStatus === 'rejected';
    const isPending = shopRecord.registrationStatus === 'pending';
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317]">
        <header className="w-full border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <span className="text-lg font-bold tracking-tight text-stone-900 dark:text-stone-100">
              Smart QR Print
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 h-10 rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              साइन-आउट
            </button>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-8 space-y-5 text-center">
            <div
              className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto ${
                isRejected
                  ? 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                  : isPending
                    ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                    : 'bg-stone-200 dark:bg-stone-800 text-stone-600 dark:text-stone-300'
              }`}
            >
              {isRejected ? (
                <XCircle className="w-7 h-7" />
              ) : (
                <Clock className="w-7 h-7" />
              )}
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
                {isRejected
                  ? 'दुकान आवेदन अस्वीकृत किया गया'
                  : isPending
                    ? 'एडमिन सत्यापन लंबित है'
                    : 'आपका दुकान खाता निष्क्रिय है'}
              </h1>
              <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                {isRejected
                  ? 'आपकी दुकान का पंजीकरण आवेदन स्वीकार नहीं किया गया है।'
                  : isPending
                    ? `"${shopRecord.shopName}" का पंजीकरण प्राप्त हो गया है। एडमिन द्वारा स्वीकृत होने के बाद आप डैशबोर्ड का उपयोग कर सकेंगे।`
                    : 'आपका दुकान खाता अस्थायी रूप से निष्क्रिय किया गया है। कृपया एडमिन से संपर्क करें।'}
              </p>
              {isRejected && shopRecord.rejectionReason && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 text-left">
                  <strong>कारण:</strong> {shopRecord.rejectionReason}
                </div>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={shopRecordLoading}
                onClick={handleRefreshShopStatus}
                className="flex-1 h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-4 h-4 ${shopRecordLoading ? 'animate-spin' : ''}`}
                />
                स्थिति पुनः जाँचें
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex-1 h-11 rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-semibold text-stone-700 dark:text-stone-200"
              >
                साइन-आउट
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // --- Gate 3: Owner PIN Lock Screen ---
  if (!pinUnlocked) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317]">
        <header className="w-full border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
            <span className="text-lg font-bold tracking-tight text-stone-900 dark:text-stone-100 whitespace-nowrap shrink-0">
              Smart QR Print
            </span>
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
                onClick={handleSignOut}
                className="px-4 h-10 rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
              >
                साइन-आउट
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <form
            onSubmit={handleUnlockPin}
            className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-8"
          >
            <div className="w-12 h-12 rounded-xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center mb-5">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100 mb-1.5">
              ओनर डैशबोर्ड PIN दर्ज करें
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400 mb-5">
              {user.email} के रूप में लॉग-इन हैं। प्रिंट क्यू अनलॉक करने के लिए अपना PIN डालें।
            </p>

            {isDefaultPinActive && (
              <div className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300">
                पहली बार उपयोग के लिए डिफ़ॉल्ट PIN <span className="font-mono font-bold">1234</span> है। अंदर जाकर सेटिंग्स से नया PIN सेट कर लें।
              </div>
            )}

            <label
              htmlFor="owner-pin-unlock"
              className="block text-sm font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
            >
              डैशबोर्ड PIN
            </label>
            <input
              id="owner-pin-unlock"
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={8}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              className="w-full h-12 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-stone-900 dark:text-stone-100 font-mono text-xl tracking-[0.35em] text-center focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
            />

            {pinError && (
              <p className="mt-3 text-sm text-red-600 dark:text-red-400 font-medium">
                {pinError}
              </p>
            )}

            <button
              type="submit"
              disabled={pinLoading || !expectedPinHash}
              className="mt-5 w-full h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-semibold text-sm transition-colors"
            >
              {pinLoading ? 'जांच हो रही है...' : 'डैशबोर्ड अनलॉक करें'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  // --- Main Unlocked Shop Dashboard ---
  return (
    <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-[#191c22]/95 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className="text-lg font-bold tracking-tight text-stone-900 dark:text-stone-100 whitespace-nowrap shrink-0"
          >
            Smart QR Print
          </button>

          {/* Zone 2: Clean single-line nav links */}
          <nav className="flex items-center gap-5 sm:gap-7 text-sm font-semibold overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`h-16 inline-flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'queue'
                  ? 'border-[#f26b1d] text-[#f26b1d]'
                  : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              <span>प्रिंट क्यू</span>
              {unreadCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md bg-[#f26b1d] text-white font-mono text-xs tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('poster')}
              className={`h-16 inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'poster'
                  ? 'border-[#f26b1d] text-[#f26b1d]'
                  : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              <span>QR पोस्टर</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`h-16 inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'border-[#f26b1d] text-[#f26b1d]'
                  : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              <span>सेटिंग्स</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`h-16 inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'profile'
                  ? 'border-[#f26b1d] text-[#f26b1d]'
                  : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              <UserCircle className="w-4 h-4 hidden sm:inline" />
              <span>प्रोफ़ाइल</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('notifications');
                handleRefreshNotifications();
              }}
              className={`h-16 inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'notifications'
                  ? 'border-[#f26b1d] text-[#f26b1d]'
                  : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              <Bell className="w-4 h-4 hidden sm:inline" />
              <span>सूचनाएँ</span>
              {unreadNotifCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-md bg-sky-600 text-white font-mono text-[11px] tabular-nums">
                  {unreadNotifCount}
                </span>
              )}
            </button>
          </nav>

          {/* Zone 3: Primary action + utility controls */}
          <div className="flex items-center gap-2 shrink-0">
            {isAdminUser && onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="hidden md:inline-flex items-center justify-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#f26b1d]/10 border border-[#f26b1d]/30 text-xs font-semibold text-[#f26b1d] hover:bg-[#f26b1d]/20 transition-colors whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                एडमिन पैनल
              </button>
            )}
            <button
              type="button"
              onClick={onToggleDark}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
              aria-label={darkMode ? 'लाइट मोड चालू करें' : 'डार्क मोड चालू करें'}
              title={darkMode ? 'लाइट मोड' : 'डार्क मोड'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleLockDashboard}
              className="hidden sm:inline-flex items-center justify-center gap-1.5 px-3.5 h-10 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
              title="डैशबोर्ड लॉक करें"
            >
              <Lock className="w-3.5 h-3.5" />
              लॉक
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
              aria-label="साइन-आउट"
              title="साइन-आउट"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Shop Identity + Alert Banners */}
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-semibold text-stone-500 dark:text-stone-400 mb-1">
              शॉप डैशबोर्ड · {shopConfig.shopName}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
              {activeTab === 'queue'
                ? 'लाइव प्रिंट क्यू'
                : activeTab === 'poster'
                  ? 'दुकान QR कोड एवं A4 पोस्टर'
                  : activeTab === 'profile'
                    ? 'दुकान प्रोफ़ाइल एवं खाता'
                    : activeTab === 'notifications'
                      ? 'सूचनाएँ (Notifications)'
                      : 'दुकान सेटिंग्स'}
            </h1>
          </div>

          {activeTab === 'queue' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playNewOrderBeep();
                }}
                className={`inline-flex items-center gap-2 px-4 h-11 rounded-xl border text-sm font-semibold transition-colors whitespace-nowrap ${
                  soundEnabled
                    ? 'border-[#f26b1d]/40 bg-[#f26b1d]/10 text-[#f26b1d]'
                    : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191c22] text-stone-600 dark:text-stone-400'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
                {soundEnabled ? 'बीप अलर्ट चालू' : 'बीप अलर्ट बंद'}
              </button>

              <button
                type="button"
                onClick={handleDownloadPoster}
                disabled={posterBusy}
                className="inline-flex items-center gap-2 px-4 h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                {posterBusy ? 'तैयार हो रहा है...' : 'QR पोस्टर डाउनलोड करें'}
              </button>
            </div>
          )}
        </div>

        {actionError && (
          <div className="mb-5 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 font-medium">
            {actionError}
          </div>
        )}

        {cleanupNotice && (
          <div className="mb-5 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-700 dark:text-emerald-300 font-medium flex items-center justify-between gap-4">
            <span>{cleanupNotice}</span>
            <button
              type="button"
              onClick={() => setCleanupNotice('')}
              className="text-xs font-semibold underline shrink-0"
            >
              ठीक है
            </button>
          </div>
        )}

        {/* TAB 1: LIVE PRINT QUEUE (Desktop 2-Column Workspace) */}
        {activeTab === 'queue' && (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 items-start">
            {/* Left Main Column */}
            <div className="space-y-5 min-w-0">
              {/* KPI Summary Bar (clean hairline divided, no nested cards) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-stone-800">
                <div className="p-4 sm:p-5">
                  <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                    नए ऑर्डर
                  </div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#f26b1d]">
                    {stats.pendingCount}
                  </div>
                </div>
                <div className="p-4 sm:p-5">
                  <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                    प्रिंट हो चुके
                  </div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    {stats.printedCount}
                  </div>
                </div>
                <div className="p-4 sm:p-5">
                  <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                    कुल ऑर्डर
                  </div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
                    {stats.totalOrders}
                  </div>
                </div>
                <div className="p-4 sm:p-5">
                  <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                    कुल राशि
                  </div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
                    ₹{stats.totalRevenue}
                  </div>
                </div>
              </div>

              {/* Filter & Search Toolbar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/80 self-start">
                  {(
                    [
                      {id: 'all', label: `सभी (${stats.totalOrders})`},
                      {id: 'new', label: `नए (${stats.pendingCount})`},
                      {id: 'printed', label: `प्रिंट हुए (${stats.printedCount})`},
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setFilter(item.id)}
                      className={`px-3.5 h-9 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        filter === item.id
                          ? 'bg-white dark:bg-[#191c22] text-stone-900 dark:text-stone-100 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 sm:max-w-xs">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="नाम या ऑर्डर नंबर खोजें..."
                    className="w-full h-11 pl-10 pr-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
                  />
                </div>
              </div>

              {/* Order Cards List */}
              {ordersLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-36 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-10 text-center">
                  <div className="w-12 h-12 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-500 flex items-center justify-center mx-auto mb-4">
                    <Printer className="w-6 h-6" />
                  </div>
                  <h2 className="text-base font-bold text-stone-900 dark:text-stone-100 mb-1.5">
                    {orders.length === 0
                      ? 'अभी कोई प्रिंट ऑर्डर नहीं आया है'
                      : 'इस फ़िल्टर में कोई ऑर्डर नहीं मिला'}
                  </h2>
                  <p className="text-sm text-stone-500 dark:text-stone-400 max-w-md mx-auto">
                    {orders.length === 0
                      ? 'दाईं ओर दिया गया QR कोड ग्राहकों को स्कैन कराएँ। जैसे ही कोई ग्राहक फ़ाइल भेजेगा, यहाँ लाइव ऑर्डर और बीप अलर्ट आएगा।'
                      : 'कृपया खोज शब्द बदलें या "सभी" टैब चुनें।'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {filteredOrders.map((order) => {
                    const isNew = order.status === 'new';
                    const isPdf = order.fileMimeType === 'application/pdf';
                    const isBusy = markingId === order.id;

                    return (
                      <article
                        key={order.id}
                        className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5 transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                          {/* Left Order Details */}
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 truncate">
                                {order.name}
                              </h3>
                              <span className="font-mono text-xs font-semibold text-stone-500 dark:text-stone-400 tabular-nums">
                                {order.orderNumber}
                              </span>
                              <span
                                aria-hidden="true"
                                className="text-stone-300 dark:text-stone-700"
                              >
                                ·
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-bold ${
                                  isNew
                                    ? 'text-[#f26b1d]'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {isNew ? (
                                  <Clock className="w-3.5 h-3.5" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                )}
                                {isNew ? 'नया' : 'प्रिंट हुआ'}
                              </span>
                            </div>

                            {/* File name row */}
                            <div className="flex items-center gap-2 text-sm text-stone-700 dark:text-stone-300 min-w-0">
                              {isPdf ? (
                                <FileText className="w-4 h-4 text-red-500 shrink-0" />
                              ) : (
                                <ImageIcon className="w-4 h-4 text-[#f26b1d] shrink-0" />
                              )}
                              <span className="truncate font-medium">
                                {order.fileName}
                              </span>
                            </div>

                            {/* Clean Unboxed Metadata Strip */}
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                              <span>
                                {order.pages} पेज × {order.copies} कॉपी
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-stone-700 dark:text-stone-300">
                                {order.color ? 'रंगीन (Color)' : 'ब्लैक एंड व्हाइट (B/W)'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                भुगतान: {order.payMethod === 'UPI' ? 'UPI' : 'कैश'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{formatOrderTime(order)}</span>
                            </div>
                          </div>

                          {/* Right Price Summary */}
                          <div className="sm:text-right shrink-0">
                            <div className="text-xs text-stone-500 dark:text-stone-400">
                              कुल राशि
                            </div>
                            <div className="text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
                              ₹{order.total}
                            </div>
                          </div>
                        </div>

                        {/* Divider + Action Buttons */}
                        <div className="mt-4 pt-4 border-t border-stone-100 dark:border-stone-800/80 flex flex-wrap items-center justify-between gap-3">
                          {order.fileDeleted || !order.fileUrl ? (
                            <div className="inline-flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                              <span>ग्राहक की गोपनीयता के लिए फ़ाइल हटा दी गई है</span>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => setPreviewOrder(order)}
                                className="inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white font-semibold text-sm transition-colors whitespace-nowrap"
                              >
                                <Printer className="w-4 h-4" />
                                फ़ाइल खोलें / प्रिंट
                              </button>

                              <a
                                href={order.fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 h-11 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                नया टैब
                              </a>
                            </div>
                          )}

                          <div className="flex items-center gap-2">
                            {isNew ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleMarkPrinted(order)}
                                className="inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm transition-colors whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                {isBusy ? 'अपडेट हो रहा है...' : 'प्रिंट हो गया ✓'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteOrder(order)}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 h-10 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-red-600 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-900 text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                रिकॉर्ड हटाएँ
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Sidebar Column: Live QR + Poster + 24h Auto-Cleanup */}
            <aside className="space-y-5">
              {/* Live Scannable QR Card */}
              <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 text-center">
                <div className="inline-flex items-center gap-2 text-sm font-bold text-stone-900 dark:text-stone-100 mb-1">
                  <QrCode className="w-4 h-4 text-[#f26b1d]" />
                  <span>आपकी दुकान का यूनिक QR कोड</span>
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 mb-4">
                  इस QR को स्कैन करने पर ग्राहक के ऑर्डर केवल आपके इसी डैशबोर्ड पर आएंगे
                </p>

                <QrCodeCanvas
                  value={printUrl}
                  size={200}
                  label="आपकी दुकान का प्रिंट QR कोड"
                />

                <div className="mt-4 text-xs text-stone-600 dark:text-stone-400 flex items-center justify-center gap-2 tabular-nums">
                  <span>B/W: ₹{shopConfig.bwRate}/पेज</span>
                  <span aria-hidden="true">·</span>
                  <span>रंगीन: ₹{shopConfig.colorRate}/पेज</span>
                </div>

                <div className="mt-4 space-y-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadPoster}
                    disabled={posterBusy}
                    className="w-full h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    {posterBusy ? 'पोस्टर बन रहा है...' : 'QR पोस्टर डाउनलोड करें'}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyPrintUrl}
                    className="w-full h-10 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {copiedUrl ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedUrl ? 'QR लिंक कॉपी हुआ' : 'QR लिंक कॉपी करें'}
                  </button>
                </div>
              </div>

              {/* 24-Hour Privacy Auto-Cleanup Card */}
              <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-stone-900 dark:text-stone-100">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>24-घंटे ऑटो-क्लीनअप सुरक्षा</span>
                </div>
                <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                  डैशबोर्ड खुलने पर 24 घंटे से पुरानी अप्रिंटेड फ़ाइलें स्वतः हटा दी जाती हैं। "प्रिंट हो गया ✓" दबाते ही ग्राहक की फ़ाइल तुरंत डिलीट होती है।
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                  नोट: यदि डैशबोर्ड और सर्वर बंद हों, तो पूरी तरह बैकग्राउंड ऑटो-डिलीशन के लिए Firebase Cloud Function (शेड्यूल जॉब) आवश्यक होता है।
                </p>
                <button
                  type="button"
                  onClick={handleManualCleanup}
                  className="w-full h-10 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                >
                  पुरानी फ़ाइलें अभी साफ़ करें
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* TAB 2: DEDICATED QR POSTER STUDIO */}
        {activeTab === 'poster' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
            {/* Live Poster Preview */}
            <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white p-6 sm:p-8 text-center text-stone-900">
              <div className="rounded-xl bg-[#f26b1d] text-white py-5 px-4 mb-6">
                <div className="text-xl sm:text-2xl font-bold">
                  {shopConfig.shopName}
                </div>
                <div className="text-xs opacity-90 mt-1">
                  Smart QR Print · त्वरित मोबाइल प्रिंट सेवा
                </div>
              </div>

              <div className="text-2xl font-bold text-stone-900">
                प्रिंट के लिए स्कैन करें
              </div>
              <div className="text-base font-bold text-[#f26b1d] mb-5">
                Scan to Print
              </div>

              <div className="inline-block p-3 rounded-2xl border-2 border-[#f26b1d] bg-stone-50">
                <QrCodeCanvas value={printUrl} size={230} />
              </div>

              <div className="mt-6 grid grid-cols-2 divide-x divide-orange-200 rounded-xl bg-orange-50 border border-orange-200 py-4">
                <div>
                  <div className="text-xs font-semibold text-stone-600">
                    ब्लैक एंड व्हाइट (B/W)
                  </div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-stone-900 mt-0.5">
                    ₹{shopConfig.bwRate}/पेज
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-stone-600">
                    रंगीन प्रिंट (Color)
                  </div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#f26b1d] mt-0.5">
                    ₹{shopConfig.colorRate}/पेज
                  </div>
                </div>
              </div>

              <p className="mt-4 text-xs text-stone-500">
                कोई ऐप इंस्टॉल नहीं · प्रिंट के बाद फ़ाइल स्वतः डिलीट
              </p>
            </div>

            {/* Poster Instructions & Download */}
            <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 sm:p-8 space-y-5">
              <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">
                प्रिंट-रेडी A4 काउंटर पोस्टर
              </h2>
              <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                यह पोस्टर उच्च रिज़ॉल्यूशन (A4 साइज़) में तैयार होता है। इसे डाउनलोड करके प्रिंट करें और अपनी दुकान के काउंटर या शीशे पर चिपकाएँ ताकि ग्राहक बिना व्हाट्सऐप या ईमेल किए सीधे प्रिंट भेज सकें।
              </p>

              <div className="space-y-2 text-sm text-stone-700 dark:text-stone-300">
                <div>• दुकान का नाम: <span className="font-semibold">{shopConfig.shopName}</span></div>
                <div>• ग्राहक URL: <span className="font-mono text-xs break-all text-stone-500 dark:text-stone-400">{printUrl}</span></div>
                <div>• दरें: <span className="font-mono tabular-nums">B/W ₹{shopConfig.bwRate} · रंगीन ₹{shopConfig.colorRate}</span></div>
              </div>

              <div className="pt-2 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleDownloadPoster}
                  disabled={posterBusy}
                  className="inline-flex items-center justify-center gap-2 px-6 h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-semibold text-sm transition-colors"
                >
                  <Download className="w-4 h-4" />
                  {posterBusy ? 'पोस्टर बन रहा है...' : 'QR पोस्टर डाउनलोड करें (A4 PNG)'}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="inline-flex items-center justify-center gap-2 px-5 h-12 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-800 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold text-sm transition-colors"
                >
                  <Settings className="w-4 h-4" />
                  नाम या दर बदलें
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: SHOP SETTINGS */}
        {activeTab === 'settings' && (
          <ShopSettingsPanel
            shopId={uid}
            config={shopConfig}
            onConfigSaved={async (nextConfig, newPinHash) => {
              setShopConfig(nextConfig);
              if (newPinHash) {
                setExpectedPinHash(newPinHash);
                const defHash = await sha256Hex(DEFAULT_OWNER_PIN);
                setIsDefaultPinActive(newPinHash === defHash);
              }
            }}
          />
        )}

        {/* TAB 4: SHOP PROFILE & PASSWORD */}
        {activeTab === 'profile' && shopRecord && (
          <ShopProfilePanel
            shop={shopRecord}
            onProfileUpdated={(nextConfig, nextShop) => {
              setShopConfig(nextConfig);
              setShopRecord(nextShop);
            }}
            onSignOut={handleSignOut}
          />
        )}

        {/* TAB 5: SHOP NOTIFICATIONS */}
        {activeTab === 'notifications' && (
          <div className="max-w-3xl rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold">प्राप्त सूचनाएँ</h2>
              <button
                type="button"
                disabled={notifLoading}
                onClick={handleRefreshNotifications}
                className="h-9 px-3 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${notifLoading ? 'animate-spin' : ''}`}
                />
                रिफ्रेश
              </button>
            </div>
            {notifications.length === 0 ? (
              <p className="text-sm text-stone-500 dark:text-stone-400 py-8 text-center">
                अभी कोई नई सूचना नहीं है।
              </p>
            ) : (
              <div className="divide-y divide-stone-200 dark:divide-stone-800">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                      n.read ? 'opacity-75' : ''
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            n.type === 'success'
                              ? 'bg-emerald-500'
                              : n.type === 'error'
                                ? 'bg-red-500'
                                : n.type === 'warning'
                                  ? 'bg-amber-500'
                                  : 'bg-sky-500'
                          }`}
                        />
                        <h3 className="text-sm font-bold">{n.title}</h3>
                        {!n.read && (
                          <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[#f26b1d]/10 text-[#f26b1d]">
                            नया
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                        {n.message}
                      </p>
                    </div>
                    {!n.read && (
                      <button
                        type="button"
                        onClick={() => handleMarkNotifRead(n.id)}
                        className="h-8 px-3 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-semibold shrink-0 hover:bg-stone-100 dark:hover:bg-stone-800"
                      >
                        पढ़ लिया
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Document Print Preview Modal */}
      <PrintPreviewModal
        order={previewOrder}
        onClose={() => setPreviewOrder(null)}
        onMarkPrinted={handleMarkPrinted}
        markingId={markingId}
      />
    </div>
  );
}
