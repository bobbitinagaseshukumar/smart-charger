export type AuthStackParamList = {
  Welcome: undefined;
  Login: undefined;
  Register: undefined;
  EmailVerification: { email: string };
  ForgotPassword: undefined;
  ResetPassword: { token?: string };
};

export type MainTabParamList = {
  Home: undefined;
  Devices: undefined;
  Automation: undefined;
  History: undefined;
  Profile: undefined;
};

export type AppStackParamList = {
  MainTabs: undefined;
  AddDevice: undefined;
  QRScanner: undefined;
  BluetoothPairing: { publicDeviceId?: string; bleChallengeToken?: string; sessionId?: string } | undefined;
  DevicePairing: { publicDeviceId: string; sessionId: string; bleChallengeToken: string };
  WifiProvisioning: { deviceName?: string; sessionId?: string } | undefined;
  DeviceDetails: { deviceId: string };
  DeviceFirmware: { deviceId: string };
  FirmwareHistory: { deviceId?: string } | undefined;
  DeviceRooms: undefined;
  ChargingControl: { deviceId?: string } | undefined;
  Schedules: { deviceId?: string } | undefined;
  AutomationRules: { deviceId: string };
  AutomationHistory: { deviceId: string };
  Analytics: undefined;
  SessionDetail: { deviceId: string; sessionId: string };
  Notifications: undefined;
  NotificationDetail: { notificationId: string };
  NotificationSettings: undefined;
  CriticalAlerts: undefined;
  NotificationHistory: undefined;
  EditProfile: undefined;
  ChangeEmail: undefined;
  ChangePassword: undefined;
  AccountSecurity: undefined;
  AccountPreferences: undefined;
  DeleteAccount: undefined;
  ThemeSettings: undefined;
  LanguageSettings: undefined;
  HelpCentre: undefined;
  HelpArticleDetail: { slug: string };
  Troubleshooting: undefined;
  MySupportTickets: undefined;
  CreateSupportTicket: undefined;
  SupportTicketDetail: { ticketId: string };
  About: undefined;
  LogoutConfirm: undefined;
};
