import { Router } from 'express';
import { CompanyController } from './company.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requireSuperAdmin } from '../../common/middleware/requireSuperAdmin';

const router = Router();

// All company management routes require authentication
router.use(authenticate);

/**
 * @route POST /api/v1/companies
 * @desc Create a new SAAS company
 * @access SuperAdmin only
 */
router.post(
  '/',
  requireSuperAdmin(),
  CompanyController.create
);

/**
 * @route GET /api/v1/companies
 * @desc Get all SAAS companies
 * @access SuperAdmin only
 */
router.get(
  '/',
  requireSuperAdmin(),
  CompanyController.getAll
);

/**
 * @route GET /api/v1/companies/:id
 * @desc Get company details by ID
 * @access SuperAdmin only
 */
router.get(
  '/:id',
  requireSuperAdmin(),
  CompanyController.getById
);

/**
 * @route PATCH /api/v1/companies/:id
 * @desc Update company
 * @access SuperAdmin only
 */
router.patch(
  '/:id',
  requireSuperAdmin(),
  CompanyController.update
);

/**
 * @route DELETE /api/v1/companies/:id
 * @desc Delete company
 * @access SuperAdmin only
 */
router.delete(
  '/:id',
  requireSuperAdmin(),
  CompanyController.delete
);

/**
 * @route GET /api/v1/companies/:id/tenants
 * @desc Get all tenants under a company
 * @access SuperAdmin only
 */
router.get(
  '/:id/tenants',
  requireSuperAdmin(),
  CompanyController.getTenants
);

export default router;
