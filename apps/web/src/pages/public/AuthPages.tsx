import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppButton, AppInput } from '../../components';
import { useAuth } from '../../context/AuthContext';
import { webServices } from '../../services/webServices';

export const LoginPage: React.FC = () => {
  const { login, loginWithGoogle, isLoading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    const res = await loginWithGoogle();
    if (res.ok) {
      navigate('/app');
    } else {
      setErrorMsg(res.error.message);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email.includes('@') || password.length < 8) {
      setErrorMsg('Enter a valid email address and a password of at least 8 characters.');
      return;
    }
    const res = await login({ email: email.trim(), password });
    if (res.ok) {
      navigate('/app');
    } else {
      setErrorMsg(res.error.message);
    }
  };

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 440 }}>
        <div className="card" style={{ padding: 28 }}>
          <h1 style={{ margin: '0 0 6px', fontSize: 24 }}>Sign in to SMART SWITCH</h1>
          <p style={{ margin: '0 0 20px', fontSize: 14, color: 'var(--text-muted)' }}>
            Access your devices, automation rules, and charging history.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <AppInput
              label="Email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <AppInput
              label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {errorMsg && (
              <div role="alert" className="field-error" style={{ marginBottom: 14 }}>
                {errorMsg}
              </div>
            )}
            <AppButton type="submit" loading={isLoading} style={{ width: '100%' }}>
              Sign In
            </AppButton>
          </form>

          <div style={{ margin: '14px 0', textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
            OR
          </div>

          <AppButton
            type="button"
            variant="outline"
            loading={isLoading}
            onClick={() => void handleGoogleSignIn()}
            style={{ width: '100%' }}
          >
            Continue with Google
          </AppButton>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: 18,
              fontSize: 13,
              color: 'var(--accent)',
            }}
          >
            <Link to="/forgot-password">Forgot password?</Link>
            <Link to="/register">Create account</Link>
          </div>
        </div>
      </div>
    </section>
  );
};

export const RegisterPage: React.FC = () => {
  const { register, loginWithGoogle, isLoading } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!email.includes('@')) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    const res = await register({
      fullName: fullName.trim(),
      email: email.trim(),
      password,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });

    if (res.ok) {
      setSuccessMsg(res.data.message);
    } else {
      setErrorMsg(res.error.message);
    }
  };

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 460 }}>
        <div className="card" style={{ padding: 28 }}>
          <h1 style={{ margin: '0 0 6px', fontSize: 24 }}>Create your SMART SWITCH account</h1>
          <p style={{ margin: '0 0 20px', fontSize: 14, color: 'var(--text-muted)' }}>
            Manage multiple charging controllers across mobile and web.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <AppInput
              label="Full Name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
            <AppInput
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <AppInput
              label="Password"
              type="password"
              hint="Minimum 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <AppInput
              label="Confirm Password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />

            {errorMsg && (
              <div role="alert" className="field-error" style={{ marginBottom: 14 }}>
                {errorMsg}
              </div>
            )}
            {successMsg && (
              <div style={{ fontSize: 13, color: 'var(--success)', marginBottom: 14 }}>
                {successMsg}
              </div>
            )}

            <AppButton type="submit" loading={isLoading} style={{ width: '100%' }}>
              Create Account
            </AppButton>
          </form>

          <div style={{ margin: '14px 0', textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
            OR
          </div>

          <AppButton
            type="button"
            variant="outline"
            loading={isLoading}
            onClick={async () => {
              setErrorMsg(null);
              const res = await loginWithGoogle();
              if (res.ok) navigate('/app');
              else setErrorMsg(res.error.message);
            }}
            style={{ width: '100%' }}
          >
            Continue with Google
          </AppButton>

          <div style={{ marginTop: 18, fontSize: 13, textAlign: 'center' }}>
            Already registered?{' '}
            <Link to="/login" style={{ color: 'var(--accent)', fontWeight: 600 }}>
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!email.includes('@')) {
      setFeedback({ type: 'error', text: 'Enter a valid email address.' });
      return;
    }
    setLoading(true);
    const res = await webServices.auth.forgotPassword({ email: email.trim() });
    setLoading(false);
    if (res.ok) {
      setFeedback({ type: 'success', text: res.data.message });
    } else {
      setFeedback({ type: 'error', text: res.error.message });
    }
  };

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 440 }}>
        <div className="card" style={{ padding: 28 }}>
          <h1 style={{ margin: '0 0 6px', fontSize: 24 }}>Password Recovery</h1>
          <p style={{ margin: '0 0 20px', fontSize: 14, color: 'var(--text-muted)' }}>
            Enter your account email to receive a password reset link.
          </p>
          <form onSubmit={handleSubmit} noValidate>
            <AppInput
              label="Account Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            {feedback && (
              <p
                role={feedback.type === 'error' ? 'alert' : 'status'}
                style={{
                  fontSize: 13,
                  color: feedback.type === 'error' ? 'var(--danger)' : 'var(--success)',
                }}
              >
                {feedback.text}
              </p>
            )}
            <AppButton type="submit" loading={loading} style={{ width: '100%' }}>
              Send Reset Instructions
            </AppButton>
          </form>
          <div style={{ marginTop: 16, fontSize: 13 }}>
            <Link to="/login" style={{ color: 'var(--accent)' }}>
              Back to Login
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
};
