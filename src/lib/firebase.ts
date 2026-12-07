import { initializeApp, getApps } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  getToken as getAppCheckToken,
  type AppCheck,
} from 'firebase/app-check';
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: 'AIzaSyAWl376oy89c9fztYa00eIBZjvNDIe9dqA',
  authDomain: 'habita-property-mgmt.firebaseapp.com',
  projectId: 'habita-property-mgmt',
  storageBucket: 'habita-property-mgmt.firebasestorage.app',
  messagingSenderId: '545408297443',
  appId: '1:545408297443:web:cb30fbe1e562381178d8d6',
  measurementId: 'G-B5NYJGRH8R',
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

const emulatorHost =
  (import.meta.env.VITE_FIREBASE_EMULATOR_HOST || '127.0.0.1').trim() || '127.0.0.1';

const isLoopbackHost = (host: string): boolean =>
  host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

const isRunningOnLocalhost =
  typeof window !== 'undefined' && isLoopbackHost(window.location.hostname);

/**
 * Strictly disabled in production builds (`npm run build` sets `MODE === 'production'`).
 * Enabled automatically by `npm run dev:emulators` and `npm run build:emulators` (.env.emulators)
 * when running on localhost/127.0.0.1 (so remote HTTPS previews like AI Studio never attempt to
 * connect to an unreachable 127.0.0.1 emulator).
 */
export const isUsingFirebaseEmulators =
  import.meta.env.MODE !== 'production' &&
  (import.meta.env.VITE_USE_FIREBASE_EMULATORS || '').trim().toLowerCase() === 'true' &&
  (isRunningOnLocalhost || !isLoopbackHost(emulatorHost));

const recaptchaEnterpriseSiteKey = (
  import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY ||
  import.meta.env.VITE_RECAPTCHA_SITE_KEY ||
  ''
).trim();

let appCheckInstance: AppCheck | null = null;

// Skip App Check when talking to local emulators so requests do not call live reCAPTCHA endpoints.
if (!isUsingFirebaseEmulators && typeof window !== 'undefined' && recaptchaEnterpriseSiteKey) {
  // Strictly stripped from production builds by Vite (`import.meta.env.DEV === false`).
  if (import.meta.env.DEV) {
    const devDebugToken = (import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || '').trim();
    if (devDebugToken) {
      const globalScope = self as unknown as Record<string, unknown>;
      globalScope.FIREBASE_APPCHECK_DEBUG_TOKEN =
        devDebugToken.toLowerCase() === 'true' ? true : devDebugToken;
    }
  }

  try {
    appCheckInstance = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(recaptchaEnterpriseSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    if (import.meta.env.DEV) {
      console.warn('App Check initialization skipped or already initialized:', err);
    }
  }
}

export const appCheck = appCheckInstance;
export const isAppCheckEnabled = Boolean(appCheckInstance);

/**
 * Retrieves an App Check header for custom HTTP Cloud Functions (`onRequest`).
 * Firestore, Cloud Storage, and `httpsCallable` attach tokens automatically.
 */
export async function getAppCheckTokenHeader(
  forceRefresh = false
): Promise<Record<string, string>> {
  if (!appCheckInstance) {
    return {};
  }
  const { token } = await getAppCheckToken(appCheckInstance, forceRefresh);
  return token ? { 'X-Firebase-AppCheck': token } : {};
}

let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
  });
} catch {
  firestoreInstance = getFirestore(app);
}

const functionsRegion = (
  import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || 'us-central1'
).trim();

export const db = firestoreInstance;
export const auth = getAuth(app);
export const storage = getStorage(app);
export const functions = getFunctions(app, functionsRegion);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const emulatorFlagScope = globalThis as { __habitaEmulatorsConnected?: boolean };
if (isUsingFirebaseEmulators && !emulatorFlagScope.__habitaEmulatorsConnected) {
  connectAuthEmulator(auth, `http://${emulatorHost}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, emulatorHost, 8080);
  connectStorageEmulator(storage, emulatorHost, 9199);
  connectFunctionsEmulator(functions, emulatorHost, 5001);
  emulatorFlagScope.__habitaEmulatorsConnected = true;
}

export { app };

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
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  if (import.meta.env.DEV) {
    console.error('Firestore Error:', errInfo);
  } else {
    console.error('Firestore Error:', operationType, path);
  }
  throw new Error(JSON.stringify(errInfo));
}
