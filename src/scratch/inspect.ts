import { connectMongo } from '../config/mongo';
import { prisma } from '../config/prisma';
import mongoose from 'mongoose';
import { env } from '../config/env';
import { DeviceEventModel } from '../mongo/models/deviceEvent.model';

async function run() {
  try {
    console.log('Connecting to databases...');
    await connectMongo();
    await prisma.$connect();
    console.log('Databases connected successfully.');

    // 1. Inspect MongoDB Collection
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error('MongoDB connection DB is undefined');
    }
    const collectionName = env.MONGODB_EVENTS_COLLECTION;
    console.log(`Target MongoDB collection: ${collectionName}`);
    
    const count = await db.collection(collectionName).countDocuments();
    console.log(`Total documents in ${collectionName}: ${count}`);

    if (count > 0) {
      const sampleDocs = await db.collection(collectionName).find().limit(3).toArray();
      console.log('--- MongoDB Sample Documents ---');
      console.log(JSON.stringify(sampleDocs, null, 2));

      // Find min and max timestamp
      const firstDoc = await db.collection(collectionName).find().sort({ createdAt: 1 }).limit(1).next();
      const lastDoc = await db.collection(collectionName).find().sort({ createdAt: -1 }).limit(1).next();
      console.log('Min timestamp (createdAt):', firstDoc ? (firstDoc.createdAt || firstDoc.created_at_timestamp || firstDoc.generated_at) : 'None');
      console.log('Max timestamp (createdAt):', lastDoc ? (lastDoc.createdAt || lastDoc.created_at_timestamp || lastDoc.generated_at) : 'None');
    }

    // 2. Inspect PostgreSQL Data
    console.log('--- PostgreSQL Metrics ---');
    const deviceCount = await prisma.device.count();
    const activeDeviceCount = await prisma.device.count({ where: { isActive: true } });
    const settingsCount = await prisma.deviceSetting.count();
    const aggregatesCount = await prisma.telemetryAggregate.count();

    console.log(`Total Devices: ${deviceCount}`);
    console.log(`Active Devices: ${activeDeviceCount}`);
    console.log(`Device Settings: ${settingsCount}`);
    console.log(`Telemetry Aggregates: ${aggregatesCount}`);

    if (activeDeviceCount > 0) {
      const sampleDevices = await prisma.device.findMany({
        take: 3,
        include: { settings: { take: 3 } }
      });
      console.log('--- PostgreSQL Sample Devices & Settings ---');
      console.log(JSON.stringify(sampleDevices, null, 2));
    }

  } catch (error) {
    console.error('Inspection failed:', error);
  } finally {
    await prisma.$disconnect();
    await mongoose.disconnect();
    console.log('Done.');
  }
}

run();
