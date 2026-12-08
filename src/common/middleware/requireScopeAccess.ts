import { Request, Response, NextFunction } from 'express';
import { ForbiddenError, BadRequestError } from '../errors/HttpErrors';
import { isSuperAdminUser } from '../utils/api-client';
import { AuthenticatedRequest } from './authenticate';
import logger from '../utils/logger';
import { requestPathForLog } from '../utils/log-redaction';
import { accessScopeResolver } from '../../modules/rbac/access-scope-resolver';
import { userLocationMappingRepository } from '../../modules/location/user-location-mapping.repository';

/**
 * requireSiteAccess() — scope-aware site guard (Step 4).
 *
 * Checks active site ownership and operational grants. Read routes can opt in
 * to navigation grants for device- or asset-restricted users.
 *
 * Behaviour:
 *   - SuperAdmin passes unconditionally.
 *   - No siteId param → pass (global list endpoints filter in service layer).
 *   - Organization-wide access is limited to active sites in the caller's organization.
 *   - Restricted users need a site grant or an explicitly allowed navigation grant.
 */
export function requireSiteAccess(options?: {
  allowNavSite?: boolean;
  allowInactiveForConfigEngine?: boolean;
}) {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));

    if (isSuperAdminUser(user)) return next();

    const rawSiteId = req.params.siteId ?? (req.query.siteId as string) ?? req.body?.siteId;
    if (rawSiteId === undefined || rawSiteId === null || rawSiteId === '') return next();

    const siteId = Number(rawSiteId);
    if (!Number.isSafeInteger(siteId) || siteId <= 0) {
      return next(new BadRequestError(`Invalid siteId '${rawSiteId}'`, 'INVALID_SITE_ID'));
    }

    const authReq = req as AuthenticatedRequest;
    const isConfigEngineInactiveAllowed =
      Boolean(options?.allowInactiveForConfigEngine) &&
      (authReq.apiKey?.serviceIdentity === 'CONFIG_ENGINE' ||
        authReq.apiKey?.serviceIdentity === 'EVENT_ENGINE');

    try {
      if (isConfigEngineInactiveAllowed) {
        const apiKey = authReq.apiKey!;
        const hasKeySiteGrant = apiKey.allTenantSites || apiKey.siteIds.includes(siteId);
        if ((user.tenantId || user.companyId) && hasKeySiteGrant) {
          const site = await userLocationMappingRepository.getActiveSite(
            siteId,
            user.tenantId,
            user.companyId,
            { includeInactive: true }
          );
          if (site) {
            authReq.siteId = siteId;
            return next();
          }
        }
        return next(new ForbiddenError(`Access denied to site ${siteId}`, 'FORBIDDEN_SITE_ACCESS'));
      }

      const scope = await accessScopeResolver.resolve(user.id);

      const hasOperationalGrant = scope.operationalSiteIds === null || scope.operationalSiteIds.includes(siteId);
      const hasNavigationGrant = options?.allowNavSite &&
        (scope.deviceIds !== null || scope.assetIds !== null) &&
        scope.navSiteIds.includes(siteId);

      if ((user.tenantId || user.companyId) && (hasOperationalGrant || hasNavigationGrant)) {
        const site = await userLocationMappingRepository.getActiveSite(siteId, user.tenantId, user.companyId);
        if (site) {
          (req as AuthenticatedRequest).siteId = siteId;
          return next();
        }
      }

      logger.warn('Site access denied', {
        userId: user.id,
        siteId,
        path: requestPathForLog(req.originalUrl || req.url || '/'),
        options,
        navSiteIds: scope.navSiteIds,
        deviceIds: scope.deviceIds,
        operationalSiteIds: scope.operationalSiteIds,
      });
      return next(new ForbiddenError(`Access denied to site ${siteId}`, 'FORBIDDEN_SITE_ACCESS'));
    } catch (err) {
      return next(err);
    }
  };
  (guard as any).scopeGuard = 'site';
  return guard;
}

/**
 * requireZoneAccess() — scope-aware zone guard
 */
export function requireZoneAccess() {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));
    if (isSuperAdminUser(user)) return next();

    const rawZoneId = req.params.zoneId ?? (req.query.zoneId as string) ?? req.body?.zoneId;
    if (!rawZoneId) return next();
    const zoneId = String(rawZoneId);

    try {
      await accessScopeResolver.assertAccess(user, { type: 'zone', id: zoneId });
      return next();
    } catch (err) {
      return next(err);
    }
  };
  (guard as any).scopeGuard = 'zone';
  return guard;
}

