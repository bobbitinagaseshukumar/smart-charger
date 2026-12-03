import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';
import { type RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  spacing,
  type DeviceDiagnosticReportDto,
  type HelpArticleDto,
  type SupportTicketDetailDto,
  type SupportTicketDto,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../context/MobileAppContext';
import { mobileServices } from '../services/mobileServices';
import { AppButton, AppCard, AppInput, AppLoader, EmptyState, ErrorState } from '../components/MobileUI';
import type { AppStackParamList } from '../navigation/types';

export const HelpArticleDetailScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'HelpArticleDetail'>>();
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette } = useMobileApp();
  const [article, setArticle] = useState<HelpArticleDto | null>(null);
  const [related, setRelated] = useState<HelpArticleDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    void mobileServices.help.getArticle(route.params.slug).then((res) => {
      setLoading(false);
      if (res.ok) {
        setArticle(res.data.article);
        setRelated(res.data.related);
      } else {
        setError(res.error.message);
      }
    });
  }, [route.params.slug]);

  if (loading) return <AppLoader label="Loading guide..." />;
  if (error || !article) return <ErrorState message={error ?? 'Article not found.'} />;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: palette.background }} contentContainerStyle={{ padding: spacing.lg }}>
      <Text style={{ fontSize: 11, fontWeight: '700', color: palette.accent, textTransform: 'uppercase' }}>
        {article.categoryLabel}
      </Text>
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginTop: 4 }}>
        {article.title}
      </Text>
      <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 6, marginBottom: 12 }}>
        {article.summary}
      </Text>

      {article.warnings.length > 0 && (
        <View style={{ marginBottom: 12 }}>
          <AppCard>
            <Text style={{ fontSize: 13, fontWeight: '700', color: palette.danger }}>Safety Warning</Text>
            <Text style={{ fontSize: 12, color: palette.danger, marginTop: 4 }}>
              {article.warnings.join(' ')}
            </Text>
          </AppCard>
        </View>
      )}

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Instructions
          </Text>
          {article.steps.map((s, idx) => (
            <Text key={idx} style={{ fontSize: 13, color: palette.textSecondary, marginBottom: 6, lineHeight: 19 }}>
              {idx + 1}. {s}
            </Text>
          ))}
        </AppCard>
      </View>

      <View style={{ marginBottom: 12 }}>
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Was this guide helpful?
          </Text>
          {feedbackMsg ? (
            <Text style={{ fontSize: 13, color: palette.success }}>{feedbackMsg}</Text>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <AppButton
                title="Yes, Helpful"
                size="sm"
                variant="outline"
                onPress={async () => {
                  const r = await mobileServices.help.submitArticleFeedback(article.slug, { helpful: true });
                  if (r.ok) setFeedbackMsg('Thank you for your feedback.');
                }}
              />
              <AppButton
                title="Needs Detail"
                size="sm"
                variant="outline"
                onPress={async () => {
                  const r = await mobileServices.help.submitArticleFeedback(article.slug, { helpful: false });
                  if (r.ok) setFeedbackMsg('Feedback recorded for our documentation team.');
                }}
              />
            </View>
          )}
        </AppCard>
      </View>

      {related.length > 0 && (
        <AppCard>
          <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            Related Guides
          </Text>
          <View style={{ gap: 8 }}>
            {related.map((r) => (
              <AppButton
                key={r.slug}
                title={r.title}
                size="sm"
                variant="outline"
                onPress={() => nav.push('HelpArticleDetail', { slug: r.slug })}
              />
            ))}
          </View>
        </AppCard>
      )}
    </ScrollView>
  );
};

