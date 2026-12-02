import mongoose from 'mongoose';
import { env } from '../../config/env';

/**
 * READ ONLY Mongoose model for isa_db.deviceEvents collection
 * This collection belongs to the event engine - BMS never writes to it
 * 
 * ⚠️ CRITICAL: Never call .save(), .create(), .insertMany() on this model
 * ⚠️ Only use .find(), .aggregate(), .count() for read operations
 * 
 * Purpose:
 * - Reading device events for telemetry snapshot rollup
 * - Querying historical event data for reports
 */

// Schema definition matching isa_db.deviceEvents structure
const deviceEventSchema = new mongoose.Schema(
  {
    module_id: { type: Number, required: true },
    device_id: { type: String, required: true },
    location_id: { type: Number, required: true },
    event_type: { type: String },
    module_type: { type: String },
    _status: { type: String },
    generated_at: { type: Number },
    eventSync: { type: Number },
    created_at_timestamp: { type: Number },
    createdAt: { type: Date, default: Date.now },
  },
  {
    autoCreate: false,
    autoIndex: false,
    // Disable strict query checks to allow querying dynamic/unmapped fields
    strict: false,
    strictQuery: false,
  }
);

// Index declarations describe query needs for the upstream index owner.
deviceEventSchema.index({ module_id: 1, generated_at: -1 });
deviceEventSchema.index({ generated_at: -1 });
// Indexes for recent events and queries sorting by createdAt
deviceEventSchema.index({ module_id: 1, createdAt: -1 });
deviceEventSchema.index({ createdAt: -1 });
// Index for auto-resync: find recent memory-card events quickly
deviceEventSchema.index({ eventSync: 1, created_at_timestamp: -1 });

// READ ONLY warning in model name
export const DeviceEventModel = mongoose.model('DeviceEvent', deviceEventSchema, env.MONGODB_EVENTS_COLLECTION);

// Additional safety: Override write methods to throw errors
const writeMethods = ['save', 'create', 'insertMany', 'updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne'];
writeMethods.forEach(method => {
  (DeviceEventModel as any)[method] = () => {
    throw new Error(`CRITICAL: Write operation attempted on READ ONLY model DeviceEventModel. Method: ${method}`);
  };
});


