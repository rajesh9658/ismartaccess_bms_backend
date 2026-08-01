import fs from 'fs';
import path from 'path';
import { prisma } from '../src/config/prisma';
import { UserRole, UserStatus } from '../src/generated/prisma';

interface LegacyUser {
  id: number;
  siteId?: number;
  name: string;
  email: string;
  updatedAt?: string;
  createdAt?: string;
  enabled?: boolean;
  featurePermissions?: string | Record<string, any>;
  lastLoginAt?: string | null;
  organizationId?: number;
  organizationType?: string;
  roleId?: number;
  roleName?: string;
  sochiotUserId?: number;
  userType?: string;
  deletedAt?: string | null;
}

function mapRole(roleName?: string): UserRole {
  if (!roleName) return UserRole.VIEWER;
  const name = roleName.toLowerCase();
  if (name.includes('admin') || name.includes('organisation') || name.includes('org')) {
    return UserRole.ADMIN;
  }
  if (name.includes('manager') || name.includes('head')) {
    return UserRole.MANAGER;
  }
  if (name.includes('operator')) {
    return UserRole.OPERATOR;
  }
  return UserRole.VIEWER;
}

async function migrateUsers() {
  const jsonPath = 'C:\\Users\\hp\\Downloads\\users_202608011601.json';
  if (!fs.existsSync(jsonPath)) {
    console.error(`❌ Legacy users JSON file not found at: ${jsonPath}`);
    process.exit(1);
  }

  console.log(`📂 Reading legacy users file from: ${jsonPath}`);
  const rawData = fs.readFileSync(jsonPath, 'utf-8');
  const parsed = JSON.parse(rawData);
  const legacyUsers: LegacyUser[] = parsed.users || parsed;

  console.log(`Found ${legacyUsers.length} legacy users to migrate...\n`);

  let createdCount = 0;
  let updatedCount = 0;
  let errorCount = 0;

  for (const oldUser of legacyUsers) {
    try {
      // Parse feature permissions
      let features: Record<string, any> = {};
      if (oldUser.featurePermissions) {
        if (typeof oldUser.featurePermissions === 'string') {
          try {
            features = JSON.parse(oldUser.featurePermissions);
          } catch (e) {
            console.warn(`⚠️ Warning: Failed to parse featurePermissions for ${oldUser.email}`);
          }
        } else if (typeof oldUser.featurePermissions === 'object') {
          features = oldUser.featurePermissions;
        }
      }

      // Map zoneLocations from siteId
      const zoneLocations = oldUser.siteId
        ? [{ zoneNodeType: 'SITE', zoneNodeId: String(oldUser.siteId) }]
        : [];

      const role = mapRole(oldUser.roleName);
      const status = oldUser.enabled !== false ? UserStatus.ACTIVE : UserStatus.INACTIVE;
      const sochiotId = oldUser.sochiotUserId || oldUser.id;
      const stringId = String(oldUser.id);

      const userData = {
        name: oldUser.name || 'User',
        email: oldUser.email,
        sochiotUserId: sochiotId,
        role: role,
        status: status,
        features: features,
        zoneLocations: zoneLocations,
        createdAt: oldUser.createdAt ? new Date(oldUser.createdAt) : new Date(),
        updatedAt: oldUser.updatedAt ? new Date(oldUser.updatedAt) : new Date(),
        lastLoginAt: oldUser.lastLoginAt ? new Date(oldUser.lastLoginAt) : null,
        deletedAt: oldUser.deletedAt ? new Date(oldUser.deletedAt) : null,
      };

      // Check if user exists by email or id
      const existing = await prisma.user.findFirst({
        where: {
          OR: [
            { email: oldUser.email },
            { id: stringId },
            { sochiotUserId: sochiotId },
          ],
        },
      });

      if (existing) {
        await prisma.user.update({
          where: { id: existing.id },
          data: {
            name: userData.name,
            sochiotUserId: userData.sochiotUserId,
            role: userData.role,
            status: userData.status,
            features: userData.features,
            zoneLocations: userData.zoneLocations,
            updatedAt: userData.updatedAt,
          },
        });
        console.log(`✅ [UPDATED] ${oldUser.email} (ID: ${existing.id}, Role: ${role})`);
        updatedCount++;
      } else {
        await prisma.user.create({
          data: {
            id: stringId,
            ...userData,
          },
        });
        console.log(`✨ [CREATED] ${oldUser.email} (ID: ${stringId}, Role: ${role})`);
        createdCount++;
      }
    } catch (err: any) {
      console.error(`❌ [ERROR] Failed to migrate user ${oldUser.email}:`, err.message);
      errorCount++;
    }
  }

  console.log('\n───────────────────────────────');
  console.log('🎉 Migration Completed Summary:');
  console.log(`- Created: ${createdCount}`);
  console.log(`- Updated: ${updatedCount}`);
  console.log(`- Failed: ${errorCount}`);
  console.log(`- Total Processed: ${legacyUsers.length}`);
  console.log('───────────────────────────────\n');

  process.exit(0);
}

migrateUsers().catch(err => {
  console.error('Fatal Migration Error:', err);
  process.exit(1);
});
