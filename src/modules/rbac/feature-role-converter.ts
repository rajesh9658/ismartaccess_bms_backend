import { prisma } from '../../config/prisma';
import { UserRole } from '../../generated/prisma/client';
import {
  PREDEFINED_ROLES_CONFIG,
  isValidPermissionCode,
} from './permissions.registry';
import logger from '../../common/utils/logger';

/**
 * Extract 2-segment permission codes from user.features JSON (Shapes A, B, C, D)
 * Matches the logic in auth.service.ts:542-615 while ensuring no :manage codes are produced.
 */
export function extractPermissionsFromFeatures(features?: Record<string, any> | null): string[] {
  if (!features || typeof features !== 'object') {
    return [];
  }

  const permissions: string[] = [];

  // 1. Process frontend flags (showModule, showModule_read, showModule_write, submodule_showModule_Submodule)
  Object.entries(features).forEach(([key, value]) => {
    if (!value) return;

    // Action flags: show<Module>_read or show<Module>_write
    const actionMatch = key.match(/^show([A-Za-z0-9_]+)_(read|write)$/);
    if (actionMatch) {
      const moduleName = actionMatch[1].toLowerCase();
      const action = actionMatch[2];
      permissions.push(`${moduleName}:${action}`);
      return;
    }

    // Master module flags: show<Module>
    const moduleMatch = key.match(/^show([A-Za-z0-9_]+)$/);
    if (moduleMatch) {
      const moduleName = moduleMatch[1].toLowerCase();
      if (features[`${key}_read`] !== false) {
        permissions.push(`${moduleName}:read`);
      }
      return;
    }

    // Submodule flags: submodule_show<Module>_<Submodule>
    const subMatch = key.match(/^submodule_show([A-Za-z0-9_]+)_(.+)$/);
    if (subMatch) {
      const moduleName = subMatch[1].toLowerCase();
      const subName = subMatch[2].toLowerCase().replace(/[^a-z0-9]+/g, '_');
      permissions.push(`${moduleName}:${subName}:read`);
      return;
    }
  });

  // 2. Legacy / standard feature parser ({ read, write } or boolean)
  const checkFeature = (key: string): { read: boolean; write: boolean } => {
    const val = features[key];
    if (typeof val === 'boolean') {
      return { read: val, write: val };
    }
    if (typeof val === 'object' && val !== null) {
      return { read: Boolean(val.read), write: Boolean(val.write) };
    }
    return { read: false, write: false };
  };

  // Alarm
  const alarm = checkFeature('alarm');
  if (alarm.read) permissions.push('alarm:read');
  if (alarm.write || features.ackAlarm) permissions.push('alarm:write', 'alarm:ack');

  // Ticket
  const ticket = checkFeature('ticket');
  if (ticket.read) permissions.push('ticket:read');
  if (ticket.write) permissions.push('ticket:write');

  // Report
  const report = checkFeature('reports') || checkFeature('report');
  if (report.read) permissions.push('report:read');
  if (report.write) permissions.push('report:generate');

  // DPR
  const dpr = checkFeature('dpr');
  if (dpr.read) permissions.push('dpr:read');
  if (dpr.write) permissions.push('dpr:write');

  // Device
  const device = checkFeature('device');
  if (device.read) permissions.push('device:read');
  if (device.write) permissions.push('device:write');

  // User
  const userPerm = checkFeature('user');
  if (userPerm.read) permissions.push('user:read');
  if (userPerm.write) permissions.push('user:write');

  // Asset
  const asset = checkFeature('asset');
  if (asset.read) permissions.push('asset:read');
  if (asset.write) permissions.push('asset:write');

  // Standard modules
  const standardModules = [
    'hvac',
    'dg',
    'water',
    'energy',
    'transformer',
    'ltpanel',
    'fire',
    'motor',
    'maintenance',
    'service',
    'aqi',
    'dashboard',
  ];

  for (const mod of standardModules) {
    const f =
      mod === 'service'
        ? {
            read: checkFeature('service').read || checkFeature('serviceHistory').read,
            write: checkFeature('service').write || checkFeature('serviceHistory').write,
          }
        : checkFeature(mod);
    if (f.read) permissions.push(`${mod}:read`);
    if (f.write) permissions.push(`${mod}:write`);
  }

  // Filter to valid permission catalog codes only, guaranteeing no :manage codes can leak
  const validCodes = permissions.filter(
    (code) => isValidPermissionCode(code) && !code.endsWith(':manage')
  );

  return Array.from(new Set(validCodes));
}

/**
 * Option (b): Convert incoming user.features into a custom Role assignment on save.
 * If features is empty, returns the predefined role matching userRole.
 * If features is non-empty, creates/updates a custom role ("Custom - <UserName>") and returns { roleId, role: VIEWER }.
 */
export async function resolveOrCreateRoleForFeatures(
  userName: string,
  userRole: UserRole,
  tenantId: string | null,
  features?: Record<string, any> | null
): Promise<{ roleId?: string; role: UserRole }> {
  const featureCodes = extractPermissionsFromFeatures(features);

  // If no feature overrides, fall back to predefined role
  if (featureCodes.length === 0) {
    const predefined = await prisma.role.findFirst({
      where: { name: userRole, tenantId: null, isDeleted: false },
      select: { id: true },
    });
    return {
      roleId: predefined?.id,
      role: userRole,
    };
  }

  // Combine predefined role baseline + feature derived codes
  const baseCodes = PREDEFINED_ROLES_CONFIG[userRole]?.permissions || ['device:read'];
  const targetCodes = Array.from(new Set([...baseCodes, ...featureCodes]));

  const customRoleName = `Custom - ${userName.trim() || 'User'}`;

  // Find or create custom role for this tenant
  let customRole = await prisma.role.findFirst({
    where: {
      name: { equals: customRoleName, mode: 'insensitive' },
      tenantId,
      isDeleted: false,
    },
    include: {
      rolePermissions: {
        include: { permission: true },
      },
    },
  });

  const permissions = await prisma.featurePermission.findMany({
    where: { code: { in: targetCodes } },
    select: { id: true, code: true },
  });

  if (!customRole) {
    customRole = await prisma.$transaction(async (tx) => {
      const created = await tx.role.create({
        data: {
          name: customRoleName,
          description: `Custom feature-derived role for ${userName}`,
          tenantId,
          isPredefined: false,
        },
      });

      if (permissions.length > 0) {
        await tx.rolePermission.createMany({
          data: permissions.map((p) => ({
            roleId: created.id,
            permissionId: p.id,
          })),
        });
      }

      return created as any;
    });

    logger.info('Converted user features into new custom role', {
      roleName: customRoleName,
      tenantId,
      permissionCount: permissions.length,
    });
  } else {
    // Update existing custom role permissions if needed
    const existingCodes = customRole.rolePermissions.map((rp: any) => rp.permission.code);
    const codesChanged =
      existingCodes.length !== targetCodes.length ||
      !targetCodes.every((c) => existingCodes.includes(c));

    if (codesChanged) {
      await prisma.$transaction(async (tx) => {
        await tx.rolePermission.deleteMany({ where: { roleId: customRole!.id } });
        if (permissions.length > 0) {
          await tx.rolePermission.createMany({
            data: permissions.map((p) => ({
              roleId: customRole!.id,
              permissionId: p.id,
            })),
          });
        }
      });
      logger.info('Synchronized user features to existing custom role', {
        roleId: customRole.id,
        roleName: customRoleName,
      });
    }
  }

  return {
    roleId: customRole!.id,
    role: UserRole.VIEWER, // Legacy column set to VIEWER per cutover spec
  };
}
