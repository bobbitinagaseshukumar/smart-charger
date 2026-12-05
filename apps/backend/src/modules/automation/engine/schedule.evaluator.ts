import type { ScheduleDefinition } from '../domain/automation.types.js';
import { validateIanaTimezone } from '../domain/automation.validation.js';

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export interface ZonedWallClock {
  dateIso: string; // YYYY-MM-DD
  weekday: number; // 0..6
  minutesSinceMidnight: number;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimeFormatter(timeZone: string): Intl.DateTimeFormat {
  let dtf = dtfCache.get(timeZone);
  if (!dtf) {
    validateIanaTimezone(timeZone);
    dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    dtfCache.set(timeZone, dtf);
  }
  return dtf;
}

export function getZonedWallClock(timestampMs: number, timeZone: string): ZonedWallClock {
  const dtf = getDateTimeFormatter(timeZone);

  const parts = dtf.formatToParts(new Date(timestampMs));
  const lookup: Record<string, string> = {};
  for (const p of parts) {
    lookup[p.type] = p.value;
  }

  const rawHour = Number(lookup.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(lookup.minute);
  const dateIso = `${lookup.year}-${lookup.month}-${lookup.day}`;
  const weekday = WEEKDAY_MAP[lookup.weekday] ?? 0;

  return {
    dateIso,
    weekday,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  return h * 60 + m;
}

function shiftCalendarDate(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split('-').map((v) => parseInt(v, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export interface ScheduleEvaluationOutput {
  isActive: boolean;
  activeSchedule: ScheduleDefinition | null;
  windowKey: string | null;
  reason: string;
}

function expandWeekdaySegments(
  schedule: ScheduleDefinition
): Array<{ key: string; startMin: number; endMin: number }> {
  const startMin = parseMinutes(schedule.startTime);
  const endMin = parseMinutes(schedule.endTime);
  if (startMin === endMin) return [];

  const keys =
    schedule.isOneTime && schedule.scheduledDate
      ? [schedule.scheduledDate]
      : schedule.repeatDays.map((d) => `d:${d}`);

  const segments: Array<{ key: string; startMin: number; endMin: number }> = [];
  for (const key of keys) {
    if (startMin < endMin) {
      segments.push({ key, startMin, endMin });
    } else {
      segments.push({ key, startMin, endMin: 1440 });
      const nextKey =
        key.startsWith('d:')
          ? `d:${(Number(key.slice(2)) + 1) % 7}`
          : shiftCalendarDate(key, 1);
      segments.push({ key: nextKey, startMin: 0, endMin });
    }
  }
  return segments;
}

export function detectScheduleConflicts(
  schedules: ScheduleDefinition[]
): Record<string, string[]> {
  const conflicts: Record<string, string[]> = {};
  const enabled = schedules.filter((s) => s.enabled);
  const segMap = new Map<string, Array<{ key: string; startMin: number; endMin: number }>>();
  for (const s of enabled) {
    conflicts[s.id] = [];
    segMap.set(s.id, expandWeekdaySegments(s));
  }

  for (let i = 0; i < enabled.length; i += 1) {
    for (let j = i + 1; j < enabled.length; j += 1) {
      const a = enabled[i];
      const b = enabled[j];
      const segsA = segMap.get(a.id) ?? [];
      const segsB = segMap.get(b.id) ?? [];

      const overlaps = segsA.some((sa) =>
        segsB.some((sb) => {
          const sameBucket =
            sa.key === sb.key ||
            (sa.key.startsWith('d:') && !sb.key.startsWith('d:')) ||
            (!sa.key.startsWith('d:') && sb.key.startsWith('d:'));
          return sameBucket && sa.startMin < sb.endMin && sb.startMin < sa.endMin;
        })
      );

      if (overlaps) {
        conflicts[a.id].push(b.id);
        conflicts[b.id].push(a.id);
      }
    }
  }

  return conflicts;
}

function buildMatchedScheduleResult(
  schedule: ScheduleDefinition,
  windowKey: string,
  description: string
): ScheduleEvaluationOutput {
  if (schedule.scheduleAction === 'STOP_ONLY') {
    return {
      isActive: false,
      activeSchedule: schedule,
      windowKey,
      reason: `Active STOP_ONLY schedule "${schedule.scheduleName}" holds charging OFF (${schedule.startTime}–${schedule.endTime} ${schedule.timezone}).`,
    };
  }
  return {
    isActive: true,
    activeSchedule: schedule,
    windowKey,
    reason: description,
  };
}

export function evaluateSchedules(
  schedules: ScheduleDefinition[],
  nowMs: number = Date.now()
): ScheduleEvaluationOutput {
  const ordered = [...schedules]
    .filter((s) => s.enabled)
    .sort((a, b) => (b.priority ?? 10) - (a.priority ?? 10));

  for (const schedule of ordered) {
    const clock = getZonedWallClock(nowMs, schedule.timezone);
    const startMin = parseMinutes(schedule.startTime);
    const endMin = parseMinutes(schedule.endTime);

    if (startMin === endMin) continue;

    if (startMin < endMin) {
      // Same-day window
      const dayMatches = schedule.isOneTime
        ? schedule.scheduledDate === clock.dateIso
        : schedule.repeatDays.includes(clock.weekday);

      if (dayMatches && clock.minutesSinceMidnight >= startMin && clock.minutesSinceMidnight < endMin) {
        return buildMatchedScheduleResult(
          schedule,
          `${clock.dateIso}#${schedule.id}`,
          `Active schedule "${schedule.scheduleName}" (${schedule.startTime}–${schedule.endTime} ${schedule.timezone}).`
        );
      }
    } else {
      // Overnight window (e.g., 22:00 -> 06:00)
      if (clock.minutesSinceMidnight >= startMin) {
        const todayMatches = schedule.isOneTime
          ? schedule.scheduledDate === clock.dateIso
          : schedule.repeatDays.includes(clock.weekday);
        if (todayMatches) {
          return buildMatchedScheduleResult(
            schedule,
            `${clock.dateIso}#${schedule.id}`,
            `Active overnight schedule "${schedule.scheduleName}" (${schedule.startTime}–${schedule.endTime} ${schedule.timezone}).`
          );
        }
      } else if (clock.minutesSinceMidnight < endMin) {
        const yesterdayIso = shiftCalendarDate(clock.dateIso, -1);
        const yesterdayWeekday = (clock.weekday + 6) % 7;
        const yesterdayMatches = schedule.isOneTime
          ? schedule.scheduledDate === yesterdayIso
          : schedule.repeatDays.includes(yesterdayWeekday);
        if (yesterdayMatches) {
          return buildMatchedScheduleResult(
            schedule,
            `${yesterdayIso}#${schedule.id}`,
            `Active overnight schedule "${schedule.scheduleName}" continuing past midnight (${schedule.startTime}–${schedule.endTime} ${schedule.timezone}).`
          );
        }
      }
    }
  }

  return {
    isActive: false,
    activeSchedule: null,
    windowKey: null,
    reason: schedules.some((s) => s.enabled)
      ? 'Outside all enabled charging schedule windows.'
      : 'No enabled charging schedules configured.',
  };
}

function doesScheduleMatchLocalDay(schedule: ScheduleDefinition, clock: ZonedWallClock): boolean {
  if (schedule.isOneTime) {
    return schedule.scheduledDate === clock.dateIso;
  }
  return schedule.repeatDays.includes(clock.weekday);
}

/**
 * Computes the next upcoming UTC ISO-8601 trigger instant for a schedule,
 * respecting IANA timezones and DST spring-forward/fall-back transitions.
 */
export function getNextScheduleRunIso(
  schedule: ScheduleDefinition,
  nowMs: number = Date.now()
): string | null {
  if (!schedule.enabled) return null;
  const startMin = parseMinutes(schedule.startTime);
  const roundedNow = Math.ceil(nowMs / 60_000) * 60_000;
  const maxDays = schedule.isOneTime ? 30 : 8;

  for (let dayOffset = 0; dayOffset <= maxDays; dayOffset++) {
    const dayAnchor = roundedNow + dayOffset * 86_400_000;
    const anchorClock = getZonedWallClock(dayAnchor, schedule.timezone);
    const estStartMs = dayAnchor + (startMin - anchorClock.minutesSinceMidnight) * 60_000;

    // Scan +-90 minutes around estimate at 1-minute resolution to handle DST transitions cleanly
    for (let delta = -90; delta <= 90; delta++) {
      const candidateMs = estStartMs + delta * 60_000;
      if (candidateMs <= nowMs) continue;
      const clock = getZonedWallClock(candidateMs, schedule.timezone);
      if (!doesScheduleMatchLocalDay(schedule, clock)) continue;

      if (clock.minutesSinceMidnight === startMin) {
        return new Date(candidateMs).toISOString();
      }

      // Handle DST spring-forward gap where startMin does not exist on local wall clock
      const prevClock = getZonedWallClock(candidateMs - 60_000, schedule.timezone);
      if (
        prevClock.dateIso === clock.dateIso &&
        prevClock.minutesSinceMidnight < startMin &&
        clock.minutesSinceMidnight > startMin
      ) {
        return new Date(candidateMs).toISOString();
      }
    }
  }

  return null;
}

export interface MissedScheduleDetection {
  scheduleId: string;
  scheduleName: string;
  windowKey: string;
  expectedStartIso: string;
  reason: string;
}

/**
 * Detects enabled schedules whose window start elapsed since `lastCheckMs`
 * without being recorded in `lastTriggeredWindowKey` (e.g., due to offline/restart).
 */
export function detectMissedSchedules(
  schedules: ScheduleDefinition[],
  lastCheckMs: number,
  nowMs: number = Date.now(),
  graceMinutes = 5
): MissedScheduleDetection[] {
  if (nowMs <= lastCheckMs) return [];
  const lookbackStartMs = Math.max(lastCheckMs, nowMs - 24 * 3_600_000);
  const missed: MissedScheduleDetection[] = [];

  for (const schedule of schedules) {
    if (!schedule.enabled) continue;
    const nextFromLookback = getNextScheduleRunIso(schedule, lookbackStartMs - 60_000);
    if (!nextFromLookback) continue;
    const triggerMs = new Date(nextFromLookback).getTime();
    if (!Number.isFinite(triggerMs) || triggerMs > nowMs - graceMinutes * 60_000) {
      continue;
    }

    const triggerClock = getZonedWallClock(triggerMs, schedule.timezone);
    const windowKey = `${triggerClock.dateIso}#${schedule.id}`;
    if (schedule.lastTriggeredWindowKey === windowKey) {
      continue;
    }

    missed.push({
      scheduleId: schedule.id,
      scheduleName: schedule.scheduleName,
      windowKey,
      expectedStartIso: nextFromLookback,
      reason: `Schedule "${schedule.scheduleName}" start time (${schedule.startTime} ${schedule.timezone}) elapsed at ${nextFromLookback} without trigger acknowledgement.`,
    });
  }

  return missed;
}
