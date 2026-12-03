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

interface ZonedWallClock {
  dateIso: string; // YYYY-MM-DD
  weekday: number; // 0..6
  minutesSinceMidnight: number;
}

function getZonedWallClock(timestampMs: number, timeZone: string): ZonedWallClock {
  validateIanaTimezone(timeZone);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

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

export function evaluateSchedules(
  schedules: ScheduleDefinition[],
  nowMs: number = Date.now()
): ScheduleEvaluationOutput {
  for (const schedule of schedules) {
    if (!schedule.enabled) continue;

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
        return {
          isActive: true,
          activeSchedule: schedule,
          windowKey: `${clock.dateIso}#${schedule.id}`,
          reason: `Active schedule "${schedule.scheduleName}" (${schedule.startTime}–${schedule.endTime} ${schedule.timezone}).`,
        };
      }
    } else {
      // Overnight window (e.g., 22:00 -> 06:00)
      if (clock.minutesSinceMidnight >= startMin) {
        const todayMatches = schedule.isOneTime
          ? schedule.scheduledDate === clock.dateIso
          : schedule.repeatDays.includes(clock.weekday);
        if (todayMatches) {
          return {
            isActive: true,
            activeSchedule: schedule,
            windowKey: `${clock.dateIso}#${schedule.id}`,
            reason: `Active overnight schedule "${schedule.scheduleName}" (${schedule.startTime}–${schedule.endTime} ${schedule.timezone}).`,
          };
        }
      } else if (clock.minutesSinceMidnight < endMin) {
        const yesterdayIso = shiftCalendarDate(clock.dateIso, -1);
        const yesterdayWeekday = (clock.weekday + 6) % 7;
        const yesterdayMatches = schedule.isOneTime
          ? schedule.scheduledDate === yesterdayIso
          : schedule.repeatDays.includes(yesterdayWeekday);
        if (yesterdayMatches) {
          return {
            isActive: true,
            activeSchedule: schedule,
            windowKey: `${yesterdayIso}#${schedule.id}`,
            reason: `Active overnight schedule "${schedule.scheduleName}" continuing past midnight (${schedule.startTime}–${schedule.endTime} ${schedule.timezone}).`,
          };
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
