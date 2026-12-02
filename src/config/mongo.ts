import mongoose from 'mongoose';
import logger from '../common/utils/logger';
import { env } from './env';

/**
 * MongoDB connection for READ ONLY access to isa_db
 * This database belongs to the event engine - BMS never writes to it
 * Only used for:
 *   1. Reading device events for telemetry rollup
 *   2. Querying historical event data
 * 
 * ⚠️ WARNING: Never call .save(), .create(), .insertMany() on models using this connection
 */

let isConnected = false;

export async function connectMongo(): Promise<void> {
  if (isConnected) {
    logger.debug('MongoDB already connected');
    return;
  }

  try {
    await mongoose.connect(env.MONGODB_URI, {
      readPreference: 'secondaryPreferred',
      // The event owner manages collections and indexes. The database principal enforces read access.
      autoCreate: false,
      autoIndex: false,
      maxPoolSize: 50,
      minPoolSize: 5,
    });

    isConnected = true;
    logger.info('Connected to upstream MongoDB');
  } catch (error) {
    logger.error('❌ MongoDB connection failed:', error);
    throw error;
  }
}

export async function disconnectMongo(): Promise<void> {
  if (!isConnected) return;

  try {
    await mongoose.disconnect();
    isConnected = false;
    logger.info('MongoDB disconnected');
  } catch (error) {
    logger.error('Error disconnecting MongoDB:', error);
  }
}

// Handle connection events
mongoose.connection.on('error', (err) => {
  logger.error('MongoDB connection error:', err);
});

mongoose.connection.on('disconnected', () => {
  isConnected = false;
  logger.warn('MongoDB disconnected');
});

// Export mongoose for model creation
export { mongoose };

