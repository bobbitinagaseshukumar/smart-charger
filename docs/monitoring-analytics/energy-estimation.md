# Electrical Energy Estimation Methodology

## 1. Formula & Numerical Integration (`energy-estimation.service.ts`)

When valid non-negative hardware sensor readings for voltage $V_i$ (`0..100 V`) and current $I_i$ (`0..50 A`) exist in `device_telemetry`:
1. Instantaneous electrical output power per sample:
   $$P_i = V_i \times I_i \quad (\text{Watts})$$
2. Time-based trapezoidal integration across adjacent chronologically ordered samples:
   $$E_{\text{Wh}} \approx \sum_{i=1}^{n-1} \frac{(P_{i-1} + P_i) / 2 \cdot \Delta t_i}{3600}$$

## 2. Explicit Assumptions, Gaps & Limitations

- **Gap Cutoff (`MAX_SAMPLE_GAP_SECONDS = 300`):** Intervals exceeding 5 minutes between samples (for example due to Wi-Fi disconnection) are skipped and counted in `skippedGapCount` instead of interpolating energy across an unknown outage.
- **Minimum Sample Requirement:** Requires at least 2 valid ordered readings within valid intervals; otherwise returns `available: false, estimatedEnergyWh: null`.
- **Measured vs Estimated:** Always flagged `isEstimated: true` with measurement units (`Wh (estimated)`).
- **USB Output vs Battery Stored Energy:** Estimates reflect controller **electrical output energy**, NOT chemical energy stored in the phone/laptop battery (due to charger cable, thermal, PMIC, and buck/boost conversion losses).
- **No Unverified Energy Savings Claims:** Energy savings are never reported without a verified baseline measurement.
