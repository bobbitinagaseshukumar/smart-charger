import { ApiError } from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';
import type { AuthenticatedUserContext } from '../types/express.js';

export const historyService = {
  async getCombinedHistory(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ) {
    const { page, limit, from, to } = parsePagination(query);
    const fromIso = typeof query.from === 'string' ? query.from : undefined;
    const toIso = typeof query.to === 'string' ? query.to : undefined;

    let sessionQuery = auth.supabase
      .from('charging_sessions')
      .select('*', { count: 'exact' })
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .order('started_at', { ascending: false })
      .range(from, to);

    if (fromIso) sessionQuery = sessionQuery.gte('started_at', fromIso);
    if (toIso) sessionQuery = sessionQuery.lte('started_at', toIso);

    const { data: sessions, count, error } = await sessionQuery;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch charging history.');
    }

    return {
      items: sessions ?? [],
      page,
      limit,
      total: count ?? null,
    };
  },

  async getSessions(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ) {
    return this.getCombinedHistory(auth, deviceId, query);
  },

  async getEvents(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ) {
    const { page, limit, from, to } = parsePagination(query);
    const fromIso = typeof query.from === 'string' ? query.from : undefined;
    const toIso = typeof query.to === 'string' ? query.to : undefined;

    let eventsQuery = auth.supabase
      .from('device_events')
      .select('*', { count: 'exact' })
      .eq('device_id', deviceId)
      .order('occurred_at', { ascending: false })
      .range(from, to);

    if (fromIso) eventsQuery = eventsQuery.gte('occurred_at', fromIso);
    if (toIso) eventsQuery = eventsQuery.lte('occurred_at', toIso);

    const { data, count, error } = await eventsQuery;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch device events.');
    }

    return {
      items: data ?? [],
      page,
      limit,
      total: count ?? null,
    };
  },
};