export const TroubleshootingScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette, devices } = useMobileApp();
  const [flow, setFlow] = useState<'ble' | 'offline' | 'automation'>('ble');
  const [checks, setChecks] = useState<Record<string, boolean>>({});

  const flows = {
    ble: {
      title: 'Device Not Connecting (BLE)',
      steps: [
        'Check wall outlet power and switch status LED.',
        'Confirm Bluetooth & Android Nearby Devices / iOS Bluetooth permission.',
        'Stand within 2 meters of the SMART SWITCH hardware.',
        'Verify the switch is not already claimed by another user.',
        'Retry BLE scan inside Add Device.',
      ],
      note: 'If pairing still fails, submit a Pairing/BLE ticket with redacted diagnostics.',
    },
    offline: {
      title: 'Device Offline (Wi-Fi / Cloud)',
      steps: [
        'Confirm wall mains power is active and not tripped.',
        'Check router broadcasts 2.4 GHz Wi-Fi and has internet access.',
        'Review Last Communication timestamp in Device Details.',
        'Local safety protections & saved schedules keep running locally during outages.',
      ],
      note: 'Use Wi-Fi Provisioning over BLE if home Wi-Fi credentials changed.',
    },
    automation: {
      title: 'Charging Automation Not Working',
      steps: [
        'Verify mode is AUTO_SOC / SCHEDULED / TIMER (not PAUSED).',
        'Ensure start% is at least 5% lower than stop%.',
        'Check phone battery telemetry freshness (FRESH vs STALE).',
        'Check Critical Alerts for active controller safety locks.',
      ],
      note: 'Safety locks always block charging ON until hardware recovers cleanly.',
    },
  };

  const active = flows[flow];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: palette.background }} contentContainerStyle={{ padding: spacing.lg }}>
      <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary, marginBottom: 10 }}>
        Guided Troubleshooting
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        <AppButton title="BLE Pairing" size="sm" variant={flow === 'ble' ? 'primary' : 'outline'} onPress={() => setFlow('ble')} />
        <AppButton title="Offline Wi-Fi" size="sm" variant={flow === 'offline' ? 'primary' : 'outline'} onPress={() => setFlow('offline')} />
        <AppButton title="Automation" size="sm" variant={flow === 'automation' ? 'primary' : 'outline'} onPress={() => setFlow('automation')} />
      </View>

      <View style={{ marginBottom: 14 }}>
        <AppCard>
          <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
            {active.title}
          </Text>
          {active.steps.map((s, idx) => {
            const k = `${flow}_${idx}`;
            return (
              <TouchableOpacity
                key={k}
                style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 8 }}
                onPress={() => setChecks((p) => ({ ...p, [k]: !p[k] }))}
              >
                <Text style={{ fontSize: 16, color: checks[k] ? palette.success : palette.textMuted }}>
                  {checks[k] ? '[✓]' : '[ ]'}
                </Text>
                <Text style={{ flex: 1, fontSize: 13, color: palette.textSecondary }}>
                  {idx + 1}. {s}
                </Text>
              </TouchableOpacity>
            );
          })}
          <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 6 }}>{active.note}</Text>
        </AppCard>
      </View>

      {devices.length > 0 && (
        <View style={{ marginBottom: 14 }}>
          <AppCard>
            <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
              Registered Device Status Snapshot
            </Text>
            {devices.map((d) => (
              <Text key={d.id} style={{ fontSize: 12, color: palette.textSecondary }}>
                • {d.name}: {d.isOnline ? 'Online' : 'Offline'} • Relay {d.relayState}
              </Text>
            ))}
          </AppCard>
        </View>
      )}

      <AppButton
        title="Still Need Help? Create Support Ticket"
        onPress={() => nav.navigate('CreateSupportTicket')}
      />
    </ScrollView>
  );
};

