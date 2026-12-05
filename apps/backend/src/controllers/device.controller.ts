import type { Request, Response } from 'express';
import { deviceService } from '../services/device.service.js';
import { ownershipService } from '../services/ownership.service.js';
import { targetProfileService } from '../services/target-profile.service.js';
import { deviceReconciliationService } from '../modules/device-cloud/services/device-reconciliation.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const deviceController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const devices = await deviceService.listDevices(req.auth!, {
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      room_id: typeof req.query.room_id === 'string' ? req.query.room_id : undefined,
      group_id: typeof req.query.group_id === 'string' ? req.query.group_id : undefined,
      connection_status:
        typeof req.query.connection_status === 'string' ? req.query.connection_status : undefined,
      provisioning_status:
        typeof req.query.provisioning_status === 'string' ? req.query.provisioning_status : undefined,
      sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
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

  getDetail: asyncHandler(async (req: Request, res: Response) => {
    const detail = await deviceService.getDeviceDetail(req.auth!, req.params.deviceId);
    sendSuccess(res, detail, 'Device detail bundle retrieved.');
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

  refreshStatus: asyncHandler(async (req: Request, res: Response) => {
    const result = await deviceService.refreshDeviceStatus(req.auth!, req.params.deviceId);
    sendSuccess(res, result, 'Device status check processed.');
  }),

  listCommands: asyncHandler(async (req: Request, res: Response) => {
    const commands = await deviceService.listDeviceCommands(req.auth!, req.params.deviceId);
    sendSuccess(res, commands, 'Device commands retrieved.');
  }),

  cancelCommand: asyncHandler(async (req: Request, res: Response) => {
    const result = await deviceService.cancelDeviceCommand(
      req.auth!,
      req.params.deviceId,
      req.params.commandId
    );
    sendSuccess(res, result, 'Device command cancelled.');
  }),

  listActivity: asyncHandler(async (req: Request, res: Response) => {
    const activity = await deviceService.listDeviceActivity(req.auth!, req.params.deviceId);
    sendSuccess(res, activity, 'Device activity timeline retrieved.');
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

  listTargetProfiles: asyncHandler(async (req: Request, res: Response) => {
    const includeArchived = req.query.includeArchived === 'true';
    const profiles = await targetProfileService.listProfiles(
      req.auth!,
      req.params.deviceId,
      includeArchived
    );
    sendSuccess(res, profiles, 'Target device profiles retrieved.');
  }),

  createTargetProfile: asyncHandler(async (req: Request, res: Response) => {
    const profile = await targetProfileService.createProfile(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, profile, 'Target device profile saved.', 201);
  }),

  updateTargetProfile: asyncHandler(async (req: Request, res: Response) => {
    const profile = await targetProfileService.updateProfile(
      req.auth!,
      req.params.deviceId,
      req.params.profileId,
      req.body
    );
    sendSuccess(res, profile, 'Target device profile updated.');
  }),

  activateTargetProfile: asyncHandler(async (req: Request, res: Response) => {
    const outcome = await targetProfileService.activateProfile(
      req.auth!,
      req.params.deviceId,
      req.params.profileId,
      req.body ?? {}
    );
    sendSuccess(
      res,
      outcome,
      outcome.message,
      outcome.status === 'AWAITING_STOP_CONFIRMATION' ? 202 : 200
    );
  }),

  archiveTargetProfile: asyncHandler(async (req: Request, res: Response) => {
    const result = await targetProfileService.archiveProfile(
      req.auth!,
      req.params.deviceId,
      req.params.profileId
    );
    sendSuccess(res, result, 'Target device profile archived.');
  }),
};
