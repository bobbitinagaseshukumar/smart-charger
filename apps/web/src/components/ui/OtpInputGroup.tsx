import React, { useRef } from 'react';

export interface OtpInputGroupProps {
  value: string;
  onChange: (nextOtp: string) => void;
  disabled?: boolean;
  label?: string;
  idPrefix?: string;
}

/**
 * Accessible 6-digit numeric OTP input group with auto-advance,
 * full-code paste / autofill distribution, backspace navigation, and arrow keys.
 */
export const OtpInputGroup: React.FC<OtpInputGroupProps> = ({
  value,
  onChange,
  disabled = false,
  label = '6-Digit Verification Code',
  idPrefix = 'otp-digit',
}) => {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const cleanDigits = value.replace(/\D/g, '').slice(0, 6);
  const digits = Array.from({ length: 6 }, (_, idx) => cleanDigits[idx] ?? '');

  const focusBox = (index: number) => {
    const clamped = Math.max(0, Math.min(5, index));
    inputRefs.current[clamped]?.focus();
    inputRefs.current[clamped]?.select();
  };

  const applyFromIndex = (startIndex: number, rawIncoming: string) => {
    const incoming = rawIncoming.replace(/\D/g, '');
    if (!incoming) {
      const next = [...digits];
      next[startIndex] = '';
      onChange(next.join(''));
      return;
    }

    if (incoming.length >= 6) {
      const pasted = incoming.slice(0, 6);
      onChange(pasted);
      focusBox(5);
      return;
    }

    const next = [...digits];
    let cursor = startIndex;
    for (const ch of incoming) {
      if (cursor > 5) break;
      next[cursor] = ch;
      cursor += 1;
    }
    onChange(next.join(''));
    focusBox(Math.min(5, cursor));
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[idx]) {
        const next = [...digits];
        next[idx] = '';
        onChange(next.join(''));
      } else if (idx > 0) {
        const next = [...digits];
        next[idx - 1] = '';
        onChange(next.join(''));
        focusBox(idx - 1);
      }
      return;
    }
    if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      focusBox(idx - 1);
    } else if (e.key === 'ArrowRight' && idx < 5) {
      e.preventDefault();
      focusBox(idx + 1);
    }
  };

  return (
    <div className="field" style={{ marginBottom: 8 }}>
      <label htmlFor={`${idPrefix}-0`} className="field-label">
        {label}
      </label>
      <div className="otp-boxes-grid" role="group" aria-label={label}>
        {digits.map((digit, idx) => (
          <input
            key={idx}
            ref={(el) => {
              inputRefs.current[idx] = el;
            }}
            id={`${idPrefix}-${idx}`}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={idx === 0 ? 'one-time-code' : 'off'}
            aria-label={`Verification digit ${idx + 1} of 6`}
            className="otp-box-input"
            disabled={disabled}
            value={digit}
            onChange={(e) => applyFromIndex(idx, e.target.value)}
            onPaste={(e) => {
              e.preventDefault();
              const text = e.clipboardData.getData('text');
              applyFromIndex(idx, text);
            }}
            onKeyDown={(e) => handleKeyDown(idx, e)}
          />
        ))}
      </div>
    </div>
  );
};
