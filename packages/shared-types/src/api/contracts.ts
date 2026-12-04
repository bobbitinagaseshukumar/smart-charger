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
} from '../domain/charging';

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
}

export interface PairingClaimIntentResponse {
  pairingSessionId: string;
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
  | 'device_offline_fallback';

export interface AutomationRuleItem {
  id: string;
  deviceId: string;
  ruleName: string;
  ruleType: AutomationRuleType;
  triggerCondition: Record<string, unknown>;
  action: Record<string, unknown>;
  priority: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAutomationRuleRequest {
  ruleName: string;
  ruleType: AutomationRuleType;
  triggerCondition: Record<string, unknown>;
  action: Record<string, unknown>;
  priority?: number;
  enabled?: boolean;
}

export interface UpdateAutomationRuleRequest {
  ruleName?: string;
  ruleType?: AutomationRuleType;
  triggerCondition?: Record<string, unknown>;
  action?: Record<string, unknown>;
  priority?: number;
  enabled?: boolean;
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
  category: string;
  severity: 'info' | 'warning' | 'critical';
  source: string;
  description: string;
  charging_disabled: boolean;
  safety_lock_activated: boolean;
  status: 'ACTIVE' | 'RECOVERED';
  detected_at: string;
  recovered_at: string | null;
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
  startedAt: string;
  stoppedAt: string | null;
  durationSeconds: number | null;
  startPercent: number | null;
  endPercent: number | null;
  triggerMode: string;
  automationMode: string | null;
  startReason: string | null;
  stopReason: string | null;
  actualControllerState: string | null;
  sessionStatus: 'completed' | 'interrupted' | 'failed' | 'active' | 'unknown';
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
    measuredEnergyWh: number | null;
    isEstimated: boolean;
    sampleCount: number;
    skippedGapCount: number;
    methodologyNote: string;
    samples: Array<{
      reportedAt: string;
      voltageV: number | null;
      currentA: number | null;
      powerW: number | null;
      temperatureC: number | null;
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
  role: import('../domain/charging').AdminRole;
  roleLabel: string;
  permissions: import('../domain/charging').AdminPermission[];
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
  role: import('../domain/charging').AdminRole;
  roleLabel: string;
  permissions: import('../domain/charging').AdminPermission[];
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
export type FirmwareReleaseStatus = 'draft' | 'published' | 'paused' | 'stopped' | 'withdrawn';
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
  otaSupported: boolean;
  otaTransport: 'none' | 'wifi' | 'ble' | 'both';
  rollbackSupported: boolean;
  safetyReady: boolean;
  safetyBlockReasons: string[];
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
  progressPercent: number;
  bytesTransferred: number;
  retryCount: number;
  failureReason: string | null;
  controllerAcknowledged: boolean;
  rollbackResult: 'none' | 'rolled_back' | 'recovery_mode' | 'failed' | null;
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
