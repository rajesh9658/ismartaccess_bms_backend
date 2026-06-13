import { SiteRepository } from './site.repository';
import { CreateSiteInput, UpdateSiteInput } from './site.dto';
import { ConflictError, NotFoundError } from '../../common/errors/HttpErrors';

/**
 * Site service - business logic layer
 */
export class SiteService {
  private repository: SiteRepository;

  constructor() {
    this.repository = new SiteRepository();
  }

  /**
   * Create a new site
   * @throws ConflictError if sochiotLocationId already exists
   */
  async create(data: CreateSiteInput) {
    // Check for duplicate sochiotLocationId
    const existing = await this.repository.findBySochiotLocationId(data.sochiotLocationId);
    if (existing) {
      throw new ConflictError(
        `Site with sochiotLocationId ${data.sochiotLocationId} already exists`,
        'DUPLICATE_SOCHIOT_LOCATION'
      );
    }

    return this.repository.create(data);
  }

  /**
   * Get all sites with pagination
   */
  async findAll(page: number, pageSize: number, isActive?: boolean) {
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(skip, pageSize, isActive);
  }

  /**
   * Get site by ID
   * @throws NotFoundError if site not found
   */
  async findById(id: number) {
    const site = await this.repository.findById(id);
    if (!site) {
      throw new NotFoundError(`Site with id ${id} not found`, 'SITE_NOT_FOUND');
    }
    return site;
  }

  /**
   * Update site by ID
   * @throws NotFoundError if site not found
   * @throws ConflictError if updating to duplicate sochiotLocationId
   */
  async update(id: number, data: UpdateSiteInput) {
    // Verify site exists
    await this.findById(id);

    // If updating sochiotLocationId, check for duplicate
    if (data.sochiotLocationId !== undefined) {
      const existing = await this.repository.findBySochiotLocationId(data.sochiotLocationId);
      if (existing && existing.id !== id) {
        throw new ConflictError(
          `Site with sochiotLocationId ${data.sochiotLocationId} already exists`,
          'DUPLICATE_SOCHIOT_LOCATION'
        );
      }
    }

    return this.repository.update(id, data);
  }

  /**
   * Soft delete site (set isActive false)
   * @throws NotFoundError if site not found
   */
  async delete(id: number) {
    await this.findById(id);
    return this.repository.softDelete(id);
  }

  /**
   * Get complete site hierarchy
   * @throws NotFoundError if site not found
   */
  async getHierarchy(id: number) {
    const site = await this.findById(id);
    if (!site) {
      throw new NotFoundError(`Site with id ${id} not found`, 'SITE_NOT_FOUND');
    }
    
    const hierarchy = await this.repository.getHierarchy(id);
    if (!hierarchy) {
      throw new NotFoundError(`Site ${id} exists but hierarchy could not be built`, 'HIERARCHY_ERROR');
    }
    
    return hierarchy;
  }
}

