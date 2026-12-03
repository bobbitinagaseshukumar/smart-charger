import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export interface AppInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
  showPasswordToggle?: boolean;
}

export const AppInput: React.FC<AppInputProps> = ({
  label,
  error,
  hint,
  id,
  type,
  showPasswordToggle,
  className = '',
  ...rest
}) => {
  const inputId = id ?? `input-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const isPasswordField = type === 'password' || Boolean(showPasswordToggle);
  const [revealed, setRevealed] = useState(false);
  const effectiveType = isPasswordField ? (revealed ? 'text' : 'password') : type;

  return (
    <div className="field">
      <label htmlFor={inputId} className="field-label">
        {label}
      </label>
      {isPasswordField ? (
        <div className="password-input-wrap">
          <input
            id={inputId}
            type={effectiveType}
            aria-invalid={Boolean(error)}
            className={`input ${error ? 'input-error' : ''} ${className}`.trim()}
            {...rest}
          />
          <button
            type="button"
            className="password-toggle-btn"
            aria-label={revealed ? `Hide ${label}` : `Show ${label}`}
            aria-pressed={revealed}
            onClick={() => setRevealed((prev) => !prev)}
          >
            {revealed ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      ) : (
        <input
          id={inputId}
          type={effectiveType}
          aria-invalid={Boolean(error)}
          className={`input ${error ? 'input-error' : ''} ${className}`.trim()}
          {...rest}
        />
      )}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="field-hint">{hint}</span>
      ) : null}
    </div>
  );
};
