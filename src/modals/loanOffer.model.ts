import mongoose, { Schema, Document, Model, Types } from "mongoose";

// --- Enums ---

export enum LoanOfferStatus {
  PENDING = "pending",
  ACCEPTED = "accepted",
  REJECTED = "rejected",
  EXPIRED = "expired",
  WITHDRAWN = "withdrawn",
}

export enum InterestType {
  FLAT = "Flat",
  REDUCING = "Reducing",
}

// --- Interfaces ---
export interface ILoanOffer extends Document {
  userId?: Types.ObjectId;
  lenderId?: Types.ObjectId;
  applicationId?: Types.ObjectId;
  loanType?: "personal" | "home" | "education" | "business";
  title?: string;
  subtitle?: string;
  badge?: string;
  eligibility?: {
    minIncome?: number;
    maritalStatus?: string[];
    employmentTypes?: string[];
  };
  isGlobal?: boolean;

  offerDetails: {
    offeredAmount: number;
    interestRate: number;
    interestType: InterestType;
    tenureMonths: number;
    emiAmount: number;
    processingFee: number;
    apr: number;
    insuranceDetails?: {
      provider: string;
      premium: number;
    };
  };

  status: LoanOfferStatus;
  expiresAt?: Date; // Optional expiry for the offer
}

// --- Main LoanOffer Schema Definition ---
const LoanOfferSchema = new Schema<ILoanOffer>(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "LoanApplication",
      required: function () {
        return !(this as any).isGlobal;
      },
      index: true,
    },
    isGlobal: { type: Boolean, default: false, index: true },
    lenderId: {
      index: true,
      ref: "Lender",
      required: function () {
        return !(this as any).isGlobal;
      },
      type: Schema.Types.ObjectId,
    },
    userId: {
      ref: "User",
      index: true,
      required: function () {
        return !(this as any).isGlobal;
      },
      type: Schema.Types.ObjectId,
    },

    offerDetails: {
      offeredAmount: { type: Number, required: true },
      interestRate: { type: Number, required: true },
      interestType: {
        type: String,
        enum: Object.values(InterestType),
        required: true,
      },
      tenureMonths: { type: Number, required: true },
      emiAmount: { type: Number, required: true },
      processingFee: { type: Number, required: true, default: 0 },
      apr: { type: Number, required: true },
      insuranceDetails: {
        provider: { type: String },
        premium: { type: Number },
      },
    },
    eligibility: {
      minIncome: { type: Number },
      maritalStatus: [{ type: String }],
      employmentTypes: [{ type: String }],
    },

    status: {
      type: String,
      enum: Object.values(LoanOfferStatus),
      default: LoanOfferStatus.PENDING,
      index: true,
    },
    loanType: {
      type: String,
      enum: ["personal", "home", "education", "business"],
      index: true,
    },
    title: { type: String },
    subtitle: { type: String },
    badge: { type: String },
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

// --- Indexes for dashboard queries ---
LoanOfferSchema.index({ createdAt: -1 });

export const LoanOffer: Model<ILoanOffer> = mongoose.model<ILoanOffer>(
  "LoanOffer",
  LoanOfferSchema
);
