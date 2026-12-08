import { Router } from 'express';
import { authenticate } from '../../common/middleware/authenticate';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';
import { catchAsync } from '../../common/utils/catchAsync';
import { AuthController } from './auth.controller';

const router = Router();

router.use(authenticate);

/**
 * POST /api/v1/internal/auth/introspect
 * Service-callable token introspection for CONFIG_ENGINE.
 */
router.post(
  '/introspect',
  requireServiceAccess('internal.auth.introspect'),
  catchAsync(AuthController.introspect)
);

export default router;
