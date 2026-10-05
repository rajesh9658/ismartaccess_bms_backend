import logger from '../../common/utils/logger';
import { seedRbac } from './rbac.seed';
import { permissionResolver } from './permission-resolver';

/**
 * Explicit deploy-time RBAC script:
 * 1. Seeds RBAC catalog and predefined roles via repositories
 * 2. Flushes bms:auth:* and bms:rbac:* via SCAN (not KEYS)
 */
export async function deployRbac(): Promise<void> {
  logger.info('🚀 Running explicit RBAC deployment...');
  
  // 1. Seed catalog & predefined roles
  await seedRbac();

  // 2. Flush session & RBAC caches via SCAN
  const authFlushed = await permissionResolver.scanDelete('bms:auth:*');
  const rbacFlushed = await permissionResolver.scanDelete('bms:rbac:*');
  logger.info(`🧹 Flushed deploy caches via SCAN: ${authFlushed} auth keys, ${rbacFlushed} rbac keys`);

  logger.info('✅ RBAC deploy script completed successfully!');
}

if (require.main === module) {
  deployRbac()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      logger.error('RBAC deployment failed:', err);
      process.exit(1);
    });
}
