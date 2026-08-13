import { z } from 'zod';

/**
 * Universal DTO validators for identifiers across the BMS backend system.
 */

/**
 * Optional Sochiot Integer ID validator
 * Accepts primitive numbers or numeric strings (e.g. 7 or "7") and returns number | null | undefined.
 */
export const optionalSochiotInt = z
  .union([
    z.number().int(),
    z.string().transform((val) => {
      const parsed = parseInt(val, 10);
      return parsed;
    }),
  ])
  .pipe(z.number().int())
  .optional()
  .nullable();

/**
 * Required Sochiot Integer ID validator
 * Accepts primitive numbers or numeric strings (e.g. 7 or "7") and returns number.
 */
export const requiredSochiotInt = z
  .union([
    z.number().int(),
    z.string().transform((val) => {
      const parsed = parseInt(val, 10);
      return parsed;
    }),
  ])
  .pipe(z.number().int());

/**
 * Strict String / CUID ID validator
 * Strictly expects a non-empty string for CUID entity references (tenantId, zoneId, areaId, companyId, userId).
 */
export const strictCuidString = z.string().min(1, 'ID must be a non-empty string');
