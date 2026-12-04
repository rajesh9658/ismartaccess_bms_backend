import assert from 'node:assert/strict';
import { Prisma, ReportScope, ReportStatus, ReportType, CommandStatus } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { SiteService } from '../modules/site/site.service';
import { ReportService } from '../modules/report/report.service';
import { ReportRepository } from '../modules/report/report.repository';
import { DeviceService } from '../modules/device/device.service';
import { ProfileService } from '../modules/profile/profile.service';
import { CommandService } from '../modules/command/command.service';
import { CommandController } from '../modules/command/command.controller';
import { GatewayRequestError } from '../common/utils/api-client';

interface StoredReport {
  id: number;
  siteId: number;
  title: string;
  reportType: ReportType;
  scope: ReportScope;
  status: ReportStatus;
  scopeEntityId: string;
  periodStart: Date;
  periodEnd: Date;
  generatedData: unknown;
  pdfUrl: string | null;
  generatedAt: Date | null;
  errorMessage: string | null;
  jobToken: string | null;
  jobLeaseUntil: Date | null;
  jobAttempts: number;
  updatedAt: Date;
}

interface StoredCommand {
  id: number;
  siteId: number;
  deviceId: number;
  fieldKey: string;
  commandValue: string;
  status: CommandStatus;
  sentAt: Date;
  acknowledgedAt: Date | null;
  failedAt: Date | null;
  errorMessage: string | null;
  sochiotPayload: unknown;
  sochiotResponse: unknown;
  idempotencyKey: string | null;
}

