import { Router } from 'express';
import { z } from 'zod';
import { authRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { helpService } from '../modules/help/services/help.service.js';

const feedbackSchema = z.object({
  helpful: z.boolean(),
  comment: z.string().trim().max(500).optional(),
});

const router = Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const data = await helpService.searchHelp({
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
    });
    sendSuccess(res, data, 'Help Center content retrieved.');
  })
);

router.get(
  '/articles/:slug',
  asyncHandler(async (req, res) => {
    const data = await helpService.getArticleBySlug(req.params.slug);
    sendSuccess(res, data, 'Help article retrieved.');
  })
);

router.post(
  '/articles/:slug/feedback',
  authRateLimiter,
  validateBody(feedbackSchema),
  asyncHandler(async (req, res) => {
    const data = await helpService.recordArticleFeedback(req.params.slug, req.auth?.userId ?? null, req.body);
    sendSuccess(res, data, 'Thank you for your feedback.', 201);
  })
);

export default router;
