import type {
  AppNotification,
  ChargingHistoryEntry,
  ChargingMode,
  ChargingRuleConfig,
  ChargingSchedule,
  CommandLifecycleStatus,
  NotificationCategory,
  RelayState,
  SmartSwitchDevice,
  StaleTelemetryPolicy,
  TargetDeviceCategory,
  TargetDeviceProfile,
} from '../domain/charging.js';

export interface ApiError {
  code:
    | 'NETWORK_UNAVAILABLE'
    | 'BACKEND_NOT_CONFIGURED'
    | 'UNAUTHORIZED'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'VALIDATION_ERROR'
    | 'CONFLICT'
    | 'DEVICE_OFFLINE'
    | 'COMMAND_TIMEOUT'
    | 'ALREADY_REGISTERED'
    | 'SERVER_ERROR'
    | 'ABORTED';
  message: string;
  status?: number;
  details?: Record<string, string>;
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  timezone: string;
  emailVerified: boolean;
  createdAt: string;
  phoneNumber?: string | null;
  avatarUrl?: string | null;
  accountStatus?: 'active' | 'suspended' | 'pending_verification' | 'deleted' | string;
  lastLoginAt?: string | null;
  updatedAt?: string | null;
  pendingEmail?: string | null;
  language?: 'en' | 'es' | 'hi' | 'fr' | 'de' | string;
  themePreference?: 'light' | 'dark' | 'system';
  dateFormat?: 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | string;
  timeFormat?: '12h' | '24h';
  defaultDashboardView?: 'overview' | 'devices' | 'control' | 'automation' | 'history' | string;
  authProviders?: string[];
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: AuthUser;
  otpVerified?: boolean;
}

export interface LoginOtpChallengeResponse {
  requiresOtp: true;
  otpVerified: false;
  challengeToken: string;
  email: string;
  maskedEmail: string;
  loginMethod: 'password' | 'google';
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  message: string;
}

export type LoginResponse =
  | (AuthSession & { requiresOtp?: false; otpVerified?: true })
  | LoginOtpChallengeResponse;

export interface VerifyLoginOtpRequest {
  email: string;
  challengeToken: string;
  otp: string;
}

export interface ResendLoginOtpRequest {
  email: string;
  challengeToken: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  fullName: string;
  email: string;
  password: string;
  timezone?: string;
}

export interface RegisterResponse {
  accepted?: boolean;
  requiresEmailVerification: boolean;
  requiresOtp?: boolean;
  challengeToken?: string;
  maskedEmail?: string;
  expiresInSeconds?: number;
  resendCooldownSeconds?: number;
  message: string;
}

export interface VerifyRegistrationOtpRequest {
  email: string;
  challengeToken: string;
  otp: string;
}

export interface VerifyRegistrationOtpResponse {
  verified: boolean;
  registrationCompleted: boolean;
  otpVerified?: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  message: string;
  user?: AuthUser;
}

