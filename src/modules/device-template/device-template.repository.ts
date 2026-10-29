import { prisma } from '../../config/prisma';
import type {
  DeviceTemplate,
  DeviceTemplateTag,
  DeviceRegisterMap,
  TagDefinition,
  DeviceCategory,
  Prisma,
} from '../../generated/prisma/client';

export type DeviceTemplateWithTags = DeviceTemplate & {
  templateTags: (DeviceTemplateTag & { tag: TagDefinition })[];
  registerMaps: (DeviceRegisterMap & { tag: TagDefinition })[];
};

export class DeviceTemplateRepository {
  /**
   * Find templates by arbitrary where filter
   */
  async findTemplates(where: Prisma.DeviceTemplateWhereInput): Promise<
    (DeviceTemplate & {
      _count: { templateTags: number; devices: number };
    })[]
  > {
    return prisma.deviceTemplate.findMany({
      where,
      include: {
        _count: {
          select: {
            templateTags: true,
            devices: true,
          },
        },
      },
      orderBy: [{ isSystem: 'desc' }, { code: 'asc' }, { version: 'desc' }],
    });
  }

  /**
   * Find template by ID with its tags and register maps
   */
  async findById(id: string): Promise<DeviceTemplateWithTags | null> {
    return prisma.deviceTemplate.findUnique({
      where: { id },
      include: {
        templateTags: {
          include: { tag: true },
          orderBy: { sortOrder: 'asc' },
        },
        registerMaps: {
          include: { tag: true },
          orderBy: { registerAddress: 'asc' },
        },
      },
    });
  }

  /**
   * Find a template by code, scope (tenantId or null for system), and optional version
   */
  async findByCodeAndScope(
    code: string,
    tenantId: string | null,
    version?: number
  ): Promise<DeviceTemplate | null> {
    return prisma.deviceTemplate.findFirst({
      where: {
        code,
        tenantId,
        ...(version ? { version } : {}),
      },
      orderBy: { version: 'desc' },
    });
  }

  /**
   * Create a new device template
   */
  async createTemplate(data: {
    tenantId?: string | null;
    parentId?: string | null;
    name: string;
    code: string;
    description?: string | null;
    deviceCategory: DeviceCategory;
    version?: number;
    isSystem?: boolean;
    isActive?: boolean;
  }): Promise<DeviceTemplate> {
    return prisma.deviceTemplate.create({
      data: {
        tenantId: data.tenantId ?? null,
        parentId: data.parentId ?? null,
        name: data.name,
        code: data.code,
        description: data.description ?? null,
        deviceCategory: data.deviceCategory,
        version: data.version ?? 1,
        isSystem: data.isSystem ?? false,
        isActive: data.isActive ?? true,
      },
    });
  }

  /**
   * Update a template
   */
  async updateTemplate(
    id: string,
    data: Prisma.DeviceTemplateUpdateInput
  ): Promise<DeviceTemplate> {
    return prisma.deviceTemplate.update({
      where: { id },
      data,
    });
  }

  /**
   * Atomic clone of a template with all its bound tags and register mappings
   */
  async cloneTemplate(
    sourceTemplateId: string,
    targetData: {
      tenantId: string;
      name: string;
      code: string;
      description?: string | null;
    }
  ): Promise<DeviceTemplateWithTags> {
    return prisma.$transaction(async (tx) => {
      const source = await tx.deviceTemplate.findUnique({
        where: { id: sourceTemplateId },
        include: {
          templateTags: true,
          registerMaps: true,
        },
      });

      if (!source) {
        throw new Error(`Source template ${sourceTemplateId} not found`);
      }

      // Create new cloned template pinned to caller tenant
      const newTemplate = await tx.deviceTemplate.create({
        data: {
          tenantId: targetData.tenantId,
          parentId: source.id,
          name: targetData.name,
          code: targetData.code,
          description: targetData.description ?? source.description,
          deviceCategory: source.deviceCategory,
          version: 1,
          isSystem: false,
          isActive: true,
        },
      });

      // Copy template tags
      if (source.templateTags.length > 0) {
        await tx.deviceTemplateTag.createMany({
          data: source.templateTags.map((st) => ({
            templateId: newTemplate.id,
            tagId: st.tagId,
            labelOverride: st.labelOverride,
            required: st.required,
            sortOrder: st.sortOrder,
          })),
        });
      }

      // Copy register mappings
      if (source.registerMaps.length > 0) {
        await tx.deviceRegisterMap.createMany({
          data: source.registerMaps.map((rm) => ({
            templateId: newTemplate.id,
            tagId: rm.tagId,
            registerAddress: rm.registerAddress.trim(),
            scaleFactor: rm.scaleFactor,
          })),
        });
      }

      // Fetch and return complete clone
      const result = await tx.deviceTemplate.findUnique({
        where: { id: newTemplate.id },
        include: {
          templateTags: {
            include: { tag: true },
            orderBy: { sortOrder: 'asc' },
          },
          registerMaps: {
            include: { tag: true },
            orderBy: { registerAddress: 'asc' },
          },
        },
      });

      return result as DeviceTemplateWithTags;
    });
  }

  /**
   * Attach or update a tag in a device template
   */
  async addOrUpdateTag(
    templateId: string,
    tagId: string,
    options: {
      labelOverride?: string | null;
      required?: boolean;
      sortOrder?: number;
    } = {}
  ): Promise<DeviceTemplateTag> {
    return prisma.deviceTemplateTag.upsert({
      where: {
        templateId_tagId: {
          templateId,
          tagId,
        },
      },
      create: {
        templateId,
        tagId,
        labelOverride: options.labelOverride ?? null,
        required: options.required ?? false,
        sortOrder: options.sortOrder ?? 0,
      },
      update: {
        labelOverride: options.labelOverride,
        required: options.required,
        sortOrder: options.sortOrder,
      },
    });
  }

  /**
   * Remove a tag binding from a template
   */
  async removeTag(templateId: string, tagId: string): Promise<DeviceTemplateTag> {
    return prisma.deviceTemplateTag.delete({
      where: {
        templateId_tagId: {
          templateId,
          tagId,
        },
      },
    });
  }

  /**
   * Add or replace register address mapping for a template or device
   */
  async upsertRegisterMapping(data: {
    templateId?: string | null;
    deviceId?: number | null;
    tagId: string;
    registerAddress: string;
    scaleFactor?: number | null;
  }): Promise<DeviceRegisterMap> {
    return prisma.deviceRegisterMap.create({
      data: {
        templateId: data.templateId ?? null,
        deviceId: data.deviceId ?? null,
        tagId: data.tagId,
        registerAddress: data.registerAddress.trim(),
        scaleFactor: data.scaleFactor ?? 1.0,
      },
    });
  }

  /**
   * Find register mappings by templateId or deviceId
   */
  async findRegisterMappings(filter: {
    templateId?: string;
    deviceId?: number;
  }): Promise<(DeviceRegisterMap & { tag: TagDefinition })[]> {
    return prisma.deviceRegisterMap.findMany({
      where: {
        ...(filter.templateId ? { templateId: filter.templateId } : {}),
        ...(filter.deviceId ? { deviceId: filter.deviceId } : {}),
      },
      include: { tag: true },
      orderBy: { registerAddress: 'asc' },
    });
  }

  /**
   * Bump template version
   */
  async incrementVersion(id: string): Promise<DeviceTemplate> {
    return prisma.deviceTemplate.update({
      where: { id },
      data: { version: { increment: 1 } },
    });
  }
}

export const deviceTemplateRepository = new DeviceTemplateRepository();
