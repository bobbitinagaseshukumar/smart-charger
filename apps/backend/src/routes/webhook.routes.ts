import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import {
  brevoWebhookService,
  type BrevoWebhookPayload,
} from '../modules/notifications/services/brevo-webhook.service.js';

const router = Router();

/**
 * Authenticated Brevo delivery tracking webhook endpoint.
 * Prevents duplicate webhook processing via provider_event_id deduplication.
 */
router.post(
  '/brevo',
  asyncHandler(async (req, res) => {
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    if (!brevoWebhookService.verifyAuthenticity(req.headers, queryToken)) {
      throw new ApiError(401, 'INVALID_WEBHOOK_TOKEN', 'Brevo webhook authentication failed.');
    }

    const events = Array.isArray(req.body)
      ? (req.body as BrevoWebhookPayload[])
      : [req.body as BrevoWebhookPayload];

    const results = [];
    for (const evt of events) {
      if (evt && typeof evt === 'object') {
        results.push(await brevoWebhookService.processEvent(evt));
      }
    }

    sendSuccess(res, { processedCount: results.length, results }, 'Brevo webhook event(s) processed.');
  })
);

export default router;
