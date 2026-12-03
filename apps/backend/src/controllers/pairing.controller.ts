import type { Request, Response } from 'express';
import { pairingService } from '../services/pairing.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const pairingController = {
  validateQr: asyncHandler(async (req: Request, res: Response) => {
    const parsed = pairingService.validateQr(req.body.raw_qr_payload);
    sendSuccess(res, parsed, 'QR payload validated.');
  }),

  createSession: asyncHandler(async (req: Request, res: Response) => {
    const data = await pairingService.createSession(req.auth!, req.body);
    sendSuccess(res, data, 'Pairing session initiated.', 201);
  }),

  getSession: asyncHandler(async (req: Request, res: Response) => {
    const data = await pairingService.getSession(req.auth!, req.params.sessionId);
    sendSuccess(res, data, 'Pairing session retrieved.');
  }),

  verifyBle: asyncHandler(async (req: Request, res: Response) => {
    const data = await pairingService.verifyBleSession(
      req.auth!,
      req.params.sessionId,
      req.body.device_proof
    );
    sendSuccess(res, data, 'Bluetooth challenge-response verified.');
  }),

  reportWifiStatus: asyncHandler(async (req: Request, res: Response) => {
    const data = await pairingService.reportWifiProvisioningStatus(
      req.auth!,
      req.params.sessionId,
      req.body
    );
    sendSuccess(res, data, data.userMessage);
  }),

  completeSession: asyncHandler(async (req: Request, res: Response) => {
    const data = await pairingService.completeSession(req.auth!, req.params.sessionId, req.body);
    sendSuccess(res, data, 'Device pairing completed.');
  }),

  cancelSession: asyncHandler(async (req: Request, res: Response) => {
    const data = await pairingService.cancelSession(req.auth!, req.params.sessionId);
    sendSuccess(res, data, 'Pairing session cancelled.');
  }),
};
