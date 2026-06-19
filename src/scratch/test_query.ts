import { connectMongo } from '../config/mongo';
import mongoose from 'mongoose';
import { DeviceEventModel } from '../mongo/models/deviceEvent.model';

async function run() {
  try {
    await connectMongo();
    console.log('Connected.');

    const start = new Date('2026-06-19T00:30:00.000Z');
    const end = new Date('2026-06-19T06:30:00.000Z');

    console.log('Querying via DeviceEventModel.find with module_id 4462...');
    const results = await DeviceEventModel.find({
      module_id: 4462,
      createdAt: { $gte: start, $lte: end }
    } as any).lean();

    console.log(`Results count: ${results.length}`);
    if (results.length > 0) {
      console.log('Sample result keys:', Object.keys(results[0]));
      console.log('Sample result values:', JSON.stringify(results[0]).substring(0, 500));
    }
  } catch (error) {
    console.error('Error:', error);
  } finally {
    await mongoose.disconnect();
  }
}

run();
