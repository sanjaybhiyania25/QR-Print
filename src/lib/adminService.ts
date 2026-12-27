import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_OWNER_PIN,
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_SHOP_CONFIG,
  type AccountStatus,
  type AdminRecord,
  type NotificationType,
  type PlatformSettings,
  type RegistrationStatus,
  type ShopNotification,
  type ShopRecord,
  type ShopRegistrationInput,
  type UserRecord,
  type UserRole,
} from '../types';
import {
  auth,
  db,
  getSecondaryAuth,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {sha256Hex, uploadCustomerFile} from './ordersService';

export function isBootstrapAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
}

export function normalizeMobile(raw: string): string {
  return raw.replace(/\D/g, '').slice(-10);
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export async function hashEmailKey(email: string): Promise<string> {
  return sha256Hex(normalizeEmail(email));
}

export function isSafeDisplayUrl(url?: string | null): boolean {
  const clean = (url || '').trim();
  if (!clean) return false;
  if (clean.startsWith('/api/files/')) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function mapShopDoc(id: string, data: Record<string, unknown>): ShopRecord {
  const hasRegStatus = typeof data.registrationStatus === 'string';
  const registrationStatus: RegistrationStatus =
    data.registrationStatus === 'pending'
      ? 'pending'
      : data.registrationStatus === 'rejected'
        ? 'rejected'
        : 'approved';
  const accountStatus: AccountStatus =
    data.accountStatus === 'inactive' ? 'inactive' : 'active';

  return {
    shopId: typeof data.shopId === 'string' && data.shopId ? data.shopId : id,
    ownerUid: typeof data.ownerUid === 'string' && data.ownerUid ? data.ownerUid : id,
    shopName:
      typeof data.shopName === 'string' && data.shopName.trim()
        ? data.shopName
        : DEFAULT_SHOP_CONFIG.shopName,
    ownerName: typeof data.ownerName === 'string' ? data.ownerName : '',
    mobile: typeof data.mobile === 'string' ? data.mobile : '',
    email: typeof data.email === 'string' ? data.email : '',
    category: typeof data.category === 'string' ? data.category : 'Print Shop & Photocopy',
    address: typeof data.address === 'string' ? data.address : '',
    city: typeof data.city === 'string' ? data.city : '',
    state: typeof data.state === 'string' ? data.state : '',
    pincode: typeof data.pincode === 'string' ? data.pincode : '',
    gstNumber: typeof data.gstNumber === 'string' ? data.gstNumber : '',
    logoUrl: typeof data.logoUrl === 'string' ? data.logoUrl : '',
    username: typeof data.username === 'string' ? data.username : '',
    registrationStatus,
    accountStatus,
    rejectionReason:
      typeof data.rejectionReason === 'string' ? data.rejectionReason : '',
    registeredByAdmin: Boolean(data.registeredByAdmin),
    isLegacy: !hasRegStatus,
    bwRate:
      typeof data.bwRate === 'number' && data.bwRate >= 1
        ? data.bwRate
        : DEFAULT_SHOP_CONFIG.bwRate,
    colorRate:
      typeof data.colorRate === 'number' && data.colorRate >= 1
        ? data.colorRate
        : DEFAULT_SHOP_CONFIG.colorRate,
    upiId: typeof data.upiId === 'string' ? data.upiId : '',
    createdAt: (data.createdAt as ShopRecord['createdAt']) ?? null,
    approvedAt: (data.approvedAt as ShopRecord['approvedAt']) ?? null,
    updatedAt: (data.updatedAt as ShopRecord['updatedAt']) ?? null,
  };
}

export async function checkIsCurrentUserAdmin(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (isBootstrapAdminEmail(user.email)) return true;

  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export function validateShopRegistrationInput(
  input: ShopRegistrationInput,
): string | null {
  if (!input.shopName.trim() || input.shopName.trim().length > 100) {
    return 'कृपया सही दुकान का नाम दर्ज करें (अधिकतम 100 अक्षर)।';
  }
  if (!input.ownerName.trim() || input.ownerName.trim().length > 100) {
    return 'कृपया दुकान मालिक का पूरा नाम दर्ज करें।';
  }
  const mobile = normalizeMobile(input.mobile);
  if (!/^[0-9]{10}$/.test(mobile)) {
    return 'कृपया 10 अंकों का सही मोबाइल नंबर दर्ज करें।';
  }
  const email = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
    return 'कृपया सही ईमेल पता दर्ज करें।';
  }
  if (!input.category.trim()) {
    return 'कृपया दुकान की श्रेणी (Category) चुनें।';
  }
  if (!input.address.trim() || input.address.trim().length > 300) {
    return 'कृपया दुकान का पूरा पता दर्ज करें।';
  }
  if (!input.city.trim() || input.city.trim().length > 80) {
    return 'कृपया शहर का नाम दर्ज करें।';
  }
  if (!input.state.trim() || input.state.trim().length > 80) {
    return 'कृपया राज्य चुनें।';
  }
  const pincode = input.pincode.replace(/\D/g, '');
  if (!/^[0-9]{6}$/.test(pincode)) {
    return 'कृपया 6 अंकों का सही पिन कोड दर्ज करें।';
  }
  if (input.gstNumber.trim() && input.gstNumber.trim().length > 20) {
    return 'GST नंबर अधिकतम 20 अक्षरों का होना चाहिए।';
  }
  const username = normalizeUsername(input.username);
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return 'यूज़रनेम 3 से 32 अक्षरों का होना चाहिए (केवल छोटे अंग्रेज़ी अक्षर, अंक, . _ -)।';
  }
  if (!input.password || input.password.length < 6) {
    return 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।';
  }
  if (input.password !== input.confirmPassword) {
    return 'पासवर्ड और कन्फ़र्म पासवर्ड मेल नहीं खाते।';
  }
  return null;
}

export async function checkShopDuplicates(
  usernameRaw: string,
  mobileRaw: string,
  emailRaw: string,
): Promise<{usernameTaken: boolean; mobileTaken: boolean; emailTaken: boolean}> {
  const username = normalizeUsername(usernameRaw);
  const mobile = normalizeMobile(mobileRaw);
  const emailHash = await hashEmailKey(emailRaw);

  const [uSnap, mSnap, eSnap] = await Promise.all([
    username.length >= 3 ? getDoc(doc(db, 'usernames', username)) : null,
    mobile.length === 10 ? getDoc(doc(db, 'mobiles', mobile)) : null,
    getDoc(doc(db, 'email_index', emailHash)),
  ]);

  return {
    usernameTaken: Boolean(uSnap?.exists()),
    mobileTaken: Boolean(mSnap?.exists()),
    emailTaken: Boolean(eSnap?.exists()),
  };
}

/**
 * Resolves a username, 10-digit mobile number, or email to its Firebase Auth email.
 */
export async function resolveLoginEmail(identifier: string): Promise<string> {
  const trimmed = identifier.trim();
  if (!trimmed) {
    throw new Error('कृपया यूज़रनेम, मोबाइल नंबर या ईमेल दर्ज करें।');
  }
  if (trimmed.includes('@')) {
    return normalizeEmail(trimmed);
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10 && digits === trimmed.replace(/[\s\-+]/g, '').slice(-10)) {
    const snap = await getDoc(doc(db, 'mobiles', digits));
    if (!snap.exists() || typeof snap.data()?.email !== 'string') {
      throw new Error('यह मोबाइल नंबर किसी पंजीकृत दुकान से जुड़ा नहीं है।');
    }
    return String(snap.data().email);
  }
  const username = normalizeUsername(trimmed);
  if (username.length < 3) {
    throw new Error('कृपया सही यूज़रनेम, 10 अंकों का मोबाइल नंबर या ईमेल दर्ज करें।');
  }
  const snap = await getDoc(doc(db, 'usernames', username));
  if (!snap.exists() || typeof snap.data()?.email !== 'string') {
    throw new Error('यह यूज़रनेम पंजीकृत नहीं है। कृपया जाँच कर दोबारा प्रयास करें।');
  }
  return String(snap.data().email);
}

/**
 * Compresses a shop logo image to a small square thumbnail (<= 256px JPEG)
 * and uploads it via the existing upload pipeline (no base64 blobs in Firestore).
 */
export async function uploadShopLogoFile(
  shopIdHint: string,
  file: File,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('कृपया केवल JPG, PNG या WebP इमेज चुनें।');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('लोगो इमेज 5 MB से छोटी होनी चाहिए।');
  }

  const bitmap = await createImageBitmap(file);
  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
  }
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('लोगो प्रोसेस करने में त्रुटि हुई।'))),
      'image/jpeg',
      0.82,
    );
  });

  const safeShopId = shopIdHint.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'logo_temp';
  const compressedFile = new File([blob], `shop_logo_${Date.now()}.jpg`, {
    type: 'image/jpeg',
  });
  const result = await uploadCustomerFile(safeShopId, compressedFile);
  return result.fileUrl;
}

