import React from 'react';
import { Link } from 'react-router-dom';
import { Bluetooth, Cpu, Lock, ShieldAlert, Smartphone, Wifi } from 'lucide-react';
import { ScrollReveal, type RevealDirection } from '../../components';

const GRID_DIRECTIONS: RevealDirection[] = ['left', 'bottom', 'right', 'left', 'top', 'right'];

const PageHero: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => (
  <section className="section section-muted" style={{ padding: '48px 0' }}>
    <div className="container">
      <ScrollReveal direction="top" immediate>
        <h1 style={{ margin: '0 0 10px', fontSize: 34, letterSpacing: '-0.02em' }}>{title}</h1>
        <p style={{ margin: 0, fontSize: 16, color: 'var(--text-secondary)', maxWidth: 680 }}>
          {subtitle}
        </p>
      </ScrollReveal>
    </div>
  </section>
);

export const ProductPage: React.FC = () => (
  <div>
    <PageHero
      title="SMART SWITCH Product Overview"
      subtitle="A commercial intelligent charging controller uniting hardware power switching, mobile battery telemetry, Bluetooth provisioning, and cloud control."
    />
    <section className="section">
      <div className="container grid-3">
        <ScrollReveal direction="left">
          <div className="card">
            <Cpu size={22} color="var(--accent)" />
            <h3 className="card-title" style={{ marginTop: 12 }}>Physical Controller</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              Dedicated switching hardware with local non-volatile rule storage, hardware watchdog,
              and safe power-restoration defaults.
            </p>
          </div>
        </ScrollReveal>
        <ScrollReveal direction="bottom" delayMs={70}>
          <div className="card">
            <Smartphone size={22} color="var(--accent)" />
            <h3 className="card-title" style={{ marginTop: 12 }}>React Native Mobile App</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              QR onboarding, BLE pairing, Wi-Fi setup, manual switching, and OS-integrated battery
              threshold triggers for Android &amp; iOS.
            </p>
          </div>
        </ScrollReveal>
        <ScrollReveal direction="right" delayMs={140}>
          <div className="card">
            <Wifi size={22} color="var(--accent)" />
            <h3 className="card-title" style={{ marginTop: 12 }}>Cloud &amp; Web Portal</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              Manage multiple units, inspect charging history, configure schedules, and receive
              alerts from any modern browser.
            </p>
          </div>
        </ScrollReveal>
      </div>
    </section>
  </div>
);

export const HowItWorksPage: React.FC = () => (
  <div>
    <PageHero
      title="How SMART SWITCH Works"
      subtitle="Four synchronized steps take you from unboxing to automated battery-preserving charging."
    />
    <section className="section">
      <div className="container grid-2">
        {[
          {
            step: '01. Scan QR & Pair via Bluetooth',
            desc: 'Scan the unique QR code on your SMART SWITCH to claim ownership and establish an authenticated BLE session.',
          },
          {
            step: '02. Provision Wi-Fi Securely',
            desc: 'Send your Wi-Fi credentials directly to the hardware over encrypted BLE. Credentials are never stored in the cloud.',
          },
          {
            step: '03. Configure Charging Rules',
            desc: 'Set Start/Stop battery percentages (e.g., 20% to 85%), recurring schedules, or countdown durations.',
          },
          {
            step: '04. Automated & Fail-Safe Execution',
            desc: 'Phone telemetry or local hardware timers trigger power ON/OFF, while hardware watchdogs prevent unsafe overcharging if connectivity drops.',
          },
        ].map((item, idx) => (
          <ScrollReveal
            key={item.step}
            direction={idx % 2 === 0 ? 'left' : 'right'}
            delayMs={(idx % 2) * 80}
          >
            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 8 }}>{item.step}</h3>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>{item.desc}</p>
            </div>
          </ScrollReveal>
        ))}
      </div>
    </section>
  </div>
);

export const FeaturesPage: React.FC = () => (
  <div>
    <PageHero
      title="Features Built for Everyday Reliability"
      subtitle="Every mode is engineered around real hardware and mobile OS behavior."
    />
    <section className="section">
      <div className="container grid-2">
        {[
          { title: 'Automatic Threshold Cycling', desc: 'Configure custom start and stop percentages with enforced hysteresis gaps.' },
          { title: 'Manual ON / OFF Override', desc: 'Switch power anytime over cloud WebSockets or nearby BLE with confirmed ACK status.' },
          { title: 'Scheduled Charging Windows', desc: 'Run daily or weekly charging windows directly on the controller clock.' },
          { title: 'Duration-Based Timer', desc: 'Supply power for a fixed duration (e.g., 45 minutes) and shut off automatically.' },
          { title: 'Multi-Device Accounts', desc: 'Organize home, office, and travel SMART SWITCH controllers under one secure account.' },
          { title: 'Charging History & Alerts', desc: 'Track start/stop events, trigger causes, connectivity transitions, and safety notifications.' },
        ].map((f, idx) => (
          <ScrollReveal
            key={f.title}
            direction={GRID_DIRECTIONS[idx % GRID_DIRECTIONS.length]}
            delayMs={(idx % 2) * 80}
          >
            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 6 }}>{f.title}</h3>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>{f.desc}</p>
            </div>
          </ScrollReveal>
        ))}
      </div>
    </section>
  </div>
);

