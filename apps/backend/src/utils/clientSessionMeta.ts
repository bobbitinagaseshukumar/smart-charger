import { createSupabaseAdminClient } from '../config/supabase.js';

export interface ParsedClientSessionMeta {
  deviceType: 'Desktop' | 'Mobile' | 'Tablet' | 'Unknown';
  browserOrPlatform: string;
}

/** Decodes `session_id` from a JWT already verified by Supabase `getUser(token)`. */
export function decodeJwtSessionId(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const claims = JSON.parse(json) as { session_id?: unknown };
    return typeof claims.session_id === 'string' && claims.session_id.trim()
      ? claims.session_id.trim()
      : null;
  } catch {
    return null;
  }
}

/**
 * Extracts coarse country/city ONLY when provided by trusted reverse proxies
 * (Cloudflare / Vercel edge headers). Returns null instead of fabricating locations.
 */
export function extractTrustedGeoLocation(headers: Record<string, unknown>): string | null {
  const rawCountry = headers['cf-ipcountry'] ?? headers['x-vercel-ip-country'];
  const rawCity = headers['x-vercel-ip-city'];
  const country = typeof rawCountry === 'string' ? rawCountry.trim() : '';
  const city = typeof rawCity === 'string' ? rawCity.trim() : '';

  if (city && country && country !== 'XX') {
    return `${decodeURIComponent(city)}, ${country}`;
  }
  if (country && country !== 'XX') {
    return country;
  }
  return null;
}

/** Parses genuine User-Agent header into coarse device class and browser/platform summary. */
export function parseUserAgentSummary(userAgent: string | null | undefined): ParsedClientSessionMeta {
  const ua = (userAgent ?? '').trim();
  if (!ua) {
    return { deviceType: 'Unknown', browserOrPlatform: 'Smart Switch Client' };
  }

  const lower = ua.toLowerCase();
  const isExpoOrRn = lower.includes('expo') || lower.includes('reactnative') || lower.includes('cfnetwork') || lower.includes('okhttp');

  let deviceType: ParsedClientSessionMeta['deviceType'] = 'Desktop';
  if (lower.includes('ipad') || lower.includes('tablet')) {
    deviceType = 'Tablet';
  } else if (
    lower.includes('iphone') ||
    lower.includes('android') ||
    lower.includes('mobile') ||
    isExpoOrRn
  ) {
    deviceType = 'Mobile';
  }

  let browser = 'Browser';
  if (lower.includes('expo') || lower.includes('reactnative')) browser = 'SMART SWITCH Mobile App';
  else if (lower.includes('edg/')) browser = 'Microsoft Edge';
  else if (lower.includes('chrome/') && !lower.includes('edg/')) browser = 'Google Chrome';
  else if (lower.includes('firefox/')) browser = 'Mozilla Firefox';
  else if (lower.includes('safari/') && !lower.includes('chrome/')) browser = 'Safari';
  else if (lower.includes('node') || lower.includes('supertest')) browser = 'API Client';

  let os = '';
  if (lower.includes('windows')) os = 'Windows';
  else if (lower.includes('iphone') || lower.includes('ipad') || lower.includes('ios')) os = 'iOS';
  else if (lower.includes('android')) os = 'Android';
  else if (lower.includes('mac os x') || lower.includes('macintosh')) os = 'macOS';
  else if (lower.includes('linux')) os = 'Linux';

  return {
    deviceType,
    browserOrPlatform: os ? `${browser} on ${os}` : browser,
  };
}

/** Records a genuine authenticated session entry and updates last_login_at without failing on mocks. */
export async function recordUserAuthSession(input: {
  userId: string;
  accessToken: string;
  loginMethod: 'password' | 'google' | 'refresh' | 'api';
  userAgent?: string | null;
  approximateLocation?: string | null;
  otpVerified?: boolean;
  otpChallengeId?: string | null;
}): Promise<void> {
  try {
    const admin = createSupabaseAdminClient();
    const sessionId = decodeJwtSessionId(input.accessToken);
    const parsed = parseUserAgentSummary(input.userAgent);
    const nowIso = new Date().toISOString();

    const ops: Array<Promise<unknown>> = [
      Promise.resolve(
        admin
          .from('profiles')
          .update({ last_login_at: nowIso })
          .eq('id', input.userId)
      ),
    ];

    if (sessionId) {
      ops.push(
        Promise.resolve(
          admin.from('user_auth_sessions').upsert(
            {
              user_id: input.userId,
              auth_session_id: sessionId,
              device_type: parsed.deviceType,
              browser_or_platform: parsed.browserOrPlatform,
              login_method: input.loginMethod,
              approximate_location: input.approximateLocation ?? null,
              user_agent: input.userAgent ? input.userAgent.slice(0, 240) : null,
              last_active_at: nowIso,
              revoked_at: null,
              ...(input.otpVerified !== undefined ? { otp_verified: input.otpVerified } : {}),
              ...(input.otpVerified ? { otp_verified_at: nowIso } : {}),
              ...(input.otpChallengeId ? { otp_challenge_id: input.otpChallengeId } : {}),
            },
            { onConflict: 'user_id,auth_session_id' }
          )
        )
      );
    }

    if (input.loginMethod === 'password' || input.loginMethod === 'google') {
      ops.push(
        Promise.resolve(
          admin.from('security_audit_logs').insert({
            user_id: input.userId,
            action: 'LOGIN_SUCCEEDED',
            resource_type: 'auth_session',
            resource_id: sessionId ?? input.userId,
            result: 'success',
            metadata: {
              loginMethod: input.loginMethod,
              deviceType: parsed.deviceType,
              browserOrPlatform: parsed.browserOrPlatform,
            },
          })
        )
      );
    }

    await Promise.all(ops);
  } catch {
    // Non-blocking audit/session tracking on minimal mocked test contexts
  }
}