export function requirePhysicalAreaAccess(options?: { includeInactive?: boolean }) {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));

    const areaId = Number(req.params.areaId);
    const siteId = Number(req.params.siteId);
    if (!Number.isInteger(areaId) || areaId <= 0 || areaId > 2_147_483_647) {
      return next(new BadRequestError('A valid physical area ID is required', 'INVALID_AREA_ID'));
    }
    if (!Number.isInteger(siteId) || siteId <= 0 || siteId > 2_147_483_647) {
      return next(new BadRequestError('A valid site ID is required', 'INVALID_SITE_ID'));
    }

    const isSuperAdmin = isSuperAdminUser(user);
    if (!isSuperAdmin && !user.tenantId && !user.companyId) {
      return next(new ForbiddenError('Organization context required to access resources', 'TENANT_REQUIRED'));
    }

    try {
      const area = await userLocationMappingRepository.getPhysicalAreaContext(
        areaId,
        isSuperAdmin ? undefined : user.tenantId,
        isSuperAdmin ? undefined : user.companyId,
        { siteId, includeInactive: options?.includeInactive },
      );
      if (!area) {
        return next(new ForbiddenError('Area does not belong to the requested site', 'FORBIDDEN_AREA_ACCESS'));
      }
      if (!isSuperAdmin) {
        const scope = await accessScopeResolver.resolve(user.id);
        if (scope.operationalSiteIds !== null && !scope.operationalSiteIds.includes(siteId)) {
          return next(new ForbiddenError('Area is outside your operational scope', 'AREA_ACCESS_DENIED'));
        }
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
  (guard as any).scopeGuard = 'physicalArea';
  return guard;
}

export function requireTenantAreaAccess() {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));
    const { areaId, tenantId, zoneId } = req.params;
    if (typeof areaId !== 'string' || !areaId.trim()) {
      return next(new BadRequestError('A tenant area ID is required', 'INVALID_AREA_ID'));
    }

    try {
      const area = await userLocationMappingRepository.getTenantAreaContext(areaId);
      const isSuperAdmin = isSuperAdminUser(user);
      if (!area ||
          (tenantId && tenantId !== area.tenantId) ||
          (zoneId && zoneId !== area.zoneId) ||
          (!isSuperAdmin && (
            (!user.tenantId && !user.companyId) ||
            (user.tenantId && user.tenantId !== area.tenantId) ||
            (user.companyId && user.companyId !== area.tenant.companyId)
          ))) {
        return next(new ForbiddenError('Tenant area is outside the requested scope', 'FORBIDDEN_TENANT_AREA_ACCESS'));
      }
      await accessScopeResolver.assertAccess(user, { type: 'tenantArea', id: areaId });
      return next();
    } catch (err) {
      return next(err);
    }
  };
  (guard as any).scopeGuard = 'tenantArea';
  return guard;
}

/**
 * requireTicketAccess() — scope-aware ticket guard (Step 4).
 *
 * Verifies ticket belongs to user's tenant organization.
 * For device-restricted users: tickets with no device binding are denied; ticket device must be in deviceIds.
 * For site-scoped users: ticket site must be in operationalSiteIds.
 */
export function requireTicketAccess() {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));
    if (isSuperAdminUser(user)) return next();

    const rawTicketId = req.params.ticketId ?? (req.query.ticketId as string) ?? req.body?.ticketId;
    if (rawTicketId === undefined || rawTicketId === null || rawTicketId === '') return next();

    const ticketId = Number(rawTicketId);
    if (isNaN(ticketId) || ticketId <= 0) {
      return next(new BadRequestError(`Invalid ticketId '${rawTicketId}'`, 'INVALID_TICKET_ID'));
    }

    try {
      const ticket = await userLocationMappingRepository.getTicketContext(ticketId);

      if (!ticket || (user.tenantId && ticket.tenantId !== user.tenantId)) {
        return next(new ForbiddenError(`Access denied to ticket ${ticketId}`, 'FORBIDDEN_TICKET_ACCESS'));
      }

      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.all) return next();

      // Device-restricted user: tickets without device binding are hidden; device must be in scope
      if (scope.deviceIds !== null) {
        if (!ticket.deviceId || !scope.deviceIds.includes(ticket.deviceId)) {
          return next(new ForbiddenError(`Access denied to ticket ${ticketId}`, 'FORBIDDEN_TICKET_ACCESS'));
        }
        return next();
      }

      // Site-scoped user: ticket site must be in operationalSiteIds
      if (scope.operationalSiteIds !== null) {
        if (!scope.operationalSiteIds.includes(ticket.siteId)) {
          return next(new ForbiddenError(`Access denied to ticket ${ticketId}`, 'FORBIDDEN_TICKET_ACCESS'));
        }
        return next();
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
  (guard as any).scopeGuard = 'ticket';
  return guard;
}

/**
 * requireReportAccess() — scope-aware report guard (Step 4).
 *
 * Verifies report belongs to user's tenant organization.
 * For device-restricted users: reports without granted device binding are denied.
 * For site-scoped users: report site must be in operationalSiteIds.
 */
