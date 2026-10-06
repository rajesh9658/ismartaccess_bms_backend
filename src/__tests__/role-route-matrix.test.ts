import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { generateMatrix } from '../modules/rbac/matrix-generator';

async function testRoleRouteMatrix() {
  console.log('\n======================================================');
  console.log('🧪 Verifying Live Role x Route Matrix against docs/ROLE_ROUTE_MATRIX.md');
  console.log('======================================================\n');

  const liveMatrix = await generateMatrix();
  const matrixFilePath = path.resolve(__dirname, '../../docs/ROLE_ROUTE_MATRIX.md');

  assert.strictEqual(fs.existsSync(matrixFilePath), true, 'docs/ROLE_ROUTE_MATRIX.md must exist');
  const savedMatrix = fs.readFileSync(matrixFilePath, 'utf-8');

  assert.strictEqual(
    liveMatrix,
    savedMatrix,
    'Live role x route matrix changed! If changes were intentional, re-run matrix generator.'
  );
  const routeCount = liveMatrix.trim().split('\n').length - 6;
  console.log(`✅ Live Role x Route Matrix matches docs/ROLE_ROUTE_MATRIX.md exactly (${routeCount} routes x 15 roles)!`);
}

testRoleRouteMatrix()
  .then(() => {
    setTimeout(() => process.exit(0), 100).unref();
  })
  .catch((err) => {
    console.error('❌ Role Route Matrix verification failed:', err);
    process.exit(1);
  });
