import { Request, Response } from 'express';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { AqiDeviationService } from './aqi-deviation.service';
import { setAqiDeviationRangeSchema } from './aqi-deviation.dto';

const aqiDeviationService = new AqiDeviationService();

export class AqiDeviationController {
  /**
   * GET /api/v1/sites/:siteId/aqi-deviation-range
   * Get the latest AQI deviation range for a site
   */
  static getRange = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const range = await aqiDeviationService.getLatestRange(siteId);
    sendSuccess(res, range);
  });

  /**
   * POST /api/v1/sites/:siteId/aqi-deviation-range
   * Set a new AQI deviation range for a site (maintains history)
   */
  static setRange = catchAsync(async (req: any, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = setAqiDeviationRangeSchema.parse(req.body);
    const userId = req.user?.id;
    
    const range = await aqiDeviationService.setRange(siteId, validated, userId);
    sendSuccess(res, range);
  });
}
