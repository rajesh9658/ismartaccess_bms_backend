import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { env } from '../../config/env';
import logger from '../../common/utils/logger';

/**
 * PDF Generator for Reports
 * Uses PDFKit to generate professional PDF reports
 */

interface ReportData {
  meta: {
    title: string;
    period: { from: string; to: string };
    scope: string;
    generatedAt: string;
    deviceCount: number;
    siteName: string;
  };
  devices: Array<{
    id: number;
    name: string;
    category: string;
    fields: Array<{
      fieldKey: string;
      displayName: string;
      unit: string | null;
      summary: {
        avg: number | null;
        min: number | null;
        max: number | null;
        alarmCount: number;
      };
      snapshots: Array<{
        windowStart: string;
        avgValue: number | null;
        minValue: number | null;
        maxValue: number | null;
        alarmState: string;
      }>;
    }>;
  }>;
  energySummary?: {
    grandTotalKwh: number;
    byGroup: Array<{
      groupName: string;
      totalKwh: number;
      devices: Array<{ name: string; totalKwh: number }>;
    }>;
  };
  dgSummary?: {
    totalRuntimeHours: number;
    totalCost: number;
    sessions: Array<{
      startedAt: string;
      stoppedAt: string;
      runtimeMinutes: number;
      generatedUnits: number;
      totalCost: number;
    }>;
  };
}

/**
 * Generate PDF report from JSON data
 * @param reportId - Report ID for filename
 * @param reportData - JSON data to render
 * @returns PDF file path
 */
