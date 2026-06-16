import { Request, Response } from 'express';
import { ProfileService } from './profile.service';
import { createProfileSchema, updateProfileSchema, getEnumDisplayName, EnumValuesResponse } from './profile.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { DeviceCategory, FunctionalSystem } from '../../generated/prisma/client';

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


  /**
   * GET /api/v1/profiles/enums
   * Get all enum values for device profiles
   */
  static getEnums = catchAsync(async (_req: Request, res: Response) => {
    // Get all DeviceCategory enum values
    const deviceCategories = Object.values(DeviceCategory).map((value) => ({
      name: value,
      displayName: getEnumDisplayName(value),
    }));

    // Get all FunctionalSystem enum values
    const functionalSystems = Object.values(FunctionalSystem).map((value) => ({
      name: value,
      displayName: getEnumDisplayName(value),
    }));

    const response: EnumValuesResponse = {
      deviceCategories,
      functionalSystems,
    };

    sendSuccess(res, response);
  });

  /**
   * GET /api/v1/profiles/enums/categories
   * Get only device categories
   */
  static getCategories = catchAsync(async (_req: Request, res: Response) => {
    const categories = Object.values(DeviceCategory).map((value) => ({
      name: value,
      displayName: getEnumDisplayName(value),
    }));
    sendSuccess(res, categories);
  });

  /**
   * GET /api/v1/profiles/enums/systems
   * Get only functional systems
   */
  static getSystems = catchAsync(async (_req: Request, res: Response) => {
    const systems = Object.values(FunctionalSystem).map((value) => ({
      name: value,
      displayName: getEnumDisplayName(value),
    }));
    sendSuccess(res, systems);
  });
}
