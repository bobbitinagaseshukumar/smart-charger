import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AppButton, AppInput, ScrollReveal } from '../../components';
import { webServices } from '../../services/webServices';

export const SupportPage: React.FC = () => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<'general' | 'pairing' | 'bluetooth' | 'wifi' | 'safety_fault'>('general');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setErrorMsg(null);
    if (!name.trim() || !email.trim() || !message.trim()) {
      setErrorMsg('Please complete all fields before submitting.');
      return;
    }
    setSubmitting(true);
    const res = await webServices.support.submitPublicTicket({
      name: name.trim(),
      email: email.trim(),
      subject: subject.trim() || 'Contact & Support Request',
      category,
      message: message.trim(),
    });
    setSubmitting(false);

    if (res.ok) {
      setStatusMsg(
        `Ticket ${res.data.ticketNumber} submitted (${res.data.status}). Sign in anytime to attach diagnostics or track replies in My Support Tickets.`
      );
      setSubject('');
      setMessage('');
    } else {
      setErrorMsg(res.error.message || 'Unable to submit support request.');
    }
  };

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 680 }}>
        <ScrollReveal direction="top" immediate>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <h1 style={{ margin: '0 0 8px', fontSize: 32 }}>Contact &amp; Support</h1>
            <ScrollReveal inline direction="right" immediate>
              <Link to="/help" className="btn btn-outline btn-sm">Browse Help Center</Link>
            </ScrollReveal>
          </div>
          <p style={{ color: 'var(--text-secondary)', marginBottom: 24 }}>
            Need assistance with pairing, Wi-Fi setup, or safety rules? Submit a real tracked ticket to our support engineering team.
          </p>
        </ScrollReveal>

        <ScrollReveal direction="bottom" delayMs={60} immediate>
          <form className="card" onSubmit={handleSubmit}>
            <AppInput label="Full Name" value={name} onChange={(e) => setName(e.target.value)} required />
            <AppInput label="Email Address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <AppInput label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} required />
            <div className="field">
              <label htmlFor="pub-sup-cat" className="field-label">Category</label>
              <select
                id="pub-sup-cat"
                className="select"
                value={category}
                onChange={(e) => setCategory(e.target.value as typeof category)}
              >
                <option value="general">General Question</option>
                <option value="pairing">Device Pairing</option>
                <option value="bluetooth">Bluetooth Connection</option>
                <option value="wifi">Wi-Fi Connection</option>
                <option value="safety_fault">Hardware Safety Concern</option>
              </select>
            </div>
            {category === 'safety_fault' && (
              <div style={{ padding: 10, borderRadius: 8, background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 12, marginBottom: 12 }}>
                Safety Warning: Unplug energized hardware immediately if you detect overheating, smoke, or physical damage. Never bypass controller safety protections.
              </div>
            )}
            <div className="field">
              <label htmlFor="support-msg" className="field-label">How can we help?</label>
              <textarea
                id="support-msg"
                rows={4}
                className="textarea"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
              />
            </div>
            {errorMsg && <p role="alert" style={{ fontSize: 13, color: 'var(--danger)', marginBottom: 12 }}>{errorMsg}</p>}
            {statusMsg && <p style={{ fontSize: 13, color: 'var(--success)', marginBottom: 12 }}>{statusMsg}</p>}
            <AppButton type="submit" loading={submitting}>Submit Support Ticket</AppButton>
          </form>
        </ScrollReveal>
      </div>
    </section>
  );
};

