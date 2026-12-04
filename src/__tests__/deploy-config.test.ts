import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function run() {
  const root = path.resolve(__dirname, '../..');
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  const compose = fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8');

  // 1. Dockerfile: least-privilege non-root user, healthcheck, single runtime entrypoint without startup migration
  assert(/\nUSER\s+node\b/.test(dockerfile), 'Dockerfile must drop root privileges with USER node');
  assert(/\nHEALTHCHECK\b/.test(dockerfile), 'Dockerfile must define a HEALTHCHECK');
  assert(/CMD\s+\["node",\s*"dist\/index\.js"\]/.test(dockerfile), 'Dockerfile CMD must invoke node dist/index.js directly');
  assert(!/CMD[^\n]*prisma\s+migrate\s+deploy/.test(dockerfile), 'Dockerfile CMD must not run migrations at container startup');

  // 2. Compose: dedicated migration phase before backend and readiness check
  assert(/^\s*migrate:\s*$/m.test(compose), 'docker-compose.yml must define a dedicated migrate service');
  assert(/condition:\s*service_completed_successfully/.test(compose), 'backend must wait for migrate completion');
  assert(/\/ready/.test(compose), 'backend compose healthcheck must probe /ready');

  // 3. Deployment workflow: test gate, concurrency lock, immutable SHA256 digest, single migration phase, /ready gate, rollback
  assert(/verify:\s*$/m.test(workflow), 'deploy.yml must define a verification gate job');
  assert(/cancel-in-progress:\s*false/.test(workflow), 'deploy.yml must serialize deployments with cancel-in-progress: false');
  assert(!/:latest\b/.test(workflow), 'deploy.yml must not build or deploy mutable :latest');
  assert(/@sha256:/.test(workflow), 'deploy.yml must deploy immutable @sha256: image digests');
  assert(/npx prisma migrate deploy/.test(workflow), 'deploy.yml must execute a single explicit migration phase');
  assert(/\/ready/.test(workflow), 'deploy.yml must gate promotion on /ready');
  assert(/Rolling back to previous container/.test(workflow) && /rollback_image_digest/.test(workflow), 'deploy.yml must support automatic and manual rollback');

  console.log('Deployment configuration hardening checks passed');
}

run();
