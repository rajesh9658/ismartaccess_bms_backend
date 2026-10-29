import { tagRepository, TagRepository, FindTagsFilter } from './tag.repository';
import type { TagDefinition, TagAlias, TagCategory, FieldDataType } from '../../generated/prisma/client';
import { UserRole } from '../../generated/prisma/client';

export class TagService {
  constructor(private readonly repo: TagRepository = tagRepository) {}

  /**
   * List canonical tags with optional category/search filters
   */
  async listTags(filter: FindTagsFilter = {}): Promise<(TagDefinition & { aliases: TagAlias[] })[]> {
    return this.repo.findMany(filter);
  }

  /**
   * Get a canonical tag by ID
   */
  async getTagById(id: string): Promise<TagDefinition & { aliases: TagAlias[] }> {
    const tag = await this.repo.findById(id);
    if (!tag) {
      const err = new Error(`Tag with ID "${id}" not found`);
      (err as any).statusCode = 404;
      throw err;
    }
    return tag;
  }

  /**
   * Get a canonical tag by its unique key
   */
  async getTagByKey(key: string): Promise<TagDefinition & { aliases: TagAlias[] }> {
    const tag = await this.repo.findByKey(key);
    if (!tag) {
      const err = new Error(`Tag with key "${key}" not found`);
      (err as any).statusCode = 404;
      throw err;
    }
    return tag;
  }

  /**
   * Resolve an incoming telemetry field alias to its canonical tag
   */
  async resolveAlias(alias: string): Promise<(TagAlias & { tag: TagDefinition }) | null> {
    return this.repo.findByAlias(alias);
  }

  /**
   * Create a new canonical tag definition (SUPER_ADMIN only)
   */
  async createTag(
    currentUser: { role: string },
    data: {
      key: string;
      label: string;
      unit?: string | null;
      dataType: FieldDataType;
      category: TagCategory;
      isActive?: boolean;
    }
  ): Promise<TagDefinition> {
    if (currentUser.role !== UserRole.SUPER_ADMIN) {
      const err = new Error('Tag catalog writes are restricted to SUPER_ADMIN only');
      (err as any).statusCode = 403;
      throw err;
    }

    const keyRegex = /^[a-z][a-z0-9_]*$/;
    if (!keyRegex.test(data.key)) {
      const err = new Error(`Invalid tag key "${data.key}". Must match ^[a-z][a-z0-9_]*$`);
      (err as any).statusCode = 400;
      throw err;
    }

    const existing = await this.repo.findByKey(data.key);
    if (existing) {
      const err = new Error(`Tag with key "${data.key}" already exists`);
      (err as any).statusCode = 409;
      throw err;
    }

    return this.repo.createTag(data);
  }
}

export const tagService = new TagService();
