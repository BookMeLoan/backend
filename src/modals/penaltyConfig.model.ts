import mongoose, { Schema, Document, Model } from "mongoose";

export interface IPenaltyConfig extends Document {
  lenderId?: mongoose.Types.ObjectId; // Optional — if rules vary per lender
  loanType?: string; // Optional — if rules vary per loan type

  // --- Prepayment Rules ---
  prepaymentPenaltyPercent: number; // e.g. 2% of outstanding principal
  partPaymentAllowed: boolean;
  partPaymentMinPercent?: number; // e.g. minimum 10% of principal for part payment
  lockInPeriodMonths: number; // Number of months before prepayment is allowed

  // --- Late Payment Rules (for applyPenalties) ---
  gracePeriodDays?: number;          // e.g. 3 days grace before penalty starts
  lateFeeFixed?: number;             // Fixed ₹ amount as late fee
  lateFeePercent?: number;           // % of EMI as late fee
  dailyPenaltyPercent?: number;      // % per day after grace period

  createdAt: Date;
  updatedAt: Date;
}

const PenaltyConfigSchema: Schema<IPenaltyConfig> = new Schema(
  {
    lenderId: { type: mongoose.Schema.Types.ObjectId, ref: "Lender", required: false },
    loanType: { type: String, required: false },

    // Prepayment Rules
    prepaymentPenaltyPercent: { type: Number, required: true },
    partPaymentAllowed: { type: Boolean, required: true, default: false },
    partPaymentMinPercent: { type: Number, required: false },
    lockInPeriodMonths: { type: Number, required: true },

    // Late Payment Rules
    gracePeriodDays: { type: Number, required: false, default: 3 },
    lateFeeFixed: { type: Number, required: false, default: 0 },
    lateFeePercent: { type: Number, required: false, default: 0 },
    dailyPenaltyPercent: { type: Number, required: false, default: 0 },
  },
  { timestamps: true }
);

export const PenaltyConfig: Model<IPenaltyConfig> = mongoose.model<IPenaltyConfig>(
  "PenaltyConfig",
  PenaltyConfigSchema
);
