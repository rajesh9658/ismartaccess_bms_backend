import { Request, Response } from 'express';
import { ReportService } from './report.service';
import { createReportSchema, reportQuerySchema } from './report.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';

import { accessScopeResolver } from '../rbac/access-scope-resolver';

const reportService = new ReportService();

/**
 * Report Controller - HTTP request handlers
 */
export class ReportController {
  /**
   * POST /api/v1/sites/:siteId/reports
   * Create a new report (async generation)
   */
  static create = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = createReportSchema.parse(req.body);
    const result = await reportService.createReport(siteId, validated, req.user?.id);
    sendSuccess(res, result);
  });

  /**
   * GET /api/v1/sites/:siteId/reports
   * Get all reports with pagination
   */
  static getAll = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    const { reportType, status, from, to } = reportQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;

    const user = (req as any).user;
    let permittedDeviceIds: number[] | undefined = undefined;
    if (user?.id && user.role !== 'SUPER_ADMIN' && !user.isRootUser) {
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.deviceIds !== null) {
        permittedDeviceIds = scope.deviceIds;
      }
    }
    
    const { data, total } = await reportService.getReports(
      siteId,
      page,
      pageSize,
      {
        reportType,
        status,
        from: fromDate,
        to: toDate,
      },
      permittedDeviceIds
    );
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/reports/:reportId
   * Get report by ID
   */
  static getOne = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const reportId = Number(req.params.reportId);
    const report = await reportService.getReportById(siteId, reportId);
    sendSuccess(res, report);
  });

  /**
   * GET /api/v1/sites/:siteId/reports/:reportId/download
   * Download PDF report
   */
  static download = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const reportId = Number(req.params.reportId);
    const { title, pdf } = await reportService.downloadPDF(siteId, reportId);
    const safeFilename = title.replace(/["\r\n]/g, '_');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}.pdf"`);
    res.send(pdf);
  });

  /**
   * DELETE /api/v1/sites/:siteId/reports/:reportId
   * Delete report
   */
  static delete = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const reportId = Number(req.params.reportId);
    await reportService.deleteReport(siteId, reportId);
    sendSuccess(res, { message: 'Report deleted successfully' });
  });
}