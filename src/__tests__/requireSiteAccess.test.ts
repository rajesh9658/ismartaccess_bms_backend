import { requireSiteAccess } from '../common/middleware/requireScopeAccess';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  }
  console.log(`✅ Passed: ${message}`);
}

async function runRequireSiteAccessTests() {
  console.log('🧪 Starting requireSiteAccess Middleware Self-Checks...\n');
  const middleware = requireSiteAccess();

  // Test 1: Rejects unauthenticated request
  console.log('--- Test 1: Reject unauthenticated request ---');
  let err1: any = null;
  await middleware({} as any, {} as any, (err?: any) => { err1 = err; });
  assert(err1 && err1.statusCode === 403 && err1.code === 'AUTH_REQUIRED', 'Unauthenticated request rejected with AUTH_REQUIRED');

  // Test 2: Super Admin bypasses check for any site
  console.log('--- Test 2: Super Admin bypasses site access check ---');
  let err2: any = null;
  let nextCalled2 = false;
  const superAdminReq: any = {
    user: {
      id: 'usr_super',
      email: 'admin@bms.com',
      roles: ['SUPER_ADMIN'],
      permissions: ['PERM_SUPER_ADMIN'],
      isRootUser: true,
    },
    params: { siteId: '9999' },
  };
  await middleware(superAdminReq, {} as any, (err?: any) => {
    err2 = err;
    nextCalled2 = true;
  });
  assert(!err2 && nextCalled2, 'Super Admin successfully granted access without restriction');

  // Test 3: Pass through when no siteId is present on non-site-scoped route
  console.log('--- Test 3: Pass through on non-site-scoped route ---');
  let err3: any = null;
  let nextCalled3 = false;
  const nonSiteReq: any = {
    user: {
      id: 'usr_regular',
      email: 'user@tenant.com',
      roles: ['VIEWER'],
      permissions: [],
      isRootUser: false,
    },
    params: {},
    query: {},
  };
  await middleware(nonSiteReq, {} as any, (err?: any) => {
    err3 = err;
    nextCalled3 = true;
  });
  assert(!err3 && nextCalled3, 'Non-site-scoped route passes through seamlessly');

  // Test 4: Reject invalid siteId format
  console.log('--- Test 4: Reject malformed siteId ---');
  let err4: any = null;
  const invalidSiteReq: any = {
    user: {
      id: 'usr_regular',
      email: 'user@tenant.com',
      roles: ['VIEWER'],
      permissions: [],
      isRootUser: false,
    },
    params: { siteId: 'invalid-site-id' },
  };
  await middleware(invalidSiteReq, {} as any, (err?: any) => { err4 = err; });
  assert(err4 && err4.statusCode === 400 && err4.code === 'INVALID_SITE_ID', 'Malformed siteId rejected with INVALID_SITE_ID');

  // Test 5: Reject negative siteId
  console.log('--- Test 5: Reject non-positive siteId ---');
  let err5: any = null;
  const negativeSiteReq: any = {
    user: {
      id: 'usr_regular',
      email: 'user@tenant.com',
      roles: ['VIEWER'],
      permissions: [],
      isRootUser: false,
    },
    params: { siteId: '-1' },
  };
  await middleware(negativeSiteReq, {} as any, (err?: any) => { err5 = err; });
  assert(err5 && err5.statusCode === 400 && err5.code === 'INVALID_SITE_ID', 'Negative siteId rejected with INVALID_SITE_ID');

  console.log('\n🎉 All requireSiteAccess self-checks passed successfully!');
  process.exit(0);
}

runRequireSiteAccessTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
