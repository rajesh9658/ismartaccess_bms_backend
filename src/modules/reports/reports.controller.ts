import { Request, Response } from 'express';
import { ReportService } from '../../services/report.service';
import { reportQuerySchema } from '../../dto/reports.dto';
import { sendSuccess } from '../../common/utils/response';

const reportService = new ReportService();

export class ReportsController {
  /**
   * GET /api/v1/reports/energy
   * Retrieve energy report metrics
   */
  static getEnergyReport = async (req: Request, res: Response): Promise<void> => {
    const { deviceId, startDate, endDate, interval, format } = reportQuerySchema.parse(req.query);

    const report = await reportService.getEnergyReport(
      deviceId,
      startDate,
      endDate,
      interval
    );

    if (format === 'csv' || format === 'excel' || format === 'xlsx') {
      const exportResult = await reportService.exportEnergyReport(report, format);
      res.setHeader('Content-Type', exportResult.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${exportResult.filename}"`);
      res.send(exportResult.data);
      return;
    }

    sendSuccess(res, report);
  };

  /**
   * GET /api/v1/reports/dg
   * Retrieve generator/DG report metrics
   */
  static getDgReport = async (req: Request, res: Response): Promise<void> => {
    const { deviceId, startDate, endDate, interval, format, dgReportType } = reportQuerySchema.parse(req.query);

    const report = await reportService.getDgReport(
      deviceId,
      startDate,
      endDate,
      interval
    );

    if (format === 'csv' || format === 'excel' || format === 'xlsx') {
      const exportResult = await reportService.exportDgReport(report, dgReportType, format);
      res.setHeader('Content-Type', exportResult.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${exportResult.filename}"`);
      res.send(exportResult.data);
      return;
    }

    sendSuccess(res, report);
  };

  /**
   * GET /api/v1/reports/temperature-humidity
   * Retrieve temperature and humidity report metrics
   */
  static getTemperatureHumidityReport = async (req: Request, res: Response): Promise<void> => {
    const { deviceId, startDate, endDate, interval, format } = reportQuerySchema.parse(req.query);

    const report = await reportService.getTemperatureHumidityReport(
      deviceId,
      startDate,
      endDate,
      interval
    );

    if (format === 'csv' || format === 'excel' || format === 'xlsx') {
      const exportResult = await reportService.exportTemperatureHumidityReport(report, format);
      res.setHeader('Content-Type', exportResult.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${exportResult.filename}"`);
      res.send(exportResult.data);
      return;
    }

    sendSuccess(res, report);
  };
}
