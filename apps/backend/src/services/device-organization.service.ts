import { createSupabaseAdminClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../types/express.js';

function mapRoomDto(row: Record<string, unknown>, deviceCount = 0) {
  return {
    id: String(row.id),
    name: String(row.name),
    icon: String(row.icon ?? 'home'),
    sortOrder: Number(row.sort_order ?? 0),
    deviceCount,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export const deviceOrganizationService = {
  async listRooms(auth: AuthenticatedUserContext) {
    const [{ data: rooms, error }, { data: devices }] = await Promise.all([
      auth.supabase
        .from('device_rooms')
        .select('id, name, icon, sort_order, created_at, updated_at')
        .eq('owner_id', auth.userId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      auth.supabase
        .from('devices')
        .select('id, room_id')
        .eq('owner_id', auth.userId)
        .is('deleted_at', null),
    ]);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch device rooms.');
    }

    const counts = new Map<string, number>();
    for (const d of devices ?? []) {
      const rid = d.room_id as string | null;
      if (rid) counts.set(rid, (counts.get(rid) ?? 0) + 1);
    }

    return (rooms ?? []).map((r) => mapRoomDto(r as Record<string, unknown>, counts.get(String(r.id)) ?? 0));
  },

  async createRoom(auth: AuthenticatedUserContext, input: { name: string; icon?: string }) {
    const { data, error } = await auth.supabase
      .from('device_rooms')
      .insert({
        owner_id: auth.userId,
        name: input.name.trim(),
        icon: input.icon?.trim() || 'home',
      })
      .select('id, name, icon, sort_order, created_at, updated_at')
      .single();

    if (error || !data) {
      if (error?.code === '23505') {
        throw new ApiError(409, 'ROOM_ALREADY_EXISTS', 'A room with this name already exists.');
      }
      throw new ApiError(400, 'ROOM_CREATE_FAILED', 'Unable to create room.');
    }

    return mapRoomDto(data as Record<string, unknown>, 0);
  },

  async updateRoom(
    auth: AuthenticatedUserContext,
    roomId: string,
    input: { name?: string; icon?: string }
  ) {
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.icon !== undefined) patch.icon = input.icon.trim();

    const { data, error } = await auth.supabase
      .from('device_rooms')
      .update(patch)
      .eq('id', roomId)
      .eq('owner_id', auth.userId)
      .select('id, name, icon, sort_order, created_at, updated_at')
      .maybeSingle();

    if (error) {
      if (error.code === '23505') {
        throw new ApiError(409, 'ROOM_ALREADY_EXISTS', 'Another room already uses that name.');
      }
      throw new ApiError(400, 'ROOM_UPDATE_FAILED', 'Unable to rename room.');
    }
    if (!data) {
      throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');
    }

    const { count } = await auth.supabase
      .from('devices')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', auth.userId)
      .eq('room_id', roomId)
      .is('deleted_at', null);

    return mapRoomDto(data as Record<string, unknown>, count ?? 0);
  },

  async deleteRoom(auth: AuthenticatedUserContext, roomId: string) {
    const { data: room } = await auth.supabase
      .from('device_rooms')
      .select('id, name')
      .eq('id', roomId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!room) {
      throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');
    }

    const { count } = await auth.supabase
      .from('devices')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', auth.userId)
      .eq('room_id', roomId)
      .is('deleted_at', null);

    if ((count ?? 0) > 0) {
      throw new ApiError(
        409,
        'ROOM_NOT_EMPTY',
        'Move devices out of this room before deleting it.'
      );
    }

    const { error } = await auth.supabase
      .from('device_rooms')
      .delete()
      .eq('id', roomId)
      .eq('owner_id', auth.userId);

    if (error) {
      throw new ApiError(500, 'ROOM_DELETE_FAILED', 'Unable to delete room.');
    }

    return { deleted: true, roomId };
  },

  async bulkAssignRoom(
    auth: AuthenticatedUserContext,
    input: { deviceIds: string[]; roomId: string | null }
  ) {
    if (input.roomId !== null) {
      const { data: room } = await auth.supabase
        .from('device_rooms')
        .select('id')
        .eq('id', input.roomId)
        .eq('owner_id', auth.userId)
        .maybeSingle();
      if (!room) {
        throw new ApiError(404, 'ROOM_NOT_FOUND', 'Target room was not found.');
      }
    }

    const { data: ownedDevices, error: ownErr } = await auth.supabase
      .from('devices')
      .select('id')
      .eq('owner_id', auth.userId)
      .in('id', input.deviceIds)
      .is('deleted_at', null);

    if (ownErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to verify selected devices.');
    }
    if ((ownedDevices?.length ?? 0) !== new Set(input.deviceIds).size) {
      throw new ApiError(403, 'FORBIDDEN', 'One or more selected devices do not belong to your account.');
    }

    const { data: updated, error } = await auth.supabase
      .from('devices')
      .update({ room_id: input.roomId })
      .eq('owner_id', auth.userId)
      .in('id', input.deviceIds)
      .is('deleted_at', null)
      .select('id');

    if (error) {
      throw new ApiError(500, 'BULK_ASSIGN_FAILED', 'Unable to update device room assignments.');
    }

    const admin = createSupabaseAdminClient();
    const nowIso = new Date().toISOString();
    if (updated?.length) {
      await admin.from('device_events').insert(
        updated.map((d) => ({
          device_id: d.id,
          event_type: 'ROOM_CHANGED',
          event_payload: { roomId: input.roomId, bulk: true },
          event_source: 'user_action',
          occurred_at: nowIso,
        }))
      );
    }

    return { updatedCount: updated?.length ?? 0 };
  },

  async listGroups(auth: AuthenticatedUserContext) {
    const [{ data: groups, error }, { data: memberships }] = await Promise.all([
      auth.supabase
        .from('device_groups')
        .select('id, name, description, created_at, updated_at')
        .eq('owner_id', auth.userId)
        .order('created_at', { ascending: true }),
      auth.supabase
        .from('device_group_memberships')
        .select('group_id, device_id')
        .eq('owner_id', auth.userId),
    ]);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch device groups.');
    }

    const map = new Map<string, string[]>();
    for (const m of memberships ?? []) {
      const gid = String(m.group_id);
      const list = map.get(gid) ?? [];
      list.push(String(m.device_id));
      map.set(gid, list);
    }

    return (groups ?? []).map((g) => {
      const deviceIds = map.get(String(g.id)) ?? [];
      return {
        id: String(g.id),
        name: String(g.name),
        description: (g.description as string | null) ?? null,
        deviceIds,
        deviceCount: deviceIds.length,
        createdAt: String(g.created_at),
        updatedAt: String(g.updated_at),
      };
    });
  },

  async createGroup(
    auth: AuthenticatedUserContext,
    input: { name: string; description?: string | null; deviceIds?: string[] }
  ) {
    const { data: created, error } = await auth.supabase
      .from('device_groups')
      .insert({
        owner_id: auth.userId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
      })
      .select('id, name, description, created_at, updated_at')
      .single();

    if (error || !created) {
      if (error?.code === '23505') {
        throw new ApiError(409, 'GROUP_ALREADY_EXISTS', 'A device group with this name already exists.');
      }
      throw new ApiError(400, 'GROUP_CREATE_FAILED', 'Unable to create device group.');
    }

    const uniqueDeviceIds = Array.from(new Set(input.deviceIds ?? []));
    if (uniqueDeviceIds.length > 0) {
      const { data: owned } = await auth.supabase
        .from('devices')
        .select('id')
        .eq('owner_id', auth.userId)
        .in('id', uniqueDeviceIds)
        .is('deleted_at', null);

      const validIds = (owned ?? []).map((d) => String(d.id));
      if (validIds.length > 0) {
        await auth.supabase.from('device_group_memberships').insert(
          validIds.map((deviceId) => ({
            group_id: created.id,
            device_id: deviceId,
            owner_id: auth.userId,
          }))
        );
      }
    }

    const all = await this.listGroups(auth);
    return all.find((g) => g.id === created.id)!;
  },

  async updateGroup(
    auth: AuthenticatedUserContext,
    groupId: string,
    input: { name?: string; description?: string | null; deviceIds?: string[] }
  ) {
    const { data: existing } = await auth.supabase
      .from('device_groups')
      .select('id')
      .eq('id', groupId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!existing) {
      throw new ApiError(404, 'GROUP_NOT_FOUND', 'Device group not found.');
    }

    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.description !== undefined) patch.description = input.description?.trim() || null;

    if (Object.keys(patch).length > 0) {
      const { error } = await auth.supabase
        .from('device_groups')
        .update(patch)
        .eq('id', groupId)
        .eq('owner_id', auth.userId);
      if (error) {
        if (error.code === '23505') {
          throw new ApiError(409, 'GROUP_ALREADY_EXISTS', 'Another group already uses that name.');
        }
        throw new ApiError(400, 'GROUP_UPDATE_FAILED', 'Unable to update device group.');
      }
    }

    if (input.deviceIds !== undefined) {
      const uniqueIds = Array.from(new Set(input.deviceIds));
      if (uniqueIds.length > 0) {
        const { data: owned } = await auth.supabase
          .from('devices')
          .select('id')
          .eq('owner_id', auth.userId)
          .in('id', uniqueIds)
          .is('deleted_at', null);
        if ((owned?.length ?? 0) !== uniqueIds.length) {
          throw new ApiError(403, 'FORBIDDEN', 'Cannot add unowned devices to a group.');
        }
      }

      await auth.supabase
        .from('device_group_memberships')
        .delete()
        .eq('group_id', groupId)
        .eq('owner_id', auth.userId);

      if (uniqueIds.length > 0) {
        await auth.supabase.from('device_group_memberships').insert(
          uniqueIds.map((deviceId) => ({
            group_id: groupId,
            device_id: deviceId,
            owner_id: auth.userId,
          }))
        );
      }
    }

    const all = await this.listGroups(auth);
    return all.find((g) => g.id === groupId)!;
  },

  async deleteGroup(auth: AuthenticatedUserContext, groupId: string) {
    const { data, error } = await auth.supabase
      .from('device_groups')
      .delete()
      .eq('id', groupId)
      .eq('owner_id', auth.userId)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'GROUP_DELETE_FAILED', 'Unable to delete group.');
    }
    if (!data) {
      throw new ApiError(404, 'GROUP_NOT_FOUND', 'Device group not found.');
    }
    return { deleted: true, groupId };
  },
};
