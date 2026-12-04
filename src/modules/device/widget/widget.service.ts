import { WidgetRepository } from './widget.repository';
import { CreateWidgetInput, UpdateWidgetInput, BulkCreateWidgetsInput, SyncWidgetsInput } from './widget.dto';
import { DeviceRepository } from '../device.repository';
import { NotFoundError, ConflictError } from '../../../common/errors/HttpErrors';
import { redisKey, safeRedisDel } from '../../../config/redis';
import logger from '../../../common/utils/logger';

const deviceRepository = new DeviceRepository();

async function validateDevice(deviceId: number) {
  const device = await deviceRepository.findById(deviceId);
  if (!device) {
    throw new NotFoundError(`Device ${deviceId} not found`, 'DEVICE_NOT_FOUND');
  }
  return device;
}

export class WidgetService {
  private repository: WidgetRepository;

  constructor() {
    this.repository = new WidgetRepository();
  }

  /**
   * Create a widget for a device
   */
  async create(deviceId: number, data: CreateWidgetInput, userId?: string) {
    // Validate device exists
    await validateDevice(deviceId);

    // Check if widget ID already exists
    const existing = await this.repository.findByDeviceAndWidgetId(deviceId, data.widgetId);
    if (existing) {
      throw new ConflictError(
        `Widget "${data.widgetId}" already exists for this device`,
        'DUPLICATE_WIDGET_ID'
      );
    }

    const widget = await this.repository.create(deviceId, data);

    // Invalidate cache
    await this.invalidateCache(deviceId);

    logger.info(`Widget created: ${widget.widgetId} for device ${deviceId}`, {
      userId,
      displayName: data.displayName,
    });

    return widget;
  }

  /**
   * Bulk create widgets for a device
   */
  async bulkCreate(deviceId: number, data: BulkCreateWidgetsInput, userId?: string) {
    await validateDevice(deviceId);

    // Check for duplicate widget IDs
    const widgetIds = data.widgets.map(w => w.widgetId);
    const duplicates = widgetIds.filter((id, index) => widgetIds.indexOf(id) !== index);
    if (duplicates.length > 0) {
      throw new ConflictError(
        `Duplicate widget IDs: ${duplicates.join(', ')}`,
        'DUPLICATE_WIDGET_IDS'
      );
    }

    // Check if any widget IDs already exist
    const existingWidgets = await Promise.all(
      data.widgets.map(w => this.repository.findByDeviceAndWidgetId(deviceId, w.widgetId))
    );
    const existingIds = existingWidgets.filter(w => w !== null).map(w => w!.widgetId);
    if (existingIds.length > 0) {
      throw new ConflictError(
        `Widgets already exist: ${existingIds.join(', ')}`,
        'WIDGETS_ALREADY_EXIST'
      );
    }

    const widgets = await this.repository.bulkCreate(deviceId, data.widgets);

    // Invalidate cache
    await this.invalidateCache(deviceId);

    logger.info(`Bulk created ${widgets.length} widgets for device ${deviceId}`, {
      userId,
    });

    return widgets;
  }

  /**
   * Get all widgets for a device
   */
  async findByDeviceId(deviceId: number) {
    await validateDevice(deviceId);
    return this.repository.findByDeviceId(deviceId);
  }

  /**
   * Get active widgets for a device
   */
  async findActiveByDeviceId(deviceId: number) {
    await validateDevice(deviceId);
    return this.repository.findActiveByDeviceId(deviceId);
  }

  /**
   * Get widget by ID
   */
  async findById(widgetId: number) {
    const widget = await this.repository.findById(widgetId);
    if (!widget) {
      throw new NotFoundError(`Widget ${widgetId} not found`, 'WIDGET_NOT_FOUND');
    }
    return widget;
  }

  /**
   * Get widget by device and widget ID
   */
  async findByDeviceAndWidgetId(deviceId: number, widgetId: string) {
    await validateDevice(deviceId);
    const widget = await this.repository.findByDeviceAndWidgetId(deviceId, widgetId);
    if (!widget) {
      throw new NotFoundError(
        `Widget "${widgetId}" not found for device ${deviceId}`,
        'WIDGET_NOT_FOUND'
      );
    }
    return widget;
  }

