import type {
  NotificationDomainCategory,
  NotificationEventType,
  NotificationSeverity,
} from '../domain/notification.enums.js';
import type { NotificationTemplateOutput } from '../domain/notification.types.js';

interface TemplateSpec {
  category: NotificationDomainCategory;
  severity: NotificationSeverity;
  title: string;
  defaultMessage: string;
  screen: 'DeviceDetails' | 'ChargingControl' | 'Automation' | 'Faults' | 'Notifications';
}

const TEMPLATE_MAP: Record<NotificationEventType, TemplateSpec> = {
  charging_started: {
    category: 'CHARGING',
    severity: 'info',
    title: 'Charging Started',
    defaultMessage: 'Physical controller confirmed output power is ON.',
    screen: 'ChargingControl',
  },
  charging_stopped: {
    category: 'CHARGING',
    severity: 'info',
    title: 'Charging Stopped',
    defaultMessage: 'Physical controller confirmed output power is OFF.',
    screen: 'ChargingControl',
  },
  target_reached: {
    category: 'CHARGING',
    severity: 'info',
    title: 'Charging Target Reached',
    defaultMessage: 'Configured battery threshold reached; output power switched OFF.',
    screen: 'ChargingControl',
  },
  duration_expired: {
    category: 'CHARGING',
    severity: 'info',
    title: 'Charging Timer Completed',
    defaultMessage: 'Duration-based charging timer elapsed and output turned OFF.',
    screen: 'ChargingControl',
  },
  charging_interrupted: {
    category: 'CHARGING',
    severity: 'warning',
    title: 'Charging Interrupted',
    defaultMessage: 'Active charging session ended unexpectedly or lost telemetry.',
    screen: 'ChargingControl',
  },
  charging_command_failed: {
    category: 'CHARGING',
    severity: 'warning',
    title: 'Charging Command Failed',
    defaultMessage: 'Remote power command was rejected or expired before hardware confirmation.',
    screen: 'ChargingControl',
  },
  automation_enabled: {
    category: 'AUTOMATION',
    severity: 'info',
    title: 'Automation Enabled',
    defaultMessage: 'Smart charging automation rules are active.',
    screen: 'Automation',
  },
  automation_disabled: {
    category: 'AUTOMATION',
    severity: 'info',
    title: 'Automation Disabled',
    defaultMessage: 'Automatic charging rules have been paused.',
    screen: 'Automation',
  },
  threshold_updated: {
    category: 'AUTOMATION',
    severity: 'info',
    title: 'Charging Thresholds Updated',
    defaultMessage: 'Updated start/stop percentage thresholds saved.',
    screen: 'Automation',
  },
  schedule_started: {
    category: 'AUTOMATION',
    severity: 'info',
    title: 'Charging Schedule Started',
    defaultMessage: 'A configured charging schedule window is now active.',
    screen: 'Automation',
  },
  schedule_ended: {
    category: 'AUTOMATION',
    severity: 'info',
    title: 'Charging Schedule Ended',
    defaultMessage: 'Scheduled charging window has finished.',
    screen: 'Automation',
  },
  override_activated: {
    category: 'AUTOMATION',
    severity: 'info',
    title: 'Manual Override Activated',
    defaultMessage: 'Manual charging override temporarily supersedes automation rules.',
    screen: 'Automation',
  },
  override_expired: {
    category: 'AUTOMATION',
    severity: 'info',
    title: 'Manual Override Expired',
    defaultMessage: 'Manual override expired; automation rules resumed control.',
    screen: 'Automation',
  },
  automation_sync_failed: {
    category: 'AUTOMATION',
    severity: 'warning',
    title: 'Automation Sync Failed',
    defaultMessage: 'Controller has not yet acknowledged the latest automation version.',
    screen: 'Automation',
  },
  device_connected: {
    category: 'DEVICE',
    severity: 'info',
    title: 'Device Connected',
    defaultMessage: 'SMART SWITCH established an authenticated cloud session.',
    screen: 'DeviceDetails',
  },
  device_disconnected: {
    category: 'DEVICE',
    severity: 'warning',
    title: 'Device Disconnected',
    defaultMessage: 'SMART SWITCH closed its active cloud connection.',
    screen: 'DeviceDetails',
  },
  device_offline: {
    category: 'DEVICE',
    severity: 'warning',
    title: 'Device Offline',
    defaultMessage: 'Missed device heartbeats; controller is currently unreachable from cloud.',
    screen: 'DeviceDetails',
  },
  device_online: {
    category: 'DEVICE',
    severity: 'info',
    title: 'Device Online',
    defaultMessage: 'SMART SWITCH is online and responsive.',
    screen: 'DeviceDetails',
  },
  device_reconnected: {
    category: 'DEVICE',
    severity: 'info',
    title: 'Device Reconnected',
    defaultMessage: 'SMART SWITCH reconnected and synchronized state with the cloud.',
    screen: 'DeviceDetails',
  },
  firmware_updated: {
    category: 'DEVICE',
    severity: 'info',
    title: 'Firmware Version Updated',
    defaultMessage: 'Controller reported a new firmware revision.',
    screen: 'DeviceDetails',
  },
  config_synchronized: {
    category: 'DEVICE',
    severity: 'info',
    title: 'Configuration Synchronized',
    defaultMessage: 'Controller confirmed execution of latest automation rules.',
    screen: 'DeviceDetails',
  },
  pairing_success: {
    category: 'DEVICE',
    severity: 'info',
    title: 'Device Paired Successfully',
    defaultMessage: 'New SMART SWITCH claimed to your account.',
    screen: 'DeviceDetails',
  },
  pairing_failure: {
    category: 'DEVICE',
    severity: 'warning',
    title: 'Device Pairing Failed',
    defaultMessage: 'Device pairing could not be completed.',
    screen: 'Notifications',
  },
  overtemperature_warning: {
    category: 'SAFETY_FAULT',
    severity: 'critical',
    title: 'Overtemperature Warning',
    defaultMessage: 'Controller temperature exceeded safe operating threshold.',
    screen: 'Faults',
  },
  controller_fault: {
    category: 'SAFETY_FAULT',
    severity: 'critical',
    title: 'Controller Fault Detected',
    defaultMessage: 'Physical hardware controller reported a protective fault.',
    screen: 'Faults',
  },
  safety_lock_activated: {
    category: 'SAFETY_FAULT',
    severity: 'critical',
    title: 'Safety Lock Activated',
    defaultMessage: 'Hardware safety lock engaged; output remains disabled until cleared.',
    screen: 'Faults',
  },
  output_protection_disabled: {
    category: 'SAFETY_FAULT',
    severity: 'critical',
    title: 'Output Disabled By Protection',
    defaultMessage: 'Output switched OFF automatically due to hardware electrical protection.',
    screen: 'Faults',
  },
  unexpected_switch_state: {
    category: 'SAFETY_FAULT',
    severity: 'critical',
    title: 'Unexpected Switching State',
    defaultMessage: 'Hardware relay state diverged from last commanded/expected state.',
    screen: 'Faults',
  },
  device_recovery: {
    category: 'SAFETY_FAULT',
    severity: 'info',
    title: 'Device Fault Recovered',
    defaultMessage: 'Previously active hardware fault has cleared and device returned to normal state.',
    screen: 'Faults',
  },
  device_error: {
    category: 'SAFETY_FAULT',
    severity: 'critical',
    title: 'Device Error',
    defaultMessage: 'Controller reported an operational error.',
    screen: 'Faults',
  },
  security_alert: {
    category: 'SECURITY',
    severity: 'critical',
    title: 'Security Alert',
    defaultMessage: 'Unusual authentication or ownership event occurred on your account.',
    screen: 'Notifications',
  },
};

export const notificationTemplateService = {
  render(input: {
    eventType: NotificationEventType;
    deviceId?: string | null;
    deviceName?: string | null;
    customTitle?: string;
    customMessage?: string;
  }): NotificationTemplateOutput {
    const spec = TEMPLATE_MAP[input.eventType];
    const prefix = input.deviceName ? `[${input.deviceName}] ` : '';
    const deepLink = input.deviceId
      ? `smartswitch://app/${spec.screen.toLowerCase()}?deviceId=${input.deviceId}`
      : `smartswitch://app/${spec.screen.toLowerCase()}`;

    return {
      category: spec.category,
      severity: spec.severity,
      title: input.customTitle ?? `${prefix}${spec.title}`,
      message: input.customMessage ?? spec.defaultMessage,
      deepLink,
    };
  },
};
