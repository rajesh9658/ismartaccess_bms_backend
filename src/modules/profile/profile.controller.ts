import { Request, Response } from 'express';
import { ProfileService } from './profile.service';
import { createProfileSchema, updateProfileSchema } from './profile.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';

const profileService = new ProfileService();

/**
 * DeviceProfile Controller - HTTP request handlers
 * Super admin only endpoints
 */
export class ProfileController {
  /**
   * POST /api/v1/profiles
   * Create a new device profile (super admin only)
   */
  static create = catchAsync(async (req: Request, res: Response) => {
    const validated = createProfileSchema.parse(req.body);
    const profile = await profileService.create(validated);
    sendSuccess(res, profile);
  });

  /**
   * GET /api/v1/profiles
   * Get all device profiles with pagination
   */
  static getAll = catchAsync(async (req: Request, res: Response) => {
    const { page, pageSize } = parsePagination(req.query);
    const { isActive, category } = req.query;
    
    const isActiveBool = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    
    const { data, total } = await profileService.findAll(page, pageSize, isActiveBool, category as string);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/profiles/:profileId
   * Get profile by ID
   */
  static getOne = catchAsync(async (req: Request, res: Response) => {
    const profileId = req.params.profileId as string;
    const profile = await profileService.findById(profileId);
    sendSuccess(res, profile);
  });

  /**
   * PATCH /api/v1/profiles/:profileId
   * Update profile (super admin only)
   */
  static update = catchAsync(async (req: Request, res: Response) => {
    const profileId = req.params.profileId as string;
    const validated = updateProfileSchema.parse(req.body);
    const profile = await profileService.update(profileId, validated);
    sendSuccess(res, profile);
  });

  /**
   * DELETE /api/v1/profiles/:profileId
   * Delete profile (super admin only)
   */
  static delete = catchAsync(async (req: Request, res: Response) => {
    const profileId = req.params.profileId as string;
    const profile = await profileService.delete(profileId);
    sendSuccess(res, profile);
  });
}
