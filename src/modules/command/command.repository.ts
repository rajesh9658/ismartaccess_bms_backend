import { prisma } from '../../config/prisma';
import { ActionSource, CommandStatus } from '../../generated/prisma/client';

/**
 * Command repository - data access layer
 */
export class CommandRepository {
  async create(
    siteId: number,
    deviceId: number,
    fieldKey: string,
    commandValue: string,
    source: ActionSource,
    requestedByUserId?: string,
    sochiotPayload?: any,
    ipAddress?: string,
    userAgent?: string,
    metadata?: any
  ) {
    return prisma.deviceCommand.create({
      data: {
        siteId,
        deviceId,
        fieldKey,
        commandValue,
        source,
        requestedByUserId,
        sochiotPayload,
        ipAddress,
        userAgent,
        metadata,
        status: CommandStatus.SENT,
      },
    });
  }

  async updateStatus(
    commandId: number,
    status: CommandStatus,
    sochiotResponse?: any,
    errorMessage?: string
  ) {
    const data: any = { status };
    if (sochiotResponse) data.sochiotResponse = sochiotResponse;
    if (errorMessage) data.errorMessage = errorMessage;
    
    if (status === CommandStatus.ACKNOWLEDGED) {
      data.acknowledgedAt = new Date();
    } else if (status === CommandStatus.FAILED) {
      data.failedAt = new Date();
    }
    
    return prisma.deviceCommand.update({
      where: { id: commandId },
      data,
    });
  }

  async findAllByDevice(
    deviceId: number,
    skip: number,
    take: number,
    from?: Date,
    to?: Date,
    status?: CommandStatus
  ) {
    const where: any = { deviceId };
    if (from) where.sentAt = { ...where.sentAt, gte: from };
    if (to) where.sentAt = { ...where.sentAt, lte: to };
    if (status) where.status = status;
    
    const [data, total] = await Promise.all([
      prisma.deviceCommand.findMany({
        where,
        skip,
        take,
        orderBy: { sentAt: 'desc' },
      }),
      prisma.deviceCommand.count({ where }),
    ]);
    
    return { data, total };
  }

  async findById(commandId: number, deviceId?: number) {
    const where: any = { id: commandId };
    if (deviceId) where.deviceId = deviceId;
    
    return prisma.deviceCommand.findFirst({ where });
  }
}