export function requireReportAccess() {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));
    if (isSuperAdminUser(user)) return next();

    const rawReportId = req.params.reportId ?? (req.query.reportId as string) ?? req.body?.reportId;
    if (rawReportId === undefined || rawReportId === null || rawReportId === '') return next();

    const reportId = Number(rawReportId);
    if (isNaN(reportId) || reportId <= 0) {
      return next(new BadRequestError(`Invalid reportId '${rawReportId}'`, 'INVALID_REPORT_ID'));
    }

    try {
      const report = await userLocationMappingRepository.getReportContext(reportId);

      if (!report || (user.tenantId && report.tenantId !== user.tenantId)) {
        return next(new ForbiddenError(`Access denied to report ${reportId}`, 'FORBIDDEN_REPORT_ACCESS'));
      }

      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.all) return next();

      // Device-restricted user: must be bound to granted devices only
      if (scope.deviceIds !== null) {
        const reportDevIds = report.deviceIds;
        if (reportDevIds.length === 0 || !reportDevIds.every((id) => scope.deviceIds!.includes(id))) {
          return next(new ForbiddenError(`Access denied to report ${reportId}`, 'FORBIDDEN_REPORT_ACCESS'));
        }
        return next();
      }

      // Site-scoped user: report site must be in operationalSiteIds
      if (scope.operationalSiteIds !== null) {
        if (!scope.operationalSiteIds.includes(report.siteId)) {
          return next(new ForbiddenError(`Access denied to report ${reportId}`, 'FORBIDDEN_REPORT_ACCESS'));
        }
        return next();
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
  (guard as any).scopeGuard = 'report';
  return guard;
}

/**
 * requireWidgetAccess() — scope-aware widget guard (Step 4).
 *
 * Resolves widget's device and site, enforcing user's scope.
 */
export function requireWidgetAccess() {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));
    if (isSuperAdminUser(user)) return next();

    const rawWidgetId = req.params.widgetId ?? (req.query.widgetId as string) ?? req.body?.widgetId;
    if (rawWidgetId === undefined || rawWidgetId === null || rawWidgetId === '') return next();

    try {
      const widget = await userLocationMappingRepository.getWidgetContext(String(rawWidgetId));

      if (!widget || (user.tenantId && widget.tenantId !== user.tenantId)) {
        return next(new ForbiddenError(`Access denied to widget ${rawWidgetId}`, 'FORBIDDEN_WIDGET_ACCESS'));
      }

      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.all) return next();

      if (scope.deviceIds !== null) {
        if (!scope.deviceIds.includes(widget.deviceId)) {
          return next(new ForbiddenError(`Access denied to widget ${rawWidgetId}`, 'FORBIDDEN_WIDGET_ACCESS'));
        }
        return next();
      }

      if (scope.operationalSiteIds !== null) {
        if (!widget.siteId || !scope.operationalSiteIds.includes(widget.siteId)) {
          return next(new ForbiddenError(`Access denied to widget ${rawWidgetId}`, 'FORBIDDEN_WIDGET_ACCESS'));
        }
        return next();
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
  (guard as any).scopeGuard = 'widget';
  return guard;
}

/**
 * requireAlarmAccess() — scope-aware alarm guard (Step 4).
 */
export function requireAlarmAccess() {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));
    if (isSuperAdminUser(user)) return next();

    const rawAlarmId = req.params.alarmId ?? (req.query.alarmId as string) ?? req.body?.alarmId;
    if (!rawAlarmId) return next();

    const scope = await accessScopeResolver.resolve(user.id);
    if (scope.all) return next();

    const siteId = req.params.siteId ? Number(req.params.siteId) : null;
    if (siteId && scope.operationalSiteIds !== null && !scope.operationalSiteIds.includes(siteId)) {
      return next(new ForbiddenError(`Access denied to alarm ${rawAlarmId}`, 'FORBIDDEN_ALARM_ACCESS'));
    }

    return next();
  };
  (guard as any).scopeGuard = 'alarm';
  return guard;
}

/**
 * requireDeviceAccess() — scope-aware device guard (Step 4).
 *
 * For nested routes (/sites/:siteId/devices/:deviceId):
 *   - Verifies device.siteId === :siteId (mismatch → 403 SITE_DEVICE_MISMATCH).
 *   - Then checks deviceIds (device-restricted) or operationalSiteIds (site-scoped).
 *
 * For flat routes (/devices/:deviceId):
 *   - Delegates directly to assertAccess which resolves the device's real site.
 */
