import { getEmailEventSpec } from '../domain/email-events.catalog.js';
import type { NotificationEventType } from '../domain/notification.enums.js';
import type { NotificationTemplateOutput } from '../domain/notification.types.js';

export const notificationTemplateService = {
  render(input: {
    eventType: NotificationEventType;
    deviceId?: string | null;
    deviceName?: string | null;
    customTitle?: string;
    customMessage?: string;
  }): NotificationTemplateOutput {
    const spec = getEmailEventSpec(input.eventType);
    const prefix = input.deviceName ? `[${input.deviceName}] ` : '';
    const deepLink = input.deviceId
      ? `smartswitch://app/${spec.screen.toLowerCase()}?deviceId=${input.deviceId}`
      : `smartswitch://app/${spec.screen.toLowerCase()}`;

    return {
      category: spec.category,
      severity: spec.severity,
      priority: spec.priority,
      mandatory: spec.mandatory,
      cooldownSeconds: spec.cooldownSeconds,
      templateId: spec.templateId,
      templateVersion: spec.templateVersion,
      title: input.customTitle ?? `${prefix}${spec.title}`,
      message: input.customMessage ?? spec.defaultSummary,
      deepLink,
    };
  },
};
