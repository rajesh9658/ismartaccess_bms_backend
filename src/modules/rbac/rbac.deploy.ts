import { prisma } from '../../config/prisma';
import logger from '../../common/utils/logger';
import { seedRbac } from './rbac.seed';
import { permissionResolver } from './permission-resolver';

/**
 * Explicit deploy-time RBAC script:
 * 1. Seeds RBAC catalog and predefined roles
 * 2. Flushes bms:auth:* and bms:rbac:* via SCAN (not KEYS)
 */
export async function deployRbac(): Promise<void> {
  logger.info('🚀 Running explicit RBAC deployment...');
  
  // 1. Seed catalog & predefined roles
  await seedRbac(prisma);

  // 2. Flush session & RBAC caches via SCAN
  const authFlushed = await permissionResolver.scanDelete('bms:auth:*');
  const rbacFlushed = await permissionResolver.scanDelete('bms:rbac:*');
  logger.info(`🧹 Flushed deploy caches via SCAN: ${authFlushed} auth keys, ${rbacFlushed} rbac keys`);

  logger.info('✅ RBAC deploy script completed successfully!');
}

if (require.main === module) {
  deployRbac()
    .then(async () => {
      await prisma.$disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      logger.error('RBAC deployment failed:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
