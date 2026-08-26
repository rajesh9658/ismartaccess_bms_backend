import { prisma } from '../../config/prisma';
import { apiRequest } from '../../common/utils/api-client';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import logger from '../../common/utils/logger';
import { RuleSyncPayload, SyncRuleRequest } from './device-role.dto';

export class RuleService {
  /**
   * Validate and sync rule to Sochiot
   * 
   * Steps:
   * 1. Validate rule exists in database
   * 2. Verify all field IDs exist and match the rule
   * 3. Update local database with new values
   * 4. Build Sochiot payload
   * 5. Send PUT request to Sochiot
   * 6. Return result
   */
  async validateAndSyncRule(
    ruleId: number,
    requestData: SyncRuleRequest,
    token: string
  ): Promise<any> {
    // Step 1: Get rule with fields from database
    const rule = await prisma.deviceRule.findUnique({
      where: { id: ruleId, isActive: true },
      include: {
        fields: true,
        device: {
          select: {
            id: true,
            name: true,
            siteId: true,
          },
        },
      },
    });

    if (!rule) {
      throw new NotFoundError(`Rule with id ${ruleId} not found`, 'RULE_NOT_FOUND');
    }

    // Step 2: Build a map of existing fields by fieldName
    const fieldMap = new Map<string, any>();
    for (const field of rule.fields) {
      fieldMap.set(field.fieldName, field);
    }

    // Step 3: Validate all fields exist in the rule
    const invalidFields: string[] = [];
    const updates: any[] = [];

    for (const fieldUpdate of requestData.fields) {
      const existingField = fieldMap.get(fieldUpdate.fieldName);
      
      if (!existingField) {
        invalidFields.push(fieldUpdate.fieldName);
        continue;
      }

      // Save previous value for tracking
      const previousValue = existingField.value;

      updates.push({
        fieldId: existingField.id,
        fieldName: existingField.fieldName,
        newValue: fieldUpdate.value,
        previousValue: previousValue,
        moduleFieldMappingId: existingField.moduleFieldMappingId,
      });
    }

    if (invalidFields.length > 0) {
      throw new BadRequestError(
        `Invalid fields: ${invalidFields.join(', ')}. These fields do not exist in rule ${rule.name}`,
        'INVALID_FIELDS'
      );
    }

    // Step 4: Update database with new values
    const updatedFields = [];
    for (const update of updates) {
      const updated = await prisma.deviceRuleField.update({
        where: { id: update.fieldId },
        data: {
          value: update.newValue,
          lastValue: update.previousValue,
        },
      });
      updatedFields.push(updated);
    }

    // Step 5: Build Sochiot payload
    const fieldCOS = rule.fields
      .filter(f => f.moduleFieldMappingId)
      .map(f => {
        const update = updates.find(u => u.fieldName === f.fieldName);
        return {
          id: f.moduleFieldMappingId as number,
          currentValue: (update ? update.newValue : f.value) as string | null,
        };
      })
      .filter(f => f.currentValue !== null && f.currentValue !== undefined);

    const sochiotPayload: RuleSyncPayload = {
      name: rule.name,
      id: rule.sochiotModuleId!,
      fieldCOS,
    };

    // Step 6: Send to Sochiot API
    try {
      const sochiotResponse = await apiRequest(
        'PUT',
        `/api/config-engine/module/${rule.sochiotModuleId}`,
        sochiotPayload,
        { token }
      );

      // Step 7: Update sync status to SUCCESS
      // Removed status update on fields

      // Step 8: Log success
      logger.info(`Rule ${ruleId} synced successfully to Sochiot`, {
        moduleId: rule.sochiotModuleId,
        fieldsUpdated: fieldCOS.length,
        deviceId: rule.deviceId,
      });

      return {
        success: true,
        message: 'Rule synced successfully',
        ruleId: rule.id,
        ruleName: rule.name,
        moduleId: rule.sochiotModuleId,
        fieldsUpdated: fieldCOS.length,
        sochiotResponse,
        updatedFields: updatedFields.map(f => ({
          fieldName: f.fieldName,
          newValue: f.value,
          previousValue: f.lastValue,
        })),
      };

    } catch (error) {
      // Update sync status to FAILED
      // Removed status update on fields

      logger.error(`Failed to sync rule ${ruleId} to Sochiot`, {
        error: error instanceof Error ? error.message : String(error),
        moduleId: rule.sochiotModuleId,
        deviceId: rule.deviceId,
      });

      throw error;
    }
  }

  /**
   * Simple endpoint to validate and forward to Sochiot
   * No complex logic - just validate, update, forward
   */
  async syncRuleSimple(
    ruleId: number,
    payload: RuleSyncPayload,
    token: string
  ): Promise<any> {
    // Step 1: Verify rule exists and matches payload
    const rule = await prisma.deviceRule.findUnique({
      where: { id: ruleId, isActive: true },
      include: { fields: true },
    });

    if (!rule) {
      throw new NotFoundError(`Rule with id ${ruleId} not found`, 'RULE_NOT_FOUND');
    }

    // Step 2: Verify module ID matches
    if (rule.sochiotModuleId !== payload.id) {
      throw new BadRequestError(
        `Module ID mismatch: rule has ${rule.sochiotModuleId}, payload has ${payload.id}`,
        'MODULE_ID_MISMATCH'
      );
    }

    // Step 3: Verify field IDs match
    const fieldIdMap = new Map<number, any>();
    for (const field of rule.fields) {
      if (field.moduleFieldMappingId) {
        fieldIdMap.set(field.moduleFieldMappingId, field);
      }
    }

    const invalidFieldIds: number[] = [];
    for (const fieldCos of payload.fieldCOS) {
      if (!fieldIdMap.has(fieldCos.id)) {
        invalidFieldIds.push(fieldCos.id);
      }
    }

    if (invalidFieldIds.length > 0) {
      throw new BadRequestError(
        `Invalid field IDs: ${invalidFieldIds.join(', ')}. These IDs do not belong to rule ${rule.name}`,
        'INVALID_FIELD_IDS'
      );
    }

    // Step 4: Update database with new values
    for (const fieldCos of payload.fieldCOS) {
      const field = fieldIdMap.get(fieldCos.id)!;
      await prisma.deviceRuleField.update({
        where: { id: field.id },
        data: {
          value: fieldCos.currentValue,
          lastValue: field.value,
        },
      });
    }

    // Step 5: Forward to Sochiot
    try {
      const sochiotResponse = await apiRequest(
        'PUT',
        `/api/config-engine/module/${payload.id}`,
        payload,
        { token }
      );

      // Step 6: Update sync status to SUCCESS
      // Removed status update on fields

      logger.info(`Rule ${ruleId} synced successfully`, {
        moduleId: payload.id,
        fieldsUpdated: payload.fieldCOS.length,
      });

      return {
        success: true,
        message: 'Rule synced successfully',
        ruleId: rule.id,
        ruleName: rule.name,
        moduleId: payload.id,
        fieldsUpdated: payload.fieldCOS.length,
        sochiotResponse,
      };

    } catch (error) {
      // Update sync status to FAILED
      // Removed status update on fields

      logger.error(`Failed to sync rule ${ruleId}`, {
        error: error instanceof Error ? error.message : String(error),
        moduleId: payload.id,
      });

      throw error;
    }
  }
}