  /**
   * Update widget
   */
  async update(widgetId: number, data: UpdateWidgetInput, userId?: string) {
    const widget = await this.findById(widgetId);

    // If changing widget ID, check for conflicts
    if (data.widgetId && data.widgetId !== widget.widgetId) {
      const existing = await this.repository.findByDeviceAndWidgetId(
        widget.deviceId,
        data.widgetId
      );
      if (existing) {
        throw new ConflictError(
          `Widget "${data.widgetId}" already exists for this device`,
          'DUPLICATE_WIDGET_ID'
        );
      }
    }

    const updated = await this.repository.update(widgetId, data);

    // Invalidate cache
    await this.invalidateCache(widget.deviceId);

    logger.info(`Widget updated: ${updated.widgetId}`, {
      widgetId: widget.id,
      userId,
      changes: Object.keys(data),
    });

    return updated;
  }

  /**
   * Delete widget
   */
  async delete(widgetId: number, userId?: string) {
    const widget = await this.findById(widgetId);
    const deleted = await this.repository.delete(widgetId);

    // Invalidate cache
    await this.invalidateCache(widget.deviceId);

    logger.info(`Widget deleted: ${widget.widgetId}`, {
      deviceId: widget.deviceId,
      userId,
    });

    return deleted;
  }

  /**
   * Delete all widgets for a device
   */
  async deleteByDeviceId(deviceId: number, userId?: string) {
    await validateDevice(deviceId);
    const deleted = await this.repository.deleteByDeviceId(deviceId);

    // Invalidate cache
    await this.invalidateCache(deviceId);

    logger.info(`Deleted all widgets for device ${deviceId}`, {
      userId,
      count: deleted.count,
    });

    return deleted;
  }

  /**
   * Sync widgets from Sochiot
   */
  async syncFromSochiot(deviceId: number, data: SyncWidgetsInput, userId?: string) {
    await validateDevice(deviceId);

    // Delete existing widgets
    await this.repository.deleteByDeviceId(deviceId);

    // Create new widgets from Sochiot data
    const widgets = data.widgets.map((w, index) => ({
      widgetId: w.widgetId || `E${index + 1}`,
      displayName: w.displayName,
      bmsName: w.displayName,
      moduleId: w.moduleId,
      eventId: w.eventId,
      eventKey: w.eventKey,
      isActive: true,
      displayOrder: index,
    }));

    const created = await this.repository.bulkCreate(deviceId, widgets);

    // Invalidate cache
    await this.invalidateCache(deviceId);

    logger.info(`Synced ${created.length} widgets from Sochiot for device ${deviceId}`, {
      userId,
    });

    return created;
  }

  /**
   * Get widgets with pagination
   */
  async findWithPagination(
    deviceId: number,
    page: number,
    pageSize: number,
    filters?: {
      isActive?: boolean;
      search?: string;
    }
  ) {
    await validateDevice(deviceId);
    const skip = (page - 1) * pageSize;
    return this.repository.findWithPagination(deviceId, skip, pageSize, filters);
  }

  /**
   * Reorder widgets
   */
  async reorder(deviceId: number, widgetOrders: { widgetId: string; displayOrder: number }[], userId?: string) {
    await validateDevice(deviceId);

    for (const order of widgetOrders) {
      const widget = await this.repository.findByDeviceAndWidgetId(deviceId, order.widgetId);
      if (!widget) {
        throw new NotFoundError(
          `Widget "${order.widgetId}" not found for device ${deviceId}`,
          'WIDGET_NOT_FOUND'
        );
      }
      await this.repository.update(widget.id, { displayOrder: order.displayOrder });
    }

    // Invalidate cache
    await this.invalidateCache(deviceId);

    logger.info(`Widgets reordered for device ${deviceId}`, {
      userId,
      count: widgetOrders.length,
    });

    return this.findByDeviceId(deviceId);
  }

  /**
   * Invalidate cache
   */
  private async invalidateCache(deviceId: number) {
    await safeRedisDel(redisKey('widgets', String(deviceId)));
  }
}