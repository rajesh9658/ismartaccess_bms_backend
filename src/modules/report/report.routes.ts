import { Router } from 'express';
import { ReportController } from './report.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireSiteAccess, requireReportAccess } from '../../common/middleware/requireScopeAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All report routes require authentication
router.use(authenticate);

// Site-level report CRUD
router.post('/', requireSiteAccess(), requirePermission('report:generate'), catchAsync(ReportController.create));
router.get('/', requireSiteAccess({ allowNavSite: true }), requirePermission('report:read'), catchAsync(ReportController.getAll));

// Report-scoped routes
router.use('/:reportId', requireReportAccess());
router.get('/:reportId', requirePermission('report:read'), catchAsync(ReportController.getOne));
router.get('/:reportId/download', requirePermission('report:read'), catchAsync(ReportController.download));
router.delete('/:reportId', requirePermission('report:manage'), catchAsync(ReportController.delete));

export default router;