export const MySupportTicketsScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette } = useMobileApp();
  const [tickets, setTickets] = useState<SupportTicketDto[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await mobileServices.support.listMyTickets();
    setLoading(false);
    if (res.ok) setTickets(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = tickets.filter(
    (t) =>
      !search.trim() ||
      t.ticketNumber.toLowerCase().includes(search.trim().toLowerCase()) ||
      t.subject.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: palette.textPrimary }}>My Support Tickets</Text>
        <AppButton title="New Ticket" size="sm" onPress={() => nav.navigate('CreateSupportTicket')} />
      </View>

      <AppInput label="Search Tickets" value={search} onChangeText={setSearch} placeholder="SUP-... or subject" />

      {loading && tickets.length === 0 ? (
        <AppLoader label="Loading support tickets..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        <EmptyState title="No support tickets yet" description="Tap New Ticket whenever you need engineering assistance." />
      ) : (
        filtered.map((t) => (
          <TouchableOpacity
            key={t.id}
            style={{ marginBottom: 10 }}
            onPress={() => nav.navigate('SupportTicketDetail', { ticketId: t.id })}
          >
            <AppCard>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: palette.accent }}>
                  {t.ticketNumber}{t.unreadByUser ? ' (NEW REPLY)' : ''}
                </Text>
                <Text style={{ fontSize: 11, fontWeight: '700', color: t.escalatedSafety ? palette.danger : palette.textMuted }}>
                  {t.status.toUpperCase()}
                </Text>
              </View>
              <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary, marginTop: 4 }}>
                {t.subject}
              </Text>
              <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 2 }}>
                {t.category} • Priority {t.priority}
              </Text>
            </AppCard>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
};

export const CreateSupportTicketScreen: React.FC = () => {
  const nav = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { palette, devices } = useMobileApp();
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<'general' | 'pairing' | 'bluetooth' | 'wifi' | 'safety_fault' | 'automation'>('general');
  const [deviceId, setDeviceId] = useState<string | undefined>(devices[0]?.id);
  const [diag, setDiag] = useState<DeviceDiagnosticReportDto | null>(null);
  const [attachDiag, setAttachDiag] = useState(false);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleGenerateDiag = async () => {
    if (!deviceId) return;
    const res = await mobileServices.support.getDeviceDiagnostics(deviceId);
    if (res.ok) setDiag(res.data);
    else setErr(res.error.message);
  };

  const handleSubmit = async () => {
    setErr(null);
    if (!subject.trim() || message.trim().length < 5) {
      setErr('Enter a subject and problem description (min 5 chars).');
      return;
    }
    setSubmitting(true);
    const res = await mobileServices.support.createTicket({
      subject: subject.trim(),
      category,
      priority: category === 'safety_fault' ? 'critical' : 'normal',
      deviceId: deviceId ?? null,
      message: message.trim(),
      diagnosticReport: diag && attachDiag ? diag : null,
    });
    setSubmitting(false);
    if (!res.ok) {
      setErr(res.error.message);
      return;
    }
    nav.replace('SupportTicketDetail', { ticketId: res.data.id });
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: palette.background }} contentContainerStyle={{ padding: spacing.lg }}>
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 12 }}>
        Submit Support Ticket
      </Text>

      <AppInput label="Subject" value={subject} onChangeText={setSubject} placeholder="Short summary of the issue" />

      <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary, marginBottom: 6 }}>Category</Text>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {(['general', 'pairing', 'bluetooth', 'wifi', 'automation', 'safety_fault'] as const).map((c) => (
          <AppButton
            key={c}
            title={c === 'safety_fault' ? 'Safety Fault' : c.toUpperCase()}
            size="sm"
            variant={category === c ? 'primary' : 'outline'}
            onPress={() => setCategory(c)}
          />
        ))}
      </View>

      {category === 'safety_fault' && (
        <View style={{ marginBottom: 12 }}>
          <AppCard>
            <Text style={{ fontSize: 12, color: palette.danger, fontWeight: '700' }}>
              Safety Notice: Unplug energized hardware immediately if overheating, odor, or physical damage occurs. Never bypass safety protections.
            </Text>
          </AppCard>
        </View>
      )}

      {devices.length > 0 && (
        <View style={{ marginBottom: 12 }}>
          <AppCard>
            <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary, marginBottom: 6 }}>
              Device Diagnostics (Redacted)
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {devices.map((d) => (
                <AppButton
                  key={d.id}
                  title={d.name}
                  size="sm"
                  variant={deviceId === d.id ? 'primary' : 'outline'}
                  onPress={() => { setDeviceId(d.id); setDiag(null); setAttachDiag(false); }}
                />
              ))}
            </View>
            {deviceId && (
              <AppButton title="Preview Redacted Diagnostics" size="sm" variant="outline" onPress={() => void handleGenerateDiag()} />
            )}
            {diag && (
              <View style={{ marginTop: 8 }}>
                <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                  {diag.publicDeviceId} • FW {diag.firmwareVersion ?? 'N/A'} • Faults: {diag.recentFaults.length}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                  <Text style={{ fontSize: 12, color: palette.textPrimary }}>Attach diagnostics to ticket</Text>
                  <Switch value={attachDiag} onValueChange={setAttachDiag} />
                </View>
              </View>
            )}
          </AppCard>
        </View>
      )}

      <AppInput
        label="Description (never include passwords or OTPs)"
        value={message}
        onChangeText={setMessage}
        multiline
        placeholder="Describe what happened..."
      />

      {err && <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 10 }}>{err}</Text>}
      <AppButton title={submitting ? 'Submitting...' : 'Submit Ticket'} disabled={submitting} onPress={() => void handleSubmit()} />
    </ScrollView>
  );
};

