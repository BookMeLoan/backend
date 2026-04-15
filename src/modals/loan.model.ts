import mongoose, { Schema, Document, Model, Types } from "mongoose";
import { InterestType } from "./loanOffer.model";

// --- Enums ---
export enum LoanStatus {
  AWAITING_ESIGN = "awaiting_esign",
  AWAITING_DISBURSAL = "awaiting_disbursal",
  ACTIVE = "active",
  PAID_OFF = "paid_off",
  OVERDUE = "overdue",
  DEFAULT = "default",
}

export enum EMIStatus {
  PAID = "Paid",
  PENDING = "Pending",
  OVERDUE = "Overdue",
  FAILED = "Failed",
}

// --- Interfaces ---
export interface IEMI {
  dueDate: Date;
  amount: number;
  principalAmount: number;
  interestAmount: number;
  status: EMIStatus;
  paidOn?: Date;
  retryAttempts: number;
}

export interface ILoan extends Document {
  loanId: string;
  applicationId: Types.ObjectId;
  offerId: Types.ObjectId;
  userId: Types.ObjectId;
  lenderId: Types.ObjectId;

  loanDetails: {
    principalAmount: number;
    interestRate: number;
    interestType: InterestType;
    tenureMonths: number;
    emiAmount: number;
    processingFee: number;
  };

  agreementDetails?: {
    providerSessionId?: string; // Set during initiation
    documentUrl?: string; // Set by webhook
    eSignProvider?: string; // Set during initiation
    signedAt?: Date; // Set by webhook
  };

  disbursalDetails: {
    disbursedAmount: number;
    disbursalDate: Date;
    utrNumber: string;
    destinationAccount: string;
  };

  emiHistory: IEMI[]; // Added detailed EMI tracking

  repaymentSummary: {
    totalPaid: number;
    principalPaid: number;
    interestPaid: number;
    remainingPrincipal: number;
    emisPaid: number;
    nextDueDate: Date;
  };

  status: LoanStatus;
}

// --- EMI Schema ---
const EMISchema: Schema<IEMI> = new Schema(
  {
    dueDate: { type: Date, required: true },
    amount: { type: Number, required: true, min: 1 },
    principalAmount: { type: Number, required: true, min: 0 },
    interestAmount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: Object.values(EMIStatus),
      default: EMIStatus.PENDING,
    },
    paidOn: { type: Date },
    retryAttempts: { type: Number, default: 0 },
  },
  { _id: false }
);

// --- Main Loan Schema ---
const LoanSchema = new Schema<ILoan>(
  {
    loanId: { type: String, required: true, unique: true, index: true },
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "LoanApplication",
      required: true,
    },
    offerId: { type: Schema.Types.ObjectId, ref: "LoanOffer", required: true },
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

    loanDetails: {
      principalAmount: { type: Number, required: true, min: 1000 },
      interestRate: { type: Number, required: true, min: 0 },
      interestType: {
        type: String,
        enum: Object.values(InterestType),
        required: true,
      },
      tenureMonths: { type: Number, required: true, min: 1 },
      emiAmount: { type: Number, required: true, min: 1 },
      processingFee: { type: Number, required: true, min: 0 },
    },

    agreementDetails: {
      documentUrl: { type: String },
      eSignProvider: { type: String },
      signedAt: { type: Date },
    },

    disbursalDetails: {
      disbursedAmount: { type: Number, min: 0 },
      disbursalDate: { type: Date },
      utrNumber: { type: String },
      destinationAccount: { type: String },
    },

    emiHistory: { type: [EMISchema], default: [] }, // Array of EMIs

    repaymentSummary: {
      totalPaid: { type: Number, default: 0 },
      principalPaid: { type: Number, default: 0 },
      interestPaid: { type: Number, default: 0 },
      remainingPrincipal: { type: Number, required: true },
      emisPaid: { type: Number, default: 0 },
      nextDueDate: { type: Date, required: true },
    },

    status: {
      type: String,
      enum: Object.values(LoanStatus),
      default: LoanStatus.ACTIVE,
      index: true,
    },
  },
  { timestamps: true }
);

export const Loan: Model<ILoan> = mongoose.model<ILoan>("Loan", LoanSchema);
