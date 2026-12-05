/**
 * Bounded, zero-PII operational metrics tracker for SMART SWITCH backend observability.
 * Note: Per-process in-memory counters; reset on process restart or scaled multi-instance deploy.
 */
class OperationalMetricsRegistry {
  private httpRequestsTotal = 0;
  private http4xxTotal = 0;
  private http5xxTotal = 0;
  private commandDispatchesTotal = 0;
  private commandAckSuccessTotal = 0;
  private commandFailuresTotal = 0;
  private ackLatencyCount = 0;
  private ackLatencySumMs = 0;
  private safetyLockActivationsTotal = 0;
  private otaFailuresTotal = 0;
  private diagnosticExportsTotal = 0;

  public recordHttpResponse(statusCode: number): void {
    this.httpRequestsTotal += 1;
    if (statusCode >= 500) this.http5xxTotal += 1;
    else if (statusCode >= 400) this.http4xxTotal += 1;
  }

  public recordCommandDispatch(): void {
    this.commandDispatchesTotal += 1;
  }

  public recordCommandOutcome(outcome: 'ACK' | 'FAILED', latencyMs?: number): void {
    if (outcome === 'ACK') {
      this.commandAckSuccessTotal += 1;
      if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
        this.ackLatencyCount += 1;
        this.ackLatencySumMs += latencyMs;
      }
    } else {
      this.commandFailuresTotal += 1;
    }
  }

  public recordSafetyLockActivation(): void {
    this.safetyLockActivationsTotal += 1;
  }

  public recordOtaFailure(): void {
    this.otaFailuresTotal += 1;
  }

  public recordDiagnosticExport(): void {
    this.diagnosticExportsTotal += 1;
  }

  public snapshot() {
    const httpErrorRate =
      this.httpRequestsTotal > 0
        ? Number((this.http5xxTotal / this.httpRequestsTotal).toFixed(4))
        : 0;
    const totalCmdOutcomes = this.commandAckSuccessTotal + this.commandFailuresTotal;
    const commandFailureRate =
      totalCmdOutcomes > 0 ? Number((this.commandFailuresTotal / totalCmdOutcomes).toFixed(4)) : 0;
    const avgAckLatencyMs =
      this.ackLatencyCount > 0 ? Math.round(this.ackLatencySumMs / this.ackLatencyCount) : null;

    return {
      httpRequestsTotal: this.httpRequestsTotal,
      http4xxTotal: this.http4xxTotal,
      http5xxTotal: this.http5xxTotal,
      httpErrorRate,
      commandDispatchesTotal: this.commandDispatchesTotal,
      commandAckSuccessTotal: this.commandAckSuccessTotal,
      commandFailuresTotal: this.commandFailuresTotal,
      commandFailureRate,
      commandAckLatencyAvgMs: avgAckLatencyMs,
      safetyLockActivationsTotal: this.safetyLockActivationsTotal,
      otaFailuresTotal: this.otaFailuresTotal,
      diagnosticExportsTotal: this.diagnosticExportsTotal,
    };
  }

  public resetForTests(): void {
    this.httpRequestsTotal = 0;
    this.http4xxTotal = 0;
    this.http5xxTotal = 0;
    this.commandDispatchesTotal = 0;
    this.commandAckSuccessTotal = 0;
    this.commandFailuresTotal = 0;
    this.ackLatencyCount = 0;
    this.ackLatencySumMs = 0;
    this.safetyLockActivationsTotal = 0;
    this.otaFailuresTotal = 0;
    this.diagnosticExportsTotal = 0;
  }
}

export const operationalMetrics = new OperationalMetricsRegistry();
