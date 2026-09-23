import { prisma } from '../../../config/prisma';
import { CreateWidgetInput, UpdateWidgetInput } from './widget.dto';
import { Prisma } from '../../../generated/prisma/client';

export class WidgetRepository {
  /**
   * Create a widget
   */
  async create(deviceId: number, data: CreateWidgetInput | (Partial<CreateWidgetInput> & { widgetId: string; displayName: string })) {
    return prisma.deviceWidget.create({
      data: {
        deviceId,
        widgetId: data.widgetId,
        displayName: data.displayName,
        bmsName: data.bmsName,
        moduleId: data.moduleId,
        eventId: data.eventId,
        eventKey: data.eventKey,
        isActive: data.isActive ?? true,
        telemetryType: data.telemetryType ?? 'ABSOLUTE',
        deviationRequired: data.deviationRequired ?? false,
        lowerValue: data.lowerValue,
        upperValue: data.upperValue,
        alarmRequired: data.alarmRequired ?? false,
        reportType: data.reportType ?? 'BOTH',
        samplingInterval: data.samplingInterval ?? 'MIN_15',
        downloadable: data.downloadable ?? true,
        firmware: data.firmware,
        dashboardView: data.dashboardView,
        parentWidgetId: data.parentWidgetId,
        parentSochiotId: data.parentSochiotId,
        deviceSochiotId: data.deviceSochiotId,
        moduleSochiotId: data.moduleSochiotId,
        locationSochiotId: data.locationSochiotId,
        installDate: data.installDate ? new Date(data.installDate) : undefined,
        installBy: data.installBy,
        visitDate: data.visitDate ? new Date(data.visitDate) : undefined,
        alarmConfig: data.alarmConfig as any,
        displayOrder: data.displayOrder ?? 0,
      },
    });
  }

  /**
   * Bulk create widgets
   */
  async bulkCreate(deviceId: number, widgets: (CreateWidgetInput | (Partial<CreateWidgetInput> & { widgetId: string; displayName: string }))[]) {
    const created = [];
    for (const widget of widgets) {
      const createdWidget = await this.create(deviceId, widget);
      created.push(createdWidget);
    }
    return created;
  }

  /**
   * Get all widgets for a device
   */
  async findByDeviceId(deviceId: number) {
    return prisma.deviceWidget.findMany({
      where: { deviceId },
      orderBy: { displayOrder: 'asc' },
    });
  }

  /**
   * Get active widgets for a device
   */
  async findActiveByDeviceId(deviceId: number) {
    return prisma.deviceWidget.findMany({
      where: { deviceId, isActive: true },
      orderBy: { displayOrder: 'asc' },
    });
  }

  /**
   * Get widget by ID
   */
  async findById(widgetId: number) {
    return prisma.deviceWidget.findUnique({
      where: { id: widgetId },
      include: {
        device: {
          select: {
            id: true,
            name: true,
            bmsDeviceId: true,
          },
        },
      },
    });
  }

  /**
   * Get widget by device and widget ID
   */
  async findByDeviceAndWidgetId(deviceId: number, widgetId: string) {
    return prisma.deviceWidget.findUnique({
      where: {
        deviceId_widgetId: {
          deviceId,
          widgetId,
        },
      },
    });
  }

  /**
   * Update widget
   */
  async update(widgetId: number, data: UpdateWidgetInput) {
    const updateData: any = { ...data };
    if (data.installDate) {
      updateData.installDate = new Date(data.installDate);
    }
    if (data.visitDate) {
      updateData.visitDate = new Date(data.visitDate);
    }
    if (data.alarmConfig) {
      updateData.alarmConfig = data.alarmConfig as any;
    }

    return prisma.deviceWidget.update({
      where: { id: widgetId },
      data: updateData,
    });
  }

  /**
   * Delete widget
   */
  async delete(widgetId: number) {
    return prisma.deviceWidget.delete({
      where: { id: widgetId },
    });
  }

  /**
   * Delete all widgets for a device
   */
  async deleteByDeviceId(deviceId: number) {
    return prisma.deviceWidget.deleteMany({
      where: { deviceId },
    });
  }

  /**
   * Get widget count for a device
   */
  async countByDeviceId(deviceId: number) {
    return prisma.deviceWidget.count({
      where: { deviceId },
    });
  }

  /**
   * Get widgets with pagination for a device
   */
  async findWithPagination(
    deviceId: number,
    skip: number,
    take: number,
    filters?: {
      isActive?: boolean;
      search?: string;
    }
  ) {
    const where: Prisma.DeviceWidgetWhereInput = {
      deviceId,
      ...(filters?.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters?.search && {
        OR: [
          { displayName: { contains: filters.search, mode: 'insensitive' } },
          { bmsName: { contains: filters.search, mode: 'insensitive' } },
          { widgetId: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      prisma.deviceWidget.findMany({
        where,
        skip,
        take,
        orderBy: { displayOrder: 'asc' },
      }),
      prisma.deviceWidget.count({ where }),
    ]);

    return { data, total };
  }
}