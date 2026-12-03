import type { AdminPermission, AdminRole } from '@smart-switch/shared-types';
import { getEnv } from '../../../config/env.js';
import { createSupabaseAdminClient, isSupabaseConfigured } from '../../../config/supabase.js';
import type { AdminAuthContext, AuthenticatedUserContext } from '../../../types/express.js';

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  support_admin: 'Support Admin',
  read_only_admin: 'Read-only Administrator',
};

const ADMIN_ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  super_admin: [
    'users:read',
    'users:manage',
    'users:delete',
    'devices:read',
    'devices:manage',
    'devices:command_emergency_off',
    'charging:read',
    'notifications:read',
    'notifications:manage',
    'support:read',
    'support:manage',
    'audit:read',
    'firmware:manage',
    'settings:read',
    'settings:manage',
    'roles:manage',
  ],
  admin: [
    'users:read',
    'users:manage',
    'devices:read',
    'devices:manage',
    'devices:command_emergency_off',
    'charging:read',
    'notifications:read',
    'notifications:manage',
    'support:read',
    'support:manage',
    'audit:read',
    'firmware:manage',
    'settings:read',
    'settings:manage',
  ],
  support_admin: [
    'users:read',
    'devices:read',
    'charging:read',
    'notifications:read',
    'support:read',
    'support:manage',
    'audit:read',
    'settings:read',
  ],
  read_only_admin: [
    'users:read',
    'devices:read',
    'charging:read',
    'notifications:read',
    'support:read',
    'audit:read',
    'settings:read',
  ],
};

export function resolveEffectiveAdminPermissions(
  role: AdminRole,
  extraPermissions: AdminPermission[] = []
): AdminPermission[] {
  const base = ADMIN_ROLE_PERMISSIONS[role] ?? [];
  const merged = new Set<AdminPermission>(base);
  for (const perm of extraPermissions) {
    if (role !== 'super_admin' && (perm === 'roles:manage' || perm === 'users:delete')) {
      continue;
    }
    merged.add(perm);
  }
  return Array.from(merged);
}

const SENSITIVE_KEY_PATTERN = /(password|token|otp|secret|apikey|api_key|authorization|hash)/i;

function sanitizeAuditMetadata(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = sanitizeAuditMetadata(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function isValidAdminRole(value: unknown): value is AdminRole {
  return (
    value === 'super_admin' ||
    value === 'admin' ||
    value === 'support_admin' ||
    value === 'read_only_admin'
  );
}

/**
 * Resolves an authenticated user's administrative authorization strictly on the server
 * from PostgreSQL `public.admin_roles` or the server-only `ADMIN_USER_EMAILS` bootstrap list.
 * Never trusts roles supplied by browsers or clients.
 */
export async function resolveAdminContext(auth: AuthenticatedUserContext): Promise<AdminAuthContext | null> {
  if (!auth.userId) return null;

  if (isSupabaseConfigured()) {
    try {
      const admin = createSupabaseAdminClient();
      const { data: roleRow, error } = await admin
        .from('admin_roles')
        .select('user_id, role, permissions, is_active')
        .eq('user_id', auth.userId)
        .maybeSingle();

      if (!error && roleRow) {
        if (!roleRow.is_active || !isValidAdminRole(roleRow.role)) {
          return null;
        }
        const extra = Array.isArray(roleRow.permissions)
          ? (roleRow.permissions.filter((p): p is AdminPermission => typeof p === 'string') as AdminPermission[])
          : [];
        return {
          userId: auth.userId,
          email: auth.email ?? 'admin@smartswitch.internal',
          role: roleRow.role,
          roleLabel: ADMIN_ROLE_LABELS[roleRow.role],
          permissions: resolveEffectiveAdminPermissions(roleRow.role, extra),
          source: 'database',
        };
      }
    } catch {
      // Fall through cleanly to controlled env bootstrap when running unit tests with minimal mocks
    }
  }

  const configuredAdmins = (getEnv().ADMIN_USER_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (auth.email && configuredAdmins.includes(auth.email.toLowerCase())) {
    return {
      userId: auth.userId,
      email: auth.email,
      role: 'super_admin',
      roleLabel: ADMIN_ROLE_LABELS.super_admin,
      permissions: resolveEffectiveAdminPermissions('super_admin'),
      source: 'env_bootstrap',
    };
  }

  return null;
}

export async function recordAdminAudit(input: {
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  deviceId?: string | null;
  result: 'success' | 'failure' | 'denied';
  reason?: string | null;
  metadata?: Record<string, unknown>;
}) {
  if (!isSupabaseConfigured()) return;
  try {
    const admin = createSupabaseAdminClient();
    const safeMeta = sanitizeAuditMetadata({
      ...(input.metadata ?? {}),
      ...(input.reason ? { reason: input.reason } : {}),
    });
    await admin.from('security_audit_logs').insert({
      user_id: input.actorUserId,
      device_id: input.deviceId ?? null,
      action: input.action.slice(0, 80),
      resource_type: input.resourceType.slice(0, 60),
      resource_id: input.resourceId ?? null,
      result: input.result,
      metadata: safeMeta,
    });
  } catch {
    // Do not crash callers if audit sink is unmocked in isolated unit tests
  }
}
