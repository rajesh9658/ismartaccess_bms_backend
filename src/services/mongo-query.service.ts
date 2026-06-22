import { DeviceEventModel } from '../mongo/models/deviceEvent.model';
import logger from '../common/utils/logger';

export class MongoQueryService {
  /**
   * Fetch raw telemetry events from MongoDB for a list of module IDs within a time range.
   */
  async fetchEventsByModules(
    moduleIds: number[],
    startDate: Date,
    endDate: Date
  ): Promise<any[]> {
    try {
      if (moduleIds.length === 0) {
        return [];
      }

      logger.debug(`Querying MongoDB events for modules: [${moduleIds.join(', ')}] in range: [${startDate.toISOString()} - ${endDate.toISOString()}]`);

      // Query MongoDB using module_id and createdAt
      const events = await DeviceEventModel.find({
        module_id: { $in: moduleIds },
        createdAt: { $gte: startDate, $lte: endDate },
      } as any)
        .sort({ createdAt: 1 })
        .lean();

      logger.debug(`Found ${events.length} MongoDB events for specified modules.`);
      return events;
    } catch (error) {
      logger.error('Failed to query MongoDB telemetry events:', error);
      throw error;
    }
  }

  /**
   * Fetch raw telemetry events for a single module ID.
   */
  async fetchEventsByModule(
    moduleId: number,
    startDate: Date,
    endDate: Date
  ): Promise<any[]> {
    return this.fetchEventsByModules([moduleId], startDate, endDate);
  }
}
