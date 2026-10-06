import { EnergyGroupRepository } from './energy-group.repository';
import { CreateEnergyGroupInput, UpdateEnergyGroupInput } from './energy-group.dto';
import { NotFoundError, ConflictError } from '../../common/errors/HttpErrors';
import { SiteService } from '../site/site.service';

const siteService = new SiteService();

/**
 * EnergyGroup service - business logic layer
 */
export class EnergyGroupService {
  private repository: EnergyGroupRepository;

  constructor() {
    this.repository = new EnergyGroupRepository();
  }

  private async validateSite(siteId: number) {
    const site = await siteService.findById(siteId);
    if (!site) {
      throw new NotFoundError(`Site with id ${siteId} not found`, 'SITE_NOT_FOUND');
    }
    return site;
  }

  private async validateUniqueName(siteId: number, name: string, excludeId?: number) {
    const existing = await this.repository.findByName(siteId, name);
    if (existing && (!excludeId || existing.id !== excludeId)) {
      throw new ConflictError(
        `Energy group with name "${name}" already exists in this site`,
        'DUPLICATE_GROUP_NAME'
      );
    }
  }

  async create(siteId: number, data: CreateEnergyGroupInput) {
    await this.validateSite(siteId);
    await this.validateUniqueName(siteId, data.name);
    return this.repository.create(siteId, data);
  }

  async findAll(siteId: number, page: number, pageSize: number, permittedDeviceIds?: number[]) {
    await this.validateSite(siteId);
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, permittedDeviceIds);
  }

  async findById(siteId: number, groupId: number, permittedDeviceIds?: number[]) {
    await this.validateSite(siteId);
    const group = await this.repository.findById(siteId, groupId, permittedDeviceIds);
    if (!group) {
      throw new NotFoundError(`Energy group with id ${groupId} not found in site ${siteId}`, 'GROUP_NOT_FOUND');
    }
    return group;
  }

  async update(siteId: number, groupId: number, data: UpdateEnergyGroupInput) {
    await this.findById(siteId, groupId);
    
    if (data.name) {
      await this.validateUniqueName(siteId, data.name, groupId);
    }
    
    const result = await this.repository.update(siteId, groupId, data);
    if (result.count === 0) {
      throw new NotFoundError(`Energy group with id ${groupId} not found`, 'GROUP_NOT_FOUND');
    }
    return this.findById(siteId, groupId);
  }

  async delete(siteId: number, groupId: number) {
    await this.findById(siteId, groupId);
    return this.repository.delete(siteId, groupId);
  }
}

