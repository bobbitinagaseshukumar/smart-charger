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

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  authError: ApiError | null;
  login: (payload: LoginRequest) => Promise<ApiResult<AuthSession>>;
  loginWithGoogle: () => Promise<ApiResult<AuthSession>>;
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
    setUser(null);
    webServices.websocket.disconnect();
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(handleForceLogout);
  }, [handleForceLogout]);

  const login = async (payload: LoginRequest): Promise<ApiResult<AuthSession>> => {
    setIsLoading(true);
    setAuthError(null);
    const result = await webServices.auth.login(payload);
    setIsLoading(false);

    if (result.ok) {
      setWebAccessToken(result.data.accessToken);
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
