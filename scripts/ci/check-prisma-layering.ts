import fs from 'fs';
import path from 'path';

export interface LayerViolation {
  file: string;
  line: number;
  rule: string;
  snippet: string;
}

/**
 * Dated exceptions for legacy pre-existing code outside the Phase 1-A5 RBAC/scoping refactor.
 * Note: rbac.seed.ts and rbac.deploy.ts are strictly NOT allowed here; their queries have been moved to repositories.
 */
export const DATED_EXCEPTIONS: Record<string, { date: string; reason: string }> = {
  'src/calculators/dg.calculator.ts': { date: '2026-10-05', reason: 'Pre-existing legacy calculator pending domain repository' },
  'src/calculators/energy-meter.calculator.ts': { date: '2026-10-05', reason: 'Pre-existing legacy calculator pending domain repository' },
  'src/calculators/pump.calculator.ts': { date: '2026-10-05', reason: 'Pre-existing legacy calculator pending domain repository' },
  'src/calculators/tank.calculator.ts': { date: '2026-10-05', reason: 'Pre-existing legacy calculator pending domain repository' },
  'src/calculators/temperature-humidity.calculator.ts': { date: '2026-10-05', reason: 'Pre-existing legacy calculator pending domain repository' },
  'src/consumer/event.processor.ts': { date: '2026-10-05', reason: 'Pre-existing background event processor pending repository' },
  'src/gateway/socket.gateway.ts': { date: '2026-10-05', reason: 'Pre-existing socket gateway pending repository migration' },
  'src/index.ts': { date: '2026-10-05', reason: 'Application root process lifecycle ($connect/$disconnect)' },
  'src/modules/aqi-deviation/aqi-deviation.service.ts': { date: '2026-10-05', reason: 'Pre-existing service pending dedicated repository' },
  'src/modules/asset/asset.service.ts': { date: '2026-10-05', reason: 'Pre-existing asset service pending Stage B repository refactor' },
  'src/modules/company/company.service.ts': { date: '2026-10-05', reason: 'Pre-existing company service pending dedicated repository' },
  'src/modules/device/device.controller.ts': { date: '2026-10-05', reason: 'Pre-existing controller pending service delegation' },
  'src/modules/device/device.service.ts': { date: '2026-10-05', reason: 'Pre-existing device service pending full repository migration' },
  'src/modules/device-rule/device_rule.controller.ts': { date: '2026-10-05', reason: 'Pre-existing device-rule controller pending service delegation' },
  'src/modules/device-rule/device_rule.service.ts': { date: '2026-10-05', reason: 'Pre-existing device-rule service pending repository' },
  'src/modules/dg/dg.service.ts': { date: '2026-10-05', reason: 'Pre-existing DG service pending dedicated repository' },
  'src/modules/identity/application/auth.service.ts': { date: '2026-10-05', reason: 'Pre-existing auth service pending identity repository' },
  'src/modules/identity/application/refresh-token.service.ts': { date: '2026-10-05', reason: 'Pre-existing refresh-token service pending identity repository' },
  'src/modules/identity/auth.controller.ts': { date: '2026-10-05', reason: 'Pre-existing auth controller pending service delegation' },
  'src/modules/raw-telemetry/raw-telemetry.controller.ts': { date: '2026-10-05', reason: 'Pre-existing telemetry controller pending service delegation' },
  'src/modules/report/report.service.ts': { date: '2026-10-05', reason: 'Pre-existing report service pending dedicated repository' },
  'src/modules/site/site.service.ts': { date: '2026-10-05', reason: 'Pre-existing site service pending site repository completion' },
  'src/modules/telemetry/telemetry.service.ts': { date: '2026-10-05', reason: 'Pre-existing telemetry service pending dedicated repository' },
  'src/modules/tenant/tenant.service.ts': { date: '2026-10-05', reason: 'Pre-existing tenant service pending complete repository migration' },
  'src/scheduler/telemetryRollup.ts': { date: '2026-10-05', reason: 'Pre-existing background scheduler job pending repository' },
  'src/scratch/backfill_aggregates.ts': { date: '2026-10-05', reason: 'Ad-hoc maintenance script' },
  'src/scratch/check_logs.ts': { date: '2026-10-05', reason: 'Ad-hoc diagnostic script' },
  'src/scratch/check_roles.ts': { date: '2026-10-05', reason: 'Ad-hoc diagnostic script' },
  'src/scratch/deep_dive.ts': { date: '2026-10-05', reason: 'Ad-hoc diagnostic script' },
  'src/scratch/diagnose_device_4.ts': { date: '2026-10-05', reason: 'Ad-hoc diagnostic script' },
  'src/scratch/inspect.ts': { date: '2026-10-05', reason: 'Ad-hoc diagnostic script' },
  'src/scratch/test-raw.ts': { date: '2026-10-05', reason: 'Ad-hoc diagnostic script' },
  'src/services/aggregation.service.ts': { date: '2026-10-05', reason: 'Pre-existing aggregation service pending repository' },
  'src/services/report.service.ts': { date: '2026-10-05', reason: 'Pre-existing report service pending repository' },
};

