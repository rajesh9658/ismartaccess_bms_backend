import { connectMongo } from '../config/mongo';
import { prisma } from '../config/prisma';
import mongoose from 'mongoose';
import { env } from '../config/env';
import { AggregationService } from '../services/aggregation.service';

async function run() {
  try {
    console.log('Connecting to databases...');
    await connectMongo();
    await prisma.$connect();
    console.log('Databases connected.');

    const db = mongoose.connection.db;
    if (!db) throw new Error('No DB connection');

    console.log(`Connected to Database: ${db.databaseName}`);
    const collections = await db.listCollections().toArray();
    console.log('Available collections:', collections.map(c => c.name));

    const collectionName = env.MONGODB_EVENTS_COLLECTION;
    console.log(`Target collection: ${collectionName}`);

    const count = await db.collection(collectionName).countDocuments();
    console.log(`Document count in ${collectionName}: ${count}`);

    const firstDoc = await db.collection(collectionName).find().sort({ createdAt: 1 }).limit(1).next();
    const lastDoc = await db.collection(collectionName).find().sort({ createdAt: -1 }).limit(1).next();

    if (!firstDoc || !lastDoc) {
      console.log('No events found in MongoDB. Cannot run backfill.');
      return;
    }

    const minDate = new Date(firstDoc.createdAt);
    const maxDate = new Date(lastDoc.createdAt);

    console.log(`Available MongoDB data range: [${minDate.toISOString()} to ${maxDate.toISOString()}]`);

    // Let's do the last 6 hours of data in the collection
    const end = new Date(maxDate);
    const start = new Date(end.getTime() - 6 * 60 * 60 * 1000); // 6 hours back

    start.setMinutes(Math.floor(start.getMinutes() / 15) * 15, 0, 0);
    end.setMinutes(Math.floor(end.getMinutes() / 15) * 15, 0, 0);

    console.log(`Running backfill from: ${start.toISOString()} to ${end.toISOString()}`);

    const aggregationService = new AggregationService();
    let currentStart = new Date(start);
    let totalSucceeded = 0;
    let totalFailed = 0;

    while (currentStart < end) {
      const currentEnd = new Date(currentStart.getTime() + 15 * 60 * 1000);
      console.log(`Processing window: [${currentStart.toISOString()} - ${currentEnd.toISOString()}]`);
      
      const res = await aggregationService.aggregate15MinWindow(currentStart, currentEnd);
      totalSucceeded += res.succeeded;
      totalFailed += res.failed;

      currentStart = currentEnd;
    }

    console.log(`Backfill completed. Total succeeded windows/records: ${totalSucceeded}, failed: ${totalFailed}`);

    const pgCount = await prisma.telemetryAggregate.count();
    console.log(`Total telemetry aggregates in PostgreSQL: ${pgCount}`);

  } catch (error) {
    console.error('Backfill failed:', error);
  } finally {
    await prisma.$disconnect();
    await mongoose.disconnect();
  }
}

run();
