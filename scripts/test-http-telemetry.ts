import { JwtService } from '../src/modules/identity/application/jwt.service';

async function run() {
  const jwt = new JwtService();
  const token = jwt.generateAccessToken({
    sub: 'cmtjnz8q10000jsian26bpv1y',
    email: 'sa@ismartaccess.com',
    roles: ['SUPER_ADMIN'],
    permissions: ['*'],
    scopeType: 'GLOBAL'
  });

  console.log('Testing live HTTP GET device-wide snapshots on running backend:');
  const res = await fetch('http://localhost:3001/api/v1/sites/1/devices/3/telemetry/snapshots?interval=MIN_15&from=2026-08-01T00:00:00.000Z&to=2026-08-10T00:00:00.000Z', {
    headers: { Authorization: 'Bearer ' + token }
  });
  const data = await res.json() as any;
  console.log('HTTP Status:', res.status);
  console.log('Device-Wide Success:', data.success);
  console.log('Settings Count:', data.data?.settingsCount);
  const settingWithData = data.data?.settings?.find((s: any) => s.snapshots?.length > 0);
  console.log('Found setting with snapshots:', settingWithData?.displayName, 'snapshots count:', settingWithData?.snapshots?.length);

  console.log('\nTesting live HTTP GET single setting snapshots by settingId:');
  const resSingle = await fetch('http://localhost:3001/api/v1/sites/1/devices/3/telemetry/snapshots?settingId=18&interval=MIN_15&from=2026-08-01T00:00:00.000Z&to=2026-08-10T00:00:00.000Z', {
    headers: { Authorization: 'Bearer ' + token }
  });
  const dataSingle = await resSingle.json() as any;
  console.log('HTTP Status:', resSingle.status);
  console.log('Single Setting Name:', dataSingle.data?.displayName, 'Snapshots:', dataSingle.data?.snapshots?.length);

  console.log('\nTesting live HTTP GET single setting snapshots by fieldKey:');
  const resFieldKey = await fetch('http://localhost:3001/api/v1/sites/1/devices/3/telemetry/snapshots?fieldKey=4,28F&interval=MIN_15&from=2026-08-01T00:00:00.000Z&to=2026-08-10T00:00:00.000Z', {
    headers: { Authorization: 'Bearer ' + token }
  });
  const dataFieldKey = await resFieldKey.json() as any;
  console.log('HTTP Status:', resFieldKey.status);
  console.log('Single Setting Name:', dataFieldKey.data?.displayName, 'Snapshots:', dataFieldKey.data?.snapshots?.length);
}

run().catch(console.error);
