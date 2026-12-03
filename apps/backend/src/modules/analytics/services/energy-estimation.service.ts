export interface TelemetryEnergySample {
  voltageV: number | null;
  currentA: number | null;
  reportedAt: string;
}

export interface EnergyEstimationResult {
  available: boolean;
  isEstimated: true;
  estimatedEnergyWh: number | null;
  averagePowerW: number | null;
  measuredSamplesCount: number;
  skippedGapCount: number;
  methodologyNote: string;
}

const MAX_SAMPLE_GAP_SECONDS = 300;

/**
 * Estimates electrical output energy (Wh) using P = V * I and time-delta trapezoidal
 * integration (E = sum(P_avg * dt / 3600)) across chronologically ordered valid samples.
 * Never invents missing samples and never extrapolates across large offline gaps.
 */
export function estimateEnergyFromTelemetry(samples: TelemetryEnergySample[]): EnergyEstimationResult {
  const valid = samples
    .filter(
      (s) =>
        s.voltageV !== null &&
        s.currentA !== null &&
        Number.isFinite(s.voltageV) &&
        Number.isFinite(s.currentA) &&
        s.voltageV >= 0 &&
        s.currentA >= 0 &&
        Number.isFinite(new Date(s.reportedAt).getTime())
    )
    .sort((a, b) => new Date(a.reportedAt).getTime() - new Date(b.reportedAt).getTime());

  if (valid.length < 2) {
    return {
      available: false,
      isEstimated: true,
      estimatedEnergyWh: null,
      averagePowerW:
        valid.length === 1
          ? Number(((valid[0].voltageV as number) * (valid[0].currentA as number)).toFixed(2))
          : null,
      measuredSamplesCount: valid.length,
      skippedGapCount: 0,
      methodologyNote:
        'Insufficient calibrated hardware V/I samples (minimum 2 ordered readings required).',
    };
  }

  let totalWh = 0;
  let totalWeightSeconds = 0;
  let skippedGapCount = 0;

  for (let idx = 1; idx < valid.length; idx++) {
    const prev = valid[idx - 1];
    const curr = valid[idx];
    const dtSec =
      (new Date(curr.reportedAt).getTime() - new Date(prev.reportedAt).getTime()) / 1000;

    if (dtSec <= 0) continue;
    if (dtSec > MAX_SAMPLE_GAP_SECONDS) {
      skippedGapCount += 1;
      continue;
    }

    const pPrev = (prev.voltageV as number) * (prev.currentA as number);
    const pCurr = (curr.voltageV as number) * (curr.currentA as number);
    const pAvg = (pPrev + pCurr) / 2;

    totalWh += (pAvg * dtSec) / 3600;
    totalWeightSeconds += dtSec;
  }

  if (totalWeightSeconds === 0) {
    return {
      available: false,
      isEstimated: true,
      estimatedEnergyWh: null,
      averagePowerW: null,
      measuredSamplesCount: valid.length,
      skippedGapCount,
      methodologyNote:
        'All adjacent telemetry gaps exceeded 300s max integration interval; estimate unavailable.',
    };
  }

  const avgPowerW = (totalWh * 3600) / totalWeightSeconds;
  return {
    available: true,
    isEstimated: true,
    estimatedEnergyWh: Number(totalWh.toFixed(4)),
    averagePowerW: Number(avgPowerW.toFixed(2)),
    measuredSamplesCount: valid.length,
    skippedGapCount,
    methodologyNote:
      'Estimated controller output energy (Wh) via trapezoidal P=V*I integration; excludes conversion/battery losses.',
  };
}
