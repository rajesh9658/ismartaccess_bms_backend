import { prisma } from '../../config/prisma';
import { Prisma } from '../../generated/prisma';

export interface UserLocationContext {
  id: string;
  tenantId: string | null;
  companyId: string | null;
  role: string;
  status: string;
  deletedAt: Date | null;
  locationRestricted: boolean;
  locationMappings: {
    id: string;
    companyId: string | null;
    tenantId: string | null;
    zoneId: string | null;
    tenantAreaId: string | null;
    siteId: number | null;
    areaId: number | null;
    assetId: string | null;
    deviceId: number | null;
  }[];
}

export interface AffectedEntitiesParams {
  deviceIds?: number[];
  assetIds?: string[];
  areaIds?: number[];
  siteIds?: number[];
  tenantAreaIds?: string[];
  zoneIds?: string[];
  tenantIds?: string[];
  companyIds?: string[];
}

export class UserLocationMappingRepository {
  /**
   * Fetch user along with active location mappings
   */
  async getUserLocationContext(userId: string): Promise<UserLocationContext | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        tenantId: true,
        companyId: true,
        role: true,
        status: true,
        deletedAt: true,
        locationRestricted: true,
        locationMappings: {
          select: {
            id: true,
            companyId: true,
            tenantId: true,
            zoneId: true,
            tenantAreaId: true,
            siteId: true,
            areaId: true,
            assetId: true,
            deviceId: true,
          },
        },
      },
    });

    if (!user) return null;
    return user as UserLocationContext;
  }

  /**
   * Get all active site IDs for a tenant
   */
  async getActiveSiteIdsByTenant(tenantId: string): Promise<number[]> {
    const sites = await prisma.site.findMany({
      where: {
        tenantId,
        isActive: true,
      },
      select: { id: true },
    });
    return sites.map((s) => s.id);
  }

  /**
   * Get active site IDs for a company within a tenant or company boundary
   */
  async getActiveSiteIdsByCompany(companyId: string, tenantId?: string | null): Promise<number[]> {
    const sites = await prisma.site.findMany({
      where: {
        ...(tenantId ? { tenantId } : {}),
        tenant: { companyId },
        isActive: true,
      },
      select: { id: true },
    });
    return sites.map((s) => s.id);
  }

  /**
   * Get active site IDs for a zone within a tenant or company boundary
   */
  async getActiveSiteIdsByZone(zoneId: string, tenantId?: string | null, companyId?: string | null): Promise<number[]> {
    const sites = await prisma.site.findMany({
      where: {
        zoneId,
        ...(tenantId ? { tenantId } : {}),
        ...(companyId ? { tenant: { companyId } } : {}),
        isActive: true,
      },
      select: { id: true },
    });
    return sites.map((s) => s.id);
  }

  /**
   * Get active site IDs for a tenant-area within a tenant or company boundary
   */
  async getActiveSiteIdsByTenantArea(tenantAreaId: string, tenantId?: string | null, companyId?: string | null): Promise<number[]> {
    const sites = await prisma.site.findMany({
      where: {
        areaId: tenantAreaId,
        ...(tenantId ? { tenantId } : {}),
        ...(companyId ? { tenant: { companyId } } : {}),
        isActive: true,
      },
      select: { id: true },
    });
    return sites.map((s) => s.id);
  }

  /**
   * Verify and get a single site within tenant or company boundary
   */
  async getActiveSite(
    siteId: number,
    tenantId?: string | null,
    companyId?: string | null,
    options?: { includeInactive?: boolean }
  ): Promise<{ id: number; tenantId: string | null } | null> {
    return prisma.site.findFirst({
      where: {
        id: siteId,
        ...(tenantId ? { tenantId } : {}),
        ...(companyId ? { tenant: { companyId } } : {}),
        ...(options?.includeInactive ? {} : { isActive: true }),
      },
      select: { id: true, tenantId: true },
    });
  }

  /**
   * Get physical Area context (siteId and attached active device IDs)
   */
  async getPhysicalAreaContext(
    areaId: number,
    tenantId?: string | null,
    companyId?: string | null,
    options?: { siteId?: number; includeInactive?: boolean },
  ): Promise<{ siteId: number; deviceIds: number[] } | null> {
    const area = await prisma.area.findFirst({
      where: {
        id: areaId,
        ...(options?.siteId !== undefined ? { siteId: options.siteId } : {}),
        ...(options?.includeInactive ? {} : { isActive: true }),
        site: {
          ...(tenantId ? { tenantId } : {}),
          ...(companyId ? { tenant: { companyId } } : {}),
          isActive: true,
        },
      },
      select: {
        siteId: true,
        devices: {
          where: { isActive: true },
          select: { id: true },
        },
      },
    });

    if (!area) return null;
    return {
      siteId: area.siteId,
      deviceIds: area.devices.map((d) => d.id),
    };
  }

  async getTenantAreaContext(areaId: string) {
    return prisma.tenantArea.findUnique({
      where: { id: areaId },
      select: { tenantId: true, zoneId: true, tenant: { select: { companyId: true } } },
    });
  }

  /**
   * Recursively get asset, its descendants, its parent siteId, and attached active devices
   */
  async getAssetWithDescendantsAndDevices(
    assetId: string,
    tenantId?: string | null,
    companyId?: string | null
  ): Promise<{ siteId: number; assetIds: string[]; deviceIds: number[] } | null> {
    const rootAsset = await prisma.asset.findFirst({
      where: {
        id: assetId,
        deletedAt: null,
        site: {
          ...(tenantId ? { tenantId } : {}),
          ...(companyId ? { tenant: { companyId } } : {}),
          isActive: true,
        },
      },
      select: { id: true, siteId: true },
    });

    if (!rootAsset) return null;

    // Recursive asset subtree lookup
    const descendantRows = await prisma.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE asset_tree AS (
        SELECT id, parent_id FROM assets WHERE id = ${assetId} AND "deletedAt" IS NULL
        UNION ALL
        SELECT a.id, a.parent_id FROM assets a
        JOIN asset_tree t ON a.parent_id = t.id
        WHERE a."deletedAt" IS NULL
      )
      SELECT id FROM asset_tree
    `;

    const allAssetIds = descendantRows.map((r) => r.id);

    // Attached active devices
    const devices = await prisma.device.findMany({
      where: {
        assetId: { in: allAssetIds },
        siteId: rootAsset.siteId,
        isActive: true,
      },
      select: { id: true },
    });

    return {
      siteId: rootAsset.siteId,
      assetIds: allAssetIds,
      deviceIds: devices.map((d) => d.id),
    };
  }

  /**
   * Get device context within tenant or company boundary
   */
  async getDeviceContext(
    deviceId: number,
    tenantId?: string | null,
    companyId?: string | null
  ): Promise<{ id: number; siteId: number | null; assetId: string | null } | null> {
    return prisma.device.findFirst({
      where: {
        id: deviceId,
        isActive: true,
        ...(tenantId || companyId
          ? {
              site: {
                ...(tenantId ? { tenantId } : {}),
                ...(companyId ? { tenant: { companyId } } : {}),
                isActive: true,
              },
            }
          : {}),
      },
      select: {
        id: true,
        siteId: true,
        assetId: true,
      },
    });
  }

  /**
   * Get ticket context for scope verification
   */
  async getTicketContext(
    ticketId: number
  ): Promise<{ id: number; siteId: number; deviceId: number | null; tenantId: string | null } | null> {
    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      select: {
        id: true,
        siteId: true,
        deviceId: true,
        site: { select: { tenantId: true } },
      },
    });
    if (!ticket) return null;
    return {
      id: ticket.id,
      siteId: ticket.siteId,
      deviceId: ticket.deviceId,
      tenantId: ticket.site?.tenantId ?? null,
    };
  }

  /**
   * Get report context for scope verification
   */
  async getReportContext(
    reportId: number
  ): Promise<{ id: number; siteId: number; tenantId: string | null; deviceIds: number[] } | null> {
    const report = await prisma.report.findUnique({
      where: { id: reportId },
      select: {
        id: true,
        siteId: true,
        site: { select: { tenantId: true } },
        devices: { select: { deviceId: true } },
      },
    });
    if (!report) return null;
    return {
      id: report.id,
      siteId: report.siteId,
      tenantId: report.site?.tenantId ?? null,
      deviceIds: report.devices.map((d) => d.deviceId),
    };
  }

  /**
   * Get widget context for scope verification
   */
  async getWidgetContext(
    widgetId: string
  ): Promise<{ id: number; deviceId: number; siteId: number | null; tenantId: string | null } | null> {
    const isNum = !isNaN(Number(widgetId));
    const widget = await prisma.deviceWidget.findFirst({
      where: isNum ? { OR: [{ id: Number(widgetId) }, { widgetId }] } : { widgetId },
      select: {
        id: true,
        deviceId: true,
        device: { select: { siteId: true, site: { select: { tenantId: true } } } },
      },
    });
    if (!widget) return null;
    return {
      id: widget.id,
      deviceId: widget.deviceId,
      siteId: widget.device?.siteId ?? null,
      tenantId: widget.device?.site?.tenantId ?? null,
    };
  }

  /**
   * Reverse lookup: find all user IDs holding mappings to specified entities or their ancestors
   */
  async findAffectedUserIdsByEntities(params: AffectedEntitiesParams): Promise<string[]> {
    const conditions: Prisma.UserLocationMappingWhereInput[] = [];

    if (params.deviceIds && params.deviceIds.length > 0) {
      conditions.push({ deviceId: { in: params.deviceIds } });
    }
    if (params.assetIds && params.assetIds.length > 0) {
      conditions.push({ assetId: { in: params.assetIds } });
    }
    if (params.areaIds && params.areaIds.length > 0) {
      conditions.push({ areaId: { in: params.areaIds } });
    }
    if (params.siteIds && params.siteIds.length > 0) {
      conditions.push({ siteId: { in: params.siteIds } });
    }
    if (params.tenantAreaIds && params.tenantAreaIds.length > 0) {
      conditions.push({ tenantAreaId: { in: params.tenantAreaIds } });
    }
    if (params.zoneIds && params.zoneIds.length > 0) {
      conditions.push({ zoneId: { in: params.zoneIds } });
    }
    if (params.tenantIds && params.tenantIds.length > 0) {
      conditions.push({ tenantId: { in: params.tenantIds } });
    }
    if (params.companyIds && params.companyIds.length > 0) {
      conditions.push({ companyId: { in: params.companyIds } });
    }

    if (conditions.length === 0) return [];

    const mappings = await prisma.userLocationMapping.findMany({
      where: { OR: conditions },
      select: { userId: true },
      distinct: ['userId'],
    });

    return mappings.map((m) => m.userId);
  }

  /**
   * Find raw entity parent hierarchy for node mutation reverse eviction
   */
  async getEntityAncestors(
    entityType: 'device' | 'asset' | 'area' | 'site' | 'tenantArea' | 'zone',
    entityId: string | number
  ): Promise<AffectedEntitiesParams> {
    const params: AffectedEntitiesParams = {};

    if (entityType === 'device') {
      const dev = await prisma.device.findUnique({
        where: { id: Number(entityId) },
        select: {
          id: true,
          areaId: true,
          assetId: true,
          siteId: true,
          site: { select: { id: true, zoneId: true, areaId: true, tenantId: true, tenant: { select: { companyId: true } } } },
        },
      });
      if (dev) {
        params.deviceIds = [dev.id];
        if (dev.areaId) params.areaIds = [dev.areaId];
        if (dev.assetId) params.assetIds = [dev.assetId];
        if (dev.site) {
          params.siteIds = [dev.site.id];
          if (dev.site.areaId) params.tenantAreaIds = [dev.site.areaId];
          if (dev.site.zoneId) params.zoneIds = [dev.site.zoneId];
          if (dev.site.tenantId) params.tenantIds = [dev.site.tenantId];
          if (dev.site.tenant?.companyId) params.companyIds = [dev.site.tenant.companyId];
        }
      }
    } else if (entityType === 'asset') {
      const asset = await prisma.asset.findUnique({
        where: { id: String(entityId) },
        select: {
          id: true,
          parentId: true,
          siteId: true,
          site: { select: { id: true, zoneId: true, areaId: true, tenantId: true, tenant: { select: { companyId: true } } } },
        },
      });
      if (asset) {
        params.assetIds = [asset.id];
        if (asset.parentId) params.assetIds.push(asset.parentId);
        if (asset.site) {
          params.siteIds = [asset.site.id];
          if (asset.site.areaId) params.tenantAreaIds = [asset.site.areaId];
          if (asset.site.zoneId) params.zoneIds = [asset.site.zoneId];
          if (asset.site.tenantId) params.tenantIds = [asset.site.tenantId];
          if (asset.site.tenant?.companyId) params.companyIds = [asset.site.tenant.companyId];
        }
      }
    } else if (entityType === 'area') {
      const area = await prisma.area.findUnique({
        where: { id: Number(entityId) },
        select: {
          id: true,
          siteId: true,
          site: { select: { id: true, zoneId: true, areaId: true, tenantId: true, tenant: { select: { companyId: true } } } },
        },
      });
      if (area) {
        params.areaIds = [area.id];
        if (area.site) {
          params.siteIds = [area.site.id];
          if (area.site.areaId) params.tenantAreaIds = [area.site.areaId];
          if (area.site.zoneId) params.zoneIds = [area.site.zoneId];
          if (area.site.tenantId) params.tenantIds = [area.site.tenantId];
          if (area.site.tenant?.companyId) params.companyIds = [area.site.tenant.companyId];
        }
      }
    } else if (entityType === 'site') {
      const site = await prisma.site.findUnique({
        where: { id: Number(entityId) },
        select: {
          id: true,
          areaId: true,
          zoneId: true,
          tenantId: true,
          tenant: { select: { companyId: true } },
        },
      });
      if (site) {
        params.siteIds = [site.id];
        if (site.areaId) params.tenantAreaIds = [site.areaId];
        if (site.zoneId) params.zoneIds = [site.zoneId];
        if (site.tenantId) params.tenantIds = [site.tenantId];
        if (site.tenant?.companyId) params.companyIds = [site.tenant.companyId];
      }
    } else if (entityType === 'tenantArea') {
      const ta = await prisma.tenantArea.findUnique({
        where: { id: String(entityId) },
        select: {
          id: true,
          zoneId: true,
          tenantId: true,
          tenant: { select: { companyId: true } },
        },
      });
      if (ta) {
        params.tenantAreaIds = [ta.id];
        params.zoneIds = [ta.zoneId];
        params.tenantIds = [ta.tenantId];
        if (ta.tenant?.companyId) params.companyIds = [ta.tenant.companyId];
      }
    } else if (entityType === 'zone') {
      const zone = await prisma.zone.findUnique({
        where: { id: String(entityId) },
        select: {
          id: true,
          tenantId: true,
          tenant: { select: { companyId: true } },
        },
      });
      if (zone) {
        params.zoneIds = [zone.id];
        params.tenantIds = [zone.tenantId];
        if (zone.tenant?.companyId) params.companyIds = [zone.tenant.companyId];
      }
    }

    return params;
  }

  /**
   * Look up the tenantId and companyId to which an entity belongs
   */
  async getNodeOwnership(
    entityType: 'device' | 'asset' | 'area' | 'site' | 'tenantArea' | 'zone' | 'company' | 'tenant',
    entityId: string | number
  ): Promise<{ tenantId: string | null; companyId: string | null }> {
    if (entityType === 'tenant') {
      const t = await prisma.tenant.findUnique({ where: { id: String(entityId) }, select: { id: true, companyId: true } });
      return { tenantId: t ? t.id : null, companyId: t?.companyId || null };
    }
    if (entityType === 'company') {
      const c = await prisma.company.findUnique({ where: { id: String(entityId) }, select: { id: true } });
      return { tenantId: null, companyId: c ? c.id : null };
    }
    if (entityType === 'zone') {
      const z = await prisma.zone.findUnique({
        where: { id: String(entityId) },
        select: { tenantId: true, tenant: { select: { companyId: true } } },
      });
      return { tenantId: z ? z.tenantId : null, companyId: z?.tenant?.companyId || null };
    }
    if (entityType === 'tenantArea') {
      const ta = await prisma.tenantArea.findUnique({
        where: { id: String(entityId) },
        select: { tenantId: true, tenant: { select: { companyId: true } } },
      });
      return { tenantId: ta ? ta.tenantId : null, companyId: ta?.tenant?.companyId || null };
    }
    if (entityType === 'site') {
      const s = await prisma.site.findUnique({
        where: { id: Number(entityId) },
        select: { tenantId: true, tenant: { select: { companyId: true } } },
      });
      return { tenantId: s ? s.tenantId : null, companyId: s?.tenant?.companyId || null };
    }
    if (entityType === 'area') {
      const a = await prisma.area.findUnique({
        where: { id: Number(entityId) },
        select: { site: { select: { tenantId: true, tenant: { select: { companyId: true } } } } },
      });
      return { tenantId: a?.site?.tenantId || null, companyId: a?.site?.tenant?.companyId || null };
    }
    if (entityType === 'asset') {
      const ass = await prisma.asset.findUnique({
        where: { id: String(entityId) },
        select: { site: { select: { tenantId: true, tenant: { select: { companyId: true } } } } },
      });
      return { tenantId: ass?.site?.tenantId || null, companyId: ass?.site?.tenant?.companyId || null };
    }
    if (entityType === 'device') {
      const d = await prisma.device.findUnique({
        where: { id: Number(entityId) },
        select: { site: { select: { tenantId: true, tenant: { select: { companyId: true } } } } },
      });
      return { tenantId: d?.site?.tenantId || null, companyId: d?.site?.tenant?.companyId || null };
    }
    return { tenantId: null, companyId: null };
  }

  /**
   * Look up the tenantId to which an entity belongs
   */
  async getNodeTenantId(
    entityType: 'device' | 'asset' | 'area' | 'site' | 'tenantArea' | 'zone' | 'company' | 'tenant',
    entityId: string | number
  ): Promise<string | null> {
    const ownership = await this.getNodeOwnership(entityType, entityId);
    return ownership.tenantId;
  }

  /**
   * Save user location mappings by diff in ONE atomic transaction
   */
  async saveLocationMappingsDiff(
    userId: string,
    newMappings: Array<{
      companyId?: string | null;
      tenantId?: string | null;
      zoneId?: string | null;
      tenantAreaId?: string | null;
      siteId?: number | null;
      areaId?: number | null;
      assetId?: string | null;
      deviceId?: number | null;
    }>,
    createdById?: string,
    tx?: Prisma.TransactionClient
  ): Promise<{ added: any[]; removed: any[] }> {
    const run = async (client: Prisma.TransactionClient) => {
      const current = await client.userLocationMapping.findMany({
        where: { userId },
      });

      const mappingKey = (m: any) =>
        `${m.companyId || ''}|${m.tenantId || ''}|${m.zoneId || ''}|${m.tenantAreaId || ''}|${m.siteId || ''}|${m.areaId || ''}|${m.assetId || ''}|${m.deviceId || ''}`;

      const currentKeyMap = new Map<string, string>();
      current.forEach((c) => currentKeyMap.set(mappingKey(c), c.id));

      const newKeyMap = new Map<string, any>();
      newMappings.forEach((n) => newKeyMap.set(mappingKey(n), n));

      const toDeleteIds: string[] = [];
      const removed: any[] = [];
      for (const [key, id] of currentKeyMap.entries()) {
        if (!newKeyMap.has(key)) {
          toDeleteIds.push(id);
          const orig = current.find((c) => c.id === id);
          if (orig) removed.push(orig);
        }
      }

      const toCreate: any[] = [];
      for (const [key, m] of newKeyMap.entries()) {
        if (!currentKeyMap.has(key)) {
          toCreate.push(m);
        }
      }

      if (toDeleteIds.length > 0) {
        await client.userLocationMapping.deleteMany({
          where: { id: { in: toDeleteIds } },
        });
      }

      if (toCreate.length > 0) {
        await client.userLocationMapping.createMany({
          data: toCreate.map((m) => ({
            userId,
            createdById: createdById || null,
            companyId: m.companyId || null,
            tenantId: m.tenantId || null,
            zoneId: m.zoneId || null,
            tenantAreaId: m.tenantAreaId || null,
            siteId: m.siteId || null,
            areaId: m.areaId || null,
            assetId: m.assetId || null,
            deviceId: m.deviceId || null,
          })),
        });
      }

      // Saving sets locationRestricted = true (even when clearing all mappings via empty array)
      await client.user.update({
        where: { id: userId },
        data: { locationRestricted: true },
      });

      return { added: toCreate, removed };
    };

    return tx ? run(tx) : prisma.$transaction(run);
  }

  /**
   * Explicit administrative clear of location restrictions
   */
  async clearLocationRestrictions(userId: string, tx?: Prisma.TransactionClient): Promise<void> {
    const run = async (client: Prisma.TransactionClient) => {
      await client.userLocationMapping.deleteMany({
        where: { userId },
      });
      await client.user.update({
        where: { id: userId },
        data: { locationRestricted: false },
      });
    };

    return tx ? run(tx) : prisma.$transaction(run);
  }
  /**
   * Look up tenant IDs belonging to a company
   */
  async getCompanyTenantIds(companyId: string): Promise<string[]> {
    const tenants = await prisma.tenant.findMany({
      where: { companyId },
      select: { id: true },
    });
    return tenants.map((t) => t.id);
  }

  /**
   * Helper to seed/create Step 3 fixtures (Tenant Admin and Device-Restricted Maintainer)
   */
  async createStep3Fixtures(
    tenantId: string,
    targetDeviceId: number,
    adminEmail?: string,
    maintainerEmail?: string
  ) {
    const run = async (client: Prisma.TransactionClient) => {
      const targetAdminEmail = adminEmail || `tenant_admin_${Date.now()}@test.com`;
      const admin = await client.user.upsert({
        where: { email: targetAdminEmail },
        create: {
          name: 'Fixture Tenant Admin',
          email: targetAdminEmail,
          tenantId,
          role: 'ADMIN',
          status: 'ACTIVE',
          locationRestricted: false,
        },
        update: {
          name: 'Fixture Tenant Admin',
          tenantId,
          role: 'ADMIN',
          status: 'ACTIVE',
          locationRestricted: false,
        },
      });

      // 2. Ensure the 5 maintainer permissions exist
      const requiredPerms = [
        { code: 'site:read', name: 'Read Sites', category: 'site' },
        { code: 'device:read', name: 'Read Devices', category: 'device' },
        { code: 'device:control', name: 'Send Commands', category: 'device' },
        { code: 'ticket:read', name: 'Read Tickets', category: 'ticket' },
        { code: 'ticket:write', name: 'Manage Tickets', category: 'ticket' },
      ];

      for (const p of requiredPerms) {
        await client.featurePermission.upsert({
          where: { code: p.code },
          create: { code: p.code, name: p.name, category: p.category, isActive: true },
          update: { isActive: true },
        });
      }

      const perms = await client.featurePermission.findMany({
        where: { code: { in: requiredPerms.map((p) => p.code) } },
      });

      // 3. Custom Maintainer Role
      let maintainerRole = await client.role.findFirst({
        where: { name: `Maintainer Role ${tenantId}`, tenantId },
      });

      if (!maintainerRole) {
        maintainerRole = await client.role.create({
          data: {
            name: `Maintainer Role ${tenantId}`,
            description: 'Step 3 Device Maintainer Role',
            tenantId,
            isPredefined: false,
          },
        });
        await client.rolePermission.createMany({
          data: perms.map((p) => ({
            roleId: maintainerRole!.id,
            permissionId: p.id,
          })),
        });
      }

      // 4. Maintainer User (assigned custom role -> role=VIEWER, locationRestricted=true)
      const targetMaintainerEmail = maintainerEmail || `maintainer_${Date.now()}@test.com`;
      const maintainer = await client.user.upsert({
        where: { email: targetMaintainerEmail },
        create: {
          name: 'Fixture Maintainer',
          email: targetMaintainerEmail,
          tenantId,
          roleId: maintainerRole.id,
          role: 'VIEWER',
          status: 'ACTIVE',
          locationRestricted: true,
        },
        update: {
          name: 'Fixture Maintainer',
          tenantId,
          roleId: maintainerRole.id,
          role: 'VIEWER',
          status: 'ACTIVE',
          locationRestricted: true,
        },
      });

      // 5. Map maintainer to exactly one device
      await client.userLocationMapping.deleteMany({
        where: { userId: maintainer.id },
      });
      await client.userLocationMapping.create({
        data: {
          userId: maintainer.id,
          deviceId: targetDeviceId,
          createdById: admin.id,
        },
      });

      return {
        tenantAdmin: admin,
        maintainer,
        maintainerRole,
      };
    };

    return prisma.$transaction(run);
  }
}

export const userLocationMappingRepository = new UserLocationMappingRepository();
