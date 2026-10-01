import { Router } from 'express';
import { ReportController } from './report.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All report routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

// Report CRUD
router.post('/', requirePermission('report:manage'), catchAsync(ReportController.create));
router.get('/', catchAsync(ReportController.getAll));
router.get('/:reportId', catchAsync(ReportController.getOne));
router.get('/:reportId/download', catchAsync(ReportController.download));
router.delete('/:reportId', requirePermission('report:manage'), catchAsync(ReportController.delete));

export default router;