import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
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
  DEFAULT_SHOP_CONFIG,
  MAX_UPLOAD_BYTES,
  type PaymentMethod,
  type PrintOrder,
  type ShopPrivateConfig,
  type ShopPublicConfig,
  type UploadResult,
} from '../types';
import {auth, db, handleFirestoreError, OperationType, storage} from './firebase';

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

export async function getPublicShopConfig(): Promise<ShopPublicConfig> {
  const path = 'shopConfig/public';
  try {
    const snap = await getDoc(doc(db, 'shopConfig', 'public'));
    if (!snap.exists()) {
      return {...DEFAULT_SHOP_CONFIG};
    }
    const data = snap.data();
    return {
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
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getPrivateShopConfig(): Promise<ShopPrivateConfig | null> {
  const path = 'shopConfig/private';
  try {
    const snap = await getDoc(doc(db, 'shopConfig', 'private'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      pinHash: typeof data.pinHash === 'string' ? data.pinHash : '',
      ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveShopSettings(
  publicConfig: ShopPublicConfig,
  newPin?: string,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('सेटिंग्स सहेजने के लिए लॉग-इन आवश्यक है।');
  }

  const sanitizedShopName = publicConfig.shopName.trim().slice(0, 100);
  const sanitizedUpi = publicConfig.upiId.trim().slice(0, 100);
  const bwRate = Math.min(500, Math.max(1, Number(publicConfig.bwRate) || 2));
  const colorRate = Math.min(500, Math.max(1, Number(publicConfig.colorRate) || 10));

  if (!sanitizedShopName) {
    throw new Error('कृपया दुकान का नाम दर्ज करें।');
  }

  const publicRef = doc(db, 'shopConfig', 'public');
  try {
    await setDoc(publicRef, {
      shopName: sanitizedShopName,
      bwRate,
      colorRate,
      upiId: sanitizedUpi,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'shopConfig/public');
  }

  if (newPin && newPin.trim().length >= 4) {
    const pinHash = await sha256Hex(newPin.trim());
    const privateRef = doc(db, 'shopConfig', 'private');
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
          ownerUid: uid,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'shopConfig/private');
    }
  }
}

export async function ensureInitialPrivatePin(defaultPin: string): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) return sha256Hex(defaultPin);

  const existing = await getPrivateShopConfig();
  if (existing && existing.pinHash) {
    return existing.pinHash;
  }

  const pinHash = await sha256Hex(defaultPin);
  try {
    await setDoc(doc(db, 'shopConfig', 'private'), {
      pinHash,
      ownerUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'shopConfig/private');
  }
  return pinHash;
}

let expressBackendAvailable: boolean | null = null;

async function hasExpressBackend(): Promise<boolean> {
  if (expressBackendAvailable !== null) return expressBackendAvailable;
  try {
    const res = await fetch('/api/health', {method: 'GET', cache: 'no-store'});
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      expressBackendAvailable = false;
      return false;
    }
    const data = (await res.json()) as {ok?: boolean; backend?: string};
    expressBackendAvailable = Boolean(data.ok && data.backend === 'express');
    return expressBackendAvailable;
  } catch {
    expressBackendAvailable = false;
    return false;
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

function uploadViaExpress(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');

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

function uploadViaFirebaseStorage(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const fileId = generateStorageFileId();
    const safeName = (file.name || 'document')
      .replace(/[^\w.\-\u0900-\u097F ]+/g, '_')
      .slice(0, 160);
    const storageRef = ref(storage, `print_uploads/${fileId}`);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type,
      customMetadata: {originalName: safeName},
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
            mimeType: file.type as UploadResult['mimeType'],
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
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('फ़ाइल 20 MB से बड़ी है। कृपया छोटी फ़ाइल चुनें।');
  }

  const useExpress = await hasExpressBackend();
  if (useExpress) {
    return uploadViaExpress(file, onProgress);
  }
  return uploadViaFirebaseStorage(file, onProgress);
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
  input: CreateOrderInput,
): Promise<{orderId: string; orderNumber: string}> {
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

  const orderPath = `orders/${orderId}`;
  try {
    await setDoc(doc(db, 'orders', orderId), {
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
  fileId: string,
  fileUrl: string,
): Promise<void> {
  if (!fileId || !auth.currentUser) return;

  if (fileUrl.startsWith('https://firebasestorage.googleapis.com/')) {
    try {
      await deleteObject(ref(storage, `print_uploads/${fileId}`));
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

export async function markOrderPrinted(order: PrintOrder): Promise<void> {
  if (order.fileId) {
    await deleteOrderFile(order.fileId, order.fileUrl);
  }

  const orderPath = `orders/${order.id}`;
  try {
    await updateDoc(doc(db, 'orders', order.id), {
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

export async function deleteOrderRecord(order: PrintOrder): Promise<void> {
  if (order.fileId && !order.fileDeleted) {
    await deleteOrderFile(order.fileId, order.fileUrl);
  }
  const orderPath = `orders/${order.id}`;
  try {
    await deleteDoc(doc(db, 'orders', order.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, orderPath);
  }
}

export async function cleanupExpiredUnprintedOrders(
  orders: PrintOrder[],
): Promise<number> {
  if (!auth.currentUser) return 0;

  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
  const now = Date.now();
  let cleaned = 0;

  // Trigger Express server-side disk sweep only when Express backend is running
  if (await hasExpressBackend()) {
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
        await deleteOrderFile(order.fileId, order.fileUrl);
      }
      const orderPath = `orders/${order.id}`;
      try {
        await updateDoc(doc(db, 'orders', order.id), {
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

export const PRIMARY_OWNER_EMAIL = 'sanjaybhiyania@gmail.com';
const BOOTSTRAPPED_OWNER_UIDS = new Set(['RrsjBaGiANUhXFk5VCDacMIuNhq2']);

export async function checkCurrentUserOwnerAccess(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (
    user.email?.toLowerCase() === PRIMARY_OWNER_EMAIL ||
    BOOTSTRAPPED_OWNER_UIDS.has(user.uid)
  ) {
    return true;
  }

  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function listAuthorizedOperators(): Promise<string[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs.map((d) => d.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addAuthorizedOperator(targetUid: string): Promise<void> {
  const cleanUid = targetUid.trim();
  if (!/^[a-zA-Z0-9_-]{6,128}$/.test(cleanUid)) {
    throw new Error('अमान्य यूज़र UID। कृपया सही UID पेस्ट करें।');
  }
  const adderUid = auth.currentUser?.uid;
  if (!adderUid) {
    throw new Error('कृपया लॉग-इन करें।');
  }
  const path = `admins/${cleanUid}`;
  try {
    await setDoc(doc(db, 'admins', cleanUid), {
      role: 'owner',
      addedBy: adderUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAuthorizedOperator(
  targetUid: string,
): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
