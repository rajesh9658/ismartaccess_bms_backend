import { prisma } from '../config/prisma';

export async function pingPostgres(): Promise<void> {
  await prisma.$queryRaw`SELECT 1`;
}
