import { Request, Response } from 'express';
import { CompanyService } from './company.service';
import { createCompanySchema, updateCompanySchema } from './company.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';

const companyService = new CompanyService();

export class CompanyController {
  /**
   * POST /api/v1/companies
   * Create a new SAAS company
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = createCompanySchema.parse(req.body);
    const company = await companyService.create(validated, req.user?.id);
    sendSuccess(res, company);
  });

  /**
   * GET /api/v1/companies
   * Get all SAAS companies with pagination
   */
  static getAll = catchAsync(async (req: Request, res: Response) => {
    const { page, pageSize } = parsePagination(req.query);
    const { status, search } = req.query;

    const filters = {
      status: typeof status === 'string' ? status : undefined,
      search: typeof search === 'string' ? search : undefined,
    };

    const { data, total } = await companyService.findAll(page, pageSize, filters);
    const meta = buildMeta(total, page, pageSize);
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/companies/:id
   * Get company by ID
   */
  static getById = catchAsync(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const company = await companyService.findById(id);
    sendSuccess(res, company);
  });

  /**
   * PATCH /api/v1/companies/:id
   * Update company
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = req.params.id as string;
    const validated = updateCompanySchema.parse(req.body);
    const company = await companyService.update(id, validated, req.user?.id);
    sendSuccess(res, company);
  });

  /**
   * DELETE /api/v1/companies/:id
   * Delete company (soft delete)
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = req.params.id as string;
    await companyService.delete(id, req.user?.id);
    sendSuccess(res, { message: 'Company deleted successfully' });
  });

  /**
   * GET /api/v1/companies/:id/tenants
   * Get all tenants under a company
   */
  static getTenants = catchAsync(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const { page, pageSize } = parsePagination(req.query);
    const { data, total } = await companyService.getTenants(id, page, pageSize);
    const meta = buildMeta(total, page, pageSize);
    sendSuccess(res, data, meta);
  });
}