export const SupportTicketDetailScreen: React.FC = () => {
  const route = useRoute<RouteProp<AppStackParamList, 'SupportTicketDetail'>>();
  const { palette } = useMobileApp();
  const [detail, setDetail] = useState<SupportTicketDetailDto | null>(null);
  const [reply, setReply] = useState('');
  const [rating, setRating] = useState(5);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const res = await mobileServices.support.getMyTicketDetail(route.params.ticketId);
    setLoading(false);
    if (res.ok) setDetail(res.data);
  };

  useEffect(() => {
    void load();
  }, [route.params.ticketId]);

  if (loading || !detail) return <AppLoader label="Loading conversation..." />;

  const { ticket, messages } = detail;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: palette.background }} contentContainerStyle={{ padding: spacing.lg }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: palette.accent }}>
        {ticket.ticketNumber} • {ticket.status.toUpperCase()}
      </Text>
      <Text style={{ fontSize: 20, fontWeight: '800', color: palette.textPrimary, marginBottom: 12 }}>
        {ticket.subject}
      </Text>

      {notice && <Text style={{ fontSize: 12, color: palette.success, marginBottom: 8 }}>{notice}</Text>}

      {messages.map((m) => (
        <View key={m.id} style={{ marginBottom: 10 }}>
          <AppCard>
            <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textMuted }}>
              {m.authorRole === 'admin' ? 'SMART SWITCH SUPPORT' : 'YOU'} • {new Date(m.createdAt).toLocaleString()}
            </Text>
            <Text style={{ fontSize: 13, color: palette.textPrimary, marginTop: 4 }}>{m.message}</Text>
          </AppCard>
        </View>
      ))}

      <AppInput label="Add Reply" value={reply} onChangeText={setReply} placeholder="Write a message..." />
      <AppButton
        title="Send Reply"
        onPress={async () => {
          if (!reply.trim()) return;
          const res = await mobileServices.support.replyMyTicket(ticket.id, reply.trim());
          if (res.ok) {
            setReply('');
            await load();
          }
        }}
      />

      {(ticket.status === 'resolved' || ticket.status === 'closed') && (
        <View style={{ marginTop: 14 }}>
          <AppCard>
            <Text style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
              Support Feedback Rating ({rating}/5)
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
              {[1, 2, 3, 4, 5].map((r) => (
                <AppButton
                  key={r}
                  title={`${r}★`}
                  size="sm"
                  variant={rating === r ? 'primary' : 'outline'}
                  onPress={() => setRating(r)}
                />
              ))}
            </View>
            <AppButton
              title="Submit Rating"
              size="sm"
              onPress={async () => {
                const res = await mobileServices.support.submitFeedback(ticket.id, { rating, resolutionConfirmed: rating >= 4 });
                if (res.ok) setNotice('Thank you for rating your support experience.');
              }}
            />
          </AppCard>
        </View>
      )}
    </ScrollView>
  );
};
