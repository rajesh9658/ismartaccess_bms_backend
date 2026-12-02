/**
 * CI Route Scope Guard Check
 * 
 * Verifies that all registered Express routes containing scope parameters:
 *   - :deviceId -> guarded by requireDeviceAccess()
 *   - :assetId  -> guarded by requireAssetAccess()
 *   - :ticketId -> guarded by requireTicketAccess()
 *   - :reportId -> guarded by requireReportAccess()
 *   - :widgetId -> guarded by requireWidgetAccess()
 *   - :alarmId  -> guarded by requireAlarmAccess()
 *   - :areaId   -> guarded by requirePhysicalAreaAccess() under a site, otherwise requireTenantAreaAccess()
 *   - :siteId   -> guarded by requireSiteAccess() or child resource guard
 *
 * Fails with non-zero exit code if any route parameter is missing its guard.
 */

import fs from 'fs';
import path from 'path';
import { extractAllRoutes, ExtractedRoute } from '../../src/modules/rbac/matrix-generator';

export interface RouteGuardViolation {
  method: string;
  path: string;
  parameter: string;
  requiredGuard: string;
}

export function checkRouteGuards(routes: ExtractedRoute[]): RouteGuardViolation[] {
  const violations: RouteGuardViolation[] = [];

  for (const r of routes) {
    const guards = r.guardMiddlewares.map((g) => (g as any).scopeGuard || g.name || '');

    if (r.path.includes(':areaId')) {
      const physical = r.path.includes(':siteId');
      if (!guards.includes(physical ? 'physicalArea' : 'tenantArea')) {
        violations.push({
          method: r.method,
          path: r.path,
          parameter: ':areaId',
          requiredGuard: physical ? 'requirePhysicalAreaAccess' : 'requireTenantAreaAccess',
        });
      }
    }

    if (r.path.includes(':deviceId')) {
      if (!guards.includes('device')) {
        violations.push({
          method: r.method,
          path: r.path,
          parameter: ':deviceId',
          requiredGuard: 'requireDeviceAccess',
        });
      }
    } else if (r.path.includes(':assetId')) {
      if (!guards.includes('asset')) {
        violations.push({
          method: r.method,
          path: r.path,
          parameter: ':assetId',
          requiredGuard: 'requireAssetAccess',
        });
      }
    } else if (r.path.includes(':ticketId')) {
      if (!guards.includes('ticket')) {
        violations.push({
          method: r.method,
          path: r.path,
          parameter: ':ticketId',
          requiredGuard: 'requireTicketAccess',
        });
      }
    } else if (r.path.includes(':reportId')) {
      if (!guards.includes('report')) {
        violations.push({
          method: r.method,
          path: r.path,
          parameter: ':reportId',
          requiredGuard: 'requireReportAccess',
        });
      }
    } else if (r.path.includes(':widgetId')) {
      if (!guards.includes('widget')) {
        violations.push({
          method: r.method,
          path: r.path,
          parameter: ':widgetId',
          requiredGuard: 'requireWidgetAccess',
        });
      }
    } else if (r.path.includes(':alarmId')) {
      if (!guards.includes('alarm')) {
        violations.push({
          method: r.method,
          path: r.path,
          parameter: ':alarmId',
          requiredGuard: 'requireAlarmAccess',
        });
      }
    } else if (r.path.includes(':zoneId')) {
      if (!guards.includes('zone')) {
        violations.push({
          method: r.method,
          path: r.path,
          parameter: ':zoneId',
          requiredGuard: 'requireZoneAccess',
        });
      }
    } else if (r.path.includes(':siteId') && !r.path.includes(':areaId')) {
      const hasAnyScopeGuard =
        guards.includes('site') ||
        guards.includes('device') ||
        guards.includes('asset') ||
        guards.includes('ticket') ||
        guards.includes('report') ||
        guards.includes('widget') ||
        guards.includes('alarm') ||
        guards.includes('zone') ||
        guards.includes('physicalArea');

      if (!hasAnyScopeGuard) {
        violations.push({
          method: r.method,
          path: r.path,
          parameter: ':siteId',
          requiredGuard: 'requireSiteAccess',
        });
      }
    }
  }

  return violations;
}

