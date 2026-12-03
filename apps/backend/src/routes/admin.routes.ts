import { Router } from 'express';
import { authenticateUser } from '../middleware/authenticate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { notificationService } from '../services/notification.service.js';

const router = Router();
router.use(authenticateUser);

router.get(
  '/email-monitoring',
  asyncHandler(async (req, res) => {
    const data = await notificationService.getAdminEmailMonitoring(req.auth!, req.query);
    sendSuccess(res, data, 'Admin email monitoring metrics retrieved.');
  })
);

router.post(
  '/email-monitoring/retry',
  asyncHandler(async (req, res) => {
    const data = await notificationService.retryFailedEmails(req.auth!);
    sendSuccess(res, data, 'Pending failed email delivery retries processed.');
  })
);

export default router;
