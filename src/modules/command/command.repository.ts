import { prisma } from '../../config/prisma';
import { ActionSource, CommandStatus, DeviceCommand, Prisma } from '../../generated/prisma/client';

export interface CreateCommandRecordInput {
  siteId: number;
  deviceId: number;
  fieldKey: string;
  commandValue: string;
  source: ActionSource;
  requestedByUserId?: string;
  sochiotPayload?: Prisma.InputJsonValue;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Prisma.InputJsonValue;
  idempotencyKey?: string;
}

/**
 * Command repository - data access layer
 */
export class CommandRepository {
  async createOrClaimIdempotent(
    input: CreateCommandRecordInput
  ): Promise<{ command: DeviceCommand; created: boolean }> {
    const data: Prisma.DeviceCommandUncheckedCreateInput = {
      siteId: input.siteId,
      deviceId: input.deviceId,
      fieldKey: input.fieldKey,
      commandValue: input.commandValue,
      source: input.source,
      requestedByUserId: input.requestedByUserId,
      sochiotPayload: input.sochiotPayload,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      metadata: input.metadata,
      idempotencyKey: input.idempotencyKey,
      status: CommandStatus.SENT,
    };

    if (!input.idempotencyKey) {
      const command = await prisma.deviceCommand.create({ data });
      return { command, created: true };
    }

    const existing = await prisma.deviceCommand.findUnique({
      where: {
        siteId_deviceId_idempotencyKey: {
          siteId: input.siteId,
          deviceId: input.deviceId,
          idempotencyKey: input.idempotencyKey,
        },
      },
    });
    if (existing) {
      return { command: existing, created: false };
    }

    try {
      const command = await prisma.deviceCommand.create({ data });
      return { command, created: true };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const winner = await prisma.deviceCommand.findUnique({
          where: {
            siteId_deviceId_idempotencyKey: {
              siteId: input.siteId,
              deviceId: input.deviceId,
              idempotencyKey: input.idempotencyKey,
            },
          },
        });
        if (winner) {
          return { command: winner, created: false };
        }
      }
      throw error;
    }
  }

  async updateStatus(
    commandId: number,
    status: CommandStatus,
    sochiotResponse?: Prisma.InputJsonValue | null,
    errorMessage?: string
  ) {
    const data: Prisma.DeviceCommandUncheckedUpdateManyInput = { status };
    if (sochiotResponse !== undefined && sochiotResponse !== null) {
      data.sochiotResponse = sochiotResponse;
    }
    if (errorMessage !== undefined) {
      data.errorMessage = errorMessage;
    }

    if (status === CommandStatus.ACKNOWLEDGED) {
      data.acknowledgedAt = new Date();
      data.failedAt = null;
      data.errorMessage = null;
    } else if (status === CommandStatus.FAILED) {
      data.failedAt = new Date();
    }

    if (status === CommandStatus.UNKNOWN) {
      return prisma.deviceCommand.updateMany({
        where: { id: commandId, status: CommandStatus.SENT },
        data,
      });
    }

    return prisma.deviceCommand.update({
      where: { id: commandId },
      data,
    });
  }

  async reconcileStaleSent(olderThan: Date): Promise<number> {
    const result = await prisma.deviceCommand.updateMany({
      where: {
        status: CommandStatus.SENT,
        sentAt: { lte: olderThan },
      },
      data: {
        status: CommandStatus.UNKNOWN,
        errorMessage: 'Command outcome unknown after interruption or timeout',
      },
    });
    return result.count;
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

