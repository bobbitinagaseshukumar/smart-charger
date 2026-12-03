import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { authRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import {
  firebaseGoogleLoginSchema,
  loginSchema,
  passwordRecoverySchema,
  refreshTokenSchema,
  registerSchema,
  resetPasswordSchema,
} from '../schemas/auth.schema.js';

const router = Router();

router.post('/login', authRateLimiter, validateBody(loginSchema), authController.login);
router.post(
  '/google-firebase',
  authRateLimiter,
  validateBody(firebaseGoogleLoginSchema),
  authController.firebaseGoogleLogin
);
router.post('/register', authRateLimiter, validateBody(registerSchema), authController.register);
router.post('/forgot-password', authRateLimiter, validateBody(passwordRecoverySchema), authController.passwordRecovery);
router.post('/reset-password', authenticateUser, validateBody(resetPasswordSchema), authController.resetPassword);
router.post('/resend-verification', authRateLimiter, validateBody(passwordRecoverySchema), authController.resendVerification);
router.get('/me', authenticateUser, authController.me);
router.post('/logout', authenticateUser, authController.logout);
router.post('/refresh', authRateLimiter, validateBody(refreshTokenSchema), authController.refresh);
router.post(
  '/password-recovery',
  authRateLimiter,
  validateBody(passwordRecoverySchema),
  authController.passwordRecovery
);

export default router;
