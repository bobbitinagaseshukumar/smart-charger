import React, { useEffect } from 'react';
import {
  createNavigationContainerRef,
  NavigationContainer,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Activity, Cpu, Home, LayoutDashboard, Sliders, User } from 'lucide-react-native';
import { MobileAppProvider, useMobileApp } from './src/context/MobileAppContext';
import type {
  AppStackParamList,
  AuthStackParamList,
  MainTabParamList,
} from './src/navigation/types';
import {
  EmailVerificationScreen,
  ForgotPasswordScreen,
  LoginScreen,
  RegisterScreen,
  ResetPasswordScreen,
  SplashScreen,
  WelcomeScreen,
} from './src/screens/AuthScreens';
import {
  AutomationScreen,
  HistoryScreen,
  HomeScreen,
  MobileDashboardScreen,
  ProfileScreen,
} from './src/screens/MainTabScreens';
import {
  AddDeviceScreen,
  BluetoothPairingScreen,
  ChargingControlScreen,
  QRScannerScreen,
  SchedulesScreen,
  WifiProvisioningScreen,
} from './src/screens/DeviceAndPairingScreens';
import {
  DeviceListScreen,
  DevicePairingScreen,
  OwnershipDeviceDetailsScreen,
} from './src/features/devices/screens/DeviceOnboardingScreens';
import {
  DeviceRoomsScreen,
} from './src/features/devices/screens/DeviceRoomsScreen';
import {
  AutomationHistoryScreen,
  AutomationRulesScreen,
} from './src/screens/AutomationScreens';
import {
  AnalyticsScreen,
  SessionDetailScreen,
} from './src/screens/AnalyticsAndSessionScreens';
import {
  CreateSupportTicketScreen,
  HelpArticleDetailScreen,
  MySupportTicketsScreen,
  SupportTicketDetailScreen,
  TroubleshootingScreen,
} from './src/screens/HelpAndSupportScreens';
import {
  DeviceFirmwareScreen,
  FirmwareHistoryScreen,
} from './src/screens/FirmwareScreens';
import { DeviceSafetyScreen } from './src/screens/DeviceSafetyScreen';
import { DevicePdCapabilityScreen } from './src/screens/DevicePdCapabilityScreen';
import { DeviceProtocolCompatibilityScreen } from './src/screens/DeviceProtocolCompatibilityScreen';
import { ChargingOptimizationScreen } from './src/screens/ChargingOptimizationScreen';
import { EnergyManagementScreen } from './src/screens/EnergyManagementScreen';
import { TariffChargingPlannerScreen } from './src/screens/TariffChargingPlannerScreen';
import { DeviceDiagnosticsScreen } from './src/screens/DeviceDiagnosticsScreen';
import {
  CriticalAlertsScreen,
  NotificationDetailScreen,
  NotificationHistoryScreen,
} from './src/screens/NotificationScreens';
import {
  AboutScreen,
  AccountSecurityScreen,
  ChangePasswordScreen,
  EditProfileScreen,
  HelpCentreScreen,
  LanguageSettingsScreen,
  LogoutConfirmScreen,
  NotificationsScreen,
  NotificationSettingsScreen,
  ThemeSettingsScreen,
} from './src/screens/SettingsAndAlertScreens';
import {
  AccountPreferencesScreen,
  ChangeEmailScreen,
  DeleteAccountScreen,
} from './src/screens/AccountScreens';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const AppStack = createNativeStackNavigator<AppStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

const MainTabs: React.FC = () => {
  const { palette } = useMobileApp();
  return (
    <Tab.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: palette.surface },
        headerTintColor: palette.textPrimary,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
        },
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.textMuted,
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          title: 'Home',
          tabBarLabel: 'Home',
          tabBarIcon: ({ color, size }) => <Home color={color} size={size} />,
        }}
      />
      <Tab.Screen
        name="Dashboard"
        component={MobileDashboardScreen}
        options={{
          title: 'Dashboard',
          tabBarLabel: 'Dashboard',
          tabBarIcon: ({ color, size }) => <LayoutDashboard color={color} size={size} />,
        }}
      />
      <Tab.Screen
        name="Devices"
        component={DeviceListScreen}
        options={{ tabBarIcon: ({ color, size }) => <Cpu color={color} size={size} /> }}
      />
      <Tab.Screen
        name="Automation"
        component={AutomationScreen}
        options={{ tabBarIcon: ({ color, size }) => <Sliders color={color} size={size} /> }}
      />
      <Tab.Screen
        name="History"
        component={HistoryScreen}
        options={{ tabBarIcon: ({ color, size }) => <Activity color={color} size={size} /> }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ tabBarIcon: ({ color, size }) => <User color={color} size={size} /> }}
      />
    </Tab.Navigator>
  );
};

