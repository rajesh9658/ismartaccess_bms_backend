import { Router } from 'express';
import { RuleController } from './device_rule.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireDeviceAccess } from '../../common/middleware/requireScopeAccess';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All rule routes require authentication and device access verification
router.use(authenticate);
router.use(requireDeviceAccess());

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
  requireServiceAccess('devices.rules.sync'),
  requirePermission('device:write'),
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
  requireServiceAccess('devices.rules.syncFields'),
  requirePermission('device:write'),
  catchAsync(RuleController.syncRuleWithFields)
);

export default router;