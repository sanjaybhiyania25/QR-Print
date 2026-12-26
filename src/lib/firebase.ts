import {getApps, initializeApp} from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore} from 'firebase/firestore';
import {getStorage} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().find((a) => a.name === '[DEFAULT]') || initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

/**
 * Secondary Firebase Auth instance used ONLY when Admin creates a new shop
 * owner account, so the Admin stays signed in on the primary auth session.
 */
export function getSecondaryAuth() {
  const existing = getApps().find((a) => a.name === 'adminRegistrar');
  const secondaryApp = existing || initializeApp(firebaseConfig, 'adminRegistrar');
  return getAuth(secondaryApp);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function signInShopOwner() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInShopOwnerWithEmail(
  email: string,
  password: string,
  rememberSession = true,
) {
  await setPersistence(
    auth,
    rememberSession ? browserLocalPersistence : browserSessionPersistence,
  ).catch(() => {});
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string,
) {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('कृपया पहले लॉग-इन करें।');
  }
  const hasPasswordProvider = user.providerData.some(
    (p) => p.providerId === 'password',
  );
  if (!hasPasswordProvider) {
    throw new Error(
      'आप Google खाते से लॉग-इन हैं। पासवर्ड बदलने की आवश्यकता नहीं है।',
    );
  }
  if (newPassword.length < 6) {
    throw new Error('नया पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।');
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

export async function signUpShopOwnerWithEmail(
  name: string,
  email: string,
  password: string,
) {
  const cred = await createUserWithEmailAndPassword(
    auth,
    email.trim(),
    password,
  );
  if (name.trim()) {
    await updateProfile(cred.user, {displayName: name.trim()});
  }
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Allow user to retry from verification screen
  }
  return cred;
}

export async function resendOwnerVerificationEmail() {
  if (!auth.currentUser) {
    throw new Error('कृपया पहले साइन-इन करें।');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function sendOwnerPasswordReset(email: string) {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutShopOwner() {
  return signOut(auth);
}

export function getFriendlyHindiError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();

  if (lower.includes('operation-not-allowed')) {
    return 'ईमेल/पासवर्ड साइन-अप अभी Firebase Console में बंद है। कृपया Firebase Console → Authentication → Sign-in method में Email/Password चालू करें, या Google से लॉग-इन करें।';
  }
  if (lower.includes('email-already-in-use')) {
    return 'यह ईमेल पहले से पंजीकृत है। कृपया "लॉग-इन" टैब से साइन-इन करें।';
  }
  if (lower.includes('invalid-email')) {
    return 'कृपया सही ईमेल पता दर्ज करें।';
  }
  if (lower.includes('weak-password')) {
    return 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।';
  }
  if (
    lower.includes('invalid-credential') ||
    lower.includes('wrong-password') ||
    lower.includes('user-not-found')
  ) {
    return 'ईमेल या पासवर्ड गलत है। कृपया जाँच कर दोबारा प्रयास करें।';
  }
  if (lower.includes('too-many-requests')) {
    return 'बहुत अधिक प्रयास हो गए हैं। कृपया कुछ मिनट बाद दोबारा प्रयास करें।';
  }
  if (lower.includes('quota exceeded')) {
    return 'दैनिक डेटाबेस सीमा पूरी हो गई है। कृपया कल पुनः प्रयास करें।';
  }
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return 'अनुमति नहीं मिली। कृपया सही दुकान मालिक खाते से लॉग-इन करें।';
  }
  if (
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('failed to fetch')
  ) {
    return 'इंटरनेट कनेक्शन नहीं है। कृपया नेटवर्क जांच कर दोबारा प्रयास करें।';
  }
  if (lower.includes('unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' ? window.location.hostname : 'आपका डोमेन';
    return `यह डोमेन (${host}) Firebase में अधिकृत नहीं है। कृपया Firebase Console → Authentication → Settings → Authorized domains में "${host}" जोड़ें।`;
  }
  if (
    lower.includes('storage/unauthorized') ||
    lower.includes('storage/unauthenticated')
  ) {
    return 'फ़ाइल अपलोड की अनुमति नहीं मिली। कृपया Firebase Storage नियम जाँचें या साइट पुनः डिप्लॉय करें।';
  }
  if (
    lower.includes('storage/bucket-not-found') ||
    lower.includes('storage/project-not-found') ||
    lower.includes('storage/retry-limit-exceeded') ||
    lower.includes('storage/unknown')
  ) {
    return 'फ़ाइल स्टोरेज सेवा से कनेक्शन नहीं हो सका। कृपया साइट को पुनः डिप्लॉय करके दोबारा प्रयास करें।';
  }
  if (lower.includes('popup-closed-by-user')) {
    return 'लॉग-इन विंडो बंद हो गई। कृपया दोबारा साइन-इन करें।';
  }
  if (lower.includes('popup-blocked')) {
    return 'ब्राउज़र ने लॉग-इन पॉपअप रोक दिया है। कृपया पॉपअप की अनुमति दें।';
  }
  if (lower.includes('requires-recent-login')) {
    return 'सुरक्षा कारणों से कृपया लॉग-आउट करके दोबारा लॉग-इन करें और फिर प्रयास करें।';
  }
  if (/[\u0900-\u097F]/.test(msg)) {
    return msg;
  }
  return 'कुछ तकनीकी समस्या आई है। कृपया थोड़ी देर बाद दोबारा प्रयास करें।';
}
