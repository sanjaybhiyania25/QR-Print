import React, {useCallback, useEffect, useMemo, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  BarChart3,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Menu,
  Moon,
  Power,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Store,
  Sun,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  approveShop,
  checkIsCurrentUserAdmin,
  deleteShopByAdmin,
  fetchAllAdmins,
  fetchAllShops,
  fetchAllUsers,
  fetchPlatformSettings,
  fetchTotalOrderCounts,
  grantAdminRole,
  isBootstrapAdminEmail,
  isSafeDisplayUrl,
  rejectShop,
  revokeAdminRole,
  savePlatformSettings,
  setShopAccountStatus,
} from '../lib/adminService';
import {
  getFriendlyHindiError,
  resendOwnerVerificationEmail,
  sendOwnerPasswordReset,
  signInShopOwner,
  signInShopOwnerWithEmail,
  signOutShopOwner,
} from '../lib/firebase';
import {
  DEFAULT_PLATFORM_SETTINGS,
  SHOP_CATEGORIES,
  type AdminRecord,
  type PlatformSettings,
  type ShopRecord,
  type UserRecord,
} from '../types';
import {ShopRegistrationForm} from './ShopRegistrationForm';

interface AdminPanelProps {
  user: User | null;
  authReady: boolean;
  darkMode: boolean;
  onToggleDark: () => void;
  onNavigate: (path: string) => void;
}

type AdminSection =
  | 'overview'
  | 'register'
  | 'all'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'status'
  | 'logins'
  | 'users'
  | 'reports'
  | 'settings';

type ConfirmAction =
  | {kind: 'approve'; shop: ShopRecord}
  | {kind: 'reject'; shop: ShopRecord}
  | {kind: 'activate'; shop: ShopRecord}
  | {kind: 'deactivate'; shop: ShopRecord}
  | {kind: 'delete'; shop: ShopRecord}
  | {kind: 'grant_admin'; target: UserRecord}
  | {kind: 'revoke_admin'; target: UserRecord};

const PAGE_SIZE = 10;

const NAV_ITEMS: Array<{
  id: AdminSection;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{className?: string}>;
}> = [
  {id: 'overview', label: 'डैशबोर्ड ओवरव्यू', sublabel: 'Overview', icon: LayoutDashboard},
  {id: 'register', label: 'दुकान रजिस्ट्रेशन', sublabel: 'Register Shop', icon: UserPlus},
  {id: 'all', label: 'पंजीकृत दुकानें', sublabel: 'Registered Shops', icon: Store},
  {id: 'pending', label: 'लंबित अनुमोदन', sublabel: 'Pending Approvals', icon: Clock},
  {id: 'approved', label: 'स्वीकृत दुकानें', sublabel: 'Approved Shops', icon: CheckCircle2},
  {id: 'rejected', label: 'अस्वीकृत दुकानें', sublabel: 'Rejected Shops', icon: XCircle},
  {id: 'status', label: 'सक्रिय / निष्क्रिय', sublabel: 'Active / Inactive', icon: Power},
  {id: 'logins', label: 'शॉप लॉग-इन प्रबंधन', sublabel: 'Login Management', icon: KeyRound},
  {id: 'users', label: 'यूज़र प्रबंधन', sublabel: 'User Management', icon: Users},
  {id: 'reports', label: 'रिपोर्ट एवं विश्लेषण', sublabel: 'Reports & Analytics', icon: BarChart3},
  {id: 'settings', label: 'प्लेटफ़ॉर्म सेटिंग्स', sublabel: 'Settings', icon: Settings},
];

function formatDate(ts: ShopRecord['createdAt'] | UserRecord['createdAt']): string {
  if (!ts) return '—';
  try {
    return ts.toDate().toLocaleDateString('hi-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

function RegBadge({status}: {status: ShopRecord['registrationStatus']}) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3" />
        Approved
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-xs font-semibold whitespace-nowrap">
        <XCircle className="w-3 h-3" />
        Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-semibold whitespace-nowrap">
      <Clock className="w-3 h-3" />
      Pending
    </span>
  );
}

function AccountBadge({status}: {status: ShopRecord['accountStatus']}) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-xs font-semibold whitespace-nowrap">
        Active
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-xs font-semibold whitespace-nowrap">
      Inactive
    </span>
  );
}