export function checkFileContent(filePath: string, content: string): LayerViolation[] {
  const violations: LayerViolation[] = [];
  const normalizedPath = filePath.replace(/\\/g, '/');

  // Repositories and prisma configuration are allowed to touch Prisma
  if (normalizedPath.endsWith('.repository.ts') || normalizedPath.endsWith('src/config/prisma.ts') || normalizedPath.endsWith('config/prisma.ts')) {
    return violations;
  }

  // Test suites are allowed
  if (normalizedPath.includes('/__tests__/') || normalizedPath.includes('/test/') || normalizedPath.endsWith('.test.ts')) {
    return violations;
  }

  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;
    const trimmed = line.trim();

    // Ignore comments
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
      continue;
    }

    // Rule 1: No import from config/prisma in non-repository files
    if (/from\s+['"][^'"]*config\/prisma['"]/.test(line)) {
      violations.push({
        file: filePath,
        line: lineNum,
        rule: 'IMPORT_CONFIG_PRISMA',
        snippet: trimmed,
      });
    }

    // Rule 2: No runtime Prisma/PrismaClient import from generated/prisma (only "import type" allowed)
    if (/from\s+['"][^'"]*generated\/prisma[^'"]*['"]/.test(line)) {
      const isTypeImport = /^\s*import\s+type\s+/.test(line);
      const importsPrismaRuntime = /\b(Prisma|PrismaClient)\b/.test(line);
      if (!isTypeImport && importsPrismaRuntime) {
        const hasIndividualType = /type\s+Prisma\b/.test(line);
        if (!hasIndividualType) {
          violations.push({
            file: filePath,
            line: lineNum,
            rule: 'RUNTIME_PRISMA_IMPORT',
            snippet: trimmed,
          });
        }
      }
    }

    // Rule 3: No direct transaction or raw queries outside repositories
    if (/\.\$transaction\(|\.\$queryRaw\(|\.\$executeRaw\(|\.\$queryRaw`|\.\$executeRaw`/.test(line)) {
      violations.push({
        file: filePath,
        line: lineNum,
        rule: 'DIRECT_PRISMA_TRANSACTION_OR_RAW',
        snippet: trimmed,
      });
    }

    // Rule 4: No prisma. or tx. calls outside repositories
    if (/\b(prisma|defaultPrisma|tx)\s*\.[a-zA-Z0-9_$]+/.test(line)) {
      violations.push({
        file: filePath,
        line: lineNum,
        rule: 'DIRECT_PRISMA_OR_TX_CALL',
        snippet: trimmed,
      });
    }
  }

  return violations;
}

export function scanDirectory(dir: string, baseDir = dir): LayerViolation[] {
  let allViolations: LayerViolation[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
        continue;
      }
      allViolations = allViolations.concat(scanDirectory(fullPath, baseDir));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      const content = fs.readFileSync(fullPath, 'utf-8');
      const violations = checkFileContent(fullPath, content);
      allViolations = allViolations.concat(violations);
    }
  }

  return allViolations;
}

