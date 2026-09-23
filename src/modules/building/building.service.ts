import { BuildingRepository } from './building.repository';
import { CreateBuildingInput, UpdateBuildingInput } from './building.dto';
import { NotFoundError, BadRequestError } from '../../common/errors/HttpErrors';
import { SiteService } from '../site/site.service';

const siteService = new SiteService();

/**
 * Building service - business logic layer
 */
export class BuildingService {
  private repository: BuildingRepository;

  constructor() {
    this.repository = new BuildingRepository();
  }

  private async validateSite(siteId: number) {
    const site = await siteService.findById(siteId);
    if (!site) {
      throw new NotFoundError(`Site with id ${siteId} not found`, 'SITE_NOT_FOUND');
    }
    return site;
  }

  async create(siteId: number, data: CreateBuildingInput) {
    const site = await this.validateSite(siteId);
    if (!site.isActive) {
      throw new BadRequestError('Cannot create building in an inactive site', 'SITE_INACTIVE');
    }
    return this.repository.create(siteId, data);
  }

  async findAll(siteId: number, page: number, pageSize: number, isActive?: boolean) {
    await this.validateSite(siteId);
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, isActive);
  }

  async findById(siteId: number, buildingId: number) {
    await this.validateSite(siteId);
    const building = await this.repository.findById(siteId, buildingId);
    if (!building) {
      throw new NotFoundError(`Building with id ${buildingId} not found in site ${siteId}`, 'BUILDING_NOT_FOUND');
    }
    return building;
  }

  async update(siteId: number, buildingId: number, data: UpdateBuildingInput) {
    await this.findById(siteId, buildingId);
    const result = await this.repository.update(siteId, buildingId, data);
    if (result.count === 0) {
      throw new NotFoundError(`Building with id ${buildingId} not found`, 'BUILDING_NOT_FOUND');
    }
    return this.findById(siteId, buildingId);
  }

  async delete(siteId: number, buildingId: number) {
    await this.findById(siteId, buildingId);
    return this.repository.softDelete(siteId, buildingId);
  }
}