export const CompatibilityPage: React.FC = () => (
  <div>
    <PageHero
      title="Supported Devices & Platform Compatibility"
      subtitle="Transparent expectations for Android, iOS, Web browsers, and charger hardware."
    />
    <section className="section">
      <div className="container" style={{ display: 'grid', gap: 20 }}>
        <ScrollReveal direction="left">
          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 8 }}>Android (Android 10+ / API 29+)</h3>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
              Supports Bluetooth Low Energy provisioning, camera QR scanning, and reliable
              background battery monitoring via an explicit Android Foreground Service when
              automatic percentage mode is armed.
            </p>
          </div>
        </ScrollReveal>
        <ScrollReveal direction="right" delayMs={70}>
          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 8 }}>iOS (iOS 15+)</h3>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
              Supports BLE provisioning, QR scanning, BLE background wake when in range, and guided
              Apple Shortcuts / AppIntents automations for reliable battery-level triggers even when
              the app is closed. iOS prohibits continuous third-party background battery polling.
            </p>
          </div>
        </ScrollReveal>
        <ScrollReveal direction="bottom" delayMs={120}>
          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 8 }}>Important Hardware Note</h3>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
              A smart switch cannot measure a phone&apos;s exact battery percentage from USB voltage
              or current alone. Percentage-based automation uses battery levels reported by your
              smartphone OS, while scheduled and duration modes operate independently on hardware.
              Hardware specifications and safety compliance certifications will be published once the
              final controller PCB is finalized.
            </p>
          </div>
        </ScrollReveal>
      </div>
    </section>
  </div>
);

export const SecurityPage: React.FC = () => (
  <div>
    <PageHero
      title="Security & Electrical Safety Architecture"
      subtitle="Controls electrical power with defense-in-depth across cloud, mobile, and hardware."
    />
    <section className="section">
      <div className="container grid-3">
        <ScrollReveal direction="left">
          <div className="card">
            <Lock size={20} color="var(--accent)" />
            <h3 className="card-title" style={{ marginTop: 10 }}>Authenticated Commands</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              Every remote and BLE command includes an expiration window, unique nonce, and
              cryptographic signature to block replay or unauthorized switching.
            </p>
          </div>
        </ScrollReveal>
        <ScrollReveal direction="bottom" delayMs={75}>
          <div className="card">
            <Bluetooth size={20} color="var(--accent)" />
            <h3 className="card-title" style={{ marginTop: 10 }}>Protected Provisioning</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              QR codes hold only a public device identifier and claim token—never Wi-Fi passwords or
              permanent secrets. Ownership locks prevent re-claiming active devices.
            </p>
          </div>
        </ScrollReveal>
        <ScrollReveal direction="right" delayMs={140}>
          <div className="card">
            <ShieldAlert size={20} color="var(--accent)" />
            <h3 className="card-title" style={{ marginTop: 10 }}>Hardware Watchdogs</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              Safe OFF default on power restoration, stale-telemetry cutoffs, and max continuous ON
              limits execute locally without relying on the mobile app.
            </p>
          </div>
        </ScrollReveal>
      </div>
      <div className="container" style={{ marginTop: 24 }}>
        <ScrollReveal inline direction="bottom" delayMs={90}>
          <Link to="/support" className="btn btn-outline">
            Report a Security Concern
          </Link>
        </ScrollReveal>
      </div>
    </section>
  </div>
);

export const FaqPage: React.FC = () => {
  const faqs = [
    {
      q: 'What happens if my internet disconnects while charging?',
      a: 'Saved schedules, duration timers, and safety cutoffs continue executing locally on the SMART SWITCH hardware. You can also control nearby switches over Bluetooth without internet.',
    },
    {
      q: 'Can SMART SWITCH read my phone battery percentage when the phone is off?',
      a: 'No. External power switches cannot determine smartphone SoC% from electrical voltage/current alone. If phone telemetry stops arriving during Auto mode, hardware enforces a stale-telemetry safety cutoff.',
    },
    {
      q: 'Does scheduled charging guarantee my phone reaches 85%?',
      a: 'No. A scheduled window only supplies power between your chosen start and end times; actual charge gained depends on your charger wattage, cable, and phone usage.',
    },
    {
      q: 'Why does iOS recommend Shortcuts automation for percentage triggers?',
      a: 'Apple iOS restricts continuous background execution for utility apps. Using iOS Shortcuts Personal Automations alongside SMART SWITCH ensures reliable triggers at 20% and 85%.',
    },
  ];

  return (
    <div>
      <PageHero
        title="Frequently Asked Questions"
        subtitle="Clear answers on automation, Bluetooth/Wi-Fi connectivity, and safety limits."
      />
      <section className="section">
        <div className="container" style={{ display: 'grid', gap: 16 }}>
          {faqs.map((item, idx) => (
            <ScrollReveal
              key={item.q}
              direction={idx % 2 === 0 ? 'left' : 'right'}
              delayMs={(idx % 2) * 70}
            >
              <div className="card">
                <h3 className="card-title" style={{ marginBottom: 6 }}>{item.q}</h3>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>{item.a}</p>
              </div>
            </ScrollReveal>
          ))}
        </div>
      </section>
    </div>
  );
};