async function testReportRecoveryAndArtifacts() {
  const reports = new Map<number, StoredReport>();
  const artifacts = new Map<number, Uint8Array>();
  const reportDevices = new Map<number, number[]>();
  let nextReportId = 1;

  const matchesWhere = (r: StoredReport, where: any): boolean => {
    if (!where) return true;
    if (where.id !== undefined && r.id !== where.id) return false;
    if (where.siteId !== undefined && r.siteId !== where.siteId) return false;
    if (where.jobToken !== undefined && r.jobToken !== where.jobToken) return false;
    if (where.status !== undefined && r.status !== where.status) return false;
    if (where.jobAttempts?.gte !== undefined && r.jobAttempts < where.jobAttempts.gte) return false;
    if (where.OR && Array.isArray(where.OR)) {
      const ok = where.OR.some((branch: any) => {
        if ('jobLeaseUntil' in branch && branch.jobLeaseUntil === null) return r.jobLeaseUntil === null;
        if (branch.jobLeaseUntil?.lte) return r.jobLeaseUntil !== null && r.jobLeaseUntil <= branch.jobLeaseUntil.lte;
        return false;
      });
      if (!ok) return false;
    }
    return true;
  };

  Object.assign(SiteService.prototype, {
    findById: async (siteId: number) => ({ id: siteId, name: `Site ${siteId}` }),
  });

  Object.assign(prisma.device, {
    findMany: async () => [],
  });
  Object.assign(prisma.telemetrySnapshot, {
    findMany: async () => [],
  });

  const reportDelegate = {
    create: async ({ data }: { data: any }) => {
      const row: StoredReport = {
        id: nextReportId++,
        siteId: data.siteId,
        title: data.title,
        reportType: data.reportType,
        scope: data.scope,
        status: ReportStatus.PENDING,
        scopeEntityId: data.scopeEntityId,
        periodStart: new Date(data.periodStart),
        periodEnd: new Date(data.periodEnd),
        generatedData: null,
        pdfUrl: null,
        generatedAt: null,
        errorMessage: null,
        jobToken: null,
        jobLeaseUntil: null,
        jobAttempts: 0,
        updatedAt: new Date(),
      };
      reports.set(row.id, row);
      return { ...row };
    },
    findFirst: async ({ where }: { where: any }) => {
      for (const r of reports.values()) {
        if (r.id === where.id && r.siteId === where.siteId) {
          return { ...r, devices: (reportDevices.get(r.id) || []).map(deviceId => ({ deviceId })) };
        }
      }
      return null;
    },
    updateMany: async ({ where, data }: { where: any; data: any }) => {
      let count = 0;
      for (const r of reports.values()) {
        if (matchesWhere(r, where)) {
          Object.assign(r, data);
          count++;
        }
      }
      return { count };
    },
    deleteMany: async ({ where }: { where: any }) => {
      let count = 0;
      for (const [id, r] of reports.entries()) {
        if (matchesWhere(r, where)) {
          reports.delete(id);
          artifacts.delete(id);
          reportDevices.delete(id);
          count++;
        }
      }
      return { count };
    },
  };

  const artifactDelegate = {
    upsert: async ({ where, create }: { where: { reportId: number }; create: { reportId: number; pdf: Uint8Array } }) => {
      artifacts.set(where.reportId, create.pdf);
      return { reportId: where.reportId, pdf: create.pdf };
    },
    findFirst: async ({ where }: { where: { reportId: number; report: { siteId: number; status: ReportStatus } } }) => {
      const r = reports.get(where.reportId);
      const pdf = artifacts.get(where.reportId);
      if (!r || !pdf || r.siteId !== where.report.siteId || r.status !== where.report.status) return null;
      return { pdf };
    },
  };

  Object.assign(prisma.report, reportDelegate);
  Object.assign(prisma.reportArtifact, artifactDelegate);
  Object.assign(prisma, {
    $queryRaw: async (_sql: TemplateStringsArray, _max: number, now: Date, token: string, leaseUntil: Date, now2: Date) => {
      const candidates = [...reports.values()]
        .filter(r => r.jobAttempts < 3 && (r.status === ReportStatus.PENDING || (r.status === ReportStatus.GENERATING && (!r.jobLeaseUntil || r.jobLeaseUntil <= now))))
        .sort((a, b) => a.id - b.id);
      const target = candidates[0];
      if (!target) return [];
      target.status = ReportStatus.GENERATING;
      target.jobToken = token;
      target.jobLeaseUntil = leaseUntil;
      target.jobAttempts += 1;
      target.updatedAt = now2;
      return [{ id: target.id, siteId: target.siteId, jobToken: token }];
    },
    $transaction: async (fn: (tx: any) => Promise<boolean>) => {
      return fn({
        report: reportDelegate,
        reportArtifact: artifactDelegate,
        reportDevice: {
          deleteMany: async ({ where }: { where: { reportId: number } }) => {
            reportDevices.delete(where.reportId);
          },
          createMany: async ({ data }: { data: Array<{ reportId: number; deviceId: number }> }) => {
            if (data.length > 0) {
              reportDevices.set(data[0].reportId, data.map(d => d.deviceId));
            }
          },
        },
      });
    },
  });

  // 1. Restart recovery: report stranded in GENERATING with expired lease
  reports.set(100, {
    id: 100,
    siteId: 7,
    title: 'Recovered Report',
    reportType: ReportType.DAILY,
    scope: ReportScope.SITE,
    status: ReportStatus.GENERATING,
    scopeEntityId: '7',
    periodStart: new Date('2026-12-01T00:00:00.000Z'),
    periodEnd: new Date('2026-12-02T00:00:00.000Z'),
    generatedData: null,
    pdfUrl: null,
    generatedAt: null,
    errorMessage: null,
    jobToken: 'crashed-worker-token',
    jobLeaseUntil: new Date(Date.now() - 60_000),
    jobAttempts: 1,
    updatedAt: new Date(Date.now() - 60_000),
  });

  const workerA = new ReportService();
  const workerB = new ReportService();

  // Competing claim check: only one worker claims report 100
  const repo = new ReportRepository();
  const [c1, c2] = await Promise.all([repo.claimNext(), repo.claimNext()]);
  assert.equal([c1, c2].filter(Boolean).length, 1, 'Only one worker wins the claim');
  const activeClaim = (c1 || c2)!;
  assert.equal(activeClaim.id, 100);

  // Simulate lease expiry -> worker B reclaims and finishes -> stale worker A finish is fenced out
  reports.get(100)!.jobLeaseUntil = new Date(Date.now() - 1000);
  const reclaimed = await repo.claimNext();
  assert(reclaimed && reclaimed.jobToken !== activeClaim.jobToken, 'Expired claim is reclaimed with new token');

  const secondPdf = Buffer.from('%PDF-1.4\nsecond-worker');
  assert.equal(await repo.finishClaim(reclaimed, { ok: true }, secondPdf, []), true);
  assert.equal(await repo.finishClaim(activeClaim, { stale: true }, Buffer.from('%PDF-stale'), []), false, 'Stale claim is fenced out');
  await repo.failClaim(activeClaim, 'stale failure');
  assert.equal(reports.get(100)!.status, ReportStatus.READY, 'Stale failClaim does not overwrite READY');

  // Alternate instance downloads shared PDF artifact from PostgreSQL
  const download = await workerB.downloadPDF(7, 100);
  assert.equal(download.title, 'Recovered Report');
  assert.equal(download.pdf.toString(), '%PDF-1.4\nsecond-worker');

  // 2. End-to-end PDFKit render through processNextReport + cross-replica download + delete
  reports.clear();
  artifacts.clear();
  const created = await repo.create({
    siteId: 7,
    title: 'Site Daily PDF',
    reportType: ReportType.DAILY,
    scope: ReportScope.SITE,
    scopeEntityId: '7',
    periodStart: '2026-12-01T00:00:00.000Z',
    periodEnd: '2026-12-02T00:00:00.000Z',
  });
  assert.equal(await workerA.processNextReport(), true);
  assert.equal(reports.get(created.id)!.status, ReportStatus.READY);
  assert.equal(reports.get(created.id)!.pdfUrl, `/api/v1/sites/7/reports/${created.id}/download`);
  const rendered = await workerB.downloadPDF(7, created.id);
  assert(rendered.pdf.subarray(0, 5).toString() === '%PDF-', 'Stored artifact is a valid PDF');

  await workerB.deleteReport(7, created.id);
  await assert.rejects(workerA.downloadPDF(7, created.id), /not found/i);

  // 3. Max-attempts exhaustion marks permanently interrupted report as FAILED
  reports.set(200, {
    id: 200,
    siteId: 7,
    title: 'Poison Report',
    reportType: ReportType.DAILY,
    scope: ReportScope.SITE,
    status: ReportStatus.GENERATING,
    scopeEntityId: '7',
    periodStart: new Date('2026-12-01T00:00:00.000Z'),
    periodEnd: new Date('2026-12-02T00:00:00.000Z'),
    generatedData: null,
    pdfUrl: null,
    generatedAt: null,
    errorMessage: null,
    jobToken: 'dead-token',
    jobLeaseUntil: new Date(Date.now() - 1000),
    jobAttempts: 3,
    updatedAt: new Date(),
  });
  assert.equal(await workerA.processNextReport(), false);
  assert.equal(reports.get(200)!.status, ReportStatus.FAILED);
  assert.equal(reports.get(200)!.jobToken, null);
}

