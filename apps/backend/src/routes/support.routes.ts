import { Router } from 'express';
import { z } from 'zod';
import { authenticateUser } from '../middleware/authenticate.js';
import { authRateLimiter, sensitiveAccountRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { supportService } from '../modules/support/services/support.service.js';

const supportCategoryEnum = z.enum([
  'general',
  'account',
  'login_otp',
  'pairing',
  'bluetooth',
  'wifi',
  'charging',
  'automation',
  'hardware',
  'safety_fault',
  'bug_report',
  'feature_request',
  'connectivity',
  'firmware',
  'billing',
]);

const publicTicketSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(180),
  subject: z.string().trim().min(3).max(200).optional(),
  category: supportCategoryEnum.optional(),
  message: z.string().trim().min(5).max(4000),
});

const userTicketSchema = z.object({
  subject: z.string().trim().min(3).max(200),
  category: supportCategoryEnum.optional(),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional(),
  deviceId: z.string().uuid().nullable().optional(),
  sessionId: z.string().uuid().nullable().optional(),
  message: z.string().trim().min(5).max(4000),
  diagnosticReport: z.record(z.unknown()).nullable().optional(),
});

const replySchema = z.object({
  message: z.string().trim().min(1).max(4000),
});

const attachmentUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(['image/png', 'image/jpeg', 'application/pdf', 'application/json', 'text/plain']),
  contentBase64: z.string().min(4).max(7_500_000),
  messageId: z.string().uuid().nullable().optional(),
});

const feedbackSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
  resolutionConfirmed: z.boolean().optional(),
});

const reopenSchema = z.object({
  reason: z.string().trim().min(3).max(400),
});

const ticketParamSchema = z.object({ ticketId: z.string().uuid() });
const deviceIdParamSchema = z.object({ deviceId: z.string().uuid() });
const attachmentParamSchema = z.object({
  ticketId: z.string().uuid(),
  attachmentId: z.string().uuid(),
});

const router = Router();

router.post(
  '/tickets/public',
  authRateLimiter,
  validateBody(publicTicketSchema),
  asyncHandler(async (req, res) => {
    const ticket = await supportService.createPublicTicket(req.body);
    sendSuccess(res, ticket, `Support request ${ticket.ticketNumber} submitted.`, 201);
  })
);

router.use(authenticateUser);

router.get(
  '/diagnostics/:deviceId',
  validateParams(deviceIdParamSchema),
  asyncHandler(async (req, res) => {
    const report = await supportService.getDeviceDiagnostics(req.auth!, req.params.deviceId);
    sendSuccess(res, report, 'Redacted device diagnostics generated.');
  })
);

router.get(
  '/tickets',
  asyncHandler(async (req, res) => {
    const items = await supportService.listUserTickets(req.auth!, req.query);
    sendSuccess(res, items, 'Support tickets retrieved.');
  })
);

router.post(
  '/tickets',
  sensitiveAccountRateLimiter,
  validateBody(userTicketSchema),
  asyncHandler(async (req, res) => {
    const ticket = await supportService.createUserTicket(req.auth!, req.body);
    sendSuccess(res, ticket, `Support ticket ${ticket.ticketNumber} created.`, 201);
  })
);

router.get(
  '/tickets/:ticketId',
  validateParams(ticketParamSchema),
  asyncHandler(async (req, res) => {
    const detail = await supportService.getUserTicketDetail(req.auth!, req.params.ticketId);
    sendSuccess(res, detail, 'Support ticket detail retrieved.');
  })
);

router.post(
  '/tickets/:ticketId/messages',
  sensitiveAccountRateLimiter,
  validateParams(ticketParamSchema),
  validateBody(replySchema),
  asyncHandler(async (req, res) => {
    const created = await supportService.addUserReply(req.auth!, req.params.ticketId, req.body.message);
    sendSuccess(res, created, 'Reply posted to support ticket.', 201);
  })
);

router.post(
  '/tickets/:ticketId/attachments',
  sensitiveAccountRateLimiter,
  validateParams(ticketParamSchema),
  validateBody(attachmentUploadSchema),
  asyncHandler(async (req, res) => {
    const att = await supportService.uploadAttachment(req.auth!, req.params.ticketId, req.body);
    sendSuccess(res, att, 'Attachment uploaded privately.', 201);
  })
);

router.get(
  '/tickets/:ticketId/attachments/:attachmentId/url',
  validateParams(attachmentParamSchema),
  asyncHandler(async (req, res) => {
    const data = await supportService.getAttachmentSignedUrl(
      { userId: req.auth!.userId, isAdmin: false },
      req.params.ticketId,
      req.params.attachmentId
    );
    sendSuccess(res, data, 'Signed attachment download URL issued.');
  })
);

router.post(
  '/tickets/:ticketId/feedback',
  validateParams(ticketParamSchema),
  validateBody(feedbackSchema),
  asyncHandler(async (req, res) => {
    const updated = await supportService.submitFeedback(req.auth!, req.params.ticketId, req.body);
    sendSuccess(res, updated, 'Thank you for rating your support experience.');
  })
);

router.post(
  '/tickets/:ticketId/reopen',
  validateParams(ticketParamSchema),
  validateBody(reopenSchema),
  asyncHandler(async (req, res) => {
    const updated = await supportService.reopenTicket(req.auth!, req.params.ticketId, req.body.reason);
    sendSuccess(res, updated, 'Support ticket reopened.');
  })
);

export default router;
