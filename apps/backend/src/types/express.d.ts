import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdminPermission, AdminRole } from '@smart-switch/shared-types';

export interface AdminAuthContext {
  userId: string;
  email: string;
  role: AdminRole;
  roleLabel: string;
  permissions: AdminPermission[];
  source: 'database' | 'env_bootstrap';
}

export interface AuthenticatedUserContext {
  userId: string;
  email: string | null;
  accessToken: string;
  supabase: SupabaseClient;
  jwtSessionId?: string | null;
  lastSignInAt?: string | null;
  pendingEmail?: string | null;
  emailConfirmedAt?: string | null;
  authCreatedAt?: string | null;
  authProviders?: string[];
  userAgent?: string | null;
  approximateLocation?: string | null;
}

export interface AuthenticatedDeviceContext {
  deviceId: string;
  deviceIdentifier: string;
  ownerId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedUserContext;
      adminAuth?: AdminAuthContext;
      deviceAuth?: AuthenticatedDeviceContext;
      requestId?: string;
    }
  }
}

export {};
