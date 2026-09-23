import { emailService } from '../infrastructure/email.service';
import { SendNotificationInput, NotificationType, NotificationChannel } from '../notification.dto';
import { UserRepository } from '../../user/user.repository';
import logger from '../../../common/utils/logger';

const userRepository = new UserRepository();

export class NotificationService {
  /**
   * Send notification via appropriate channel
   */
  async sendNotification(input: SendNotificationInput): Promise<{ success: boolean; error?: string }> {
    try {
      // Get user if userId provided
      let userEmail = input.email;
      let userName = 'User';

      if (input.userId) {
        const user = await userRepository.findById(input.userId);
        if (user) {
          userEmail = userEmail || user.email;
          userName = user.name || 'User';
        }
      }

      if (!userEmail) {
        return { success: false, error: 'No recipient email found' };
      }

      // Route to appropriate channel
      switch (input.channel) {
        case NotificationChannel.EMAIL:
          return await this.sendEmail(userEmail, userName, input);
        
        case NotificationChannel.IN_APP:
          return await this.sendInApp(input.userId!, input);
        
        case NotificationChannel.SMS:
          return await this.sendSMS(userEmail, input);
        
        case NotificationChannel.WEBHOOK:
          return await this.sendWebhook(input);
        
        default:
          return { success: false, error: 'Unsupported channel' };
      }
    } catch (error) {
      logger.error('Failed to send notification', { error, input });
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Notification failed',
      };
    }
  }

  /**
   * Send email notification
   */
  private async sendEmail(
    email: string,
    name: string,
    input: SendNotificationInput
  ): Promise<{ success: boolean; error?: string }> {
    // Map notification type to email template
    const templateMap: Record<NotificationType, string> = {
      [NotificationType.PASSWORD_RESET]: 'PASSWORD_RESET',
      [NotificationType.USER_INVITATION]: 'USER_INVITATION',
      [NotificationType.ACCOUNT_VERIFICATION]: 'ACCOUNT_VERIFICATION',
      [NotificationType.ALARM_TRIGGERED]: 'ALARM_TRIGGERED',
      [NotificationType.REPORT_READY]: 'REPORT_READY',
      [NotificationType.TICKET_CREATED]: 'TICKET_CREATED',
      [NotificationType.TICKET_RESOLVED]: 'TICKET_RESOLVED',
      [NotificationType.SYSTEM_ALERT]: 'PASSWORD_RESET',
    };

    const templateName = templateMap[input.type] || 'PASSWORD_RESET';

    const result = await emailService.sendEmail({
      to: email,
      template: templateName as any,
      data: {
        ...input.data,
        name,
        subject: input.subject,
        message: input.message,
      },
    });

    return result;
  }

  /**
   * Send in-app notification
   */
  private async sendInApp(userId: string, input: SendNotificationInput): Promise<{ success: boolean; error?: string }> {
    logger.info('In-app notification created', { userId, subject: input.subject, type: input.type });
    return { success: true };
  }

  /**
   * Send SMS notification (placeholder)
   */
  private async sendSMS(phone: string, input: SendNotificationInput): Promise<{ success: boolean; error?: string }> {
    // TODO: Implement SMS service (Twilio, etc.)
    logger.info('SMS notification would be sent', { phone, subject: input.subject });
    return { success: true, error: 'SMS not implemented yet' };
  }

  /**
   * Send webhook notification (placeholder)
   */
  private async sendWebhook(input: SendNotificationInput): Promise<{ success: boolean; error?: string }> {
    // TODO: Implement webhook service
    logger.info('Webhook notification would be sent', { input });
    return { success: true, error: 'Webhook not implemented yet' };
  }

  /**
   * Send password reset notification
   */
  async sendPasswordReset(email: string, name: string, resetUrl: string, resetCode?: string): Promise<void> {
    await emailService.sendPasswordReset(email, name, resetUrl, resetCode);
  }

  /**
   * Send user invitation
   */
  async sendInvitation(
    email: string,
    name: string,
    acceptUrl: string,
    invitedBy: string,
    role: string,
    message?: string
  ): Promise<void> {
    await emailService.sendInvitation(email, name, acceptUrl, invitedBy, role, message);
  }

  /**
   * Send alarm notification
   */
  async sendAlarm(
    email: string,
    name: string,
    deviceName: string,
    alarmState: string,
    severity: string,
    fieldKey: string,
    value: any,
    location?: string,
    description?: string
  ): Promise<void> {
    await emailService.sendAlarmNotification(
      email,
      name,
      deviceName,
      alarmState,
      severity,
      fieldKey,
      value,
      location,
      description
    );
  }

  /**
   * Send report ready notification
   */
  async sendReportReady(
    email: string,
    name: string,
    reportTitle: string,
    reportType: string,
    downloadUrl: string,
    period?: string
  ): Promise<void> {
    await emailService.sendReportReady(email, name, reportTitle, reportType, downloadUrl, period);
  }

  /**
   * Send ticket notification
   */
  async sendTicket(
    email: string,
    name: string,
    ticketId: string,
    ticketTitle: string,
    priority: string,
    status: string,
    description: string,
    reportedBy: string,
    assignedTo?: string,
    deviceName?: string
  ): Promise<void> {
    await emailService.sendTicketNotification(
      email,
      name,
      ticketId,
      ticketTitle,
      priority,
      status,
      description,
      reportedBy,
      assignedTo,
      deviceName
    );
  }

  /**
   * Send ticket resolved notification
   */
  async sendTicketResolved(
    email: string,
    name: string,
    ticketId: string,
    ticketTitle: string,
    resolvedBy: string,
    resolutionNote?: string
  ): Promise<void> {
    await emailService.sendTicketResolved(
      email,
      name,
      ticketId,
      ticketTitle,
      resolvedBy,
      resolutionNote
    );
  }
}

// Singleton instance
export const notificationService = new NotificationService();