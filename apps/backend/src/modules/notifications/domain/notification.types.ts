import type {
  DeliveryAttemptStatus,
  DeliveryChannel,
  NotificationDomainCategory,
  NotificationEventType,
  NotificationPriority,
  NotificationSeverity,
} from './notification.enums.js';

export interface PerDeviceNotificationPreference {
  email_enabled?: boolean;
  charging_events?: boolean;
  warning_emails?: boolean;
  critical_alerts?: boolean;
}

export interface NotificationPreferenceRecord {
  user_id: string;
  charging_events: boolean;
  automation_events: boolean;
  device_connectivity: boolean;
  safety_warnings: boolean;
  fault_notifications: boolean;
  push_enabled: boolean;
  email_alerts_enabled: boolean;
  in_app_enabled: boolean;
  informational_emails?: boolean;
  account_security_emails?: boolean;
  warning_emails?: boolean;
  daily_summary_enabled?: boolean;
  monthly_summary_enabled?: boolean;
  device_preferences?: Record<string, PerDeviceNotificationPreference>;
  channel_matrix: Record<string, { in_app?: boolean; push?: boolean; email?: boolean }>;
}

export interface DispatchNotificationInput {
  userId: string;
  deviceId?: string | null;
  deviceName?: string | null;
  deviceIdentifier?: string | null;
  eventType: NotificationEventType;
  sourceEventId: string;
  title?: string;
  message?: string;
  metadata?: Record<string, unknown>;
}

export interface ChannelDispatchResult {
  channel: DeliveryChannel;
  status: DeliveryAttemptStatus;
  providerMessageId?: string;
  providerStatus?: string;
  recipientEmail?: string;
  subject?: string;
  templateId?: string;
  templateVersion?: string;
  errorMessage?: string;
  retryable?: boolean;
}

export interface NotificationTemplateOutput {
  category: NotificationDomainCategory;
  severity: NotificationSeverity;
  priority: NotificationPriority;
  mandatory: boolean;
  cooldownSeconds: number;
  templateId: string;
  templateVersion: string;
  title: string;
  message: string;
  deepLink: string;
}

export interface EmailRenderContext {
  eventType: NotificationEventType;
  recipientEmail: string;
  userName?: string | null;
  timezone?: string | null;
  deviceId?: string | null;
  deviceName?: string | null;
  deviceIdentifier?: string | null;
  occurredAtIso: string;
  customTitle?: string;
  customMessage?: string;
  metadata?: Record<string, unknown>;
}

export interface RenderedEmailContent {
  templateId: string;
  templateVersion: string;
  category: NotificationDomainCategory;
  severity: NotificationSeverity;
  priority: NotificationPriority;
  mandatory: boolean;
  cooldownSeconds: number;
  subject: string;
  heading: string;
  statusLabel: string;
  htmlContent: string;
  textContent: string;
  ctaUrl: string;
  ctaLabel: string;
}
