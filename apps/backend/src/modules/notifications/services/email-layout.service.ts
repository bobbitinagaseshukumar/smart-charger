import { getEnv } from '../../../config/env.js';
import { getEmailEventSpec, type EmailVisualTone } from '../domain/email-events.catalog.js';
import type { EmailRenderContext, RenderedEmailContent } from '../domain/notification.types.js';

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatTimestampWithTimezone(isoString: string, timeZone?: string | null): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }

  const resolvedTz = timeZone && timeZone.trim() ? timeZone.trim() : 'UTC';
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: resolvedTz,
      timeZoneName: 'short',
    }).format(date);
    return `${formatted} (${resolvedTz})`;
  } catch {
    return `${date.toISOString()} (UTC)`;
  }
}

const TONE_PALETTE: Record<
  EmailVisualTone,
  {
    bannerBg: string;
    bannerBorder: string;
    bannerText: string;
    badgeBg: string;
    badgeText: string;
    ctaBg: string;
  }
> = {
  critical: {
    bannerBg: '#fef2f2',
    bannerBorder: '#dc2626',
    bannerText: '#991b1b',
    badgeBg: '#dc2626',
    badgeText: '#ffffff',
    ctaBg: '#b91c1c',
  },
  warning: {
    bannerBg: '#fffbeb',
    bannerBorder: '#d97706',
    bannerText: '#92400e',
    badgeBg: '#d97706',
    badgeText: '#ffffff',
    ctaBg: '#b45309',
  },
  success: {
    bannerBg: '#ecfdf5',
    bannerBorder: '#059669',
    bannerText: '#065f46',
    badgeBg: '#059669',
    badgeText: '#ffffff',
    ctaBg: '#1d4ed8',
  },
  info: {
    bannerBg: '#eff6ff',
    bannerBorder: '#2563eb',
    bannerText: '#1e40af',
    badgeBg: '#1d4ed8',
    badgeText: '#ffffff',
    ctaBg: '#1d4ed8',
  },
  important: {
    bannerBg: '#f1f5f9',
    bannerBorder: '#0f172a',
    bannerText: '#0f172a',
    badgeBg: '#0b192e',
    badgeText: '#ffffff',
    ctaBg: '#0b192e',
  },
};

function buildAppCtaUrl(webPath: string, deviceId?: string | null): string {
  const base = (getEnv().APP_WEB_URL || 'https://smart-charger.vercel.app').replace(/\/+$/, '');
  if (deviceId && webPath === '/app/devices') {
    return `${base}/app/devices/${encodeURIComponent(deviceId)}`;
  }
  if (deviceId && (webPath === '/app/charging' || webPath === '/app/automation')) {
    return `${base}${webPath}?deviceId=${encodeURIComponent(deviceId)}`;
  }
  return `${base}${webPath.startsWith('/') ? webPath : `/${webPath}`}`;
}

