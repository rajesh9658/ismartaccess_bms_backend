import { Response } from 'express';
import { LocationService } from './location.service';
import { locationTreeQuerySchema } from './location.dto';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { sendSuccess } from '../../common/utils/response';

const locationService = new LocationService();

export class LocationController {
  /**
   * GET /api/v1/locations/tree
   * Query params:
   *   - tenantId?: string (Filter by tenant)
   *   - companyId?: string (Filter by company)
   *   - includeCompany?: boolean (Root tree at Company level)
   * 
   * Returns a unified hierarchical tree:
   * [Company] -> Tenant -> Zone -> TenantArea -> Site -> Asset (Building -> Floor -> Room -> Equipment...)
   */
  static getTree = async (req: AuthenticatedRequest, res: Response) => {
    const query = locationTreeQuerySchema.parse(req.query);
    const data = await locationService.getHierarchyTree(req.user, query);

    sendSuccess(res, data);
  };
}