export function AdminPanel({
  user,
  authReady,
  darkMode,
  onToggleDark,
  onNavigate,
}: AdminPanelProps) {
  const [adminCheckLoading, setAdminCheckLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  // Admin Login Form (when signed out)
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [verifyMsg, setVerifyMsg] = useState('');

  // Dashboard state
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [shops, setShops] = useState<ShopRecord[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [orderCounts, setOrderCounts] = useState<{
    totalOrders: number;
    byShop: Record<string, number>;
  }>({totalOrders: 0, byShop: {}});
  const [dataLoading, setDataLoading] = useState(false);
  const [feedback, setFeedback] = useState<{type: 'ok' | 'err'; text: string} | null>(
    null,
  );

  // Table Filters & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<'all' | 'active' | 'inactive'>(
    'all',
  );
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'shop_owner'>('all');
  const [page, setPage] = useState(1);

  // Modals
  const [selectedShop, setSelectedShop] = useState<ShopRecord | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Platform Settings Form
  const [settingsForm, setSettingsForm] = useState<
    Omit<PlatformSettings, 'updatedAt' | 'updatedBy'>
  >({...DEFAULT_PLATFORM_SETTINGS});
  const [settingsSaving, setSettingsSaving] = useState(false);

  // Verify admin privilege strictly on auth change
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setIsAdmin(false);
      setAdminCheckLoading(false);
      return;
    }
    let cancelled = false;
    setAdminCheckLoading(true);
    checkIsCurrentUserAdmin()
      .then((ok) => {
        if (!cancelled) setIsAdmin(ok);
      })
      .finally(() => {
        if (!cancelled) setAdminCheckLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const reloadAll = useCallback(async () => {
    if (!user || !isAdmin) return;
    setDataLoading(true);
    try {
      const [nextShops, nextUsers, nextAdmins, nextSettings] = await Promise.all([
        fetchAllShops(),
        fetchAllUsers(),
        fetchAllAdmins(),
        fetchPlatformSettings(),
      ]);
      setShops(nextShops);
      setUsers(nextUsers);
      setAdmins(nextAdmins);
      setSettingsForm({
        platformName: nextSettings.platformName,
        defaultBwRate: nextSettings.defaultBwRate,
        defaultColorRate: nextSettings.defaultColorRate,
        allowPublicRegistration: nextSettings.allowPublicRegistration,
        supportMobile: nextSettings.supportMobile,
        supportEmail: nextSettings.supportEmail,
        maintenanceNotice: nextSettings.maintenanceNotice,
      });
      const counts = await fetchTotalOrderCounts(nextShops);
      setOrderCounts(counts);
    } catch (err) {
      setFeedback({type: 'err', text: getFriendlyHindiError(err)});
    } finally {
      setDataLoading(false);
    }
  }, [user, isAdmin]);

  useEffect(() => {
    if (isAdmin && user) {
      reloadAll();
    }
  }, [isAdmin, user, reloadAll]);

  // Reset pagination when section or filters change
  useEffect(() => {
    setPage(1);
    setFeedback(null);
  }, [section, searchQuery, categoryFilter, accountFilter, roleFilter]);

  const adminUidSet = useMemo(
    () => new Set(admins.map((a) => a.uid)),
    [admins],
  );

  const metrics = useMemo(() => {
    const total = shops.length;
    const pending = shops.filter((s) => s.registrationStatus === 'pending').length;
    const approved = shops.filter((s) => s.registrationStatus === 'approved').length;
    const rejected = shops.filter((s) => s.registrationStatus === 'rejected').length;
    const active = shops.filter((s) => s.accountStatus === 'active').length;
    const inactive = shops.filter((s) => s.accountStatus === 'inactive').length;
    return {total, pending, approved, rejected, active, inactive};
  }, [shops]);

  const categoryBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of shops) {
      const cat = s.category || 'Other';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [shops]);

  const cityBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of shops) {
      const city = (s.city || 'अन्य').trim();
      counts[city] = (counts[city] || 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [shops]);

  const topShopsByOrders = useMemo(() => {
    return [...shops]
      .map((shop) => ({shop, count: orderCounts.byShop[shop.shopId] || 0}))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [shops, orderCounts]);

  const filteredShops = useMemo(() => {
    let list = shops;
    if (section === 'pending') {
      list = list.filter((s) => s.registrationStatus === 'pending');
    } else if (section === 'approved') {
      list = list.filter((s) => s.registrationStatus === 'approved');
    } else if (section === 'rejected') {
      list = list.filter((s) => s.registrationStatus === 'rejected');
    } else if (section === 'status' && accountFilter !== 'all') {
      list = list.filter((s) => s.accountStatus === accountFilter);
    }

    if (categoryFilter !== 'all') {
      list = list.filter((s) => s.category === categoryFilter);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((s) => {
        const hay = [
          s.shopName,
          s.ownerName,
          s.mobile,
          s.email,
          s.city,
          s.state,
          s.username,
          s.shopId,
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }
    return list;
  }, [shops, section, accountFilter, categoryFilter, searchQuery]);

  const filteredUsers = useMemo(() => {
    let list = users;
    if (roleFilter !== 'all') {
      list = list.filter((u) => {
        const isUserAdmin =
          u.role === 'admin' ||
          adminUidSet.has(u.userId) ||
          isBootstrapAdminEmail(u.email);
        return roleFilter === 'admin' ? isUserAdmin : !isUserAdmin;
      });
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((u) =>
        `${u.name} ${u.email} ${u.userId} ${u.shopId}`.toLowerCase().includes(q),
      );
    }
    return list;
  }, [users, roleFilter, searchQuery, adminUidSet]);

  const currentTotalItems =
    section === 'users' ? filteredUsers.length : filteredShops.length;
  const totalPages = Math.max(1, Math.ceil(currentTotalItems / PAGE_SIZE));
  const pagedShops = filteredShops.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pagedUsers = filteredUsers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Handlers
  const handleAdminGoogleLogin = async () => {
    setLoginBusy(true);
    setLoginError('');
    try {
      await signInShopOwner();
    } catch (err) {
      setLoginError(getFriendlyHindiError(err));
    } finally {
      setLoginBusy(false);
    }
  };

  const handleAdminEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError('');
    try {
      await signInShopOwnerWithEmail(loginEmail, loginPassword, true);
    } catch (err) {
      setLoginError(getFriendlyHindiError(err));
    } finally {
      setLoginBusy(false);
    }
  };

  const handleRecheckEmail = async () => {
    if (!user) return;
    setLoginBusy(true);
    setVerifyMsg('');
    setLoginError('');
    try {
      await user.reload();
      await user.getIdToken(true);
      if (user.emailVerified) {
        const ok = await checkIsCurrentUserAdmin();
        setIsAdmin(ok);
      } else {
        setLoginError('ईमेल अभी वेरिफाई नहीं हुआ है। कृपया अपना इनबॉक्स जाँचें।');
      }
    } catch (err) {
      setLoginError(getFriendlyHindiError(err));
    } finally {
      setLoginBusy(false);
    }
  };

  const handleSendPasswordReset = async (email: string) => {
    setFeedback(null);
    if (!email) {
      setFeedback({type: 'err', text: 'इस दुकान का ईमेल पता उपलब्ध नहीं है।'});
      return;
    }
    try {
      await sendOwnerPasswordReset(email);
      setFeedback({
        type: 'ok',
        text: `पासवर्ड रीसेट लिंक ${email} पर भेज दिया गया है।`,
      });
    } catch (err) {
      setFeedback({type: 'err', text: getFriendlyHindiError(err)});
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction || !user) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      if (confirmAction.kind === 'approve') {
        await approveShop(confirmAction.shop);
        setFeedback({
          type: 'ok',
          text: `"${confirmAction.shop.shopName}" को स्वीकृत एवं सक्रिय कर दिया गया है।`,
        });
      } else if (confirmAction.kind === 'reject') {
        await rejectShop(confirmAction.shop, rejectReason);
        setFeedback({
          type: 'ok',
          text: `"${confirmAction.shop.shopName}" का आवेदन अस्वीकृत कर दिया गया है।`,
        });
      } else if (confirmAction.kind === 'activate') {
        await setShopAccountStatus(confirmAction.shop, 'active');
        setFeedback({
          type: 'ok',
          text: `"${confirmAction.shop.shopName}" को सक्रिय (Active) कर दिया गया है।`,
        });
      } else if (confirmAction.kind === 'deactivate') {
        await setShopAccountStatus(confirmAction.shop, 'inactive');
        setFeedback({
          type: 'ok',
          text: `"${confirmAction.shop.shopName}" को निष्क्रिय (Inactive) कर दिया गया है।`,
        });
      } else if (confirmAction.kind === 'delete') {
        await deleteShopByAdmin(confirmAction.shop);
        setFeedback({
          type: 'ok',
          text: `"${confirmAction.shop.shopName}" का रिकॉर्ड डेटाबेस से हटा दिया गया है।`,
        });
        if (selectedShop?.shopId === confirmAction.shop.shopId) {
          setSelectedShop(null);
        }
      } else if (confirmAction.kind === 'grant_admin') {
        await grantAdminRole(confirmAction.target, user.uid);
        setFeedback({
          type: 'ok',
          text: `"${confirmAction.target.name || confirmAction.target.email}" को एडमिन अधिकार दिए गए।`,
        });
      } else if (confirmAction.kind === 'revoke_admin') {
        await revokeAdminRole(confirmAction.target.userId, user.uid);
        setFeedback({
          type: 'ok',
          text: `"${confirmAction.target.name || confirmAction.target.email}" के एडमिन अधिकार हटाए गए।`,
        });
      }
      setConfirmAction(null);
      setRejectReason('');
      await reloadAll();
    } catch (err) {
      setFeedback({type: 'err', text: getFriendlyHindiError(err)});
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSettingsSaving(true);
    setFeedback(null);
    try {
      await savePlatformSettings(settingsForm, user.uid);
      setFeedback({
        type: 'ok',
        text: 'प्लेटफ़ॉर्म सेटिंग्स सफलतापूर्वक सहेजी गईं।',
      });
    } catch (err) {
      setFeedback({type: 'err', text: getFriendlyHindiError(err)});
    } finally {
      setSettingsSaving(false);
    }
  };

  // --- Gate 1: Auth loading ---
  if (!authReady || adminCheckLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8f7f5] dark:bg-[#111317] text-stone-600 dark:text-stone-400 text-sm">
        एडमिन अनुमति की जाँच हो रही है...
      </div>
    );
  }

  // --- Gate 2: Not Signed In ---
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f7f5] dark:bg-[#111317]">
        <header className="w-full border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="text-lg font-bold tracking-tight text-stone-900 dark:text-stone-100 whitespace-nowrap"
            >
              Smart QR Print · Admin
            </button>
            <div className="flex items-center gap-2.5">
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
                className="px-4 h-10 rounded-xl border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
              >
                होम पेज
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-8 space-y-6">
            <div className="space-y-2">
              <div className="w-12 h-12 rounded-xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
                एडमिन पैनल लॉग-इन
              </h1>
              <p className="text-sm text-stone-600 dark:text-stone-400">
                केवल अधिकृत प्लेटफ़ॉर्म एडमिन ही इस सेक्शन में प्रवेश कर सकते हैं।
              </p>
            </div>

            {loginError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-300">
                {loginError}
              </div>
            )}

            <button
              type="button"
              onClick={handleAdminGoogleLogin}
              disabled={loginBusy}
              className="w-full h-12 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#111317] hover:bg-stone-50 dark:hover:bg-stone-800 text-stone-900 dark:text-stone-100 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              <Lock className="w-4 h-4 text-[#f26b1d]" />
              Google खाते से एडमिन लॉग-इन
            </button>

            <div className="relative flex items-center">
              <div className="flex-1 border-t border-stone-200 dark:border-stone-800" />
              <span className="px-3 text-xs text-stone-400">या ईमेल से</span>
              <div className="flex-1 border-t border-stone-200 dark:border-stone-800" />
            </div>

            <form onSubmit={handleAdminEmailLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  एडमिन ईमेल
                </label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="admin@example.com"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  पासवर्ड
                </label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
                />
              </div>
              <button
                type="submit"
                disabled={loginBusy}
                className="w-full h-12 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white font-semibold text-sm transition-colors"
              >
                {loginBusy ? 'लॉग-इन हो रहा है...' : 'लॉग-इन करें'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // --- Gate 3: Email Verification Required ---
  if (!user.emailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#f8f7f5] dark:bg-[#111317]">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-8 space-y-5">
          <div className="w-12 h-12 rounded-xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center">
            <Mail className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
            ईमेल वेरिफाई करें
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            एडमिन सुरक्षा के लिए <strong className="text-stone-900 dark:text-stone-100">{user.email}</strong> को पहले वेरिफाई करना आवश्यक है।
          </p>
          {loginError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {loginError}
            </div>
          )}
          {verifyMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
              {verifyMsg}
            </div>
          )}
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleRecheckEmail}
              disabled={loginBusy}
              className="w-full h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white text-sm font-semibold"
            >
              मैंने वेरिफाई कर लिया — पुनः जाँचें
            </button>
            <button
              type="button"
              onClick={async () => {
                await resendOwnerVerificationEmail();
                setVerifyMsg('वेरिफिकेशन ईमेल भेज दिया गया है।');
              }}
              className="w-full h-10 rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-semibold text-stone-700 dark:text-stone-200"
            >
              ईमेल दोबारा भेजें
            </button>
            <button
              type="button"
              onClick={() => signOutShopOwner()}
              className="w-full h-10 rounded-xl text-sm font-semibold text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
            >
              साइन-आउट
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Gate 4: Signed In but NOT Admin ---
  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#f8f7f5] dark:bg-[#111317]">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-8 space-y-5 text-center">
          <div className="w-12 h-12 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
              पहुँच अस्वीकृत (Access Denied)
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              खाता <strong>{user.email}</strong> के पास एडमिन अधिकार नहीं हैं। यह सेक्शन केवल अधिकृत एडमिन के लिए सुरक्षित है।
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="flex-1 h-11 rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-semibold text-stone-800 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              शॉप डैशबोर्ड पर जाएँ
            </button>
            <button
              type="button"
              onClick={() => signOutShopOwner()}
              className="flex-1 h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white text-sm font-semibold"
            >
              दूसरे खाते से लॉग-इन करें
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === section) || NAV_ITEMS[0];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 h-16 flex items-center justify-between border-b border-stone-200 dark:border-stone-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            setSection('overview');
            setMobileNavOpen(false);
          }}
          className="text-left"
        >
          <div className="text-base font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Smart QR Print
          </div>
          <div className="text-[11px] font-semibold text-[#f26b1d]">
            Admin Control Panel
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          aria-label="मेनू बंद करें"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                isActive
                  ? 'bg-[#f26b1d]/10 text-[#f26b1d]'
                  : 'text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800/70 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'pending' && metrics.pending > 0 && (
                <span className="min-w-[20px] h-5 px-1.5 rounded-md bg-[#f26b1d] text-white font-mono text-[11px] tabular-nums inline-flex items-center justify-center shrink-0">
                  {metrics.pending}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-stone-200 dark:border-stone-800 space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="w-full h-10 px-3 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center gap-2 transition-colors"
        >
          <Store className="w-3.5 h-3.5" />
          मेरा शॉप डैशबोर्ड
        </button>
        <button
          type="button"
          onClick={() => signOutShopOwner()}
          className="w-full h-10 px-3 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          साइन-आउट
        </button>
      </div>
    </div>
  );

  const renderShopsTable = (mode: 'standard' | 'status' | 'logins') => (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 md:max-w-sm">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="दुकान, मालिक, मोबाइल, ईमेल या शहर खोजें..."
            className="w-full h-10 pl-10 pr-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40 focus:border-[#f26b1d]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'status' && (
            <div className="inline-flex p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/80">
              {(['all', 'active', 'inactive'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setAccountFilter(st)}
                  className={`px-3 h-8 rounded-lg text-xs font-semibold capitalize transition-colors ${
                    accountFilter === st
                      ? 'bg-white dark:bg-[#191c22] text-stone-900 dark:text-stone-100 shadow-xs'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  {st === 'all' ? 'सभी' : st === 'active' ? 'सक्रिय' : 'निष्क्रिय'}
                </button>
              ))}
            </div>
          )}

          {mode !== 'logins' && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 px-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] text-xs font-semibold text-stone-700 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-[#f26b1d]/40"
            >
              <option value="all">सभी श्रेणियाँ</option>
              {SHOP_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#14171c] text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                <th className="px-4 py-3">दुकान एवं मालिक</th>
                {mode === 'logins' ? (
                  <>
                    <th className="px-4 py-3">यूज़रनेम</th>
                    <th className="px-4 py-3">ईमेल / मोबाइल</th>
                    <th className="px-4 py-3">Auth UID</th>
                  </>
                ) : (
                  <>
                    <th className="px-4 py-3">संपर्क</th>
                    <th className="px-4 py-3">शहर / श्रेणी</th>
                    <th className="px-4 py-3">पंजीकरण</th>
                  </>
                )}
                <th className="px-4 py-3">स्थिति</th>
                <th className="px-4 py-3 text-right">कार्रवाई</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-stone-800 text-sm">
              {dataLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-stone-500">
                    डेटा लोड हो रहा है...
                  </td>
                </tr>
              ) : pagedShops.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-stone-500">
                    कोई दुकान रिकॉर्ड नहीं मिला।
                  </td>
                </tr>
              ) : (
                pagedShops.map((shop) => (
                  <tr
                    key={shop.shopId}
                    className="hover:bg-stone-50/70 dark:hover:bg-stone-800/30 transition-colors"
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        {isSafeDisplayUrl(shop.logoUrl) ? (
                          <img
                            src={shop.logoUrl}
                            alt={shop.shopName}
                            className="w-9 h-9 rounded-lg object-cover border border-stone-200 dark:border-stone-700 shrink-0 bg-white"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-lg bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center shrink-0">
                            <Store className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-stone-900 dark:text-stone-100 truncate">
                            {shop.shopName}
                          </div>
                          <div className="text-xs text-stone-500 dark:text-stone-400 truncate">
                            {shop.ownerName || '—'}
                          </div>
                        </div>
                      </div>
                    </td>

                    {mode === 'logins' ? (
                      <>
                        <td className="px-4 py-3.5 font-mono text-xs text-stone-700 dark:text-stone-300">
                          {shop.username || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <div className="text-stone-800 dark:text-stone-200">
                            {shop.email || '—'}
                          </div>
                          <div className="text-stone-500 font-mono">
                            {shop.mobile || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[11px] text-stone-500 max-w-[140px] truncate">
                          {shop.ownerUid}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-4 py-3.5 text-xs">
                          <div className="font-mono text-stone-800 dark:text-stone-200">
                            {shop.mobile || '—'}
                          </div>
                          <div className="text-stone-500 truncate max-w-[180px]">
                            {shop.email || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <div className="text-stone-800 dark:text-stone-200 font-medium">
                            {shop.city || '—'}
                          </div>
                          <div className="text-stone-500 truncate max-w-[160px]">
                            {shop.category}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-stone-500 tabular-nums whitespace-nowrap">
                          {formatDate(shop.createdAt)}
                        </td>
                      </>
                    )}

                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <RegBadge status={shop.registrationStatus} />
                        <AccountBadge status={shop.accountStatus} />
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setSelectedShop(shop)}
                          className="h-8 px-2.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 inline-flex items-center gap-1"
                          title="विवरण देखें"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          विवरण
                        </button>

                        {mode === 'logins' && shop.email && (
                          <button
                            type="button"
                            onClick={() => handleSendPasswordReset(shop.email)}
                            className="h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 whitespace-nowrap"
                          >
                            रीसेट लिंक
                          </button>
                        )}

                        {shop.registrationStatus !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({kind: 'approve', shop})}
                            className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            स्वीकृत करें
                          </button>
                        )}

                        {shop.registrationStatus === 'pending' && (
                          <button
                            type="button"
                            onClick={() => {
                              setRejectReason('');
                              setConfirmAction({kind: 'reject', shop});
                            }}
                            className="h-8 px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5" />
                            अस्वीकृत
                          </button>
                        )}

                        {shop.registrationStatus === 'approved' && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                kind:
                                  shop.accountStatus === 'active'
                                    ? 'deactivate'
                                    : 'activate',
                                shop,
                              })
                            }
                            className={`h-8 px-2.5 rounded-lg text-xs font-semibold border whitespace-nowrap ${
                              shop.accountStatus === 'active'
                                ? 'border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                                : 'border-sky-300 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40'
                            }`}
                          >
                            {shop.accountStatus === 'active'
                              ? 'निष्क्रिय करें'
                              : 'सक्रिय करें'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setConfirmAction({kind: 'delete', shop})}
                          className="h-8 w-8 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                          title="रिकॉर्ड हटाएँ"
                          aria-label="रिकॉर्ड हटाएँ"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-stone-200 dark:border-stone-800 flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
          <span className="tabular-nums">
            कुल {filteredShops.length} में से{' '}
            {filteredShops.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–
            {Math.min(page * PAGE_SIZE, filteredShops.length)}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 px-2.5 rounded-lg border border-stone-200 dark:border-stone-700 disabled:opacity-40 inline-flex items-center gap-1 font-semibold"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              पिछला
            </button>
            <span className="px-2 font-mono tabular-nums">
              {page}/{totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-2.5 rounded-lg border border-stone-200 dark:border-stone-700 disabled:opacity-40 inline-flex items-center gap-1 font-semibold"
            >
              अगला
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f8f7f5] dark:bg-[#111317] text-stone-900 dark:text-stone-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22]">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-[#191c22] border-r border-stone-200 dark:border-stone-800 shadow-xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Topbar */}
        <header className="sticky top-0 z-30 h-16 border-b border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-[#191c22]/95 backdrop-blur-sm px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300"
              aria-label="मेनू खोलें"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold truncate">
                {activeNavMeta.label}
              </h1>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                {activeNavMeta.sublabel} · {user.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={reloadAll}
              disabled={dataLoading}
              className="h-10 px-3 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 inline-flex items-center gap-1.5"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">रिफ्रेश</span>
            </button>
            <button
              type="button"
              onClick={onToggleDark}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
              aria-label={darkMode ? 'लाइट मोड' : 'डार्क मोड'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {feedback && (
            <div
              className={`p-4 rounded-xl border text-sm font-medium flex items-center justify-between gap-4 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-xs font-bold underline shrink-0"
              >
                बंद करें
              </button>
            </div>
          )}

          {/* 1. OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  {label: 'कुल दुकानें', val: metrics.total, tone: 'text-stone-900 dark:text-stone-100'},
                  {label: 'लंबित अनुमोदन', val: metrics.pending, tone: 'text-amber-600 dark:text-amber-400'},
                  {label: 'स्वीकृत दुकानें', val: metrics.approved, tone: 'text-emerald-600 dark:text-emerald-400'},
                  {label: 'अस्वीकृत दुकानें', val: metrics.rejected, tone: 'text-red-600 dark:text-red-400'},
                  {label: 'सक्रिय दुकानें', val: metrics.active, tone: 'text-sky-600 dark:text-sky-400'},
                  {label: 'निष्क्रिय दुकानें', val: metrics.inactive, tone: 'text-stone-500 dark:text-stone-400'},
                  {label: 'कुल यूज़र्स', val: users.length, tone: 'text-stone-900 dark:text-stone-100'},
                  {label: 'कुल प्रिंट ऑर्डर', val: orderCounts.totalOrders, tone: 'text-[#f26b1d]'},
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5"
                  >
                    <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                      {kpi.label}
                    </div>
                    <div className={`mt-1.5 text-3xl font-bold font-mono tabular-nums ${kpi.tone}`}>
                      {kpi.val}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Pending Approvals Quick List */}
                <div className="lg:col-span-2 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold">लंबित दुकान आवेदन</h2>
                    <button
                      type="button"
                      onClick={() => setSection('pending')}
                      className="text-xs font-semibold text-[#f26b1d] hover:underline"
                    >
                      सभी देखें →
                    </button>
                  </div>
                  {shops.filter((s) => s.registrationStatus === 'pending').length ===
                  0 ? (
                    <p className="text-sm text-stone-500 dark:text-stone-400 py-6 text-center">
                      अभी कोई लंबित दुकान आवेदन नहीं है।
                    </p>
                  ) : (
                    <div className="divide-y divide-stone-200 dark:divide-stone-800">
                      {shops
                        .filter((s) => s.registrationStatus === 'pending')
                        .slice(0, 5)
                        .map((shop) => (
                          <div
                            key={shop.shopId}
                            className="py-3 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-sm truncate">
                                {shop.shopName}
                              </div>
                              <div className="text-xs text-stone-500">
                                {shop.ownerName} · {shop.mobile} · {shop.city}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setConfirmAction({kind: 'approve', shop})}
                                className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                              >
                                स्वीकृत करें
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectReason('');
                                  setConfirmAction({kind: 'reject', shop});
                                }}
                                className="h-8 px-3 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-xs font-semibold"
                              >
                                अस्वीकृत
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {/* Registration Breakdown */}
                <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-5 space-y-4">
                  <h2 className="text-base font-bold">पंजीकरण स्थिति सारांश</h2>
                  <div className="space-y-3">
                    {[
                      {label: 'Approved', val: metrics.approved, color: 'bg-emerald-500'},
                      {label: 'Pending', val: metrics.pending, color: 'bg-amber-500'},
                      {label: 'Rejected', val: metrics.rejected, color: 'bg-red-500'},
                      {label: 'Active', val: metrics.active, color: 'bg-sky-500'},
                      {label: 'Inactive', val: metrics.inactive, color: 'bg-stone-400'},
                    ].map((row) => {
                      const pct =
                        metrics.total > 0
                          ? Math.round((row.val / metrics.total) * 100)
                          : 0;
                      return (
                        <div key={row.label} className="space-y-1">
                          <div className="flex justify-between text-xs font-semibold">
                            <span>{row.label}</span>
                            <span className="font-mono tabular-nums">
                              {row.val} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${row.color}`}
                              style={{width: `${pct}%`}}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSection('register')}
                    className="w-full h-11 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] text-white text-sm font-semibold transition-colors"
                  >
                    + नई दुकान रजिस्टर करें
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 2. REGISTER SHOP */}
          {section === 'register' && (
            <div className="max-w-4xl">
              <ShopRegistrationForm
                mode="admin"
                onSuccess={async () => {
                  await reloadAll();
                  setFeedback({
                    type: 'ok',
                    text: 'नई दुकान सफलतापूर्वक पंजीकृत हो गई है।',
                  });
                }}
              />
            </div>
          )}

          {/* 3-6. REGISTERED / PENDING / APPROVED / REJECTED */}
          {(section === 'all' ||
            section === 'pending' ||
            section === 'approved' ||
            section === 'rejected') &&
            renderShopsTable('standard')}

          {/* 7. ACTIVE / INACTIVE */}
          {section === 'status' && renderShopsTable('status')}

          {/* 8. LOGIN MANAGEMENT */}
          {section === 'logins' && renderShopsTable('logins')}

          {/* 9. USER MANAGEMENT */}
          {section === 'users' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                <div className="relative flex-1 sm:max-w-sm">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="यूज़र का नाम, ईमेल या ID खोजें..."
                    className="w-full h-10 pl-10 pr-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] text-sm"
                  />
                </div>
                <div className="inline-flex p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/80 self-start">
                  {(['all', 'admin', 'shop_owner'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRoleFilter(r)}
                      className={`px-3 h-8 rounded-lg text-xs font-semibold ${
                        roleFilter === r
                          ? 'bg-white dark:bg-[#191c22] text-stone-900 dark:text-stone-100 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400'
                      }`}
                    >
                      {r === 'all' ? 'सभी' : r === 'admin' ? 'Admin' : 'Shop Owner'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[640px]">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#14171c] text-[11px] font-bold uppercase tracking-wider text-stone-500">
                        <th className="px-4 py-3">नाम एवं ईमेल</th>
                        <th className="px-4 py-3">रोल</th>
                        <th className="px-4 py-3">Shop ID</th>
                        <th className="px-4 py-3">बनाया गया</th>
                        <th className="px-4 py-3 text-right">अधिकार</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200 dark:divide-stone-800 text-sm">
                      {pagedUsers.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center text-stone-500">
                            कोई यूज़र नहीं मिला।
                          </td>
                        </tr>
                      ) : (
                        pagedUsers.map((u) => {
                          const isBootstrap = isBootstrapAdminEmail(u.email);
                          const isTargetAdmin =
                            u.role === 'admin' || adminUidSet.has(u.userId) || isBootstrap;
                          const isSelf = u.userId === user.uid;
                          return (
                            <tr key={u.userId}>
                              <td className="px-4 py-3.5">
                                <div className="font-bold">{u.name || '—'}</div>
                                <div className="text-xs text-stone-500">{u.email}</div>
                              </td>
                              <td className="px-4 py-3.5">
                                {isTargetAdmin ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#f26b1d]/10 text-[#f26b1d] text-xs font-semibold">
                                    <UserCheck className="w-3 h-3" />
                                    Admin
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-xs font-semibold">
                                    Shop Owner
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3.5 font-mono text-[11px] text-stone-500 truncate max-w-[140px]">
                                {u.shopId || '—'}
                              </td>
                              <td className="px-4 py-3.5 text-xs text-stone-500 tabular-nums">
                                {formatDate(u.createdAt)}
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                {isBootstrap || isSelf ? (
                                  <span className="text-xs text-stone-400">
                                    {isSelf ? 'आप (वर्तमान)' : 'मुख्य एडमिन'}
                                  </span>
                                ) : isTargetAdmin ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmAction({kind: 'revoke_admin', target: u})
                                    }
                                    className="h-8 px-3 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-semibold"
                                  >
                                    एडमिन हटाएँ
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmAction({kind: 'grant_admin', target: u})
                                    }
                                    className="h-8 px-3 rounded-lg bg-[#f26b1d] hover:bg-[#dc5b10] text-white text-xs font-semibold"
                                  >
                                    एडमिन बनाएँ
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 10. REPORTS & ANALYTICS */}
          {section === 'reports' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 space-y-4">
                <h2 className="text-base font-bold">श्रेणी अनुसार दुकानें (Categories)</h2>
                {categoryBreakdown.length === 0 ? (
                  <p className="text-sm text-stone-500">डेटा उपलब्ध नहीं है।</p>
                ) : (
                  <div className="space-y-3">
                    {categoryBreakdown.map(([cat, count]) => {
                      const pct =
                        metrics.total > 0 ? Math.round((count / metrics.total) * 100) : 0;
                      return (
                        <div key={cat} className="space-y-1">
                          <div className="flex justify-between text-xs font-semibold">
                            <span className="truncate">{cat}</span>
                            <span className="font-mono tabular-nums">{count}</span>
                          </div>
                          <div className="h-2 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#f26b1d]"
                              style={{width: `${pct}%`}}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 space-y-4">
                <h2 className="text-base font-bold">प्रमुख शहर (Top Cities)</h2>
                {cityBreakdown.length === 0 ? (
                  <p className="text-sm text-stone-500">डेटा उपलब्ध नहीं है।</p>
                ) : (
                  <div className="space-y-3">
                    {cityBreakdown.map(([city, count]) => {
                      const pct =
                        metrics.total > 0 ? Math.round((count / metrics.total) * 100) : 0;
                      return (
                        <div key={city} className="space-y-1">
                          <div className="flex justify-between text-xs font-semibold">
                            <span className="truncate">{city}</span>
                            <span className="font-mono tabular-nums">{count}</span>
                          </div>
                          <div className="h-2 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-sky-500"
                              style={{width: `${pct}%`}}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="lg:col-span-2 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">सर्वाधिक प्रिंट ऑर्डर वाली दुकानें</h2>
                  <span className="font-mono text-xs font-bold text-[#f26b1d] tabular-nums">
                    कुल ऑर्डर: {orderCounts.totalOrders}
                  </span>
                </div>
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {topShopsByOrders.length === 0 ? (
                    <p className="text-sm text-stone-500 py-4">कोई डेटा नहीं।</p>
                  ) : (
                    topShopsByOrders.map(({shop, count}) => (
                      <div
                        key={shop.shopId}
                        className="py-2.5 flex items-center justify-between text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{shop.shopName}</div>
                          <div className="text-xs text-stone-500">
                            {shop.city || '—'} · {shop.ownerName || '—'}
                          </div>
                        </div>
                        <span className="font-mono font-bold tabular-nums text-[#f26b1d]">
                          {count} ऑर्डर
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 11. PLATFORM SETTINGS */}
          {section === 'settings' && (
            <form
              onSubmit={handleSaveSettings}
              className="max-w-2xl rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 sm:p-8 space-y-5"
            >
              <h2 className="text-lg font-bold">प्लेटफ़ॉर्म सेटिंग्स</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                    प्लेटफ़ॉर्म का नाम
                  </label>
                  <input
                    type="text"
                    required
                    value={settingsForm.platformName}
                    onChange={(e) =>
                      setSettingsForm((s) => ({...s, platformName: e.target.value}))
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                    डिफ़ॉल्ट B&amp;W रेट (₹/पेज)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={settingsForm.defaultBwRate}
                    onChange={(e) =>
                      setSettingsForm((s) => ({
                        ...s,
                        defaultBwRate: Number(e.target.value) || 2,
                      }))
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                    डिफ़ॉल्ट Color रेट (₹/पेज)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={settingsForm.defaultColorRate}
                    onChange={(e) =>
                      setSettingsForm((s) => ({
                        ...s,
                        defaultColorRate: Number(e.target.value) || 10,
                      }))
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                    सपोर्ट मोबाइल नंबर
                  </label>
                  <input
                    type="tel"
                    value={settingsForm.supportMobile}
                    onChange={(e) =>
                      setSettingsForm((s) => ({...s, supportMobile: e.target.value}))
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                    सपोर्ट ईमेल
                  </label>
                  <input
                    type="email"
                    value={settingsForm.supportEmail}
                    onChange={(e) =>
                      setSettingsForm((s) => ({...s, supportEmail: e.target.value}))
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                    सार्वजनिक रजिस्ट्रेशन सूचना / Maintenance Notice (वैकल्पिक)
                  </label>
                  <textarea
                    rows={3}
                    value={settingsForm.maintenanceNotice}
                    onChange={(e) =>
                      setSettingsForm((s) => ({
                        ...s,
                        maintenanceNotice: e.target.value,
                      }))
                    }
                    placeholder="रजिस्ट्रेशन पेज पर दिखने वाला संदेश..."
                    className="w-full p-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
                  />
                </div>

                <label className="sm:col-span-2 flex items-center gap-3 p-3.5 rounded-xl border border-stone-200 dark:border-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.allowPublicRegistration}
                    onChange={(e) =>
                      setSettingsForm((s) => ({
                        ...s,
                        allowPublicRegistration: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-[#f26b1d]"
                  />
                  <span className="text-sm font-semibold">
                    नई दुकानों के लिए सार्वजनिक रजिस्ट्रेशन (/register) चालू रखें
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={settingsSaving}
                className="h-12 px-6 rounded-xl bg-[#f26b1d] hover:bg-[#dc5b10] disabled:opacity-60 text-white text-sm font-semibold"
              >
                {settingsSaving ? 'सहेजा जा रहा है...' : 'सेटिंग्स सहेजें'}
              </button>
            </form>
          )}
        </main>
      </div>

      {/* Shop Detail Modal */}
      {selectedShop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                {isSafeDisplayUrl(selectedShop.logoUrl) ? (
                  <img
                    src={selectedShop.logoUrl}
                    alt={selectedShop.shopName}
                    className="w-12 h-12 rounded-xl object-cover border border-stone-200 dark:border-stone-700 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-[#f26b1d]/10 text-[#f26b1d] flex items-center justify-center shrink-0">
                    <Store className="w-6 h-6" />
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-lg font-bold truncate">
                    {selectedShop.shopName}
                  </h3>
                  <div className="flex items-center gap-1.5 mt-1">
                    <RegBadge status={selectedShop.registrationStatus} />
                    <AccountBadge status={selectedShop.accountStatus} />
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedShop(null)}
                className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-[#111317]">
                <div className="text-stone-400">मालिक</div>
                <div className="font-semibold mt-0.5">{selectedShop.ownerName || '—'}</div>
              </div>
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-[#111317]">
                <div className="text-stone-400">मोबाइल</div>
                <div className="font-mono font-semibold mt-0.5">{selectedShop.mobile || '—'}</div>
              </div>
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-[#111317] col-span-2">
                <div className="text-stone-400">ईमेल / यूज़रनेम</div>
                <div className="font-semibold mt-0.5 break-all">
                  {selectedShop.email || '—'}{' '}
                  {selectedShop.username ? `(${selectedShop.username})` : ''}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-[#111317]">
                <div className="text-stone-400">श्रेणी</div>
                <div className="font-semibold mt-0.5">{selectedShop.category}</div>
              </div>
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-[#111317]">
                <div className="text-stone-400">GST नंबर</div>
                <div className="font-mono font-semibold mt-0.5">
                  {selectedShop.gstNumber || '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-[#111317] col-span-2">
                <div className="text-stone-400">पता</div>
                <div className="font-semibold mt-0.5">
                  {[
                    selectedShop.address,
                    selectedShop.city,
                    selectedShop.state,
                    selectedShop.pincode,
                  ]
                    .filter(Boolean)
                    .join(', ') || '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-[#111317]">
                <div className="text-stone-400">रेट (B&amp;W / Color)</div>
                <div className="font-mono font-semibold mt-0.5">
                  ₹{selectedShop.bwRate} / ₹{selectedShop.colorRate}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-[#111317]">
                <div className="text-stone-400">स्वीकृति तिथि</div>
                <div className="font-semibold mt-0.5">
                  {formatDate(selectedShop.approvedAt)}
                </div>
              </div>
            </div>

            {selectedShop.rejectionReason && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                <strong>अस्वीकृति कारण:</strong> {selectedShop.rejectionReason}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              {selectedShop.registrationStatus !== 'approved' && (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmAction({kind: 'approve', shop: selectedShop})
                  }
                  className="flex-1 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                >
                  स्वीकृत करें
                </button>
              )}
              {selectedShop.registrationStatus === 'pending' && (
                <button
                  type="button"
                  onClick={() => {
                    setRejectReason('');
                    setConfirmAction({kind: 'reject', shop: selectedShop});
                  }}
                  className="flex-1 h-10 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                >
                  अस्वीकृत करें
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedShop(null)}
                className="flex-1 h-10 rounded-xl border border-stone-300 dark:border-stone-700 text-xs font-semibold"
              >
                बंद करें
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App Confirmation Dialog (never window.confirm) */}
      {confirmAction && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/55">
          <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191c22] p-6 space-y-4">
            <h3 className="text-lg font-bold">
              {confirmAction.kind === 'approve' && 'दुकान स्वीकृत करें?'}
              {confirmAction.kind === 'reject' && 'दुकान आवेदन अस्वीकृत करें?'}
              {confirmAction.kind === 'activate' && 'दुकान सक्रिय करें?'}
              {confirmAction.kind === 'deactivate' && 'दुकान निष्क्रिय करें?'}
              {confirmAction.kind === 'delete' && 'दुकान रिकॉर्ड हटाएँ?'}
              {confirmAction.kind === 'grant_admin' && 'एडमिन अधिकार दें?'}
              {confirmAction.kind === 'revoke_admin' && 'एडमिन अधिकार हटाएँ?'}
            </h3>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              {confirmAction.kind === 'approve' &&
                `"${confirmAction.shop.shopName}" को स्वीकृत करने पर मालिक अपने डैशबोर्ड और QR कोड का उपयोग कर सकेगा।`}
              {confirmAction.kind === 'reject' &&
                `"${confirmAction.shop.shopName}" के आवेदन को अस्वीकृत करने का कारण नीचे लिखें:`}
              {confirmAction.kind === 'activate' &&
                `"${confirmAction.shop.shopName}" को फिर से सक्रिय करने पर ग्राहक ऑर्डर भेज सकेंगे।`}
              {confirmAction.kind === 'deactivate' &&
                `"${confirmAction.shop.shopName}" को निष्क्रिय करने पर मालिक और ग्राहक इसका उपयोग अस्थायी रूप से नहीं कर सकेंगे।`}
              {confirmAction.kind === 'delete' &&
                `"${confirmAction.shop.shopName}" का डेटाबेस रिकॉर्ड स्थायी रूप से हट जाएगा।`}
              {confirmAction.kind === 'grant_admin' &&
                `"${confirmAction.target.name || confirmAction.target.email}" को एडमिन पैनल की पूरी अनुमति मिल जाएगी।`}
              {confirmAction.kind === 'revoke_admin' &&
                `"${confirmAction.target.name || confirmAction.target.email}" से एडमिन अनुमति हटा दी जाएगी।`}
            </p>

            {confirmAction.kind === 'reject' && (
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="उदा. मोबाइल नंबर या दुकान का पता सत्यापित नहीं हो सका।"
                className="w-full p-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#111317] text-sm"
              />
            )}

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setConfirmAction(null);
                  setRejectReason('');
                }}
                className="flex-1 h-11 rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-semibold"
              >
                रद्द करें
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={executeConfirmedAction}
                className={`flex-1 h-11 rounded-xl text-white text-sm font-semibold disabled:opacity-60 ${
                  confirmAction.kind === 'reject' ||
                  confirmAction.kind === 'delete' ||
                  confirmAction.kind === 'revoke_admin'
                    ? 'bg-red-600 hover:bg-red-700'
                    : confirmAction.kind === 'approve'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-[#f26b1d] hover:bg-[#dc5b10]'
                }`}
              >
                {actionBusy ? 'प्रक्रिया जारी...' : 'पुष्टि करें'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
