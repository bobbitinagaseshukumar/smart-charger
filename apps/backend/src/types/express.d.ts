import type { SupabaseClient } from '@supabase/supabase-js';

export interface AuthenticatedUserContext {
  userId: string;
  email: string | null;
  accessToken: string;
  supabase: SupabaseClient;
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
      deviceAuth?: AuthenticatedDeviceContext;
      requestId?: string;
    }
  }
}

export {};
