import { env } from '../../config/env';
import { EngineCallerContext, requestEngine } from './engine-http.client';

export interface ConfigHardwareModel {
  id: string;
  name: string;
  vendor?: string;
  protocol?: string;
  [key: string]: unknown;
}

export interface ConfigDeviceTemplate {
  id: string;
  name: string;
  category?: string;
  hardwareModelId?: string;
  version?: number;
  tags?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface ConfigTagDefinition {
  id: string;
  key: string;
  name: string;
  unit?: string;
  dataType?: string;
  latestRevision?: number;
  [key: string]: unknown;
}

export interface ConfigGatewayDetail {
  id: string;
  siteId: number;
  tenantId?: string;
  name?: string;
  identityState: string;
  onlineState: string;
  configurationState: string;
  [key: string]: unknown;
}

export interface ConfigRs485Bus {
  id: string;
  gatewayId: string;
  portName?: string;
  baudRate?: number;
  [key: string]: unknown;
}

export interface ConfigModbusDevice {
  id: string;
  gatewayId: string;
  busId?: string;
  slaveId?: number;
  bmsDeviceId?: number;
  [key: string]: unknown;
}

export interface ConfigDevicePlacement {
  siteId: number;
  deviceId: number;
  assetId?: string | null;
  buildingId?: string | null;
  areaId?: number | null;
  [key: string]: unknown;
}

export interface ConfigReleaseSummary {
  id: string;
  gatewayId: string;
  version?: number;
  status: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface ConfigReleaseDetail extends ConfigReleaseSummary {
  manifest?: Record<string, unknown>;
  diff?: Record<string, unknown>;
}

export interface ConfigDeploymentStatus {
  releaseId: string;
  status: string;
  appliedAt?: string | null;
  error?: string | null;
  [key: string]: unknown;
}

export class ConfigEngineClient {
  private getBaseUrl(): string | undefined {
    return env.CONFIG_ENGINE_BASE_URL;
  }

  private withServiceAuth(ctx?: EngineCallerContext): EngineCallerContext {
    return {
      ...ctx,
      serviceApiKey: ctx?.serviceApiKey ?? env.CONFIG_ENGINE_API_KEY,
    };
  }

  // --- Catalog ---
  listHardwareModels(ctx: EngineCallerContext, query?: Record<string, unknown>) {
    return requestEngine<ConfigHardwareModel[]>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: '/api/config/v1/catalog/hardware-models',
      query,
      ctx: this.withServiceAuth(ctx),
    });
  }