export interface ResendRegistrationOtpRequest {
  email: string;
  challengeToken: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface RequestPasswordOtpRequest {
  email: string;
}

export interface RequestPasswordOtpResponse {
  accepted: boolean;
  challengeToken: string;
  maskedEmail: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  message: string;
}

export interface VerifyPasswordOtpRequest {
  email: string;
  challengeToken: string;
  otp: string;
}

export interface VerifyPasswordOtpResponse {
  verified: boolean;
  resetToken: string;
  expiresAt: string;
  message: string;
}

export interface CompletePasswordResetRequest {
  resetToken: string;
  newPassword: string;
  confirmPassword: string;
}

export interface CompletePasswordResetResponse {
  passwordUpdated: boolean;
  sessionsRevoked: boolean;
  message: string;
  session?: AuthSession;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface UpdateProfileRequest {
  fullName?: string;
  phoneNumber?: string | null;
  timezone?: string;
  language?: 'en' | 'es' | 'hi' | 'fr' | 'de';
  themePreference?: 'light' | 'dark' | 'system';
  dateFormat?: 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY';
  timeFormat?: '12h' | '24h';
  defaultDashboardView?: 'overview' | 'devices' | 'control' | 'automation' | 'history';
}

export interface UploadAvatarRequest {
  dataUrl?: string;
  base64?: string;
  mimeType?: string;
  fileName?: string;
}

export interface UploadAvatarResponse {
  avatarUrl: string;
  updatedAt: string;
}

export interface RequestEmailChangeRequest {
  newEmail: string;
  currentPassword?: string;
}

export interface RequestEmailChangeResponse {
  requested: boolean;
  pendingEmail: string;
  currentEmail: string;
  message: string;
}

export interface AccountActivityEntry {
  id: string;
  action: string;
  resourceType: string;
  result: 'success' | 'failure' | 'denied';
  summary: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface SecurityOverviewResponse {
  lastSuccessfulLoginAt: string | null;
  authProviders: string[];
  emailVerified: boolean;
  pendingEmail: string | null;
  passwordResetHistory: AccountActivityEntry[];
  recentActivity: AccountActivityEntry[];
  sessions: SecuritySessionInfo[];
}

export interface AccountPreferences {
  themePreference: 'light' | 'dark' | 'system';
  language: 'en' | 'es' | 'hi' | 'fr' | 'de';
  timezone: string;
  dateFormat: 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY';
  timeFormat: '12h' | '24h';
  defaultDashboardView: 'overview' | 'devices' | 'control' | 'automation' | 'history';
  notifications: NotificationPreferences;
}

export interface UpdateAccountPreferencesRequest {
  themePreference?: 'light' | 'dark' | 'system';
  language?: 'en' | 'es' | 'hi' | 'fr' | 'de';
  timezone?: string;
  dateFormat?: 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY';
  timeFormat?: '12h' | '24h';
  defaultDashboardView?: 'overview' | 'devices' | 'control' | 'automation' | 'history';
  notifications?: Partial<NotificationPreferences>;
}

export interface DeleteAccountRequest {
  currentPassword?: string;
  confirmEmail?: string;
  confirmationText: string;
}

export interface DeleteAccountResponse {
  deleted: boolean;
  unboundDevicesCount: number;
  message: string;
}

export type DeletableDataCategory =
  | 'charging_history'
  | 'notifications'
  | 'device_events'
  | 'automation_schedules'
  | 'automation_rules';

export interface DeleteSelectedDataRequest {
  categories: DeletableDataCategory[];
  confirm: boolean;
}

export interface DeleteSelectedDataResponse {
  deletedCounts: Record<DeletableDataCategory, number>;
  totalDeleted: number;
  message: string;
}

export interface PersonalDataExportResponse {
  exportedAt: string;
  privacyDisclosures: {
    wifiPasswordsStoredInCloud: boolean;
    internalDeviceCredentialsIncluded: boolean;
    securityAuditRetentionPolicy: string;
  };
  profile: AuthUser;
  notificationPreferences: NotificationPreferences | null;
  devices: Array<Record<string, unknown>>;
  chargingSessions: Array<Record<string, unknown>>;
  supportTickets: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
  authSessions: Array<Record<string, unknown>>;
  securityAuditActivity: Array<Record<string, unknown>>;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
  confirmPassword?: string;
}

export interface DashboardOverviewResponse {
  totalDevices: number;
  connectedDevices: number;
  disconnectedDevices: number;
  activeChargingDevices: number;
  devices: SmartSwitchDevice[];
  recentActivity: ChargingHistoryEntry[];
  unreadNotifications: number;
}

export interface PairingClaimIntentRequest {
  publicDeviceId: string;
  claimCode: string;
  qrRawPayload?: string;
}

export interface PairingClaimIntentResponse {
  pairingSessionId: string;
  deviceId?: string;
  publicDeviceId: string;
  bleChallengeToken: string;
  expiresAt: string;
}

export interface PairingConfirmRequest {
  pairingSessionId: string;
  publicDeviceId: string;
  deviceProof: string;
  friendlyName: string;
}

export interface IssueCommandRequest {
  deviceId: string;
  commandType: 'POWER_ON' | 'POWER_OFF' | 'SET_MODE';
  mode?: ChargingMode;
  durationMinutes?: number;
  temporaryOverride?: boolean;
  transportPreference?: 'AUTO' | 'CLOUD' | 'BLE';
  commandIdentifier?: string;
}

export interface CommandExecutionResponse {
  commandId: string;
  deviceId: string;
  status: CommandLifecycleStatus;
  confirmedRelayState: RelayState | null;
  stateSeq: number | null;
  acknowledgedAt: string | null;
  message: string;
}

export interface UpdateRuleRequest {
  mode: ChargingMode;
  startPercent: number;
  stopPercent: number;
  durationMinutes: number;
  autoRevertToAuto: boolean;
  staleTelemetryPolicy?: 'PAUSE_AUTOMATION' | 'HOLD_OFF' | 'KEEP_LAST_SAFE_STATE';
  expectedVersion?: number;
  idempotencyKey?: string;
}

export interface CreateScheduleRequest {
  label: string;
  startTimeLocal: string;
  endTimeLocal: string;
  daysOfWeek: number[];
  repeatWeekly: boolean;
  enabled: boolean;
  timezone: string;
  targetProfileId?: string | null;
  isOneTime?: boolean;
  scheduledDate?: string | null;
  scheduleAction?: 'CHARGE_WINDOW' | 'START_ONLY' | 'STOP_ONLY';
  priority?: number;
}

export type AutomationRuleType =
  | 'battery_threshold'
  | 'time_schedule'
  | 'charging_duration'
  | 'manual_override'
  | 'low_battery_auto_start'
  | 'high_battery_auto_stop'
  | 'stale_telemetry_pause'
  | 'device_offline_fallback'
  | 'temperature_guard'
  | 'connectivity_alert'
  | 'custom_condition'
  | 'TIME_BASED'
  | 'DURATION_BASED'
  | 'BATTERY_THRESHOLD'
  | 'TEMPERATURE_GUARD'
  | 'DEVICE_CONNECTION'
  | 'MANUAL_OVERRIDE';

export type AutomationRuleActionType =
  | 'POWER_ON'
  | 'POWER_OFF'
  | 'PAUSE_AUTOMATION'
  | 'HOLD_OFF'
  | 'ENABLE_RULE_CONTROL'
  | 'NOTIFY_ONLY';

export interface AutomationRuleExecutionLimits {
  cooldownMinutes?: number;
  maxExecutionsPerDay?: number;
  maxRetries?: number;
  requireTargetTelemetry?: boolean;
  allowWhileOffline?: boolean;
}

export interface AutomationRuleItem {
  id: string;
  deviceId: string;
  targetProfileId?: string | null;
  ruleName: string;
  description?: string | null;
  ruleType: AutomationRuleType;
  triggerCondition: Record<string, unknown>;
  action: Record<string, unknown>;
  priority: number;
  enabled: boolean;
  timezone?: string;
  executionLimits?: AutomationRuleExecutionLimits;
  lastExecutedAt?: string | null;
  nextExecutionAt?: string | null;
  lastResult?: string | null;
  failureReason?: string | null;
  retryCount?: number;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRuleExecutionRecord {
  id: string;
  ruleId: string | null;
  deviceId: string;
  targetProfileId: string | null;
  ruleName: string;
  ruleType: string;
  triggeringCondition: Record<string, unknown>;
  previousState: string | null;
  selectedAction: string;
  commandId: string | null;
  hardwareAckStatus: string | null;
  executionResult: 'CLAIMED' | 'EXECUTED' | 'SKIPPED' | 'BLOCKED' | 'FAILED';
  failureReason: string | null;
  attemptNumber: number;
  windowKey: string | null;
  executedAt: string;
}

export interface CreateAutomationRuleRequest {
  ruleName: string;
  description?: string | null;
  targetProfileId?: string | null;
  ruleType: AutomationRuleType;
  triggerCondition: Record<string, unknown>;
  action: Record<string, unknown>;
  priority?: number;
  enabled?: boolean;
  timezone?: string;
  executionLimits?: AutomationRuleExecutionLimits;
}

export interface UpdateAutomationRuleRequest {
  ruleName?: string;
  description?: string | null;
  targetProfileId?: string | null;
  ruleType?: AutomationRuleType;
  triggerCondition?: Record<string, unknown>;
  action?: Record<string, unknown>;
  priority?: number;
  enabled?: boolean;
  timezone?: string;
  executionLimits?: AutomationRuleExecutionLimits;
  archived?: boolean;
}

export interface AutomationHistoryEntry {
  id: string;
  deviceId: string;
  category: 'COMMAND' | 'AUTOMATION' | 'SCHEDULE' | 'SAFETY' | 'TELEMETRY' | 'OVERRIDE';
  title: string;
  detail: string;
  outcome: 'SUCCESS' | 'PENDING' | 'FAILED' | 'WARNING' | 'INFO';
  source: string;
  createdAt: string;
}

export interface HistoryFilterParams {
  deviceId?: string;
  range: 'TODAY' | '7D' | '30D' | 'CUSTOM';
  fromIso?: string;
  toIso?: string;
}

export interface PerDeviceEmailPreference {
  email_enabled?: boolean;
  charging_events?: boolean;
  warning_emails?: boolean;
  critical_alerts?: boolean;
}

export interface NotificationPreferences {
  categories: Record<NotificationCategory, boolean>;
  pushEnabled: boolean;
  emailAlertsEnabled: boolean;
  inAppEnabled?: boolean;
  chargingUpdatesEnabled?: boolean;
  automationUpdatesEnabled?: boolean;
  deviceConnectivityEnabled?: boolean;
  informationalEmails?: boolean;
  warningEmails?: boolean;
  accountSecurityEmails?: boolean;
  dailySummaryEnabled?: boolean;
  monthlySummaryEnabled?: boolean;
  devicePreferences?: Record<string, PerDeviceEmailPreference>;
}

export interface TestEmailResponse {
  acceptedByBrevo: boolean;
  status: string;
  provider: string;
  providerMessageId: string | null;
  recipientEmail: string;
  subject: string;
  note: string;
}

export interface EmailDeliveryLogEntry {
  id: string;
  notification_id: string | null;
  channel: string;
  status: string;
  attempt_count: number;
  max_attempts: number;
  provider_message_id: string | null;
  provider_name: string | null;
  provider_status: string | null;
  recipient_email: string | null;
  subject: string | null;
  template_id: string | null;
  template_version: string | null;
  priority: string | null;
  accepted_at: string | null;
  delivered_at: string | null;
  bounced_at: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmailDeliveryListResponse {
  items: EmailDeliveryLogEntry[];
  page: number;
  limit: number;
  total: number | null;
}

export interface AdminEmailMonitoringResponse {
  metrics: {
    totalAttempted: number;
    acceptedByBrevo: number;
    deliveredConfirmed: number;
    bounced: number;
    rejected: number;
    failed: number;
    pendingRetries: number;
    suppressedCooldown: number;
    criticalAlertsSent: number;
  };
  brevoStatus: {
    configured: boolean;
    senderEmail: string;
    senderVerified: boolean | null;
    senderName: string;
    webhookSecretConfigured: boolean;
  };
  recentErrors: Array<{
    id: string;
    status: string;
    recipientEmail: string | null;
    subject: string | null;
    templateId: string | null;
    priority: string | null;
    attemptCount: number;
    errorMessage: string | null;
    createdAt: string;
  }>;
  emailEventHistory: EmailDeliveryLogEntry[];
}

export interface SecuritySessionInfo {
  id: string;
  deviceLabel: string;
  platform: string;
  lastActiveAt: string;
  current: boolean;
  deviceType?: string;
  browserOrPlatform?: string;
  loginMethod?: string;
  approximateLocation?: string | null;
  loginTime?: string;
  source?: 'auth_session' | 'push_device';
}

export interface RealtimeDeviceEvent {
  type:
    | 'device.status_changed'
    | 'device.connectivity'
    | 'device.status.updated'
    | 'device.connected'
    | 'device.disconnected'
    | 'charging.started'
    | 'charging.stopped'
    | 'telemetry.received'
    | 'command.ack'
    | 'command.acknowledged'
    | 'command.executed'
    | 'command.failed'
    | 'charging.configuration.updated'
    | 'notification.created'
    | 'notification.updated'
    | 'notification.read'
    | 'notification.deleted'
    | 'critical_alert.created'
    | 'critical_alert.updated'
    | 'session.updated';
  deviceId?: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

export type NotificationFilterTab =
  | 'ALL'
  | 'UNREAD'
  | 'READ'
  | 'CHARGING'
  | 'DEVICE'
  | 'WARNING'
  | 'CRITICAL'
  | 'SECURITY'
  | 'SUCCESS';

export interface NotificationListParams {
  page?: number;
  limit?: number;
  filter?: NotificationFilterTab;
  search?: string;
  deviceId?: string;
  from?: string;
  to?: string;
}

export interface NotificationsListResponse {
  items: AppNotification[];
  unreadCount: number;
  criticalUnreadCount?: number;
  page?: number;
  limit?: number;
  total?: number | null;
}

export interface NotificationDeliveryAttemptDto {
  id: string;
  notificationId: string | null;
  channel: 'in_app' | 'push' | 'email';
  status: string;
  attemptCount: number;
  providerMessageId: string | null;
  providerName: string | null;
  errorMessage: string | null;
  createdAt: string;
  deliveredAt?: string | null;
  bouncedAt?: string | null;
}

export interface NotificationDetailBundle {
  notification: AppNotification;
  device: {
    id: string;
    publicDeviceId: string;
    name: string;
    relayState: RelayState;
    isOnline: boolean;
    firmwareVersion: string | null;
    lastSeenAt: string | null;
  } | null;
  latestTelemetry: {
    batteryPercentage: number | null;
    reportedAt: string | null;
    isStale: boolean;
  } | null;
  recommendedAction: {
    label: string;
    description: string;
    route: string;
  };
  deliveryAttempts: NotificationDeliveryAttemptDto[];
  relatedActivity: Array<{
    id: string;
    eventType: string;
    summary: string;
    occurredAt: string;
  }>;
}

export interface CriticalAlertItem {
  id: string;
  deviceId: string;
  deviceName: string;
  publicDeviceId: string;
  faultCode: string;
  category: string;
  severity: 'info' | 'warning' | 'critical';
  source: string;
  description: string;
  chargingDisabled: boolean;
  safetyLockActivated: boolean;
  controllerSafetyState: string;
  status: 'ACTIVE' | 'RECOVERED';
  detectedAt: string;
  latestOccurrenceAt: string;
  occurrenceCount: number;
  recoveredAt: string | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
}

export interface NotificationHistoryItem {
  id: string;
  notificationId: string | null;
  eventId: string;
  notificationType: string;
  title: string | null;
  deviceId: string | null;
  deviceName: string | null;
  channel: string;
  deliveryStatus: string;
  isRead: boolean | null;
  failureReason: string | null;
  createdAt: string;
}

export interface DeviceRoom {
  id: string;
  name: string;
  icon: string;
  sortOrder: number;
  deviceCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRoomRequest {
  name: string;
  icon?: string;
}

export interface UpdateRoomRequest {
  name?: string;
  icon?: string;
}

export interface DeviceGroup {
  id: string;
  name: string;
  description: string | null;
  deviceIds: string[];
  deviceCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateGroupRequest {
  name: string;
  description?: string | null;
  deviceIds?: string[];
}

export interface UpdateGroupRequest {
  name?: string;
  description?: string | null;
  deviceIds?: string[];
}

export interface DeviceCommandEntry {
  id: string;
  deviceId: string;
  commandType: string;
  commandPayload: Record<string, unknown>;
  commandStatus:
    | 'PENDING'
    | 'SENT'
    | 'ACKNOWLEDGED'
    | 'EXECUTED'
    | 'FAILED'
    | 'EXPIRED'
    | 'REJECTED'
    | 'CANCELLED'
    | string;
  commandIdentifier: string;
  createdAt: string;
  sentAt: string | null;
  acknowledgedAt: string | null;
  executedAt: string | null;
  expiresAt: string;
  errorMessage: string | null;
}

export interface DeviceActivityEntry {
  id: string;
  deviceId: string;
  eventType: string;
  eventSource: string;
  occurredAt: string;
  summary: string;
  metadata?: Record<string, unknown>;
}

export interface UpdateDeviceRequest {
  name?: string;
  device_name?: string;
  roomId?: string | null;
  room_id?: string | null;
  device_status?: 'active' | 'disabled';
  wifiSsid?: string | null;
  wifi_ssid?: string | null;
  targetDeviceKind?:
    | 'unverified'
    | 'controller_phone'
    | 'laptop'
    | 'tablet'
    | 'earbuds'
    | 'smartwatch'
    | 'other';
  target_device_kind?:
    | 'unverified'
    | 'controller_phone'
    | 'laptop'
    | 'tablet'
    | 'earbuds'
    | 'smartwatch'
    | 'other';
  pairedPhoneClientId?: string | null;
  paired_phone_client_id?: string | null;
}

export interface DeviceListFilters {
  q?: string;
  roomId?: string;
  groupId?: string;
  connectionStatus?: 'online' | 'offline' | 'reconnecting';
  sort?: 'name_asc' | 'name_desc' | 'registered_desc' | 'last_seen_desc';
  page?: number;
  limit?: number;
}

export interface DeviceDetailBundle {
  device: SmartSwitchDevice;
  rule: ChargingRuleConfig | null;
  schedules: ChargingSchedule[];
  room?: DeviceRoom | null;
  groups?: DeviceGroup[];
  targetProfiles?: TargetDeviceProfile[];
  activeTargetProfile?: TargetDeviceProfile | null;
  commands?: DeviceCommandEntry[];
  activity?: DeviceActivityEntry[];
  health?: DeviceHealthSnapshotDto | null;
  faults?: DeviceFaultDto[];
  latestTelemetry?: {
    batteryPercentage: number | null;
    chargingState: string;
    powerState: string;
    connectionType: string;
    source: string;
    reportedAt: string | null;
    isStale: boolean;
  } | null;
}

export interface CreateTargetProfileRequest {
  category: TargetDeviceCategory;
  displayName?: string;
  manufacturer?: string | null;
  model?: string | null;
  isControllerPhone?: boolean;
  pairedPhoneClientId?: string | null;
  preferredMode?: ChargingMode;
  startPercent?: number;
  stopPercent?: number;
  durationMinutes?: number;
  notificationsEnabled?: boolean;
  automationPreferences?: {
    autoRevertToAuto?: boolean;
    staleTelemetryPolicy?: StaleTelemetryPolicy;
  };
  activateNow?: boolean;
}

export interface UpdateTargetProfileRequest {
  category?: TargetDeviceCategory;
  displayName?: string;
  manufacturer?: string | null;
  model?: string | null;
  isControllerPhone?: boolean;
  pairedPhoneClientId?: string | null;
  preferredMode?: ChargingMode;
  startPercent?: number;
  stopPercent?: number;
  durationMinutes?: number;
  notificationsEnabled?: boolean;
  automationPreferences?: {
    autoRevertToAuto?: boolean;
    staleTelemetryPolicy?: StaleTelemetryPolicy;
  };
}

export interface ActivateTargetProfileResponse {
  activated: boolean;
  status: 'ACTIVATED' | 'AWAITING_STOP_CONFIRMATION';
  profile: TargetDeviceProfile;
  commandIdentifier?: string | null;
  message: string;
}

export type AutomationSyncStatus = 'PENDING_SYNC' | 'SYNCHRONIZED' | 'CONFLICT' | 'FAILED';

export type TelemetryFreshnessState =
  | 'FRESH'
  | 'STALE'
  | 'UNAVAILABLE'
  | 'INVALID'
  | 'OUT_OF_ORDER';

export type ManualOverridePolicy =
  | 'UNTIL_CANCELLED'
  | 'DURATION'
  | 'NEXT_SCHEDULE_TRANSITION';

export interface AutomationStatusSummary {
  desiredState: 'ON' | 'OFF';
  actualRelayState: RelayState;
  machineState: string;
  winningRule: string;
  reason: string;
  telemetry: {
    freshness: TelemetryFreshnessState;
    percentage: number | null;
    reportedAt: string | null;
    reason: string;
    source?: string | null;
    sourceCategory?: 'DEVICE_HARDWARE' | 'MOBILE_LOCAL' | 'OS_INTEGRATION' | 'UNAVAILABLE';
  };
  sync: {
    configurationVersion: number;
    appliedVersion: number;
    syncStatus: AutomationSyncStatus;
    lastSyncedAt: string | null;
  };
  duration?: {
    status: string;
    expiresAt: string | null;
    remainingSeconds: number | null;
  };
  safetyLocked?: boolean;
  safetyLockReason?: string | null;
  activeScheduleId?: string | null;
  activeCustomRuleId?: string | null;
  blockedReason?: string | null;
  nextScheduledRunAt?: string | null;
  targetTelemetryBlocked?: boolean;
  manualOverride?: {
    state: 'ON' | 'OFF';
    policy: ManualOverridePolicy;
    startedAt: string;
    expiresAt: string | null;
    reason?: string | null;
  } | null;
  chargingLifecycleState?: import('../domain/charging.js').ChargingLifecycleState;
}

export interface ManualOverrideRequest {
  state: 'ON' | 'OFF';
  policy: ManualOverridePolicy;
  duration_minutes?: number;
  next_transition_at?: string;
  reason?: string;
}

export interface AnalyticsOverviewSummary {
  dateRange: { from: string | null; to: string | null };
  timezone?: string;
  overview: {
    totalChargingSessions: number;
    activeChargingSessions: number;
    successfulSessions?: number;
    failedSessions?: number;
    interruptedSessions?: number;
    totalDurationSeconds: number;
    totalTimeActiveSeconds?: number;
    averageDurationSeconds: number;
    totalMeasuredEnergyWh?: number | null;
    averageEnergyWhPerSession?: number | null;
    hasMeasuredEnergyData?: boolean;
    estimatedCost?: {
      available: boolean;
      amount: number | null;
      currency: string;
      ratePerKwh: number | null;
      isEstimated: true;
    };
    mostRecentDevice: { id: string; name: string } | null;
    onlineDevices: number;
    offlineDevices: number;
    peakObservedPowerW?: number | null;
    averageObservedPowerW?: number | null;
    safetyShutdownCount?: number;
    faultCount?: number;
    telemetryCoveragePercent?: number | null;
    perTargetDeviceBreakdown?: Array<{
      targetProfileId: string | null;
      displayName: string;
      category: string;
      sessions: number;
      totalDurationSeconds: number;
      totalEnergyWh: number | null;
    }>;
    perCategoryEnergyBreakdown?: Array<{
      category: string;
      sessions: number;
      totalEnergyWh: number | null;
    }>;
  };
}

export interface ChargingTrendBucket {
  bucket: string;
  sessions: number;
  successfulSessions?: number;
  failedSessions?: number;
  totalDurationSeconds: number;
  estimatedEnergyWh: number | null;
}

export interface ChargingTrendsResponse {
  dateRange: { from: string | null; to: string | null };
  timezone?: string;
  granularity: 'daily' | 'weekly' | 'monthly';
  units: { duration: string; energy: string };
  series: ChargingTrendBucket[];
  deviceComparison: Array<{
    deviceId: string;
    deviceName: string;
    sessions: number;
    totalDurationSeconds: number;
    measuredEnergyWh?: number | null;
  }>;
  durationDistribution?: Array<{ label: string; count: number }>;
  modeDistribution?: Array<{ mode: string; count: number }>;
  outcomeBreakdown?: {
    completed: number;
    interrupted: number;
    failed: number;
    active: number;
  };
  batteryThresholdActivity?: Array<{
    bucket: string;
    minStartPercent: number | null;
    maxEndPercent: number | null;
    sampleCount: number;
  }>;
}

export interface AutomationAnalyticsResponse {
  dateRange: { from: string | null; to: string | null };
  configuredModeCounts: Record<string, number>;
  sessionTriggerCounts: Record<string, number>;
  activeOverridesCount: number;
  synchronizedConfigurations: number;
  automationPausesCount?: number;
  missedSchedulesCount?: number;
  failedCommandsCount?: number;
  telemetryInterruptionsCount?: number;
  safetyOverridesCount?: number;
  recentTransitions?: Array<{
    sessionId: string;
    deviceId: string;
    deviceName: string;
    startedAt: string;
    stoppedAt: string | null;
    triggerMode: string;
    startTrigger: string | null;
    stopReason: string | null;
    sessionStatus: string;
  }>;
}

export interface DeviceFaultDto {
  id: string;
  device_id: string;
  fault_code: string;
  fault_domain?: 'ELECTRICAL' | 'THERMAL' | 'CONTROLLER_COMM' | 'SYSTEM';
  category: string;
  severity: 'info' | 'warning' | 'critical';
  source: string;
  description: string;
  charging_disabled: boolean;
  safety_lock_activated: boolean;
  status: 'ACTIVE' | 'RECOVERED';
  detected_at: string;
  latest_occurrence_at?: string | null;
  occurrence_count?: number;
  recovered_at: string | null;
  session_id?: string | null;
  measured_values?: Record<string, unknown>;
  threshold_values?: Record<string, unknown>;
  policy_version?: string | null;
  automatic_action_taken?: string | null;
  shutdown_ack_status?: 'NOT_REQUIRED' | 'REQUESTED' | 'CONFIRMED' | 'TIMED_OUT';
  investigation_status?: 'OPEN' | 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RECOVERY_REQUESTED' | 'RESOLVED';
  recovery_eligibility?: 'AUTOMATIC' | 'OWNER_VERIFIED' | 'PHYSICAL_INSPECTION_REQUIRED';
  requires_physical_inspection?: boolean;
  acknowledged_at?: string | null;
  acknowledged_by?: string | null;
  resolution_notes?: string | null;
}

export interface ElectricalHistoryPoint {
  reportedAt: string;
  voltageV: number | null;
  currentA: number | null;
  calculatedPowerW: number | null;
  reportedPowerW: number | null;
  energyWh: number | null;
  chargerTempC: number | null;
  connectorTempC: number | null;
  measurementValid: boolean;
  sensorId: string | null;
  chargingSessionId: string | null;
  targetProfileId: string | null;
}

export interface ElectricalTelemetryAnalyticsResponse {
  deviceId: string | null;
  dateRange: { from: string | null; to: string | null };
  timezone: string;
  summary: {
    maxObservedPowerW: number | null;
    averageObservedPowerW: number | null;
    totalEnergyWh: number | null;
    totalEnergyKwh: number | null;
    energyMethod: 'hardware_counter' | 'calculated_trapezoidal' | 'unavailable';
    totalChargingDurationSeconds: number;
    sampleCount: number;
    validSampleCount: number;
    gapCount: number;
    sensorFaultCount: number;
    maxChargerTempC: number | null;
    maxConnectorTempC: number | null;
    methodologyNote: string;
  };
  series: ElectricalHistoryPoint[];
  gaps: Array<{ from: string; to: string; durationSeconds: number }>;
  dailyEnergySummaries: Array<{ bucket: string; energyWh: number; kwh: number; durationSeconds: number; sampleCount: number }>;
  weeklyEnergySummaries: Array<{ bucket: string; energyWh: number; kwh: number; durationSeconds: number; sampleCount: number }>;
}

export interface DeviceHealthSnapshotDto {
  deviceId: string;
  deviceIdentifier: string;
  deviceName: string;
  relayState: string;
  firmwareVersion: string | null;
  lastHeartbeatAt: string | null;
  lastSynchronizedAt: string | null;
  connectivity: {
    status: 'online' | 'offline' | 'reconnecting';
    wifiConnected: boolean;
    cloudConnected: boolean;
    isStale: boolean;
  };
  safetyLocked: boolean;
  safetyLockReason: string | null;
  activeFaultCount: number;
  liveElectrical?: import('../domain/charging.js').LiveElectricalSnapshot | null;
  metrics: {
    outputVoltage: { value: number | null; unit: string; available: boolean; isStale: boolean };
    outputCurrent: { value: number | null; unit: string; available: boolean; isStale: boolean };
    computedOutputPower: { value: number | null; unit: string; available: boolean; isStale: boolean };
    controllerTemperature: { value: number | null; unit: string; available: boolean; isStale: boolean };
  };
}

export interface DeviceAnalyticsResponse {
  dateRange: { from: string | null; to: string | null };
  devices: Array<{ id: string; device_name: string; connection_status: string; last_seen_at: string | null }>;
  faultSummary: {
    total: number;
    active: number;
    recentFaults: DeviceFaultDto[];
  };
  energyEstimate: {
    available: boolean;
    isEstimated: true;
    estimatedEnergyWh: number | null;
    averagePowerW: number | null;
    measuredSamplesCount: number;
    skippedGapCount: number;
    methodologyNote: string;
  };
  deviceComparisonRows?: Array<{
    deviceId: string;
    deviceName: string;
    roomName: string | null;
    sessionsCount: number;
    totalDurationSeconds: number;
    averageDurationSeconds: number;
    measuredEnergyWh: number | null;
    estimatedCostAmount: number | null;
    estimatedCostCurrency: string;
    lastSessionAt: string | null;
    compatibleTelemetry: boolean;
  }>;
}

export interface ChargingSessionRecord {
  id: string;
  deviceId: string;
  deviceName: string;
  publicDeviceId?: string | null;
  targetProfileId?: string | null;
  targetCategory?: string | null;
  targetDisplayName?: string | null;
  startedAt: string;
  stoppedAt: string | null;
  durationSeconds: number | null;
  startPercent: number | null;
  endPercent: number | null;
  startThresholdPercent?: number | null;
  stopThresholdPercent?: number | null;
  requestedPowerW?: number | null;
  negotiatedProtocol?: string | null;
  negotiatedVoltageV?: number | null;
  negotiatedCurrentA?: number | null;
  negotiatedPowerW?: number | null;
  peakPowerW?: number | null;
  averagePowerW?: number | null;
  peakChargerTempC?: number | null;
  peakConnectorTempC?: number | null;
  energyMethod?: string | null;
  incompleteTelemetry?: boolean;
  telemetrySampleCount?: number;
  startCommandId?: string | null;
  stopCommandId?: string | null;
  faultCount?: number;
  triggerMode: string;
  automationMode: string | null;
  startReason: string | null;
  stopReason: string | null;
  actualControllerState: string | null;
  sessionStatus: 'completed' | 'interrupted' | 'failed' | 'active' | 'incomplete' | 'unknown';
  telemetrySource: string | null;
  measuredEnergyWh: number | null;
  estimatedEnergyWh: number | null;
}

export interface ChargingSessionDetailBundle {
  session: ChargingSessionRecord;
  device: {
    id: string;
    name: string;
    publicDeviceId: string;
    relayState: RelayState;
    isOnline: boolean;
    firmwareVersion: string | null;
  } | null;
  battery: {
    startPercent: number | null;
    endPercent: number | null;
    recordedAt: string | null;
    source: string | null;
  };
  electrical: {
    avgVoltageV: number | null;
    avgCurrentA: number | null;
    avgPowerW: number | null;
    peakPowerW: number | null;
    avgTemperatureC: number | null;
    avgConnectorTempC?: number | null;
    peakTemperatureC?: number | null;
    peakConnectorTempC?: number | null;
    measuredEnergyWh: number | null;
    energyMethod?: 'hardware_counter' | 'calculated_trapezoidal' | 'unavailable';
    isEstimated: boolean;
    incompleteTelemetry?: boolean;
    sampleCount: number;
    skippedGapCount: number;
    methodologyNote: string;
    samples: Array<{
      reportedAt: string;
      voltageV: number | null;
      currentA: number | null;
      powerW: number | null;
      temperatureC: number | null;
      connectorTempC?: number | null;
    }>;
  };
  automation: {
    triggeringRule: string | null;
    startThresholdPercent: number | null;
    stopThresholdPercent: number | null;
    startCommand: { id: string; status: string; issuedAt: string; ackedAt: string | null } | null;
    stopCommand: { id: string; status: string; issuedAt: string; ackedAt: string | null } | null;
  };
  faults: DeviceFaultDto[];
  events: DeviceActivityEntry[];
}

export interface ReportSettingsDto {
  reportFrequency: 'none' | 'daily' | 'weekly' | 'monthly';
  dailySummaryEnabled: boolean;
  weeklySummaryEnabled: boolean;
  monthlySummaryEnabled: boolean;
  reportDeliveryEmail: string | null;
  reportTimezone: string;
  reportDeviceId: string | null;
  electricityRatePerKwh: number | null;
  electricityCurrency: string;
}

export interface AdminSessionContextDto {
  userId: string;
  email: string;
  fullName: string;
  role: import('../domain/charging.js').AdminRole;
  roleLabel: string;
  permissions: import('../domain/charging.js').AdminPermission[];
  source: 'database' | 'env_bootstrap';
}

export interface AdminServiceCheckDto {
  name: string;
  status: 'healthy' | 'degraded' | 'unavailable';
  detail: string;
  checkedAt: string;
}

export interface AdminDashboardOverviewDto {
  generatedAt: string;
  statistics: {
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    newRegistrations7d: number;
    totalDevices: number;
    onlineDevices: number;
    offlineDevices: number;
    activeChargingSessions: number;
    completedChargingSessions: number;
    reportedDeviceFaults: number;
    activeDeviceFaults: number;
    openSupportTickets: number;
    escalatedSupportTickets: number;
  };
  systemStatus: {
    backendApi: AdminServiceCheckDto;
    database: AdminServiceCheckDto;
    supabaseAuth: AdminServiceCheckDto;
    emailService: AdminServiceCheckDto;
    deviceComms: AdminServiceCheckDto;
    backgroundJobs: AdminServiceCheckDto;
  };
  recentTrends: Array<{
    date: string;
    sessions: number;
    newUsers: number;
    faults: number;
  }>;
}

export interface AdminSystemHealthDto {
  checkedAt: string;
  overallStatus: 'healthy' | 'degraded';
  checks: AdminServiceCheckDto[];
  metrics: {
    wsConnectedDevices: number;
    wsConnectedUsers: number;
    mqttConfigured: boolean;
    mqttConnected: boolean;
    brevoConfigured: boolean;
    brevoSenderVerified: boolean | null;
    failedEmails24h: number;
    activeFaults: number;
    backgroundSweeps: Array<{
      name: string;
      intervalSeconds: number;
      lastRunAt: string | null;
      lastOutcome: 'ok' | 'error' | 'not_started_in_process';
      lastError: string | null;
    }>;
  };
  recentFailures: Array<{
    id: string;
    source: 'fault' | 'email_delivery' | 'audit';
    title: string;
    detail: string;
    occurredAt: string;
  }>;
}

export interface AdminUserSummaryDto {
  id: string;
  fullName: string;
  email: string | null;
  accountStatus: string;
  deviceCount: number;
  openSupportTickets: number;
  lastLoginAt: string | null;
  createdAt: string;
  suspendedAt: string | null;
  suspensionReason: string | null;
}

export interface AdminUserDetailDto {
  user: AdminUserSummaryDto & {
    phoneNumber: string | null;
    timezone: string;
    language: string;
    suspendedBy: string | null;
  };
  devices: Array<{
    id: string;
    name: string;
    publicDeviceId: string;
    connectionStatus: string;
    relayState: string;
    firmwareVersion: string | null;
    lastSeenAt: string | null;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    resourceType: string;
    result: string;
    createdAt: string;
  }>;
  supportHistory: SupportTicketDto[];
}

export interface AdminDeviceSummaryDto {
  id: string;
  publicDeviceId: string;
  name: string;
  model: string;
  firmwareVersion: string | null;
  ownerId: string | null;
  ownerEmail: string | null;
  ownerName: string | null;
  connectionStatus: string;
  relayState: string;
  safetyLocked: boolean;
  activeFaultCount: number;
  lastSeenAt: string | null;
  registeredAt: string;
}

export interface AdminDeviceDetailDto {
  device: AdminDeviceSummaryDto;
  telemetryHistory: Array<{
    id: string;
    voltage: number | null;
    current: number | null;
    temperature: number | null;
    batteryPercentage: number | null;
    source: string;
    reportedAt: string;
  }>;
  commandHistory: Array<{
    id: string;
    commandType: string;
    status: string;
    issuedAt: string;
    ackedAt: string | null;
    failureReason: string | null;
  }>;
  faults: DeviceFaultDto[];
  activity: DeviceActivityEntry[];
}

export interface AdminChargingActivityDto {
  sessions: Array<
    ChargingSessionRecord & {
      ownerEmail: string | null;
      ownerName: string | null;
      latestCommandAck: string | null;
    }
  >;
  faults: Array<
    DeviceFaultDto & {
      deviceName: string;
      publicDeviceId: string | null;
    }
  >;
  page: number;
  limit: number;
  total: number | null;
}

export interface AdminAuditLogDto {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  deviceId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  result: 'success' | 'failure' | 'denied';
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AdminRoleAssignmentDto {
  userId: string;
  email: string | null;
  fullName: string | null;
  role: import('../domain/charging.js').AdminRole;
  roleLabel: string;
  permissions: import('../domain/charging.js').AdminPermission[];
  isActive: boolean;
  grantedBy: string | null;
  grantReason: string | null;
  source: 'database' | 'env_bootstrap';
  createdAt: string;
  updatedAt: string;
}

export interface AdminSystemSettingDto {
  key: string;
  value: unknown;
  description: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface SupportTicketDto {
  id: string;
  ticketNumber: string;
  userId: string | null;
  requesterName: string;
  requesterEmail: string;
  deviceId: string | null;
  deviceName?: string | null;
  sessionId?: string | null;
  subject: string;
  category: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  status: 'submitted' | 'open' | 'in_progress' | 'waiting_user' | 'escalated' | 'resolved' | 'closed';
  assignedAdminId: string | null;
  assignedAdminEmail?: string | null;
  escalatedSafety: boolean;
  diagnosticReport?: DeviceDiagnosticReportDto | null;
  satisfactionRating?: number | null;
  satisfactionComment?: string | null;
  resolutionConfirmed?: boolean | null;
  unreadByUser?: boolean;
  unreadByAdmin?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketMessageDto {
  id: string;
  ticketId: string;
  authorUserId: string | null;
  authorRole: 'user' | 'admin' | 'system';
  isInternalNote: boolean;
  message: string;
  createdAt: string;
}

export interface SupportAttachmentDto {
  id: string;
  ticketId: string;
  messageId: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  scanStatus: string;
  createdAt: string;
}

export interface SupportTicketStatusHistoryDto {
  id: string;
  ticketId: string;
  changedBy: string | null;
  previousStatus: string | null;
  newStatus: string | null;
  previousPriority: string | null;
  newPriority: string | null;
  previousAssignedAdminId: string | null;
  newAssignedAdminId: string | null;
  note: string | null;
  createdAt: string;
}

export interface DeviceDiagnosticReportDto {
  generatedAt: string;
  deviceId: string;
  publicDeviceId: string;
  deviceName: string;
  hardwareModel: string;
  firmwareVersion: string | null;
  connectionStatus: string;
  connectionType: string | null;
  lastSeenAt: string | null;
  relayState: string;
  safetyLocked: boolean;
  recentFaults: Array<{ code: string; severity: string; status: string; detectedAt: string }>;
  recentCommandFailures: Array<{ commandType: string; status: string; reason: string | null; issuedAt: string }>;
  telemetryAvailability: {
    hasRecentElectricalTelemetry: boolean;
    hasRecentBatteryTelemetry: boolean;
    lastTelemetryAt: string | null;
  };
  appVersion: string;
  redactionNotice: string;
}

export interface SupportTicketDetailDto {
  ticket: SupportTicketDto;
  messages: SupportTicketMessageDto[];
  attachments?: SupportAttachmentDto[];
  statusHistory?: SupportTicketStatusHistoryDto[];
}

export interface CreateSupportTicketRequest {
  name?: string;
  email?: string;
  deviceId?: string | null;
  sessionId?: string | null;
  subject: string;
  category?:
    | 'general'
    | 'account'
    | 'login_otp'
    | 'pairing'
    | 'bluetooth'
    | 'wifi'
    | 'charging'
    | 'automation'
    | 'hardware'
    | 'safety_fault'
    | 'bug_report'
    | 'feature_request'
    | 'connectivity'
    | 'firmware'
    | 'billing';
  priority?: 'low' | 'normal' | 'high' | 'critical';
  message: string;
  diagnosticReport?: DeviceDiagnosticReportDto | null;
}

export interface HelpArticleDto {
  id: string;
  slug: string;
  categoryKey: string;
  categoryLabel: string;
  title: string;
  summary: string;
  steps: string[];
  warnings: string[];
  relatedSlugs: string[];
  isPopular: boolean;
  viewCount: number;
  updatedAt: string;
}

export interface HelpFaqDto {
  id: string;
  slug: string;
  categoryKey: string;
  question: string;
  answer: string;
  relatedArticleSlug: string | null;
  sortOrder: number;
  updatedAt: string;
}

export interface HelpCategorySummaryDto {
  categoryKey: string;
  categoryLabel: string;
  articleCount: number;
}

export interface HelpSearchResponseDto {
  query: string;
  categories: HelpCategorySummaryDto[];
  articles: HelpArticleDto[];
  faqs: HelpFaqDto[];
}

export type FirmwareReleaseChannel = 'development' | 'beta' | 'stable' | 'emergency';
export type FirmwareReleaseStatus =
  | 'draft'
  | 'published'
  | 'paused'
  | 'stopped'
  | 'deprecated'
  | 'withdrawn';
export type FirmwareJobStatus =
  | 'pending'
  | 'downloading'
  | 'verifying'
  | 'transferring'
  | 'installing'
  | 'rebooting'
  | 'verifying_installation'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'recovery_required';

export interface FirmwareRolloutPolicyDto {
  stage: 'internal' | 'beta' | 'percentage' | 'full';
  percentage: number;
  betaDeviceIds?: string[];
  requireOutputOff?: boolean;
}

export interface FirmwareReleaseDto {
  id: string;
  version: string;
  buildIdentifier: string;
  hardwareModel: string;
  compatibleRevisions: string[];
  minBootloaderVersion: string | null;
  minCurrentVersion?: string | null;
  requiredFlashKb?: number | null;
  requiredFeatures?: string[];
  isMandatory?: boolean;
  releaseChannel: FirmwareReleaseChannel;
  releaseStatus: FirmwareReleaseStatus;
  releaseNotes: string;
  fileSizeBytes: number;
  checksumSha256: string;
  signatureEd25519: string;
  signingKeyId: string;
  securityEpoch: number;
  allowDowngrade: boolean;
  supportsWifiOta: boolean;
  supportsBleOta: boolean;
  rolloutPolicy: FirmwareRolloutPolicyDto;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FirmwareUpdateCheckDto {
  deviceId: string;
  deviceName: string;
  hardwareModel: string;
  hardwareRevision: string | null;
  currentFirmwareVersion: string | null;
  bootloaderVersion: string | null;
  flashSizeKb?: number | null;
  reportedFeatures?: string[];
  lastFirmwareCheckAt?: string | null;
  otaSupported: boolean;
  otaTransport: 'none' | 'wifi' | 'ble' | 'both';
  rollbackSupported: boolean;
  safetyReady: boolean;
  safetyBlockReasons: string[];
  compatibilityReasons?: string[];
  updateAvailable: boolean;
  compatibleRelease: FirmwareReleaseDto | null;
  eligibilityReason: string;
  architectureNote: string;
}

export interface FirmwareUpdateJobDto {
  id: string;
  deviceId: string;
  deviceName?: string;
  publicDeviceId?: string;
  releaseId: string;
  previousVersion: string | null;
  targetVersion: string;
  updateMethod: 'wifi' | 'ble';
  status: FirmwareJobStatus;
  authorizationStatus?: 'REQUESTED' | 'AUTHORIZED' | 'DENIED';
  idempotencyKey?: string | null;
  progressPercent: number;
  bytesTransferred: number;
  retryCount: number;
  failureReason: string | null;
  controllerAcknowledged: boolean;
  rollbackResult: 'none' | 'rolled_back' | 'recovery_mode' | 'failed' | null;
  currentPhaseLabel?: string;
  lastProgressAt?: string | null;
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
}

export interface FirmwareUpdateEventDto {
  id: string;
  jobId: string;
  stage: string;
  source: 'backend' | 'controller' | 'ble_client' | 'admin';
  message: string;
  createdAt: string;
}

export interface FirmwareUpdateJobDetailDto {
  job: FirmwareUpdateJobDto;
  events: FirmwareUpdateEventDto[];
}

export interface FirmwareJobStartResponseDto {
  job: FirmwareUpdateJobDto;
  signedManifest: {
    releaseId: string;
    version: string;
    hardwareModel: string;
    checksumSha256: string;
    signatureEd25519: string;
    signingKeyId: string;
    fileSizeBytes: number;
    securityEpoch: number;
  };
  controllerCommandDispatched: boolean;
  blePackageSignedUrl: string | null;
  note: string;
}

export interface AdminFirmwareHistoryResponseDto {
  items: FirmwareUpdateJobDto[];
  metrics: {
    totalJobs: number;
    completedCount: number;
    failedCount: number;
    inProgressCount: number;
    recoveryRequiredCount: number;
  };
}

export type SimulatorTelemetryScenario =
  | 'normal'
  | 'increasing'
  | 'decreasing'
  | 'at_threshold'
  | 'unavailable'
  | 'stale'
  | 'sudden_change'
  | 'invalid'
  | 'interrupted'
  | 'spike'
  | 'high_temp'
  | 'overcurrent'
  | 'missing_electrical';

export type SimulatorFaultType =
  | 'OVERCURRENT'
  | 'OVERTEMPERATURE'
  | 'OVERVOLTAGE'
  | 'UNDERVOLTAGE'
  | 'SENSOR_FAILURE'
  | 'RELAY_FAILURE'
  | 'CONTROLLER_RESTART'
  | 'WATCHDOG_EVENT'
  | 'FIRMWARE_VERIFICATION_FAILURE';

export interface SimulatorVirtualDeviceDto {
  id: string;
  virtualDeviceCode: string;
  deviceName: string;
  hardwareModel: string;
  hardwareRevision: string;
  simulatedFirmwareVersion: string;
  bootloaderVersion: string;
  otaSupported: boolean;
  rollbackSupported: boolean;
  isSimulated: true;
  simulationStatus: 'running' | 'paused' | 'stopped';
  connectionStatus: 'online' | 'offline' | 'reconnecting';
  bleConnected: boolean;
  wifiConnected: boolean;
  cloudConnected: boolean;
  internetAvailable: boolean;
  backendAvailable: boolean;
  websocketConnected: boolean;
  chargingState: 'ON' | 'OFF' | 'FAULT';
  automationMode: 'AUTO_SOC' | 'MANUAL_ON' | 'MANUAL_OFF' | 'SCHEDULE' | 'DURATION' | 'PAUSED';
  startPercentage: number;
  stopPercentage: number;
  simulatedBatteryPct: number;
  batteryMinPct: number;
  batteryMaxPct: number;
  batteryIncreaseRatePerMin: number;
  batteryDecreaseRatePerMin: number;
  telemetryIntervalSec: number;
  telemetryScenario: SimulatorTelemetryScenario;
  usbVoltageV: number | null;
  usbCurrentA: number | null;
  powerW: number | null;
  energyWh: number;
  temperatureC: number | null;
  deviceHealth: 'healthy' | 'degraded' | 'fault' | 'offline';
  activeFaultCode: string | null;
  safetyLocked: boolean;
  automationConfig: Record<string, unknown>;
  connectivityConfig: Record<string, unknown>;
  simulatedClockMs: number;
  clockPaused: boolean;
  simulationRuntimeSec: number;
  lastTelemetryAt: string | null;
  lastCommunicationAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SimulatorEventDto {
  id: string;
  virtualDeviceId: string;
  isSimulated: true;
  category:
    | 'lifecycle'
    | 'command'
    | 'telemetry'
    | 'automation'
    | 'connectivity'
    | 'fault'
    | 'firmware'
    | 'notification_test'
    | 'scenario';
  eventType: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  simulatedAt: string;
  createdAt: string;
}

export interface SimulatorSessionDto {
  id: string;
  virtualDeviceId: string;
  isSimulated: true;
  source: 'simulator';
  status: 'active' | 'completed' | 'interrupted' | 'fault_aborted';
  automationMode: string;
  startBatteryPct: number | null;
  endBatteryPct: number | null;
  durationSeconds: number;
  simulatedEnergyWh: number;
  startedAt: string;
  endedAt: string | null;
}

export interface SimulatorScenarioStepResult {
  step: string;
  passed: boolean;
  detail: string;
}

export interface SimulatorScenarioRunDto {
  id: string;
  virtualDeviceId: string | null;
  scenarioKey: string;
  scenarioName: string;
  isSimulated: true;
  passed: boolean;
  steps: SimulatorScenarioStepResult[];
  summary: string;
  createdAt: string;
}

export interface SimulatorDeviceDetailDto {
  device: SimulatorVirtualDeviceDto;
  telemetryLogs: Array<Record<string, unknown>>;
  sessions: SimulatorSessionDto[];
  events: SimulatorEventDto[];
  scenarioRuns: SimulatorScenarioRunDto[];
  analyticsSummary: {
    totalSessions: number;
    totalDurationSeconds: number;
    totalSimulatedEnergyWh: number;
    isSimulated: true;
  };
}

export type OverallSafetyState = 'SAFE' | 'WARNING' | 'CRITICAL' | 'LOCKED' | 'UNAVAILABLE';

export interface SafetyPolicyDto {
  id?: string;
  policyVersion: string;
  isActive: boolean;
  maxPowerEnvelopeW: number;
  thermalWarningC: number;
  thermalCriticalC: number;
  voltageWarningPct: number;
  voltageCriticalPct: number;
  undervoltageCriticalPct: number;
  currentWarningPct: number;
  currentCriticalPct: number;
  powerWarningPct: number;
  powerCriticalPct: number;
  staleSensorTimeoutSeconds: number;
  staleSensorAction: 'BLOCK_ON_ONLY' | 'BLOCK_AND_SHUTDOWN';
  createdAt?: string;
}

export interface DeviceFaultEventDto {
  id: string;
  faultId: string;
  deviceId: string;
  eventType:
    | 'DETECTED'
    | 'REPEATED'
    | 'SHUTDOWN_REQUESTED'
    | 'SHUTDOWN_CONFIRMED'
    | 'SHUTDOWN_TIMEOUT'
    | 'ACKNOWLEDGED'
    | 'INVESTIGATION_UPDATED'
    | 'RECOVERY_DENIED'
    | 'RECOVERY_APPROVED'
    | 'RESOLVED';
  actorType: 'hardware' | 'backend_safety' | 'owner' | 'admin' | 'system';
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface SafetyRecoveryEligibilityDto {
  deviceId: string;
  eligible: boolean;
  requiresPhysicalInspection: boolean;
  hardwareCertificationDisclaimer: string;
  blockingReasons: string[];
  checks: {
    faultConditionCleared: boolean;
    sensorsValidAndFresh: boolean;
    controllerCommunicationHealthy: boolean;
    hardwareSafetyStatusHealthy: boolean;
    noBlockingCriticalFaults: boolean;
    firmwareAndConfigCompatible: boolean;
  };
}

export interface DeviceSafetyOverviewDto {
  deviceId: string;
  deviceName: string;
  overallState: OverallSafetyState;
  chargingAllowed: boolean;
  hardwareSafetyLocked: boolean;
  safetyLockReason: string | null;
  controllerHealth: string;
  communicationHealthy: boolean;
  sensorsAvailable: boolean;
  sensorsFresh: boolean;
  lastSafetyEvaluationAt: string;
  policyVersion: string;
  blockReasons: string[];
  warningReasons: string[];
  verifiedLimits: {
    maxVerifiedPowerW: number | null;
    limitingComponent: string | null;
    negotiatedVoltageV: number | null;
    negotiatedCurrentA: number | null;
    negotiatedPowerW: number | null;
    detectedProtocol: string | null;
    thermalWarningC: number;
    thermalCriticalC: number;
    usbPdEprMaxW: number;
  };
  latestTelemetry: {
    reportedAt: string | null;
    voltageV: number | null;
    currentA: number | null;
    powerW: number | null;
    chargerTempC: number | null;
    connectorTempC: number | null;
    measurementValid: boolean | null;
    isStale: boolean;
  };
  activeFaults: DeviceFaultDto[];
  recoveryEligibility: SafetyRecoveryEligibilityDto;
  safetyDisclaimer: string;
}

export interface DeviceFaultDetailDto {
  fault: DeviceFaultDto;
  events: DeviceFaultEventDto[];
}

export type UsbPdGeneration =
  | 'UNKNOWN'
  | 'USB_DEFAULT'
  | 'PD_2_0'
  | 'PD_3_0'
  | 'PD_3_1'
  | 'PD_3_1_EPR';

export type UsbPdPowerMode = 'FIXED_PDO' | 'PPS_APDO' | 'EPR_FIXED_PDO' | 'EPR_AVS' | 'OTHER';

export type UsbPdNegotiationState =
  | 'DISCONNECTED'
  | 'DISCOVERING_CAPABILITIES'
  | 'CAPABILITIES_VALIDATED'
  | 'NEGOTIATING'
  | 'CONTRACT_ESTABLISHED'
  | 'PPS_ADJUSTING'
  | 'EPR_ENTERING'
  | 'EPR_ACTIVE'
  | 'NEGOTIATION_FAILED'
  | 'CONTRACT_LOST'
  | 'SAFETY_RESTRICTED';

export type CapabilityTrustSource =
  | 'hardware_measured'
  | 'controller_reported'
  | 'database_configured'
  | 'unknown';

export type CapabilityVerificationStatus = 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';

export interface UsbPdPdoDescriptor {
  index: number;
  kind: UsbPdPowerMode;
  voltageV?: number;
  minVoltageV?: number;
  maxVoltageV?: number;
  maxCurrentA: number;
  maxPowerW?: number;
  stepMv?: number;
  stepMa?: number;
  isEpr?: boolean;
}

export interface UsbPdComponentLimitDto {
  component:
    | 'supply'
    | 'controller'
    | 'power_stage'
    | 'connector'
    | 'cable'
    | 'target'
    | 'firmware';
  reportedPowerW: number | null;
  verifiedPowerW: number | null;
  trustSource: CapabilityTrustSource;
  verificationStatus: CapabilityVerificationStatus;
  notes?: string | null;
}

export interface UsbPdContractDto {
  id: string;
  deviceId: string;
  targetProfileId: string | null;
  pdGeneration: UsbPdGeneration;
  powerMode: UsbPdPowerMode;
  pdoIndex: number | null;
  selectedPdo: Record<string, unknown>;
  voltageV: number;
  currentA: number;
  powerW: number;
  requestedPowerW: number | null;
  allowedMaxPowerW: number | null;
  ppsActive: boolean;
  eprActive: boolean;
  isActive: boolean;
  contractState: UsbPdNegotiationState;
  negotiationSeq: number;
  limitExplanation: string;
  establishedAt: string;
  expiredAt: string | null;
}

export interface UsbPdNegotiationEventDto {
  id: string;
  deviceId: string;
  contractId: string | null;
  fromState: UsbPdNegotiationState | string;
  toState: UsbPdNegotiationState | string;
  eventType: string;
  negotiationSeq: number | null;
  requestedPowerW: number | null;
  approvedPowerW: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  actorType: 'controller' | 'backend_pd_engine' | 'owner' | 'safety_engine';
  createdAt: string;
}

export interface UsbPdPowerLimitExplanationDto {
  allowedPowerW: number;
  isVerifiedCeiling: boolean;
  limitingComponent: string;
  decision: 'ACCEPTED' | 'REDUCED' | 'REJECTED' | 'CONSERVATIVE_BASELINE';
  requestedPowerW: number | null;
  approvedPowerW: number;
  explanation: string;
  restrictionReasons: string[];
  components: UsbPdComponentLimitDto[];
}

export interface DeviceUsbPdCapabilityOverviewDto {
  deviceId: string;
  deviceName: string;
  usbPdGeneration: UsbPdGeneration;
  supportedModes: UsbPdPowerMode[];
  negotiationState: UsbPdNegotiationState;
  verificationStatus: CapabilityVerificationStatus;
  trustSource: CapabilityTrustSource;
  sourcePdos: UsbPdPdoDescriptor[];
  sinkPdos: UsbPdPdoDescriptor[];
  cable: {
    observed: boolean;
    cableIdentity: string | null;
    emarkerPresent: boolean;
    emarkerVerified: boolean;
    eprCapable: boolean;
    maxVoltageV: number | null;
    maxCurrentA: number | null;
    maxPowerW: number | null;
    trustSource: CapabilityTrustSource;
    verificationStatus: CapabilityVerificationStatus;
  };
  powers: {
    userRequestedW: number | null;
    maxVerifiedW: number | null;
    sourceAdvertisedW: number | null;
    sinkAdvertisedW: number | null;
    cableSupportedW: number | null;
    negotiatedContractW: number | null;
    hardwareMeasuredW: number | null;
    conservativeAllowedW: number;
  };
  pps: {
    supported: boolean;
    active: boolean;
    statusLabel: 'Active' | 'Available' | 'Unsupported' | 'Unknown';
  };
  epr: {
    supported: boolean;
    active: boolean;
    statusLabel: 'Active (Confirmed)' | 'Available' | 'Unsupported' | 'Blocked / Unverified';
  };
  activeContract: UsbPdContractDto | null;
  limitExplanation: UsbPdPowerLimitExplanationDto;
  protocolNote: string;
}

export type ChargingProtocolId =
  | 'USB_PD_3_1_EPR'
  | 'USB_PD_3_1'
  | 'USB_PD_AVS'
  | 'USB_PD_3_0'
  | 'USB_PD_PPS'
  | 'USB_PD_2_0'
  | 'USB_TYPE_C_3A'
  | 'USB_TYPE_C_1_5A'
  | 'USB_TYPE_C_DEFAULT'
  | 'USB_BC_1_2_DCP'
  | 'USB_BC_1_2_CDP'
  | 'USB_BC_1_2_SDP'
  | 'QUALCOMM_QC_5'
  | 'QUALCOMM_QC_4_PLUS'
  | 'QUALCOMM_QC_3_0'
  | 'QUALCOMM_QC_2_0'
  | 'SAMSUNG_AFC'
  | 'HUAWEI_SUPERCHARGE'
  | 'OPPO_SUPERVOOC'
  | 'ONEPLUS_WARP'
  | 'XIAOMI_TURBO'
  | 'PROPRIETARY_OTHER';

export type ChargingProtocolFamily = 'USB_PD' | 'USB_LEGACY' | 'PROPRIETARY';

export type ProtocolCapabilityStatus =
  | 'UNKNOWN'
  | 'REPORTED'
  | 'DETECTED'
  | 'VERIFIED'
  | 'AVAILABLE'
  | 'NEGOTIATING'
  | 'ACTIVE'
  | 'UNSUPPORTED'
  | 'DISABLED'
  | 'FAILED'
  | 'SAFETY_BLOCKED';

export interface ProtocolRegistryEntryDto {
  protocolId: ChargingProtocolId;
  displayName: string;
  protocolFamily: ChargingProtocolFamily;
  protocolVersion: string;
  vendorOrOrg: string;
  protocolCategory: 'standard' | 'programmable' | 'legacy' | 'proprietary';
  detectionSupportedByDefault: boolean;
  negotiationSupportedByDefault: boolean;
  requiresHardwareIc: string;
  requiresFirmwareFeature: string;
  voltageRangeV: [number, number];
  currentRangeA: [number, number];
  powerRangeW: [number, number];
  requiredCableRating: string;
  requiredDeviceSupport: string;
}

export interface DeviceProtocolCapabilityDto {
  protocolId: ChargingProtocolId;
  displayName: string;
  protocolFamily: ChargingProtocolFamily;
  protocolVersion: string;
  vendorOrOrg: string;
  protocolCategory: 'standard' | 'programmable' | 'legacy' | 'proprietary';
  detectionSupported: boolean;
  negotiationSupported: boolean;
  requiresHardwareIc: string | null;
  requiresFirmwareFeature: string | null;
  minVoltageV: number | null;
  maxVoltageV: number | null;
  minCurrentA: number | null;
  maxCurrentA: number | null;
  minPowerW: number | null;
  maxPowerW: number | null;
  requiredCableRating: string | null;
  requiredDeviceSupport: string | null;
  status: ProtocolCapabilityStatus;
  verificationStatus: CapabilityVerificationStatus;
  detectionSource: CapabilityTrustSource;
  lastVerifiedAt: string | null;
  limitations: string[];
  failureReason: string | null;
  enabled: boolean;
}

export interface ProtocolCompatibilityMatrixRowDto {
  protocolId: ChargingProtocolId;
  displayName: string;
  protocolFamily: ChargingProtocolFamily;
  supported: boolean;
  detected: boolean;
  verified: boolean;
  status: ProtocolCapabilityStatus;
  verificationLabel: 'Verified' | 'Reported' | 'Unverified' | 'Unsupported' | 'Safety blocked';
  requiredHardware: string;
  requiredFirmware: string;
  cableRequirements: string;
  targetRequirements: string;
  maxVerifiedPowerW: number | null;
  incompatibilityReason: string | null;
  fallbackRecommendation: string | null;
}

export interface ProtocolFallbackEventDto {
  id: string;
  deviceId: string;
  previousProtocolId: ChargingProtocolId | string;
  fallbackProtocolId: ChargingProtocolId | string;
  scenario: string;
  triggerReason: string;
  finalResult: 'FALLBACK_SELECTED' | 'FALLBACK_CONFIRMED' | 'SAFETY_BLOCKED' | 'DISCONNECTED';
  approvedPowerW: number;
  createdAt: string;
}

export interface ProtocolSelectionEventDto {
  id: string;
  deviceId: string;
  requestedProtocolId: string | null;
  selectedProtocolId: string;
  activeProtocolId: string | null;
  approvedPowerW: number;
  actorType: 'owner' | 'controller' | 'compatibility_engine' | 'safety_engine';
  reason: string;
  createdAt: string;
}

export interface DeviceProtocolCompatibilityOverviewDto {
  deviceId: string;
  deviceName: string;
  connectedTargetIdentity: string;
  targetCategory: string;
  requestedProtocolId: string | null;
  advertisedProtocols: ChargingProtocolId[];
  detectedProtocols: ChargingProtocolId[];
  verifiedProtocols: ChargingProtocolId[];
  selectedProtocolId: ChargingProtocolId | string;
  selectedProtocolLabel: string;
  activeProtocolId: ChargingProtocolId | null;
  negotiationState: UsbPdNegotiationState;
  chargingMode: string;
  fallbackActive: boolean;
  fallbackReason: string | null;
  maxVerifiedPowerW: number | null;
  conservativeAllowedPowerW: number;
  hardwareMeasuredPowerW: number | null;
  safetyRestricted: boolean;
  safetyRestrictions: string[];
  cableSummary: string;
  capabilities: DeviceProtocolCapabilityDto[];
  compatibilityMatrix: ProtocolCompatibilityMatrixRowDto[];
  disclaimer: string;
}

export type BatterySourceCategory =
  | 'DEVICE_HARDWARE'
  | 'MOBILE_LOCAL'
  | 'OS_INTEGRATION'
  | 'UNAVAILABLE';

export type ChargingOptimizationMode =
  | 'STANDARD'
  | 'BATTERY_LONGEVITY'
  | 'FULL_CHARGE'
  | 'OVERNIGHT_OPTIMIZATION'
  | 'SCHEDULE'
  | 'MANUAL';

export type OptimizationDecisionStatus =
  | 'READY'
  | 'ACTIVE_CHARGING'
  | 'HOLD_TARGET_REACHED'
  | 'DELAYED_OVERNIGHT'
  | 'SCHEDULED_WAIT'
  | 'BLOCKED_SAFETY'
  | 'BLOCKED_TELEMETRY'
  | 'ESTIMATE_UNAVAILABLE'
  | 'MANUAL_MODE';

export type OptimizationRecommendedAction =
  | 'START_CHARGING'
  | 'STOP_CHARGING'
  | 'HOLD_OFF'
  | 'DELAY_START'
  | 'MANUAL_PASSTHROUGH'
  | 'BLOCKED';

export interface ChargingOptimizationPreferenceDto {
  id: string;
  deviceId: string;
  targetProfileId: string | null;
  enabled: boolean;
  optimizationMode: ChargingOptimizationMode;
  startBelowPercent: number;
  stopAtPercent: number;
  minRestartThresholdPercent: number;
  maxTargetPercent: number;
  fullChargeRequested: boolean;
  hysteresisPercent: number;
  maxChargingDurationMinutes: number;
  overnightDepartureTime: string | null;
  dailyWindowStart: string | null;
  dailyWindowEnd: string | null;
  timezone: string;
  preferenceVersion: number;
  updatedAt: string;
}

export interface ChargingRateEstimateDto {
  deviceId: string;
  targetProfileId: string | null;
  status: 'AVAILABLE' | 'ESTIMATE_UNAVAILABLE';
  estimatedRatePctPerHour: number | null;
  sampleCount: number;
  confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNAVAILABLE';
  measuredElectricalPowerW: number | null;
  negotiatedPowerW: number | null;
  verifiedMaxPowerW: number | null;
  assumptions: string[];
  limitations: string[];
  computedAt: string;
}

export interface BatteryLongevityInsightDto {
  id: string;
  deviceId: string;
  targetProfileId: string | null;
  insightCode: string;
  severity: 'info' | 'warning' | 'recommendation';
  title: string;
  observation: string;
  recommendation: string;
  isInformationalOnly: boolean;
  createdAt: string;
}

export interface OptimizationTemperatureSummaryDto {
  chargerTemperatureC: number | null;
  powerStageTemperatureC: number | null;
  connectorTemperatureC: number | null;
  targetBatteryTemperatureC: number | null;
  thermalStatus: 'NORMAL' | 'WARNING' | 'CRITICAL' | 'UNAVAILABLE';
  thermalRestrictionReason: string | null;
}

export interface AdaptiveChargingDecisionDto {
  id?: string;
  deviceId: string;
  targetDeviceName: string;
  targetProfileId: string | null;
  optimizationMode: ChargingOptimizationMode;
  decisionStatus: OptimizationDecisionStatus;
  recommendedAction: OptimizationRecommendedAction;
  targetPercent: number | null;
  currentBatteryPercent: number | null;
  telemetrySource: BatterySourceCategory;
  telemetryFreshness: string;
  estimatedDurationMinutes: number | null;
  estimatedCompletionAt: string | null;
  recommendedStartAt: string | null;
  confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNAVAILABLE';
  dataSources: string[];
  limitations: string[];
  blockingConditions: string[];
  explanation: string;
  commandDispatched?: boolean;
  decisionTimestamp: string;
}

export interface OptimizationAnalyticsSummaryDto {
  averageDurationSeconds: number | null;
  averageEnergyWh: number | null;
  sessionsPerDay: number;
  sessionsPerWeek: number;
  validBatteryTelemetryPercent: number | null;
  targetReachedFrequencyPercent: number | null;
  avgIdleConnectedMinutesAfterStop: number | null;
  temperatureWarningEvents: number;
  modeBreakdown: Record<string, number>;
  estimatedCompletionAccuracyPercent: number | null;
  disclaimer: string;
}

export interface ChargingOptimizationOverviewDto {
  deviceId: string;
  deviceName: string;
  isOnline: boolean;
  relayState: string;
  activeSessionId: string | null;
  preferences: ChargingOptimizationPreferenceDto;
  decision: AdaptiveChargingDecisionDto;
  rateEstimate: ChargingRateEstimateDto;
  temperature: OptimizationTemperatureSummaryDto;
  insights: BatteryLongevityInsightDto[];
  analytics: OptimizationAnalyticsSummaryDto;
  healthAndCycleDisclaimer: string;
}

export type EnergyMeasurementSource =
  | 'HARDWARE_ENERGY_COUNTER'
  | 'INTEGRATED_ELECTRICAL_TELEMETRY'
  | 'ESTIMATED_ENERGY'
  | 'UNAVAILABLE';

export type SupportedTariffCurrency =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'INR'
  | 'CAD'
  | 'AUD'
  | 'JPY'
  | 'SGD'
  | 'CHF'
  | 'CNY'
  | 'AED'
  | 'NZD'
  | 'SEK'
  | 'NOK'
  | 'DKK';

export interface EnergyTariffPeriodDto {
  id?: string;
  tariffProfileId?: string;
  periodLabel: string;
  periodType: 'PEAK' | 'OFF_PEAK' | 'STANDARD';
  startTimeLocal: string;
  endTimeLocal: string;
  daysOfWeek: number[];
  pricePerKwh: number;
}

export interface EnergyTariffProfileDto {
  id: string;
  tariffName: string;
  currency: SupportedTariffCurrency;
  pricingType: 'FLAT' | 'TIME_OF_USE';
  pricePerKwh: number;
  peakPricePerKwh: number | null;
  offPeakPricePerKwh: number | null;
  fixedDailyCharge: number;
  effectiveStartDate: string;
  effectiveEndDate: string | null;
  timezone: string;
  isActive: boolean;
  version: number;
  periods: EnergyTariffPeriodDto[];
  createdAt: string;
  updatedAt: string;
}

export interface EnergyMeasurementRecordDto {
  deviceId: string;
  chargingSessionId: string | null;
  targetProfileId: string | null;
  measurementSource: EnergyMeasurementSource;
  energyWh: number | null;
  startTimestamp: string;
  endTimestamp: string;
  measurementQuality: 'VERIFIED' | 'PARTIAL' | 'ESTIMATED' | 'UNAVAILABLE';
  dataCoveragePercent: number | null;
  sourceProvenance: string;
  validationStatus: 'VALID' | 'REJECTED' | 'INCONSISTENT';
  calculationMethod: string;
  confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNAVAILABLE';
}

export interface TimeOfUseBreakdownDto {
  peakEnergyWh: number;
  offPeakEnergyWh: number;
  standardEnergyWh: number;
  peakCostAmount: number;
  offPeakCostAmount: number;
  standardCostAmount: number;
  appliedRatesSummary: string[];
}

export interface SessionEnergyCostBreakdownDto {
  sessionId: string;
  deviceId: string;
  deviceName: string;
  targetProfileId: string | null;
  targetDeviceName: string;
  startedAt: string;
  stoppedAt: string | null;
  durationSeconds: number | null;
  measurementSource: EnergyMeasurementSource;
  measuredEnergyWh: number | null;
  estimatedEnergyWh: number | null;
  energyKwh: number | null;
  appliedTariffId: string | null;
  appliedTariffName: string | null;
  currency: SupportedTariffCurrency | null;
  costPerKwh: number | null;
  variableCostAmount: number | null;
  fixedCostAmount: number | null;
  estimatedElectricityCost: number | null;
  actualUtilityBillAmount: number | null;
  isEstimatedCost: boolean;
  isIncompleteCost: boolean;
  dataCoveragePercent: number | null;
  touBreakdown: TimeOfUseBreakdownDto | null;
  limitations: string[];
}

export interface EnergyPeriodBucketDto {
  bucketKey: string;
  granularity: 'daily' | 'weekly' | 'monthly' | 'yearly';
  measuredEnergyWh: number;
  estimatedEnergyWh: number;
  totalEnergyWh: number | null;
  sessionCount: number;
  dataCoveragePercent: number | null;
  estimatedCostAmount: number | null;
  currency: SupportedTariffCurrency | null;
  hasMissingData: boolean;
}

export interface DeviceEnergySummaryDto {
  deviceId: string;
  deviceName: string;
  targetProfileId: string | null;
  targetDeviceName: string;
  targetCategory: string;
  sessionsCount: number;
  measuredEnergyWh: number;
  estimatedEnergyWh: number;
  totalEnergyWh: number | null;
  estimatedCostAmount: number | null;
  currency: SupportedTariffCurrency | null;
  dataCoveragePercent: number | null;
}

export interface EnergySavingInsightDto {
  id: string;
  deviceId: string | null;
  insightCode: string;
  severity: 'info' | 'warning' | 'recommendation';
  title: string;
  observation: string;
  recommendation: string;
  comparisonPeriod: string | null;
  estimatedSavingsAmount: number | null;
  currency: SupportedTariffCurrency | null;
  assumptions: string[];
  isInformationalOnly: boolean;
  createdAt: string;
}

export interface EnergyDashboardOverviewDto {
  todayEnergyWh: number | null;
  weekEnergyWh: number | null;
  monthEnergyWh: number | null;
  todayMeasuredWh: number;
  todayEstimatedWh: number;
  weekMeasuredWh: number;
  weekEstimatedWh: number;
  monthMeasuredWh: number;
  monthEstimatedWh: number;
  estimatedMonthCostAmount: number | null;
  currency: SupportedTariffCurrency | null;
  activeTariff: EnergyTariffProfileDto | null;
  tariffHistoryCount: number;
  energyMeasurementCoveragePercent: number | null;
  primaryMeasurementSource: EnergyMeasurementSource;
  dailyBuckets: EnergyPeriodBucketDto[];
  weeklyBuckets: EnergyPeriodBucketDto[];
  monthlyBuckets: EnergyPeriodBucketDto[];
  yearlyBuckets: EnergyPeriodBucketDto[];
  deviceBreakdown: DeviceEnergySummaryDto[];
  recentSessionCosts: SessionEnergyCostBreakdownDto[];
  insights: EnergySavingInsightDto[];
  missingDataExplanation: string | null;
  costDisclaimer: string;
}

export type TariffPlanObjective =
  | 'LOWEST_COST'
  | 'DEPARTURE_READY'
  | 'BATTERY_LONGEVITY'
  | 'USER_WINDOW'
  | 'MANUAL_WITH_TARIFF'
  | 'BALANCED_COST_AND_DEPARTURE';

export type TariffPlanStatus =
  | 'PLAN_GENERATED'
  | 'PLAN_RECOMMENDED'
  | 'PLAN_ACCEPTED'
  | 'PLAN_SCHEDULED'
  | 'PLAN_EXECUTING'
  | 'PLAN_COMPLETED'
  | 'PLAN_CANCELLED'
  | 'PLAN_EXPIRED'
  | 'PLAN_FAILED'
  | 'PLAN_BLOCKED_BY_SAFETY';

export interface TariffPlanWindowDto {
  id?: string;
  windowStart: string;
  windowEnd: string;
  tariffPeriodLabel: string;
  tariffPeriodType: 'PEAK' | 'OFF_PEAK' | 'STANDARD' | 'NONE';
  ratePerKwh: number | null;
  estimatedEnergyWh: number | null;
  estimatedCost: number | null;
  currency: SupportedTariffCurrency | null;
  selectionStatus: 'SELECTED' | 'REJECTED' | 'ALTERNATIVE';
  rejectionReason: string | null;
}

export interface TariffPlanAlternativeDto {
  label: string;
  objective: TariffPlanObjective;
  plannedStartAt: string;
  plannedEndAt: string;
  estimatedDurationMinutes: number;
  estimatedEnergyWh: number | null;
  estimatedElectricityCost: number | null;
  currency: SupportedTariffCurrency | null;
  departureFeasible: boolean;
  reason: string;
}

export interface TariffPlanEventDto {
  id: string;
  planId: string;
  eventType: string;
  previousState: string | null;
  newState: string;
  explanation: string;
  createdAt: string;
}

export interface TariffAwareChargingPlanDto {
  id: string;
  deviceId: string;
  targetProfileId: string | null;
  tariffProfileId: string | null;
  tariffName: string | null;
  tariffVersion: number | null;
  linkedScheduleId: string | null;
  optimizationObjective: TariffPlanObjective;
  planStatus: TariffPlanStatus;
  userTimezone: string;
  windowStartAt: string;
  departureAt: string;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  targetBatteryPercent: number | null;
  estimatedDurationMinutes: number | null;
  estimatedEnergyWh: number | null;
  measuredEnergyWh: number | null;
  estimatedElectricityCost: number | null;
  currency: SupportedTariffCurrency | null;
  measurementProvenance: EnergyMeasurementSource;
  confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNAVAILABLE';
  costCoverageStatus: 'ESTIMATED_FULL' | 'INCOMPLETE_COVERAGE' | 'UNKNOWN_COST';
  departureFeasible: boolean;
  requiresReview: boolean;
  reviewReason: string | null;
  assumptions: string[];
  limitations: string[];
  windows: TariffPlanWindowDto[];
  alternatives: TariffPlanAlternativeDto[];
  failureOrBlockReason: string | null;
  generatedAt: string;
  acceptedAt: string | null;
  expiresAt: string;
}

export interface GenerateTariffPlanRequestDto {
  targetProfileId?: string | null;
  tariffProfileId?: string | null;
  optimizationObjective: TariffPlanObjective;
  departureAt: string;
  windowStartAt?: string;
  desiredDurationMinutes?: number;
  targetBatteryPercent?: number;
  timezone?: string;
  idempotencyKey?: string;
}

// ============================================================
// Prompt 19: Device Diagnostics, Fault Troubleshooting & Support
// ============================================================

export type DiagnosticStatus =
  | 'HEALTHY'
  | 'INFORMATIONAL'
  | 'WARNING'
  | 'DEGRADED'
  | 'CRITICAL'
  | 'UNKNOWN'
  | 'NOT_SUPPORTED';

export type DiagnosticCategory =
  | 'CONNECTIVITY'
  | 'TELEMETRY'
  | 'CHARGING_OPERATION'
  | 'SAFETY_FAULT'
  | 'USB_PD_COMPATIBILITY'
  | 'FIRMWARE_OTA'
  | 'AUTHENTICATION';

export type DiagnosticDataFreshness = 'FRESH' | 'STALE' | 'UNAVAILABLE' | 'NOT_APPLICABLE';

export interface DiagnosticFindingDto {
  id?: string;
  category: DiagnosticCategory;
  status: DiagnosticStatus;
  findingCode: string;
  title: string;
  explanation: string;
  sourceService: string;
  sourceEventReference: string | null;
  dataFreshness: DiagnosticDataFreshness;
  recommendedAction: string;
  userActionPermitted: boolean;
  professionalInspectionRequired: boolean;
  lastCheckedAt: string;
}

export interface TroubleshootingRecommendationDto {
  findingCode: string;
  category: DiagnosticCategory;
  severity: DiagnosticStatus;
  title: string;
  explanation: string;
  steps: string[];
  warnings: string[];
  safeActions: Array<{
    actionKey: string;
    label: string;
    requiresConfirmation: boolean;
    targetRoute?: string;
  }>;
  professionalInspectionRequired: boolean;
  commandContext?: {
    commandId: string;
    commandType: string;
    issuedAt: string;
    status: string;
    failureReason: string | null;
    relayConfirmed: boolean;
  } | null;
  compatibilityContext?: {
    reportedProtocol: string | null;
    verifiedProtocol: string | null;
    maxVerifiedPowerW: number | null;
    restrictionReason: string | null;
  } | null;
}

export interface DiagnosticTimelineEventDto {
  id: string;
  sourceEventId: string;
  source: string;
  eventType: string;
  category: DiagnosticCategory;
  severity: DiagnosticStatus;
  summary: string;
  occurredAt: string;
}

export interface DiagnosticRunSummaryDto {
  id: string;
  deviceId: string;
  runType: 'MANUAL' | 'AUTOMATED' | 'SUPPORT_EXPORT';
  overallStatus: DiagnosticStatus;
  startedAt: string;
  completedAt: string;
  diagnosticVersion: string;
  partialChecksFailed: string[];
  findingsCount: number;
  criticalCount: number;
  warningOrDegradedCount: number;
}

export interface DeviceFullDiagnosticsSnapshotDto {
  deviceId: string;
  publicDeviceId: string;
  deviceName: string;
  deviceCategory: string | null;
  targetProfileName: string | null;
  firmwareVersion: string | null;
  overallStatus: DiagnosticStatus;
  lastCheckedAt: string;
  latestRunId: string | null;
  partialChecksFailed: string[];
  physicalSafetyDisclaimer: string;
  connectivity: {
    registrationStatus: string;
    provisioningStatus: string;
    wifiProvisioningStatus: string | null;
    bleProvisioningStatus: string | null;
    connectionStatus: string;
    connectionState: string;
    connectionType: string | null;
    websocketConnected: boolean;
    lastHeartbeatAt: string | null;
    lastWebsocketConnectedAt: string | null;
    missedHeartbeatCount: number;
    lastDisconnectReason: string | null;
    authFailureCount: number;
    credentialStatus: 'ACTIVE' | 'REVOKED' | 'MISSING' | 'UNKNOWN';
    credentialVersion: number | null;
  };
  telemetry: {
    freshness: DiagnosticDataFreshness;
    lastValidTelemetryAt: string | null;
    measurementProvenance: string;
    voltageAvailable: boolean;
    voltageV: number | null;
    currentAvailable: boolean;
    currentA: number | null;
    powerAvailable: boolean;
    powerW: number | null;
    chargerTempAvailable: boolean;
    chargerTempC: number | null;
    connectorTempAvailable: boolean;
    connectorTempC: number | null;
    hardwareEnergyCounterAvailable: boolean;
    hardwareEnergyWh: number | null;
    invalidMeasurementCount: number;
    outOfOrderFrameCount: number;
    missingFields: string[];
    controllerErrorFlags: string[];
  };
  chargingOperation: {
    relayState: string;
    desiredChargingState: string | null;
    currentSessionId: string | null;
    currentSessionState: string | null;
    lastCommandId: string | null;
    lastCommandType: string | null;
    lastCommandStatus: string | null;
    lastCommandIssuedAt: string | null;
    lastCommandAckAt: string | null;
    lastCommandFailureReason: string | null;
    commandTimeoutCount: number;
    lastPowerOnAckAt: string | null;
    lastPowerOffAckAt: string | null;
    activeScheduleCount: number;
    automationMode: string | null;
    automationState: string | null;
    manualOverrideActive: boolean;
  };
  safetyAndFaults: {
    safetyLocked: boolean;
    safetyLockReason: string | null;
    activeCriticalFaultCount: number;
    activeWarningFaultCount: number;
    unacknowledgedFaultCount: number;
    lastConfirmedShutdownAt: string | null;
    requiresPhysicalInspection: boolean;
    recoveryEligible: boolean;
    activeFaults: Array<{
      id: string;
      faultCode: string;
      severity: string;
      investigationStatus: string;
      detectedAt: string;
      requiresPhysicalInspection: boolean;
      description: string;
    }>;
  };
  usbPdCompatibility: {
    reportedProtocol: string | null;
    verifiedProtocol: string | null;
    negotiatedVoltageV: number | null;
    negotiatedCurrentA: number | null;
    verifiedMaxPowerW: number | null;
    cableVerified: boolean | null;
    eprEligible: boolean;
    fallbackReason: string | null;
    unsupportedProtocolWarnings: string[];
  };
  firmwareAndOta: {
    currentVersion: string | null;
    firmwareHealthState: string;
    activeOtaJobId: string | null;
    activeOtaStatus: string | null;
    latestOtaFailureReason: string | null;
  };
  findings: DiagnosticFindingDto[];
  recommendations: TroubleshootingRecommendationDto[];
}

export interface DeviceTroubleshootingEventDto {
  id: string;
  deviceId: string;
  diagnosticRunId: string | null;
  findingCode: string;
  actionKey: string;
  selectedRecommendation: string;
  userConfirmed: boolean;
  actionResult:
    | 'INITIATED'
    | 'COMPLETED'
    | 'GUIDANCE_VIEWED'
    | 'BLOCKED_BY_SAFETY'
    | 'NOT_PERMITTED'
    | 'FAILED';
  resultDetail: string | null;
  createdAt: string;
}
