import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BatteryCharging,
  Bluetooth,
  CheckCircle2,
  ChevronRight,
  Clock,
  ShieldCheck,
  Smartphone,
  Wifi,
  Zap,
} from 'lucide-react';
import { validateThresholdRule } from '@smart-switch/shared-types';
import { ScrollReveal, type RevealDirection } from '../../components';

const BENEFIT_REVEAL_DIRS: RevealDirection[] = ['left', 'bottom', 'right', 'left', 'top', 'right'];

export const HomePage: React.FC = () => {
  const [demoStart, setDemoStart] = useState(20);
  const [demoStop, setDemoStop] = useState(85);
  const [sampleBattery, setSampleBattery] = useState(19);
  const validation = validateThresholdRule(demoStart, demoStop);

  const demoPowerState =
    !validation.valid
      ? 'Invalid Rule'
      : sampleBattery <= demoStart
      ? 'Charging ON'
      : sampleBattery >= demoStop
      ? 'Charging OFF'
      : 'Hysteresis Hold (Maintains Last State)';

  return (
    <div>
      {/* Hero Section */}
      <section className="hero-section">
        <div className="container hero-grid">
          <ScrollReveal direction="left" immediate>
            <div>
              <div className="hero-eyebrow">
                <Zap size={14} /> Commercial Smart Charging Control Ecosystem
              </div>
              <h1 className="hero-title">
                Automated power switching built around battery longevity.
              </h1>
              <p className="hero-desc">
                SMART SWITCH pairs a safety-enforced physical charging controller with native
                Android &amp; iOS apps and a cloud dashboard. Automatically begin charging at 20%,
                cut power at 85%, or control outlets locally via Bluetooth and remotely over Wi-Fi.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <ScrollReveal inline direction="left" immediate>
                  <Link to="/register" className="btn btn-primary btn-lg">
                    Create Account <ChevronRight size={18} />
                  </Link>
                </ScrollReveal>
                <ScrollReveal inline direction="bottom" delayMs={60} immediate>
                  <Link to="/how-it-works" className="btn btn-outline btn-lg">
                    See How It Works
                  </Link>
                </ScrollReveal>
              </div>
            </div>
          </ScrollReveal>

          {/* Interactive Conceptual Charging Threshold Walkthrough */}
          <ScrollReveal direction="right" delayMs={70} immediate>
            <div className="card" style={{ padding: 'clamp(16px, 3.5vw, 24px)' }}>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Interactive Automation Logic Walkthrough</h2>
                  <p className="card-subtitle">
                    Conceptual rule behavior preview (not connected to live hardware)
                  </p>
              </div>
              <span className="badge badge-info">Conceptual</span>
            </div>

            <div className="grid-2" style={{ gap: 12, marginBottom: 14 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="demo-start">
                  Start at: {demoStart}%
                </label>
                <input
                  id="demo-start"
                  type="range"
                  min={5}
                  max={80}
                  value={demoStart}
                  onChange={(e) => setDemoStart(Number(e.target.value))}
                  className="range-slider"
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="demo-stop">
                  Stop at: {demoStop}%
                </label>
                <input
                  id="demo-stop"
                  type="range"
                  min={20}
                  max={100}
                  value={demoStop}
                  onChange={(e) => setDemoStop(Number(e.target.value))}
                  className="range-slider"
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="demo-battery">
                Example Phone Battery Level: {sampleBattery}%
              </label>
              <input
                id="demo-battery"
                type="range"
                min={0}
                max={100}
                value={sampleBattery}
                onChange={(e) => setSampleBattery(Number(e.target.value))}
                className="range-slider"
              />
            </div>

            <div
              style={{
                padding: 14,
                borderRadius: 10,
                background: 'var(--surface-muted)',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Expected Switch Decision:
              </span>
              <strong style={{ fontSize: 14, color: 'var(--accent)' }}>{demoPowerState}</strong>
            </div>
            {!validation.valid && (
              <p className="field-error" style={{ marginTop: 8 }}>
                {Object.values(validation.errors)[0]}
              </p>
            )}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Core Product Benefits */}
      <section className="section section-muted">
        <div className="container">
          <ScrollReveal direction="top">
            <div style={{ maxWidth: 640, marginBottom: 36 }}>
              <h2 style={{ margin: '0 0 10px', fontSize: 28 }}>Why SMART SWITCH</h2>
              <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                Designed as a complete hardware-software ecosystem with dual connectivity and
                local fail-safe execution.
              </p>
            </div>
          </ScrollReveal>
          <div className="grid-3">
            {[
              {
                icon: BatteryCharging,
                title: 'Threshold Automation (20%–85%)',
                desc: 'Automatically engages power at your lower limit and disconnects at your upper ceiling with built-in hysteresis.',
              },
              {
                icon: Bluetooth,
                title: 'Nearby Bluetooth Low Energy',
                desc: 'Pair securely via QR code, provision Wi-Fi credentials, and control switches directly even without internet access.',
              },
              {
                icon: Wifi,
                title: 'Remote Wi-Fi Cloud Control',
                desc: 'Monitor device connectivity, switch power manually, and sync rules from anywhere over encrypted WebSockets.',
              },
              {
                icon: Clock,
                title: 'Autonomous Schedules & Timers',
                desc: 'Time windows and countdown durations execute directly on the physical controller even if your phone is off.',
              },
              {
                icon: Smartphone,
                title: 'Native Android & iOS Apps',
                desc: 'Built in React Native with OS-aware battery telemetry, QR onboarding, push alerts, and charging history.',
              },
              {
                icon: ShieldCheck,
                title: 'Hardware-First Safety',
                desc: 'Physical watchdog timers, safe power-restore defaults, and stale-telemetry cutoffs protect connected devices.',
              },
            ].map((item, idx) => {
              const Icon = item.icon;
              return (
                <ScrollReveal
                  key={item.title}
                  direction={BENEFIT_REVEAL_DIRS[idx % BENEFIT_REVEAL_DIRS.length]}
                  delayMs={(idx % 3) * 75}
                >
                  <div className="card">
                    <div
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 10,
                        background: 'var(--accent-soft)',
                        color: 'var(--accent)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginBottom: 14,
                      }}
                    >
                      <Icon size={20} />
                    </div>
                    <h3 className="card-title" style={{ marginBottom: 8 }}>
                      {item.title}
                    </h3>
                    <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
                      {item.desc}
                    </p>
                  </div>
                </ScrollReveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Mobile App Preview & Dual Connectivity */}
      <section className="section">
        <div className="container grid-2" style={{ alignItems: 'center', gap: 36 }}>
          <ScrollReveal direction="left">
            <div>
              <h2 style={{ margin: '0 0 12px', fontSize: 28 }}>
                Purpose-Built Mobile &amp; Web Control
              </h2>
              <p style={{ color: 'var(--text-secondary)', marginBottom: 20 }}>
                Use the React Native mobile app for QR onboarding, Bluetooth provisioning, and
                battery-driven automation, and use the Vercel-hosted web dashboard for multi-device
                oversight and history.
              </p>
              <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 24px', display: 'grid', gap: 10 }}>
                {[
                  'Explicit battery reading provenance (live OS vs. last reported vs. unavailable)',
                  'Hardware-confirmed ON/OFF command acknowledgements',
                  'Instant fallback between Wi-Fi Cloud and local BLE',
                  'Transparent schedule disclaimers and safety warnings',
                ].map((pt) => (
                  <li key={pt} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                    <CheckCircle2 size={18} color="var(--success)" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
              <ScrollReveal inline direction="bottom" delayMs={80}>
                <Link to="/features" className="btn btn-secondary">
                  Explore All Features
                </Link>
              </ScrollReveal>
            </div>
          </ScrollReveal>

          <ScrollReveal direction="right" delayMs={90}>
            <div className="card" style={{ padding: 24 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
              MOBILE CONTROL INTERFACE PREVIEW
            </div>
            <div
              style={{
                border: '1px solid var(--border)',
                borderRadius: 14,
                padding: 18,
                background: 'var(--bg)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
                <strong>Desk Charger Unit</strong>
                <span className="badge badge-info">BLE + Wi-Fi Ready</span>
              </div>
              <div className="grid-2" style={{ gap: 10, marginBottom: 14 }}>
                <div className="card" style={{ padding: 12 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Start Rule</div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>20%</div>
                </div>
                <div className="card" style={{ padding: 12 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Stop Rule</div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>85%</div>
                </div>
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Commands wait for explicit hardware acknowledgement before displaying confirmed
                power state.
              </div>
            </div>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Security & FAQ Teaser */}
      <section className="section section-muted">
        <div className="container grid-2">
          <ScrollReveal direction="left">
            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 8 }}>
                Electrical Safety &amp; Cybersecurity
              </h3>
              <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 16 }}>
                Commands require cryptographic signatures, expiration timestamps, and replay
                protection. On power restoration or telemetry loss, the controller enforces safe
                fallback states independently of the mobile app.
              </p>
              <ScrollReveal inline direction="bottom" delayMs={60}>
                <Link to="/security" className="btn btn-outline btn-sm">
                  Read Safety Architecture
                </Link>
              </ScrollReveal>
            </div>
          </ScrollReveal>
          <ScrollReveal direction="right" delayMs={80}>
            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 8 }}>
                Frequently Asked Questions
              </h3>
              <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 16 }}>
                Learn how Android Foreground Services, iOS Shortcuts integration, and hardware-local
                timers work together cleanly within mobile OS policies.
              </p>
              <ScrollReveal inline direction="bottom" delayMs={100}>
                <Link to="/faq" className="btn btn-outline btn-sm">
                  View All FAQs
                </Link>
              </ScrollReveal>
            </div>
          </ScrollReveal>
        </div>
      </section>
    </div>
  );
};
