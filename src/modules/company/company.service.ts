import { CompanyRepository } from './company.repository';
import { CreateCompanyInput, UpdateCompanyInput, createCompanySchema, updateCompanySchema } from './company.dto';
import { NotFoundError, ConflictError } from '../../common/errors/HttpErrors';
import { prisma } from '../../config/prisma';
import { redisKey, safeRedisDel, safeRedisGet, safeRedisSet } from '../../config/redis';
import logger from '../../common/utils/logger';

export class CompanyService {
  private repository: CompanyRepository;

  constructor() {
    this.repository = new CompanyRepository();
  }

  /**
   * Create a new SAAS company
   */
  async create(data: CreateCompanyInput, userId?: string) {
    const validated = createCompanySchema.parse(data);

    if (validated.code) {
      const existingCode = await this.repository.findByCode(validated.code);
      if (existingCode) {
        throw new ConflictError(
          `Company with code ${validated.code} already exists`,
          'DUPLICATE_COMPANY_CODE'
        );
      }
    }

    const company = await this.repository.create(validated);

    logger.info(`Company created: ${company.name} (${company.id})`, { userId });

    return this.findById(company.id);
  }

  /**
   * Get or create a default SAAS company (used when creating a tenant without explicitly passing companyId)
   */
  async getOrCreateDefaultCompany() {
    const existing = await prisma.company.findFirst({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });

    if (existing) {
      return existing;
    }

    const defaultCompany = await this.repository.create({
      name: 'Default SAAS Organization',
      code: 'DEFAULT_SAAS',
      status: 'ACTIVE',
    });

    logger.info(`Default SAAS Company created: ${defaultCompany.name} (${defaultCompany.id})`);
    return defaultCompany;
  }

  /**
   * Find company by ID with caching
   */
  async findById(id: string) {
    const cacheKey = redisKey('company', id);
    const cached = await safeRedisGet(cacheKey);

    if (cached) {
      return JSON.parse(cached);
    }

    const company = await this.repository.findById(id);
    if (!company) {
      throw new NotFoundError(`Company with id ${id} not found`, 'COMPANY_NOT_FOUND');
    }

    await safeRedisSet(cacheKey, JSON.stringify(company), 300);
    return company;
  }

  /**
   * Get all companies
   */
  async findAll(page: number, pageSize: number, filters?: { status?: any; search?: string }) {
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(skip, pageSize, filters);
  }

  /**
   * Update company
   */
  async update(id: string, data: UpdateCompanyInput, userId?: string) {
    await this.findById(id);
    const validated = updateCompanySchema.parse(data);

    if (validated.code) {
      const existing = await this.repository.findByCode(validated.code);
      if (existing && existing.id !== id) {
        throw new ConflictError(
          `Company with code ${validated.code} already exists`,
          'DUPLICATE_COMPANY_CODE'
        );
      }
    }

    const updated = await this.repository.update(id, validated);
    await this.invalidateCache(id);

    logger.info(`Company updated: ${updated.name} (${updated.id})`, { userId });
    return updated;
  }

  /**
   * Soft delete company
   */
  async delete(id: string, userId?: string) {
    const company = await this.findById(id);

    // Soft delete all tenants under this company
    const tenants = await prisma.tenant.findMany({
      where: { companyId: id, deletedAt: null },
    });

    for (const tenant of tenants) {
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: { status: 'INACTIVE', deletedAt: new Date() },
      });
    }

    const deleted = await this.repository.softDelete(id);
    await this.invalidateCache(id);

    logger.info(`Company deleted: ${company.name} (${company.id})`, { userId });
    return deleted;
  }

  /**
   * Get all tenants under a company
   */
  async getTenants(companyId: string, page: number, pageSize: number) {
    await this.findById(companyId);

    const skip = (page - 1) * pageSize;
    const [data, total] = await Promise.all([
      prisma.tenant.findMany({
        where: { companyId, deletedAt: null },
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.tenant.count({ where: { companyId, deletedAt: null } }),
    ]);

    return { data, total };
  }

  private async invalidateCache(id: string) {
    await safeRedisDel(redisKey('company', id));
  }
}
