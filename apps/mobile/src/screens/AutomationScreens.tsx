import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type {
  AutomationHistoryEntry,
  AutomationRuleItem,
  AutomationRuleType,
} from '@smart-switch/shared-types';
import { spacing } from '@smart-switch/shared-types';
import { AppButton, AppCard, AppInput, EmptyState } from '../components/MobileUI';
import { useMobileApp } from '../context/MobileAppContext';
import type { AppStackParamList } from '../navigation/types';
import { mobileServices } from '../services/mobileServices';

const RULE_OPTIONS: { id: AutomationRuleType; label: string; action: string }[] = [
  { id: 'low_battery_auto_start', label: 'Low Battery ON', action: 'POWER_ON' },
  { id: 'high_battery_auto_stop', label: 'High Battery OFF', action: 'POWER_OFF' },
  { id: 'stale_telemetry_pause', label: 'Stale Pause', action: 'PAUSE_AUTOMATION' },
  { id: 'device_offline_fallback', label: 'Offline Hold', action: 'HOLD_OFF' },
];

export const AutomationRulesScreen: React.FC<
  NativeStackScreenProps<AppStackParamList, 'AutomationRules'>
> = ({ route }) => {
  const { palette, selectedDevice } = useMobileApp();
  const deviceId = route.params?.deviceId ?? selectedDevice?.id ?? '';
  const [rules, setRules] = useState<AutomationRuleItem[]>([]);
  const [ruleName, setRuleName] = useState('');
  const [ruleType, setRuleType] = useState<AutomationRuleType>('low_battery_auto_start');
  const [thresholdPct, setThresholdPct] = useState('20');
  const [priority, setPriority] = useState('20');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadRules = async () => {
    if (!deviceId) return;
    const res = await mobileServices.automation.listCustomRules(deviceId);
    if (res.ok) setRules(res.data);
  };

  useEffect(() => {
    void loadRules();
  }, [deviceId]);

  const handleAdd = async () => {
    if (!deviceId || !ruleName.trim()) {
      setFeedback('Enter a rule name first.');
      return;
    }
    const chosen = RULE_OPTIONS.find((r) => r.id === ruleType);
    setSaving(true);
    const res = await mobileServices.automation.createCustomRule(deviceId, {
      ruleName: ruleName.trim(),
      ruleType,
      triggerCondition: { thresholdPercent: parseInt(thresholdPct, 10) || 20 },
      action: { command: chosen?.action ?? 'POWER_ON' },
      priority: parseInt(priority, 10) || 10,
      enabled: true,
    });
    setSaving(false);
    if (res.ok) {
      setRules((prev) => [res.data, ...prev]);
      setRuleName('');
      setFeedback('Custom rule created.');
    } else {
      setFeedback(res.error.message);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
    >
      <AppCard>
        <Text style={{ fontSize: 16, fontWeight: '700', color: palette.textPrimary, marginBottom: 8 }}>
          New Automation Rule
        </Text>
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
        <AppInput
          label="Battery Trigger (%)"
          keyboardType="number-pad"
          value={thresholdPct}
          onChangeText={setThresholdPct}
        />
        <AppInput
          label="Priority (1-100)"
          keyboardType="number-pad"
          value={priority}
          onChangeText={setPriority}
        />
        {feedback && <Text style={{ color: palette.info, marginBottom: 8 }}>{feedback}</Text>}
        <AppButton title="Add Custom Rule" loading={saving} onPress={() => void handleAdd()} />
      </AppCard>

      {rules.length === 0 ? (
        <EmptyState
          title="No Custom Rules"
          description="Create threshold or telemetry fallback rules above."
        />
      ) : (
        rules.map((r) => (
          <AppCard key={r.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary }}>
                {r.ruleName}
              </Text>
              <Text style={{ fontSize: 12, color: r.enabled ? palette.success : palette.textMuted }}>
                {r.enabled ? 'ACTIVE' : 'DISABLED'}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 4 }}>
              {r.ruleType.replace(/_/g, ' ')} • Priority {r.priority}
            </Text>
            <View style={{ flexDirection: 'row', gap: 14, marginTop: 10 }}>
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
                  const res = await mobileServices.automation.deleteCustomRule(r.id);
                  if (res.ok) setRules((prev) => prev.filter((x) => x.id !== r.id));
                }}
              >
                <Text style={{ color: palette.danger, fontWeight: '600' }}>Delete</Text>
              </Pressable>
            </View>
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
