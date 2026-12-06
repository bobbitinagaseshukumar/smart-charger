import type { FirebaseApp } from 'firebase/app';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? '',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID ?? '',
};

export function isFirebaseConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId);
}

let analyticsInitialized = false;

async function getOrInitFirebaseApp(): Promise<FirebaseApp> {
  if (!isFirebaseConfigured()) {
    throw new Error(
      'Google Sign-In is not configured. Set VITE_FIREBASE_* environment variables in your deployment dashboard or local .env file.'
    );
  }

  const { getApp, getApps, initializeApp } = await import('firebase/app');
  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  if (!analyticsInitialized && typeof window !== 'undefined' && firebaseConfig.measurementId) {
    analyticsInitialized = true;
    void import('firebase/analytics')
      .then(async ({ getAnalytics, isSupported }) => {
        if (await isSupported()) getAnalytics(app);
      })
      .catch(() => undefined);
  }
  return app;
}

export function warmFirebaseAuth(): void {
  if (!isFirebaseConfigured() || typeof window === 'undefined') return;
  const runWarmup = () => {
    void Promise.all([getOrInitFirebaseApp(), import('firebase/auth')])
      .then(([app, { getAuth }]) => {
        getAuth(app);
      })
      .catch(() => {
        // Non-blocking warmup
      });
  };
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(runWarmup, { timeout: 2500 });
  } else {
    window.setTimeout(runWarmup, 1200);
  }
}

const GOOGLE_REDIRECT_PENDING_KEY = 'smart_switch_google_redirect_pending';
const GOOGLE_REDIRECT_TRIED_KEY = 'smart_switch_google_redirect_tried';

export function hasPendingGoogleRedirect(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage?.getItem(GOOGLE_REDIRECT_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export async function signInWithGooglePopup(): Promise<{
  idToken: string;
  email: string | null;
  displayName: string | null;
}> {
  const [app, { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect }] = await Promise.all([
    getOrInitFirebaseApp(),
    import('firebase/auth'),
  ]);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const credential = await signInWithPopup(auth, provider);
    const idToken = await credential.user.getIdToken(true);
    return {
      idToken,
      email: credential.user.email,
      displayName: credential.user.displayName,
    };
  } catch (err) {
    const code =
      typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
    const alreadyTriedRedirect =
      typeof window !== 'undefined' &&
      window.sessionStorage?.getItem(GOOGLE_REDIRECT_TRIED_KEY) === '1';
    if (
      code === 'auth/popup-blocked' ||
      (code === 'auth/internal-error' && !alreadyTriedRedirect)
    ) {
      try {
        window.sessionStorage?.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1');
        window.sessionStorage?.setItem(GOOGLE_REDIRECT_TRIED_KEY, '1');
      } catch {
        // Ignore storage error
      }
      await signInWithRedirect(auth, provider);
      throw new Error('Redirecting to Google account selection...');
    }
    throw err;
  }
}

export async function consumeGoogleRedirectSignIn(): Promise<{
  idToken: string;
  email: string | null;
  displayName: string | null;
} | null> {
  if (!isFirebaseConfigured() || typeof window === 'undefined' || !hasPendingGoogleRedirect()) {
    return null;
  }
  try {
    window.sessionStorage?.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    const [app, { getAuth, getRedirectResult }] = await Promise.all([
      getOrInitFirebaseApp(),
      import('firebase/auth'),
    ]);
    const auth = getAuth(app);
    const result = await getRedirectResult(auth);
    if (!result?.user) return null;
    try {
      window.sessionStorage?.removeItem(GOOGLE_REDIRECT_TRIED_KEY);
    } catch {
      // Ignore storage error
    }
    const idToken = await result.user.getIdToken(true);
    return {
      idToken,
      email: result.user.email,
      displayName: result.user.displayName,
    };
  } catch {
    return null;
  }
}

export async function signOutFirebase(): Promise<void> {
  if (!isFirebaseConfigured() || typeof window === 'undefined') return;
  try {
    const [{ getApps, getApp }, { getAuth, signOut }] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
    ]);
    if (getApps().length === 0) return;
    await signOut(getAuth(getApp())).catch(() => undefined);
  } catch {
    // Ignore Firebase unload issues
  }
}