export interface RegisterShopOptions {
  byAdmin: boolean;
  autoApprove?: boolean;
  logoFile?: File | null;
}

export interface RegisterShopResult {
  shopId: string;
  registrationStatus: RegistrationStatus;
  accountStatus: AccountStatus;
}

/**
 * Registers a new shop + Firebase Auth account + User record + uniqueness lookup indices.
 * Uses a secondary Firebase Auth instance when triggered by Admin so the Admin stays logged in.
 * Never stores plain-text passwords in Firestore.
 */
export async function registerNewShop(
  input: ShopRegistrationInput,
  options: RegisterShopOptions,
): Promise<RegisterShopResult> {
  const validationError = validateShopRegistrationInput(input);
  if (validationError) {
    throw new Error(validationError);
  }

  const username = normalizeUsername(input.username);
  const mobile = normalizeMobile(input.mobile);
  const email = normalizeEmail(input.email);
  const emailHash = await hashEmailKey(email);

  // Prevent duplicates BEFORE creating the Auth account
  const dups = await checkShopDuplicates(username, mobile, email);
  if (dups.usernameTaken) {
    throw new Error('यह यूज़रनेम पहले से लिया जा चुका है। कृपया कोई दूसरा यूज़रनेम चुनें।');
  }
  if (dups.mobileTaken) {
    throw new Error('यह मोबाइल नंबर पहले से पंजीकृत है।');
  }
  if (dups.emailTaken) {
    throw new Error('यह ईमेल पता पहले से पंजीकृत है।');
  }

  const platformDefaults = await fetchPlatformSettings().catch(() => null);
  const defaultBwRate = platformDefaults?.defaultBwRate ?? DEFAULT_SHOP_CONFIG.bwRate;
  const defaultColorRate =
    platformDefaults?.defaultColorRate ?? DEFAULT_SHOP_CONFIG.colorRate;

  const targetAuth = options.byAdmin ? getSecondaryAuth() : auth;
  const cred = await createUserWithEmailAndPassword(
    targetAuth,
    email,
    input.password,
  );
  const newUid = cred.user.uid;

  try {
    await updateProfile(cred.user, {
      displayName: input.ownerName.trim().slice(0, 100),
    });
  } catch {
    // Non-fatal
  }

  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Non-fatal; user can resend later
  }

  let finalLogoUrl = input.logoUrl.trim();
  if (options.logoFile) {
    try {
      finalLogoUrl = await uploadShopLogoFile(newUid, options.logoFile);
    } catch {
      finalLogoUrl = '';
    }
  }
  if (!isSafeDisplayUrl(finalLogoUrl)) {
    finalLogoUrl = '';
  }

  const isApproved = options.byAdmin && Boolean(options.autoApprove);
  const registrationStatus: RegistrationStatus = isApproved ? 'approved' : 'pending';
  const accountStatus: AccountStatus = isApproved ? 'active' : 'inactive';
  const defaultPinHash = await sha256Hex(DEFAULT_OWNER_PIN);

  // Note: When Admin submits the form, primary `auth.currentUser` is the Admin (so writes run as Admin!).
  // When Self-Registering, primary `auth.currentUser` is the newly created owner (forced pending/inactive by rules!).
  const batch = writeBatch(db);

  batch.set(doc(db, 'shops', newUid), {
    shopId: newUid,
    ownerUid: newUid,
    shopName: input.shopName.trim().slice(0, 100),
    ownerName: input.ownerName.trim().slice(0, 100),
    mobile,
    email,
    category: input.category.trim().slice(0, 60),
    address: input.address.trim().slice(0, 300),
    city: input.city.trim().slice(0, 80),
    state: input.state.trim().slice(0, 80),
    pincode: input.pincode.replace(/\D/g, '').slice(0, 6),
    gstNumber: input.gstNumber.trim().toUpperCase().slice(0, 20),
    logoUrl: finalLogoUrl,
    username,
    registrationStatus,
    accountStatus,
    rejectionReason: '',
    registeredByAdmin: options.byAdmin,
    bwRate: defaultBwRate,
    colorRate: defaultColorRate,
    upiId: '',
    createdAt: serverTimestamp(),
    approvedAt: isApproved ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', newUid), {
    userId: newUid,
    shopId: newUid,
    name: input.ownerName.trim().slice(0, 100),
    email,
    role: 'shop_owner' as UserRole,
    authUid: newUid,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'usernames', username), {
    authUid: newUid,
    shopId: newUid,
    email,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'mobiles', mobile), {
    authUid: newUid,
    shopId: newUid,
    email,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'email_index', emailHash), {
    authUid: newUid,
    shopId: newUid,
    createdAt: serverTimestamp(),
  });

  if (options.byAdmin) {
    batch.set(doc(db, 'shops', newUid, 'private', 'security'), {
      pinHash: defaultPinHash,
      ownerUid: newUid,
      updatedAt: serverTimestamp(),
    });

    const notifId = `notif_${Date.now()}`;
    batch.set(doc(db, 'shops', newUid, 'notifications', notifId), {
      shopId: newUid,
      title: isApproved ? 'दुकान स्वीकृत एवं सक्रिय है' : 'पंजीकरण प्राप्त हुआ',
      message: isApproved
        ? 'एडमिन द्वारा आपका दुकान खाता स्वीकृत कर दिया गया है। अब आप लॉग-इन करके अपना प्रिंट डैशबोर्ड उपयोग कर सकते हैं।'
        : 'आपका दुकान पंजीकरण एडमिन सत्यापन के लिए लंबित है। स्वीकृति के बाद आपको लॉग-इन अनुमति मिल जाएगी।',
      type: (isApproved ? 'success' : 'info') as NotificationType,
      read: false,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    if (options.byAdmin) {
      await signOut(targetAuth).catch(() => {});
    }
    handleFirestoreError(err, OperationType.WRITE, `shops/${newUid}`);
  }

  if (options.byAdmin) {
    await signOut(targetAuth).catch(() => {});
  } else {
    // Pending self-registered owners must NOT enter the unlocked shop dashboard automatically
    await signOut(auth).catch(() => {});
  }

  return {
    shopId: newUid,
    registrationStatus,
    accountStatus,
  };
}

export async function fetchShopRecord(shopId: string): Promise<ShopRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'shops', shopId));
    if (!snap.exists()) return null;
    return mapShopDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `shops/${shopId}`);
  }
}

