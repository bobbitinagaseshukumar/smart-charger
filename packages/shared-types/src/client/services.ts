import type {
  AccountPreferences,
  AdminAuditLogDto,
  AdminChargingActivityDto,
  AdminDashboardOverviewDto,
  AdminDeviceDetailDto,
  AdminDeviceSummaryDto,
  AdminEmailMonitoringResponse,
  AdminFirmwareHistoryResponseDto,
  AdminRoleAssignmentDto,
  AdminSessionContextDto,
  AdminSystemHealthDto,
  AdminSystemSettingDto,
  AdminUserDetailDto,
  AdminUserSummaryDto,
  AnalyticsOverviewSummary,
  ApiResult,
  AuthSession,
  AuthUser,
  AutomationAnalyticsResponse,
  AutomationHistoryEntry,
  AutomationRuleItem,
  AutomationStatusSummary,
  ChangePasswordRequest,
  ChargingSessionDetailBundle,
  ChargingSessionRecord,
  ChargingTrendsResponse,
  CommandExecutionResponse,
  CompletePasswordResetRequest,
  CompletePasswordResetResponse,
  CreateAutomationRuleRequest,
  CreateGroupRequest,
  CreateRoomRequest,
  CreateScheduleRequest,
  CreateSupportTicketRequest,
  CriticalAlertItem,
  DashboardOverviewResponse,
  DeleteAccountRequest,
  DeleteAccountResponse,
  DeleteSelectedDataRequest,
  DeleteSelectedDataResponse,
  PersonalDataExportResponse,
  DeviceActivityEntry,
  DeviceAnalyticsResponse,
  DeviceCommandEntry,
  DeviceDetailBundle,
  DeviceDiagnosticReportDto,
  DeviceFaultDto,
  DeviceGroup,
  DeviceHealthSnapshotDto,
  DeviceListFilters,
  DeviceRoom,
  EmailDeliveryListResponse,
  FirmwareJobStartResponseDto,
  FirmwareReleaseChannel,
  FirmwareReleaseDto,
  FirmwareReleaseStatus,
  FirmwareRolloutPolicyDto,
  FirmwareUpdateCheckDto,
  FirmwareUpdateJobDto,
  ForgotPasswordRequest,
  HelpArticleDto,
  HelpSearchResponseDto,
  HistoryFilterParams,
  IssueCommandRequest,
  LoginRequest,
  LoginResponse,
  ManualOverrideRequest,
  NotificationDetailBundle,
  NotificationHistoryItem,
  NotificationListParams,
  NotificationPreferences,
  NotificationsListResponse,
  PairingClaimIntentRequest,
  PairingClaimIntentResponse,
  PairingConfirmRequest,
  RealtimeDeviceEvent,
  RegisterRequest,
  RegisterResponse,
  ReportSettingsDto,
  RequestEmailChangeRequest,
  RequestEmailChangeResponse,
  RequestPasswordOtpRequest,
  RequestPasswordOtpResponse,
  ResendLoginOtpRequest,
  ResendRegistrationOtpRequest,
  ResetPasswordRequest,
  SecurityOverviewResponse,
  SecuritySessionInfo,
  SimulatorDeviceDetailDto,
  SimulatorEventDto,
  SimulatorFaultType,
  SimulatorScenarioRunDto,
  SimulatorTelemetryScenario,
  SimulatorVirtualDeviceDto,
  SupportAttachmentDto,
  SupportTicketDetailDto,
  SupportTicketDto,
  TestEmailResponse,
  UpdateAccountPreferencesRequest,
  UpdateAutomationRuleRequest,
  UpdateDeviceRequest,
  UpdateGroupRequest,
  UpdateProfileRequest,
  UpdateRoomRequest,
  UpdateRuleRequest,
  UploadAvatarRequest,
  UploadAvatarResponse,
  VerifyLoginOtpRequest,
  VerifyPasswordOtpRequest,
  VerifyPasswordOtpResponse,
  VerifyRegistrationOtpRequest,
  VerifyRegistrationOtpResponse,
} from '../api/contracts';
import type {
  AdminPermission,
  AdminRole,
  ChargingHistoryEntry,
  ChargingRuleConfig,
  ChargingSchedule,
  SmartSwitchDevice,
} from '../domain/charging';
import { SmartSwitchHttpClient } from './httpClient';

export interface SmartSwitchApiServices {
  http: SmartSwitchHttpClient;
  auth: ReturnType<typeof createAuthService>;
  user: ReturnType<typeof createUserService>;
  device: ReturnType<typeof createDeviceService>;
  automation: ReturnType<typeof createAutomationService>;
  charging: ReturnType<typeof createChargingService>;
  history: ReturnType<typeof createHistoryService>;
  notification: ReturnType<typeof createNotificationService>;
  analytics: ReturnType<typeof createAnalyticsService>;
  monitoring: ReturnType<typeof createMonitoringService>;
  help: ReturnType<typeof createHelpService>;
  support: ReturnType<typeof createSupportService>;
  firmware: ReturnType<typeof createFirmwareService>;
  admin: ReturnType<typeof createAdminService>;
  websocket: SmartSwitchWebSocketService;
}