export function requireDeviceAccess() {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));

    const rawDeviceId = req.params.deviceId ?? req.params.id ?? (req.query.deviceId as string) ?? req.body?.deviceId;
    if (rawDeviceId === undefined || rawDeviceId === null || rawDeviceId === '') return next();

    const deviceId = Number(rawDeviceId);
    if (isNaN(deviceId) || deviceId <= 0) {
      return next(new BadRequestError(`Invalid deviceId '${rawDeviceId}'`, 'INVALID_DEVICE_ID'));
    }

    try {
      const rawSiteId = req.params.siteId ?? (req.query.siteId as string);
      const paramSiteId = rawSiteId ? Number(rawSiteId) : null;
      if (paramSiteId !== null && (isNaN(paramSiteId) || paramSiteId <= 0)) {
        return next(new BadRequestError(`Invalid siteId '${rawSiteId}'`, 'INVALID_SITE_ID'));
      }

      // Resolve the device's real site and tenant context from DB
      const isSuper = isSuperAdminUser(user);
      const devContext = await userLocationMappingRepository.getDeviceContext(
        deviceId,
        isSuper ? undefined : user.tenantId
      );

      if (!devContext) {
        logger.warn('BOLA blocked: device not found or cross-tenant', { userId: user.id, deviceId, tenantId: user.tenantId });
        return next(new ForbiddenError(`Access denied to device ${deviceId}`, 'FORBIDDEN_DEVICE_ACCESS'));
      }

      // Enforce device.siteId === :siteId (never use navSiteIds for this)
      if (paramSiteId !== null && devContext.siteId !== paramSiteId) {
        logger.warn('BOLA blocked: device.siteId !== :siteId', {
          userId: user.id,
          deviceId,
          realSiteId: devContext.siteId,
          paramSiteId,
        });
        return next(new ForbiddenError(`Device ${deviceId} does not belong to site ${paramSiteId}`, 'SITE_DEVICE_MISMATCH'));
      }

      if (isSuper) return next();

      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.all) return next();

      // Device-restricted user: must be in explicit deviceIds list
      if (scope.deviceIds !== null) {
        if (!scope.deviceIds.includes(deviceId)) {
          logger.warn('BOLA blocked: device not in deviceIds', { userId: user.id, deviceId });
          return next(new ForbiddenError(`Access denied to device ${deviceId}`, 'FORBIDDEN_DEVICE_ACCESS'));
        }
        return next();
      }

      // Site-scoped user: device's real site must be in operationalSiteIds
      if (scope.operationalSiteIds !== null) {
        if (!devContext.siteId || !scope.operationalSiteIds.includes(devContext.siteId)) {
          logger.warn('BOLA blocked: device.siteId not in operationalSiteIds', {
            userId: user.id,
            deviceId,
            siteId: devContext.siteId,
          });
          return next(new ForbiddenError(`Access denied to device ${deviceId}`, 'FORBIDDEN_DEVICE_ACCESS'));
        }
        return next();
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
  (guard as any).scopeGuard = 'device';
  return guard;
}

/**
 * requireAssetAccess() — scope-aware asset guard (Step 4).
 *
 * Reads :assetId (or body.assetId). Delegates to assertAccess which:
 *   - Checks the asset's tenantId via getAssetWithDescendantsAndDevices (filtered by user.tenantId).
 *   - For assetIds-scoped users: must be in assetIds.
 *   - For operationalSiteIds-scoped users: asset's siteId must be in scope.
 *   - Asset/area grants are already expanded to deviceIds in scope resolution.
 */
export function requireAssetAccess() {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));

    if (isSuperAdminUser(user)) return next();

    const rawAssetId = req.params.assetId ?? (req.query.assetId as string) ?? req.body?.assetId;
    if (!rawAssetId) return next();
    const assetId = String(rawAssetId);

    try {
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.all) return next();

      try {
        // assertAccess checks: asset belongs to user's tenant, then checks assetIds or operationalSiteIds
        await accessScopeResolver.assertAccess(user, { type: 'asset', id: assetId });
      } catch (e: any) {
        logger.warn('BOLA blocked: asset assertAccess failed', { userId: user.id, assetId, code: e.code });
        return next(new ForbiddenError(`Access denied to asset ${assetId}`, 'FORBIDDEN_ASSET_ACCESS'));
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
  (guard as any).scopeGuard = 'asset';
  return guard;
}

/**
 * requireTenantAccess() — scope-aware tenant guard.
 */
export function requireTenantAccess() {
  const guard = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return next(new ForbiddenError('Authentication required', 'AUTH_REQUIRED'));
    if (isSuperAdminUser(user)) return next();

    const rawTenantId = req.params.tenantId ?? req.params.id ?? (req.query.tenantId as string) ?? req.body?.tenantId;
    if (rawTenantId === undefined || rawTenantId === null || rawTenantId === '') return next();

    if (user.tenantId && user.tenantId !== String(rawTenantId)) {
      return next(new ForbiddenError(`Access denied to tenant ${rawTenantId}`, 'FORBIDDEN_TENANT_ACCESS'));
    }

    return next();
  };
  (guard as any).scopeGuard = 'tenant';
  return guard;
}