function buildDetailRows(ctx: EmailRenderContext, formattedTime: string): Array<{ label: string; value: string }> {
  const m = ctx.metadata ?? {};
  const rows: Array<{ label: string; value: string }> = [];

  if (ctx.deviceName || ctx.deviceIdentifier || ctx.deviceId) {
    const devDisplay = ctx.deviceName
      ? ctx.deviceIdentifier
        ? `${ctx.deviceName} (${ctx.deviceIdentifier})`
        : ctx.deviceName
      : ctx.deviceIdentifier || ctx.deviceId || 'Smart Switch';
    rows.push({ label: 'Device', value: devDisplay });
  }

  if (m.batteryPercentage !== undefined && m.batteryPercentage !== null) {
    rows.push({ label: 'Phone Battery', value: `${m.batteryPercentage}%` });
  } else if (
    ctx.eventType.includes('charging') ||
    ctx.eventType === 'target_reached' ||
    ctx.eventType === 'min_threshold_reached' ||
    ctx.eventType === 'max_threshold_reached'
  ) {
    rows.push({ label: 'Phone Battery', value: 'Unavailable (not reported)' });
  }

  if (typeof m.chargingMode === 'string' && m.chargingMode.trim()) {
    rows.push({ label: 'Charging Mode', value: m.chargingMode.trim() });
  }
  if (typeof m.reason === 'string' && m.reason.trim()) {
    rows.push({ label: 'Reason', value: m.reason.trim() });
  }
  if (typeof m.faultCode === 'string' && m.faultCode.trim()) {
    rows.push({ label: 'Reported Fault Code', value: m.faultCode.trim() });
  }
  if (typeof m.originalFaultCode === 'string' && m.originalFaultCode.trim()) {
    rows.push({ label: 'Resolved Original Fault', value: m.originalFaultCode.trim() });
  }
  if (typeof m.safetyStatus === 'string' && m.safetyStatus.trim()) {
    rows.push({ label: 'Controller Safety Status', value: m.safetyStatus.trim() });
  }
  if (typeof m.temperatureC === 'number' && Number.isFinite(m.temperatureC)) {
    rows.push({ label: 'Measured Temperature', value: `${m.temperatureC.toFixed(1)} °C` });
  }
  if (typeof m.voltageV === 'number' && Number.isFinite(m.voltageV)) {
    rows.push({ label: 'Measured Voltage', value: `${m.voltageV.toFixed(1)} V` });
  }
  if (typeof m.currentA === 'number' && Number.isFinite(m.currentA)) {
    rows.push({ label: 'Measured Current', value: `${m.currentA.toFixed(2)} A` });
  }
  if (typeof m.durationMinutes === 'number' && Number.isFinite(m.durationMinutes)) {
    rows.push({ label: 'Session Duration', value: `${m.durationMinutes} min` });
  }
  if (typeof m.estimatedEnergyWh === 'number' && Number.isFinite(m.estimatedEnergyWh)) {
    rows.push({ label: 'Measured Energy', value: `${m.estimatedEnergyWh.toFixed(2)} Wh` });
  }
  if (typeof m.firmwareVersion === 'string' && m.firmwareVersion.trim()) {
    rows.push({ label: 'Firmware Version', value: m.firmwareVersion.trim() });
  }
  if (typeof m.lastSeenAt === 'string' && m.lastSeenAt.trim()) {
    rows.push({
      label: 'Last Communication',
      value: formatTimestampWithTimezone(m.lastSeenAt, ctx.timezone),
    });
  }
  if (typeof m.connectionStatus === 'string' && m.connectionStatus.trim()) {
    rows.push({ label: 'Connection', value: m.connectionStatus.trim() });
  }
  if (typeof m.clientSummary === 'string' && m.clientSummary.trim()) {
    rows.push({ label: 'Client Details', value: m.clientSummary.trim() });
  }
  if (typeof m.previousOwnerEmail === 'string' && m.previousOwnerEmail.trim()) {
    rows.push({ label: 'Previous Owner', value: m.previousOwnerEmail.trim() });
  }
  if (typeof m.newOwnerEmail === 'string' && m.newOwnerEmail.trim()) {
    rows.push({ label: 'New Owner', value: m.newOwnerEmail.trim() });
  }
  if (typeof m.maskedEmail === 'string' && m.maskedEmail.trim()) {
    rows.push({ label: 'Account', value: m.maskedEmail.trim() });
  }

  rows.push({ label: 'Event Time', value: formattedTime });
  return rows;
}

