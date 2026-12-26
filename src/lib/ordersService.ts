import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  DEFAULT_OWNER_PIN,
  DEFAULT_SHOP_CONFIG,
  MAX_UPLOAD_BYTES,
  type PaymentMethod,
  type PrintOrder,
  type ShopPublicConfig,
  type UploadResult,
} from '../types';
import {auth, db, handleFirestoreError, OperationType, storage} from './firebase';

const SAFE_SHOP_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidShopId(shopId: string): boolean {
  return SAFE_SHOP_ID_REGEX.test(shopId.trim());
}

export async function sha256Hex(value: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(value);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateOrderId(): string {
  const randomBytes = new Uint8Array(10);
  crypto.getRandomValues(randomBytes);
  const hex = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `ord_${hex}`;
}

export function generateOrderNumber(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `SQP-${num}`;
}

export interface ShopPublicLookupResult {
  exists: boolean;
  config: ShopPublicConfig;
  registrationStatus: 'pending' | 'approved' | 'rejected';
  accountStatus: 'active' | 'inactive';
  logoUrl: string;
}

export async function getPublicShopConfig(
  shopId: string,
): Promise<ShopPublicLookupResult> {
  const cleanShopId = shopId.trim();
  if (!isValidShopId(cleanShopId)) {
    return {
      exists: false,
      config: {...DEFAULT_SHOP_CONFIG},
      registrationStatus: 'approved',
      accountStatus: 'inactive',
      logoUrl: '',
    };
  }
  const path = `shops/${cleanShopId}`;
  try {
    const snap = await getDoc(doc(db, 'shops', cleanShopId));
    if (!snap.exists()) {
      return {
        exists: false,
        config: {...DEFAULT_SHOP_CONFIG},
        registrationStatus: 'approved',
        accountStatus: 'inactive',
        logoUrl: '',
      };
    }
    const data = snap.data();
    const registrationStatus =
      data.registrationStatus === 'pending'
        ? 'pending'
        : data.registrationStatus === 'rejected'
          ? 'rejected'
          : 'approved';
    const accountStatus = data.accountStatus === 'inactive' ? 'inactive' : 'active';
    return {
      exists: true,
      registrationStatus,
      accountStatus,
      logoUrl: typeof data.logoUrl === 'string' ? data.logoUrl : '',
      config: {
        shopName:
          typeof data.shopName === 'string' && data.shopName.trim()
            ? data.shopName
            : DEFAULT_SHOP_CONFIG.shopName,
        bwRate:
          typeof data.bwRate === 'number' && data.bwRate >= 1
            ? data.bwRate
            : DEFAULT_SHOP_CONFIG.bwRate,
        colorRate:
          typeof data.colorRate === 'number' && data.colorRate >= 1
            ? data.colorRate
            : DEFAULT_SHOP_CONFIG.colorRate,
        upiId: typeof data.upiId === 'string' ? data.upiId : '',
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export interface InitializedShopData {
  config: ShopPublicConfig;
  pinHash: string;
  isDefaultPin: boolean;
}

export async function ensureInitialShopDocs(
  shopId: string,
  ownerDisplayName?: string | null,
): Promise<InitializedShopData> {
  const uid = auth.currentUser?.uid;
  if (!uid || uid !== shopId) {
    throw new Error('कृपया अपने दुकान मालिक खाते से लॉग-इन करें।');
  }

  const defaultPinHash = await sha256Hex(DEFAULT_OWNER_PIN);
  const shopRef = doc(db, 'shops', shopId);
  const shopPath = `shops/${shopId}`;

  let config: ShopPublicConfig = {...DEFAULT_SHOP_CONFIG};

  try {
    const shopSnap = await getDoc(shopRef);
    if (shopSnap.exists()) {
      const data = shopSnap.data();
      config = {
        shopName:
          typeof data.shopName === 'string' && data.shopName.trim()
            ? data.shopName
            : DEFAULT_SHOP_CONFIG.shopName,
        bwRate:
          typeof data.bwRate === 'number' && data.bwRate >= 1
            ? data.bwRate
            : DEFAULT_SHOP_CONFIG.bwRate,
        colorRate:
          typeof data.colorRate === 'number' && data.colorRate >= 1
            ? data.colorRate
            : DEFAULT_SHOP_CONFIG.colorRate,
        upiId: typeof data.upiId === 'string' ? data.upiId : '',
      };
    } else {
      const cleanOwnerName = (ownerDisplayName || '').trim();
      const initialShopName = cleanOwnerName
        ? `${cleanOwnerName} - Smart QR Print`.slice(0, 100)
        : DEFAULT_SHOP_CONFIG.shopName;
      config = {
        ...DEFAULT_SHOP_CONFIG,
        shopName: initialShopName,
      };
      const isBootstrapAdmin =
        (auth.currentUser?.email || '').trim().toLowerCase() ===
        'sanjaybhiyania@gmail.com';
      await setDoc(shopRef, {
        shopId,
        ownerUid: shopId,
        shopName: config.shopName,
        ownerName: cleanOwnerName.slice(0, 100),
        email: (auth.currentUser?.email || '').trim().toLowerCase(),
        registrationStatus: isBootstrapAdmin ? 'approved' : 'pending',
        accountStatus: isBootstrapAdmin ? 'active' : 'inactive',
        rejectionReason: '',
        bwRate: config.bwRate,
        colorRate: config.colorRate,
        upiId: config.upiId,
        createdAt: serverTimestamp(),
        approvedAt: isBootstrapAdmin ? serverTimestamp() : null,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, shopPath);
  }

  const privateRef = doc(db, 'shops', shopId, 'private', 'security');
  const privatePath = `shops/${shopId}/private/security`;
  let pinHash = defaultPinHash;

  try {
    const privateSnap = await getDoc(privateRef);
    if (privateSnap.exists()) {
      const data = privateSnap.data();
      if (typeof data.pinHash === 'string' && data.pinHash.length === 64) {
        pinHash = data.pinHash;
      }
    } else {
      await setDoc(privateRef, {
        pinHash: defaultPinHash,
        ownerUid: shopId,
        updatedAt: serverTimestamp(),
      });
      pinHash = defaultPinHash;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }

  return {
    config,
    pinHash,
    isDefaultPin: pinHash === defaultPinHash,
  };
}

export async function saveShopSettings(
  shopId: string,
  publicConfig: ShopPublicConfig,
  newPin?: string,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || uid !== shopId) {
    throw new Error('सेटिंग्स सहेजने के लिए लॉग-इन आवश्यक है।');
  }

  const sanitizedShopName = publicConfig.shopName.trim().slice(0, 100);
  const sanitizedUpi = publicConfig.upiId.trim().slice(0, 100);
  const bwRate = Math.min(500, Math.max(1, Number(publicConfig.bwRate) || 2));
  const colorRate = Math.min(500, Math.max(1, Number(publicConfig.colorRate) || 10));

  if (!sanitizedShopName) {
    throw new Error('कृपया दुकान का नाम दर्ज करें।');
  }

  const shopRef = doc(db, 'shops', shopId);
  const shopPath = `shops/${shopId}`;
  try {
    const existing = await getDoc(shopRef);
    if (existing.exists()) {
      await updateDoc(shopRef, {
        shopName: sanitizedShopName,
        bwRate,
        colorRate,
        upiId: sanitizedUpi,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(shopRef, {
        ownerUid: shopId,
        shopName: sanitizedShopName,
        bwRate,
        colorRate,
        upiId: sanitizedUpi,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, shopPath);
  }

  if (newPin && newPin.trim().length >= 4) {
    const pinHash = await sha256Hex(newPin.trim());
    const privateRef = doc(db, 'shops', shopId, 'private', 'security');
    const privatePath = `shops/${shopId}/private/security`;
    try {
      const existingPrivate = await getDoc(privateRef);
      if (existingPrivate.exists()) {
        await updateDoc(privateRef, {
          pinHash,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(privateRef, {
          pinHash,
          ownerUid: shopId,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, privatePath);
    }
  }
}

type UploadBackendMode = 'express' | 'netlify' | 'firebase';

let detectedBackend: UploadBackendMode | null = null;

export function normalizeUploadMime(
  file: File,
): UploadResult['mimeType'] | null {
  const lower = (file.type || '').toLowerCase().trim();
  if (lower === 'image/jpg' || lower === 'image/jpeg') return 'image/jpeg';
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  if (lower === 'application/pdf') return 'application/pdf';

  const ext = (file.name || '').toLowerCase().split('.').pop() || '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'pdf') return 'application/pdf';
  return null;
}

async function detectUploadBackend(): Promise<UploadBackendMode> {
  if (detectedBackend !== null) return detectedBackend;
  try {
    const res = await fetch('/api/health', {method: 'GET', cache: 'no-store'});
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      detectedBackend = 'firebase';
      return 'firebase';
    }
    const data = (await res.json()) as {ok?: boolean; backend?: string};
    if (data.ok && data.backend === 'express') {
      detectedBackend = 'express';
      return 'express';
    }
    if (data.ok && data.backend === 'netlify') {
      detectedBackend = 'netlify';
      return 'netlify';
    }
    detectedBackend = 'firebase';
    return 'firebase';
  } catch {
    detectedBackend = 'firebase';
    return 'firebase';
  }
}

function generateStorageFileId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `sqp_${hex}`;
}

function uploadViaDirectApi(
  shopId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('shopId', shopId);
    formData.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload?shopId=${encodeURIComponent(shopId)}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as UploadResult;
          onProgress?.(100);
          resolve(parsed);
        } catch {
          reject(new Error('सर्वर से अमान्य उत्तर प्राप्त हुआ।'));
        }
      } else {
        try {
          const errBody = JSON.parse(xhr.responseText) as {error?: string};
          reject(new Error(errBody.error || 'फ़ाइल अपलोड विफल रहा।'));
        } catch {
          reject(new Error('फ़ाइल अपलोड विफल रहा। कृपया दोबारा प्रयास करें।'));
        }
      }
    };

    xhr.onerror = () => {
      reject(new Error('नेटवर्क त्रुटि: इंटरनेट कनेक्शन जांच कर पुनः प्रयास करें।'));
    };

    xhr.send(formData);
  });
}

async function uploadViaChunkedNetlify(
  shopId: string,
  file: File,
  mimeType: UploadResult['mimeType'],
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  const CHUNK_SIZE = 2.5 * 1024 * 1024; // 2.5 MB safely below Netlify 6 MB limit
  const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));

  const initRes = await fetch('/api/upload-init', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      shopId,
      fileName: file.name,
      mimeType,
      size: file.size,
      totalChunks,
    }),
  });

  if (!initRes.ok) {
    const errBody = (await initRes.json().catch(() => ({}))) as {error?: string};
    throw new Error(errBody.error || 'फ़ाइल अपलोड शुरू करने में समस्या आई।');
  }

  const initData = (await initRes.json()) as {
    fileId: string;
    token: string;
  };

  for (let idx = 0; idx < totalChunks; idx++) {
    const start = idx * CHUNK_SIZE;
    const end = Math.min(file.size, start + CHUNK_SIZE);
    const slice = file.slice(start, end);

    const chunkRes = await fetch(
      `/api/upload-chunk?fileId=${encodeURIComponent(initData.fileId)}&token=${encodeURIComponent(initData.token)}&index=${idx}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/octet-stream'},
        body: slice,
      },
    );

    if (!chunkRes.ok) {
      const errBody = (await chunkRes.json().catch(() => ({}))) as {
        error?: string;
      };
      throw new Error(errBody.error || 'फ़ाइल अपलोड के दौरान त्रुटि हुई।');
    }

    onProgress?.(Math.min(95, Math.round(((idx + 1) / totalChunks) * 95)));
  }

  const completeRes = await fetch('/api/upload-complete', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      fileId: initData.fileId,
      token: initData.token,
    }),
  });

  if (!completeRes.ok) {
    const errBody = (await completeRes.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(errBody.error || 'फ़ाइल अपलोड पूरा करने में त्रुटि हुई।');
  }

  const result = (await completeRes.json()) as UploadResult;
  onProgress?.(100);
  return result;
}

function uploadViaFirebaseStorage(
  shopId: string,
  file: File,
  mimeType: UploadResult['mimeType'],
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const fileId = generateStorageFileId();
    const safeName = (file.name || 'document')
      .replace(/[^\w.\-\u0900-\u097F ]+/g, '_')
      .slice(0, 160);
    const storageRef = ref(storage, `print_uploads/${shopId}/${fileId}`);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: mimeType,
      customMetadata: {originalName: safeName, shopId},
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && onProgress) {
          const pct = Math.min(
            99,
            Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100),
          );
          onProgress(pct);
        }
      },
      (err) => {
        reject(err);
      },
      async () => {
        try {
          const fileUrl = await getDownloadURL(task.snapshot.ref);
          onProgress?.(100);
          resolve({
            fileId,
            fileUrl,
            fileName: safeName,
            mimeType,
            size: file.size,
          });
        } catch (err) {
          reject(err);
        }
      },
    );
  });
}

export async function uploadCustomerFile(
  shopId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  if (!isValidShopId(shopId)) {
    throw new Error('अमान्य दुकान QR कोड। कृपया सही दुकान का QR स्कैन करें।');
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('फ़ाइल 20 MB से बड़ी है। कृपया छोटी फ़ाइल चुनें।');
  }

  const mimeType = normalizeUploadMime(file);
  if (!mimeType) {
    throw new Error('केवल JPG, PNG, WebP फ़ोटो या PDF फ़ाइल ही अपलोड करें।');
  }

  const backend = await detectUploadBackend();
  if (backend === 'express') {
    return uploadViaDirectApi(shopId, file, onProgress);
  }
  if (backend === 'netlify') {
    const DIRECT_LIMIT_BYTES = 3.5 * 1024 * 1024;
    if (file.size <= DIRECT_LIMIT_BYTES) {
      return uploadViaDirectApi(shopId, file, onProgress);
    }
    return uploadViaChunkedNetlify(shopId, file, mimeType, onProgress);
  }
  return uploadViaFirebaseStorage(shopId, file, mimeType, onProgress);
}

export interface CreateOrderInput {
  name: string;
  upload: UploadResult;
  pages: number;
  copies: number;
  color: boolean;
  total: number;
  payMethod: PaymentMethod;
}

export async function submitPrintOrder(
  shopId: string,
  input: CreateOrderInput,
): Promise<{orderId: string; orderNumber: string}> {
  const cleanShopId = shopId.trim();
  if (!isValidShopId(cleanShopId)) {
    throw new Error('अमान्य दुकान QR कोड। कृपया सही दुकान का QR स्कैन करें।');
  }

  const orderId = generateOrderId();
  const orderNumber = generateOrderNumber();

  const cleanName = input.name.trim().slice(0, 80);
  const cleanFileName = input.upload.fileName.trim().slice(0, 180) || 'document';
  const pages = Math.min(500, Math.max(1, Math.round(input.pages)));
  const copies = Math.min(200, Math.max(1, Math.round(input.copies)));
  const total = Math.min(200000, Math.max(1, Number(input.total)));

  if (!cleanName) {
    throw new Error('कृपया अपना नाम दर्ज करें।');
  }

  const orderPath = `shops/${cleanShopId}/orders/${orderId}`;
  try {
    await setDoc(doc(db, 'shops', cleanShopId, 'orders', orderId), {
      shopId: cleanShopId,
      name: cleanName,
      orderNumber,
      fileName: cleanFileName,
      fileUrl: input.upload.fileUrl.slice(0, 500),
      fileId: input.upload.fileId.slice(0, 128),
      fileMimeType: input.upload.mimeType,
      pages,
      copies,
      color: Boolean(input.color),
      total,
      payMethod: input.payMethod,
      status: 'new',
      fileDeleted: false,
      createdAt: serverTimestamp(),
    });
    return {orderId, orderNumber};
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, orderPath);
  }
}

async function deleteOrderFile(
  shopId: string,
  fileId: string,
  fileUrl: string,
): Promise<void> {
  if (!fileId || !auth.currentUser) return;

  if (fileUrl.startsWith('https://firebasestorage.googleapis.com/')) {
    try {
      await deleteObject(ref(storage, `print_uploads/${shopId}/${fileId}`));
    } catch (err) {
      console.warn('Firebase Storage delete warning:', err);
    }
    return;
  }

  try {
    const idToken = await auth.currentUser.getIdToken();
    await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
  } catch (err) {
    console.warn('Server file delete warning:', err);
  }
}

export async function markOrderPrinted(
  shopId: string,
  order: PrintOrder,
): Promise<void> {
  if (order.fileId) {
    await deleteOrderFile(shopId, order.fileId, order.fileUrl);
  }

  const orderPath = `shops/${shopId}/orders/${order.id}`;
  try {
    await updateDoc(doc(db, 'shops', shopId, 'orders', order.id), {
      status: 'printed',
      fileDeleted: true,
      fileUrl: '',
      fileId: '',
      printedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}

export async function deleteOrderRecord(
  shopId: string,
  order: PrintOrder,
): Promise<void> {
  if (order.fileId && !order.fileDeleted) {
    await deleteOrderFile(shopId, order.fileId, order.fileUrl);
  }
  const orderPath = `shops/${shopId}/orders/${order.id}`;
  try {
    await deleteDoc(doc(db, 'shops', shopId, 'orders', order.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, orderPath);
  }
}

export async function cleanupExpiredUnprintedOrders(
  shopId: string,
  orders: PrintOrder[],
): Promise<number> {
  if (!auth.currentUser) return 0;

  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
  const now = Date.now();
  let cleaned = 0;

  // Trigger server-side/Netlify Blobs sweep when API backend is active
  const backend = await detectUploadBackend();
  if (backend === 'express' || backend === 'netlify') {
    try {
      const idToken = await auth.currentUser.getIdToken();
      await fetch('/api/files/cleanup', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
    } catch {
      // Continue with Firestore expired order cleanup
    }
  }

  for (const order of orders) {
    if (order.fileDeleted || !order.createdAt) continue;
    const createdMs = order.createdAt.toMillis();
    if (now - createdMs >= TWENTY_FOUR_HOURS_MS) {
      if (order.fileId) {
        await deleteOrderFile(shopId, order.fileId, order.fileUrl);
      }
      const orderPath = `shops/${shopId}/orders/${order.id}`;
      try {
        await updateDoc(doc(db, 'shops', shopId, 'orders', order.id), {
          fileDeleted: true,
          fileUrl: '',
          fileId: '',
        });
        cleaned += 1;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, orderPath);
      }
    }
  }

  return cleaned;
}
