import { prisma } from '../../config/prisma';
import { PermissionDefinition } from './permissions.registry';

/**
 * Mapping from SiteFeature enum values to permission catalog categories.
 * Single 'hvac' category covers HVAC, VRV, and AC.
 */
export const SITE_FEATURE_TO_CATEGORY: Record<string, string> = {
  DASHBOARD: 'dashboard',
  WATER_MANAGEMENT: 'water',
  MOTORS: 'motor',
  DG_SET: 'dg',
  ALARM_SYSTEM: 'alarm',
  LT_PANEL: 'ltpanel',
  TRANSFORMER: 'transformer',
  FIRE: 'fire',
  TICKETING: 'ticket',
  SERVICE_HISTORY: 'service',
  MAINTENANCE: 'maintenance',
  ENERGY_METERING: 'energy',
  DAILY_DPR: 'dpr',
  VRV: 'hvac',
  AQI_SENSOR: 'aqi',
  HVAC: 'hvac',
  AC: 'hvac',
};

/**
 * Core categories always entitled for any tenant organization.
 */
export const CORE_CATEGORIES = new Set<string>([
  'user',
  'role',
  'device',
  'asset',
  'site',
  'profile',
  'report',
]);

export class EntitlementService {
  /**
   * Resolve entitled categories for a given tenant.
   * Returns null if no tenant is specified (global / super-admin scope).
   */
  async getEntitledCategories(tenantId?: string | null): Promise<Set<string> | null> {
    if (!tenantId) {
      return null; // Global / all features entitled
    }

    const sites = await prisma.site.findMany({
      where: { tenantId, isActive: true },
      select: { feature_permissions: true },
    });

    const entitled = new Set<string>(CORE_CATEGORIES);

    // If tenant has no sites yet, default to all catalog categories so roles can be pre-configured
    if (sites.length === 0) {
      return null;
    }

    let hasAnySiteFeature = false;
    for (const site of sites) {
      const fp = site.feature_permissions as any;
      if (fp && Array.isArray(fp.selectedFeatures) && fp.selectedFeatures.length > 0) {
        hasAnySiteFeature = true;
        for (const feature of fp.selectedFeatures) {
          const key = String(feature).toUpperCase().replace(/[-\s]/g, '_');
          const category = SITE_FEATURE_TO_CATEGORY[feature] || SITE_FEATURE_TO_CATEGORY[key];
          if (category) {
            entitled.add(category);
          }
        }
      }
    }

    // If sites have not configured selectedFeatures, don't restrictively block everything
    if (!hasAnySiteFeature) {
      return null;
    }

    return entitled;
  }

  /**
   * Filter permission definitions according to entitled categories.
   */
  filterPermissions(
    definitions: PermissionDefinition[],
    entitledCategories: Set<string> | null
  ): PermissionDefinition[] {
    if (!entitledCategories) {
      return definitions;
    }

    return definitions.filter((def) => entitledCategories.has(def.category));
  }
}

export const entitlementService = new EntitlementService();
