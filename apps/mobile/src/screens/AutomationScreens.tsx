import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type {
  AutomationHistoryEntry,
  AutomationRuleItem,
  AutomationRuleType,
  AutomationStatusSummary,
} from '@smart-switch/shared-types';
import { spacing } from '@smart-switch/shared-types';
import { AppButton, AppCard, AppInput, EmptyState } from '../components/MobileUI';
import { useMobileApp } from '../context/MobileAppContext';
import type { AppStackParamList } from '../navigation/types';
import { mobileServices } from '../services/mobileServices';

const RULE_OPTIONS: { id: AutomationRuleType; label: string; action: string }[] = [
  { id: 'BATTERY_THRESHOLD', label: 'Battery Threshold', action: 'POWER_ON' },
  { id: 'TIME_BASED', label: 'Time Window', action: 'POWER_ON' },
  { id: 'DURATION_BASED', label: 'Duration Cap', action: 'POWER_OFF' },
  { id: 'TEMPERATURE_GUARD', label: 'Temp Guard', action: 'HOLD_OFF' },
  { id: 'DEVICE_CONNECTION', label: 'Offline / Power', action: 'HOLD_OFF' },
  { id: 'low_battery_auto_start', label: 'Low Batt ON', action: 'POWER_ON' },
  { id: 'high_battery_auto_stop', label: 'High Batt OFF', action: 'POWER_OFF' },
];

export const AutomationRulesScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'AutomationRules'>
> = ({ route }) => {
  const { palette, selectedDevice } = useMobileApp();
  const deviceId = route.params?.deviceId ?? selectedDevice?.id ?? '';
  const [rules, setRules] = useState<AutomationRuleItem[]>([]);
  const [statusSummary, setStatusSummary] = useState<AutomationStatusSummary | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [ruleType, setRuleType] = useState<AutomationRuleType>('BATTERY_THRESHOLD');
  const [thresholdPct, setThresholdPct] = useState('20');
  const [maxTempC, setMaxTempC] = useState('55');
  const [priority, setPriority] = useState('20');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadRules = async () => {
    if (!deviceId) return;
    const [rulesRes, statusRes] = await Promise.all([
      mobileServices.automation.listCustomRules(deviceId, { includeArchived: showArchived }),
      mobileServices.automation.getAutomationStatus(deviceId),
    ]);
    if (rulesRes.ok) setRules(rulesRes.data);
    if (statusRes.ok) setStatusSummary(statusRes.data);
  };

  useEffect(() => {
    void loadRules();
  }, [deviceId, showArchived]);

  const handleSave = async () => {
    if (!deviceId || !ruleName.trim()) {
      setFeedback('Enter a rule name first.');
      return;
    }
    const chosen = RULE_OPTIONS.find((r) => r.id === ruleType);
    const cond: Record<string, unknown> =
      ruleType === 'TEMPERATURE_GUARD'
        ? { maxTempC: parseInt(maxTempC, 10) || 55 }
        : ruleType === 'DURATION_BASED'
          ? { durationMinutes: parseInt(thresholdPct, 10) || 60 }
          : { thresholdPercent: parseInt(thresholdPct, 10) || 20 };

    setSaving(true);
    const payload = {
      ruleName: ruleName.trim(),
      ruleType,
      triggerCondition: cond,
      action: { command: chosen?.action ?? 'POWER_ON' },
      priority: parseInt(priority, 10) || 10,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      enabled: true,
    };

    const res = editingRuleId
      ? await mobileServices.automation.updateCustomRule(editingRuleId, payload)
      : await mobileServices.automation.createCustomRule(deviceId, payload);
    setSaving(false);

    if (res.ok) {
      await loadRules();
      setEditingRuleId(null);
      setRuleName('');
      setFeedback(editingRuleId ? 'Rule updated.' : 'Custom rule created.');
    } else {
      setFeedback(res.error.message);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      {statusSummary?.targetTelemetryBlocked && (
        <AppCard>
          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.warning }}>
            Target Device Battery Telemetry Unavailable / Stale
          </Text>
          <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
            Battery-threshold rules cannot trigger auto-start until verified target telemetry is reported.
          </Text>
        </AppCard>
      )}

      {statusSummary?.blockedReason && (
        <AppCard>
          <Text style={{ fontSize: 12, color: palette.warning }}>
            Blocked Reason: {statusSummary.blockedReason}
          </Text>
        </AppCard>
      )}

      <AppCard>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary }}>
            {editingRuleId ? 'Edit Automation Rule' : 'New Automation Rule'}
          </Text>
          <Pressable onPress={() => setShowArchived((v) => !v)}>
            <Text style={{ fontSize: 12, color: palette.accent, fontWeight: '600' }}>
              {showArchived ? 'Hide Archived' : 'Show Archived'}
            </Text>
          </Pressable>
        </View>
        <AppInput label="Rule Name" value={ruleName} onChangeText={setRuleName} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {RULE_OPTIONS.map((opt) => (
            <AppButton
              key={opt.id}
              title={opt.label}
              size="sm"
              variant={ruleType === opt.id ? 'primary' : 'outline'}
              onPress={() => setRuleType(opt.id)}
            />
          ))}
        </View>
        {ruleType === 'TEMPERATURE_GUARD' ? (
          <AppInput
            label="Max Temperature (°C)"
            keyboardType="number-pad"
            value={maxTempC}
            onChangeText={setMaxTempC}
          />
        ) : (
          <AppInput
            label={ruleType === 'DURATION_BASED' ? 'Duration Cap (minutes)' : 'Battery Trigger (%)'}
            keyboardType="number-pad"
            value={thresholdPct}
            onChangeText={setThresholdPct}
          />
        )}
        <AppInput
          label="Priority (1-100)"
          keyboardType="number-pad"
          value={priority}
          onChangeText={setPriority}
        />
        {feedback && <Text style={{ color: palette.info, marginBottom: 8 }}>{feedback}</Text>}
        <AppButton
          title={editingRuleId ? 'Save Rule Changes' : 'Add Custom Rule'}
          loading={saving}
          onPress={() => void handleSave()}
        />
        {editingRuleId && (
          <View style={{ marginTop: 8 }}>
            <AppButton
              title="Cancel Edit"
              variant="outline"
              onPress={() => {
                setEditingRuleId(null);
                setRuleName('');
              }}
            />
          </View>
        )}
      </AppCard>

      {rules.length === 0 ? (
        <EmptyState
          title="No Custom Rules"
          description="Create threshold, schedule, thermal, or connectivity rules above."
        />
      ) : (
        rules.map((r) => (
          <AppCard key={r.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary }}>
                {r.ruleName}
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  color: r.archivedAt
                    ? palette.textMuted
                    : r.enabled
                      ? palette.success
                      : palette.textMuted,
                }}
              >
                {r.archivedAt ? 'ARCHIVED' : r.enabled ? 'ACTIVE' : 'DISABLED'}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
              {r.ruleType.replace(/_/g, ' ')} • Priority {r.priority} • {r.timezone ?? 'UTC'}
            </Text>
            {r.lastResult && (
              <Text style={{ fontSize: 11, color: r.lastResult === 'FAILED' ? palette.danger : palette.textMuted, marginTop: 2 }}>
                Last result: {r.lastResult}
                {r.lastExecutedAt ? ` (${new Date(r.lastExecutedAt).toLocaleString()})` : ''}
                {r.failureReason ? ` • ${r.failureReason}` : ''}
              </Text>
            )}
            {!r.archivedAt && (
              <View style={{ flexDirection: 'row', gap: 14, marginTop: 10 }}>
                <Pressable
                  onPress={() => {
                    setEditingRuleId(r.id);
                    setRuleName(r.ruleName);
                    setRuleType(r.ruleType);
                    setPriority(String(r.priority));
                  }}
                >
                  <Text style={{ color: palette.textPrimary, fontWeight: '600' }}>Edit</Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    const res = await mobileServices.automation.updateCustomRule(r.id, {
                      enabled: !r.enabled,
                    });
                    if (res.ok) setRules((prev) => prev.map((x) => (x.id === r.id ? res.data : x)));
                  }}
                >
                  <Text style={{ color: palette.accent, fontWeight: '600' }}>
                    {r.enabled ? 'Disable' : 'Enable'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    const res = await mobileServices.automation.archiveCustomRule(r.id);
                    if (res.ok) await loadRules();
                  }}
                >
                  <Text style={{ color: palette.textSecondary, fontWeight: '600' }}>Archive</Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    const res = await mobileServices.automation.deleteCustomRule(r.id);
                    if (res.ok) setRules((prev) => prev.filter((x) => x.id !== r.id));
                  }}
                >
                  <Text style={{ color: palette.danger, fontWeight: '600' }}>Delete</Text>
                </Pressable>
              </View>
            )}
          </AppCard>
        ))
      )}
    </ScrollView>
  );
};