export const emailLayoutService = {
  renderEmail(ctx: EmailRenderContext): RenderedEmailContent {
    const spec = getEmailEventSpec(ctx.eventType);
    const palette = TONE_PALETTE[spec.tone];
    const formattedTime = formatTimestampWithTimezone(ctx.occurredAtIso, ctx.timezone);
    const greetingName = ctx.userName?.trim() || 'Smart Switch User';
    const deviceSuffix = ctx.deviceName?.trim() ? ` – ${ctx.deviceName.trim()}` : '';
    const subject = `Smart Switch | ${ctx.customTitle?.trim() || spec.subjectPrefix}${
      ctx.customTitle ? '' : deviceSuffix
    }`;

    const description = ctx.customMessage?.trim() || spec.defaultSummary;
    const rows = buildDetailRows(ctx, formattedTime);
    const ctaUrl = buildAppCtaUrl(spec.webPath, ctx.deviceId);
    const prefsUrl = buildAppCtaUrl('/app/notifications', null);
    const supportEmail = getEnv().SUPPORT_EMAIL || 'support@smartswitch.app';

    const automationImpact =
      typeof ctx.metadata?.automationImpact === 'string'
        ? ctx.metadata.automationImpact
        : spec.automationImpact;

    const resolvedAutoMsg =
      ctx.metadata?.resolvedAutomatically === true
        ? 'Yes — the controller reported that this condition resolved automatically.'
        : ctx.metadata?.resolvedAutomatically === false
        ? 'No — condition remains active until cleared or restored.'
        : null;

    const isOtpEmail =
      ctx.eventType === 'password_reset_otp' ||
      ctx.eventType === 'registration_otp' ||
      ctx.eventType === 'login_otp';

    const otpCode =
      isOtpEmail &&
      typeof ctx.metadata?.otpCode === 'string' &&
      /^\d{6}$/.test(ctx.metadata.otpCode)
        ? ctx.metadata.otpCode
        : null;

    const otpHtml = otpCode
      ? `
        <div style="margin:20px 0;padding:20px;border-radius:10px;background:#f1f5f9;border:1px solid #cbd5e1;text-align:center;">
          <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#475569;margin-bottom:8px;">Your 6-Digit Verification Code</div>
          <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:0.28em;color:#0b192e;background:#ffffff;display:inline-block;padding:12px 22px;border-radius:8px;border:1px solid #cbd5e1;max-width:100%;box-sizing:border-box;">${escapeHtml(
            otpCode
          )}</div>
          <div style="margin-top:10px;font-size:13px;font-weight:600;color:#b45309;">Enter this code on the SMART SWITCH website. Expires in 5 minutes.</div>
          <div style="margin-top:6px;font-size:12px;color:#64748b;">Smart Switch Security Team</div>
        </div>`
      : '';

    const detailRowsHtml = rows
      .map(
        (r) => `
          <tr>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:600;color:#475569;width:40%;vertical-align:top;">${escapeHtml(
              r.label
            )}</td>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#0f172a;font-weight:500;word-break:break-word;">${escapeHtml(
              r.value
            )}</td>
          </tr>`
      )
      .join('');

    const impactHtml = automationImpact
      ? `
        <div style="margin:16px 0;padding:12px 14px;border-left:4px solid ${palette.bannerBorder};background:${palette.bannerBg};border-radius:6px;">
          <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:${palette.bannerText};margin-bottom:4px;">Automation &amp; Safety Impact</div>
          <div style="font-size:13px;line-height:1.5;color:#1e293b;">${escapeHtml(automationImpact)}</div>
          ${
            resolvedAutoMsg
              ? `<div style="font-size:12px;margin-top:6px;color:#334155;"><strong>Auto-Resolution:</strong> ${escapeHtml(
                  resolvedAutoMsg
                )}</div>`
              : ''
          }
        </div>`
      : '';

    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${escapeHtml(subject)}</title>
  <style>
    @media (prefers-color-scheme: dark) {
      .ss-outer { background-color: #0b1220 !important; }
      .ss-card { background-color: #111c30 !important; border-color: #1e293b !important; }
      .ss-body-text { color: #e2e8f0 !important; }
      .ss-muted { color: #94a3b8 !important; }
      .ss-table { background-color: #0f172a !important; border-color: #1e293b !important; }
    }
    @media only screen and (max-width: 600px) {
      .ss-pad { padding: 20px 16px !important; }
    }
  </style>
</head>
<body class="ss-outer" style="margin:0;padding:0;background-color:#f4f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="ss-outer" style="background-color:#f4f7fb;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="ss-card" style="max-width:620px;background-color:#ffffff;border:1px solid #dbe3ef;border-radius:12px;overflow:hidden;box-shadow:0 6px 24px rgba(11,25,46,0.08);">
          <!-- Header -->
          <tr>
            <td style="background:#0b192e;background-image:linear-gradient(135deg,#0b192e 0%,#13315c 100%);padding:22px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td>
                    <span style="display:inline-block;padding:4px 9px;border-radius:6px;background:#1d4ed8;color:#ffffff;font-size:11px;font-weight:800;letter-spacing:0.12em;">SMART SWITCH</span>
                    <div style="margin-top:8px;font-size:12px;color:#cbd5e1;letter-spacing:0.03em;">Intelligent Power Control &amp; Battery Protection</div>
                  </td>
                  <td align="right" style="vertical-align:top;">
                    <span style="display:inline-block;padding:5px 11px;border-radius:999px;background:${palette.badgeBg};color:${palette.badgeText};font-size:11px;font-weight:700;letter-spacing:0.04em;">${escapeHtml(
                      spec.statusLabel
                    )}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td class="ss-pad" style="padding:28px;">
              <h1 class="ss-body-text" style="margin:0 0 12px 0;font-size:21px;line-height:1.3;font-weight:800;color:#0b192e;">${escapeHtml(
                ctx.customTitle?.trim() || spec.heading
              )}</h1>
              <p class="ss-body-text" style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#1e293b;">Hello ${escapeHtml(
                greetingName
              )},</p>
              <p class="ss-body-text" style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(
                description
              )}</p>

              ${otpHtml}

              <!-- Event Telemetry / Context Table -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="ss-table" style="border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;border-collapse:collapse;margin-bottom:18px;">
                ${detailRowsHtml}
              </table>

              ${impactHtml}

              <!-- Recommended Action -->
              <div style="margin:18px 0 24px 0;padding:14px 16px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;">
                <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#0b192e;margin-bottom:5px;">Recommended Action</div>
                <div style="font-size:13.5px;line-height:1.55;color:#1e293b;">${escapeHtml(
                  spec.recommendedAction
                )}</div>
              </div>

              ${
                isOtpEmail
                  ? ''
                  : `<!-- CTA Button -->
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 8px 0;">
                <tr>
                  <td align="center" bgcolor="${palette.ctaBg}" style="border-radius:8px;">
                    <a href="${escapeHtml(
                      ctaUrl
                    )}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(
                      spec.ctaLabel
                    )}</a>
                  </td>
                </tr>
              </table>`
              }
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:18px 28px;background-color:#f8fafc;border-top:1px solid #e2e8f0;">
              <p class="ss-muted" style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#64748b;">
                Priority: <strong>${escapeHtml(spec.priority)}</strong> &bull; Category: <strong>${escapeHtml(
                  spec.category
                )}</strong> &bull; Template: <code>${escapeHtml(spec.templateId)} v${escapeHtml(
                  spec.templateVersion
                )}</code>
              </p>
              <p class="ss-muted" style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
                Support: <a href="mailto:${escapeHtml(
                  supportEmail
                )}" style="color:#1d4ed8;text-decoration:none;">${escapeHtml(
                  supportEmail
                )}</a> &bull;
                <a href="${escapeHtml(
                  prefsUrl
                )}" style="color:#1d4ed8;text-decoration:none;">Manage Email Preferences</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const textLines = [
      'SMART SWITCH — Intelligent Power Control & Battery Protection',
      '==============================================================',
      `${ctx.customTitle?.trim() || spec.heading} [${spec.statusLabel}]`,
      '',
      `Hello ${greetingName},`,
      '',
      description,
      ...(otpCode
        ? ['', `Your verification code is: ${otpCode}`, 'This code expires in 5 minutes.', '']
        : ['']),
      ...rows.map((r) => `${r.label}: ${r.value}`),
      ...(automationImpact ? ['', `Automation & Safety Impact: ${automationImpact}`] : []),
      ...(resolvedAutoMsg ? [`Auto-Resolution: ${resolvedAutoMsg}`] : []),
      '',
      `Recommended Action: ${spec.recommendedAction}`,
      ...(isOtpEmail ? [] : ['', `${spec.ctaLabel}: ${ctaUrl}`]),
      '',
      `Support: ${supportEmail}`,
      `Manage Email Preferences: ${prefsUrl}`,
      `[${spec.priority} | ${spec.category} | ${spec.templateId} v${spec.templateVersion}]`,
    ];

    return {
      templateId: spec.templateId,
      templateVersion: spec.templateVersion,
      category: spec.category,
      severity: spec.severity,
      priority: spec.priority,
      mandatory: spec.mandatory,
      cooldownSeconds: spec.cooldownSeconds,
      subject,
      heading: ctx.customTitle?.trim() || spec.heading,
      statusLabel: spec.statusLabel,
      htmlContent,
      textContent: textLines.join('\n'),
      ctaUrl,
      ctaLabel: spec.ctaLabel,
    };
  },
};
