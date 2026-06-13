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
    device: {
      cdiId: { type: Number, required: true },
      fhdId: { type: Number, required: true },
      moduleId: { type: Number, required: true },
    },
    eventFields: { type: mongoose.Schema.Types.Mixed, required: true },
    eventType: { type: String, required: true },
    moduleType: { type: String, required: true },
    status: { type: String, required: true },
    eventTemplate: {
      id: { type: String },
      name: { type: String },
      module_sub_type: { type: String },
      template_type: { type: String },
      eventTemplateFields: { type: String },
    },
    createdAt: { type: Date, default: Date.now },
  },
  {
    // READ ONLY: Prevent mongoose from auto-creating _id
    _id: true,
    // Ensure we don't accidentally write
    autoCreate: false,
    autoIndex: true,
  }
);

// Indexes for efficient querying (must match isa_db indexes)
deviceEventSchema.index({ 'device.fhdId': 1, createdAt: -1 });
deviceEventSchema.index({ createdAt: -1 });

// READ ONLY warning in model name
export const DeviceEventModel = mongoose.model('DeviceEvent', deviceEventSchema, env.MONGODB_EVENTS_COLLECTION);

// Additional safety: Override write methods to throw errors
const writeMethods = ['save', 'create', 'insertMany', 'updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne'];
writeMethods.forEach(method => {
  (DeviceEventModel as any)[method] = () => {
    throw new Error(`CRITICAL: Write operation attempted on READ ONLY model DeviceEventModel. Method: ${method}`);
  };
});

