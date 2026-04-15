import mongoose, { Schema, Document, Model } from "mongoose";

export enum InterestType {
  FLAT = "flat",
  REDUCING = "reducing",
}

export interface IInterestConfig extends Document {
  loanType: string; // e.g., Personal, Business
  interestType: InterestType;
  minAmount: number;
  maxAmount: number;
  interestRate: number; // in %
  tenure: number; // in months
  gstIncluded: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const InterestConfigSchema: Schema<IInterestConfig> = new Schema(
  {
    loanType: { type: String, required: true },
    interestType: { type: String, enum: Object.values(InterestType), required: true },
    minAmount: { type: Number, required: true },
    maxAmount: { type: Number, required: true },
    interestRate: { type: Number, required: true },
    tenure: { type: Number, required: true },
    gstIncluded: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const InterestConfig: Model<IInterestConfig> = mongoose.model<IInterestConfig>(
  "InterestConfig",
  InterestConfigSchema
);
