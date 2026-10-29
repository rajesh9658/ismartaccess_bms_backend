import { prisma } from '../../config/prisma';
import type {
  TagDefinition,
  TagAlias,
  TagCategory,
  FieldDataType,
  Prisma,
} from '../../generated/prisma/client';

export interface FindTagsFilter {
  category?: TagCategory;
  search?: string;
  isActive?: boolean;
}

export class TagRepository {
  /**
   * Find tags matching criteria including their aliases
   */
  async findMany(filter: FindTagsFilter = {}): Promise<(TagDefinition & { aliases: TagAlias[] })[]> {
    const where: Prisma.TagDefinitionWhereInput = {};

    if (filter.category) {
      where.category = filter.category;
    }

    if (filter.isActive !== undefined) {
      where.isActive = filter.isActive;
    }

    if (filter.search && filter.search.trim() !== '') {
      const q = filter.search.trim();
      where.OR = [
        { key: { contains: q, mode: 'insensitive' } },
        { label: { contains: q, mode: 'insensitive' } },
        { aliases: { some: { alias: { contains: q.toLowerCase(), mode: 'insensitive' } } } },
      ];
    }

    return prisma.tagDefinition.findMany({
      where,
      include: { aliases: true },
      orderBy: [{ category: 'asc' }, { key: 'asc' }],
    });
  }

  /**
   * Find a tag definition by its primary key ID
   */
  async findById(id: string): Promise<(TagDefinition & { aliases: TagAlias[] }) | null> {
    return prisma.tagDefinition.findUnique({
      where: { id },
      include: { aliases: true },
    });
  }

  /**
   * Find a tag definition by its unique key
   */
  async findByKey(key: string): Promise<(TagDefinition & { aliases: TagAlias[] }) | null> {
    return prisma.tagDefinition.findUnique({
      where: { key },
      include: { aliases: true },
    });
  }

  /**
   * Find multiple tags by an array of canonical keys
   */
  async findByKeys(keys: string[]): Promise<TagDefinition[]> {
    return prisma.tagDefinition.findMany({
      where: { key: { in: keys } },
    });
  }

  /**
   * Find a tag by looking up a normalized alias
   */
  async findByAlias(alias: string): Promise<(TagAlias & { tag: TagDefinition }) | null> {
    const normalized = alias.trim().toLowerCase();
    return prisma.tagAlias.findUnique({
      where: { alias: normalized },
      include: { tag: true },
    });
  }

  /**
   * Create a new canonical tag definition
   */
  async createTag(data: {
    key: string;
    label: string;
    unit?: string | null;
    dataType: FieldDataType;
    category: TagCategory;
    isActive?: boolean;
  }): Promise<TagDefinition> {
    return prisma.tagDefinition.create({
      data: {
        key: data.key,
        label: data.label,
        unit: data.unit ?? null,
        dataType: data.dataType,
        category: data.category,
        isActive: data.isActive ?? true,
      },
    });
  }

  /**
   * Update an existing tag definition
   */
  async updateTag(
    id: string,
    data: {
      label?: string;
      unit?: string | null;
      category?: TagCategory;
      isActive?: boolean;
    }
  ): Promise<TagDefinition> {
    return prisma.tagDefinition.update({
      where: { id },
      data,
    });
  }

  /**
   * Attach a normalized alias to a tag
   */
  async addAlias(tagId: string, alias: string): Promise<TagAlias> {
    const normalized = alias.trim().toLowerCase();
    return prisma.tagAlias.create({
      data: {
        tagId,
        alias: normalized,
      },
    });
  }

  /**
   * Delete an alias by ID
   */
  async removeAlias(id: string): Promise<TagAlias> {
    return prisma.tagAlias.delete({
      where: { id },
    });
  }

  /**
   * List all aliases for a tag
   */
  async findAliasesByTagId(tagId: string): Promise<TagAlias[]> {
    return prisma.tagAlias.findMany({
      where: { tagId },
      orderBy: { alias: 'asc' },
    });
  }
}

export const tagRepository = new TagRepository();
