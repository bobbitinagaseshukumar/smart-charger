import { describe, expect, it } from 'vitest';
import type { ScheduleDefinition } from '../domain/automation.types.js';
import { evaluateSchedules } from '../engine/schedule.evaluator.js';
import { detectPendingScheduleActivation } from '../jobs/schedule.processor.js';

describe('Schedule Evaluator (Timezone, Overnight, DST & Idempotency)', () => {
  const baseSchedule: ScheduleDefinition = {
    id: 'sched-1',
    scheduleName: 'Workweek Night',
    startTime: '22:00',
    endTime: '06:00',
    timezone: 'Asia/Kolkata', // UTC+05:30
    repeatDays: [1, 2, 3, 4, 5],
    repeatWeekly: true,
    isOneTime: false,
    scheduledDate: null,
    enabled: true,
    lastTriggeredWindowKey: null,
  };

  it('activates daily & selected weekday schedules in configured IANA timezone', () => {
    const daytime: ScheduleDefinition = {
      ...baseSchedule,
      startTime: '09:00',
      endTime: '17:00',
      repeatDays: [4], // Thursday
    };
    // 2026-12-03 is Thursday. 10:00 IST = 04:30 UTC
    const thursday10amIst = new Date('2026-12-03T04:30:00.000Z').getTime();
    expect(evaluateSchedules([daytime], thursday10amIst).isActive).toBe(true);

    // Friday 10:00 IST -> not in [4]
    const friday10amIst = new Date('2026-12-04T04:30:00.000Z').getTime();
    expect(evaluateSchedules([daytime], friday10amIst).isActive).toBe(false);
  });

  it('handles overnight schedules seamlessly across midnight with unified windowKey', () => {
    // Thursday 23:00 IST = 2026-12-03T17:30:00Z
    const eveningOut = evaluateSchedules([baseSchedule], new Date('2026-12-03T17:30:00.000Z').getTime());
    expect(eveningOut.isActive).toBe(true);
    expect(eveningOut.windowKey).toBe('2026-12-03#sched-1');

    // Friday 04:00 IST = 2026-12-03T22:30:00Z (still part of Thursday night window!)
    const postMidnightOut = evaluateSchedules([baseSchedule], new Date('2026-12-03T22:30:00.000Z').getTime());
    expect(postMidnightOut.isActive).toBe(true);
    expect(postMidnightOut.windowKey).toBe('2026-12-03#sched-1');

    // Duplicate execution protection after restart in same window
    const schedWithKey: ScheduleDefinition = {
      ...baseSchedule,
      lastTriggeredWindowKey: '2026-12-03#sched-1',
    };
    const jobCheck = detectPendingScheduleActivation(
      [schedWithKey],
      new Date('2026-12-03T22:30:00.000Z').getTime()
    );
    expect(jobCheck.shouldTriggerOn).toBe(false);
  });

  it('supports one-time schedules and Daylight Saving Time transitions (America/New_York)', () => {
    const oneTime: ScheduleDefinition = {
      ...baseSchedule,
      id: 'sched-once',
      isOneTime: true,
      scheduledDate: '2026-12-05',
      startTime: '14:00',
      endTime: '16:00',
      timezone: 'UTC',
      repeatWeekly: false,
    };
    expect(evaluateSchedules([oneTime], new Date('2026-12-05T15:00:00.000Z').getTime()).isActive).toBe(true);
    expect(evaluateSchedules([oneTime], new Date('2026-12-06T15:00:00.000Z').getTime()).isActive).toBe(false);

    // DST spring forward in America/New_York (2026-03-08 02:00 EST -> 03:00 EDT)
    const dstSchedule: ScheduleDefinition = {
      ...baseSchedule,
      startTime: '08:00',
      endTime: '10:00',
      timezone: 'America/New_York',
      repeatDays: [0], // Sunday
    };
    // 08:30 EDT on 2026-03-08 = 12:30 UTC (EDT is UTC-4)
    expect(evaluateSchedules([dstSchedule], new Date('2026-03-08T12:30:00.000Z').getTime()).isActive).toBe(true);
    // 08:30 EST in Jan = 13:30 UTC (EST is UTC-5)
    expect(evaluateSchedules([dstSchedule], new Date('2026-01-11T13:30:00.000Z').getTime()).isActive).toBe(true);
  });
});
