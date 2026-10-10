import { Request, Response } from 'express';
import { ReportService } from '../../services/report.service';
import { reportQuerySchema } from '../../dto/reports.dto';
import { sendSuccess } from '../../common/utils/response';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { accessScopeResolver } from '../rbac/access-scope-resolver';
import { isSuperAdminUser } from '../../common/utils/api-client';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { DeviceCategory } from '../../generated/prisma/client';

import { SiteService } from '../site/site.service';

const reportService = new ReportService();
const siteService = new SiteService();

export class ReportsController {
  private static async resolveTargetDeviceId(
    req: AuthenticatedRequest,
    categories: DeviceCategory[],
    providedDeviceId?: number,
    querySiteId?: number
  ): Promise<number | null> {
    const user = req.user;
    if (!user) throw new ForbiddenError('Authentication required');

    // 1. If explicit deviceId provided: enforce authorization
    if (providedDeviceId) {
      if (!isSuperAdminUser(user)) {
        await accessScopeResolver.assertAccess(user, { type: 'device', id: providedDeviceId });
      }
      return providedDeviceId;
    }

    // 2. deviceId omitted: resolve according to user scope & permitted sites
    const isSuper = isSuperAdminUser(user);
    if (isSuper) {
      return reportService.resolveDeviceIdForCategories(categories, {
        siteIds: querySiteId ? [querySiteId] : undefined,
      });
    }

    const scope = await accessScopeResolver.resolve(user.id);

    // Device-restricted user: strictly limited to assigned deviceIds
    if (scope.deviceIds !== null) {
      if (scope.deviceIds.length === 0) return null;
      return reportService.resolveDeviceIdForCategories(categories, {
        deviceIds: scope.deviceIds,
        siteIds: querySiteId ? [querySiteId] : undefined,
      });
    }

    // Unrestricted / site-scoped user: filter by permitted sites / tenant / company
    let allowedSiteIds: number[] | null = scope.operationalSiteIds;
    if (allowedSiteIds === null && (user.tenantId || user.companyId)) {
      const accessibleSites = await siteService.getAccessibleSites(null, user);
      allowedSiteIds = accessibleSites.map((s: any) => s.id);
    }

    if (querySiteId) {
      if (allowedSiteIds !== null && !allowedSiteIds.includes(querySiteId)) {
        throw new ForbiddenError(`Access denied to site ${querySiteId}`, 'FORBIDDEN_SITE_ACCESS');
      }
      allowedSiteIds = [querySiteId];
    }

    return reportService.resolveDeviceIdForCategories(categories, {
      siteIds: allowedSiteIds ?? undefined,
    });
  }

  /**
   * GET /api/v1/reports/energy
   * Retrieve energy report metrics
   */
  static getEnergyReport = async (req: Request, res: Response): Promise<void> => {
    const { deviceId, siteId, startDate, endDate, interval, format } = reportQuerySchema.parse(req.query);
    const targetDeviceId = await ReportsController.resolveTargetDeviceId(
      req as AuthenticatedRequest,
      [DeviceCategory.ENERGY_METER, DeviceCategory.LT_PANEL],
      deviceId,
      siteId
    );

    if (!targetDeviceId) {
      sendSuccess(res, { startDate, endDate, interval, data: [] });
      return;
    }

    const report = await reportService.getEnergyReport(
      targetDeviceId,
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
    const { deviceId, siteId, startDate, endDate, interval, format, dgReportType } = reportQuerySchema.parse(req.query);
    const targetDeviceId = await ReportsController.resolveTargetDeviceId(
      req as AuthenticatedRequest,
      [DeviceCategory.GENERATOR],
      deviceId,
      siteId
    );

    if (!targetDeviceId) {
      sendSuccess(res, { startDate, endDate, interval, data: [] });
      return;
    }

    const report = await reportService.getDgReport(
      targetDeviceId,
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
    const { deviceId, siteId, startDate, endDate, interval, format } = reportQuerySchema.parse(req.query);
    const targetDeviceId = await ReportsController.resolveTargetDeviceId(
      req as AuthenticatedRequest,
      [DeviceCategory.SENSOR, DeviceCategory.AQI_SENSOR],
      deviceId,
      siteId
    );

    if (!targetDeviceId) {
      sendSuccess(res, { startDate, endDate, interval, data: [] });
      return;
    }

    const report = await reportService.getTemperatureHumidityReport(
      targetDeviceId,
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
