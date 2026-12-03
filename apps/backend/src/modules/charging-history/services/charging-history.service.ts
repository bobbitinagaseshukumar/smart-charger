import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';

/**
 * Queries authorized charging sessions with device/date/mode/status/reason filtering,
 * pagination, sorting, and session-level fault correlation.
 */
export const chargingHistoryService = {
  async listDeviceSessions(
    auth: AuthenticatedUserContext,
    deviceId: string | undefined,
    query: Record<string, unknown>
  ) {
    const { page, limit, from, to } = parsePagination(query);
    const sortOrder = query.sort === 'asc' ? true : false;

    let q = auth.supabase
      .from('charging_sessions')
      .select('*', { count: 'exact' })
      .eq('owner_id', auth.userId)
      .order('started_at', { ascending: sortOrder })
      .range(from, to);

    if (deviceId) q = q.eq('device_id', deviceId);
    if (typeof query.from === 'string' && query.from) q = q.gte('started_at', query.from);
    if (typeof query.to === 'string' && query.to) q = q.lte('started_at', query.to);
    if (typeof query.mode === 'string' && query.mode) q = q.eq('trigger_mode', query.mode);
    if (typeof query.status === 'string' && query.status) q = q.eq('session_status', query.status);
    if (typeof query.stopReason === 'string' && query.stopReason) q = q.eq('stop_reason', query.stopReason);

    const { data, count, error } = await q;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to retrieve charging sessions.');
    }

    return {
      items: data ?? [],
      page,
      limit,
      total: count ?? null,
    };
  },

  async getSessionDetail(auth: AuthenticatedUserContext, deviceId: string, sessionId: string) {
    const { data: session, error } = await auth.supabase
      .from('charging_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load charging session details.');
    }
    if (!session) {
      throw new ApiError(404, 'SESSION_NOT_FOUND', 'Charging session not found.');
    }

    let faultsQuery = auth.supabase
      .from('device_faults')
      .select('*')
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .gte('detected_at', session.started_at)
      .order('detected_at', { ascending: true });

    if (session.stopped_at) {
      faultsQuery = faultsQuery.lte('detected_at', session.stopped_at);
    }

    const { data: faults } = await faultsQuery;
    return {
      session,
      faults: faults ?? [],
    };
  },
};
