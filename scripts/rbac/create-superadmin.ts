import { prisma } from '../../src/config/prisma';
import { UserRole, UserStatus } from '../../src/generated/prisma/client';
import { PasswordService } from '../../src/modules/identity/application/password.service';
import logger from '../../src/common/utils/logger';

const passwordService = new PasswordService();

export async function createSuperAdmin() {
  const env = process.env.NODE_ENV || 'development';
  const isLocal = ['development', 'test', 'local', undefined].includes(process.env.NODE_ENV);
  const isConfirmed = process.argv.includes('--confirm') || process.env.CONFIRM_SUPERADMIN === 'true';

  if (!isLocal && !isConfirmed) {
    const errorMsg = 'Refusing to create SUPER_ADMIN in non-local environment without explicit confirmation (--confirm).';
    logger.error(errorMsg, { env });
    console.error(`[ERROR] ${errorMsg}`);
    process.exit(1);
  }

  if (process.argv.some(arg => arg === '--password' || arg.startsWith('--password='))) {
    throw new Error('Set SUPERADMIN_PASSWORD in the environment instead of passing it on the command line');
  }
  const emailArg = process.argv.find(arg => arg.startsWith('--email='))?.slice('--email='.length);
  const nameArg = process.argv.find(arg => arg.startsWith('--name='))?.slice('--name='.length);
  const email = (emailArg || process.env.SUPERADMIN_EMAIL)?.trim();
  const name = nameArg || process.env.SUPERADMIN_NAME || 'Super Administrator';
  const password = process.env.SUPERADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('Supply a SuperAdmin email and set SUPERADMIN_PASSWORD before running bootstrap');
  }

  logger.warn('SUPER_ADMIN bootstrap initiated', {
    env,
    email,
    isLocal,
    isConfirmed,
    timestamp: new Date().toISOString(),
  });

  const superRole = await prisma.role.findFirst({
    where: { name: 'SUPER_ADMIN', tenantId: null, isDeleted: false },
  });

  const passwordHash = await passwordService.hash(password);

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name,
      role: UserRole.SUPER_ADMIN,
      roleId: superRole?.id,
      status: UserStatus.ACTIVE,
      passwordHash,
      deletedAt: null,
    },
    create: {
      name,
      email,
      role: UserRole.SUPER_ADMIN,
      roleId: superRole?.id,
      status: UserStatus.ACTIVE,
      passwordHash,
    },
  });

  logger.info('SUPER_ADMIN bootstrap completed successfully', {
    userId: user.id,
    email: user.email,
    role: user.role,
  });
  console.log(`[create-superadmin] SUPER_ADMIN bootstrapped: ${user.email} (ID: ${user.id})`);
  return user;
}

if (require.main === module) {
  createSuperAdmin()
    .then(async () => {
      await prisma.$disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      logger.error('Failed to create SUPER_ADMIN:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
