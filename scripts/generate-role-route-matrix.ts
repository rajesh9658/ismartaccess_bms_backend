import fs from 'fs';
import path from 'path';
import { PREDEFINED_ROLES_CONFIG, expandPermissions } from '../src/modules/rbac/permissions.registry';
import { UserRole } from '../src/generated/prisma';

import siteRoutes from '../src/modules/site/site.routes';
import buildingRoutes from '../src/modules/building/building.routes';
import areaRoutes from '../src/modules/area/area.routes';
import energyGroupRoutes from '../src/modules/energy-group/energy-group.routes';
import profileRoutes from '../src/modules/profile/profile.routes';
import deviceRoutes, { crossSiteDeviceRouter, globalResyncRouter } from '../src/modules/device/device.routes';
import commandRoutes from '../src/modules/command/command.routes';
import telemetryRoutes from '../src/modules/telemetry/telemetry.routes';
import dgRoutes, { crossSiteRouter as dgCrossSiteRouter } from '../src/modules/dg/dg.routes';
import reportRoutes from '../src/modules/report/report.routes';
import reportsRoutes from '../src/modules/reports/reports.routes';
import ticketRoutes from '../src/modules/ticket/ticket.routes';
import rawTelemetryRoutes from '../src/modules/raw-telemetry/raw-telemetry.routes';
import userRoutes from '../src/modules/user/user.routes';
import aqiDeviationRoutes from '../src/modules/aqi-deviation/aqi-deviation.routes';
import deviceRuleRoutes from '../src/modules/device-rule/device_rule.routes';
import companyRoutes from '../src/modules/company/company.routes';
import tenantRoutes from '../src/modules/tenant/tenant.routes';
import zoneRoutes from '../src/modules/zone/zone.routes';
import tenantAreaRoutes from '../src/modules/tenant-area/tenant-area.routes';
import assetRoutes from '../src/modules/asset/asset.routes';
import widgetRoutes, { standaloneWidgetRouter } from '../src/modules/device/widget/widget.routes';
import authRoutes from '../src/modules/identity/auth.routes';
import { roleRoutes, permissionRoutes } from '../src/modules/rbac/role.routes';
import locationRoutes from '../src/modules/location/location.routes';
import invitationRoutes from '../src/modules/invitation/invitation.routes';

export const MOUNTED_ROUTERS: Array<{ mount: string; router: any }> = [
  { mount: '/api/v1/auth', router: authRoutes },
  { mount: '/api/v1/users', router: userRoutes },
  { mount: '/api/v1/roles', router: roleRoutes },
  { mount: '/api/v1/permissions', router: permissionRoutes },
  { mount: '/api/v1/tenants', router: tenantRoutes },
  { mount: '/api/v1/companies', router: companyRoutes },
  { mount: '/api/v1/locations', router: locationRoutes },
  { mount: '/api/v1/sites', router: siteRoutes },
  { mount: '/api/v1/sites/:siteId/buildings', router: buildingRoutes },
  { mount: '/api/v1/sites/:siteId/areas', router: areaRoutes },
  { mount: '/api/v1/sites/:siteId/energy-groups', router: energyGroupRoutes },
  { mount: '/api/v1/profiles', router: profileRoutes },
  { mount: '/api/v1/sites/:siteId/devices', router: deviceRoutes },
  { mount: '/api/v1/sites/:siteId/devices/:deviceId', router: commandRoutes },
  { mount: '/api/v1/sites/:siteId', router: telemetryRoutes },
  { mount: '/api/v1/sites/:siteId', router: rawTelemetryRoutes },
  { mount: '/api/v1/sites/:siteId', router: dgRoutes },
  { mount: '/api/v1/dg', router: dgCrossSiteRouter },
  { mount: '/api/v1/devices', router: crossSiteDeviceRouter },
  { mount: '/api/v1/sites/:siteId/reports', router: reportRoutes },
  { mount: '/api/v1/reports', router: reportsRoutes },
  { mount: '/api/v1/sites/:siteId/tickets', router: ticketRoutes },
  { mount: '/api/v1/sites/:siteId/aqi-deviation-range', router: aqiDeviationRoutes },
  { mount: '/api/v1', router: globalResyncRouter },
  { mount: '/api/v1/sites/:siteId/devices/:deviceId', router: deviceRuleRoutes },
  { mount: '/api/v1/tenants/:tenantId/zones', router: zoneRoutes },
  { mount: '/api/v1/zones', router: zoneRoutes },
  { mount: '/api/v1/tenants/:tenantId/zones/:zoneId/areas', router: tenantAreaRoutes },
  { mount: '/api/v1/tenants/:tenantId/areas', router: tenantAreaRoutes },
  { mount: '/api/v1/areas', router: tenantAreaRoutes },
  { mount: '/api/v1/sites/:siteId/assets', router: assetRoutes },
  { mount: '/api/v1/assets', router: assetRoutes },
  { mount: '/api/v1/sites/:siteId/devices/:deviceId/widgets', router: widgetRoutes },
  { mount: '/api/v1/widgets', router: standaloneWidgetRouter },
  { mount: '/invitations', router: invitationRoutes },
];

export const ALL_ROLES: UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.ADMIN,
  UserRole.MANAGER,
  UserRole.OPERATOR,
  UserRole.VIEWER,
  UserRole.ZONE_MANAGER,
  UserRole.ZONE_OPERATOR,
  UserRole.ZONE_VIEWER,
  UserRole.AREA_MANAGER,
  UserRole.AREA_OPERATOR,
  UserRole.AREA_VIEWER,
  UserRole.SITE_INCHARGE,
  UserRole.SITE_OPERATOR,
  UserRole.SITE_VIEWER,
  UserRole.INSTALLER,
];