export const PrivacyPage: React.FC = () => (
  <section className="section">
    <div className="container" style={{ maxWidth: 820 }}>
      <ScrollReveal direction="top" immediate>
        <h1>Privacy &amp; Data Protection Policy</h1>
        <p style={{ color: 'var(--text-secondary)' }}>
          SMART SWITCH processes only the account details, physical device metadata, charging
          automation configurations, safety logs, and support records needed to operate your registered
          smart charging controllers securely and transparently.
        </p>
      </ScrollReveal>

      <ScrollReveal direction="left" delayMs={60} immediate>
        <div className="card" style={{ marginTop: 20 }}>
          <h2 className="card-title">1. Data Collected &amp; Operational Purpose</h2>
          <ul style={{ color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.65 }}>
            <li><strong>Account Profile:</strong> Name, verified email address, optional phone number, timezone, and UI preferences for authentication, security alerts, and localization.</li>
            <li><strong>Device &amp; Telemetry Data:</strong> Hardware identifiers, model/revision, firmware version, relay state, voltage/current readings (only when reported by hardware sensors), and smartphone battery percentage reported by OS APIs to run automation rules.</li>
            <li><strong>Notifications &amp; Email Preferences:</strong> In-app, push, and Brevo transactional email delivery records subject to your configurable preferences (critical safety &amp; account security alerts cannot be silently disabled).</li>
            <li><strong>Support &amp; Diagnostic Bundles:</strong> User-submitted support messages, private Storage file attachments, and redacted device health snapshots.</li>
          </ul>
        </div>
      </ScrollReveal>

      <ScrollReveal direction="right" delayMs={80}>
        <div className="card" style={{ marginTop: 16 }}>
          <h2 className="card-title">2. Privacy Boundaries &amp; Honest Technical Protections</h2>
          <ul style={{ color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.65 }}>
            <li><strong>Home Wi-Fi Credentials:</strong> Wi-Fi passwords entered during local BLE provisioning are transmitted directly from the mobile app to the hardware controller and are <strong>never saved</strong> in cloud databases, logs, or analytics.</li>
            <li><strong>No Password Storage in App DB:</strong> Authentication and password hashes are managed exclusively through Supabase Auth; plaintext passwords and OTP codes are never logged or stored.</li>
            <li><strong>Row Level Security &amp; Private Files:</strong> PostgreSQL RLS isolates user profiles, devices, sessions, notifications, and support tickets by authenticated user ID; avatars, support attachments, and firmware binaries live in private Storage buckets accessed via short-lived signed URLs.</li>
            <li><strong>Third-Party Processors:</strong> We rely on Supabase (Auth, PostgreSQL, Storage), Brevo (transactional email delivery), Firebase/Expo Push (notifications &amp; optional Google sign-in), and Render/Vercel (application hosting).</li>
          </ul>
        </div>
      </ScrollReveal>

      <ScrollReveal direction="bottom" delayMs={80}>
        <div className="card" style={{ marginTop: 16 }}>
          <h2 className="card-title">3. Retention, Export &amp; Account Deletion Rights</h2>
          <ul style={{ color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.65 }}>
            <li><strong>Personal Data Export:</strong> Authenticated users can download a structured JSON copy of their profile, devices, sessions, preferences, notifications, and support records anytime from <Link to="/app/security">Account Security</Link> (<code>GET /api/me/export</code>).</li>
            <li><strong>Telemetry Retention:</strong> Routine high-frequency telemetry is scoped to a configurable retention window (default 90 days), while security audit logs and hardware fault safety history are retained or anonymized as required for product safety and operational integrity.</li>
            <li><strong>Account Deletion:</strong> Reauthenticated account deletion revokes active sessions, deletes your profile and Supabase Auth record, deletes your private avatar, and safely unbinds registered physical hardware switches back to <code>unclaimed</code> with relays commanded <code>OFF</code>.</li>
          </ul>
        </div>
      </ScrollReveal>
    </div>
  </section>
);

export const TermsPage: React.FC = () => (
  <section className="section">
    <div className="container" style={{ maxWidth: 780 }}>
      <ScrollReveal direction="top" immediate>
        <h1>Terms &amp; Conditions</h1>
        <p style={{ color: 'var(--text-secondary)' }}>
          SMART SWITCH is an auxiliary charging power control system. Users must use certified
          chargers and cables rated for their devices and never exceed electrical load ratings of the
          physical SMART SWITCH hardware.
        </p>
      </ScrollReveal>
      <ScrollReveal direction="bottom" delayMs={70} immediate>
        <div className="card" style={{ marginTop: 20 }}>
          <h2 className="card-title">Operational Disclaimers</h2>
          <ul style={{ color: 'var(--text-secondary)', fontSize: 14 }}>
            <li>Percentage-based automation relies on smartphone OS battery telemetry and connectivity.</li>
            <li>Scheduled windows control power supply timing only and do not guarantee a specific battery percentage.</li>
            <li>Do not tamper with hardware enclosures or bypass thermal/overcurrent protections.</li>
          </ul>
        </div>
      </ScrollReveal>
    </div>
  </section>
);
