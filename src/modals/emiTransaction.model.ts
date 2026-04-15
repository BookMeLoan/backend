import mongoose, { Schema, Document, Model } from "mongoose";

export enum EMIStatus {
  PENDING = "pending",
  PAID = "paid",
  OVERDUE = "overdue",
  FAILED = "failed",
  BOUNCED = "bounced"
}

export interface IEMITransaction extends Document {
  loanId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  lenderId: mongoose.Types.ObjectId;
  dueDate: Date;
  amount: number; // total EMI amount (including interest component)
  principalComponent: number;
  interestComponent: number;
  status: EMIStatus;
  paidAt?: Date | null;
  attempts: number; // retry attempts
  lastAttemptAt?: Date | null;
  bounceCount: number;
  penaltyAmount: number; // penalty currently applied
  outstanding: number; // remaining amount for this EMI (after partial payments)
  createdAt: Date;
  updatedAt: Date;
}

const EMISchema: Schema<IEMITransaction> = new Schema(
  {
    loanId: { type: mongoose.Schema.Types.ObjectId, ref: "Loan", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    lenderId: { type: mongoose.Schema.Types.ObjectId, ref: "Lender", required: true },
    dueDate: { type: Date, required: true },
    amount: { type: Number, required: true },
    principalComponent: { type: Number, required: true },
    interestComponent: { type: Number, required: true },
    status: { type: String, enum: Object.values(EMIStatus), default: EMIStatus.PENDING },
    paidAt: { type: Date, default: null },
    attempts: { type: Number, default: 0 },
    lastAttemptAt: { type: Date, default: null },
    bounceCount: { type: Number, default: 0 },
    penaltyAmount: { type: Number, default: 0 },
    outstanding: { type: Number, required: true }, // initially = amount
  },
  { timestamps: true }
);

export const EMITransaction: Model<IEMITransaction> = mongoose.model<IEMITransaction>(
  "EMITransaction",
  EMISchema
);
