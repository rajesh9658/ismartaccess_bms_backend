import { prisma } from '../../config/prisma';
import type { FeaturePermission } from '../../generated/prisma/client';

export class PermissionRepository {
  /**
   * Find all feature permissions
   */
  async findAll(): Promise<FeaturePermission[]> {
    return prisma.featurePermission.findMany({
      orderBy: { code: 'asc' },
    });
  }

  /**
   * Find permissions by an array of permission codes
   */
  async findByCodes(codes: string[]): Promise<FeaturePermission[]> {
    return prisma.featurePermission.findMany({
      where: {
        code: { in: codes },
      },
    });
  }

  /**
   * Upsert a permission definition (used by seed)
   */
  async upsertPermission(perm: {
    code: string;
    name: string;
    category: string;
    description: string;
    implies?: string[];
  }): Promise<FeaturePermission> {
    return prisma.featurePermission.upsert({
      where: { code: perm.code },
      create: {
        code: perm.code,
        name: perm.name,
        category: perm.category,
        description: perm.description,
        implies: perm.implies || [],
        isActive: true,
      },
      update: {
        name: perm.name,
        category: perm.category,
        description: perm.description,
        implies: perm.implies || [],
        isActive: true,
      },
    });
  }
}

export const permissionRepository = new PermissionRepository();