export const AutomationHistoryScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'AutomationHistory'>
> = ({ route }) => {
  const { palette, selectedDevice } = useMobileApp();
  const deviceId = route.params?.deviceId ?? selectedDevice?.id ?? '';
  const [entries, setEntries] = useState<AutomationHistoryEntry[]>([]);
  const [category, setCategory] = useState('');

  useEffect(() => {
    if (!deviceId) return;
    void mobileServices.automation
      .getAutomationHistory(deviceId, { category: category || undefined, limit: 35 })
      .then((res) => {
        if (res.ok) setEntries(res.data);
      });
  }, [deviceId, category]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {(['', 'COMMAND', 'AUTOMATION', 'OVERRIDE', 'SCHEDULE', 'SAFETY', 'TELEMETRY'] as const).map(
          (cat) => (
            <AppButton
              key={cat || 'ALL'}
              title={cat || 'All'}
              size="sm"
              variant={category === cat ? 'primary' : 'outline'}
              onPress={() => setCategory(cat)}
            />
          )
        )}
      </View>

      {entries.length === 0 ? (
        <EmptyState
          title="No Automation Events"
          description="Commands, threshold decisions, schedule triggers, and safety locks appear here."
        />
      ) : (
        entries.map((e) => (
          <AppCard key={e.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: palette.textPrimary, flex: 1 }}>{e.title}</Text>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.accent }}>{e.outcome}</Text>
            </View>
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>{e.detail}</Text>
            <Text style={{ fontSize: 11, color: palette.textMuted, marginTop: 4 }}>
              {e.category} • {new Date(e.createdAt).toLocaleString()}
            </Text>
          </AppCard>
        ))
      )}
    </ScrollView>
  );
};
