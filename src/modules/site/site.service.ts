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
   * Get accessible sites from the Sochiot /me response
   */
  async getAccessibleSites(meResponse: any) {
    const locations = this.parseAccessibleLocations(meResponse);
    const locationIds = locations.map(l => l.locationId).filter((id): id is number => typeof id === 'number');
    const orgId = meResponse?.organizationId || meResponse?.userZoneLocationVO?.organizationId;

    if (locationIds.length > 0) {
      return this.repository.findBySochiotLocationIds(locationIds);
    }

    if (orgId) {
      return this.repository.findByOrganizationId(Number(orgId));
    }

    return [];
  }

  /**
   * Parse /me response to collect all locations accessible to the user
   */
  parseAccessibleLocations(meResponse: any) {
    const locations: any[] = [];

    function traverse(node: any) {
      if (!node) return;
      
      if (Array.isArray(node.companyList)) node.companyList.forEach(traverse);
      if (Array.isArray(node.clientList)) node.clientList.forEach(traverse);
      if (Array.isArray(node.consumers)) node.consumers.forEach(traverse);
      if (Array.isArray(node.zoneVOS)) node.zoneVOS.forEach(traverse);
      if (Array.isArray(node.zoneList)) node.zoneList.forEach(traverse);
      if (Array.isArray(node.subZones)) node.subZones.forEach(traverse);
      if (Array.isArray(node.locationList)) node.locationList.forEach(traverse);
      
      if (Array.isArray(node.locations)) {
        node.locations.forEach((loc: any) => {
          if (loc && loc.id !== undefined) {
            locations.push({
              locationId: loc.id,
              name: loc.name,
              organizationId: meResponse?.organizationId || node.organizationId,
              address: loc.address,
              city: loc.city,
              state: loc.state
            });
          }
        });
      }
    }

    if (meResponse?.userZoneLocationVO) {
      traverse(meResponse.userZoneLocationVO);
    }
    if (meResponse?.zoneList) {
      traverse({ zoneList: meResponse.zoneList });
    }
    return locations;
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

