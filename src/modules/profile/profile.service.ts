import { ProfileRepository } from './profile.repository';
import { CreateProfileInput, UpdateProfileInput } from './profile.dto';
import { NotFoundError, ConflictError } from '../../common/errors/HttpErrors';
import { DeviceCategory } from '../../generated/prisma/client';

/**
 * DeviceProfile service - business logic layer
 * Super admin only operations
 */
export class ProfileService {
  private repository: ProfileRepository;

  constructor() {
    this.repository = new ProfileRepository();
  }

  private async validateUniqueCategory(category: DeviceCategory, excludeId?: string) {
    const existing = await this.repository.findByCategory(category);
    if (existing && (!excludeId || existing.id !== excludeId)) {
      throw new ConflictError(
        `Profile for category ${category} already exists`,
        'DUPLICATE_CATEGORY'
      );
    }
  }

  async create(data: CreateProfileInput) {
    await this.validateUniqueCategory(data.category);
    return this.repository.create(data);
  }

  async findAll(page: number, pageSize: number, isActive?: boolean, category?: string) {
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(skip, pageSize, isActive, category);
  }

  async findById(id: string) {
    const profile = await this.repository.findById(id);
    if (!profile) {
      throw new NotFoundError(`DeviceProfile with id ${id} not found`, 'PROFILE_NOT_FOUND');
    }
    return profile;
  }

  async update(id: string, data: UpdateProfileInput) {
    await this.findById(id);
    
    if (data.category) {
      await this.validateUniqueCategory(data.category, id);
    }
    
    return this.repository.update(id, data);
  }

  async delete(id: string) {
    await this.findById(id);
    return this.repository.softDelete(id);
  }
}

