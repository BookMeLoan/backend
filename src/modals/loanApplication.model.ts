import mongoose, { Schema, Document, Model, Types } from "mongoose";
// Re-using enums and interfaces for consistency is key
import { VerificationStatus, IAddress, AddressSchema } from "./user.model";

// --- Enums ---

export enum LoanApplicationStatus {
  SUBMITTED = "submitted",
  IN_REVIEW = "in_review",
  ROUTED_TO_LENDERS = "routed_to_lenders",
  OFFERS_AVAILABLE = "offers_available",
  OFFER_ACCEPTED = "offer_accepted",
  REJECTED = "rejected",
  CLOSED = "closed",
}

export enum LoanType {
  HOME_LOAN = "Home Loan",
  PERSONAL = "Personal Loan",
  BUSINESS = "Business Loan",
  EDUCATION = "Education Loan",
  VEHICLE_ASSET = "Vehicle/Asset Loan",
}

export enum LoanPurpose {
  BUSINESS_EXPANSION = "Business",
  EDUCATION_FEES = "Education",
  MEDICAL_EMERGENCY = "Medical",
  PERSONAL_USE = "Personal",
  OTHER = "Other",
}

// --- Interfaces ---

export interface IStatusHistoryEntry {
  status: LoanApplicationStatus;
  timestamp: Date;
  notes?: string;
  changedBy: "user" | "system" | "admin" | "lender";
}

export interface IApplicantSnapshot {
  name: string;
  phone: { countryCode: string; number: string };
  email?: string;
  address: IAddress; // The address used for the application
  kycStatus: VerificationStatus; // KYC status at time of application
}

export interface IUploadedDocument {
  documentType:
    | "income_proof"
    | "bank_statement"
    | "address_proof_utility_bill";
  url: string;
  verificationStatus: VerificationStatus;
  rejectionReason?: string;
}

export interface ILoanApplication extends Document {
  applicationId: string;
  userId: Types.ObjectId;

  requestedLoan: {
    amount: number;
    tenureMonths: number;
    purpose: LoanPurpose;
    loanType: LoanType; // ✨ ADDED: To capture the specific loan product
  };

  status: LoanApplicationStatus;
  statusHistory: IStatusHistoryEntry[];

  documents: IUploadedDocument[];

  creditProfile?: {
    score: number;
    provider: string; // e.g., "CIBIL"
    fetchedAt: Date;
  };

  submissionMetadata?: {
    ipAddress: string;
    deviceFingerprint: string;
  };

  applicantSnapshot: IApplicantSnapshot;

  routingDetails: {
    sentToBanks: { name: string; status: string }[];
    sentToLenders: { lenderId: Types.ObjectId; status: string }[];
  };

  acceptedOfferId?: Types.ObjectId;
}

// --- Sub-Schemas ---

const StatusHistorySchema = new Schema<IStatusHistoryEntry>(
  {
    status: {
      type: String,
      enum: Object.values(LoanApplicationStatus),
      required: true,
    },
    timestamp: { type: Date, default: Date.now },
    notes: { type: String },
    changedBy: {
      type: String,
      enum: ["user", "system", "admin", "lender"],
      default: "system",
    },
  },
  { _id: false },
);

const UploadedDocumentSchema = new Schema<IUploadedDocument>(
  {
    documentType: { type: String, required: true },
    url: { type: String, required: true },
    verificationStatus: {
      type: String,
      enum: Object.values(VerificationStatus),
      default: VerificationStatus.PENDING,
    },
    rejectionReason: { type: String },
  },
  { _id: false },
);

// ✨ NEW: Schema for the user data snapshot
const ApplicantSnapshotSchema = new Schema<IApplicantSnapshot>(
  {
    name: { type: String, required: true },
    phone: {
      countryCode: { type: String, required: true },
      number: { type: String, required: true },
    },
    email: { type: String },
    // Use the imported AddressSchema
    address: { type: AddressSchema, required: true },
    kycStatus: {
      type: String,
      enum: Object.values(VerificationStatus),
      required: true,
    },
  },
  { _id: false }, // It's a sub-document, no separate ID needed.
);

// --- Main LoanApplication Schema Definition ---
const LoanApplicationSchema = new Schema<ILoanApplication>(
  {
    applicationId: { type: String, required: true, unique: true, index: true },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    requestedLoan: {
      amount: { type: Number, required: true },
      tenureMonths: { type: Number, required: true },
      purpose: {
        type: String,
        enum: Object.values(LoanPurpose),
        required: true,
      },
      loanType: { type: String, enum: Object.values(LoanType), required: true }, // ✨ ADDED
    },

    status: {
      type: String,
      enum: Object.values(LoanApplicationStatus),
      default: LoanApplicationStatus.SUBMITTED,
      index: true,
    },
    statusHistory: [StatusHistorySchema],

    documents: [UploadedDocumentSchema],

    // ✨ ADDED
    creditProfile: {
      score: { type: Number },
      provider: { type: String },
      fetchedAt: { type: Date },
    },

    // ✨ ADDED
    submissionMetadata: {
      ipAddress: { type: String },
      deviceFingerprint: { type: String },
    },

    applicantSnapshot: { type: ApplicantSnapshotSchema, required: true },

    routingDetails: {
      sentToBanks: [{ name: String, status: String }],
      sentToLenders: [
        {
          lenderId: { type: Schema.Types.ObjectId, ref: "Lender" },
          status: String,
        },
      ],
    },

    acceptedOfferId: { type: Schema.Types.ObjectId, ref: "LoanOffer" },
  },
  { timestamps: true },
);

// --- Middleware ---
// Automatically add the initial status to the history log when a new application is created.
LoanApplicationSchema.pre<ILoanApplication>("save", function (next) {
  if (this.isNew) {
    this.statusHistory.push({
      status: this.status,
      timestamp: new Date(),
      notes: "Application created by user.",
      changedBy: "user",
    });
  }
  next();
});

// --- Indexes for dashboard queries ---
LoanApplicationSchema.index({ createdAt: -1 });
LoanApplicationSchema.index({ status: 1, createdAt: -1 });

export const LoanApplication: Model<ILoanApplication> =
  mongoose.model<ILoanApplication>("LoanApplication", LoanApplicationSchema);
