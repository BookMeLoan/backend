import mongoose, { Schema, Document, Model, Types } from "mongoose";

// --- Enums ---

export enum TransactionStatus {
  PENDING = "pending", // Payment initiated but not yet confirmed
  SUCCESSFUL = "successful", // Payment was successful
  FAILED = "failed", // Payment failed
}

export enum PaymentMethod {
  AUTO_DEBIT_UPI = "Auto-Debit (UPI)",
  AUTO_DEBIT_ENACH = "Auto-Debit (eNACH)",
  MANUAL_PAYMENT_GATEWAY = "Manual (Payment Gateway)",
  MANUAL_BANK_TRANSFER = "Manual (Bank Transfer)",
}

// --- Interfaces ---

export interface ITransaction extends Document {
  loanId: Types.ObjectId;
  userId: Types.ObjectId;
  lenderId: Types.ObjectId;

  transactionId: string; // The unique ID from the payment gateway or bank
  emiNumber: number; // The sequence number of the EMI (e.g., 3 of 12)

  amount: {
    principal: number;
    interest: number;
    lateFee: number;
    total: number;
  };

  dueDate: Date;
  paymentDate?: Date; // Only populated on successful payment

  status: TransactionStatus;
  paymentMethod: PaymentMethod;
  mandateId?: string; // The eNACH or UPI AutoPay mandate ID used

  failureReason?: string; // Reason for failure from the payment gateway
}

// --- Main Transaction Schema Definition ---

const TransactionSchema = new Schema<ITransaction>(
  {
    loanId: {
      type: Schema.Types.ObjectId,
      ref: "Loan",
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    lenderId: {
      type: Schema.Types.ObjectId,
      ref: "Lender",
      required: true,
      index: true,
    },

    transactionId: { type: String, required: true, index: true },
    emiNumber: { type: Number, required: true },

    amount: {
      principal: { type: Number, required: true },
      interest: { type: Number, required: true },
      lateFee: { type: Number, required: true, default: 0 },
      total: { type: Number, required: true },
    },

    dueDate: { type: Date, required: true },
    paymentDate: { type: Date },

    status: {
      type: String,
      enum: Object.values(TransactionStatus),
      default: TransactionStatus.PENDING,
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: Object.values(PaymentMethod),
      required: true,
    },
    mandateId: { type: String },

    failureReason: { type: String },
  },
  { timestamps: true }
);

// --- Indexes for dashboard queries ---
TransactionSchema.index({ createdAt: -1 });
TransactionSchema.index({ status: 1, createdAt: -1 });

export const Transaction: Model<ITransaction> = mongoose.model<ITransaction>(
  "Transaction",
  TransactionSchema
);
