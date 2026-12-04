import { Router } from 'express';
import { userController } from '../controllers/user.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { sensitiveAccountRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import {
  changePasswordSchema,
  deleteAccountSchema,
  deleteSelectedDataSchema,
  requestEmailChangeSchema,
  updateAccountPreferencesSchema,
  updateProfileSchema,
  uploadAvatarSchema,
} from '../schemas/auth.schema.js';

const router = Router();

router.get('/me', authenticateUser, userController.getMe);
router.patch('/me', authenticateUser, validateBody(updateProfileSchema), userController.updateMe);
router.post(
  '/me/avatar',
  authenticateUser,
  sensitiveAccountRateLimiter,
  validateBody(uploadAvatarSchema),
  userController.uploadAvatar
);
router.delete('/me/avatar', authenticateUser, sensitiveAccountRateLimiter, userController.removeAvatar);
router.post(
  '/me/email-change',
  authenticateUser,
  sensitiveAccountRateLimiter,
  validateBody(requestEmailChangeSchema),
  userController.requestEmailChange
);
router.post(
  '/me/password',
  authenticateUser,
  sensitiveAccountRateLimiter,
  validateBody(changePasswordSchema),
  userController.changePassword
);
router.get('/me/security-overview', authenticateUser, userController.getSecurityOverview);
router.get('/me/sessions', authenticateUser, userController.listSessions);
router.post(
  '/me/sessions/revoke-others',
  authenticateUser,
  sensitiveAccountRateLimiter,
  userController.revokeOtherSessions
);
router.post(
  '/me/sessions/revoke-all',
  authenticateUser,
  sensitiveAccountRateLimiter,
  userController.revokeAllSessions
);
router.delete('/me/sessions/:sessionId', authenticateUser, userController.revokeSession);
router.get('/me/preferences', authenticateUser, userController.getPreferences);
router.patch(
  '/me/preferences',
  authenticateUser,
  validateBody(updateAccountPreferencesSchema),
  userController.updatePreferences
);
router.get('/me/export', authenticateUser, sensitiveAccountRateLimiter, userController.exportMyData);
router.post(
  '/me/delete-selected-data',
  authenticateUser,
  sensitiveAccountRateLimiter,
  validateBody(deleteSelectedDataSchema),
  userController.deleteSelectedData
);
router.post(
  '/me/delete-account',
  authenticateUser,
  sensitiveAccountRateLimiter,
  validateBody(deleteAccountSchema),
  userController.deleteMe
);
router.delete(
  '/me',
  authenticateUser,
  sensitiveAccountRateLimiter,
  validateBody(deleteAccountSchema),
  userController.deleteMe
);

export default router;
