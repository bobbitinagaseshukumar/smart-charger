import type { PasswordPolicyChecks, PasswordStrengthResult } from '@smart-switch/shared-types';

/**
 * Evaluates a candidate password against Smart Switch minimum entropy rules.
 * Kept self-contained in backend runtime (using type-only imports from shared-types)
 * because shared-types ships uncompiled TypeScript sources for frontend bundlers.
 */
export function evaluatePasswordPolicy(password: string): PasswordStrengthResult {
  const checks: PasswordPolicyChecks = {
    minLength: password.length >= 6,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };

  const errors: string[] = [];
  if (!checks.minLength) errors.push('Minimum 6 characters');

  const score = Object.values(checks).filter(Boolean).length;
  const label: PasswordStrengthResult['label'] =
    !checks.minLength ? 'Weak' : score <= 2 ? 'Fair' : score <= 4 ? 'Good' : 'Strong';

  return {
    valid: errors.length === 0,
    score,
    label,
    checks,
    errors,
  };
}

/** Masks the local part of an email address for safe UI & audit display. */
export function maskEmailAddress(email: string): string {
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}
