import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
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
  registerUnauthorizedHandler,
  setWebAccessToken,
  warmBackendServer,
  webServices,
} from '../services/webServices';
import {
  consumeGoogleRedirectSignIn,
  hasPendingGoogleRedirect,
  signInWithGooglePopup,
  signOutFirebase,
} from '../services/firebaseAuth';

const REFRESH_TOKEN_KEY = 'smart_switch_refresh_token';

function persistSessionRefreshToken(refreshToken: string, rememberMe: boolean) {
  if (typeof window === 'undefined') return;
  try {
    if (rememberMe) {
      window.localStorage?.setItem(REFRESH_TOKEN_KEY, refreshToken);
      window.sessionStorage?.removeItem(REFRESH_TOKEN_KEY);
    } else {
      window.sessionStorage?.setItem(REFRESH_TOKEN_KEY, refreshToken);
      window.localStorage?.removeItem(REFRESH_TOKEN_KEY);
    }
  } catch {
    // Ignore storage unavailability cleanly
  }
}

function readStoredRefreshToken(): { token: string; remembered: boolean } | null {
  if (typeof window === 'undefined') return null;
  try {
    const ss = window.sessionStorage?.getItem(REFRESH_TOKEN_KEY);
    if (ss) return { token: ss, remembered: false };
    const ls = window.localStorage?.getItem(REFRESH_TOKEN_KEY);
    if (ls) return { token: ls, remembered: true };
  } catch {
    // Ignore
  }
  return null;
}

