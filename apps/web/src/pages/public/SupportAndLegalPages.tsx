import React, { useState } from 'react';
import { AppButton, AppInput } from '../../components';

export const SupportPage: React.FC = () => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) {
      setStatusMsg('Please complete all fields before submitting.');
      return;
    }
    setStatusMsg(
      'Support submission interface is ready. Connect the backend support endpoint in Phase 3 to dispatch tickets.'
    );
  };

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 680 }}>
        <h1 style={{ margin: '0 0 8px', fontSize: 32 }}>Contact &amp; Support</h1>
        <p style={{ color: 'var(--text-secondary)', marginBottom: 24 }}>
          Need assistance with pairing, Wi-Fi setup, or safety rules? Send our engineering support
          team a message.
        </p>

        <form className="card" onSubmit={handleSubmit}>
          <AppInput label="Full Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <AppInput
            label="Email Address"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <div className="field">
            <label htmlFor="support-msg" className="field-label">
              How can we help?
            </label>
            <textarea
              id="support-msg"
              rows={4}
              className="textarea"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
            />
          </div>
          {statusMsg && (
            <p style={{ fontSize: 13, color: 'var(--info)', marginBottom: 14 }}>{statusMsg}</p>
          )}
          <AppButton type="submit">Submit Request</AppButton>
        </form>
      </div>
    </section>
  );
};

export const PrivacyPage: React.FC = () => (
  <section className="section">
    <div className="container" style={{ maxWidth: 780 }}>
      <h1>Privacy Policy</h1>
      <p style={{ color: 'var(--text-secondary)' }}>
        SMART SWITCH collects only the account details, device identifiers, charging automation
        rules, and activity logs required to operate your registered charging controllers.
      </p>
      <div className="card" style={{ marginTop: 20 }}>
        <h2 className="card-title">Key Privacy Guarantees</h2>
        <ul style={{ color: 'var(--text-secondary)', fontSize: 14 }}>
          <li>Home Wi-Fi passwords are sent directly to your device over encrypted BLE and are never stored in cloud databases.</li>
          <li>Phone battery percentages are processed strictly to evaluate your configured charging automation rules.</li>
          <li>Row Level Security isolates your devices, history, and notifications to your authenticated account.</li>
        </ul>
      </div>
    </div>
  </section>
);

export const TermsPage: React.FC = () => (
  <section className="section">
    <div className="container" style={{ maxWidth: 780 }}>
      <h1>Terms &amp; Conditions</h1>
      <p style={{ color: 'var(--text-secondary)' }}>
        SMART SWITCH is an auxiliary charging power control system. Users must use certified
        chargers and cables rated for their devices and never exceed electrical load ratings of the
        physical SMART SWITCH hardware.
      </p>
      <div className="card" style={{ marginTop: 20 }}>
        <h2 className="card-title">Operational Disclaimers</h2>
        <ul style={{ color: 'var(--text-secondary)', fontSize: 14 }}>
          <li>Percentage-based automation relies on smartphone OS battery telemetry and connectivity.</li>
          <li>Scheduled windows control power supply timing only and do not guarantee a specific battery percentage.</li>
          <li>Do not tamper with hardware enclosures or bypass thermal/overcurrent protections.</li>
        </ul>
      </div>
    </div>
  </section>
);
