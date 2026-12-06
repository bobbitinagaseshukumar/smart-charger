import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, HelpCircle, Search, ShieldAlert } from 'lucide-react';
import type { HelpArticleDto, HelpSearchResponseDto } from '@smart-switch/shared-types';
import { AppButton, AppInput, AppLoader, EmptyState, ErrorState, ScrollReveal, type RevealDirection } from '../../components';
import { webServices } from '../../services/webServices';

const ARTICLE_REVEAL_DIRS: RevealDirection[] = ['left', 'bottom', 'right'];

interface TroubleshootingFlow {
  id: 'ble' | 'offline' | 'automation';
  title: string;
  subtitle: string;
  steps: string[];
  honestNote: string;
}

const TROUBLESHOOTING_FLOWS: TroubleshootingFlow[] = [
  {
    id: 'ble',
    title: 'Device Not Connecting (Bluetooth BLE)',
    subtitle: 'Step-by-step verification for initial BLE proximity pairing.',
    steps: [
      'Check wall outlet power and confirm the Smart Switch LED indicator is active.',
      'Confirm Bluetooth and OS Nearby Devices / Location permission are enabled in phone settings.',
      'Move your smartphone within 2 meters of the SMART SWITCH hardware.',
      'Check My Devices to confirm the unit is not already paired to another account.',
      'Retry BLE scan or QR claim verification from Add Device in the Mobile App.',
    ],
    honestNote:
      'Completing this checklist helps isolate BLE permission or range issues. If BLE continues failing, inspect the status LED and submit a Pairing/Bluetooth ticket with diagnostics.',
  },
  {
    id: 'offline',
    title: 'Device Offline (Wi-Fi / Cloud)',
    subtitle: 'Diagnose why cloud telemetry or remote commands cannot reach your switch.',
    steps: [
      'Confirm the physical outlet has mains power and the Smart Switch has not tripped due to safety lock.',
      'Confirm your home router broadcasts a 2.4 GHz Wi-Fi SSID (hidden or 5 GHz-only networks may fail).',
      'Verify router internet connectivity is active.',
      'Check Last Communication timestamp inside Device Details.',
      'Understand offline behavior: saved controller schedules and hardware safety cutoffs run locally while cloud sync is offline.',
    ],
    honestNote:
      'Hardware cannot execute cloud-only updates while offline. Re-provision Wi-Fi over BLE from the Mobile App if your router password changed.',
  },
  {
    id: 'automation',
    title: 'Charging Automation Not Working',
    subtitle: 'Verify why Auto SoC, Schedule, or Timer did not toggle the charger.',
    steps: [
      'Check Current Automation Mode (AUTO_SOC, SCHEDULED, TIMER, or PAUSED) in Smart Charging.',
      'Inspect configured battery thresholds (start% must be at least 5% below stop%).',
      'Check Battery Percentage Card telemetry freshness (FRESH vs STALE) and Mobile background permission.',
      'Confirm device is Online and synchronized configuration matches current rules.',
      'Inspect Device Health & Critical Alerts for active safety lockouts (safety locks prevent charging ON until recovered).',
    ],
    honestNote:
      'Do not attempt to bypass safety lockouts. Clear or adjust thresholds/schedules only after confirming controller telemetry.',
  },
];

