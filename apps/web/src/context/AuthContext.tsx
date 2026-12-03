import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  ApiError,
  ApiResult,
  AuthSession,
  AuthUser,
  LoginRequest,
  RegisterRequest,
} from '@smart-switch/shared-types';
import {
  registerUnauthorizedHandler,
  setWebAccessToken,
  webServices,
} from '../services/webServices';
import { signInWithGooglePopup, signOutFirebase } from '../services/firebaseAuth';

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
  isLoading: boolean;
  authError: ApiError | null;
  login: (payload: LoginRequest, options?: { rememberMe?: boolean }) => Promise<ApiResult<AuthSession>>;
  loginWithGoogle: () => Promise<ApiResult<AuthSession>>;
  applyAuthSession: (session: AuthSession, rememberMe?: boolean) => void;
  register: (payload: RegisterRequest) => Promise<ApiResult<{ message: string; requiresEmailVerification: boolean }>>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState<ApiError | null>(null);

  const handleForceLogout = useCallback(() => {
    setWebAccessToken(null);
    clearStoredRefreshTokens();
    setUser(null);
    webServices.websocket.disconnect();
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(handleForceLogout);

    // Restore active session transparently when refresh token is present
    const stored = readStoredRefreshToken();
    if (!stored) return;
    void (async () => {
      const refreshed = await webServices.auth.refreshSession(stored.token);
      if (refreshed.ok) {
        setWebAccessToken(refreshed.data.accessToken);
        persistSessionRefreshToken(refreshed.data.refreshToken, stored.remembered);
        const prof = await webServices.user.getProfile();
        if (prof.ok) {
          setUser(prof.data);
          void webServices.websocket.connect();
        }
      } else if (refreshed.error.code === 'UNAUTHORIZED') {
        clearStoredRefreshTokens();
      }
    })();
  }, [handleForceLogout]);

  const login = async (
    payload: LoginRequest,
    options?: { rememberMe?: boolean }
  ): Promise<ApiResult<AuthSession>> => {
    setIsLoading(true);
    setAuthError(null);
    const result = await webServices.auth.login(payload);
    setIsLoading(false);

    if (result.ok) {
      setWebAccessToken(result.data.accessToken);
      if (result.data.refreshToken) {
        persistSessionRefreshToken(result.data.refreshToken, Boolean(options?.rememberMe));
      }
      setUser(result.data.user);
      void webServices.websocket.connect();
    } else {
      setAuthError(result.error);
    }
    return result;
  };

  const loginWithGoogle = async (): Promise<ApiResult<AuthSession>> => {
    setIsLoading(true);
    setAuthError(null);
    try {
      const { idToken } = await signInWithGooglePopup();
      const result = await webServices.auth.googleFirebaseLogin(idToken);
      setIsLoading(false);

      if (result.ok) {
        setWebAccessToken(result.data.accessToken);
        if (result.data.refreshToken) {
          persistSessionRefreshToken(result.data.refreshToken, true);
        }
        setUser(result.data.user);
        void webServices.websocket.connect();
      } else {
        setAuthError(result.error);
      }
      return result;
    } catch (err) {
      setIsLoading(false);
      const code =
        typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
      const message =
        code === 'auth/popup-closed-by-user'
          ? 'Google sign-in popup was closed before completing authentication.'
          : err instanceof Error
          ? err.message
          : 'Google sign-in failed.';
      const apiErr: ApiError = { code: 'UNAUTHORIZED', message };
      setAuthError(apiErr);
      return { ok: false, error: apiErr };
    }
  };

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

  const applyAuthSession = useCallback((session: AuthSession, rememberMe = false) => {
    setWebAccessToken(session.accessToken);
    if (session.refreshToken) {
      persistSessionRefreshToken(session.refreshToken, rememberMe);
    }
    setUser(session.user);
    void webServices.websocket.connect();
  }, []);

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
        isAuthenticated: Boolean(user),
        isLoading,
        authError,
        login,
        loginWithGoogle,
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
