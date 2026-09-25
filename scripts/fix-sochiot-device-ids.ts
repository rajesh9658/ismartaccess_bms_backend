import { prisma } from '../src/config/prisma';

async function main() {
  console.log('--- Restoring sochiotDeviceIds from sochiotMeta ---');
  await prisma.$connect();

  const devicesToFix = await prisma.device.findMany({
    where: {
      sochiotDeviceIds: { isEmpty: true },
    },
    select: {
      id: true,
      name: true,
      siteId: true,
      sochiotMeta: true,
    },
  });

  console.log(`Found ${devicesToFix.length} devices with empty sochiotDeviceIds.`);

  for (const dev of devicesToFix) {
    const metaDeviceId = (dev.sochiotMeta as any)?.deviceId;
    if (typeof metaDeviceId === 'number' && metaDeviceId > 0) {
      console.log(`Updating Device ID ${dev.id} ("${dev.name}") -> sochiotDeviceIds: [${metaDeviceId}]`);
      await prisma.device.update({
        where: { id: dev.id },
        data: {
          sochiotDeviceIds: [metaDeviceId],
        },
      });
    } else {
      console.log(`Skipping Device ID ${dev.id} ("${dev.name}") - no valid deviceId in sochiotMeta.`);
    }
  }

  // Verify
  const verified = await prisma.device.findMany({
    where: { id: { in: devicesToFix.map(d => d.id) } },
    select: { id: true, name: true, sochiotDeviceIds: true },
  });
  console.log('\n--- Verification ---');
  console.log(verified);

  process.exit(0);
}

main().catch(err => {
  console.error('Error fixing sochiotDeviceIds:', err);
  process.exit(1);
});