export function runSelfTest(): boolean {
  console.log('🧪 Running check-prisma-layering fixture self-tests...');

  // Test 1: Service importing config/prisma must fail
  const badService1 = `
    import { prisma } from '../../config/prisma';
    export class BadService {
      async test() { return prisma.user.findMany(); }
    }
  `;
  const v1 = checkFileContent('src/modules/foo/foo.service.ts', badService1);
  if (v1.length < 2) {
    console.error('❌ Self-test failed: Did not catch config/prisma import and direct call in service');
    return false;
  }

  // Test 2: Service with import type { Prisma } must PASS
  const goodService = `
    import type { Prisma } from '../../generated/prisma/client';
    export class GoodService {
      async test(data: Prisma.UserWhereInput) { return data; }
    }
  `;
  const v2 = checkFileContent('src/modules/foo/foo.service.ts', goodService);
  if (v2.length !== 0) {
    console.error('❌ Self-test failed: Flagged allowed "import type { Prisma }"', v2);
    return false;
  }

  // Test 3: Service using .$transaction directly must fail
  const badService2 = `
    export class BadTxService {
      async run(client: any) { return client.$transaction([]); }
    }
  `;
  const v3 = checkFileContent('src/modules/foo/foo.service.ts', badService2);
  if (v3.length === 0) {
    console.error('❌ Self-test failed: Did not catch .$transaction in service');
    return false;
  }

  // Test 4: Service using tx.role.create directly must fail
  const badTxCall = `
    export class BadTxCallService {
      async run(tx: any) { return tx.role.create({ data: {} }); }
    }
  `;
  const v4 = checkFileContent('src/modules/foo/foo.service.ts', badTxCall);
  if (v4.length === 0) {
    console.error('❌ Self-test failed: Did not catch tx.role.create in service');
    return false;
  }

  // Test 5: Repository is allowed to use prisma
  const validRepo = `
    import { prisma } from '../../config/prisma';
    export class FooRepository {
      async find() { return prisma.foo.findMany(); }
    }
  `;
  const v5 = checkFileContent('src/modules/foo/foo.repository.ts', validRepo);
  if (v5.length !== 0) {
    console.error('❌ Self-test failed: Repository was incorrectly flagged', v5);
    return false;
  }

  // Test 6: Verify rbac.seed.ts and rbac.deploy.ts are NOT blanket-whitelisted in DATED_EXCEPTIONS
  if (DATED_EXCEPTIONS['src/modules/rbac/rbac.seed.ts'] || DATED_EXCEPTIONS['src/modules/rbac/rbac.deploy.ts']) {
    console.error('❌ Self-test failed: rbac.seed.ts or rbac.deploy.ts must NOT be whitelisted in DATED_EXCEPTIONS');
    return false;
  }

  console.log('✅ Self-test passed: All 6 fixture tests behaved as expected.');
  return true;
}

export function main() {
  const args = process.argv.slice(2);
  if (args.includes('--test')) {
    const passed = runSelfTest();
    process.exit(passed ? 0 : 1);
  }

  const srcDir = path.resolve(__dirname, '../../src');
  console.log(`🔍 Scanning directory for Prisma layering violations: ${srcDir}\n`);

  const rawViolations = scanDirectory(srcDir);
  const activeViolations: LayerViolation[] = [];

  for (const v of rawViolations) {
    const relPath = path.relative(path.resolve(__dirname, '../..'), v.file).replace(/\\/g, '/');
    if (DATED_EXCEPTIONS[relPath]) {
      // Allowed via explicit dated exception with reason
      continue;
    }
    activeViolations.push(v);
  }

  if (activeViolations.length === 0) {
    console.log(`✅ Perfect! No Prisma layering violations found across active modules (${Object.keys(DATED_EXCEPTIONS).length} legacy files listed with dated exceptions).`);
    process.exit(0);
  } else {
    console.log(`🚨 Found ${activeViolations.length} active Prisma layering violation(s):\n`);
    for (const v of activeViolations) {
      const relPath = path.relative(path.resolve(__dirname, '../..'), v.file).replace(/\\/g, '/');
      console.log(`  ${relPath}:${v.line} [${v.rule}]`);
      console.log(`    ${v.snippet}\n`);
    }
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}
