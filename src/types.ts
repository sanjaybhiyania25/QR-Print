import type {Timestamp} from 'firebase/firestore';

export type PaymentMethod = 'UPI' | 'CASH';
export type OrderStatus = 'new' | 'printed';

export interface PrintOrder {
  id: string;
  shopId: string;
  name: string;
  orderNumber: string;
  fileName: string;
  fileUrl: string;
  fileId: string;
  fileMimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  pages: number;
  copies: number;
  color: boolean;
  total: number;
  payMethod: PaymentMethod;
  status: OrderStatus;
  fileDeleted: boolean;
  createdAt: Timestamp | null;
  printedAt?: Timestamp | null;
}

export interface ShopPublicConfig {
  shopName: string;
  bwRate: number;
  colorRate: number;
  upiId: string;
}

export interface ShopPrivateConfig {
  pinHash: string;
  ownerUid: string;
}

export interface UploadResult {
  fileId: string;
  fileUrl: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  size: number;
}

export const DEFAULT_SHOP_CONFIG: ShopPublicConfig = {
  shopName: 'स्मार्ट प्रिंट एवं CSC केंद्र',
  bwRate: 2,
  colorRate: 10,
  upiId: '',
};

export const DEFAULT_OWNER_PIN = '1234';
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB
export const ALLOWED_UPLOAD_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
