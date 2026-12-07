import { prisma } from '../../../../config/prisma';
import { Prisma, ServiceIdentity } from '../../../../generated/prisma/client';

export interface CreateApiKeyRecordInput {
  userId: string;
  name: string;
  keyPrefix: string;
  hash: string;
  serviceIdentity: ServiceIdentity | null;
  tenantId: string | null;
  siteIds: number[];
  allTenantSites: boolean;
  permissions: string[];
  expiresAt: Date | null;
  rotatedFromId?: string | null;
}

export const API_KEY_SAFE_SELECT = {
  id: true,
  userId: true,
  name: true,
  key: true,
  serviceIdentity: true,
  tenantId: true,
  siteIds: true,
  allTenantSites: true,
  permissions: true,
  expiresAt: true,
  lastUsedAt: true,
  rotatedFromId: true,
  revokedAt: true,
  revokedById: true,
  revokeReason: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ApiKeySelect;

export class ApiKeyRepository {
  async findForAuthByHash(hash: string) {
    return prisma.apiKey.findUnique({
      where: { hash },
      include: {
        tenant: {
          select: {
            id: true,
            companyId: true,
            name: true,
            status: true,
            deletedAt: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            status: true,
            deletedAt: true,
            tenantId: true,
            companyId: true,
            sochiotUserId: true,
            locationRestricted: true,
          },
        },
      },
    });
  }

  async findLegacyForAuthByKey(rawKey: string) {
    return prisma.apiKey.findFirst({
      where: {
        key: rawKey,
        serviceIdentity: null,
      },
      include: {
        tenant: {
          select: {
            id: true,
            companyId: true,
            name: true,
            status: true,
            deletedAt: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            status: true,
            deletedAt: true,
            tenantId: true,
            companyId: true,
            sochiotUserId: true,
            locationRestricted: true,
          },
        },
      },
    });
  }

  async findActiveScopeById(id: string) {
    return prisma.apiKey.findUnique({
      where: { id },
      select: {
        id: true,
        serviceIdentity: true,
        tenantId: true,
        siteIds: true,
        allTenantSites: true,
        permissions: true,
        expiresAt: true,
        revokedAt: true,
        isActive: true,
        tenant: {
          select: {
            id: true,
            status: true,
            deletedAt: true,
          },
        },
      },
    });
  }

  async findById(id: string) {
    return prisma.apiKey.findUnique({
      where: { id },
      select: API_KEY_SAFE_SELECT,
    });
  }

  async listKeys(filters: {
    tenantId?: string;
    serviceIdentity?: ServiceIdentity;
    includeRevoked?: boolean;
  }) {
    const where: Prisma.ApiKeyWhereInput = {
      ...(filters.tenantId ? { tenantId: filters.tenantId } : {}),
      ...(filters.serviceIdentity ? { serviceIdentity: filters.serviceIdentity } : {}),
      ...(filters.includeRevoked ? {} : { isActive: true, revokedAt: null }),
    };

    return prisma.apiKey.findMany({
      where,
      select: API_KEY_SAFE_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(data: CreateApiKeyRecordInput) {
    return prisma.apiKey.create({
      data: {
        userId: data.userId,
        name: data.name,
        key: data.keyPrefix,
        hash: data.hash,
        serviceIdentity: data.serviceIdentity,
        tenantId: data.tenantId,
        siteIds: data.siteIds,
        allTenantSites: data.allTenantSites,
        permissions: data.permissions as Prisma.InputJsonValue,
        expiresAt: data.expiresAt,
        rotatedFromId: data.rotatedFromId ?? null,
        isActive: true,
      },
      select: API_KEY_SAFE_SELECT,
    });
  }

  async rotateWithOverlap(params: {
    oldKeyId: string;
    oldKeyUpdates: {
      expiresAt: Date | null;
      isActive: boolean;
      revokedAt: Date | null;
      revokedById: string | null;
      revokeReason: string | null;
    };
    replacement: CreateApiKeyRecordInput;
  }) {
    return prisma.$transaction(async (tx) => {
      const updatedOld = await tx.apiKey.update({
        where: { id: params.oldKeyId },
        data: params.oldKeyUpdates,
        select: {
          id: true,
          expiresAt: true,
          revokedAt: true,
          isActive: true,
        },
      });

      const created = await tx.apiKey.create({
        data: {
          userId: params.replacement.userId,
          name: params.replacement.name,
          key: params.replacement.keyPrefix,
          hash: params.replacement.hash,
          serviceIdentity: params.replacement.serviceIdentity,
          tenantId: params.replacement.tenantId,
          siteIds: params.replacement.siteIds,
          allTenantSites: params.replacement.allTenantSites,
          permissions: params.replacement.permissions as Prisma.InputJsonValue,
          expiresAt: params.replacement.expiresAt,
          rotatedFromId: params.oldKeyId,
          isActive: true,
        },
        select: API_KEY_SAFE_SELECT,
      });

      return { created, previousKey: updatedOld };
    });
  }

  async revoke(id: string, revokedById: string, reason: string) {
    return prisma.apiKey.update({
      where: { id },
      data: {
        isActive: false,
        revokedAt: new Date(),
        revokedById,
        revokeReason: reason,
      },
      select: API_KEY_SAFE_SELECT,
    });
  }

  async touchLastUsed(id: string) {
    return prisma.apiKey.update({
      where: { id },
      data: { lastUsedAt: new Date() },
      select: { id: true },
    });
  }

  async findTenantStatus(tenantId: string) {
    return prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, status: true, deletedAt: true },
    });
  }
}

export const apiKeyRepository = new ApiKeyRepository();
