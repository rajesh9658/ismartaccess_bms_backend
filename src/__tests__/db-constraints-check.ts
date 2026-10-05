import { PrismaClient } from '../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import assert from 'assert';

const testDbUrl = 'postgresql://postgres:BmsDbSecPass_987x!@localhost:5432/bms_test_db?sslmode=disable';
const pool = new Pool({ connectionString: testDbUrl });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function run() {
  // Find or create a user and site
  let user = await prisma.user.findFirst();
  if (!user) {
    user = await prisma.user.create({
      data: {
        email: `chk_user_${Date.now()}@test.com`,
        name: 'Constraint Test User',
      }
    });
  }

  const site = await prisma.site.create({
    data: {
      name: `Test Site for Cascade ${Date.now()}`,
    }
  });

  console.log(`Using user ${user.id} and site ${site.id}`);

  // 1. Two targets rejected
  let twoTargetsFailed = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO user_location_mappings (id, "userId", "siteId", "deviceId") VALUES ($1, $2, $3, $4)`,
      `test_two_${Date.now()}`, user.id, site.id, 99999
    );
  } catch (err: any) {
    twoTargetsFailed = err.message.includes('chk_ulm_exactly_one_target');
    console.log('✅ Two targets rejected by chk_ulm_exactly_one_target:', err.message.split('\n')[0]);
  }
  assert(twoTargetsFailed, 'Two targets must be rejected by check constraint');

  // 2. No target rejected
  let noTargetFailed = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO user_location_mappings (id, "userId") VALUES ($1, $2)`,
      `test_none_${Date.now()}`, user.id
    );
  } catch (err: any) {
    noTargetFailed = err.message.includes('chk_ulm_exactly_one_target');
    console.log('✅ No target rejected by chk_ulm_exactly_one_target:', err.message.split('\n')[0]);
  }
  assert(noTargetFailed, 'No target must be rejected by check constraint');

  // 3. Valid insert + Duplicate user+site rejected
  const mappingId1 = `test_valid_${Date.now()}`;
  await prisma.$executeRawUnsafe(
    `INSERT INTO user_location_mappings (id, "userId", "siteId") VALUES ($1, $2, $3)`,
    mappingId1, user.id, site.id
  );
  console.log('✅ Valid mapping inserted');

  let dupFailed = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO user_location_mappings (id, "userId", "siteId") VALUES ($1, $2, $3)`,
      `test_dup_${Date.now()}`, user.id, site.id
    );
  } catch (err: any) {
    dupFailed = err.message.includes('uq_ulm_user_site');
    console.log('✅ Duplicate user+site rejected by uq_ulm_user_site:', err.message.split('\n')[0]);
  }
  assert(dupFailed, 'Duplicate user+site must be rejected by unique index');

  // 4. Deleting a site removes its mapping row
  await prisma.site.delete({ where: { id: site.id } });
  const countAfterDelete = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) FROM user_location_mappings WHERE id = ${mappingId1}
  `;
  const count = Number(countAfterDelete[0].count);
  assert.strictEqual(count, 0, 'Mapping row must be cascaded on site deletion');
  console.log('✅ Site delete cascaded and deleted mapping row cleanly');

  console.log('🎉 ALL 4 DB CONSTRAINT CHECKS PASSED!');
  await prisma.$disconnect();
  await pool.end();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