export const HelpCenterPage: React.FC = () => {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [data, setData] = useState<HelpSearchResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeFlow, setActiveFlow] = useState<'ble' | 'offline' | 'automation'>('ble');
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [openFaqSlug, setOpenFaqSlug] = useState<string | null>(null);

  const loadHelp = async (qVal = query, catVal = selectedCategory) => {
    setLoading(true);
    setError(null);
    const res = await webServices.help.search({
      q: qVal.trim() || undefined,
      category: catVal || undefined,
    });
    setLoading(false);
    if (res.ok) setData(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void loadHelp('', '');
  }, []);

  const currentFlow = TROUBLESHOOTING_FLOWS.find((f) => f.id === activeFlow)!;
  const categories = Array.isArray(data?.categories) ? data.categories : [];
  const articles = Array.isArray(data?.articles) ? data.articles : [];
  const faqs = Array.isArray(data?.faqs) ? data.faqs : [];

  return (
    <section className="section">
      <div className="container">
        <ScrollReveal direction="top" immediate>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 16, marginBottom: 24 }}>
            <div>
              <h1 style={{ margin: '0 0 6px', fontSize: 34 }}>SMART SWITCH Help Center</h1>
              <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                Search guides across all 16 product categories, browse FAQs, run guided diagnostics, or contact Support.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <ScrollReveal inline direction="left" immediate>
                <Link to="/support" className="btn btn-outline btn-sm">Contact Form</Link>
              </ScrollReveal>
              <ScrollReveal inline direction="right" delayMs={60} immediate>
                <Link to="/app/support" className="btn btn-primary btn-sm">My Support Tickets</Link>
              </ScrollReveal>
            </div>
          </div>
        </ScrollReveal>

        <ScrollReveal direction="bottom" delayMs={50} immediate>
          <form
            className="card"
            style={{ marginBottom: 20, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}
            onSubmit={(e) => {
              e.preventDefault();
              void loadHelp(query, selectedCategory);
            }}
          >
          <div style={{ flex: '1 1 200px', minWidth: 0 }}>
            <AppInput
              label="Search Help Articles & FAQs"
              placeholder="e.g. Bluetooth, offline, OTP, safety fault, battery SoC..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <AppButton type="submit" loading={loading}>
            <Search size={15} /> Search
          </AppButton>
          {(query || selectedCategory) && (
            <AppButton
              type="button"
              variant="outline"
              onClick={() => {
                setQuery('');
                setSelectedCategory('');
                void loadHelp('', '');
              }}
            >
              Reset
            </AppButton>
          )}
          </form>
        </ScrollReveal>

        {loading && !data ? (
          <AppLoader label="Loading Help Center..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadHelp()} />
        ) : data && (
          <>
            <ScrollReveal direction="left">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
                <AppButton
                  size="sm"
                  variant={selectedCategory === '' ? 'primary' : 'outline'}
                  onClick={() => {
                    setSelectedCategory('');
                    void loadHelp(query, '');
                  }}
                >
                  All Categories ({categories.length})
                </AppButton>
                {categories.map((c) => (
                  <AppButton
                    key={c.categoryKey}
                    size="sm"
                    variant={selectedCategory === c.categoryKey ? 'primary' : 'outline'}
                    onClick={() => {
                      setSelectedCategory(c.categoryKey);
                      void loadHelp(query, c.categoryKey);
                    }}
                  >
                    {c.categoryLabel}
                  </AppButton>
                ))}
              </div>
            </ScrollReveal>

            <h2 style={{ marginBottom: 12 }}>
              Articles ({articles.length})
            </h2>
            {articles.length === 0 ? (
              <EmptyState
                title="No matching help articles found"
                description="Try broader keywords or submit a Support Ticket so an engineer can assist you directly."
                action={<Link to="/support" className="btn btn-primary btn-sm">Open Support Request</Link>}
              />
            ) : (
              <div className="grid-3" style={{ marginBottom: 28 }}>
                {articles.map((art, idx) => (
                  <ScrollReveal
                    key={art.slug}
                    direction={ARTICLE_REVEAL_DIRS[idx % ARTICLE_REVEAL_DIRS.length]}
                    delayMs={(idx % 3) * 65}
                  >
                    <Link to={`/help/articles/${art.slug}`} className="card" style={{ display: 'block' }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', textTransform: 'uppercase' }}>
                        {art.categoryLabel}{art.isPopular ? ' • Popular' : ''}
                      </div>
                      <h3 style={{ margin: '6px 0', fontSize: 16 }}>{art.title}</h3>
                      <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--text-secondary)' }}>{art.summary}</p>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Updated {new Date(art.updatedAt).toLocaleDateString()}
                      </div>
                    </Link>
                  </ScrollReveal>
                ))}
              </div>
            )}

            <ScrollReveal direction="left">
              <div className="card" style={{ marginBottom: 28 }}>
              <h2 className="card-title">Interactive Guided Troubleshooting</h2>
              <p className="card-subtitle">Walk through diagnostic steps tailored to real SMART SWITCH capabilities.</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                {TROUBLESHOOTING_FLOWS.map((f) => (
                  <AppButton
                    key={f.id}
                    size="sm"
                    variant={activeFlow === f.id ? 'primary' : 'outline'}
                    onClick={() => setActiveFlow(f.id)}
                  >
                    {f.title}
                  </AppButton>
                ))}
              </div>

              <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--border)' }}>
                <strong style={{ fontSize: 15 }}>{currentFlow.title}</strong>
                <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>{currentFlow.subtitle}</p>
                <div style={{ display: 'grid', gap: 8, margin: '12px 0' }}>
                  {currentFlow.steps.map((step, idx) => {
                    const key = `${currentFlow.id}_${idx}`;
                    return (
                      <label key={key} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(checkedSteps[key])}
                          onChange={(e) => setCheckedSteps((prev) => ({ ...prev, [key]: e.target.checked }))}
                        />
                        <span>{idx + 1}. {step}</span>
                      </label>
                    );
                  })}
                </div>
                <div style={{ padding: 10, borderRadius: 8, background: 'var(--surface-muted)', fontSize: 12, color: 'var(--text-secondary)' }}>
                  <CheckCircle2 size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  {currentFlow.honestNote}{' '}
                  <Link to="/app/support" style={{ fontWeight: 700 }}>Still need help? Submit Ticket with Diagnostics →</Link>
                </div>
              </div>
              </div>
            </ScrollReveal>

            <ScrollReveal direction="right">
              <div className="card">
              <h2 className="card-title">Frequently Asked Questions ({faqs.length})</h2>
              {faqs.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No FAQs matched your search query.</p>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {faqs.map((faq) => {
                    const expanded = openFaqSlug === faq.slug;
                    return (
                      <div key={faq.slug} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
                        <button
                          type="button"
                          onClick={() => setOpenFaqSlug(expanded ? null : faq.slug)}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            color: 'var(--text-primary)',
                            fontWeight: 700,
                            fontSize: 14,
                          }}
                        >
                          <span><HelpCircle size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />{faq.question}</span>
                          <span>{expanded ? '−' : '+'}</span>
                        </button>
                        {expanded && (
                          <div style={{ marginTop: 8, fontSize: 13, color: 'var(--text-secondary)' }}>
                            <p style={{ margin: '0 0 6px' }}>{faq.answer}</p>
                            {faq.relatedArticleSlug && (
                              <Link to={`/help/articles/${faq.relatedArticleSlug}`} style={{ fontSize: 12, fontWeight: 700 }}>
                                Read full guide →
                              </Link>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              </div>
            </ScrollReveal>
          </>
        )}
      </div>
    </section>
  );
};

export const HelpArticleDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const [article, setArticle] = useState<HelpArticleDto | null>(null);
  const [related, setRelated] = useState<HelpArticleDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    void webServices.help.getArticle(slug).then((res) => {
      setLoading(false);
      if (res.ok) {
        setArticle(res.data.article);
        setRelated(res.data.related);
      } else {
        setError(res.error.message);
      }
    });
  }, [slug]);

  if (loading) return <section className="section"><div className="container"><AppLoader label="Loading article..." /></div></section>;
  if (error || !article) return <section className="section"><div className="container"><ErrorState message={error ?? 'Article not found.'} /></div></section>;

  const sendFeedback = async (helpful: boolean) => {
    const res = await webServices.help.submitArticleFeedback(article.slug, { helpful });
    if (res.ok) setFeedbackSent(helpful ? 'Thanks! Glad this guide helped.' : 'Thanks for your feedback — we use it to improve our documentation.');
  };

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <ScrollReveal inline direction="left" immediate style={{ marginBottom: 16 }}>
          <Link to="/help" className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> Back to Help Center
          </Link>
        </ScrollReveal>

        <ScrollReveal direction="bottom" immediate>
          <div className="card">
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)', textTransform: 'uppercase' }}>
              {article.categoryLabel}
            </div>
            <h1 style={{ margin: '6px 0 8px' }}>{article.title}</h1>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 10 }}>{article.summary}</p>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 18 }}>
              Last updated: {new Date(article.updatedAt).toLocaleDateString()} • Views: {article.viewCount}
            </div>

            {article.warnings.length > 0 && (
              <div style={{ padding: 12, borderRadius: 10, background: 'var(--danger-soft)', color: 'var(--danger)', marginBottom: 18, fontSize: 13 }}>
                <ShieldAlert size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                <strong>Safety Notice:</strong> {article.warnings.join(' ')}
              </div>
            )}

            <h2 className="card-title">Step-by-Step Instructions</h2>
            <ol style={{ paddingLeft: 20, fontSize: 14, lineHeight: 1.7 }}>
              {article.steps.map((s, idx) => (
                <li key={idx} style={{ marginBottom: 8 }}>{s}</li>
              ))}
            </ol>

            <div style={{ marginTop: 20, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
              <strong style={{ fontSize: 13, marginRight: 10 }}>Was this article helpful?</strong>
              {feedbackSent ? (
                <span style={{ fontSize: 13, color: 'var(--success)' }}>{feedbackSent}</span>
              ) : (
                <span style={{ display: 'inline-flex', gap: 8 }}>
                  <AppButton size="sm" variant="outline" onClick={() => void sendFeedback(true)}>Yes, Helpful</AppButton>
                  <AppButton size="sm" variant="outline" onClick={() => void sendFeedback(false)}>Needs Improvement</AppButton>
                </span>
              )}
            </div>
          </div>
        </ScrollReveal>

        {related.length > 0 && (
          <ScrollReveal direction="top" delayMs={80}>
            <div className="card" style={{ marginTop: 18 }}>
              <h2 className="card-title">Related Guides</h2>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {related.map((r) => (
                  <Link key={r.slug} to={`/help/articles/${r.slug}`} className="btn btn-outline btn-sm">
                    {r.title}
                  </Link>
                ))}
              </div>
            </div>
          </ScrollReveal>
        )}
      </div>
    </section>
  );
};
