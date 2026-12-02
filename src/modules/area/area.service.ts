import { AreaRepository } from './area.repository';
import { CreateAreaInput, UpdateAreaInput } from './area.dto';
import { NotFoundError, BadRequestError } from '../../common/errors/HttpErrors';
import { SiteService } from '../site/site.service';
import { BuildingService } from '../building/building.service';

const siteService = new SiteService();
const buildingService = new BuildingService();

/**
 * Area service - business logic layer
 */
export class AreaService {
  private repository: AreaRepository;

  constructor() {
    this.repository = new AreaRepository();
  }

  private async validateSite(siteId: number) {
    const site = await siteService.findById(siteId);
    if (!site) {
      throw new NotFoundError(`Site with id ${siteId} not found`, 'SITE_NOT_FOUND');
    }
    return site;
  }

  private async validateBuilding(siteId: number, buildingId: number) {
    const building = await buildingService.findById(siteId, buildingId);
    if (!building) {
      throw new NotFoundError(`Building with id ${buildingId} not found in site ${siteId}`, 'BUILDING_NOT_FOUND');
    }
    return building;
  }

  async create(siteId: number, data: CreateAreaInput) {
    await this.validateSite(siteId);

    // Validate building exists if buildingId provided
    if (data.buildingId) {
      await this.validateBuilding(siteId, data.buildingId);
    }

    // Additional validation for scope
    if (data.scope === 'BUILDING' && !data.buildingId) {
      throw new BadRequestError('BUILDING scope requires buildingId', 'INVALID_SCOPE');
    }
    if (data.scope === 'SITE' && data.buildingId) {
      throw new BadRequestError('SITE scope cannot have buildingId', 'INVALID_SCOPE');
    }

    return this.repository.create(siteId, data);
  }

  async findAll(
    siteId: number,
    page: number,
    pageSize: number,
    filters?: {
      scope?: any;
      functionalSystem?: any;
      buildingId?: number;
      isActive?: boolean;
    },
    deviceIds: number[] | null = null,
  ) {
    await this.validateSite(siteId);
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, filters, deviceIds);
  }

  async findById(siteId: number, areaId: number, deviceIds: number[] | null = null) {
    await this.validateSite(siteId);
    const area = await this.repository.findById(siteId, areaId, deviceIds);
    if (!area) {
      throw new NotFoundError(`Area with id ${areaId} not found in site ${siteId}`, 'AREA_NOT_FOUND');
    }
    return area;
  }

  async update(siteId: number, areaId: number, data: UpdateAreaInput, deviceIds: number[] | null = null) {
    const currentArea = await this.findById(siteId, areaId, deviceIds);

    // Validate building exists if updating buildingId
    if (data.buildingId) {
      await this.validateBuilding(siteId, data.buildingId);
    }

    // Validate scope constraints if both scope and buildingId are being updated
    const finalScope = data.scope ?? currentArea.scope;
    const finalBuildingId = data.buildingId !== undefined ? data.buildingId : currentArea.buildingId;

    if (finalScope === 'BUILDING' && !finalBuildingId) {
      throw new BadRequestError('BUILDING scope requires buildingId', 'INVALID_SCOPE');
    }
    if (finalScope === 'SITE' && finalBuildingId) {
      throw new BadRequestError('SITE scope cannot have buildingId', 'INVALID_SCOPE');
    }

    const result = await this.repository.update(siteId, areaId, data);
    if (result.count === 0) {
      throw new NotFoundError(`Area with id ${areaId} not found`, 'AREA_NOT_FOUND');
    }
    return this.findById(siteId, areaId, deviceIds);
  }

  async delete(siteId: number, areaId: number) {
    await this.findById(siteId, areaId);
    return this.repository.softDelete(siteId, areaId);
  }
}

