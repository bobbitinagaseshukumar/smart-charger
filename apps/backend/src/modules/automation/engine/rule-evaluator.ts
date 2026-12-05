import { TelemetryFreshness } from '../domain/automation.enums.js';
import type { DesiredChargingState, TelemetryClassification } from '../domain/automation.types.js';
import { getZonedWallClock } from './schedule.evaluator.js';

export type CanonicalRuleCategory =
  | 'BATTERY_THRESHOLD'
  | 'TIME_BASED'
  | 'DURATION_BASED'
  | 'TEMPERATURE_GUARD'
  | 'DEVICE_CONNECTION'
  | 'MANUAL_OVERRIDE'
  | 'STALE_TELEMETRY';

export type RuleActionCommand =
  | 'POWER_ON'
  | 'POWER_OFF'
  | 'PAUSE_AUTOMATION'
  | 'HOLD_OFF'
  | 'ENABLE_RULE_CONTROL'
  | 'NOTIFY_ONLY';

export interface CustomAutomationRuleRecord {
  id: string;
  deviceId: string;
  targetProfileId?: string | null;
  ruleName: string;
  ruleType: string;
  triggerCondition: Record<string, unknown>;
  action: Record<string, unknown>;
  priority: number;
  enabled: boolean;
  timezone?: string;
  executionLimits?: {
    cooldownMinutes?: number;
    maxExecutionsPerDay?: number;
    maxRetries?: number;
    requireTargetTelemetry?: boolean;
    allowWhileOffline?: boolean;
  };
  lastExecutedAt?: string | null;
  nextExecutionAt?: string | null;
  archivedAt?: string | null;
}

export interface CustomRuleEvaluationContext {
  deviceId: string;
  isOnline: boolean;
  relayState: string;
  safetyLocked: boolean;
  safetyLockReason?: string | null;
  hardwareFault: boolean;
  activeTargetProfileId?: string | null;
  telemetry: TelemetryClassification;
  chargerTempC?: number | null;
  connectorTempC?: number | null;
  activeSessionElapsedMinutes?: number | null;
  negotiatedPowerWatts?: number | null;
  nowMs?: number;
}

export interface SingleRuleEvaluation {
  ruleId: string;
  ruleName: string;
  category: CanonicalRuleCategory;
  priority: number;
  matched: boolean;
  blocked: boolean;
  blockedReason: string | null;
  command: RuleActionCommand | null;
  reason: string;
  windowKey: string | null;
}

export interface CustomRuleConflictResolution {
  selectedRule: SingleRuleEvaluation | null;
  desiredState: DesiredChargingState | null;
  command: RuleActionCommand | null;
  blockedRules: SingleRuleEvaluation[];
  evaluatedRules: SingleRuleEvaluation[];
  reason: string;
}

export function normalizeRuleCategory(ruleType: string): CanonicalRuleCategory {
  const upper = ruleType.trim().toUpperCase();
  switch (upper) {
    case 'BATTERY_THRESHOLD':
    case 'LOW_BATTERY_AUTO_START':
    case 'HIGH_BATTERY_AUTO_STOP':
      return 'BATTERY_THRESHOLD';
    case 'TIME_BASED':
    case 'TIME_SCHEDULE':
      return 'TIME_BASED';
    case 'DURATION_BASED':
    case 'CHARGING_DURATION':
      return 'DURATION_BASED';
    case 'TEMPERATURE_GUARD':
      return 'TEMPERATURE_GUARD';
    case 'DEVICE_CONNECTION':
    case 'DEVICE_OFFLINE_FALLBACK':
    case 'CONNECTIVITY_ALERT':
      return 'DEVICE_CONNECTION';
    case 'STALE_TELEMETRY_PAUSE':
      return 'STALE_TELEMETRY';
    case 'MANUAL_OVERRIDE':
      return 'MANUAL_OVERRIDE';
    default:
      return 'BATTERY_THRESHOLD';
  }
}

function resolveActionCommand(rule: CustomAutomationRuleRecord): RuleActionCommand {
  const raw = String((rule.action?.command ?? rule.action?.type ?? '')).trim().toUpperCase();
  if (
    raw === 'POWER_ON' ||
    raw === 'POWER_OFF' ||
    raw === 'PAUSE_AUTOMATION' ||
    raw === 'HOLD_OFF' ||
    raw === 'ENABLE_RULE_CONTROL' ||
    raw === 'NOTIFY_ONLY'
  ) {
    return raw;
  }

  const rt = rule.ruleType.toLowerCase();
  if (rt === 'high_battery_auto_stop' || rt === 'charging_duration' || rt === 'duration_based') {
    return 'POWER_OFF';
  }
  if (rt === 'stale_telemetry_pause') return 'PAUSE_AUTOMATION';
  if (rt === 'device_offline_fallback' || rt === 'temperature_guard') return 'HOLD_OFF';
  return 'POWER_ON';
}

