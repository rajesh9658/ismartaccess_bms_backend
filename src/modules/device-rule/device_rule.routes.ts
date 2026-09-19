import { Router } from 'express';
import { RuleController } from './device_rule.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All rule routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/sync
 * Validate frontend payload and sync rule to Sochiot
 * 
 * Request body:
 * {
 *   "name": "RULE_10",
 *   "id": 4583,
 *   "fieldCOS": [
 *     { "id": 28135, "currentValue": "2026-06-30T18:30:00.219Z" },
 *     { "id": 28136, "currentValue": "MON##&##TUE" }
 *   ]
 * }
 */
router.post(
  '/rules/:ruleId/sync',
  requirePermission('PERM_INST_MANAGE_DEVICE'),
  catchAsync(RuleController.syncRule)
);

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/sync-with-fields
 * Alternative endpoint using field names instead of IDs
 * 
 * Request body:
 * {
 *   "fields": [
 *     { "fieldName": "condition_type", "value": "MODBUS" },
 *     { "fieldName": "comparison_type", "value": "LESS_THAN" }
 *   ]
 * }
 */
router.post(
  '/rules/:ruleId/sync-with-fields',
  requirePermission('PERM_INST_MANAGE_DEVICE'),
  catchAsync(RuleController.syncRuleWithFields)
);

export default router;