function clearStoredRefreshTokens() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem(REFRESH_TOKEN_KEY);
    window.sessionStorage?.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // Ignore
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  otpVerified: boolean;
  isRestoringSession: boolean;
  isLoading: boolean;
  authError: ApiError | null;
  pendingLoginChallenge: LoginOtpChallengeResponse | null;
  login: (payload: LoginRequest, options?: { rememberMe?: boolean }) => Promise<ApiResult<LoginResponse>>;
  loginWithGoogle: () => Promise<ApiResult<LoginResponse>>;
  verifyLoginOtp: (payload: VerifyLoginOtpRequest, options?: { rememberMe?: boolean }) => Promise<ApiResult<AuthSession>>;
  resendLoginOtp: () => Promise<ApiResult<LoginResponse> | null>;
  clearPendingLoginChallenge: () => void;
  applyAuthSession: (session: AuthSession, rememberMe?: boolean) => void;
  register: (payload: RegisterRequest) => Promise<ApiResult<RegisterResponse>>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function isOtpChallengePayload(data: LoginResponse): data is LoginOtpChallengeResponse {
  return 'requiresOtp' in data && data.requiresOtp === true;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [otpVerified, setOtpVerified] = useState(false);
  const [pendingLoginChallenge, setPendingLoginChallenge] = useState<LoginOtpChallengeResponse | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(
    () => Boolean(readStoredRefreshToken()) || hasPendingGoogleRedirect()
  );
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState<ApiError | null>(null);

  const handleForceLogout = useCallback(() => {
    setWebAccessToken(null);
    clearStoredRefreshTokens();
    setUser(null);
    setOtpVerified(false);
    setPendingLoginChallenge(null);
    webServices.websocket.disconnect();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('smartswitch:logout'));
    }
  }, []);

  const applyVerifiedSession = useCallback((session: AuthSession, rememberMe: boolean) => {
    setWebAccessToken(session.accessToken);
    if (session.refreshToken) {
      persistSessionRefreshToken(session.refreshToken, rememberMe);
    }
    setUser(session.user);
    setOtpVerified(session.otpVerified !== false);
    setPendingLoginChallenge(null);
    void webServices.websocket.connect();
  }, []);

  useEffect(() => {
    warmBackendServer();
    registerUnauthorizedHandler(handleForceLogout);

    let cancelled = false;
    void (async () => {
      try {
        // 1. Complete Google Sign-In redirect only if a redirect was actually initiated
        if (hasPendingGoogleRedirect()) {
          const redirectResult = await consumeGoogleRedirectSignIn();
          if (!cancelled && redirectResult?.idToken) {
            const res = await webServices.auth.googleFirebaseLogin(redirectResult.idToken);
            if (!cancelled && res.ok) {
              if (isOtpChallengePayload(res.data)) {
                setPendingLoginChallenge(res.data);
              } else {
                applyVerifiedSession(res.data, true);
              }
            } else if (!cancelled && !res.ok) {
              setAuthError(res.error);
            }
            if (!cancelled) setIsRestoringSession(false);
            return;
          }
        }

        // 2. Restore active session in a single roundtrip when refresh token is present
        const stored = readStoredRefreshToken();
        if (!stored) {
          if (!cancelled) setIsRestoringSession(false);
          return;
        }

        const refreshed = await webServices.auth.refreshSession(stored.token);
        if (!cancelled && refreshed.ok && refreshed.data.otpVerified !== false) {
          setWebAccessToken(refreshed.data.accessToken);
          persistSessionRefreshToken(refreshed.data.refreshToken, stored.remembered);
          if (refreshed.data.user?.fullName) {
            setUser(refreshed.data.user);
            setOtpVerified(true);
            void webServices.websocket.connect();
          } else {
            const prof = await webServices.user.getProfile();
            if (!cancelled && prof.ok) {
              setUser(prof.data);
              setOtpVerified(true);
              void webServices.websocket.connect();
            } else if (!cancelled && !prof.ok && prof.error.code === 'UNAUTHORIZED') {
              clearStoredRefreshTokens();
              setWebAccessToken(null);
            }
          }
        } else if (
          !cancelled &&
          !refreshed.ok &&
          (refreshed.error.code === 'UNAUTHORIZED' || refreshed.error.code === 'FORBIDDEN')
        ) {
          clearStoredRefreshTokens();
          setWebAccessToken(null);
        }
      } finally {
        if (!cancelled) setIsRestoringSession(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyVerifiedSession, handleForceLogout]);

  const login = async (
    payload: LoginRequest,
    options?: { rememberMe?: boolean }
  ): Promise<ApiResult<LoginResponse>> => {
    setIsLoading(true);
    setAuthError(null);
    const result = await webServices.auth.login(payload);
    setIsLoading(false);

    if (result.ok) {
      if (isOtpChallengePayload(result.data)) {
        setOtpVerified(false);
        setPendingLoginChallenge(result.data);
      } else {
        applyVerifiedSession(result.data, Boolean(options?.rememberMe));
      }
    } else {
      setAuthError(result.error);
    }
    return result;
  };

  const loginWithGoogle = async (): Promise<ApiResult<LoginResponse>> => {
    setIsLoading(true);
    setAuthError(null);
    try {
      const { idToken } = await signInWithGooglePopup();
      const result = await webServices.auth.googleFirebaseLogin(idToken);
      setIsLoading(false);

      if (result.ok) {
        if (isOtpChallengePayload(result.data)) {
          setOtpVerified(false);
          setPendingLoginChallenge(result.data);
        } else {
          applyVerifiedSession(result.data, true);
        }
      } else {
        setAuthError(result.error);
      }
      return result;
    } catch (err) {
      setIsLoading(false);
      const code =
        typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
      const message =
        code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request'
          ? 'Google sign-in was cancelled. No changes were made.'
          : code === 'auth/unauthorized-domain'
          ? 'This domain is not authorized in Firebase OAuth settings. Please contact the administrator.'
          : code === 'auth/network-request-failed'
          ? 'Network connection failed while contacting Google Sign-In.'
          : code === 'auth/internal-error'
          ? 'Google Sign-In could not initialize. Confirm Firebase Google provider & authorized domains are enabled and retry.'
          : err instanceof Error
          ? err.message
          : 'Google sign-in failed.';
      const apiErr: ApiError = { code: 'UNAUTHORIZED', message };
      setAuthError(apiErr);
      return { ok: false, error: apiErr };
    }
  };

  const verifyLoginOtp = async (
    payload: VerifyLoginOtpRequest,
    options?: { rememberMe?: boolean }
  ): Promise<ApiResult<AuthSession>> => {
    setIsLoading(true);
    setAuthError(null);
    const result = await webServices.auth.verifyLoginOtp(payload);
    setIsLoading(false);
    if (result.ok) {
      applyVerifiedSession(result.data, Boolean(options?.rememberMe));
    } else {
      setAuthError(result.error);
    }
    return result;
  };

  const resendLoginOtp = async (): Promise<ApiResult<LoginResponse> | null> => {
    if (!pendingLoginChallenge) return null;
    setIsLoading(true);
    setAuthError(null);
    const result = await webServices.auth.resendLoginOtp({
      email: pendingLoginChallenge.email,
      challengeToken: pendingLoginChallenge.challengeToken,
    });
    setIsLoading(false);
    if (result.ok && isOtpChallengePayload(result.data)) {
      setPendingLoginChallenge(result.data);
    } else if (!result.ok) {
      setAuthError(result.error);
    }
    return result;
  };

  const clearPendingLoginChallenge = useCallback(() => {
    setPendingLoginChallenge(null);
    setAuthError(null);
  }, []);

  const register = async (payload: RegisterRequest) => {
    setIsLoading(true);
    setAuthError(null);
    const result = await webServices.auth.register(payload);
    setIsLoading(false);
    if (!result.ok) {
      setAuthError(result.error);
    }
    return result;
  };

  const logout = async () => {
    await Promise.all([
      webServices.auth.logout().catch(() => null),
      signOutFirebase(),
    ]);
    handleForceLogout();
  };

  const applyAuthSession = useCallback(
    (session: AuthSession, rememberMe = false) => {
      applyVerifiedSession(session, rememberMe);
    },
    [applyVerifiedSession]
  );

  const refreshProfile = async () => {
    const res = await webServices.user.getProfile();
    if (res.ok) {
      setUser(res.data);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user) && otpVerified,
        otpVerified,
        isRestoringSession,
        isLoading,
        authError,
        pendingLoginChallenge,
        login,
        loginWithGoogle,
        verifyLoginOtp,
        resendLoginOtp,
        clearPendingLoginChallenge,
        applyAuthSession,
        register,
        logout,
        refreshProfile,
        clearError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
