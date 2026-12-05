import type {
  ApiError,
  ApiResult,
  AuthSession,
  AuthUser,
  LoginOtpChallengeResponse,
  LoginRequest,
  LoginResponse,
  RegisterRequest,
  RegisterResponse,
  VerifyLoginOtpRequest,
} from '@smart-switch/shared-types';
import {
  clearSecureTokens,
  loadStoredAccessToken,
  loadStoredRefreshToken,
  mobileServices,
  refreshMobileAccessToken,
  saveSecureTokens,
} from './mobileServices';
import {
  acquireFirebaseGoogleIdToken,
  signOutMobileGoogle,
} from './mobileGoogleAuth';
import { pushRegistrationService } from './pushRegistrationService';

export function isLoginOtpChallenge(
  data: LoginResponse
): data is LoginOtpChallengeResponse {
  return 'requiresOtp' in data && data.requiresOtp === true;
}

export async function restoreMobileSession(deps?: {
  loadAccessToken?: () => Promise<string | null>;
  loadRefreshToken?: () => Promise<string | null>;
  refreshTokenFn?: () => Promise<string | null>;
  getProfileFn?: () => Promise<ApiResult<AuthUser>>;
  clearTokensFn?: () => Promise<void>;
}): Promise<{
  restored: boolean;
  user: AuthUser | null;
  otpVerified: boolean;
  error: ApiError | null;
}> {
  const loadAccess = deps?.loadAccessToken ?? loadStoredAccessToken;
  const loadRefresh = deps?.loadRefreshToken ?? loadStoredRefreshToken;
  const refreshFn = deps?.refreshTokenFn ?? refreshMobileAccessToken;
  const getProfile = deps?.getProfileFn ?? (() => mobileServices.user.getProfile());
  const clearTokens = deps?.clearTokensFn ?? clearSecureTokens;

  let accessToken = await loadAccess();
  if (!accessToken) {
    const refreshToken = await loadRefresh();
    if (!refreshToken) {
      return { restored: false, user: null, otpVerified: false, error: null };
    }
    accessToken = await refreshFn();
    if (!accessToken) {
      return { restored: false, user: null, otpVerified: false, error: null };
    }
  }

  const prof = await getProfile();
  if (prof.ok) {
    return { restored: true, user: prof.data, otpVerified: true, error: null };
  }

  if (prof.error.code === 'UNAUTHORIZED' || prof.error.code === 'FORBIDDEN') {
    await clearTokens();
  }
  return { restored: false, user: null, otpVerified: false, error: prof.error };
}

export async function executeMobileLogin(
  payload: LoginRequest,
  deps?: {
    loginApi?: (req: LoginRequest) => Promise<ApiResult<LoginResponse>>;
    saveTokensFn?: (accessToken: string, refreshToken: string) => Promise<void>;
  }
): Promise<{
  result: ApiResult<LoginResponse>;
  session: AuthSession | null;
  challenge: LoginOtpChallengeResponse | null;
}> {
  const loginApi = deps?.loginApi ?? ((req) => mobileServices.auth.login(req));
  const saveTokens = deps?.saveTokensFn ?? saveSecureTokens;

  const res = await loginApi(payload);
  if (!res.ok) {
    return { result: res, session: null, challenge: null };
  }

  if (isLoginOtpChallenge(res.data)) {
    return { result: res, session: null, challenge: res.data };
  }

  if (res.data.accessToken && res.data.user) {
    await saveTokens(res.data.accessToken, res.data.refreshToken);
    return { result: res, session: res.data, challenge: null };
  }

  return {
    result: {
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication requires verified email OTP confirmation.',
      },
    },
    session: null,
    challenge: null,
  };
}

export async function executeMobileVerifyLoginOtp(
  payload: VerifyLoginOtpRequest,
  deps?: {
    verifyOtpApi?: (req: VerifyLoginOtpRequest) => Promise<ApiResult<AuthSession>>;
    saveTokensFn?: (accessToken: string, refreshToken: string) => Promise<void>;
  }
): Promise<{
  result: ApiResult<AuthSession>;
  session: AuthSession | null;
}> {
  const verifyApi = deps?.verifyOtpApi ?? ((req) => mobileServices.auth.verifyLoginOtp(req));
  const saveTokens = deps?.saveTokensFn ?? saveSecureTokens;

  const res = await verifyApi(payload);
  if (res.ok && res.data.accessToken && res.data.user && res.data.otpVerified !== false) {
    await saveTokens(res.data.accessToken, res.data.refreshToken);
    return { result: res, session: res.data };
  }
  return { result: res, session: null };
}

export async function executeMobileGoogleLogin(deps?: {
  acquireIdTokenFn?: typeof acquireFirebaseGoogleIdToken;
  googleLoginApi?: (idToken: string) => Promise<ApiResult<LoginResponse>>;
  saveTokensFn?: (accessToken: string, refreshToken: string) => Promise<void>;
}): Promise<{
  result: ApiResult<LoginResponse>;
  session: AuthSession | null;
  challenge: LoginOtpChallengeResponse | null;
}> {
  const acquireIdToken = deps?.acquireIdTokenFn ?? acquireFirebaseGoogleIdToken;
  const googleLoginApi =
    deps?.googleLoginApi ?? ((idToken) => mobileServices.auth.googleFirebaseLogin(idToken));
  const saveTokens = deps?.saveTokensFn ?? saveSecureTokens;

  const tokenRes = await acquireIdToken();
  if (!tokenRes.ok) {
    const code: ApiError['code'] =
      tokenRes.code === 'NETWORK_UNAVAILABLE' ? 'NETWORK_UNAVAILABLE' : 'UNAUTHORIZED';
    return {
      result: { ok: false, error: { code, message: tokenRes.message } },
      session: null,
      challenge: null,
    };
  }

  const res = await googleLoginApi(tokenRes.idToken);
  if (!res.ok) {
    return { result: res, session: null, challenge: null };
  }

  if (isLoginOtpChallenge(res.data)) {
    return { result: res, session: null, challenge: res.data };
  }

  if (res.data.accessToken && res.data.user) {
    await saveTokens(res.data.accessToken, res.data.refreshToken);
    return { result: res, session: res.data, challenge: null };
  }

  return {
    result: {
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Google Sign-In requires completed backend verification.',
      },
    },
    session: null,
    challenge: null,
  };
}

export async function executeMobileRegister(
  payload: RegisterRequest,
  deps?: {
    registerApi?: (req: RegisterRequest) => Promise<ApiResult<RegisterResponse>>;
  }
): Promise<ApiResult<RegisterResponse>> {
  const registerApi = deps?.registerApi ?? ((req) => mobileServices.auth.register(req));
  return registerApi(payload);
}

export async function executeMobileLogout(deps?: {
  revokePushFn?: () => Promise<void>;
  logoutApiFn?: () => Promise<unknown>;
  signOutGoogleFn?: () => Promise<void>;
  clearTokensFn?: () => Promise<void>;
}): Promise<void> {
  const revokePush = deps?.revokePushFn ?? (() => pushRegistrationService.revokeOnLogout().then(() => undefined));
  const logoutApi = deps?.logoutApiFn ?? (() => mobileServices.auth.logout());
  const signOutGoogle = deps?.signOutGoogleFn ?? (() => signOutMobileGoogle());
  const clearTokens = deps?.clearTokensFn ?? clearSecureTokens;

  await Promise.all([
    revokePush().catch(() => undefined),
    logoutApi().catch(() => null),
    signOutGoogle().catch(() => undefined),
  ]);
  await clearTokens();
}
