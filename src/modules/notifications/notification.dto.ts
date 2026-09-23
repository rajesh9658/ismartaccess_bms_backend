import { z } from 'zod';

export enum NotificationType {
  PASSWORD_RESET = 'PASSWORD_RESET',
  USER_INVITATION = 'USER_INVITATION',
  ACCOUNT_VERIFICATION = 'ACCOUNT_VERIFICATION',
  ALARM_TRIGGERED = 'ALARM_TRIGGERED',
  REPORT_READY = 'REPORT_READY',
  TICKET_CREATED = 'TICKET_CREATED',
  TICKET_RESOLVED = 'TICKET_RESOLVED',
  SYSTEM_ALERT = 'SYSTEM_ALERT',
}

export enum NotificationChannel {
  EMAIL = 'EMAIL',
  SMS = 'SMS',
  IN_APP = 'IN_APP',
  WEBHOOK = 'WEBHOOK',
}

export const emailConfigSchema = z.object({
  host: z.string().min(1, 'SMTP host is required'),
  port: z.number().int().positive().default(587),
  secure: z.boolean().default(false),
  auth: z.object({
    user: z.string().min(1, 'SMTP user is required'),
    pass: z.string().min(1, 'SMTP password is required'),
  }),
  from: z.string().email('From email is required'),
  replyTo: z.string().email().optional(),
  tls: z.boolean().default(true),
});

export const sendEmailSchema = z.object({
  to: z.union([z.string().email(), z.array(z.string().email())]),
  subject: z.string().optional(),
  html: z.string().optional(),
  text: z.string().optional(),
  from: z.string().optional(),
  template: z.enum([
    'PASSWORD_RESET',
    'USER_INVITATION',
    'ACCOUNT_VERIFICATION',
    'ALARM_TRIGGERED',
    'REPORT_READY',
    'TICKET_CREATED',
    'TICKET_RESOLVED',
  ]).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  cc: z.array(z.string().email()).optional(),
  bcc: z.array(z.string().email()).optional(),
  replyTo: z.string().email().optional(),
});

export const sendNotificationSchema = z.object({
  userId: z.string().optional(),
  email: z.string().email().optional(),
  type: z.nativeEnum(NotificationType),
  channel: z.nativeEnum(NotificationChannel).default(NotificationChannel.EMAIL),
  subject: z.string().min(1),
  message: z.string().min(1),
  data: z.record(z.string(), z.unknown()).optional(),
});

export type EmailConfig = z.infer<typeof emailConfigSchema>;
export type SendEmailInput = z.infer<typeof sendEmailSchema>;
export type SendNotificationInput = z.infer<typeof sendNotificationSchema>;