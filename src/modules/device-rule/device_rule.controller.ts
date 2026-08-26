import { Response } from 'express';
import { prisma } from '../../config/prisma';
import { RuleService } from './device_rule.service';
import { syncRuleRequestSchema, ruleSyncPayloadSchema } from './device-role.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { BadRequestError } from '../../common/errors/HttpErrors';

const ruleService = new RuleService();

export class RuleController {
  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/sync
   * Validate frontend payload and sync rule to Sochiot
   * 
   * Frontend sends: { name, id, fieldCOS: [{ id, currentValue }] }
   * We validate, update DB, forward to Sochiot
   */
  static syncRule = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { ruleId } = req.params;
    
    // Step 1: Validate incoming payload from frontend
    const validated = ruleSyncPayloadSchema.parse(req.body);
    
    // Step 2: Validate and sync
    const result = await ruleService.syncRuleSimple(
      Number(ruleId),
      validated,
      req.token
    );
    
    sendSuccess(res, result);
  });

  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/sync-with-fields
   * Alternative endpoint that accepts field names instead of field IDs
   * Frontend sends: { fields: [{ fieldName, value }] }
   * We map fieldName to moduleFieldMappingId, then sync
   */
  static syncRuleWithFields = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { ruleId } = req.params;
    
    // Step 1: Validate payload with field names
    const validated = syncRuleRequestSchema.parse(req.body);
    
    // Step 2: Get rule with fields
    const rule = await prisma.deviceRule.findUnique({
      where: { id: Number(ruleId), isActive: true },
      include: { fields: true },
    });

    if (!rule) {
      throw new BadRequestError(`Rule ${ruleId} not found`, 'RULE_NOT_FOUND');
    }

    // Step 3: Build Sochiot payload from field names
    const fieldMap = new Map<string, any>();
    for (const field of rule.fields) {
      if (field.moduleFieldMappingId) {
        fieldMap.set(field.fieldName, field);
      }
    }

    const fieldCOS = [];
    const invalidFields = [];

    for (const fieldUpdate of validated.fields) {
      const field = fieldMap.get(fieldUpdate.fieldName);
      if (field) {
        fieldCOS.push({
          id: field.moduleFieldMappingId,
          currentValue: fieldUpdate.value,
        });
      } else {
        invalidFields.push(fieldUpdate.fieldName);
      }
    }

    if (invalidFields.length > 0) {
      throw new BadRequestError(
        `Invalid fields: ${invalidFields.join(', ')}. These fields are not writable or don't exist.`,
        'INVALID_FIELDS'
      );
    }

    // Step 4: Build full Sochiot payload
    const sochiotPayload = {
      name: rule.name,
      id: rule.sochiotModuleId!,
      fieldCOS,
    };

    // Step 5: Sync to Sochiot
    const result = await ruleService.syncRuleSimple(
      Number(ruleId),
      sochiotPayload,
      req.token
    );
    
    sendSuccess(res, result);
  });
}