export function checkPartBRequiredFile(): string[] {
  const filePath = path.resolve(__dirname, '../../docs/PART_B_REQUIRED.md');
  if (!fs.existsSync(filePath)) return [];
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  const unscopedRoutes: string[] = [];
  let inUnscopedSection = false;

  for (const line of lines) {
    if (line.includes('## Unscoped') || line.includes('### Unscoped')) {
      inUnscopedSection = true;
      continue;
    }
    if (inUnscopedSection && line.startsWith('## ') && !line.includes('Unscoped')) {
      inUnscopedSection = false;
    }
    if (inUnscopedSection) {
      const match = line.match(/^-\s*`?(GET|POST|PUT|PATCH|DELETE)\s+([^`\s]+)`?/i);
      if (match) {
        unscopedRoutes.push(`${match[1].toUpperCase()} ${match[2]}`);
      }
    }
  }

  return unscopedRoutes;
}

export function runSelfTest(): boolean {
  console.log('🧪 Running check-route-scope-guards self-test...');

  const dummyGuard = () => {};
  (dummyGuard as any).scopeGuard = 'device';
  const zoneGuard = Object.assign(() => {}, { scopeGuard: 'zone' });
  const physicalAreaGuard = Object.assign(() => {}, { scopeGuard: 'physicalArea' });
  const tenantAreaGuard = Object.assign(() => {}, { scopeGuard: 'tenantArea' });

  const mockRoutes: ExtractedRoute[] = [
    { method: 'GET', path: '/api/v1/sites/:siteId/devices/:deviceId', guardMiddlewares: [dummyGuard] },
    { method: 'POST', path: '/api/v1/sites/:siteId/devices/:deviceId/restart', guardMiddlewares: [] },
    { method: 'GET', path: '/api/v1/sites/:siteId/areas/:areaId', guardMiddlewares: [tenantAreaGuard] },
    { method: 'GET', path: '/api/v1/tenants/:tenantId/zones/:zoneId/areas/:areaId', guardMiddlewares: [zoneGuard, physicalAreaGuard] },
    { method: 'GET', path: '/api/v1/sites/:siteId/telemetry/area/:areaId/summary', guardMiddlewares: [physicalAreaGuard] },
    { method: 'GET', path: '/api/v1/areas/:areaId/sites', guardMiddlewares: [tenantAreaGuard] },
  ];

  const results = checkRouteGuards(mockRoutes);
  const expected = ['requireDeviceAccess', 'requirePhysicalAreaAccess', 'requireTenantAreaAccess'];
  if (results.map(result => result.requiredGuard).join(',') !== expected.join(',')) {
    console.error('❌ Self-test failed: missing or mismatched guard results:', results);
    return false;
  }

  console.log('✅ Self-test passed: correctly identified unprotected scoped route.');
  return true;
}

async function main() {
  const isTest = process.argv.includes('--test');
  if (isTest) {
    const passed = runSelfTest();
    process.exit(passed ? 0 : 1);
  }

  console.log('🔍 Checking all application routes for scope guard coverage...');
  const routes = extractAllRoutes();
  const violations = checkRouteGuards(routes);

  console.log(`📊 Scanned ${routes.length} total route endpoints.`);

  let hasError = false;

  if (violations.length > 0) {
    console.error(`❌ FAILED: Found ${violations.length} route(s) missing required scope guards:`);
    for (const v of violations) {
      console.error(`  - [${v.method}] ${v.path} has ${v.parameter} but is missing ${v.requiredGuard}`);
    }
    hasError = true;
  }

  // Check PART_B_REQUIRED.md for any remaining unscoped routes
  console.log('🔍 Checking docs/PART_B_REQUIRED.md for unscoped routes...');
  const unscopedRoutes = checkPartBRequiredFile();
  if (unscopedRoutes.length > 0) {
    console.error(`❌ FAILED: Found ${unscopedRoutes.length} route(s) still listed in docs/PART_B_REQUIRED.md as unscoped:`);
    for (const route of unscopedRoutes) {
      console.error(`  - ${route}`);
    }
    hasError = true;
  } else {
    console.log('✅ PASSED: 0 unscoped routes listed in docs/PART_B_REQUIRED.md.');
  }

  if (hasError) {
    process.exit(1);
  }

  console.log('✅ PASSED: All scoped routes have appropriate scope guards.');
  process.exit(0);
}

if (require.main === module) {
  main();
}