async function testCommandIdempotencyAndAmbiguousOutcomes() {
  const commands = new Map<number, StoredCommand>();
  let nextCmdId = 1;

  Object.assign(DeviceService.prototype, {
    findById: async (siteId: number, deviceId: number) => ({
      id: deviceId,
      siteId,
      profileId: 1,
      sochiotDeviceIds: [501],
      sochiotMeta: { modules: [{ id: 99, sochiotDeviceId: 501 }] },
      settings: [{ sochiotFieldName: 'RELAY', moduleId: 99 }],
    }),
  });
  Object.assign(ProfileService.prototype, {
    findById: async () => ({ fieldMappings: { RELAY: { isCommand: true } } }),
  });

  Object.assign(prisma.deviceCommand, {
    findUnique: async ({ where }: { where: { siteId_deviceId_idempotencyKey?: { siteId: number; deviceId: number; idempotencyKey: string } } }) => {
      const key = where.siteId_deviceId_idempotencyKey;
      if (!key) return null;
      for (const c of commands.values()) {
        if (c.siteId === key.siteId && c.deviceId === key.deviceId && c.idempotencyKey === key.idempotencyKey) {
          return { ...c };
        }
      }
      return null;
    },
    create: async ({ data }: { data: any }) => {
      if (data.idempotencyKey) {
        for (const c of commands.values()) {
          if (c.siteId === data.siteId && c.deviceId === data.deviceId && c.idempotencyKey === data.idempotencyKey) {
            throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
              code: 'P2002',
              clientVersion: '7.8.0',
            });
          }
        }
      }
      const row: StoredCommand = {
        id: nextCmdId++,
        siteId: data.siteId,
        deviceId: data.deviceId,
        fieldKey: data.fieldKey,
        commandValue: data.commandValue,
        status: data.status,
        sentAt: new Date(),
        acknowledgedAt: null,
        failedAt: null,
        errorMessage: null,
        sochiotPayload: data.sochiotPayload ?? null,
        sochiotResponse: null,
        idempotencyKey: data.idempotencyKey ?? null,
      };
      commands.set(row.id, row);
      return { ...row };
    },
    update: async ({ where, data }: { where: { id: number }; data: any }) => {
      const row = commands.get(where.id)!;
      Object.assign(row, data);
      return { ...row };
    },
    updateMany: async ({ where, data }: { where: any; data: any }) => {
      let count = 0;
      for (const row of commands.values()) {
        if (where.id !== undefined && row.id !== where.id) continue;
        if (where.status !== undefined && row.status !== where.status) continue;
        if (where.sentAt?.lte && row.sentAt > where.sentAt.lte) continue;
        Object.assign(row, data);
        count++;
      }
      return { count };
    },
  });

  let sendCalls = 0;
  let lastOptions: { correlationId?: string; idempotencyKey?: string } | undefined;
  let dispatchImpl: (
    sochiotDeviceId: number,
    moduleId: number,
    fieldKey: string,
    value: string,
    token?: string,
    options?: { correlationId?: string; idempotencyKey?: string }
  ) => Promise<unknown> = async (_sochiotDeviceId, _moduleId, _fieldKey, _value, _token, options) => {
    sendCalls++;
    lastOptions = options;
    return { ok: true };
  };

  const service = new CommandService((...args) => dispatchImpl(...args));

  // 1. Idempotent command execution and replay
  const first = await service.sendCommand(7, 10, { fieldKey: 'RELAY', commandValue: 'ON', idempotencyKey: 'idem-1' });
  assert.equal(first.status, 'ACKNOWLEDGED');
  assert.equal(sendCalls, 1);
  assert.equal(lastOptions?.correlationId, `cmd-${first.commandId}`);
  assert.equal(lastOptions?.idempotencyKey, 'idem-1');

  const replay = await service.sendCommand(7, 10, { fieldKey: 'RELAY', commandValue: 'ON', idempotencyKey: 'idem-1' });
  assert.equal(replay.commandId, first.commandId);
  assert.equal(replay.status, 'ACKNOWLEDGED');
  assert.equal(sendCalls, 1, 'Idempotent replay must not re-send upstream');

  const mismatch = await service.sendCommand(7, 10, { fieldKey: 'RELAY', commandValue: 'OFF', idempotencyKey: 'idem-1' });
  assert.equal(mismatch.status, 'FAILED');
  assert.equal(mismatch.commandId, null);
  assert.equal(sendCalls, 1);

  // 2. Timeout / 5xx -> UNKNOWN; 4xx / ECONNREFUSED -> FAILED
  dispatchImpl = async () => {
    throw new GatewayRequestError('timeout of 10000ms exceeded', { code: 'ECONNABORTED', hasResponse: false });
  };
  const timedOut = await service.sendCommand(7, 10, { fieldKey: 'RELAY', commandValue: 'ON', idempotencyKey: 'idem-timeout' });
  assert.equal(timedOut.status, 'UNKNOWN');
  assert.equal(commands.get(timedOut.commandId!)!.status, CommandStatus.UNKNOWN);

  const replayedUnknown = await service.sendCommand(7, 10, { fieldKey: 'RELAY', commandValue: 'ON', idempotencyKey: 'idem-timeout' });
  assert.equal(replayedUnknown.status, 'UNKNOWN');
  assert.equal(replayedUnknown.commandId, timedOut.commandId);

  dispatchImpl = async () => {
    throw new GatewayRequestError('Bad Gateway', { status: 502, hasResponse: true });
  };
  const badGateway = await service.sendCommand(7, 10, { fieldKey: 'RELAY', commandValue: 'ON' });
  assert.equal(badGateway.status, 'UNKNOWN');

  dispatchImpl = async () => {
    throw new GatewayRequestError('Invalid command value', { status: 400, hasResponse: true });
  };
  const rejected = await service.sendCommand(7, 10, { fieldKey: 'RELAY', commandValue: 'INVALID' });
  assert.equal(rejected.status, 'FAILED');
  assert(commands.get(rejected.commandId!)!.failedAt instanceof Date);

  dispatchImpl = async () => {
    throw new GatewayRequestError('connect ECONNREFUSED', { code: 'ECONNREFUSED', hasResponse: false });
  };
  const refused = await service.sendCommand(7, 10, { fieldKey: 'RELAY', commandValue: 'ON' });
  assert.equal(refused.status, 'FAILED');

  // 3. Stale SENT reconciliation after restart
  const staleId = nextCmdId++;
  commands.set(staleId, {
    id: staleId,
    siteId: 7,
    deviceId: 10,
    fieldKey: 'RELAY',
    commandValue: 'ON',
    status: CommandStatus.SENT,
    sentAt: new Date(Date.now() - 60_000),
    acknowledgedAt: null,
    failedAt: null,
    errorMessage: null,
    sochiotPayload: null,
    sochiotResponse: null,
    idempotencyKey: null,
  });
  const freshId = nextCmdId++;
  commands.set(freshId, {
    id: freshId,
    siteId: 7,
    deviceId: 10,
    fieldKey: 'RELAY',
    commandValue: 'ON',
    status: CommandStatus.SENT,
    sentAt: new Date(),
    acknowledgedAt: null,
    failedAt: null,
    errorMessage: null,
    sochiotPayload: null,
    sochiotResponse: null,
    idempotencyKey: null,
  });

  const reconciled = await service.reconcileStaleCommands(30_000);
  assert.equal(reconciled, 1);
  assert.equal(commands.get(staleId)!.status, CommandStatus.UNKNOWN);
  assert.equal(commands.get(freshId)!.status, CommandStatus.SENT);

  // 4. Controller extracts Idempotency-Key header and rejects conflicting keys
  let conflictErr: unknown;
  await new Promise<void>(resolve => {
    CommandController.send(
      {
        params: { siteId: '7', deviceId: '10' },
        body: { fieldKey: 'RELAY', commandValue: 'ON', idempotencyKey: 'body-key' },
        header: (name: string) => (name.toLowerCase() === 'idempotency-key' ? 'header-key' : undefined),
        headers: {},
        ip: '127.0.0.1',
      } as any,
      {} as any,
      (err?: unknown) => {
        conflictErr = err;
        resolve();
      }
    );
  });
  assert(conflictErr instanceof Error && /conflicting idempotency/i.test(conflictErr.message));
}

async function run() {
  await testReportRecoveryAndArtifacts();
  await testCommandIdempotencyAndAmbiguousOutcomes();
  console.log('Report job recovery, shared artifacts, command idempotency and ambiguous outcome checks passed');
}

run().then(() => process.exit(0), error => {
  console.error(error);
  process.exit(1);
});
