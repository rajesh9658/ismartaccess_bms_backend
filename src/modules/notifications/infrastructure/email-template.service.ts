import { SendEmailInput } from '../notification.dto';
import { env } from '../../../config/env';
import logger from '../../../common/utils/logger';

export interface EmailTemplate {
  subject: string | ((data: any) => string);
  html: (data: any) => string;
  text: (data: any) => string;
}

export class EmailTemplateService {
  private templates: Map<string, EmailTemplate>;

  constructor() {
    this.templates = this.initializeTemplates();
  }

  private initializeTemplates(): Map<string, EmailTemplate> {
    const templates = new Map<string, EmailTemplate>();

    // ============================================================
    // 1. Password Reset Template
    // ============================================================
    templates.set('PASSWORD_RESET', {
      subject: 'Reset Your Password',
      html: (data) => `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #06b6d4, #0891b2); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
            .content { background: #ffffff; padding: 30px; border: 1px solid #e2e8f0; border-radius: 0 0 8px 8px; }
            .button { display: inline-block; background: #06b6d4; color: white; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: 600; margin: 20px 0; }
            .footer { text-align: center; color: #718096; font-size: 12px; margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 20px; }
            .code { font-size: 32px; font-weight: 700; color: #06b6d4; letter-spacing: 4px; text-align: center; padding: 20px; background: #f7fafc; border-radius: 8px; margin: 20px 0; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1 style="margin: 0; font-size: 24px;">🔐 Reset Your Password</h1>
          </div>
          <div class="content">
            <p>Hello ${data.name || 'User'},</p>
            <p>We received a request to reset your password for your BMS account. Click the button below to set a new password:</p>
            <div style="text-align: center;">
              <a href="${data.resetUrl}" class="button">Reset Password</a>
            </div>
            <p style="font-size: 14px; color: #718096;">Or copy and paste this link into your browser:</p>
            <p style="font-size: 12px; word-break: break-all; background: #f7fafc; padding: 10px; border-radius: 4px;">${data.resetUrl}</p>
            <p style="font-size: 14px; color: #718096;">This link will expire in <strong>${data.expiresIn || '1 hour'}</strong>.</p>
            ${data.resetCode ? `<div class="code">${data.resetCode}</div>` : ''}
            <p>If you didn't request this, please ignore this email or contact support.</p>
            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;">
            <p style="font-size: 12px; color: #718096;">This is an automated message from ${data.companyName || 'BMS Platform'}.</p>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} ${data.companyName || 'BMS Platform'}. All rights reserved.</p>
          </div>
        </body>
        </html>
      `,
      text: (data) => `
        Reset Your Password
        
        Hello ${data.name || 'User'},
        
        We received a request to reset your password for your BMS account.
        
        Click the link below to set a new password:
        ${data.resetUrl}
        
        This link will expire in ${data.expiresIn || '1 hour'}.
        
        If you didn't request this, please ignore this email.
      `,
    });

    // ============================================================
    // 2. User Invitation Template
    // ============================================================
    templates.set('USER_INVITATION', {
      subject: 'You\'ve Been Invited to BMS Platform',
      html: (data) => `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #06b6d4, #0891b2); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
            .content { background: #ffffff; padding: 30px; border: 1px solid #e2e8f0; border-radius: 0 0 8px 8px; }
            .button { display: inline-block; background: #06b6d4; color: white; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: 600; margin: 20px 0; }
            .footer { text-align: center; color: #718096; font-size: 12px; margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 20px; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1 style="margin: 0; font-size: 24px;">🎉 You're Invited!</h1>
          </div>
          <div class="content">
            <p>Hello ${data.name || 'User'},</p>
            <p>You have been invited to join <strong>${data.organizationName || 'BMS Platform'}</strong> by ${data.invitedBy || 'an administrator'}.</p>
            <p><strong>Role:</strong> ${data.role || 'Viewer'}</p>
            ${data.message ? `<p><strong>Message from ${data.invitedBy}:</strong> ${data.message}</p>` : ''}
            <div style="text-align: center;">
              <a href="${data.acceptUrl}" class="button">Accept Invitation</a>
            </div>
            <p style="font-size: 14px; color: #718096;">This invitation will expire in <strong>${data.expiresIn || '7 days'}</strong>.</p>
            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;">
            <p style="font-size: 12px; color: #718096;">If you don't want to join, you can ignore this email.</p>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} ${data.companyName || 'BMS Platform'}. All rights reserved.</p>
          </div>
        </body>
        </html>
      `,
      text: (data) => `
        You're Invited!
        
        Hello ${data.name || 'User'},
        
        You have been invited to join ${data.organizationName || 'BMS Platform'} by ${data.invitedBy || 'an administrator'}.
        
        Role: ${data.role || 'Viewer'}
        
        Accept your invitation here:
        ${data.acceptUrl}
        
        This invitation will expire in ${data.expiresIn || '7 days'}.
      `,
    });

    // ============================================================
    // 3. Alarm Triggered Template
    // ============================================================
    templates.set('ALARM_TRIGGERED', {
      subject: `🚨 Alarm: ${(data: any) => data.deviceName || 'Device'} - ${(data: any) => data.alarmState || 'ALARM'}`,
      html: (data) => `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: ${data.severity === 'CRITICAL' ? '#dc3545' : '#eab308'}; color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
            .content { background: #ffffff; padding: 30px; border: 1px solid #e2e8f0; border-radius: 0 0 8px 8px; }
            .alarm-detail { background: #f7fafc; padding: 15px; border-radius: 6px; margin: 15px 0; border-left: 4px solid ${data.severity === 'CRITICAL' ? '#dc3545' : '#eab308'}; }
            .footer { text-align: center; color: #718096; font-size: 12px; margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 20px; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1 style="margin: 0; font-size: 24px;">🚨 Alarm Triggered</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">${data.severity || 'ALARM'}</p>
          </div>
          <div class="content">
            <div class="alarm-detail">
              <p><strong>Device:</strong> ${data.deviceName || 'Unknown'}</p>
              <p><strong>Location:</strong> ${data.location || 'Unknown'}</p>
              <p><strong>Field:</strong> ${data.fieldKey || 'Unknown'}</p>
              <p><strong>Value:</strong> ${data.value || 'N/A'}</p>
              <p><strong>Threshold:</strong> ${data.threshold || 'N/A'}</p>
              <p><strong>Status:</strong> ${data.alarmState || 'ALARM'}</p>
              <p><strong>Time:</strong> ${new Date(data.timestamp || Date.now()).toLocaleString()}</p>
            </div>
            ${data.description ? `<p>${data.description}</p>` : ''}
            <div style="text-align: center; margin-top: 20px;">
              <a href="${data.deviceUrl}" style="color: #06b6d4; text-decoration: none;">View Device →</a>
            </div>
          </div>
          <div class="footer">
            <p>This is an automated alarm notification from BMS Platform.</p>
          </div>
        </body>
        </html>
      `,
      text: (data) => `
        🚨 Alarm Triggered
        
        Device: ${data.deviceName || 'Unknown'}
        Location: ${data.location || 'Unknown'}
        Field: ${data.fieldKey || 'Unknown'}
        Value: ${data.value || 'N/A'}
        Threshold: ${data.threshold || 'N/A'}
        Status: ${data.alarmState || 'ALARM'}
        Time: ${new Date(data.timestamp || Date.now()).toLocaleString()}
      `,
    });

    // ============================================================
    // 4. Report Ready Template
    // ============================================================
    templates.set('REPORT_READY', {
      subject: `📊 Report Ready: ${(data: any) => data.reportTitle || 'Report'}`,
      html: (data) => `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #06b6d4, #0891b2); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
            .content { background: #ffffff; padding: 30px; border: 1px solid #e2e8f0; border-radius: 0 0 8px 8px; }
            .button { display: inline-block; background: #06b6d4; color: white; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: 600; margin: 20px 0; }
            .footer { text-align: center; color: #718096; font-size: 12px; margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 20px; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1 style="margin: 0; font-size: 24px;">📊 Report Ready</h1>
          </div>
          <div class="content">
            <p>Hello ${data.name || 'User'},</p>
            <p>Your report <strong>"${data.reportTitle || 'Report'}"</strong> is ready for download.</p>
            <div style="background: #f7fafc; padding: 15px; border-radius: 6px; margin: 15px 0;">
              <p><strong>Type:</strong> ${data.reportType || 'Standard'}</p>
              <p><strong>Period:</strong> ${data.period || 'N/A'}</p>
              <p><strong>Generated:</strong> ${new Date(data.generatedAt || Date.now()).toLocaleString()}</p>
            </div>
            <div style="text-align: center;">
              <a href="${data.downloadUrl}" class="button">📥 Download Report</a>
            </div>
            <p style="font-size: 14px; color: #718096;">This report will be available for <strong>${data.expiresIn || '30 days'}</strong>.</p>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} ${data.companyName || 'BMS Platform'}. All rights reserved.</p>
          </div>
        </body>
        </html>
      `,
      text: (data) => `
        📊 Report Ready
        
        Hello ${data.name || 'User'},
        
        Your report "${data.reportTitle || 'Report'}" is ready for download.
        
        Type: ${data.reportType || 'Standard'}
        Period: ${data.period || 'N/A'}
        Generated: ${new Date(data.generatedAt || Date.now()).toLocaleString()}
        
        Download: ${data.downloadUrl}
      `,
    });

    // ============================================================
    // 5. Ticket Created Template
    // ============================================================
    templates.set('TICKET_CREATED', {
      subject: `🎫 New Ticket: ${(data: any) => data.ticketTitle || 'Ticket'}`,
      html: (data) => `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #8b5cf6, #6d28d9); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
            .content { background: #ffffff; padding: 30px; border: 1px solid #e2e8f0; border-radius: 0 0 8px 8px; }
            .ticket-detail { background: #f7fafc; padding: 15px; border-radius: 6px; margin: 15px 0; }
            .footer { text-align: center; color: #718096; font-size: 12px; margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 20px; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1 style="margin: 0; font-size: 24px;">🎫 New Ticket Created</h1>
          </div>
          <div class="content">
            <p>Hello ${data.name || 'User'},</p>
            <p>A new ticket has been created${data.assignedTo ? ` and assigned to you` : ''}.</p>
            <div class="ticket-detail">
              <p><strong>Ticket ID:</strong> #${data.ticketId || 'N/A'}</p>
              <p><strong>Title:</strong> ${data.ticketTitle || 'N/A'}</p>
              <p><strong>Priority:</strong> ${data.priority || 'Medium'}</p>
              <p><strong>Status:</strong> ${data.status || 'Open'}</p>
              ${data.deviceName ? `<p><strong>Device:</strong> ${data.deviceName}</p>` : ''}
              <p><strong>Reported by:</strong> ${data.reportedBy || 'Unknown'}</p>
            </div>
            <p><strong>Description:</strong></p>
            <p style="background: #f7fafc; padding: 10px; border-radius: 4px;">${data.description || 'No description provided.'}</p>
            <div style="text-align: center; margin-top: 20px;">
              <a href="${data.ticketUrl}" style="color: #06b6d4; text-decoration: none;">View Ticket →</a>
            </div>
          </div>
          <div class="footer">
            <p>This is an automated notification from BMS Platform.</p>
          </div>
        </body>
        </html>
      `,
      text: (data) => `
        🎫 New Ticket Created
        
        Ticket ID: #${data.ticketId || 'N/A'}
        Title: ${data.ticketTitle || 'N/A'}
        Priority: ${data.priority || 'Medium'}
        Status: ${data.status || 'Open'}
        ${data.deviceName ? `Device: ${data.deviceName}` : ''}
        Reported by: ${data.reportedBy || 'Unknown'}
        
        Description:
        ${data.description || 'No description provided.'}
      `,
    });

    // ============================================================
    // 6. Ticket Resolved Template
    // ============================================================
    templates.set('TICKET_RESOLVED', {
      subject: `✅ Ticket Resolved: ${(data: any) => data.ticketTitle || 'Ticket'}`,
      html: (data) => `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #22c55e, #16a34a); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
            .content { background: #ffffff; padding: 30px; border: 1px solid #e2e8f0; border-radius: 0 0 8px 8px; }
            .footer { text-align: center; color: #718096; font-size: 12px; margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 20px; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1 style="margin: 0; font-size: 24px;">✅ Ticket Resolved</h1>
          </div>
          <div class="content">
            <p>Hello ${data.name || 'User'},</p>
            <p>Ticket <strong>#${data.ticketId || 'N/A'}</strong> has been resolved.</p>
            <div style="background: #f7fafc; padding: 15px; border-radius: 6px; margin: 15px 0;">
              <p><strong>Title:</strong> ${data.ticketTitle || 'N/A'}</p>
              <p><strong>Resolved by:</strong> ${data.resolvedBy || 'Unknown'}</p>
              <p><strong>Resolved at:</strong> ${new Date(data.resolvedAt || Date.now()).toLocaleString()}</p>
              ${data.resolutionNote ? `<p><strong>Resolution Note:</strong> ${data.resolutionNote}</p>` : ''}
            </div>
            ${data.satisfactionUrl ? `
              <div style="text-align: center; margin: 20px 0;">
                <p>How satisfied are you with the resolution?</p>
                <a href="${data.satisfactionUrl}" style="display: inline-block; padding: 8px 20px; margin: 0 5px; background: #f7fafc; border: 1px solid #e2e8f0; border-radius: 4px; text-decoration: none; color: #333;">😊 Satisfied</a>
                <a href="${data.satisfactionUrl}" style="display: inline-block; padding: 8px 20px; margin: 0 5px; background: #f7fafc; border: 1px solid #e2e8f0; border-radius: 4px; text-decoration: none; color: #333;">😐 Neutral</a>
                <a href="${data.satisfactionUrl}" style="display: inline-block; padding: 8px 20px; margin: 0 5px; background: #f7fafc; border: 1px solid #e2e8f0; border-radius: 4px; text-decoration: none; color: #333;">😞 Not Satisfied</a>
              </div>
            ` : ''}
          </div>
          <div class="footer">
            <p>This is an automated notification from BMS Platform.</p>
          </div>
        </body>
        </html>
      `,
      text: (data) => `
        ✅ Ticket Resolved
        
        Ticket #${data.ticketId || 'N/A'}
        Title: ${data.ticketTitle || 'N/A'}
        Resolved by: ${data.resolvedBy || 'Unknown'}
        Resolved at: ${new Date(data.resolvedAt || Date.now()).toLocaleString()}
        ${data.resolutionNote ? `Resolution Note: ${data.resolutionNote}` : ''}
      `,
    });

    return templates;
  }

  /**
   * Get template by name
   */
  getTemplate(name: string): EmailTemplate | undefined {
    return this.templates.get(name);
  }

  /**
   * Render email template
   */
  render(name: string, data: any): SendEmailInput | null {
    const template = this.getTemplate(name);
    if (!template) {
      logger.error('Template not found', { name });
      return null;
    }

    // Determine recipient name
    const to = data.email || data.to;
    const nameValue = data.name || data.userName || 'User';

    return {
      to,
      subject: typeof template.subject === 'function' 
        ? template.subject(data) 
        : template.subject,
      template: name as any,
      data: {
        ...data,
        name: nameValue,
        companyName: data.companyName || env.COMPANY_NAME || 'BMS Platform',
      },
    };
  }
}