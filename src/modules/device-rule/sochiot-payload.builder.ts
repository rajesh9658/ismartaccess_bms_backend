// src/modules/rules/sochiot-payload.builder.ts

export class SochiotPayloadBuilder {
  
  /**
   * Build payload for Sochiot API from rule fields
   */
  static buildPayload(rule: any): any {
    const fieldCOS = rule.fields
      .filter((f: any) => f.moduleFieldMappingId)
      .map((f: any) => ({
        id: f.moduleFieldMappingId,
        currentValue: f.value
      }));

    return {
      name: rule.name,
      id: rule.sochiotModuleId,
      fieldCOS
    };
  }

  /**
   * Build payload for condition_type update to "NA"
   */
  static buildDisablePayload(rule: any): any {
    const fieldCOS = rule.fields
      .filter((f: any) => f.moduleFieldMappingId)
      .map((f: any) => ({
        id: f.moduleFieldMappingId,
        currentValue: f.fieldName === 'condition_type' ? 'NA' : f.value
      }));

    return {
      name: rule.name,
      id: rule.sochiotModuleId,
      fieldCOS
    };
  }

  /**
   * Build payload for combined rules (AND/OR operators)
   */
  static buildCombinedPayload(rules: any[]): any {
    // This would combine multiple rules into a single payload
    // Implementation depends on how AND/OR operators work with Sochiot
    const combinedFieldCOS = [];
    
    for (const rule of rules) {
      const ruleFields = rule.fields
        .filter((f: any) => f.moduleFieldMappingId)
        .map((f: any) => ({
          id: f.moduleFieldMappingId,
          currentValue: f.value
        }));
      combinedFieldCOS.push(...ruleFields);
    }

    return {
      name: 'Combined_Rules',
      id: rules[0]?.sochiotModuleId,
      fieldCOS: combinedFieldCOS
    };
  }
}