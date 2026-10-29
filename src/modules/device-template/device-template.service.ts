import {
  deviceTemplateRepository,
  DeviceTemplateRepository,
  DeviceTemplateWithTags,
} from './device-template.repository';
import { tagRepository, TagRepository } from '../tag/tag.repository';
import type { DeviceTemplate, DeviceCategory } from '../../generated/prisma/client';
import { UserRole } from '../../generated/prisma/client';

export interface UserContext {
  userId?: string;
  role: string;
  tenantId?: string | null;
}

export class DeviceTemplateService {
  constructor(
    private readonly templateRepo: DeviceTemplateRepository = deviceTemplateRepository,
    private readonly tagRepo: TagRepository = tagRepository
  ) {}

  /**
   * List templates visible to caller:
   * - System templates are visible to everyone
   * - Tenant templates are visible ONLY to their respective tenant (or SUPER_ADMIN)
   */
  async listTemplates(
    user: UserContext,
    filter: {
      deviceCategory?: DeviceCategory;
      search?: string;
      isSystem?: boolean;
    } = {}
  ): Promise<(DeviceTemplate & { _count: { templateTags: number; devices: number } })[]> {
    const isSuperAdmin = user.role === UserRole.SUPER_ADMIN;

    const where: any = {
      isActive: true,
    };

    if (filter.deviceCategory) {
      where.deviceCategory = filter.deviceCategory;
    }

    if (filter.isSystem !== undefined) {
      where.isSystem = filter.isSystem;
    }

    if (filter.search && filter.search.trim() !== '') {
      const q = filter.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { code: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
      ];
    }

    // Tenant scoping
    if (!isSuperAdmin) {
      if (user.tenantId) {
        where.AND = [
          {
            OR: [
              { isSystem: true },
              { tenantId: user.tenantId },
            ],
          },
        ];
      } else {
        where.isSystem = true;
      }
    }

    return this.templateRepo.findTemplates(where);
  }

  /**
   * Get template by ID with tags and register maps
   * Returns 404 for other tenants' templates (to avoid leaking existence)
   */
  async getTemplateById(user: UserContext, templateId: string): Promise<DeviceTemplateWithTags> {
    const template = await this.templateRepo.findById(templateId);

    if (!template || !template.isActive) {
      const err = new Error(`Device template with ID "${templateId}" not found`);
      (err as any).statusCode = 404;
      throw err;
    }

    // Tenant isolation check
    const isSuperAdmin = user.role === UserRole.SUPER_ADMIN;
    if (!template.isSystem && !isSuperAdmin) {
      if (!user.tenantId || template.tenantId !== user.tenantId) {
        // Return 404 instead of 403 to prevent enumeration/leaks
        const err = new Error(`Device template with ID "${templateId}" not found`);
        (err as any).statusCode = 404;
        throw err;
      }
    }

    return template;
  }

  /**
   * Clone a template to the caller's tenant
   */
  async cloneTemplate(
    user: UserContext,
    sourceTemplateId: string,
    data: {
      name: string;
      code: string;
      description?: string | null;
      targetTenantId?: string | null;
    }
  ): Promise<DeviceTemplateWithTags> {
    const source = await this.getTemplateById(user, sourceTemplateId);

    const isSuperAdmin = user.role === UserRole.SUPER_ADMIN;
    const targetTenantId = isSuperAdmin && data.targetTenantId ? data.targetTenantId : user.tenantId;

    if (!targetTenantId) {
      const err = new Error('Cannot clone template: a valid target tenant ID is required');
      (err as any).statusCode = 400;
      throw err;
    }

    // Check code uniqueness within target tenant
    const existing = await this.templateRepo.findByCodeAndScope(data.code, targetTenantId);
    if (existing) {
      const err = new Error(`A template with code "${data.code}" already exists for this tenant`);
      (err as any).statusCode = 409;
      throw err;
    }

    return this.templateRepo.cloneTemplate(source.id, {
      tenantId: targetTenantId,
      name: data.name,
      code: data.code,
      description: data.description ?? source.description,
    });
  }

  /**
   * Add or update tag binding on a tenant template
   * System templates are immutable (read-only)
   * labelOverride is length-limited to 100 characters
   * Bumps template version on edit
   */
  async addTag(
    user: UserContext,
    templateId: string,
    tagData: {
      tagId: string;
      labelOverride?: string | null;
      required?: boolean;
      sortOrder?: number;
    }
  ) {
    const template = await this.getTemplateById(user, templateId);

    if (template.isSystem) {
      const err = new Error('System device templates are immutable and cannot be modified');
      (err as any).statusCode = 403;
      throw err;
    }

    // Validate labelOverride length
    if (tagData.labelOverride && tagData.labelOverride.length > 100) {
      const err = new Error('labelOverride exceeds maximum allowed length of 100 characters');
      (err as any).statusCode = 400;
      throw err;
    }

    // Verify tag existence
    const tag = await this.tagRepo.findById(tagData.tagId);
    if (!tag || !tag.isActive) {
      const err = new Error(`Tag with ID "${tagData.tagId}" not found or inactive`);
      (err as any).statusCode = 404;
      throw err;
    }

    // Upsert tag
    const binding = await this.templateRepo.addOrUpdateTag(template.id, tag.id, {
      labelOverride: tagData.labelOverride,
      required: tagData.required,
      sortOrder: tagData.sortOrder,
    });

    // Version bump
    await this.templateRepo.incrementVersion(template.id);

    return binding;
  }

  /**
   * Remove tag binding from a tenant template
   * System templates are immutable (read-only)
   * Bumps template version on edit
   */
  async removeTag(user: UserContext, templateId: string, tagId: string) {
    const template = await this.getTemplateById(user, templateId);

    if (template.isSystem) {
      const err = new Error('System device templates are immutable and cannot be modified');
      (err as any).statusCode = 403;
      throw err;
    }

    const removed = await this.templateRepo.removeTag(template.id, tagId);

    // Version bump
    await this.templateRepo.incrementVersion(template.id);

    return removed;
  }
}

export const deviceTemplateService = new DeviceTemplateService();
