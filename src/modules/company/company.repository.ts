import { prisma } from '../../config/prisma';
import { CreateCompanyOutput, UpdateCompanyOutput } from './company.dto';

export class CompanyRepository {
  /**
   * Create a new company
   */
  async create(data: CreateCompanyOutput) {
    return prisma.company.create({
      data: {
        name: data.name,
        code: data.code,
        email: data.email || null,
        phone: data.phone,
        address: data.address,
        sochiotOrgId: data.sochiotOrgId,
        status: data.status || 'ACTIVE',
      },
    });
  }

  /**
   * Find company by ID
   */
  async findById(id: string) {
    return prisma.company.findFirst({
      where: { id, deletedAt: null },
      include: {
        tenants: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
  }

  /**
   * Find company by code
   */
  async findByCode(code: string) {
    return prisma.company.findFirst({
      where: { code, deletedAt: null },
    });
  }

  /**
   * Find all companies with pagination
   */
  async findAll(skip: number, take: number, filters?: { status?: any; search?: string }) {
    const where: any = { deletedAt: null };

    if (filters?.status) {
      where.status = filters.status;
    }

    if (filters?.search) {
      where.OR = [
        { name: { contains: filters.search, mode: 'insensitive' } },
        { code: { contains: filters.search, mode: 'insensitive' } },
        { email: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      prisma.company.findMany({
        where,
        skip,
        take,
        include: {
          _count: {
            select: { tenants: true, users: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.company.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Update company
   */
  async update(id: string, data: UpdateCompanyOutput) {
    return prisma.company.update({
      where: { id },
      data: {
        ...(data.name && { name: data.name }),
        ...(data.code !== undefined && { code: data.code }),
        ...(data.email !== undefined && { email: data.email || null }),
        ...(data.phone !== undefined && { phone: data.phone }),
        ...(data.address !== undefined && { address: data.address }),
        ...(data.sochiotOrgId !== undefined && { sochiotOrgId: data.sochiotOrgId }),
        ...(data.status && { status: data.status }),
      },
    });
  }

  /**
   * Soft delete company
   */
  async softDelete(id: string) {
    return prisma.company.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        status: 'INACTIVE',
      },
    });
  }
}

export const companyRepository = new CompanyRepository();

