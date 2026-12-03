import type { AdminPermission } from '@smart-switch/shared-types';
import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { recordAdminAudit, resolveAdminContext } from '../modules/admin/services/admin-auth.service.js';

/**
 * Enforces verified backend administrative authentication and granular RBAC permissions.
 * Independently verifies roles on the server from PostgreSQL / server env config.
 */
export function requireAdminPermission(...requiredPermissions: AdminPermission[]) {
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Authentication is required to access administrative resources.');
    }

    const adminCtx = req.adminAuth ?? (await resolveAdminContext(req.auth));
    if (!adminCtx) {
      await recordAdminAudit({
        actorUserId: req.auth.userId,
        action: 'ADMIN_ACCESS_DENIED',
        resourceType: 'admin_portal',
        resourceId: req.originalUrl,
        result: 'denied',
        reason: 'User holds no active administrative role.',
        metadata: { method: req.method, path: req.path },
      });
      throw new ApiError(403, 'FORBIDDEN', 'Administrative privileges are required for this endpoint.');
    }

    const missing = requiredPermissions.filter((perm) => !adminCtx.permissions.includes(perm));
    if (missing.length > 0) {
      await recordAdminAudit({
        actorUserId: adminCtx.userId,
        action: 'ADMIN_PERMISSION_DENIED',
        resourceType: 'admin_portal',
        resourceId: req.originalUrl,
        result: 'denied',
        reason: `Missing permission(s): ${missing.join(', ')}`,
        metadata: { role: adminCtx.role, missing, method: req.method, path: req.path },
      });
      throw new ApiError(
        403,
        'FORBIDDEN',
        `Your role (${adminCtx.roleLabel}) lacks required permission: ${missing.join(', ')}.`
      );
    }

    req.adminAuth = adminCtx;
    next();
  });
}
