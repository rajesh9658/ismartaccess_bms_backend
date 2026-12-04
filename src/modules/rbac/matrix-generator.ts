import fs from 'fs';
import path from 'path';
import { PREDEFINED_ROLES_CONFIG, expandPermissions } from './permissions.registry';
import { permissionResolver } from './permission-resolver';
import { UserRole } from '../../generated/prisma';
import { MOUNTED_ROUTERS } from '../../app';

export { MOUNTED_ROUTERS };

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
        const methods = Object.keys((layer.route as any).methods).map((m: string) => m.toUpperCase());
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
  if (guard.name === 'authenticate') return true;
  if (guard.scopeGuard) return true;
  if (guard.name === 'siteAccessMiddleware' || guard.name === '') {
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
      const targetPath = path.resolve(__dirname, '../../../docs/ROLE_ROUTE_MATRIX.md');
      fs.writeFileSync(targetPath, md, 'utf-8');
      console.log(`✅ Saved live matrix to ${targetPath}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
