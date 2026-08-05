import nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';
import { EmailTemplateService } from './email-template.service';
import { SendEmailInput, EmailConfig } from '../notification.dto';
import { env } from '../../../config/env';
import logger from '../../../common/utils/logger';

export class EmailService {
  private transporter: Transporter | null = null;
  private templateService: EmailTemplateService;
  private config: EmailConfig | null = null;

  constructor() {
    this.templateService = new EmailTemplateService();
    this.initialize();
  }

  private initialize(): void {
    try {
      const smtpUser = (env.SMTP_USER || '').replace(/^["']|["']$/g, '').trim();
      const smtpPass = (env.SMTP_PASS || '').replace(/^["']|["']$/g, '').trim();
      const smtpFrom = (env.SMTP_FROM || '').replace(/^["']|["']$/g, '').trim();

      // Load config from environment
      this.config = {
        host: env.SMTP_HOST || 'smtp.gmail.com',
        port: parseInt(env.SMTP_PORT || '587'),
        secure: env.SMTP_SECURE === 'true',
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
        from: (smtpFrom && smtpFrom.includes('<'))
          ? smtpFrom
          : `"${env.SMTP_FROM_NAME || 'iSmartAccess BMS'}" <${smtpFrom || smtpUser || 'noreply@bms-platform.com'}>`,
        replyTo: env.SMTP_REPLY_TO,
        tls: env.SMTP_TLS !== 'false',
      };

      if (!this.config.auth.user || !this.config.auth.pass) {
        logger.warn('SMTP credentials not configured. Email sending will be disabled.');
        return;
      }

      this.transporter = nodemailer.createTransport({
        host: this.config.host,
        port: this.config.port,
        secure: this.config.secure,
        auth: {
          user: this.config.auth.user,
          pass: this.config.auth.pass,
        },
        tls: this.config.tls ? {} : { rejectUnauthorized: false },
        connectionTimeout: 10000,
      });

      logger.info('SMTP configured successfully', {
        host: this.config.host,
        port: this.config.port,
      });
    } catch (error) {
      logger.error('Failed to initialize email service', { error });
    }
  }

  /**
   * Send an email
   */
  async sendEmail(input: SendEmailInput): Promise<{ success: boolean; messageId?: string; error?: string }> {
    if (!this.transporter) {
      logger.warn('Email service not initialized, skipping send');
      return { success: false, error: 'Email service not initialized' };
    }

    let html = input.html;
    let text = input.text;
    let subject = input.subject;

    // Render template if template name is provided
    if (input.template) {
      const template = this.templateService.getTemplate(input.template);
      const rendered = this.templateService.render(input.template, {
        ...input.data,
        email: input.to,
      });

      if (rendered && template) {
        subject = subject || rendered.subject;
        html = template.html(input.data || {});
        text = template.text(input.data || {});
      }
    }

    try {
      const recipients = Array.isArray(input.to) ? input.to : [input.to];
      const from = input.from || this.config?.from || 'noreply@bms-platform.com';

      const mailOptions = {
        from,
        to: recipients.join(', '),
        subject: subject || 'Notification',
        html,
        text,
        cc: input.cc?.join(', '),
        bcc: input.bcc?.join(', '),
        replyTo: input.replyTo || this.config?.replyTo,
      };

      const info = await this.transporter.sendMail(mailOptions);

      logger.info('Email sent successfully', {
        to: recipients,
        subject: input.subject,
        messageId: info.messageId,
      });

      return {
        success: true,
        messageId: info.messageId,
      };

    } catch (error) {
      logger.error('Failed to send email', {
        error: error instanceof Error ? error.message : String(error),
        to: input.to,
        subject: input.subject,
      });

      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to send email',
      };
    }
  }

  /**
   * Send password reset email
   */
  async sendPasswordReset(email: string, name: string, resetUrl: string, resetCode?: string): Promise<void> {
    await this.sendEmail({
      to: email,
      template: 'PASSWORD_RESET',
      data: {
        name,
        resetUrl,
        resetCode,
        expiresIn: '1 hour',
        companyName: env.COMPANY_NAME || 'BMS Platform',
      },
    });
  }

  /**
   * Send user invitation email
   */
  async sendInvitation(email: string, name: string, acceptUrl: string, invitedBy: string, role: string, message?: string): Promise<void> {
    await this.sendEmail({
      to: email,
      template: 'USER_INVITATION',
      data: {
        name,
        acceptUrl,
        invitedBy,
        role,
        message,
        expiresIn: '7 days',
        organizationName: env.COMPANY_NAME || 'BMS Platform',
      },
    });
  }

  /**
   * Send alarm notification
   */
  async sendAlarmNotification(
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
    await this.sendEmail({
      to: email,
      template: 'ALARM_TRIGGERED',
      data: {
        name,
        deviceName,
        alarmState,
        severity,
        fieldKey,
        value,
        location,
        description,
        deviceUrl: `${env.FRONTEND_URL}/devices`,
        companyName: env.COMPANY_NAME || 'BMS Platform',
      },
    });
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
    await this.sendEmail({
      to: email,
      template: 'REPORT_READY',
      data: {
        name,
        reportTitle,
        reportType,
        downloadUrl,
        period,
        expiresIn: '30 days',
        companyName: env.COMPANY_NAME || 'BMS Platform',
      },
    });
  }

  /**
   * Send ticket notification
   */
  async sendTicketNotification(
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
    await this.sendEmail({
      to: email,
      template: status === 'RESOLVED' ? 'TICKET_RESOLVED' : 'TICKET_CREATED',
      data: {
        name,
        ticketId,
        ticketTitle,
        priority,
        status,
        description,
        reportedBy,
        assignedTo,
        deviceName,
        ticketUrl: `${env.FRONTEND_URL}/tickets/${ticketId}`,
        companyName: env.COMPANY_NAME || 'BMS Platform',
      },
    });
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
    await this.sendEmail({
      to: email,
      template: 'TICKET_RESOLVED',
      data: {
        name,
        ticketId,
        ticketTitle,
        resolvedBy,
        resolvedAt: new Date().toISOString(),
        resolutionNote,
        ticketUrl: `${env.FRONTEND_URL}/tickets/${ticketId}`,
        satisfactionUrl: `${env.FRONTEND_URL}/tickets/${ticketId}/feedback`,
        companyName: env.COMPANY_NAME || 'BMS Platform',
      },
    });
  }

  /**
   * Test SMTP connection
   */
  async testConnection(): Promise<{ success: boolean; error?: string }> {
    if (!this.transporter) {
      return { success: false, error: 'SMTP not configured' };
    }

    try {
      await this.transporter.verify();
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Connection failed',
      };
    }
  }
}

// Singleton instance
export const emailService = new EmailService();