function parseHhMm(hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

function isSafetyOrOffCommand(cmd: RuleActionCommand): boolean {
  return cmd === 'POWER_OFF' || cmd === 'HOLD_OFF' || cmd === 'PAUSE_AUTOMATION';
}

export function evaluateSingleCustomRule(
  rule: CustomAutomationRuleRecord,
  ctx: CustomRuleEvaluationContext
): SingleRuleEvaluation {
  const nowMs = ctx.nowMs ?? Date.now();
  const category = normalizeRuleCategory(rule.ruleType);
  const command = resolveActionCommand(rule);

  const makeResult = (patch: Partial<SingleRuleEvaluation>): SingleRuleEvaluation => ({
    ruleId: rule.id,
    ruleName: rule.ruleName,
    category,
    priority: rule.priority,
    matched: false,
    blocked: false,
    blockedReason: null,
    command: null,
    reason: 'Condition not triggered.',
    windowKey: null,
    ...patch,
  });

  if (!rule.enabled || rule.archivedAt) {
    return makeResult({ reason: rule.archivedAt ? 'Rule is archived.' : 'Rule is disabled.' });
  }

  // Target device association check
  if (rule.targetProfileId && rule.targetProfileId !== ctx.activeTargetProfileId) {
    return makeResult({
      blocked: true,
      blockedReason: 'Rule is scoped to a different target device profile.',
      reason: 'Target profile mismatch — rule suppressed for currently active device.',
    });
  }

  // Cooldown guard
  const cooldownMin = rule.executionLimits?.cooldownMinutes ?? 0;
  if (cooldownMin > 0 && rule.lastExecutedAt) {
    const lastMs = new Date(rule.lastExecutedAt).getTime();
    if (Number.isFinite(lastMs) && nowMs - lastMs < cooldownMin * 60_000) {
      return makeResult({
        blocked: true,
        blockedReason: `Cooldown active (${cooldownMin}m window).`,
        reason: `Waiting for ${cooldownMin}-minute cooldown before next execution.`,
      });
    }
  }

  // Offline check unless rule explicitly handles connectivity or allows offline execution
  if (!ctx.isOnline && category !== 'DEVICE_CONNECTION' && !rule.executionLimits?.allowWhileOffline) {
    return makeResult({
      blocked: true,
      blockedReason: 'Charger controller is offline.',
      reason: 'Skipped rule execution while charger controller is offline.',
    });
  }

  // Safety lock never allows POWER_ON rules
  if ((ctx.safetyLocked || ctx.hardwareFault) && command === 'POWER_ON') {
    return makeResult({
      blocked: true,
      blockedReason: ctx.safetyLockReason ?? 'Hardware safety lock active.',
      reason: 'Safety lock prevents POWER_ON automation rule execution.',
    });
  }

  const cond = rule.triggerCondition ?? {};

  if (category === 'BATTERY_THRESHOLD') {
    if (
      ctx.telemetry.freshness !== TelemetryFreshness.FRESH ||
      ctx.telemetry.percentage === null
    ) {
      return makeResult({
        blocked: true,
        blockedReason: `Target battery telemetry unavailable (${ctx.telemetry.freshness}).`,
        reason: `Blocked battery rule "${rule.ruleName}": ${ctx.telemetry.reason}`,
      });
    }

    const soc = ctx.telemetry.percentage;
    const rtLower = rule.ruleType.toLowerCase();
    const startPct =
      typeof cond.startPercentage === 'number'
        ? cond.startPercentage
        : typeof cond.minPercent === 'number'
          ? cond.minPercent
          : rtLower === 'low_battery_auto_start' && typeof cond.thresholdPercent === 'number'
            ? cond.thresholdPercent
            : null;
    const stopPct =
      typeof cond.stopPercentage === 'number'
        ? cond.stopPercentage
        : typeof cond.maxPercent === 'number'
          ? cond.maxPercent
          : rtLower === 'high_battery_auto_stop' && typeof cond.thresholdPercent === 'number'
            ? cond.thresholdPercent
            : null;
    const thresholdPct = typeof cond.thresholdPercent === 'number' ? cond.thresholdPercent : null;
    const operator = typeof cond.operator === 'string' ? cond.operator : null;

    if (command === 'POWER_ON') {
      const targetStart = startPct ?? thresholdPct;
      if (targetStart !== null && soc <= targetStart) {
        return makeResult({
          matched: true,
          command,
          reason: `Battery at ${soc}% <= ${targetStart}% triggered "${rule.ruleName}".`,
          windowKey: `bat_on:${rule.id}:${Math.floor(nowMs / 300_000)}`,
        });
      }
      if (stopPct !== null && soc >= stopPct) {
        return makeResult({
          matched: true,
          command: 'POWER_OFF',
          reason: `Battery at ${soc}% >= ${stopPct}% triggered stop hysteresis in "${rule.ruleName}".`,
          windowKey: `bat_off:${rule.id}:${Math.floor(nowMs / 300_000)}`,
        });
      }
    } else if (command === 'POWER_OFF') {
      const targetStop = stopPct ?? thresholdPct;
      const triggered =
        operator === '<=' && targetStop !== null
          ? soc <= targetStop
          : targetStop !== null && soc >= targetStop;
      if (triggered) {
        return makeResult({
          matched: true,
          command: 'POWER_OFF',
          reason: `Battery at ${soc}% reached ${targetStop}% stop condition in "${rule.ruleName}".`,
          windowKey: `bat_stop:${rule.id}:${Math.floor(nowMs / 300_000)}`,
        });
      }
    }
    return makeResult({ reason: `Battery at ${soc}% has not crossed threshold.` });
  }

  if (category === 'TEMPERATURE_GUARD') {
    const maxTempC =
      typeof cond.maxTempC === 'number'
        ? cond.maxTempC
        : typeof cond.thresholdTempC === 'number'
          ? cond.thresholdTempC
          : 55;
    const measuredTemp =
      typeof ctx.connectorTempC === 'number' && typeof ctx.chargerTempC === 'number'
        ? Math.max(ctx.connectorTempC, ctx.chargerTempC)
        : (ctx.connectorTempC ?? ctx.chargerTempC ?? null);

    if (measuredTemp === null) {
      return makeResult({
        blocked: true,
        blockedReason: 'Live temperature telemetry is unavailable.',
        reason: 'Temperature guard waiting for valid thermal reading.',
      });
    }

    if (measuredTemp >= maxTempC) {
      return makeResult({
        matched: true,
        command: command === 'NOTIFY_ONLY' ? 'NOTIFY_ONLY' : 'POWER_OFF',
        reason: `Temperature ${measuredTemp}°C >= ${maxTempC}°C threshold; thermal protection triggered.`,
        windowKey: `temp:${rule.id}:${Math.floor(nowMs / 300_000)}`,
      });
    }
    return makeResult({ reason: `Temperature ${measuredTemp}°C is below ${maxTempC}°C limit.` });
  }

  if (category === 'DURATION_BASED') {
    const limitMinutes =
      typeof cond.durationMinutes === 'number' ? cond.durationMinutes : 60;
    const elapsed = ctx.activeSessionElapsedMinutes ?? null;
    if (elapsed !== null && ctx.relayState === 'ON' && elapsed >= limitMinutes) {
      return makeResult({
        matched: true,
        command: command === 'NOTIFY_ONLY' ? 'NOTIFY_ONLY' : 'POWER_OFF',
        reason: `Charging duration (${Math.round(elapsed)}m) reached ${limitMinutes}m rule limit.`,
        windowKey: `dur:${rule.id}:${Math.floor(nowMs / 300_000)}`,
      });
    }
    return makeResult({ reason: `Duration limit ${limitMinutes}m not yet reached.` });
  }

  if (category === 'TIME_BASED') {
    const startMin = parseHhMm(String(cond.startTime ?? ''));
    const endMin = parseHhMm(String(cond.endTime ?? ''));
    if (startMin === null || endMin === null || startMin === endMin) {
      return makeResult({
        blocked: true,
        blockedReason: 'Invalid time window in rule condition.',
        reason: 'Time rule missing valid HH:mm startTime/endTime.',
      });
    }
    const tz = rule.timezone || String(cond.timezone ?? 'UTC');
    const wall = getZonedWallClock(nowMs, tz);
    const repeatDays = Array.isArray(cond.daysOfWeek)
      ? (cond.daysOfWeek as number[])
      : [0, 1, 2, 3, 4, 5, 6];

    let inWindow = false;
    let windowKeyDate = wall.dateIso;
    if (startMin < endMin) {
      inWindow =
        repeatDays.includes(wall.weekday) &&
        wall.minutesSinceMidnight >= startMin &&
        wall.minutesSinceMidnight < endMin;
    } else {
      // Overnight span
      if (repeatDays.includes(wall.weekday) && wall.minutesSinceMidnight >= startMin) {
        inWindow = true;
      } else {
        const prevWall = getZonedWallClock(nowMs - 86_400_000, tz);
        if (repeatDays.includes(prevWall.weekday) && wall.minutesSinceMidnight < endMin) {
          inWindow = true;
          windowKeyDate = prevWall.dateIso;
        }
      }
    }

    if (inWindow) {
      return makeResult({
        matched: true,
        command,
        reason: `Active time window (${String(cond.startTime)}-${String(cond.endTime)} ${tz}) matched "${rule.ruleName}".`,
        windowKey: `time:${rule.id}:${windowKeyDate}:${String(cond.startTime)}`,
      });
    }
    return makeResult({ reason: 'Outside configured time window.' });
  }

  if (category === 'DEVICE_CONNECTION') {
    const triggerOnOffline = cond.whenOffline !== false;
    if (triggerOnOffline && !ctx.isOnline) {
      return makeResult({
        matched: true,
        command: command === 'POWER_ON' ? 'HOLD_OFF' : command,
        reason: `Controller offline detected by "${rule.ruleName}".`,
        windowKey: `conn_off:${rule.id}:${Math.floor(nowMs / 600_000)}`,
      });
    }
    if (cond.minPowerWatts && typeof cond.minPowerWatts === 'number') {
      if ((ctx.negotiatedPowerWatts ?? 0) < cond.minPowerWatts) {
        return makeResult({
          matched: true,
          command,
          reason: `Power ${ctx.negotiatedPowerWatts ?? 0}W below minimum ${cond.minPowerWatts}W.`,
          windowKey: `pwr_low:${rule.id}:${Math.floor(nowMs / 300_000)}`,
        });
      }
    }
    return makeResult({ reason: 'Connectivity condition not triggered.' });
  }

  if (category === 'STALE_TELEMETRY') {
    if (ctx.telemetry.freshness === TelemetryFreshness.STALE || ctx.telemetry.freshness === TelemetryFreshness.UNAVAILABLE) {
      return makeResult({
        matched: true,
        command: command === 'POWER_ON' ? 'PAUSE_AUTOMATION' : command,
        reason: `Telemetry ${ctx.telemetry.freshness.toLowerCase()} triggered "${rule.ruleName}".`,
        windowKey: `stale:${rule.id}:${Math.floor(nowMs / 900_000)}`,
      });
    }
    return makeResult({ reason: 'Telemetry is fresh.' });
  }

  // MANUAL_OVERRIDE custom rule
  if (cond.forceState === 'ON' || cond.forceState === 'OFF') {
    return makeResult({
      matched: true,
      command: cond.forceState === 'ON' ? 'POWER_ON' : 'POWER_OFF',
      reason: `Manual override rule "${rule.ruleName}" selected ${cond.forceState}.`,
      windowKey: `ovr:${rule.id}:${Math.floor(nowMs / 300_000)}`,
    });
  }

  return makeResult({ reason: 'No trigger condition matched.' });
}

/**
 * Evaluates all composable custom rules and resolves priority + safety/contradiction conflicts.
 * At equal priority, safety/OFF commands strictly outrank POWER_ON so contradictory rules cannot oscillate.
 */
export function evaluateCustomRuleSet(
  rules: CustomAutomationRuleRecord[],
  ctx: CustomRuleEvaluationContext
): CustomRuleConflictResolution {
  const evaluated = rules.map((r) => evaluateSingleCustomRule(r, ctx));
  const blockedRules = evaluated.filter((e) => e.blocked);
  const matched = evaluated.filter((e) => e.matched && e.command !== null);

  if (matched.length === 0) {
    const firstBlocked = blockedRules[0];
    return {
      selectedRule: null,
      desiredState: null,
      command: null,
      blockedRules,
      evaluatedRules: evaluated,
      reason: firstBlocked
        ? `Custom rules blocked: ${firstBlocked.blockedReason ?? firstBlocked.reason}`
        : 'No custom automation rules matched.',
    };
  }

  const sorted = [...matched].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const aSafe = a.command ? isSafetyOrOffCommand(a.command) : false;
    const bSafe = b.command ? isSafetyOrOffCommand(b.command) : false;
    if (aSafe !== bSafe) return bSafe ? 1 : -1;
    return a.ruleId.localeCompare(b.ruleId);
  });

  const winner = sorted[0];
  let desiredState: DesiredChargingState | null = null;
  if (winner.command === 'POWER_ON') desiredState = 'ON';
  else if (winner.command && isSafetyOrOffCommand(winner.command)) desiredState = 'OFF';

  return {
    selectedRule: winner,
    desiredState,
    command: winner.command,
    blockedRules,
    evaluatedRules: evaluated,
    reason: winner.reason,
  };
}
