import type {Timestamp} from 'firebase/firestore';

export type PaymentMethod = 'UPI' | 'CASH';
export type OrderStatus = 'new' | 'printed';

export type RegistrationStatus = 'pending' | 'approved' | 'rejected';
export type AccountStatus = 'active' | 'inactive';
export type UserRole = 'admin' | 'shop_owner';
export type NotificationType = 'info' | 'success' | 'warning' | 'error';

export const SHOP_CATEGORIES = [
  'Print Shop & Photocopy',
  'CSC / E-Mitra Center',
  'Cyber Cafe',
  'Stationery & Book Shop',
  'Studio & Flex Printing',
  'School / Office Counter',
  'Other',
] as const;

export const INDIAN_STATES = [
  'Rajasthan',
  'Uttar Pradesh',
  'Madhya Pradesh',
  'Bihar',
  'Delhi',
  'Haryana',
  'Punjab',
  'Gujarat',
  'Maharashtra',
  'Karnataka',
  'Tamil Nadu',
  'Telangana',
  'Andhra Pradesh',
  'West Bengal',
  'Odisha',
  'Jharkhand',
  'Chhattisgarh',
  'Uttarakhand',
  'Himachal Pradesh',
  'Assam',
  'Kerala',
  'Jammu & Kashmir',
  'Goa',
  'Other',
] as const;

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

export interface ShopRecord extends ShopPublicConfig {
  shopId: string;
  ownerUid: string;
  ownerName: string;
  mobile: string;
  email: string;
  category: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gstNumber: string;
  logoUrl: string;
  username: string;
  registrationStatus: RegistrationStatus;
  accountStatus: AccountStatus;
  rejectionReason: string;
  registeredByAdmin?: boolean;
  isLegacy?: boolean;
  createdAt: Timestamp | null;
  approvedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ShopPrivateConfig {
  pinHash: string;
  ownerUid: string;
}

export interface UserRecord {
  userId: string;
  shopId: string;
  name: string;
  email: string;
  role: UserRole;
  authUid: string;
  createdAt: Timestamp | null;
}

export interface AdminRecord {
  uid: string;
  email: string;
  name: string;
  grantedBy: string;
  createdAt: Timestamp | null;
}

export interface ShopNotification {
  id: string;
  shopId: string;
  title: string;
  message: string;
  type: NotificationType;
  read: boolean;
  createdAt: Timestamp | null;
}

export interface PlatformSettings {
  platformName: string;
  defaultBwRate: number;
  defaultColorRate: number;
  allowPublicRegistration: boolean;
  supportMobile: string;
  supportEmail: string;
  maintenanceNotice: string;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export interface ShopRegistrationInput {
  shopName: string;
  ownerName: string;
  mobile: string;
  email: string;
  category: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gstNumber: string;
  logoUrl: string;
  username: string;
  password: string;
  confirmPassword: string;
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

export const DEFAULT_PLATFORM_SETTINGS: Omit<PlatformSettings, 'updatedAt' | 'updatedBy'> = {
  platformName: 'Smart QR Print',
  defaultBwRate: 2,
  defaultColorRate: 10,
  allowPublicRegistration: true,
  supportMobile: '',
  supportEmail: 'sanjaybhiyania@gmail.com',
  maintenanceNotice: '',
};

export const BOOTSTRAP_ADMIN_EMAIL = 'sanjaybhiyania@gmail.com';
export const DEFAULT_OWNER_PIN = '1234';
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB
export const ALLOWED_UPLOAD_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
