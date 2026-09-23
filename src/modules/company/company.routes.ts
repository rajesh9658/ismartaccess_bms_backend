import { Router } from 'express';
import { CompanyController } from './company.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';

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
  requirePermission('PERM_SUPER_ADMIN'),
  CompanyController.create
);

/**
 * @route GET /api/v1/companies
 * @desc Get all SAAS companies
 * @access SuperAdmin only
 */
router.get(
  '/',
  requirePermission('PERM_SUPER_ADMIN'),
  CompanyController.getAll
);

/**
 * @route GET /api/v1/companies/:id
 * @desc Get company details by ID
 * @access SuperAdmin only
 */
router.get(
  '/:id',
  requirePermission('PERM_SUPER_ADMIN'),
  CompanyController.getById
);

/**
 * @route PATCH /api/v1/companies/:id
 * @desc Update company
 * @access SuperAdmin only
 */
router.patch(
  '/:id',
  requirePermission('PERM_SUPER_ADMIN'),
  CompanyController.update
);

/**
 * @route DELETE /api/v1/companies/:id
 * @desc Delete company
 * @access SuperAdmin only
 */
router.delete(
  '/:id',
  requirePermission('PERM_SUPER_ADMIN'),
  CompanyController.delete
);

/**
 * @route GET /api/v1/companies/:id/tenants
 * @desc Get all tenants under a company
 * @access SuperAdmin only
 */
router.get(
  '/:id/tenants',
  requirePermission('PERM_SUPER_ADMIN'),
  CompanyController.getTenants
);

export default router;