export async function generatePDF(reportId: string, reportData: ReportData): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      // Ensure output directory exists
      const outputDir = env.REPORT_OUTPUT_DIR;
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }
      
      const filePath = path.join(outputDir, `${reportId}.pdf`);
      const doc = new PDFDocument({ margin: 50, size: 'A4' });
      const writeStream = fs.createWriteStream(filePath);
      
      doc.pipe(writeStream);
      
      // Helper functions
      const addHeader = () => {
        doc.fontSize(20)
           .font('Helvetica-Bold')
           .text(reportData.meta.title, { align: 'center' });
        doc.moveDown(0.5);
        doc.fontSize(10)
           .font('Helvetica')
           .text(`Site: ${reportData.meta.siteName}`, { align: 'center' });
        doc.text(`Generated: ${new Date(reportData.meta.generatedAt).toLocaleString()}`, { align: 'center' });
        doc.text(`Period: ${new Date(reportData.meta.period.from).toLocaleDateString()} - ${new Date(reportData.meta.period.to).toLocaleDateString()}`, { align: 'center' });
        doc.moveDown();
      };
      
      const addSectionTitle = (title: string) => {
        doc.moveDown();
        doc.fontSize(14)
           .font('Helvetica-Bold')
           .fillColor('#333')
           .text(title);
        doc.moveDown(0.5);
        doc.strokeColor('#ccc').lineWidth(1).moveTo(50, doc.y).lineTo(550, doc.y).stroke();
        doc.moveDown();
      };
      
      const addDeviceTable = (device: any) => {
        doc.fontSize(12)
           .font('Helvetica-Bold')
           .text(`${device.name} (${device.category})`);
        doc.moveDown(0.3);
        
        // Field summary table
        const tableHeaders = ['Field', 'Avg', 'Min', 'Max', 'Alarms'];
        const tableRows = device.fields.map((field: any) => [
          `${field.displayName}${field.unit ? ` (${field.unit})` : ''}`,
          field.summary.avg?.toFixed(2) || '-',
          field.summary.min?.toFixed(2) || '-',
          field.summary.max?.toFixed(2) || '-',
          field.summary.alarmCount.toString(),
        ]);
        
        // Draw table
        let startY = doc.y;
        const colWidths = [150, 60, 60, 60, 60];
        
        // Headers
        doc.font('Helvetica-Bold').fontSize(9);
        let x = 50;
        tableHeaders.forEach((header, i) => {
          doc.text(header, x, startY, { width: colWidths[i], align: 'left' });
          x += colWidths[i];
        });
        
        doc.moveDown();
        let currentY = doc.y;
        doc.font('Helvetica').fontSize(9);
        
        tableRows.forEach((row: string[]) => {
          let rowX = 50;
          row.forEach((cell: string, i: number) => {
            doc.text(cell, rowX, currentY, { width: colWidths[i], align: 'left' });
            rowX += colWidths[i];
          });
          currentY = doc.y;
          doc.moveDown();
        });
        
        doc.moveDown();
      };
      
      const addEnergySummary = () => {
        if (!reportData.energySummary || reportData.energySummary.grandTotalKwh === 0) return;
        
        addSectionTitle('Energy Summary');
        
        doc.fontSize(12)
           .font('Helvetica-Bold')
           .text(`Grand Total: ${reportData.energySummary.grandTotalKwh.toFixed(2)} kWh`);
        doc.moveDown(0.5);
        
        // Energy groups
        for (const group of reportData.energySummary.byGroup) {
          doc.fontSize(11)
             .font('Helvetica-Bold')
             .text(group.groupName);
          doc.fontSize(9)
             .font('Helvetica')
             .text(`Total: ${group.totalKwh.toFixed(2)} kWh`);
          
          for (const device of group.devices) {
            doc.text(`  • ${device.name}: ${device.totalKwh.toFixed(2)} kWh`);
          }
          doc.moveDown(0.5);
        }
      };
      
      const addDGSummary = () => {
        if (!reportData.dgSummary || reportData.dgSummary.totalRuntimeHours === 0) return;
        
        addSectionTitle('DG Summary');
        
        doc.fontSize(11)
           .font('Helvetica-Bold')
           .text(`Total Runtime: ${reportData.dgSummary.totalRuntimeHours.toFixed(1)} hours`);
        doc.text(`Total Cost: ₹${reportData.dgSummary.totalCost.toFixed(2)}`);
        doc.moveDown();
        
        // DG sessions table
        const tableHeaders = ['Started', 'Stopped', 'Runtime (min)', 'Generated (kWh)', 'Cost (₹)'];
        const tableRows = reportData.dgSummary.sessions.map(session => [
          new Date(session.startedAt).toLocaleDateString(),
          new Date(session.stoppedAt).toLocaleDateString(),
          session.runtimeMinutes.toString(),
          session.generatedUnits.toFixed(1),
          session.totalCost.toFixed(2),
        ]);
        
        let startY = doc.y;
        const colWidths = [80, 80, 80, 80, 80];
        
        doc.font('Helvetica-Bold').fontSize(9);
        let x = 50;
        tableHeaders.forEach((header, i) => {
          doc.text(header, x, startY, { width: colWidths[i], align: 'left' });
          x += colWidths[i];
        });
        
        doc.moveDown();
        let currentY = doc.y;
        doc.font('Helvetica').fontSize(9);
        
        tableRows.forEach((row: string[]) => {
          let rowX = 50;
          row.forEach((cell: string, i: number) => {
            doc.text(cell, rowX, currentY, { width: colWidths[i], align: 'left' });
            rowX += colWidths[i];
          });
          currentY = doc.y;
          doc.moveDown();
        });
      };
      
      // Generate PDF
      addHeader();
      
      addSectionTitle(`Devices (${reportData.meta.deviceCount})`);
      
      for (const device of reportData.devices) {
        addDeviceTable(device);
        if (doc.y > 700) {
          doc.addPage();
        }
      }
      
      addEnergySummary();
      addDGSummary();
      
      // Footer
      const pageCount = doc.bufferedPageRange().count;
      for (let i = 0; i < pageCount; i++) {
        doc.switchToPage(i);
        doc.fontSize(8)
           .fillColor('#999')
           .text(
             `Generated by BMS - Page ${i + 1} of ${pageCount}`,
             50,
             doc.page.height - 50,
             { align: 'center' }
           );
      }
      
      doc.end();
      
      writeStream.on('finish', () => {
        logger.info(`PDF generated: ${filePath}`);
        resolve(filePath);
      });
      
      writeStream.on('error', (error) => {
        reject(error);
      });
      
    } catch (error) {
      logger.error('PDF generation failed', { error });
      reject(error);
    }
  });
}