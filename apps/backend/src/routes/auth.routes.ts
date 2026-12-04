import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { authRateLimiter, otpRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import {
  changePasswordSchema,
  completePasswordResetSchema,
  firebaseGoogleLoginSchema,
  loginSchema,
  passwordRecoverySchema,
  refreshTokenSchema,
  registerSchema,
  requestPasswordOtpSchema,
  resendLoginOtpSchema,
  resendPasswordOtpSchema,
  resendRegistrationOtpSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  verifyLoginOtpSchema,
  verifyPasswordOtpSchema,
  verifyRegistrationOtpSchema,
} from '../schemas/auth.schema.js';

const router = Router();

router.post('/login', authRateLimiter, validateBody(loginSchema), authController.login);
router.post(
  '/google-firebase',
  authRateLimiter,
  validateBody(firebaseGoogleLoginSchema),
  authController.firebaseGoogleLogin
);
router.post(
  '/login/verify-otp',
  otpRateLimiter,
  validateBody(verifyLoginOtpSchema),
  authController.verifyLoginOtp
);
router.post(
  '/login/resend-otp',
  otpRateLimiter,
  validateBody(resendLoginOtpSchema),
  authController.resendLoginOtp
);
router.post('/register', otpRateLimiter, validateBody(registerSchema), authController.register);
router.post(
  '/register/verify-otp',
  otpRateLimiter,
  validateBody(verifyRegistrationOtpSchema),
  authController.verifyRegistrationOtp
);
router.post(
  '/register/resend-otp',
  otpRateLimiter,
  validateBody(resendRegistrationOtpSchema),
  authController.resendRegistrationOtp
);
router.post('/forgot-password', otpRateLimiter, validateBody(passwordRecoverySchema), authController.passwordRecovery);
router.post('/reset-password', authenticateUser, validateBody(resetPasswordSchema), authController.resetPassword);
router.post('/resend-verification', otpRateLimiter, validateBody(resendVerificationSchema), authController.resendVerification);
router.get('/me', authenticateUser, authController.me);
router.post('/logout', authenticateUser, authController.logout);
router.post('/refresh', authRateLimiter, validateBody(refreshTokenSchema), authController.refresh);
router.post(
  '/password-recovery',
  authRateLimiter,
  validateBody(passwordRecoverySchema),
  authController.passwordRecovery
);
router.post(
  '/password-reset/request-otp',
  otpRateLimiter,
  validateBody(requestPasswordOtpSchema),
  authController.requestPasswordOtp
);
router.post(
  '/password-reset/resend-otp',
  otpRateLimiter,
  validateBody(resendPasswordOtpSchema),
  authController.resendPasswordOtp
);
router.post(
  '/password-reset/verify-otp',
  otpRateLimiter,
  validateBody(verifyPasswordOtpSchema),
  authController.verifyPasswordOtp
);
router.post(
  '/password-reset/complete',
  otpRateLimiter,
  validateBody(completePasswordResetSchema),
  authController.completePasswordReset
);
router.post(
  '/change-password',
  authenticateUser,
  authRateLimiter,
  validateBody(changePasswordSchema),
  authController.changePassword
);

export default router;
