import {initializeApp} from 'firebase/app';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore} from 'firebase/firestore';
import {getStorage} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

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
    await getDocFromServer(doc(db, 'shopConfig', 'public'));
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
) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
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
  return 'कुछ तकनीकी समस्या आई है। कृपया थोड़ी देर बाद दोबारा प्रयास करें।';
}
