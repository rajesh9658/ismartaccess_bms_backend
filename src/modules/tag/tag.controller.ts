import { Response } from 'express';
import { tagService } from './tag.service';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import type { TagCategory } from '../../generated/prisma/client';

export class TagController {
  /**
   * GET /api/v1/tags
   * List canonical tags with optional category, search, and active filters
   */
  static getTags = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { category, search, isActive } = req.query;

    const filter = {
      category: category as TagCategory | undefined,
      search: search as string | undefined,
      isActive: isActive === undefined ? undefined : isActive === 'true',
    };

    const tags = await tagService.listTags(filter);
    sendSuccess(res, tags);
  });
}
