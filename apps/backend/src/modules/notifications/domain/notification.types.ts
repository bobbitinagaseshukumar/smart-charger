import type {
  DeliveryAttemptStatus,
  DeliveryChannel,
  NotificationDomainCategory,
  NotificationEventType,
  NotificationSeverity,
} from './notification.enums.js';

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
  channel_matrix: Record<string, { in_app?: boolean; push?: boolean; email?: boolean }>;
}

export interface DispatchNotificationInput {
  userId: string;
  deviceId?: string | null;
  deviceName?: string | null;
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
  errorMessage?: string;
}

export interface NotificationTemplateOutput {
  category: NotificationDomainCategory;
  severity: NotificationSeverity;
  title: string;
  message: string;
  deepLink: string;
}
