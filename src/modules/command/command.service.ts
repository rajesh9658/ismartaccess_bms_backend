
import { CommandRepository } from './command.repository';
import { SendCommandInput } from './command.dto';
import { DeviceService } from '../device/device.service';
import { ProfileService } from '../profile/profile.service';
import { NotFoundError, BadRequestError } from '../../common/errors/HttpErrors';
import logger from '../../common/utils/logger';
import { ActionSource, CommandStatus, type Prisma } from '../../generated/prisma/client';

import { sendDeviceCommand } from '../../common/utils/api-client';

const deviceService = new DeviceService();
const profileService = new ProfileService();

function isDefinitiveFailure(error: unknown): boolean {
  const err = error as { status?: number; code?: string; hasResponse?: boolean } | null | undefined;
  if (typeof err?.status === 'number') {
    return err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429;
  }
  if (
    err?.hasResponse === false &&
    (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN')
  ) {
    return true;
  }
  return false;
}

/**
 * Command service - business logic layer
 * Always returns HTTP 200 - logs success/failure internally
 */
export class CommandService {
  private repository: CommandRepository;

  constructor(private readonly dispatchCommand = sendDeviceCommand) {
    this.repository = new CommandRepository();
  }

async sendCommand(
  siteId: number,
  deviceId: number,
  data: SendCommandInput,
  userId?: string,
  ipAddress?: string,
  userAgent?: string
) {
  try {
    const device = await deviceService.findById(siteId, deviceId);
    
    // Validate field is commandable
    const profile = device.profileId ? await profileService.findById(device.profileId) : null;
    const fieldMappings = (profile?.fieldMappings || {}) as Record<string, any>;
    const fieldDef = fieldMappings[data.fieldKey];
    
      if (!fieldDef || !fieldDef.isCommand) {
        throw new BadRequestError(`Field ${data.fieldKey} is not commandable`);
      }

      const setting = device.settings.find(s => s.sochiotFieldName === data.fieldKey);
      const moduleId = setting?.moduleId ?? 0;

      // Determine target sochiotDeviceId
      const ids = (device.sochiotDeviceIds as number[]) || [];
      const defaultId = ids[0] || 0;
      const meta = device.sochiotMeta as any;
      const modules = meta?.modules || [];
      const matchedModule = modules.find((m: any) => m.id === moduleId);
      const targetSochiotDeviceId = matchedModule?.sochiotDeviceId || defaultId;

      const { command, created } = await this.repository.createOrClaimIdempotent({
        siteId,
        deviceId,
        fieldKey: data.fieldKey,
        commandValue: data.commandValue,
        source: ActionSource.USER,
        requestedByUserId: userId,
        sochiotPayload: {
          sochiotDeviceId: targetSochiotDeviceId,
          moduleId,
          fieldKey: data.fieldKey,
          value: data.commandValue,
        },
        ipAddress,
        userAgent,
        metadata: data.metadata as Prisma.InputJsonValue | undefined,
        idempotencyKey: data.idempotencyKey,
      });

      if (!created) {
        if (command.fieldKey !== data.fieldKey || command.commandValue !== data.commandValue) {
          return {
            commandId: null,
            status: 'FAILED',
            error: 'Idempotency key already used with different command parameters',
          };
        }
        if (command.status === CommandStatus.ACKNOWLEDGED) {
          return {
            commandId: command.id,
            status: 'ACKNOWLEDGED',
            sochiotResponse: command.sochiotResponse,
          };
        }
        if (command.status === CommandStatus.FAILED) {
          return {
            commandId: command.id,
            status: 'FAILED',
            error: command.errorMessage ?? 'Command failed',
          };
        }
        if (command.status === CommandStatus.UNKNOWN) {
          return {
            commandId: command.id,
            status: 'UNKNOWN',
            error: command.errorMessage ?? 'Command outcome is unknown',
          };
        }
        return {
          commandId: command.id,
          status: 'SENT',
          message: 'Command is already in progress',
        };
      }

      try {
        // Send command via API Gateway
        const response = await this.dispatchCommand(
          targetSochiotDeviceId,
          moduleId,
          data.fieldKey,
          data.commandValue,
          undefined,
          {
            correlationId: `cmd-${command.id}`,
            idempotencyKey: data.idempotencyKey,
          }
        );

        await this.repository.updateStatus(command.id, CommandStatus.ACKNOWLEDGED, response);

        return {
          commandId: command.id,
          status: 'ACKNOWLEDGED',
          sochiotResponse: response,
        };
      } catch (cmdError) {
        const errorMessage = cmdError instanceof Error ? cmdError.message : String(cmdError);
        const status = isDefinitiveFailure(cmdError) ? CommandStatus.FAILED : CommandStatus.UNKNOWN;
        await this.repository.updateStatus(command.id, status, null, errorMessage);
        return {
          commandId: command.id,
          status,
          error: errorMessage,
        };
      }
  } catch (error) {
    logger.error('Command failed', error);
    return {
      commandId: null,
      status: 'FAILED',
      error: error instanceof Error ? error.message : 'Command failed',
    };
  }
}


  async reconcileStaleCommands(staleAfterMs = 30_000): Promise<number> {
    return this.repository.reconcileStaleSent(new Date(Date.now() - staleAfterMs));
  }

  async getCommandHistory(
    siteId: number,
    deviceId: number,
    page: number,
    pageSize: number,
    from?: Date,
    to?: Date,
    status?: any
  ) {
    await deviceService.findById(siteId, deviceId);
    const skip = (page - 1) * pageSize;
    return this.repository.findAllByDevice(deviceId, skip, pageSize, from, to, status);
  }

  async getCommandById(siteId: number, deviceId: number, commandId: number) {
    await deviceService.findById(siteId, deviceId);
    const command = await this.repository.findById(commandId, deviceId);
    if (!command) {
      throw new NotFoundError(`Command with id ${commandId} not found`, 'COMMAND_NOT_FOUND');
    }
    return command;
  }
}

