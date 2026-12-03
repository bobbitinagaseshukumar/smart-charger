import type { Request, Response } from 'express';
import { deviceService } from '../services/device.service.js';
import { ownershipService } from '../services/ownership.service.js';
import { deviceReconciliationService } from '../modules/device-cloud/services/device-reconciliation.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const deviceController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const devices = await deviceService.listDevices(req.auth!, {
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      connection_status:
        typeof req.query.connection_status === 'string' ? req.query.connection_status : undefined,
      provisioning_status:
        typeof req.query.provisioning_status === 'string' ? req.query.provisioning_status : undefined,
    });
    sendSuccess(res, devices, 'Devices retrieved.');
  }),

  register: asyncHandler(async (req: Request, res: Response) => {
    const device = await deviceService.registerDevice(req.auth!, req.body);
    sendSuccess(res, device, 'Device registered.', 201);
  }),

  getOne: asyncHandler(async (req: Request, res: Response) => {
    const device = await deviceService.getDeviceById(req.auth!, req.params.deviceId);
    sendSuccess(res, device, 'Device retrieved.');
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const device = await deviceService.updateDevice(req.auth!, req.params.deviceId, req.body);
    sendSuccess(res, device, 'Device updated.');
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const result = await deviceService.deleteDevice(req.auth!, req.params.deviceId);
    sendSuccess(res, result, 'Device removed from account.');
  }),

  status: asyncHandler(async (req: Request, res: Response) => {
    const status = await deviceService.getDeviceStatus(req.auth!, req.params.deviceId);
    sendSuccess(res, status, 'Device status retrieved.');
  }),

  pairingHistory: asyncHandler(async (req: Request, res: Response) => {
    const history = await ownershipService.getPairingHistory(req.auth!, req.params.deviceId);
    sendSuccess(res, history, 'Device pairing and ownership history retrieved.');
  }),

  transferOwnership: asyncHandler(async (req: Request, res: Response) => {
    const result = await ownershipService.transferOwnership(req.auth!, req.params.deviceId, req.body);
    sendSuccess(res, result, 'Device ownership transferred.');
  }),

  revokeAccess: asyncHandler(async (req: Request, res: Response) => {
    const result = await ownershipService.revokeDeviceAccess(req.auth!, req.params.deviceId);
    sendSuccess(res, result, 'Device access revoked.');
  }),

  rotateCredentials: asyncHandler(async (req: Request, res: Response) => {
    const result = await ownershipService.rotateDeviceCredentials(req.auth!, req.params.deviceId);
    sendSuccess(res, result, 'Device credentials rotated.');
  }),

  reconcileCloud: asyncHandler(async (req: Request, res: Response) => {
    const device = await deviceService.getDeviceById(req.auth!, req.params.deviceId);
    const result = await deviceReconciliationService.reconcileOnReconnect({
      deviceId: device.id,
      deviceIdentifier: device.device_identifier,
    });
    sendSuccess(res, result, 'Device cloud reconciliation executed.');
  }),
};
