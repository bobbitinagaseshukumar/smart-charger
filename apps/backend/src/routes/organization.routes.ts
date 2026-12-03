import { Router, type Request, type Response } from 'express';
import { authenticateUser } from '../middleware/authenticate.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { deviceOrganizationService } from '../services/device-organization.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  bulkAssignRoomSchema,
  createGroupSchema,
  createRoomSchema,
  groupIdParamSchema,
  roomIdParamSchema,
  updateGroupSchema,
  updateRoomSchema,
} from '../schemas/device.schema.js';

export const roomsRouter = Router();
roomsRouter.use(authenticateUser);

roomsRouter.get(
  '/',
  asyncHandler(async (req: Request, res: Response) => {
    const rooms = await deviceOrganizationService.listRooms(req.auth!);
    sendSuccess(res, rooms, 'Device rooms retrieved.');
  })
);
roomsRouter.post(
  '/',
  validateBody(createRoomSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const room = await deviceOrganizationService.createRoom(req.auth!, req.body);
    sendSuccess(res, room, 'Room created.', 201);
  })
);
roomsRouter.patch(
  '/:roomId',
  validateParams(roomIdParamSchema),
  validateBody(updateRoomSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const room = await deviceOrganizationService.updateRoom(req.auth!, req.params.roomId, req.body);
    sendSuccess(res, room, 'Room updated.');
  })
);
roomsRouter.delete(
  '/:roomId',
  validateParams(roomIdParamSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await deviceOrganizationService.deleteRoom(req.auth!, req.params.roomId);
    sendSuccess(res, result, 'Empty room deleted.');
  })
);
roomsRouter.post(
  '/assign-bulk',
  validateBody(bulkAssignRoomSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await deviceOrganizationService.bulkAssignRoom(req.auth!, req.body);
    sendSuccess(res, result, 'Devices assigned to room.');
  })
);

export const deviceGroupsRouter = Router();
deviceGroupsRouter.use(authenticateUser);

deviceGroupsRouter.get(
  '/',
  asyncHandler(async (req: Request, res: Response) => {
    const groups = await deviceOrganizationService.listGroups(req.auth!);
    sendSuccess(res, groups, 'Device groups retrieved.');
  })
);
deviceGroupsRouter.post(
  '/',
  validateBody(createGroupSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const group = await deviceOrganizationService.createGroup(req.auth!, req.body);
    sendSuccess(res, group, 'Device group created.', 201);
  })
);
deviceGroupsRouter.patch(
  '/:groupId',
  validateParams(groupIdParamSchema),
  validateBody(updateGroupSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const group = await deviceOrganizationService.updateGroup(req.auth!, req.params.groupId, req.body);
    sendSuccess(res, group, 'Device group updated.');
  })
);
deviceGroupsRouter.delete(
  '/:groupId',
  validateParams(groupIdParamSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await deviceOrganizationService.deleteGroup(req.auth!, req.params.groupId);
    sendSuccess(res, result, 'Device group deleted.');
  })
);
