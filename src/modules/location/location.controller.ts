import { Response } from 'express';
import { LocationService } from './location.service';
import { locationTreeQuerySchema } from './location.dto';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { sendSuccess } from '../../common/utils/response';

const locationService = new LocationService();

export class LocationController {
  /**
   * GET /api/v1/locations/tree?tenantId={tenantId}
   * Returns a unified hierarchical tree of Tenant -> Zones -> Areas -> Sites -> Buildings
   */
  static getTree = async (req: AuthenticatedRequest, res: Response) => {
    const query = locationTreeQuerySchema.parse(req.query);
    const data = await locationService.getHierarchyTree(req.user, query.tenantId);

    sendSuccess(res, data);
  };
}