export function createAuthService(
  http: SmartSwitchHttpClient,
  supabasePublicConfig?: { url: string; anonKey: string }
) {
  return {
    isSupabaseConfigured: () =>
      Boolean(supabasePublicConfig?.url && supabasePublicConfig?.anonKey),

    login: (payload: LoginRequest, signal?: AbortSignal): Promise<ApiResult<LoginResponse>> =>
      http.request<LoginResponse>('/api/auth/login', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    googleFirebaseLogin: (idToken: string, signal?: AbortSignal): Promise<ApiResult<LoginResponse>> =>
      http.request<LoginResponse>('/api/auth/google-firebase', {
        method: 'POST',
        body: { idToken },
        signal,
        skipAuth: true,
      }),

    verifyLoginOtp: (
      payload: VerifyLoginOtpRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<AuthSession>> =>
      http.request<AuthSession>('/api/auth/login/verify-otp', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    resendLoginOtp: (
      payload: ResendLoginOtpRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<LoginResponse>> =>
      http.request<LoginResponse>('/api/auth/login/resend-otp', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    register: (payload: RegisterRequest, signal?: AbortSignal): Promise<ApiResult<RegisterResponse>> =>
      http.request<RegisterResponse>('/api/auth/register', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    verifyRegistrationOtp: (
      payload: VerifyRegistrationOtpRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<VerifyRegistrationOtpResponse>> =>
      http.request<VerifyRegistrationOtpResponse>('/api/auth/register/verify-otp', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    resendRegistrationOtp: (
      payload: ResendRegistrationOtpRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<RegisterResponse>> =>
      http.request<RegisterResponse>('/api/auth/register/resend-otp', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    forgotPassword: (payload: ForgotPasswordRequest, signal?: AbortSignal): Promise<ApiResult<{ message: string }>> =>
      http.request('/api/auth/forgot-password', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    requestPasswordOtp: (
      payload: RequestPasswordOtpRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<RequestPasswordOtpResponse>> =>
      http.request<RequestPasswordOtpResponse>('/api/auth/password-reset/request-otp', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    verifyPasswordOtp: (
      payload: VerifyPasswordOtpRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<VerifyPasswordOtpResponse>> =>
      http.request<VerifyPasswordOtpResponse>('/api/auth/password-reset/verify-otp', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    resendPasswordOtp: (
      payload: { email: string; challengeToken: string },
      signal?: AbortSignal
    ): Promise<ApiResult<RequestPasswordOtpResponse>> =>
      http.request<RequestPasswordOtpResponse>('/api/auth/password-reset/resend-otp', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    completePasswordReset: (
      payload: CompletePasswordResetRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<CompletePasswordResetResponse>> =>
      http.request<CompletePasswordResetResponse>('/api/auth/password-reset/complete', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    changePassword: (
      payload: ChangePasswordRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<{ message: string }>> =>
      http.request<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: payload,
        signal,
      }),

    resetPassword: (payload: ResetPasswordRequest, signal?: AbortSignal): Promise<ApiResult<{ message: string }>> =>
      http.request('/api/auth/reset-password', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    resendVerification: (email: string, signal?: AbortSignal): Promise<ApiResult<{ message: string }>> =>
      http.request('/api/auth/resend-verification', {
        method: 'POST',
        body: { email },
        signal,
        skipAuth: true,
      }),

    logout: (signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request('/api/auth/logout', { method: 'POST', signal }),

    refreshSession: (refreshToken: string, signal?: AbortSignal): Promise<ApiResult<AuthSession>> =>
      http.request<AuthSession>('/api/auth/refresh', {
        method: 'POST',
        body: { refreshToken },
        signal,
        skipAuth: true,
      }),
  };
}

export function createUserService(http: SmartSwitchHttpClient) {
  return {
    getProfile: (signal?: AbortSignal): Promise<ApiResult<AuthUser>> =>
      http.request<AuthUser>('/api/me', { signal }),

    updateProfile: (payload: UpdateProfileRequest, signal?: AbortSignal): Promise<ApiResult<AuthUser>> =>
      http.request<AuthUser>('/api/me', {
        method: 'PATCH',
        body: payload,
        signal,
      }),

    uploadAvatar: (payload: UploadAvatarRequest, signal?: AbortSignal): Promise<ApiResult<UploadAvatarResponse>> =>
      http.request<UploadAvatarResponse>('/api/me/avatar', {
        method: 'POST',
        body: payload,
        signal,
      }),

    removeAvatar: (signal?: AbortSignal): Promise<ApiResult<{ removed: boolean }>> =>
      http.request<{ removed: boolean }>('/api/me/avatar', {
        method: 'DELETE',
        signal,
      }),

    requestEmailChange: (
      payload: RequestEmailChangeRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<RequestEmailChangeResponse>> =>
      http.request<RequestEmailChangeResponse>('/api/me/email-change', {
        method: 'POST',
        body: payload,
        signal,
      }),

    changePassword: (payload: ChangePasswordRequest, signal?: AbortSignal): Promise<ApiResult<{ message: string }>> =>
      http.request('/api/me/password', {
        method: 'POST',
        body: payload,
        signal,
      }),

    getSecurityOverview: (signal?: AbortSignal): Promise<ApiResult<SecurityOverviewResponse>> =>
      http.request<SecurityOverviewResponse>('/api/me/security-overview', { signal }),

    getSessions: (signal?: AbortSignal): Promise<ApiResult<SecuritySessionInfo[]>> =>
      http.request<SecuritySessionInfo[]>('/api/me/sessions', { signal }),

    revokeSession: (sessionId: string, signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request(`/api/me/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        signal,
      }),

    revokeOtherSessions: (signal?: AbortSignal): Promise<ApiResult<{ revokedCount: number }>> =>
      http.request<{ revokedCount: number }>('/api/me/sessions/revoke-others', {
        method: 'POST',
        signal,
      }),

    revokeAllSessions: (signal?: AbortSignal): Promise<ApiResult<{ revoked: boolean }>> =>
      http.request<{ revoked: boolean }>('/api/me/sessions/revoke-all', {
        method: 'POST',
        signal,
      }),

    getPreferences: (signal?: AbortSignal): Promise<ApiResult<AccountPreferences>> =>
      http.request<AccountPreferences>('/api/me/preferences', { signal }),

    updatePreferences: (
      payload: UpdateAccountPreferencesRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<AccountPreferences>> =>
      http.request<AccountPreferences>('/api/me/preferences', {
        method: 'PATCH',
        body: payload,
        signal,
      }),

    exportPersonalData: (signal?: AbortSignal): Promise<ApiResult<PersonalDataExportResponse>> =>
      http.request<PersonalDataExportResponse>('/api/me/export', { signal }),

    deleteAccount: (
      payload: DeleteAccountRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<DeleteAccountResponse>> =>
      http.request<DeleteAccountResponse>('/api/me/delete-account', {
        method: 'POST',
        body: payload,
        signal,
      }),

    deleteSelectedData: (
      payload: DeleteSelectedDataRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<DeleteSelectedDataResponse>> =>
      http.request<DeleteSelectedDataResponse>('/api/me/delete-selected-data', {
        method: 'POST',
        body: payload,
        signal,
      }),
  };
}

export function createDeviceService(http: SmartSwitchHttpClient) {
  return {
    getDashboardOverview: (signal?: AbortSignal): Promise<ApiResult<DashboardOverviewResponse>> =>
      http.request<DashboardOverviewResponse>('/api/dashboard/overview', { signal }),

    listDevices: (
      filtersOrSignal?: DeviceListFilters | AbortSignal,
      maybeSignal?: AbortSignal
    ): Promise<ApiResult<SmartSwitchDevice[]>> => {
      const isSignal = filtersOrSignal && 'aborted' in filtersOrSignal;
      const filters = isSignal ? undefined : (filtersOrSignal as DeviceListFilters | undefined);
      const signal = isSignal ? (filtersOrSignal as AbortSignal) : maybeSignal;
      const qs = new URLSearchParams();
      if (filters?.q) qs.set('q', filters.q);
      if (filters?.roomId) qs.set('room_id', filters.roomId);
      if (filters?.groupId) qs.set('group_id', filters.groupId);
      if (filters?.connectionStatus) qs.set('connection_status', filters.connectionStatus);
      if (filters?.sort) qs.set('sort', filters.sort);
      if (filters?.page !== undefined) qs.set('page', String(filters.page));
      if (filters?.limit !== undefined) qs.set('limit', String(filters.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return http.request<SmartSwitchDevice[]>(`/api/devices${suffix}`, { signal });
    },

    getDeviceDetail: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<DeviceDetailBundle>> =>
      http.request<DeviceDetailBundle>(`/api/devices/${encodeURIComponent(deviceId)}/detail`, { signal }),

    renameDevice: (deviceId: string, name: string, signal?: AbortSignal): Promise<ApiResult<SmartSwitchDevice>> =>
      http.request<SmartSwitchDevice>(`/api/devices/${encodeURIComponent(deviceId)}`, {
        method: 'PATCH',
        body: { name },
        signal,
      }),

    updateDevice: (
      deviceId: string,
      payload: UpdateDeviceRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<SmartSwitchDevice>> =>
      http.request<SmartSwitchDevice>(`/api/devices/${encodeURIComponent(deviceId)}`, {
        method: 'PATCH',
        body: payload,
        signal,
      }),

    removeDevice: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request(`/api/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
        signal,
      }),

    refreshDeviceStatus: (
      deviceId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<{ refreshed: boolean; status: string; message: string; commandId?: string }>> =>
      http.request(`/api/devices/${encodeURIComponent(deviceId)}/refresh-status`, {
        method: 'POST',
        signal,
      }),

    reconcileDeviceCloud: (
      deviceId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<{ reconciled: boolean; message?: string }>> =>
      http.request(`/api/devices/${encodeURIComponent(deviceId)}/cloud/reconcile`, {
        method: 'POST',
        signal,
      }),

    listDeviceCommands: (
      deviceId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<DeviceCommandEntry[]>> =>
      http.request<DeviceCommandEntry[]>(`/api/devices/${encodeURIComponent(deviceId)}/commands`, { signal }),

    cancelDeviceCommand: (
      deviceId: string,
      commandId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<{ cancelled: boolean; commandId: string }>> =>
      http.request<{ cancelled: boolean; commandId: string }>(
        `/api/devices/${encodeURIComponent(deviceId)}/commands/${encodeURIComponent(commandId)}/cancel`,
        { method: 'POST', signal }
      ),

    listDeviceActivity: (
      deviceId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<DeviceActivityEntry[]>> =>
      http.request<DeviceActivityEntry[]>(`/api/devices/${encodeURIComponent(deviceId)}/activity`, { signal }),

    listRooms: (signal?: AbortSignal): Promise<ApiResult<DeviceRoom[]>> =>
      http.request<DeviceRoom[]>('/api/rooms', { signal }),

    createRoom: (payload: CreateRoomRequest, signal?: AbortSignal): Promise<ApiResult<DeviceRoom>> =>
      http.request<DeviceRoom>('/api/rooms', {
        method: 'POST',
        body: payload,
        signal,
      }),

    updateRoom: (
      roomId: string,
      payload: UpdateRoomRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<DeviceRoom>> =>
      http.request<DeviceRoom>(`/api/rooms/${encodeURIComponent(roomId)}`, {
        method: 'PATCH',
        body: payload,
        signal,
      }),

    deleteRoom: (roomId: string, signal?: AbortSignal): Promise<ApiResult<{ deleted: boolean }>> =>
      http.request<{ deleted: boolean }>(`/api/rooms/${encodeURIComponent(roomId)}`, {
        method: 'DELETE',
        signal,
      }),

    assignDeviceRoom: (
      deviceId: string,
      roomId: string | null,
      signal?: AbortSignal
    ): Promise<ApiResult<SmartSwitchDevice>> =>
      http.request<SmartSwitchDevice>(`/api/devices/${encodeURIComponent(deviceId)}`, {
        method: 'PATCH',
        body: { roomId },
        signal,
      }),

    bulkAssignRoom: (
      deviceIds: string[],
      roomId: string | null,
      signal?: AbortSignal
    ): Promise<ApiResult<{ updatedCount: number }>> =>
      http.request<{ updatedCount: number }>('/api/rooms/assign-bulk', {
        method: 'POST',
        body: { deviceIds, roomId },
        signal,
      }),

    listGroups: (signal?: AbortSignal): Promise<ApiResult<DeviceGroup[]>> =>
      http.request<DeviceGroup[]>('/api/device-groups', { signal }),

    createGroup: (payload: CreateGroupRequest, signal?: AbortSignal): Promise<ApiResult<DeviceGroup>> =>
      http.request<DeviceGroup>('/api/device-groups', {
        method: 'POST',
        body: payload,
        signal,
      }),

    updateGroup: (
      groupId: string,
      payload: UpdateGroupRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<DeviceGroup>> =>
      http.request<DeviceGroup>(`/api/device-groups/${encodeURIComponent(groupId)}`, {
        method: 'PATCH',
        body: payload,
        signal,
      }),

    deleteGroup: (groupId: string, signal?: AbortSignal): Promise<ApiResult<{ deleted: boolean }>> =>
      http.request<{ deleted: boolean }>(`/api/device-groups/${encodeURIComponent(groupId)}`, {
        method: 'DELETE',
        signal,
      }),

    claimPairingIntent: (payload: PairingClaimIntentRequest, signal?: AbortSignal): Promise<ApiResult<PairingClaimIntentResponse>> =>
      http.request<PairingClaimIntentResponse>('/api/devices/pairing/claim-intent', {
        method: 'POST',
        body: payload,
        signal,
      }),

    confirmPairing: (payload: PairingConfirmRequest, signal?: AbortSignal): Promise<ApiResult<SmartSwitchDevice>> =>
      http.request<SmartSwitchDevice>('/api/devices/pairing/confirm', {
        method: 'POST',
        body: payload,
        signal,
      }),
  };
}

export function createAutomationService(http: SmartSwitchHttpClient) {
  return {
    getRule: async (deviceId: string, signal?: AbortSignal): Promise<ApiResult<ChargingRuleConfig>> => {
      const res = await http.request<{ rule?: ChargingRuleConfig; configuration?: ChargingRuleConfig } & ChargingRuleConfig>(
        `/api/devices/${encodeURIComponent(deviceId)}/automation`,
        { signal }
      );
      if (!res.ok) return res;
      const rule = res.data.rule ?? res.data.configuration ?? res.data;
      return { ok: true, data: rule as ChargingRuleConfig };
    },

    getAutomationStatus: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<AutomationStatusSummary>> =>
      http.request<AutomationStatusSummary>(
        `/api/devices/${encodeURIComponent(deviceId)}/automation/status`,
        { signal }
      ),

    updateRule: async (deviceId: string, payload: UpdateRuleRequest, signal?: AbortSignal): Promise<ApiResult<ChargingRuleConfig>> => {
      const res = await http.request<{ rule?: ChargingRuleConfig; configuration?: ChargingRuleConfig } & ChargingRuleConfig>(
        `/api/devices/${encodeURIComponent(deviceId)}/automation`,
        {
          method: 'PUT',
          body: {
            charging_mode: payload.mode,
            start_percentage: payload.startPercent,
            stop_percentage: payload.stopPercent,
            duration_minutes: payload.durationMinutes,
            auto_revert_to_auto: payload.autoRevertToAuto,
            ...(payload.staleTelemetryPolicy
              ? { stale_telemetry_policy: payload.staleTelemetryPolicy }
              : {}),
            ...(payload.expectedVersion !== undefined
              ? { expected_version: payload.expectedVersion }
              : {}),
            ...(payload.idempotencyKey ? { idempotency_key: payload.idempotencyKey } : {}),
          },
          signal,
        }
      );
      if (!res.ok) return res;
      const rule = res.data.rule ?? res.data.configuration ?? res.data;
      return { ok: true, data: rule as ChargingRuleConfig };
    },

    evaluateAutomation: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<unknown>> =>
      http.request(`/api/devices/${encodeURIComponent(deviceId)}/automation/evaluate`, {
        method: 'POST',
        signal,
      }),

    listCustomRules: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<AutomationRuleItem[]>> =>
      http.request<AutomationRuleItem[]>(
        `/api/devices/${encodeURIComponent(deviceId)}/automation/rules`,
        { signal }
      ),

    createCustomRule: (
      deviceId: string,
      payload: CreateAutomationRuleRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<AutomationRuleItem>> =>
      http.request<AutomationRuleItem>(
        `/api/devices/${encodeURIComponent(deviceId)}/automation/rules`,
        {
          method: 'POST',
          body: {
            rule_name: payload.ruleName,
            rule_type: payload.ruleType,
            trigger_condition: payload.triggerCondition,
            action: payload.action,
            priority: payload.priority ?? 10,
            enabled: payload.enabled ?? true,
          },
          signal,
        }
      ),

    updateCustomRule: (
      ruleId: string,
      payload: UpdateAutomationRuleRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<AutomationRuleItem>> =>
      http.request<AutomationRuleItem>(`/api/automation/${encodeURIComponent(ruleId)}`, {
        method: 'PATCH',
        body: {
          ...(payload.ruleName !== undefined ? { rule_name: payload.ruleName } : {}),
          ...(payload.ruleType !== undefined ? { rule_type: payload.ruleType } : {}),
          ...(payload.triggerCondition !== undefined ? { trigger_condition: payload.triggerCondition } : {}),
          ...(payload.action !== undefined ? { action: payload.action } : {}),
          ...(payload.priority !== undefined ? { priority: payload.priority } : {}),
          ...(payload.enabled !== undefined ? { enabled: payload.enabled } : {}),
        },
        signal,
      }),

    deleteCustomRule: (ruleId: string, signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request(`/api/automation/${encodeURIComponent(ruleId)}`, {
        method: 'DELETE',
        signal,
      }),

    getAutomationHistory: (
      deviceId: string,
      filters?: { category?: string; outcome?: string; limit?: number },
      signal?: AbortSignal
    ): Promise<ApiResult<AutomationHistoryEntry[]>> => {
      const qs = new URLSearchParams();
      if (filters?.category) qs.set('category', filters.category);
      if (filters?.outcome) qs.set('outcome', filters.outcome);
      if (filters?.limit) qs.set('limit', String(filters.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return http.request<AutomationHistoryEntry[]>(
        `/api/devices/${encodeURIComponent(deviceId)}/automation/history${suffix}`,
        { signal }
      );
    },

    setManualOverride: (
      deviceId: string,
      payload: ManualOverrideRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<unknown>> =>
      http.request(`/api/devices/${encodeURIComponent(deviceId)}/automation/manual-override`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    clearManualOverride: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<unknown>> =>
      http.request(`/api/devices/${encodeURIComponent(deviceId)}/automation/manual-override`, {
        method: 'DELETE',
        signal,
      }),

    startDuration: (deviceId: string, durationMinutes: number, signal?: AbortSignal): Promise<ApiResult<unknown>> =>
      http.request(`/api/devices/${encodeURIComponent(deviceId)}/charging/duration`, {
        method: 'POST',
        body: { duration_minutes: durationMinutes },
        signal,
      }),

    cancelDuration: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<unknown>> =>
      http.request(`/api/devices/${encodeURIComponent(deviceId)}/charging/duration`, {
        method: 'DELETE',
        signal,
      }),

    listSchedules: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<ChargingSchedule[]>> =>
      http.request<ChargingSchedule[]>(`/api/devices/${encodeURIComponent(deviceId)}/schedules`, { signal }),

    createSchedule: (deviceId: string, payload: CreateScheduleRequest, signal?: AbortSignal): Promise<ApiResult<ChargingSchedule>> =>
      http.request<ChargingSchedule>(`/api/devices/${encodeURIComponent(deviceId)}/schedules`, {
        method: 'POST',
        body: {
          schedule_name: payload.label,
          start_time: payload.startTimeLocal,
          end_time: payload.endTimeLocal,
          timezone: payload.timezone,
          repeat_days: payload.daysOfWeek,
          repeat_weekly: payload.repeatWeekly,
          is_one_time: payload.isOneTime ?? false,
          scheduled_date: payload.scheduledDate ?? null,
          schedule_action: payload.scheduleAction ?? 'CHARGE_WINDOW',
          priority: payload.priority ?? 10,
          enabled: payload.enabled,
        },
        signal,
      }),

    updateSchedule: (
      deviceId: string,
      scheduleId: string,
      payload: Partial<CreateScheduleRequest>,
      signal?: AbortSignal
    ): Promise<ApiResult<ChargingSchedule>> =>
      http.request<ChargingSchedule>(
        `/api/devices/${encodeURIComponent(deviceId)}/schedules/${encodeURIComponent(scheduleId)}`,
        {
          method: 'PATCH',
          body: {
            ...(payload.label !== undefined ? { schedule_name: payload.label } : {}),
            ...(payload.startTimeLocal !== undefined ? { start_time: payload.startTimeLocal } : {}),
            ...(payload.endTimeLocal !== undefined ? { end_time: payload.endTimeLocal } : {}),
            ...(payload.timezone !== undefined ? { timezone: payload.timezone } : {}),
            ...(payload.daysOfWeek !== undefined ? { repeat_days: payload.daysOfWeek } : {}),
            ...(payload.repeatWeekly !== undefined ? { repeat_weekly: payload.repeatWeekly } : {}),
            ...(payload.isOneTime !== undefined ? { is_one_time: payload.isOneTime } : {}),
            ...(payload.scheduledDate !== undefined ? { scheduled_date: payload.scheduledDate } : {}),
            ...(payload.scheduleAction !== undefined ? { schedule_action: payload.scheduleAction } : {}),
            ...(payload.priority !== undefined ? { priority: payload.priority } : {}),
            ...(payload.enabled !== undefined ? { enabled: payload.enabled } : {}),
          },
          signal,
        }
      ),

    deleteSchedule: (deviceId: string, scheduleId: string, signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request(
        `/api/devices/${encodeURIComponent(deviceId)}/schedules/${encodeURIComponent(scheduleId)}`,
        { method: 'DELETE', signal }
      ),
  };
}

export function createChargingService(http: SmartSwitchHttpClient) {
  return {
    issueCommand: (payload: IssueCommandRequest, signal?: AbortSignal): Promise<ApiResult<CommandExecutionResponse>> => {
      const action =
        payload.commandType === 'POWER_ON'
          ? 'on'
          : payload.commandType === 'POWER_OFF'
          ? 'off'
          : 'auto';
      return http.request<CommandExecutionResponse>(
        `/api/devices/${encodeURIComponent(payload.deviceId)}/charging/${action}`,
        {
          method: 'POST',
          body: {
            command_identifier: payload.commandIdentifier,
            ...(payload.mode ? { charging_mode: payload.mode } : {}),
          },
          signal,
        }
      );
    },

    reportPhoneBattery: (
      deviceId: string,
      telemetry: { phoneSocPercent: number; platform: 'ANDROID' | 'IOS'; source: string; recordedAt: string },
      signal?: AbortSignal
    ): Promise<ApiResult<{ accepted: boolean }>> =>
      http.request(`/api/devices/${encodeURIComponent(deviceId)}/telemetry`, {
        method: 'POST',
        body: telemetry,
        signal,
      }),
  };
}

export function createHistoryService(http: SmartSwitchHttpClient) {
  return {
    listHistory: (params: HistoryFilterParams, signal?: AbortSignal): Promise<ApiResult<ChargingHistoryEntry[]>> => {
      const qs = new URLSearchParams({ range: params.range });
      if (params.deviceId) qs.set('deviceId', params.deviceId);
      if (params.fromIso) qs.set('from', params.fromIso);
      if (params.toIso) qs.set('to', params.toIso);
      return http.request<ChargingHistoryEntry[]>(`/api/history?${qs.toString()}`, { signal });
    },
  };
}

export function createNotificationService(http: SmartSwitchHttpClient) {
  return {
    listNotifications: (
      paramsOrSignal?: NotificationListParams | AbortSignal,
      maybeSignal?: AbortSignal
    ): Promise<ApiResult<NotificationsListResponse>> => {
      const isSignal =
        paramsOrSignal &&
        typeof paramsOrSignal === 'object' &&
        'aborted' in paramsOrSignal;
      const params = isSignal ? undefined : (paramsOrSignal as NotificationListParams | undefined);
      const signal = isSignal ? (paramsOrSignal as AbortSignal) : maybeSignal;
      const qs = new URLSearchParams();
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      if (params?.filter && params.filter !== 'ALL') qs.set('filter', params.filter);
      if (params?.search) qs.set('search', params.search);
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return http.request<NotificationsListResponse>(`/api/notifications${suffix}`, { signal });
    },

    getNotificationDetail: (
      notificationId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<NotificationDetailBundle>> =>
      http.request<NotificationDetailBundle>(
        `/api/notifications/${encodeURIComponent(notificationId)}`,
        { signal }
      ),

    markRead: (notificationId: string, signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
        method: 'PATCH',
        signal,
      }),

    markUnread: (notificationId: string, signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request(`/api/notifications/${encodeURIComponent(notificationId)}/unread`, {
        method: 'PATCH',
        signal,
      }),

    markAllRead: (signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request('/api/notifications/read-all', { method: 'PATCH', signal }),

    deleteNotification: (notificationId: string, signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request(`/api/notifications/${encodeURIComponent(notificationId)}`, {
        method: 'DELETE',
        signal,
      }),

    bulkDelete: (ids: string[], signal?: AbortSignal): Promise<ApiResult<{ deletedCount: number }>> =>
      http.request('/api/notifications/bulk-delete', {
        method: 'POST',
        body: { ids },
        signal,
      }),

    clearAll: (signal?: AbortSignal): Promise<ApiResult<void>> =>
      http.request('/api/notifications', { method: 'DELETE', signal }),

    listCriticalAlerts: (
      params?: { status?: 'ACTIVE' | 'RECOVERED'; deviceId?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<CriticalAlertItem[]>> => {
      const qs = new URLSearchParams();
      if (params?.status) qs.set('status', params.status);
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return http.request<CriticalAlertItem[]>(`/api/notifications/critical-alerts${suffix}`, {
        signal,
      });
    },

    acknowledgeCriticalAlert: (
      faultId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<CriticalAlertItem>> =>
      http.request<CriticalAlertItem>(
        `/api/notifications/critical-alerts/${encodeURIComponent(faultId)}/acknowledge`,
        { method: 'POST', signal }
      ),

    listNotificationHistory: (
      params?: { page?: number; limit?: number; channel?: string; status?: string; from?: string; to?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<{ items: NotificationHistoryItem[]; total: number | null }>> => {
      const qs = new URLSearchParams();
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      if (params?.channel) qs.set('channel', params.channel);
      if (params?.status) qs.set('status', params.status);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return http.request<{ items: NotificationHistoryItem[]; total: number | null }>(
        `/api/notifications/history${suffix}`,
        { signal }
      );
    },

    getPreferences: (signal?: AbortSignal): Promise<ApiResult<NotificationPreferences>> =>
      http.request<NotificationPreferences>('/api/notification-preferences', { signal }),

    updatePreferences: (prefs: NotificationPreferences | Record<string, unknown>, signal?: AbortSignal): Promise<ApiResult<NotificationPreferences>> =>
      http.request<NotificationPreferences>('/api/notification-preferences', {
        method: 'PUT',
        body: prefs,
        signal,
      }),

    sendTestEmail: (signal?: AbortSignal): Promise<ApiResult<TestEmailResponse>> =>
      http.request<TestEmailResponse>('/api/notifications/test-email', {
        method: 'POST',
        signal,
      }),

    listEmailDeliveries: (signal?: AbortSignal): Promise<ApiResult<EmailDeliveryListResponse>> =>
      http.request<EmailDeliveryListResponse>('/api/notifications/email-deliveries', { signal }),

    triggerSummaryEmail: (
      payload: { period?: 'daily' | 'monthly'; deviceId?: string | null },
      signal?: AbortSignal
    ): Promise<ApiResult<unknown>> =>
      http.request('/api/notifications/summaries/trigger', {
        method: 'POST',
        body: payload,
        signal,
      }),

    getAdminEmailMonitoring: (signal?: AbortSignal): Promise<ApiResult<AdminEmailMonitoringResponse>> =>
      http.request<AdminEmailMonitoringResponse>('/api/admin/email-monitoring', { signal }),

    retryFailedEmails: (signal?: AbortSignal): Promise<ApiResult<{ retried: number }>> =>
      http.request<{ retried: number }>('/api/admin/email-monitoring/retry', {
        method: 'POST',
        signal,
      }),

    registerPushToken: (
      payload: { token: string; platform: 'android' | 'ios' | 'web'; provider?: 'expo' | 'fcm' | 'apns'; deviceLabel?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<{ id: string }>> =>
      http.request('/api/notifications/push-tokens', { method: 'POST', body: payload, signal }),

    revokePushToken: (token?: string, signal?: AbortSignal): Promise<ApiResult<{ revoked: boolean }>> =>
      http.request('/api/notifications/push-tokens', {
        method: 'DELETE',
        body: token ? { token } : undefined,
        signal,
      }),
  };
}

export function createAnalyticsService(http: SmartSwitchHttpClient) {
  return {
    getOverview: (
      params?: { deviceId?: string; roomId?: string; groupId?: string; timezone?: string; from?: string; to?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<AnalyticsOverviewSummary>> => {
      const qs = new URLSearchParams();
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      if (params?.roomId) qs.set('roomId', params.roomId);
      if (params?.groupId) qs.set('groupId', params.groupId);
      if (params?.timezone) qs.set('timezone', params.timezone);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      const q = qs.toString();
      return http.request<AnalyticsOverviewSummary>(`/api/analytics/overview${q ? `?${q}` : ''}`, { signal });
    },

    getChargingTrends: (
      params?: {
        granularity?: 'daily' | 'weekly' | 'monthly';
        deviceId?: string;
        roomId?: string;
        groupId?: string;
        timezone?: string;
        from?: string;
        to?: string;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<ChargingTrendsResponse>> => {
      const qs = new URLSearchParams();
      if (params?.granularity) qs.set('granularity', params.granularity);
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      if (params?.roomId) qs.set('roomId', params.roomId);
      if (params?.groupId) qs.set('groupId', params.groupId);
      if (params?.timezone) qs.set('timezone', params.timezone);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      const q = qs.toString();
      return http.request<ChargingTrendsResponse>(`/api/analytics/charging-trends${q ? `?${q}` : ''}`, { signal });
    },

    getAutomation: (
      params?: { deviceId?: string; from?: string; to?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<AutomationAnalyticsResponse>> => {
      const qs = new URLSearchParams();
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      const q = qs.toString();
      return http.request<AutomationAnalyticsResponse>(`/api/analytics/automation${q ? `?${q}` : ''}`, { signal });
    },

    getDevices: (
      params?: { deviceId?: string; roomId?: string; groupId?: string; timezone?: string; from?: string; to?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<DeviceAnalyticsResponse>> => {
      const qs = new URLSearchParams();
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      if (params?.roomId) qs.set('roomId', params.roomId);
      if (params?.groupId) qs.set('groupId', params.groupId);
      if (params?.timezone) qs.set('timezone', params.timezone);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      const q = qs.toString();
      return http.request<DeviceAnalyticsResponse>(`/api/analytics/devices${q ? `?${q}` : ''}`, { signal });
    },

    listSessions: (
      params?: {
        deviceId?: string;
        status?: string;
        mode?: string;
        from?: string;
        to?: string;
        page?: number;
        limit?: number;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<{ items: ChargingSessionRecord[]; page: number; limit: number; total: number | null }>> => {
      const qs = new URLSearchParams();
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      if (params?.status) qs.set('status', params.status);
      if (params?.mode) qs.set('mode', params.mode);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const q = qs.toString();
      return http.request(`/api/analytics/sessions${q ? `?${q}` : ''}`, { signal });
    },

    getSessionDetail: (
      deviceId: string,
      sessionId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<ChargingSessionDetailBundle>> =>
      http.request<ChargingSessionDetailBundle>(
        `/api/devices/${encodeURIComponent(deviceId)}/charging-sessions/${encodeURIComponent(sessionId)}`,
        { signal }
      ),

    getReportSettings: (signal?: AbortSignal): Promise<ApiResult<ReportSettingsDto>> =>
      http.request<ReportSettingsDto>('/api/analytics/report-settings', { signal }),

    updateReportSettings: (
      patch: Partial<ReportSettingsDto>,
      signal?: AbortSignal
    ): Promise<ApiResult<ReportSettingsDto>> =>
      http.request<ReportSettingsDto>('/api/analytics/report-settings', {
        method: 'PUT',
        body: patch,
        signal,
      }),

    triggerScheduledReport: (
      payload: { period: 'daily' | 'weekly' | 'monthly'; deviceId?: string | null },
      signal?: AbortSignal
    ): Promise<ApiResult<unknown>> =>
      http.request('/api/analytics/reports/trigger', {
        method: 'POST',
        body: payload,
        signal,
      }),
  };
}

export function createMonitoringService(http: SmartSwitchHttpClient) {
  return {
    getDeviceHealth: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<DeviceHealthSnapshotDto>> =>
      http.request<DeviceHealthSnapshotDto>(`/api/devices/${encodeURIComponent(deviceId)}/health`, { signal }),

    listDeviceFaults: (
      deviceId: string,
      params?: { status?: 'ACTIVE' | 'RECOVERED'; severity?: 'info' | 'warning' | 'critical' },
      signal?: AbortSignal
    ): Promise<ApiResult<{ items: DeviceFaultDto[]; total: number | null }>> => {
      const qs = new URLSearchParams();
      if (params?.status) qs.set('status', params.status);
      if (params?.severity) qs.set('severity', params.severity);
      const q = qs.toString();
      return http.request(`/api/devices/${encodeURIComponent(deviceId)}/faults${q ? `?${q}` : ''}`, { signal });
    },
  };
}

export type WebSocketConnectionState =
  | 'DISCONNECTED'
  | 'UNCONFIGURED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'FAILED';

export function buildClientWsUrl(wsUrl: string): string {
  const base = wsUrl.split('?')[0].trim();
  if (!base) return '';
  try {
    const parsed = new URL(base);
    if (!parsed.pathname || parsed.pathname === '/') {
      parsed.pathname = '/ws/client';
    }
    return parsed.toString();
  } catch {
    if (base.endsWith('/ws/client') || base.includes('/ws/')) return base;
    return `${base.replace(/\/+$/, '')}/ws/client`;
  }
}

const MAX_WS_RECONNECT_ATTEMPTS = 2;
const WS_CONNECT_TIMEOUT_MS = 8_000;

export class SmartSwitchWebSocketService {
  private readonly wsUrl: string;
  private socket: WebSocket | null = null;
  private listeners = new Set<(event: RealtimeDeviceEvent) => void>();
  private stateListeners = new Set<(state: WebSocketConnectionState) => void>();
  private currentState: WebSocketConnectionState = 'DISCONNECTED';
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private authFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private shouldStayConnected = false;
  private lastFailureReason: string | null = null;
  private getToken: () => Promise<string | null> | string | null;
  private networkListenersAttached = false;

  constructor(wsUrl: string, getToken: () => Promise<string | null> | string | null) {
    this.wsUrl = wsUrl;
    this.getToken = getToken;
    if (!wsUrl) {
      this.currentState = 'UNCONFIGURED';
    }
    this.attachNetworkListeners();
  }

  private attachNetworkListeners() {
    if (this.networkListenersAttached || typeof window === 'undefined') return;
    this.networkListenersAttached = true;
    window.addEventListener('online', () => {
      if (this.shouldStayConnected && (this.currentState === 'FAILED' || this.currentState === 'DISCONNECTED')) {
        void this.retryConnect();
      }
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (
          document.visibilityState === 'visible' &&
          this.shouldStayConnected &&
          this.currentState === 'FAILED' &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          void this.retryConnect();
        }
      });
    }
  }

  public getState(): WebSocketConnectionState {
    return this.currentState;
  }

  public getLastFailureReason(): string | null {
    return this.lastFailureReason;
  }

  public onEvent(cb: (event: RealtimeDeviceEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public onStateChange(cb: (state: WebSocketConnectionState) => void): () => void {
    this.stateListeners.add(cb);
    cb(this.currentState);
    return () => this.stateListeners.delete(cb);
  }

  private setState(next: WebSocketConnectionState) {
    this.currentState = next;
    this.stateListeners.forEach((cb) => cb(next));
  }

  private clearTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connectTimeoutTimer) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    if (this.authFallbackTimer) {
      clearTimeout(this.authFallbackTimer);
      this.authFallbackTimer = null;
    }
  }

  public retryConnect(): Promise<void> {
    this.reconnectAttempt = 0;
    this.lastFailureReason = null;
    return this.connect();
  }

  public async connect(): Promise<void> {
    if (!this.wsUrl) {
      this.setState('UNCONFIGURED');
      return;
    }
    this.shouldStayConnected = true;
    if (this.socket && this.socket.readyState === WebSocket.OPEN) return;
    if (this.socket && this.socket.readyState === WebSocket.CONNECTING) return;

    this.clearTimers();
    this.lastFailureReason = null;
    this.setState(this.reconnectAttempt > 0 ? 'RECONNECTING' : 'CONNECTING');
    const token = await this.getToken();
    if (!token) {
      this.shouldStayConnected = false;
      this.setState('DISCONNECTED');
      return;
    }

    try {
      const targetUrl = buildClientWsUrl(this.wsUrl);
      const sock = new WebSocket(targetUrl);
      this.socket = sock;
      let handshakeConfirmed = false;

      const markConnected = () => {
        if (handshakeConfirmed || !this.shouldStayConnected || this.socket !== sock) return;
        handshakeConfirmed = true;
        this.clearTimers();
        this.reconnectAttempt = 0;
        this.lastFailureReason = null;
        this.setState('CONNECTED');
      };

      this.connectTimeoutTimer = setTimeout(() => {
        if (this.socket === sock && !handshakeConfirmed) {
          this.lastFailureReason = 'Realtime gateway connection timed out.';
          try {
            sock.close();
          } catch {
            // Ignore close failure
          }
        }
      }, WS_CONNECT_TIMEOUT_MS);

      sock.onopen = () => {
        if (this.socket !== sock) return;
        try {
          sock.send(JSON.stringify({ type: 'AUTH', token }));
        } catch {
          sock.close();
          return;
        }
        // Fallback mark-connected if server doesn't echo AUTH_OK within 1.2s without closing
        this.authFallbackTimer = setTimeout(markConnected, 1200);
      };

      sock.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as { type?: string };
          if (parsed?.type === 'AUTH_OK') {
            markConnected();
            return;
          }
          if (!handshakeConfirmed) {
            markConnected();
          }
          this.listeners.forEach((cb) => cb(parsed as RealtimeDeviceEvent));
        } catch {
          // Ignore malformed frame
        }
      };

      sock.onclose = (closeEvent) => {
        if (this.socket === sock) {
          this.socket = null;
        }
        this.clearTimers();
        const code = typeof closeEvent?.code === 'number' ? closeEvent.code : 1006;
        if (code === 4401 || code === 4403 || code === 4409) {
          this.shouldStayConnected = false;
          this.lastFailureReason = closeEvent?.reason || 'Realtime session requires re-authentication.';
          this.setState('FAILED');
          return;
        }
        if (this.shouldStayConnected) {
          this.scheduleReconnect();
        } else {
          this.setState('DISCONNECTED');
        }
      };

      sock.onerror = () => {
        if (!this.lastFailureReason) {
          this.lastFailureReason = 'Unable to reach realtime WebSocket endpoint.';
        }
        try {
          sock.close();
        } catch {
          // Ignore close error
        }
      };
    } catch {
      this.lastFailureReason = 'Unable to open realtime WebSocket connection.';
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    this.clearTimers();
    if (!this.shouldStayConnected) {
      this.setState('DISCONNECTED');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.lastFailureReason = 'Internet connection appears offline.';
      this.setState('FAILED');
      return;
    }
    this.reconnectAttempt += 1;
    if (this.reconnectAttempt > MAX_WS_RECONNECT_ATTEMPTS) {
      this.lastFailureReason =
        this.lastFailureReason || 'Realtime connection could not be restored. Tap Retry to reconnect.';
      this.setState('FAILED');
      return;
    }
    const delayMs = Math.min(4_000, 1000 * this.reconnectAttempt);
    this.setState('RECONNECTING');
    this.reconnectTimer = setTimeout(() => {
      if (this.shouldStayConnected) void this.connect();
    }, delayMs);
  }

  public disconnect() {
    this.shouldStayConnected = false;
    this.reconnectAttempt = 0;
    this.lastFailureReason = null;
    this.clearTimers();
    this.socket?.close();
    this.socket = null;
    this.setState(this.wsUrl ? 'DISCONNECTED' : 'UNCONFIGURED');
  }
}

export function createHelpService(http: SmartSwitchHttpClient) {
  return {
    search: (
      params?: { q?: string; category?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<HelpSearchResponseDto>> => {
      const qs = new URLSearchParams();
      if (params?.q) qs.set('q', params.q);
      if (params?.category) qs.set('category', params.category);
      const q = qs.toString();
      return http.request<HelpSearchResponseDto>(`/api/help${q ? `?${q}` : ''}`, {
        signal,
        skipAuth: true,
      });
    },

    getArticle: (slug: string, signal?: AbortSignal): Promise<ApiResult<{ article: HelpArticleDto; related: HelpArticleDto[] }>> =>
      http.request(`/api/help/articles/${encodeURIComponent(slug)}`, { signal, skipAuth: true }),

    submitArticleFeedback: (
      slug: string,
      payload: { helpful: boolean; comment?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<{ recorded: boolean }>> =>
      http.request(`/api/help/articles/${encodeURIComponent(slug)}/feedback`, {
        method: 'POST',
        body: payload,
        signal,
      }),
  };
}

export function createSupportService(http: SmartSwitchHttpClient) {
  return {
    submitPublicTicket: (
      payload: CreateSupportTicketRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<SupportTicketDto>> =>
      http.request<SupportTicketDto>('/api/support/tickets/public', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    listMyTickets: (signal?: AbortSignal): Promise<ApiResult<SupportTicketDto[]>> =>
      http.request<SupportTicketDto[]>('/api/support/tickets', { signal }),

    createTicket: (
      payload: CreateSupportTicketRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<SupportTicketDto>> =>
      http.request<SupportTicketDto>('/api/support/tickets', {
        method: 'POST',
        body: payload,
        signal,
      }),

    getMyTicketDetail: (ticketId: string, signal?: AbortSignal): Promise<ApiResult<SupportTicketDetailDto>> =>
      http.request<SupportTicketDetailDto>(`/api/support/tickets/${encodeURIComponent(ticketId)}`, { signal }),

    replyMyTicket: (
      ticketId: string,
      message: string,
      signal?: AbortSignal
    ): Promise<ApiResult<{ id: string }>> =>
      http.request(`/api/support/tickets/${encodeURIComponent(ticketId)}/messages`, {
        method: 'POST',
        body: { message },
        signal,
      }),

    getDeviceDiagnostics: (
      deviceId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<DeviceDiagnosticReportDto>> =>
      http.request<DeviceDiagnosticReportDto>(`/api/support/diagnostics/${encodeURIComponent(deviceId)}`, {
        signal,
      }),

    uploadAttachment: (
      ticketId: string,
      payload: { fileName: string; mimeType: string; contentBase64: string; messageId?: string | null },
      signal?: AbortSignal
    ): Promise<ApiResult<SupportAttachmentDto>> =>
      http.request<SupportAttachmentDto>(`/api/support/tickets/${encodeURIComponent(ticketId)}/attachments`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    getAttachmentSignedUrl: (
      ticketId: string,
      attachmentId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<{ url: string; expiresInSeconds: number }>> =>
      http.request<{ url: string; expiresInSeconds: number }>(
        `/api/support/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}/url`,
        { signal }
      ),

    submitFeedback: (
      ticketId: string,
      payload: { rating: number; comment?: string; resolutionConfirmed?: boolean },
      signal?: AbortSignal
    ): Promise<ApiResult<SupportTicketDto>> =>
      http.request<SupportTicketDto>(`/api/support/tickets/${encodeURIComponent(ticketId)}/feedback`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    reopenTicket: (
      ticketId: string,
      reason: string,
      signal?: AbortSignal
    ): Promise<ApiResult<SupportTicketDto>> =>
      http.request<SupportTicketDto>(`/api/support/tickets/${encodeURIComponent(ticketId)}/reopen`, {
        method: 'POST',
        body: { reason },
        signal,
      }),
  };
}

export function createAdminService(http: SmartSwitchHttpClient) {
  return {
    login: (
      payload: LoginRequest,
      signal?: AbortSignal
    ): Promise<ApiResult<AuthSession & { admin: AdminSessionContextDto }>> =>
      http.request<AuthSession & { admin: AdminSessionContextDto }>('/api/admin/auth/login', {
        method: 'POST',
        body: payload,
        signal,
        skipAuth: true,
      }),

    getSession: (signal?: AbortSignal): Promise<ApiResult<AdminSessionContextDto>> =>
      http.request<AdminSessionContextDto>('/api/admin/session', { signal }),

    getDashboardOverview: (signal?: AbortSignal): Promise<ApiResult<AdminDashboardOverviewDto>> =>
      http.request<AdminDashboardOverviewDto>('/api/admin/dashboard/overview', { signal }),

    getSystemHealth: (signal?: AbortSignal): Promise<ApiResult<AdminSystemHealthDto>> =>
      http.request<AdminSystemHealthDto>('/api/admin/system-health', { signal }),

    listUsers: (
      params?: { q?: string; status?: string; from?: string; to?: string; page?: number; limit?: number },
      signal?: AbortSignal
    ): Promise<ApiResult<{ items: AdminUserSummaryDto[]; page: number; limit: number; total: number | null }>> => {
      const qs = new URLSearchParams();
      if (params?.q) qs.set('q', params.q);
      if (params?.status) qs.set('status', params.status);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const q = qs.toString();
      return http.request(`/api/admin/users${q ? `?${q}` : ''}`, { signal });
    },

    getUserDetail: (userId: string, signal?: AbortSignal): Promise<ApiResult<AdminUserDetailDto>> =>
      http.request<AdminUserDetailDto>(`/api/admin/users/${encodeURIComponent(userId)}`, { signal }),

    suspendUser: (
      userId: string,
      payload: { reason: string; notifyUser?: boolean },
      signal?: AbortSignal
    ): Promise<ApiResult<{ userId: string; accountStatus: string }>> =>
      http.request(`/api/admin/users/${encodeURIComponent(userId)}/suspend`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    restoreUser: (
      userId: string,
      payload: { reason: string; notifyUser?: boolean },
      signal?: AbortSignal
    ): Promise<ApiResult<{ userId: string; accountStatus: string }>> =>
      http.request(`/api/admin/users/${encodeURIComponent(userId)}/restore`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    deleteUser: (
      userId: string,
      payload: { reason: string },
      signal?: AbortSignal
    ): Promise<ApiResult<{ deleted: boolean }>> =>
      http.request(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        body: payload,
        signal,
      }),

    listDevices: (
      params?: { q?: string; connectionStatus?: string; page?: number; limit?: number },
      signal?: AbortSignal
    ): Promise<ApiResult<{ items: AdminDeviceSummaryDto[]; page: number; limit: number; total: number | null }>> => {
      const qs = new URLSearchParams();
      if (params?.q) qs.set('q', params.q);
      if (params?.connectionStatus) qs.set('connectionStatus', params.connectionStatus);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const q = qs.toString();
      return http.request(`/api/admin/devices${q ? `?${q}` : ''}`, { signal });
    },

    getDeviceDetail: (deviceId: string, signal?: AbortSignal): Promise<ApiResult<AdminDeviceDetailDto>> =>
      http.request<AdminDeviceDetailDto>(`/api/admin/devices/${encodeURIComponent(deviceId)}`, { signal }),

    updateDeviceMetadata: (
      deviceId: string,
      payload: { firmwareVersion?: string; reason: string },
      signal?: AbortSignal
    ): Promise<ApiResult<{ updated: boolean }>> =>
      http.request(`/api/admin/devices/${encodeURIComponent(deviceId)}/metadata`, {
        method: 'PATCH',
        body: payload,
        signal,
      }),

    issueEmergencyOff: (
      deviceId: string,
      payload: { reason: string },
      signal?: AbortSignal
    ): Promise<
      ApiResult<{
        commandId: string;
        commandIdentifier: string;
        status: string;
        controllerAcknowledged: boolean;
        message: string;
      }>
    > =>
      http.request(`/api/admin/devices/${encodeURIComponent(deviceId)}/emergency-off`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    listChargingActivity: (
      params?: { userId?: string; deviceId?: string; status?: string; mode?: string; from?: string; to?: string; page?: number; limit?: number },
      signal?: AbortSignal
    ): Promise<ApiResult<AdminChargingActivityDto>> => {
      const qs = new URLSearchParams();
      if (params?.userId) qs.set('userId', params.userId);
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      if (params?.status) qs.set('status', params.status);
      if (params?.mode) qs.set('mode', params.mode);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const q = qs.toString();
      return http.request<AdminChargingActivityDto>(`/api/admin/charging${q ? `?${q}` : ''}`, { signal });
    },

    getNotificationsOverview: (signal?: AbortSignal): Promise<ApiResult<AdminEmailMonitoringResponse>> =>
      http.request<AdminEmailMonitoringResponse>('/api/admin/email-monitoring', { signal }),

    retryFailedNotifications: (signal?: AbortSignal): Promise<ApiResult<{ retried: number }>> =>
      http.request<{ retried: number }>('/api/admin/email-monitoring/retry', { method: 'POST', signal }),

    listSupportTickets: (
      params?: { q?: string; status?: string; priority?: string; page?: number; limit?: number },
      signal?: AbortSignal
    ): Promise<ApiResult<{ items: SupportTicketDto[]; page: number; limit: number; total: number | null }>> => {
      const qs = new URLSearchParams();
      if (params?.q) qs.set('q', params.q);
      if (params?.status) qs.set('status', params.status);
      if (params?.priority) qs.set('priority', params.priority);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const q = qs.toString();
      return http.request(`/api/admin/support/tickets${q ? `?${q}` : ''}`, { signal });
    },

    getSupportTicketDetail: (ticketId: string, signal?: AbortSignal): Promise<ApiResult<SupportTicketDetailDto>> =>
      http.request<SupportTicketDetailDto>(`/api/admin/support/tickets/${encodeURIComponent(ticketId)}`, { signal }),

    updateSupportTicket: (
      ticketId: string,
      payload: { status?: string; priority?: string; assignedAdminId?: string | null; escalatedSafety?: boolean; reason?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<SupportTicketDto>> =>
      http.request<SupportTicketDto>(`/api/admin/support/tickets/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        body: payload,
        signal,
      }),

    addSupportTicketMessage: (
      ticketId: string,
      payload: { message: string; isInternalNote: boolean },
      signal?: AbortSignal
    ): Promise<ApiResult<{ id: string }>> =>
      http.request(`/api/admin/support/tickets/${encodeURIComponent(ticketId)}/messages`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    getSupportAttachmentSignedUrl: (
      ticketId: string,
      attachmentId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<{ url: string; expiresInSeconds: number }>> =>
      http.request<{ url: string; expiresInSeconds: number }>(
        `/api/admin/support/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}/url`,
        { signal }
      ),

    listActivityFeed: (
      params?: { limit?: number },
      signal?: AbortSignal
    ): Promise<ApiResult<{ events: DeviceActivityEntry[]; faults: DeviceFaultDto[] }>> => {
      const q = params?.limit ? `?limit=${params.limit}` : '';
      return http.request(`/api/admin/activity${q}`, { signal });
    },

    listAuditLogs: (
      params?: { action?: string; result?: string; q?: string; page?: number; limit?: number },
      signal?: AbortSignal
    ): Promise<ApiResult<{ items: AdminAuditLogDto[]; page: number; limit: number; total: number | null }>> => {
      const qs = new URLSearchParams();
      if (params?.action) qs.set('action', params.action);
      if (params?.result) qs.set('result', params.result);
      if (params?.q) qs.set('q', params.q);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const q = qs.toString();
      return http.request(`/api/admin/audit-logs${q ? `?${q}` : ''}`, { signal });
    },

    listRoles: (signal?: AbortSignal): Promise<ApiResult<AdminRoleAssignmentDto[]>> =>
      http.request<AdminRoleAssignmentDto[]>('/api/admin/roles', { signal }),

    upsertRole: (
      userId: string,
      payload: { role: AdminRole; permissions?: AdminPermission[]; isActive?: boolean; reason: string },
      signal?: AbortSignal
    ): Promise<ApiResult<AdminRoleAssignmentDto>> =>
      http.request<AdminRoleAssignmentDto>(`/api/admin/roles/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        body: payload,
        signal,
      }),

    revokeRole: (
      userId: string,
      payload: { reason: string },
      signal?: AbortSignal
    ): Promise<ApiResult<{ revoked: boolean }>> =>
      http.request<{ revoked: boolean }>(`/api/admin/roles/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        body: payload,
        signal,
      }),

    listSettings: (signal?: AbortSignal): Promise<ApiResult<AdminSystemSettingDto[]>> =>
      http.request<AdminSystemSettingDto[]>('/api/admin/settings', { signal }),

    updateSetting: (
      key: string,
      payload: { value: unknown; reason: string },
      signal?: AbortSignal
    ): Promise<ApiResult<AdminSystemSettingDto>> =>
      http.request<AdminSystemSettingDto>(`/api/admin/settings/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: payload,
        signal,
      }),

    listFirmwareReleases: (
      params?: { hardwareModel?: string; channel?: string; status?: string },
      signal?: AbortSignal
    ): Promise<ApiResult<FirmwareReleaseDto[]>> => {
      const qs = new URLSearchParams();
      if (params?.hardwareModel) qs.set('hardwareModel', params.hardwareModel);
      if (params?.channel) qs.set('channel', params.channel);
      if (params?.status) qs.set('status', params.status);
      const q = qs.toString();
      return http.request<FirmwareReleaseDto[]>(`/api/admin/firmware/releases${q ? `?${q}` : ''}`, { signal });
    },

    createFirmwareRelease: (
      payload: {
        version: string;
        buildIdentifier: string;
        hardwareModel: string;
        compatibleRevisions: string[];
        minBootloaderVersion?: string | null;
        releaseChannel: FirmwareReleaseChannel;
        releaseNotes: string;
        binaryBase64: string;
        allowDowngrade?: boolean;
        supportsWifiOta?: boolean;
        supportsBleOta?: boolean;
        securityEpoch?: number;
        rolloutPolicy?: FirmwareRolloutPolicyDto;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<FirmwareReleaseDto>> =>
      http.request<FirmwareReleaseDto>('/api/admin/firmware/releases', {
        method: 'POST',
        body: payload,
        signal,
      }),

    updateFirmwareRelease: (
      releaseId: string,
      payload: {
        releaseNotes?: string;
        releaseStatus?: FirmwareReleaseStatus;
        rolloutPolicy?: FirmwareRolloutPolicyDto;
        reason: string;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<FirmwareReleaseDto>> =>
      http.request<FirmwareReleaseDto>(`/api/admin/firmware/releases/${encodeURIComponent(releaseId)}`, {
        method: 'PATCH',
        body: payload,
        signal,
      }),

    listAdminFirmwareHistory: (
      params?: { deviceId?: string; status?: string; limit?: number },
      signal?: AbortSignal
    ): Promise<ApiResult<AdminFirmwareHistoryResponseDto>> => {
      const qs = new URLSearchParams();
      if (params?.deviceId) qs.set('deviceId', params.deviceId);
      if (params?.status) qs.set('status', params.status);
      if (params?.limit) qs.set('limit', String(params.limit));
      const q = qs.toString();
      return http.request<AdminFirmwareHistoryResponseDto>(`/api/admin/firmware/history${q ? `?${q}` : ''}`, { signal });
    },

    listSimulatorDevices: (signal?: AbortSignal): Promise<ApiResult<SimulatorVirtualDeviceDto[]>> =>
      http.request<SimulatorVirtualDeviceDto[]>('/api/admin/simulator/devices', { signal }),

    createSimulatorDevice: (
      payload: {
        deviceName: string;
        virtualDeviceCode?: string;
        hardwareModel?: string;
        hardwareRevision?: string;
        simulatedFirmwareVersion?: string;
        initialBatteryPct?: number;
        startPercentage?: number;
        stopPercentage?: number;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<SimulatorVirtualDeviceDto>> =>
      http.request<SimulatorVirtualDeviceDto>('/api/admin/simulator/devices', {
        method: 'POST',
        body: payload,
        signal,
      }),

    getSimulatorDeviceDetail: (
      virtualDeviceId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<SimulatorDeviceDetailDto>> =>
      http.request<SimulatorDeviceDetailDto>(`/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}`, {
        signal,
      }),

    deleteSimulatorDevice: (
      virtualDeviceId: string,
      confirmText: string,
      signal?: AbortSignal
    ): Promise<ApiResult<{ deleted: boolean }>> =>
      http.request<{ deleted: boolean }>(`/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}`, {
        method: 'DELETE',
        body: { confirmationText: confirmText },
        signal,
      }),

    controlSimulatorLifecycle: (
      virtualDeviceId: string,
      action: 'start' | 'pause' | 'resume' | 'stop' | 'reset',
      signal?: AbortSignal
    ): Promise<ApiResult<SimulatorVirtualDeviceDto>> =>
      http.request<SimulatorVirtualDeviceDto>(
        `/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}/lifecycle`,
        { method: 'POST', body: { action }, signal }
      ),

    updateSimulatorTelemetry: (
      virtualDeviceId: string,
      payload: {
        scenario?: SimulatorTelemetryScenario;
        batteryPct?: number;
        batteryMinPct?: number;
        batteryMaxPct?: number;
        batteryIncreaseRatePerMin?: number;
        batteryDecreaseRatePerMin?: number;
        telemetryIntervalSec?: number;
        usbVoltageV?: number | null;
        usbCurrentA?: number | null;
        temperatureC?: number | null;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<{ device: SimulatorVirtualDeviceDto; evaluation: Record<string, unknown> }>> =>
      http.request(`/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}/telemetry`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    sendSimulatorCommand: (
      virtualDeviceId: string,
      payload: {
        command:
          | 'CHARGING_ON'
          | 'CHARGING_OFF'
          | 'AUTO_SOC'
          | 'MANUAL_ON'
          | 'MANUAL_OFF'
          | 'SCHEDULE'
          | 'DURATION'
          | 'PAUSE_AUTOMATION'
          | 'RESUME_AUTOMATION'
          | 'EMERGENCY_OFF';
        startPercentage?: number;
        stopPercentage?: number;
        durationMinutes?: number;
        scheduleStart?: string;
        scheduleEnd?: string;
        timezone?: string;
        repeatDays?: number[];
        idempotencyKey?: string;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<{ acknowledged: boolean; isSimulated: true; status: string; message: string; device: SimulatorVirtualDeviceDto }>> =>
      http.request(`/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}/command`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    controlSimulatorConnectivity: (
      virtualDeviceId: string,
      payload: {
        bleConnected?: boolean;
        wifiConnected?: boolean;
        cloudConnected?: boolean;
        internetAvailable?: boolean;
        backendAvailable?: boolean;
        websocketConnected?: boolean;
        delayAckMs?: number;
        dropCommands?: boolean;
        duplicateMessages?: boolean;
        intermittentMode?: boolean;
        localRulesEnabled?: boolean;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<SimulatorVirtualDeviceDto>> =>
      http.request<SimulatorVirtualDeviceDto>(
        `/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}/connectivity`,
        { method: 'POST', body: payload, signal }
      ),

    injectSimulatorFault: (
      virtualDeviceId: string,
      payload: { action: 'inject'; faultType: SimulatorFaultType } | { action: 'recover' },
      signal?: AbortSignal
    ): Promise<ApiResult<{ device: SimulatorVirtualDeviceDto; guidance: string; simulatedNotification: SimulatorEventDto }>> =>
      http.request(`/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}/fault`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    simulateFirmwareOta: (
      virtualDeviceId: string,
      payload: {
        scenario:
          | 'compatible_success'
          | 'incompatible_hardware'
          | 'interrupted_transfer'
          | 'invalid_checksum'
          | 'invalid_signature'
          | 'install_failure'
          | 'rollback_recovery';
        targetVersion?: string;
        targetHardwareModel?: string;
        minBootloaderVersion?: string;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<{ status: string; isSimulated: true; message: string; device: SimulatorVirtualDeviceDto }>> =>
      http.request(`/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}/firmware`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    controlSimulatorClock: (
      virtualDeviceId: string,
      payload: { action: 'pause' | 'resume' | 'advance'; advanceSeconds?: number },
      signal?: AbortSignal
    ): Promise<ApiResult<{ device: SimulatorVirtualDeviceDto; evaluation: Record<string, unknown> }>> =>
      http.request(`/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}/clock`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    runSimulatorScenario: (
      virtualDeviceId: string,
      scenarioKey:
        | 'SCENARIO_A_NORMAL_CHARGING'
        | 'SCENARIO_B_DEVICE_DISCONNECT'
        | 'SCENARIO_C_STALE_TELEMETRY'
        | 'SCENARIO_D_TEMPERATURE_FAULT'
        | 'SCENARIO_E_FIRMWARE_FAILURE'
        | 'SCENARIO_F_OFFLINE_AUTOMATION',
      signal?: AbortSignal
    ): Promise<ApiResult<SimulatorScenarioRunDto>> =>
      http.request<SimulatorScenarioRunDto>(
        `/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}/scenarios`,
        { method: 'POST', body: { scenarioKey }, signal }
      ),

    getSimulatorAnalytics: (
      virtualDeviceId: string,
      format?: 'json' | 'csv',
      signal?: AbortSignal
    ): Promise<ApiResult<Record<string, unknown>>> =>
      http.request(
        `/api/admin/simulator/devices/${encodeURIComponent(virtualDeviceId)}/analytics${format ? `?format=${format}` : ''}`,
        { signal }
      ),
  };
}

export function createFirmwareService(http: SmartSwitchHttpClient) {
  return {
    getSigningPublicKey: (signal?: AbortSignal): Promise<ApiResult<{ keyId: string; publicKeyPem: string }>> =>
      http.request('/api/firmware/public-key', { signal, skipAuth: true }),

    checkDeviceUpdate: (
      deviceId: string,
      params?: { channel?: FirmwareReleaseChannel },
      signal?: AbortSignal
    ): Promise<ApiResult<FirmwareUpdateCheckDto>> => {
      const q = params?.channel ? `?channel=${encodeURIComponent(params.channel)}` : '';
      return http.request<FirmwareUpdateCheckDto>(`/api/devices/${encodeURIComponent(deviceId)}/firmware/check${q}`, {
        signal,
      });
    },

    startDeviceUpdate: (
      deviceId: string,
      payload: { releaseId: string; method: 'wifi' | 'ble' },
      signal?: AbortSignal
    ): Promise<ApiResult<FirmwareJobStartResponseDto>> =>
      http.request<FirmwareJobStartResponseDto>(`/api/devices/${encodeURIComponent(deviceId)}/firmware/update`, {
        method: 'POST',
        body: payload,
        signal,
      }),

    cancelUpdateJob: (
      deviceId: string,
      jobId: string,
      reason?: string,
      signal?: AbortSignal
    ): Promise<ApiResult<FirmwareUpdateJobDto>> =>
      http.request<FirmwareUpdateJobDto>(
        `/api/devices/${encodeURIComponent(deviceId)}/firmware/jobs/${encodeURIComponent(jobId)}/cancel`,
        {
          method: 'POST',
          body: { reason: reason || 'Cancelled by device owner' },
          signal,
        }
      ),

    reportBleTransferProgress: (
      deviceId: string,
      jobId: string,
      payload: {
        stage: 'downloading' | 'transferring' | 'verifying' | 'installing' | 'failed';
        progressPercent: number;
        bytesTransferred: number;
        failureReason?: string;
      },
      signal?: AbortSignal
    ): Promise<ApiResult<FirmwareUpdateJobDto>> =>
      http.request<FirmwareUpdateJobDto>(
        `/api/devices/${encodeURIComponent(deviceId)}/firmware/jobs/${encodeURIComponent(jobId)}/ble-progress`,
        {
          method: 'POST',
          body: payload,
          signal,
        }
      ),

    getDeviceFirmwareHistory: (
      deviceId: string,
      signal?: AbortSignal
    ): Promise<ApiResult<FirmwareUpdateJobDto[]>> =>
      http.request<FirmwareUpdateJobDto[]>(`/api/devices/${encodeURIComponent(deviceId)}/firmware/history`, {
        signal,
      }),

    listAllFirmwareHistory: (signal?: AbortSignal): Promise<ApiResult<FirmwareUpdateJobDto[]>> =>
      http.request<FirmwareUpdateJobDto[]>('/api/firmware/history', { signal }),
  };
}

export function createSmartSwitchServices(options: {
  apiBaseUrl: string;
  wsUrl: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  getAccessToken: () => Promise<string | null> | string | null;
  onRefreshToken?: () => Promise<string | null>;
  onUnauthorized?: () => void;
}): SmartSwitchApiServices {
  const http = new SmartSwitchHttpClient({
    baseUrl: options.apiBaseUrl,
    getAccessToken: options.getAccessToken,
    onRefreshToken: options.onRefreshToken,
    onUnauthorized: options.onUnauthorized,
  });

  return {
    http,
    auth: createAuthService(
      http,
      options.supabaseUrl && options.supabaseAnonKey
        ? { url: options.supabaseUrl, anonKey: options.supabaseAnonKey }
        : undefined
    ),
    user: createUserService(http),
    device: createDeviceService(http),
    automation: createAutomationService(http),
    charging: createChargingService(http),
    history: createHistoryService(http),
    notification: createNotificationService(http),
    analytics: createAnalyticsService(http),
    monitoring: createMonitoringService(http),
    help: createHelpService(http),
    support: createSupportService(http),
    firmware: createFirmwareService(http),
    admin: createAdminService(http),
    websocket: new SmartSwitchWebSocketService(options.wsUrl, options.getAccessToken),
  };
}
