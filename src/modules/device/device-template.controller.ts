import { Response } from 'express';
import { DeviceService } from './device.service';
import { deviceTemplateSchema } from './device.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';

const deviceService = new DeviceService();

/**
 * Device Template Controller - Handles template-based device creation
 * This matches the frontend payload format
 */
export class DeviceTemplateController {
  /**
   * POST /api/v1/sites/:siteId/devices/from-template
   * Create a device from template settings (frontend payload)
   */
  static createFromTemplate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { siteId } = req.params;
    const validated = deviceTemplateSchema.parse(req.body);
    
    const device = await deviceService.createFromTemplate(
      parseInt(siteId as string),
      validated,
      req.user.id
    );
    
    sendSuccess(res, device);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/templates
   * Get all template names used in this site
   */
  static getTemplates = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { siteId } = req.params;
    const templates = await deviceService.getTemplates(parseInt(siteId as string));
    sendSuccess(res, templates);
  });
}