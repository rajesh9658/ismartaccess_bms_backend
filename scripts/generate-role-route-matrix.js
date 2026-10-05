"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALL_ROLES = exports.MOUNTED_ROUTERS = void 0;
exports.extractAllRoutes = extractAllRoutes;
exports.evaluateGuard = evaluateGuard;
exports.generateMatrix = generateMatrix;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const permissions_registry_1 = require("../src/modules/rbac/permissions.registry");
const prisma_1 = require("../src/generated/prisma");
const site_routes_1 = __importDefault(require("../src/modules/site/site.routes"));
const building_routes_1 = __importDefault(require("../src/modules/building/building.routes"));
const area_routes_1 = __importDefault(require("../src/modules/area/area.routes"));
const energy_group_routes_1 = __importDefault(require("../src/modules/energy-group/energy-group.routes"));
const profile_routes_1 = __importDefault(require("../src/modules/profile/profile.routes"));
const device_routes_1 = __importStar(require("../src/modules/device/device.routes"));
const command_routes_1 = __importDefault(require("../src/modules/command/command.routes"));
const telemetry_routes_1 = __importDefault(require("../src/modules/telemetry/telemetry.routes"));
const dg_routes_1 = __importStar(require("../src/modules/dg/dg.routes"));
const report_routes_1 = __importDefault(require("../src/modules/report/report.routes"));
const reports_routes_1 = __importDefault(require("../src/modules/reports/reports.routes"));
const ticket_routes_1 = __importDefault(require("../src/modules/ticket/ticket.routes"));
const raw_telemetry_routes_1 = __importDefault(require("../src/modules/raw-telemetry/raw-telemetry.routes"));
const user_routes_1 = __importDefault(require("../src/modules/user/user.routes"));
const aqi_deviation_routes_1 = __importDefault(require("../src/modules/aqi-deviation/aqi-deviation.routes"));
const device_rule_routes_1 = __importDefault(require("../src/modules/device-rule/device_rule.routes"));
const company_routes_1 = __importDefault(require("../src/modules/company/company.routes"));
const tenant_routes_1 = __importDefault(require("../src/modules/tenant/tenant.routes"));
const zone_routes_1 = __importDefault(require("../src/modules/zone/zone.routes"));
const tenant_area_routes_1 = __importDefault(require("../src/modules/tenant-area/tenant-area.routes"));
const asset_routes_1 = __importDefault(require("../src/modules/asset/asset.routes"));
const widget_routes_1 = __importStar(require("../src/modules/device/widget/widget.routes"));
const auth_routes_1 = __importDefault(require("../src/modules/identity/auth.routes"));
const role_routes_1 = require("../src/modules/rbac/role.routes");
const location_routes_1 = __importDefault(require("../src/modules/location/location.routes"));
const invitation_routes_1 = __importDefault(require("../src/modules/invitation/invitation.routes"));
exports.MOUNTED_ROUTERS = [
    { mount: '/api/v1/auth', router: auth_routes_1.default },
    { mount: '/api/v1/users', router: user_routes_1.default },
    { mount: '/api/v1/roles', router: role_routes_1.roleRoutes },
    { mount: '/api/v1/permissions', router: role_routes_1.permissionRoutes },
    { mount: '/api/v1/tenants', router: tenant_routes_1.default },
    { mount: '/api/v1/companies', router: company_routes_1.default },
    { mount: '/api/v1/locations', router: location_routes_1.default },
    { mount: '/api/v1/sites', router: site_routes_1.default },
    { mount: '/api/v1/sites/:siteId/buildings', router: building_routes_1.default },
    { mount: '/api/v1/sites/:siteId/areas', router: area_routes_1.default },
    { mount: '/api/v1/sites/:siteId/energy-groups', router: energy_group_routes_1.default },
    { mount: '/api/v1/profiles', router: profile_routes_1.default },
    { mount: '/api/v1/sites/:siteId/devices', router: device_routes_1.default },
    { mount: '/api/v1/sites/:siteId/devices/:deviceId', router: command_routes_1.default },
    { mount: '/api/v1/sites/:siteId', router: telemetry_routes_1.default },
    { mount: '/api/v1/sites/:siteId', router: raw_telemetry_routes_1.default },
    { mount: '/api/v1/sites/:siteId', router: dg_routes_1.default },
    { mount: '/api/v1/dg', router: dg_routes_1.crossSiteRouter },
    { mount: '/api/v1/devices', router: device_routes_1.crossSiteDeviceRouter },
    { mount: '/api/v1/sites/:siteId/reports', router: report_routes_1.default },
    { mount: '/api/v1/reports', router: reports_routes_1.default },
    { mount: '/api/v1/sites/:siteId/tickets', router: ticket_routes_1.default },
    { mount: '/api/v1/sites/:siteId/aqi-deviation-range', router: aqi_deviation_routes_1.default },
    { mount: '/api/v1', router: device_routes_1.globalResyncRouter },
    { mount: '/api/v1/sites/:siteId/devices/:deviceId', router: device_rule_routes_1.default },
    { mount: '/api/v1/tenants/:tenantId/zones', router: zone_routes_1.default },
    { mount: '/api/v1/zones', router: zone_routes_1.default },
    { mount: '/api/v1/tenants/:tenantId/zones/:zoneId/areas', router: tenant_area_routes_1.default },
    { mount: '/api/v1/tenants/:tenantId/areas', router: tenant_area_routes_1.default },
    { mount: '/api/v1/areas', router: tenant_area_routes_1.default },
    { mount: '/api/v1/sites/:siteId/assets', router: asset_routes_1.default },
    { mount: '/api/v1/assets', router: asset_routes_1.default },
    { mount: '/api/v1/sites/:siteId/devices/:deviceId/widgets', router: widget_routes_1.default },
    { mount: '/api/v1/widgets', router: widget_routes_1.standaloneWidgetRouter },
    { mount: '/invitations', router: invitation_routes_1.default },
];
exports.ALL_ROLES = [
    prisma_1.UserRole.SUPER_ADMIN,
    prisma_1.UserRole.ADMIN,
    prisma_1.UserRole.MANAGER,
    prisma_1.UserRole.OPERATOR,
    prisma_1.UserRole.VIEWER,
    prisma_1.UserRole.ZONE_MANAGER,
    prisma_1.UserRole.ZONE_OPERATOR,
    prisma_1.UserRole.ZONE_VIEWER,
    prisma_1.UserRole.AREA_MANAGER,
    prisma_1.UserRole.AREA_OPERATOR,
    prisma_1.UserRole.AREA_VIEWER,
    prisma_1.UserRole.SITE_INCHARGE,
    prisma_1.UserRole.SITE_OPERATOR,
    prisma_1.UserRole.SITE_VIEWER,
    prisma_1.UserRole.INSTALLER,
];
function extractAllRoutes() {
    const extractedRoutes = [];
    for (const { mount, router } of exports.MOUNTED_ROUTERS) {
        const routerMiddlewares = [];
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
                const routeGuards = layer.route.stack.slice(0, -1).map((s) => s.handle);
                const allGuards = [...routerMiddlewares, ...routeGuards];
                for (const method of methods) {
                    extractedRoutes.push({ method, path: fullPath, guardMiddlewares: allGuards });
                }
            }
        }
    }
    return extractedRoutes;
}
async function evaluateGuard(guard, req) {
    // If guard is authenticate, skip since mock user is already authenticated
    if (guard.name === 'authenticate')
        return true;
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
        const res = {
            status(_code) {
                if (!finished) {
                    finished = true;
                    resolve(false);
                }
                return this;
            },
            json() {
                if (!finished) {
                    finished = true;
                    resolve(false);
                }
                return this;
            },
            send() {
                if (!finished) {
                    finished = true;
                    resolve(false);
                }
                return this;
            }
        };
        const next = (err) => {
            if (!finished) {
                finished = true;
                resolve(!err);
            }
        };
        try {
            const result = guard(req, res, next);
            if (result && typeof result.then === 'function') {
                result.catch((_err) => {
                    if (!finished) {
                        finished = true;
                        resolve(false);
                    }
                });
            }
        }
        catch (_e) {
            if (!finished) {
                finished = true;
                resolve(false);
            }
        }
    });
}
const permission_resolver_1 = require("../src/modules/rbac/permission-resolver");
async function generateMatrix() {
    const userRoleMap = new Map();
    for (const role of exports.ALL_ROLES) {
        userRoleMap.set(`mock-user-${role}`, role);
    }
    // Hook permissionResolver.resolve so requirePermission evaluates live against the role's configured permissions
    permission_resolver_1.permissionResolver.resolve = async (userId) => {
        const role = userRoleMap.get(userId);
        if (!role)
            return [];
        if (role === prisma_1.UserRole.SUPER_ADMIN)
            return ['*'];
        const cfg = permissions_registry_1.PREDEFINED_ROLES_CONFIG[role];
        return cfg ? (0, permissions_registry_1.expandPermissions)([...cfg.permissions]) : [];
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
        for (const role of exports.ALL_ROLES) {
            const cfg = permissions_registry_1.PREDEFINED_ROLES_CONFIG[role];
            const permissions = cfg ? (0, permissions_registry_1.expandPermissions)([...cfg.permissions]) : [];
            const mockUser = {
                id: `mock-user-${role}`,
                email: `${role.toLowerCase()}@test.com`,
                role,
                roles: [role],
                permissions,
                isRootUser: role === prisma_1.UserRole.SUPER_ADMIN,
                tenantId: 'mock-tenant-1',
            };
            const req = {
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
        const targetPath = path_1.default.resolve(__dirname, '../docs/ROLE_ROUTE_MATRIX.md');
        fs_1.default.writeFileSync(targetPath, md, 'utf-8');
        console.log(`✅ Saved live matrix to ${targetPath}`);
        process.exit(0);
    })
        .catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
