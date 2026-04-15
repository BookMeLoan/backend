import mongoose, { Schema, Document } from "mongoose";

export type SurepassEnvironment = "sandbox" | "production";

export interface ISurepassGstinCache extends Document {
  idNumber: string;
  environment: SurepassEnvironment;
  provider: "surepass";
  response: Record<string, any>;
  fetchedAt: Date;
  lastRequestedAt: Date;
  requestCount: number;
}

const SurepassGstinSchema = new Schema<ISurepassGstinCache>(
  {
    idNumber: { type: String, required: true, index: true },
    environment: {
      type: String,
      required: true,
      enum: ["sandbox", "production"],
      default: "sandbox",
      index: true,
    },
    provider: { type: String, default: "surepass" },
    response: { type: Schema.Types.Mixed, required: true },
    fetchedAt: { type: Date, required: true },
    lastRequestedAt: { type: Date, required: true },
    requestCount: { type: Number, default: 1 },
  },
  { timestamps: true }
);

SurepassGstinSchema.index({ idNumber: 1, environment: 1 }, { unique: true });

export const SurepassGstinCache =
  mongoose.models.SurepassGstinCache ||
  mongoose.model<ISurepassGstinCache>(
    "SurepassGstinCache",
    SurepassGstinSchema
  );