const navigationRef = createNavigationContainerRef<AppStackParamList>();

const RootNavigator: React.FC = () => {
  const {
    palette,
    theme,
    bootstrapping,
    isAuthenticated,
    pendingTapTarget,
    consumePendingTapTarget,
  } = useMobileApp();

  useEffect(() => {
    if (!isAuthenticated || !pendingTapTarget || !navigationRef.isReady()) {
      return;
    }

    if (pendingTapTarget.screen === 'NotificationDetail') {
      navigationRef.navigate('NotificationDetail', pendingTapTarget.params);
    } else if (pendingTapTarget.screen === 'ChargingControl') {
      navigationRef.navigate('ChargingControl', pendingTapTarget.params);
    } else if (pendingTapTarget.screen === 'DeviceDetails') {
      navigationRef.navigate('DeviceDetails', pendingTapTarget.params);
    } else if (pendingTapTarget.screen === 'CriticalAlerts') {
      navigationRef.navigate('CriticalAlerts');
    } else if (pendingTapTarget.screen === 'AccountSecurity') {
      navigationRef.navigate('AccountSecurity');
    } else {
      navigationRef.navigate('Notifications');
    }

    consumePendingTapTarget();
  }, [isAuthenticated, pendingTapTarget, consumePendingTapTarget]);

  if (bootstrapping) {
    return <SplashScreen />;
  }

  return (
    <>
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      <NavigationContainer ref={navigationRef}>
        {isAuthenticated ? (
          <AppStack.Navigator
            screenOptions={{
              headerStyle: { backgroundColor: palette.surface },
              headerTintColor: palette.textPrimary,
              contentStyle: { backgroundColor: palette.background },
            }}
          >
            <AppStack.Screen
              name="MainTabs"
              component={MainTabs}
              options={{ headerShown: false }}
            />
            <AppStack.Screen name="AddDevice" component={AddDeviceScreen} options={{ title: 'Add Device' }} />
            <AppStack.Screen name="QRScanner" component={QRScannerScreen} options={{ title: 'Scan QR Code' }} />
            <AppStack.Screen name="BluetoothPairing" component={BluetoothPairingScreen} options={{ title: 'Bluetooth Pairing' }} />
            <AppStack.Screen name="DevicePairing" component={DevicePairingScreen} options={{ title: 'Verify Pairing' }} />
            <AppStack.Screen name="WifiProvisioning" component={WifiProvisioningScreen} options={{ title: 'Wi-Fi Setup' }} />
            <AppStack.Screen name="DeviceDetails" component={OwnershipDeviceDetailsScreen} options={{ title: 'Device Details' }} />
            <AppStack.Screen name="DeviceSafety" component={DeviceSafetyScreen} options={{ title: 'Safety & Protection' }} />
            <AppStack.Screen name="DevicePdCapability" component={DevicePdCapabilityScreen} options={{ title: 'USB-C PD & Power Limits' }} />
            <AppStack.Screen name="DeviceProtocolCompatibility" component={DeviceProtocolCompatibilityScreen} options={{ title: 'Charging Protocols' }} />
            <AppStack.Screen name="ChargingOptimization" component={ChargingOptimizationScreen} options={{ title: 'Charging Optimization' }} />
            <AppStack.Screen name="EnergyManagement" component={EnergyManagementScreen} options={{ title: 'Energy & Electricity Cost' }} />
            <AppStack.Screen name="TariffChargingPlanner" component={TariffChargingPlannerScreen} options={{ title: 'Tariff Charging Planner' }} />
            <AppStack.Screen name="DeviceDiagnostics" component={DeviceDiagnosticsScreen} options={{ title: 'Device Diagnostics' }} />
            <AppStack.Screen name="DeviceFirmware" component={DeviceFirmwareScreen} options={{ title: 'Firmware & OTA' }} />
            <AppStack.Screen name="FirmwareHistory" component={FirmwareHistoryScreen} options={{ title: 'Firmware History' }} />
            <AppStack.Screen name="DeviceRooms" component={DeviceRoomsScreen} options={{ title: 'Rooms & Groups' }} />
            <AppStack.Screen name="ChargingControl" component={ChargingControlScreen} options={{ title: 'Charging Control' }} />
            <AppStack.Screen name="Schedules" component={SchedulesScreen} options={{ title: 'Charging Schedules' }} />
            <AppStack.Screen name="AutomationRules" component={AutomationRulesScreen} options={{ title: 'Automation Rules' }} />
            <AppStack.Screen name="AutomationHistory" component={AutomationHistoryScreen} options={{ title: 'Automation History' }} />
            <AppStack.Screen name="Analytics" component={AnalyticsScreen} options={{ title: 'Charging Analytics' }} />
            <AppStack.Screen name="SessionDetail" component={SessionDetailScreen} options={{ title: 'Session Diagnostics' }} />
            <AppStack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Notification Center' }} />
            <AppStack.Screen name="NotificationDetail" component={NotificationDetailScreen} options={{ title: 'Notification Detail' }} />
            <AppStack.Screen name="NotificationSettings" component={NotificationSettingsScreen} options={{ title: 'Notification Preferences' }} />
            <AppStack.Screen name="CriticalAlerts" component={CriticalAlertsScreen} options={{ title: 'Critical Safety Alerts' }} />
            <AppStack.Screen name="NotificationHistory" component={NotificationHistoryScreen} options={{ title: 'Notification History' }} />
            <AppStack.Screen name="EditProfile" component={EditProfileScreen} options={{ title: 'Edit Profile' }} />
            <AppStack.Screen name="ChangeEmail" component={ChangeEmailScreen} options={{ title: 'Change Email' }} />
            <AppStack.Screen name="ChangePassword" component={ChangePasswordScreen} options={{ title: 'Change Password' }} />
            <AppStack.Screen name="AccountSecurity" component={AccountSecurityScreen} options={{ title: 'Account Security' }} />
            <AppStack.Screen name="AccountPreferences" component={AccountPreferencesScreen} options={{ title: 'Account Preferences' }} />
            <AppStack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete Account' }} />
            <AppStack.Screen name="ThemeSettings" component={ThemeSettingsScreen} options={{ title: 'Theme Settings' }} />
            <AppStack.Screen name="LanguageSettings" component={LanguageSettingsScreen} options={{ title: 'Language Preferences' }} />
            <AppStack.Screen name="HelpCentre" component={HelpCentreScreen} options={{ title: 'Help Centre' }} />
            <AppStack.Screen name="HelpArticleDetail" component={HelpArticleDetailScreen} options={{ title: 'Help Guide' }} />
            <AppStack.Screen name="Troubleshooting" component={TroubleshootingScreen} options={{ title: 'Guided Troubleshooting' }} />
            <AppStack.Screen name="MySupportTickets" component={MySupportTicketsScreen} options={{ title: 'My Support Tickets' }} />
            <AppStack.Screen name="CreateSupportTicket" component={CreateSupportTicketScreen} options={{ title: 'Submit Ticket' }} />
            <AppStack.Screen name="SupportTicketDetail" component={SupportTicketDetailScreen} options={{ title: 'Ticket Conversation' }} />
            <AppStack.Screen name="About" component={AboutScreen} options={{ title: 'About SMART SWITCH' }} />
            <AppStack.Screen name="LogoutConfirm" component={LogoutConfirmScreen} options={{ title: 'Log Out' }} />
          </AppStack.Navigator>
        ) : (
          <AuthStack.Navigator
            screenOptions={{
              headerStyle: { backgroundColor: palette.surface },
              headerTintColor: palette.textPrimary,
              contentStyle: { backgroundColor: palette.background },
            }}
          >
            <AuthStack.Screen name="Welcome" component={WelcomeScreen} options={{ headerShown: false }} />
            <AuthStack.Screen name="Login" component={LoginScreen} options={{ title: 'Sign In' }} />
            <AuthStack.Screen name="Register" component={RegisterScreen} options={{ title: 'Create Account' }} />
            <AuthStack.Screen name="EmailVerification" component={EmailVerificationScreen} options={{ title: 'Verify Email' }} />
            <AuthStack.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={{ title: 'Forgot Password' }} />
            <AuthStack.Screen name="ResetPassword" component={ResetPasswordScreen} options={{ title: 'Reset Password' }} />
          </AuthStack.Navigator>
        )}
      </NavigationContainer>
    </>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <MobileAppProvider>
        <RootNavigator />
      </MobileAppProvider>
    </SafeAreaProvider>
  );
}
