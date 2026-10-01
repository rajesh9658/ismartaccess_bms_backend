import { permissionResolver } from '../../src/modules/rbac/permission-resolver';
import { redis } from '../../src/config/redis';
import logger from '../../src/common/utils/logger';

export async function flushRbacAndAuthCaches() {
  logger.info('🧹 Starting Deploy Cache Flush (SCAN-based)...');

  const authDeleted = await permissionResolver.scanDelete('bms:auth:*');
  const rbacDeleted = await permissionResolver.scanDelete('bms:rbac:*');
  const sitesDeleted = await permissionResolver.scanDelete('bms:user:sites:*');

  logger.info('✅ Deploy Cache Flush Completed:', {
    authKeysDeleted: authDeleted,
    rbacKeysDeleted: rbacDeleted,
    siteKeysDeleted: sitesDeleted,
    totalDeleted: authDeleted + rbacDeleted + sitesDeleted,
  });
}

if (require.main === module) {
  flushRbacAndAuthCaches()
    .then(async () => {
      await redis.quit();
      process.exit(0);
    })
    .catch(async (err) => {
      logger.error('Failed to flush caches:', err);
      await redis.quit();
      process.exit(1);
    });
}
