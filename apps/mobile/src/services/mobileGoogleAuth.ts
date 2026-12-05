import { Platform } from 'react-native';

export interface MobileGoogleConfigStatus {
  configured: boolean;
  missingKeys: string[];
  firebaseApiKey: string;
  firebaseProjectId: string;
  googleWebClientId: string;
  googleAndroidClientId: string;
  googleIosClientId: string;
}

export type GoogleTokenAcquisitionResult =
  | { ok: true; idToken: string }
  | {
      ok: false;
      code:
        | 'GOOGLE_AUTH_UNCONFIGURED'
        | 'GOOGLE_SIGNIN_CANCELLED'
        | 'GOOGLE_INVALID_TOKEN'
        | 'NETWORK_UNAVAILABLE'
        | 'GOOGLE_PROVIDER_ERROR';
      message: string;
    };

export type NativeGoogleSignInDriver = {
  configure: (opts: { webClientId: string; iosClientId?: string }) => void;
  hasPlayServices?: (opts?: { showPlayServicesUpdateDialog?: boolean }) => Promise<boolean>;
  signIn: () => Promise<{
    type?: string;
    data?: { idToken?: string | null } | null;
    idToken?: string | null;
  }>;
  signOut?: () => Promise<void>;
};

let customGoogleDriver: NativeGoogleSignInDriver | null = null;

export function registerNativeGoogleSignInDriverForTests(
  driver: NativeGoogleSignInDriver | null
): void {
  customGoogleDriver = driver;
}

export function getMobileGoogleConfigStatus(
  env: Record<string, string | undefined> = process.env
): MobileGoogleConfigStatus {
  const firebaseApiKey = (env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '').trim();
  const firebaseProjectId = (env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '').trim();
  const googleWebClientId = (env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '').trim();
  const googleAndroidClientId = (env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '').trim();
  const googleIosClientId = (env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '').trim();

  const missingKeys: string[] = [];
  if (!firebaseApiKey) missingKeys.push('EXPO_PUBLIC_FIREBASE_API_KEY');
  if (!firebaseProjectId) missingKeys.push('EXPO_PUBLIC_FIREBASE_PROJECT_ID');
  if (!googleWebClientId) missingKeys.push('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID');
  if (Platform.OS === 'ios' && !googleIosClientId) {
    missingKeys.push('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID');
  }

  return {
    configured: missingKeys.length === 0,
    missingKeys,
    firebaseApiKey,
    firebaseProjectId,
    googleWebClientId,
    googleAndroidClientId,
    googleIosClientId,
  };
}

function loadNativeGoogleDriver(): NativeGoogleSignInDriver | null {
  if (customGoogleDriver) return customGoogleDriver;
  try {
    // Optional native module loaded only in EAS / dev-client native builds when installed
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-google-signin/google-signin') as {
      GoogleSignin?: NativeGoogleSignInDriver;
    };
    return mod?.GoogleSignin ?? null;
  } catch {
    return null;
  }
}

/**
 * Acquires a genuine Firebase ID token backed by Google Sign-In so `/api/auth/google-firebase`
 * can validate the cryptographic ID token server-side and trigger OTP verification if required.
 * Never fabricates credentials when OAuth / Firebase keys or native SDK are missing.
 */
export async function acquireFirebaseGoogleIdToken(options?: {
  driver?: NativeGoogleSignInDriver | null;
  env?: Record<string, string | undefined>;
  fetchFn?: typeof fetch;
}): Promise<GoogleTokenAcquisitionResult> {
  const config = getMobileGoogleConfigStatus(options?.env);
  if (!config.configured) {
    return {
      ok: false,
      code: 'GOOGLE_AUTH_UNCONFIGURED',
      message: `Google Sign-In requires mobile Firebase/OAuth configuration (${config.missingKeys.join(', ')}).`,
    };
  }

  const driver = options?.driver !== undefined ? options.driver : loadNativeGoogleDriver();
  if (!driver) {
    return {
      ok: false,
      code: 'GOOGLE_AUTH_UNCONFIGURED',
      message:
        'Native Google Sign-In module (@react-native-google-signin/google-signin) is unavailable in this build. Use an Expo Development Build configured with Google OAuth.',
    };
  }

  try {
    driver.configure({
      webClientId: config.googleWebClientId,
      ...(config.googleIosClientId ? { iosClientId: config.googleIosClientId } : {}),
    });

    if (Platform.OS === 'android' && driver.hasPlayServices) {
      await driver.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }

    const signInRes = await driver.signIn();
    if (signInRes?.type === 'cancelled') {
      return {
        ok: false,
        code: 'GOOGLE_SIGNIN_CANCELLED',
        message: 'Google sign-in was cancelled. No changes were made.',
      };
    }

    const googleIdToken = signInRes?.data?.idToken ?? signInRes?.idToken ?? null;
    if (!googleIdToken) {
      return {
        ok: false,
        code: 'GOOGLE_INVALID_TOKEN',
        message: 'Google Sign-In did not return a valid identity token.',
      };
    }

    const fetchImpl = options?.fetchFn ?? fetch;
    const idpRes = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${encodeURIComponent(config.firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postBody: `id_token=${encodeURIComponent(googleIdToken)}&providerId=google.com`,
          requestUri: 'http://localhost',
          returnIdpCredential: true,
          returnSecureToken: true,
        }),
      }
    );

    if (!idpRes.ok) {
      const errJson = (await idpRes.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return {
        ok: false,
        code: 'GOOGLE_INVALID_TOKEN',
        message: errJson?.error?.message || 'Unable to verify Google credentials with Firebase.',
      };
    }

    const idpJson = (await idpRes.json()) as { idToken?: string };
    if (!idpJson.idToken) {
      return {
        ok: false,
        code: 'GOOGLE_INVALID_TOKEN',
        message: 'Firebase Auth did not return a valid session ID token.',
      };
    }

    return { ok: true, idToken: idpJson.idToken };
  } catch (err) {
    const code =
      typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
    const msg = err instanceof Error ? err.message : '';

    if (
      code === 'SIGN_IN_CANCELLED' ||
      code === '12501' ||
      msg.toLowerCase().includes('cancel')
    ) {
      return {
        ok: false,
        code: 'GOOGLE_SIGNIN_CANCELLED',
        message: 'Google sign-in was cancelled. No changes were made.',
      };
    }

    if (code === 'NETWORK_ERROR' || msg.toLowerCase().includes('network')) {
      return {
        ok: false,
        code: 'NETWORK_UNAVAILABLE',
        message: 'Network error while contacting Google Sign-In. Check your connection and try again.',
      };
    }

    return {
      ok: false,
      code: 'GOOGLE_PROVIDER_ERROR',
      message: msg || 'Google Sign-In failed cleanly.',
    };
  }
}

export async function signOutMobileGoogle(driver?: NativeGoogleSignInDriver | null): Promise<void> {
  const active = driver !== undefined ? driver : loadNativeGoogleDriver();
  if (active?.signOut) {
    await active.signOut().catch(() => undefined);
  }
}