  listDeviceTemplates(ctx: EngineCallerContext, query?: Record<string, unknown>) {
    return requestEngine<ConfigDeviceTemplate[]>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: '/api/config/v1/catalog/device-templates',
      query,
      ctx: this.withServiceAuth(ctx),
    });
  }

  getDeviceTemplate(ctx: EngineCallerContext, templateId: string) {
    return requestEngine<ConfigDeviceTemplate>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/catalog/device-templates/${encodeURIComponent(templateId)}`,
      ctx: this.withServiceAuth(ctx),
    });
  }

  listTagDefinitions(ctx: EngineCallerContext, query?: Record<string, unknown>) {
    return requestEngine<ConfigTagDefinition[]>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: '/api/config/v1/catalog/tags',
      query,
      ctx: this.withServiceAuth(ctx),
    });
  }

  getTagRevisions(ctx: EngineCallerContext, tagId: string) {
    return requestEngine<Array<Record<string, unknown>>>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/catalog/tags/${encodeURIComponent(tagId)}/revisions`,
      ctx: this.withServiceAuth(ctx),
    });
  }

  // --- Commissioning & Registry ---
  listGateways(ctx: EngineCallerContext, siteId: number, query?: Record<string, unknown>) {
    return requestEngine<ConfigGatewayDetail[]>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/sites/${siteId}/gateways`,
      query,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  claimGateway(ctx: EngineCallerContext, siteId: number, payload: Record<string, unknown>) {
    return requestEngine<ConfigGatewayDetail>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'POST',
      path: `/api/config/v1/sites/${siteId}/gateways/claims`,
      body: payload,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  approveGateway(ctx: EngineCallerContext, siteId: number, gatewayId: string, payload?: Record<string, unknown>) {
    return requestEngine<ConfigGatewayDetail>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'POST',
      path: `/api/config/v1/sites/${siteId}/gateways/${encodeURIComponent(gatewayId)}/approve`,
      body: payload ?? {},
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  getGatewayDetail(ctx: EngineCallerContext, siteId: number, gatewayId: string) {
    return requestEngine<ConfigGatewayDetail>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/sites/${siteId}/gateways/${encodeURIComponent(gatewayId)}`,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  listRs485Buses(ctx: EngineCallerContext, siteId: number, gatewayId: string) {
    return requestEngine<ConfigRs485Bus[]>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/sites/${siteId}/gateways/${encodeURIComponent(gatewayId)}/buses`,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  upsertRs485Bus(ctx: EngineCallerContext, siteId: number, gatewayId: string, payload: Record<string, unknown>) {
    return requestEngine<ConfigRs485Bus>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'PUT',
      path: `/api/config/v1/sites/${siteId}/gateways/${encodeURIComponent(gatewayId)}/buses`,
      body: payload,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  listModbusDevices(ctx: EngineCallerContext, siteId: number, gatewayId: string) {
    return requestEngine<ConfigModbusDevice[]>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/sites/${siteId}/gateways/${encodeURIComponent(gatewayId)}/modbus-devices`,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  upsertModbusDevice(ctx: EngineCallerContext, siteId: number, gatewayId: string, payload: Record<string, unknown>) {
    return requestEngine<ConfigModbusDevice>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'PUT',
      path: `/api/config/v1/sites/${siteId}/gateways/${encodeURIComponent(gatewayId)}/modbus-devices`,
      body: payload,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  getDevicePlacement(ctx: EngineCallerContext, siteId: number, deviceId: number) {
    return requestEngine<ConfigDevicePlacement>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/sites/${siteId}/devices/${deviceId}/placement`,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  putDevicePlacement(
    ctx: EngineCallerContext,
    siteId: number,
    deviceId: number,
    payload: Record<string, unknown>
  ) {
    return requestEngine<ConfigDevicePlacement>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'PUT',
      path: `/api/config/v1/sites/${siteId}/devices/${deviceId}/placement`,
      body: payload,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  // --- Releases ---
  previewRelease(ctx: EngineCallerContext, siteId: number, gatewayId: string, payload?: Record<string, unknown>) {
    return requestEngine<Record<string, unknown>>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'POST',
      path: `/api/config/v1/sites/${siteId}/gateways/${encodeURIComponent(gatewayId)}/releases/preview`,
      body: payload ?? {},
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  publishRelease(ctx: EngineCallerContext, siteId: number, gatewayId: string, payload?: Record<string, unknown>) {
    return requestEngine<ConfigReleaseDetail>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'POST',
      path: `/api/config/v1/sites/${siteId}/gateways/${encodeURIComponent(gatewayId)}/releases/publish`,
      body: payload ?? {},
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  listReleases(ctx: EngineCallerContext, siteId: number, gatewayId: string, query?: Record<string, unknown>) {
    return requestEngine<ConfigReleaseSummary[]>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/sites/${siteId}/gateways/${encodeURIComponent(gatewayId)}/releases`,
      query,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  getReleaseDetail(ctx: EngineCallerContext, siteId: number, releaseId: string) {
    return requestEngine<ConfigReleaseDetail>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/sites/${siteId}/releases/${encodeURIComponent(releaseId)}`,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  resendRelease(ctx: EngineCallerContext, siteId: number, releaseId: string) {
    return requestEngine<ConfigDeploymentStatus>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'POST',
      path: `/api/config/v1/sites/${siteId}/releases/${encodeURIComponent(releaseId)}/resend`,
      body: {},
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  rollbackRelease(ctx: EngineCallerContext, siteId: number, releaseId: string, payload?: Record<string, unknown>) {
    return requestEngine<ConfigReleaseDetail>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'POST',
      path: `/api/config/v1/sites/${siteId}/releases/${encodeURIComponent(releaseId)}/rollback`,
      body: payload ?? {},
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  getDeploymentStatus(ctx: EngineCallerContext, siteId: number, releaseId: string) {
    return requestEngine<ConfigDeploymentStatus>({
      engineName: 'CONFIG_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/config/v1/sites/${siteId}/releases/${encodeURIComponent(releaseId)}/status`,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }
}

export const configEngineClient = new ConfigEngineClient();