export async function fetchAllShops(): Promise<ShopRecord[]> {
  try {
    const q = query(collection(db, 'shops'), limit(200));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) =>
      mapShopDoc(d.id, d.data() as Record<string, unknown>),
    );
    return list.sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? a.updatedAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? b.updatedAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'shops');
  }
}

export async function fetchAllUsers(): Promise<UserRecord[]> {
  try {
    const q = query(collection(db, 'users'), limit(200));
    const snap = await getDocs(q);
    const list: UserRecord[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        userId: String(data.userId ?? d.id),
        shopId: String(data.shopId ?? ''),
        name: String(data.name ?? ''),
        email: String(data.email ?? ''),
        role: data.role === 'admin' ? 'admin' : 'shop_owner',
        authUid: String(data.authUid ?? d.id),
        createdAt: (data.createdAt as UserRecord['createdAt']) ?? null,
      };
    });
    return list.sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function fetchAllAdmins(): Promise<AdminRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid ?? d.id),
        email: String(data.email ?? ''),
        name: String(data.name ?? ''),
        grantedBy: String(data.grantedBy ?? ''),
        createdAt: (data.createdAt as AdminRecord['createdAt']) ?? null,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admins');
  }
}

export async function createShopNotification(
  shopId: string,
  title: string,
  message: string,
  type: NotificationType,
): Promise<void> {
  const notifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `shops/${shopId}/notifications/${notifId}`;
  try {
    await setDoc(doc(db, 'shops', shopId, 'notifications', notifId), {
      shopId,
      title: title.slice(0, 120),
      message: message.slice(0, 400),
      type,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function approveShop(shop: ShopRecord): Promise<void> {
  const path = `shops/${shop.shopId}`;
  try {
    await updateDoc(doc(db, 'shops', shop.shopId), {
      registrationStatus: 'approved',
      accountStatus: 'active',
      rejectionReason: '',
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await createShopNotification(
      shop.shopId,
      'बधाई हो! आपका दुकान आवेदन स्वीकृत हो गया है',
      `${shop.shopName} अब सक्रिय है। आपका यूनिक QR कोड और लाइव प्रिंट डैशबोर्ड तैयार है।`,
      'success',
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function rejectShop(
  shop: ShopRecord,
  reason: string,
): Promise<void> {
  const cleanReason =
    reason.trim().slice(0, 300) || 'दस्तावेज़ या विवरण सत्यापित नहीं हो सके।';
  const path = `shops/${shop.shopId}`;
  try {
    await updateDoc(doc(db, 'shops', shop.shopId), {
      registrationStatus: 'rejected',
      accountStatus: 'inactive',
      rejectionReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
    await createShopNotification(
      shop.shopId,
      'दुकान पंजीकरण अस्वीकृत किया गया',
      `कारण: ${cleanReason}`,
      'error',
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setShopAccountStatus(
  shop: ShopRecord,
  nextStatus: AccountStatus,
): Promise<void> {
  const path = `shops/${shop.shopId}`;
  try {
    await updateDoc(doc(db, 'shops', shop.shopId), {
      accountStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await createShopNotification(
      shop.shopId,
      nextStatus === 'active'
        ? 'आपका दुकान खाता सक्रिय कर दिया गया है'
        : 'आपका दुकान खाता निष्क्रिय किया गया है',
      nextStatus === 'active'
        ? 'अब ग्राहक आपके QR कोड से प्रिंट ऑर्डर भेज सकते हैं और आप डैशबोर्ड उपयोग कर सकते हैं।'
        : 'अस्थायी रूप से आपका प्रिंट खाता बंद किया गया है। अधिक जानकारी के लिए एडमिन से संपर्क करें।',
      nextStatus === 'active' ? 'success' : 'warning',
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteShopByAdmin(shop: ShopRecord): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'shops', shop.shopId));
  if (auth.currentUser && shop.shopId !== auth.currentUser.uid) {
    batch.delete(doc(db, 'users', shop.shopId));
  }
  const cleanUsername = shop.username ? normalizeUsername(shop.username) : '';
  if (/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
    batch.delete(doc(db, 'usernames', cleanUsername));
  }
  const cleanMobile = shop.mobile ? normalizeMobile(shop.mobile) : '';
  if (/^[0-9]{10}$/.test(cleanMobile)) {
    batch.delete(doc(db, 'mobiles', cleanMobile));
  }
  if (shop.email && shop.email.trim()) {
    const emailHash = await hashEmailKey(shop.email);
    batch.delete(doc(db, 'email_index', emailHash));
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `shops/${shop.shopId}`);
  }
}

export async function grantAdminRole(
  targetUser: UserRecord,
  grantedByUid: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'admins', targetUser.userId), {
      uid: targetUser.userId,
      email: targetUser.email,
      name: targetUser.name || 'Admin',
      grantedBy: grantedByUid,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', targetUser.userId), {
      role: 'admin' as UserRole,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${targetUser.userId}`);
  }
}

export async function revokeAdminRole(
  targetUid: string,
  currentAdminUid: string,
): Promise<void> {
  if (targetUid === currentAdminUid) {
    throw new Error('आप अपने स्वयं के एडमिन अधिकार नहीं हटा सकते।');
  }
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
    await updateDoc(doc(db, 'users', targetUid), {
      role: 'shop_owner' as UserRole,
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${targetUid}`);
  }
}

export async function updateShopOwnerProfile(
  shopId: string,
  patch: {
    shopName: string;
    ownerName: string;
    category: string;
    address: string;
    city: string;
    state: string;
    pincode: string;
    gstNumber: string;
    logoUrl: string;
    bwRate: number;
    colorRate: number;
    upiId: string;
  },
): Promise<void> {
  const path = `shops/${shopId}`;
  try {
    await updateDoc(doc(db, 'shops', shopId), {
      shopName: patch.shopName.trim().slice(0, 100),
      ownerName: patch.ownerName.trim().slice(0, 100),
      category: patch.category.trim().slice(0, 60),
      address: patch.address.trim().slice(0, 300),
      city: patch.city.trim().slice(0, 80),
      state: patch.state.trim().slice(0, 80),
      pincode: patch.pincode.replace(/\D/g, '').slice(0, 6),
      gstNumber: patch.gstNumber.trim().toUpperCase().slice(0, 20),
      logoUrl: isSafeDisplayUrl(patch.logoUrl) ? patch.logoUrl.trim() : '',
      bwRate: Math.min(500, Math.max(1, Number(patch.bwRate) || 2)),
      colorRate: Math.min(500, Math.max(1, Number(patch.colorRate) || 10)),
      upiId: patch.upiId.trim().slice(0, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchShopNotifications(
  shopId: string,
): Promise<ShopNotification[]> {
  try {
    const q = query(
      collection(db, 'shops', shopId, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        shopId: String(data.shopId ?? shopId),
        title: String(data.title ?? ''),
        message: String(data.message ?? ''),
        type:
          data.type === 'success' || data.type === 'warning' || data.type === 'error'
            ? data.type
            : 'info',
        read: Boolean(data.read),
        createdAt: (data.createdAt as ShopNotification['createdAt']) ?? null,
      };
    });
  } catch {
    return [];
  }
}

export async function markNotificationRead(
  shopId: string,
  notifId: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'shops', shopId, 'notifications', notifId), {
      read: true,
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `shops/${shopId}/notifications/${notifId}`,
    );
  }
}

export async function fetchPlatformSettings(): Promise<PlatformSettings> {
  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'config'));
    if (!snap.exists()) {
      return {
        ...DEFAULT_PLATFORM_SETTINGS,
        updatedBy: '',
        updatedAt: null,
      };
    }
    const d = snap.data();
    return {
      platformName:
        typeof d.platformName === 'string' && d.platformName.trim()
          ? d.platformName
          : DEFAULT_PLATFORM_SETTINGS.platformName,
      defaultBwRate:
        typeof d.defaultBwRate === 'number' && d.defaultBwRate >= 1
          ? d.defaultBwRate
          : DEFAULT_PLATFORM_SETTINGS.defaultBwRate,
      defaultColorRate:
        typeof d.defaultColorRate === 'number' && d.defaultColorRate >= 1
          ? d.defaultColorRate
          : DEFAULT_PLATFORM_SETTINGS.defaultColorRate,
      allowPublicRegistration:
        typeof d.allowPublicRegistration === 'boolean'
          ? d.allowPublicRegistration
          : true,
      supportMobile: typeof d.supportMobile === 'string' ? d.supportMobile : '',
      supportEmail:
        typeof d.supportEmail === 'string'
          ? d.supportEmail
          : DEFAULT_PLATFORM_SETTINGS.supportEmail,
      maintenanceNotice:
        typeof d.maintenanceNotice === 'string' ? d.maintenanceNotice : '',
      updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : '',
      updatedAt: (d.updatedAt as PlatformSettings['updatedAt']) ?? null,
    };
  } catch {
    return {
      ...DEFAULT_PLATFORM_SETTINGS,
      updatedBy: '',
      updatedAt: null,
    };
  }
}

export async function savePlatformSettings(
  settings: Omit<PlatformSettings, 'updatedAt' | 'updatedBy'>,
  adminUid: string,
): Promise<void> {
  try {
    await setDoc(doc(db, 'platform_settings', 'config'), {
      platformName: settings.platformName.trim().slice(0, 100) || 'Smart QR Print',
      defaultBwRate: Math.min(500, Math.max(1, Number(settings.defaultBwRate) || 2)),
      defaultColorRate: Math.min(
        500,
        Math.max(1, Number(settings.defaultColorRate) || 10),
      ),
      allowPublicRegistration: Boolean(settings.allowPublicRegistration),
      supportMobile: settings.supportMobile.trim().slice(0, 15),
      supportEmail: settings.supportEmail.trim().slice(0, 160),
      maintenanceNotice: settings.maintenanceNotice.trim().slice(0, 300),
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'platform_settings/config');
  }
}

export async function fetchTotalOrderCounts(
  shops: ShopRecord[],
): Promise<{totalOrders: number; byShop: Record<string, number>}> {
  const byShop: Record<string, number> = {};
  let totalOrders = 0;

  await Promise.all(
    shops.slice(0, 25).map(async (shop) => {
      try {
        const snap = await getCountFromServer(
          collection(db, 'shops', shop.shopId, 'orders'),
        );
        const count = snap.data().count;
        byShop[shop.shopId] = count;
        totalOrders += count;
      } catch {
        byShop[shop.shopId] = 0;
      }
    }),
  );

  return {totalOrders, byShop};
}