export interface ExtractedRoute {
  method: string;
  path: string;
  guardMiddlewares: any[];
}

export function extractAllRoutes(): ExtractedRoute[] {
  const extractedRoutes: ExtractedRoute[] = [];

  for (const { mount, router } of MOUNTED_ROUTERS) {
    const routerMiddlewares: any[] = [];
    for (const layer of router.stack || []) {
      if (!layer.route && typeof layer.handle === 'function') {
        routerMiddlewares.push(layer.handle);
      }
    }

    for (const layer of router.stack || []) {
      if (layer.route) {
        const routePath = layer.route.path === '/' ? '' : layer.route.path;
        const fullPath = (mount + routePath).replace(/\/+/g, '/');
        const methods = Object.keys(layer.route.methods).map(m => m.toUpperCase());
        const routeGuards = layer.route.stack.slice(0, -1).map((s: any) => s.handle);
        const allGuards = [...routerMiddlewares, ...routeGuards];

        for (const method of methods) {
          extractedRoutes.push({ method, path: fullPath, guardMiddlewares: allGuards });
        }
      }
    }
  }

  return extractedRoutes;
}

export async function evaluateGuard(guard: any, req: any): Promise<boolean> {
  // If guard is authenticate, skip since mock user is already authenticated
  if (guard.name === 'authenticate') return true;
  // If guard is requireSiteAccess, skip spatial check so we isolate role permission matrix
  if (guard.name === 'siteAccessMiddleware' || guard.name === '') {
    // Check if function string is requireSiteAccess
    const fnStr = guard.toString();
    if (fnStr.includes('requireSiteAccess') || fnStr.includes('targetSiteId')) {
      return true;
    }
  }

  return new Promise((resolve) => {
    let finished = false;
    const res: any = {
      status(_code: number) {
        if (!finished) { finished = true; resolve(false); }
        return this;
      },
      json() {
        if (!finished) { finished = true; resolve(false); }
        return this;
      },
      send() {
        if (!finished) { finished = true; resolve(false); }
        return this;
      }
    };
    const next = (err?: any) => {
      if (!finished) {
        finished = true;
        resolve(!err);
      }
    };

    try {
      const result = guard(req, res, next);
      if (result && typeof result.then === 'function') {
        result.catch((_err: any) => {
          if (!finished) { finished = true; resolve(false); }
        });
      }
    } catch (_e) {
      if (!finished) { finished = true; resolve(false); }
    }
  });
}

import { permissionResolver } from '../src/modules/rbac/permission-resolver';

export async function generateMatrix(): Promise<string> {
  const userRoleMap = new Map<string, UserRole>();
  for (const role of ALL_ROLES) {
    userRoleMap.set(`mock-user-${role}`, role);
  }

  // Hook permissionResolver.resolve so requirePermission evaluates live against the role's configured permissions
  permissionResolver.resolve = async (userId: string) => {
    const role = userRoleMap.get(userId);
    if (!role) return [];
    if (role === UserRole.SUPER_ADMIN) return ['*'];
    const cfg = PREDEFINED_ROLES_CONFIG[role];
    return cfg ? expandPermissions([...cfg.permissions]) : [];
  };

  const routes = extractAllRoutes();
  const headerRoles = [
    'SUPER_ADMIN', 'ADMIN', 'MANAGER', 'OPERATOR', 'VIEWER',
    'ZONE_MGR', 'ZONE_OP', 'ZONE_VIEW',
    'AREA_MGR', 'AREA_OP', 'AREA_VIEW',
    'SITE_INC', 'SITE_OP', 'SITE_VIEW',
    'INSTALLER',
  ];

  let md = '# Live Role x Route Permission Matrix\n\n';
  md += `> Automatically generated from actual Express route middleware registrations across all 15 predefined roles.\n\n`;
  md += `| Method | Route | ${headerRoles.join(' | ')} |\n`;
  md += `| :--- | :--- | ${headerRoles.map(() => ':---:').join(' | ')} |\n`;

  for (const route of routes) {
    const row = [route.method, `\`${route.path}\``];

    for (const role of ALL_ROLES) {
      const cfg = PREDEFINED_ROLES_CONFIG[role];
      const permissions = cfg ? expandPermissions([...cfg.permissions]) : [];

      const mockUser: any = {
        id: `mock-user-${role}`,
        email: `${role.toLowerCase()}@test.com`,
        role,
        roles: [role],
        permissions,
        isRootUser: role === UserRole.SUPER_ADMIN,
        tenantId: 'mock-tenant-1',
      };

      const req: any = {
        user: mockUser,
        headers: { authorization: 'Bearer mock' },
        params: { siteId: '1', deviceId: '1', tenantId: 'mock-tenant-1', zoneId: '1', areaId: '1' },
        query: {},
        body: {},
      };

      let allowed = true;
      for (const guard of route.guardMiddlewares) {
        const pass = await evaluateGuard(guard, req);
        if (!pass) {
          allowed = false;
          break;
        }
      }

      row.push(allowed ? 'ALLOW' : 'DENY');
    }

    md += `| ${row.join(' | ')} |\n`;
  }

  return md;
}

if (require.main === module) {
  generateMatrix()
    .then((md) => {
      const targetPath = path.resolve(__dirname, '../docs/ROLE_ROUTE_MATRIX.md');
      fs.writeFileSync(targetPath, md, 'utf-8');
      console.log(`✅ Saved live matrix to ${targetPath}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
