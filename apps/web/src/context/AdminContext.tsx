import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AdminPermission, AdminSessionContextDto } from '@smart-switch/shared-types';
import { webServices } from '../services/webServices';
import { useAuth } from './AuthContext';

interface AdminContextValue {
  adminSession: AdminSessionContextDto | null;
  checkingAdmin: boolean;
  hasCheckedAdmin: boolean;
  adminDeniedMessage: string | null;
  hasPermission: (permission: AdminPermission) => boolean;
  refreshAdminSession: () => Promise<AdminSessionContextDto | null>;
  establishAdminSession: (session: AdminSessionContextDto) => void;
  clearAdminSession: () => void;
}

const AdminContext = createContext<AdminContextValue | undefined>(undefined);

export const AdminProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  const [adminSession, setAdminSession] = useState<AdminSessionContextDto | null>(null);
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [hasCheckedAdmin, setHasCheckedAdmin] = useState(false);
  const [adminDeniedMessage, setAdminDeniedMessage] = useState<string | null>(null);

  const refreshAdminSession = useCallback(async () => {
    if (!isAuthenticated) {
      setAdminSession(null);
      setAdminDeniedMessage(null);
      setHasCheckedAdmin(false);
      return null;
    }
    setCheckingAdmin(true);
    const res = await webServices.admin.getSession();
    setCheckingAdmin(false);
    setHasCheckedAdmin(true);
    if (res.ok) {
      setAdminSession(res.data);
      setAdminDeniedMessage(null);
      return res.data;
    } else {
      setAdminSession(null);
      setAdminDeniedMessage(res.error.message || 'Administrative authorization denied.');
      return null;
    }
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    if (!isAuthenticated) {
      setAdminSession(null);
      setAdminDeniedMessage(null);
      setHasCheckedAdmin(false);
    }
  }, [isAuthenticated]);

  const hasPermission = useCallback(
    (permission: AdminPermission) => {
      if (!adminSession) return false;
      return adminSession.permissions.includes(permission);
    },
    [adminSession]
  );

  return (
    <AdminContext.Provider
      value={{
        adminSession,
        checkingAdmin,
        hasCheckedAdmin,
        adminDeniedMessage,
        hasPermission,
        refreshAdminSession,
        establishAdminSession: (session) => {
          setAdminSession(session);
          setAdminDeniedMessage(null);
          setHasCheckedAdmin(true);
        },
        clearAdminSession: () => {
          setAdminSession(null);
          setAdminDeniedMessage(null);
          setHasCheckedAdmin(false);
        },
      }}
    >
      {children}
    </AdminContext.Provider>
  );
};

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin must be used inside AdminProvider');
  return ctx;
}
