import mongoose, { Schema, Document, Model } from "mongoose";
import bcrypt from "bcryptjs";
// Re-using validated interfaces and schemas from the User model
import {
  IAddress,
  IBankAccount,
  VerificationStatus,
  AddressSchema,
  BankAccountSchema,
  IKycDocument,
  KycDocumentSchema,
} from "./user.model";

// --- Enums ---
export enum LenderAccountStatus {
  ACTIVE = "active",
  PENDING_APPROVAL = "pending_approval",
  BLACKLISTED = "blacklisted", // For admin control
  REJECTED = "rejected",
}

// --- Interfaces ---
export interface IAutoApprovalRule {
  ruleName: string;
  isEnabled: boolean;
  maxLoanAmount: number;
  maxTenureMonths: number;
  minUserIncome?: number;
  autoSetInterestRate: number;
}
export interface ILendingParameters {
  maxLoanCap: number;
  interestRateRange: { min: number; max: number };
  allowedLoanTypes: string[];
  autoApproveEnabled: boolean;
}
export interface ILender extends Document {
  email: string;
  phone: { countryCode: string; number: string };
  password: string;
  twoFactorAuth: {
    isEnabled: boolean;
    secret?: string;
  };
  businessInfo: {
    legalName: string;
    ownerName: string;
    category: string;
    logoUrl?: string;
    gstin?: string;
    pan?: string;
    cin?: string;
    udyamRegNo?: string;
    address: IAddress;
  };
  isPhoneVerified: boolean;
  isEmailVerified: boolean;
  bankAccount: IBankAccount;
  kyc: {
    pan: IKycDocument;
    gst: IKycDocument;
    aadhaar: IKycDocument;
    overallKycStatus?: VerificationStatus;
    rejectedOverall?: boolean;
  };
  verificationStatus: VerificationStatus;
  accountStatus: LenderAccountStatus;
  lendingParameters: ILendingParameters;
  autoApprovalRules: IAutoApprovalRule[];
  stats: {
    totalLoansFunded: number;
    emiCollected: number;
    emiDefaults: number;
    totalEarnings: number;
    commissionSplit: number;
  };
  internalNotes: { note: string; addedBy: string; createdAt?: Date }[];
  notificationPreferences: {
    email: boolean;
    sms: boolean;
    push: boolean;
  };
  refreshToken?: string;
  comparePassword(password: string): Promise<boolean>;
}

// --- Sub-Schemas ---
const AutoApprovalRuleSchema = new Schema<IAutoApprovalRule>(
  {
    ruleName: { type: String, required: true },
    isEnabled: { type: Boolean, default: true },
    maxLoanAmount: { type: Number, required: true },
    maxTenureMonths: { type: Number, required: true },
    minUserIncome: { type: Number },
    autoSetInterestRate: { type: Number, required: true },
  },
  { _id: false }
);

// --- Main Lender Schema Definition ---
const LenderSchema = new Schema<ILender>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      countryCode: { type: String, required: true, default: "+91" },
      number: { type: String, required: true, unique: true },
    },
    password: { type: String, required: true, select: false },
    twoFactorAuth: {
      isEnabled: { type: Boolean, default: false },
      secret: { type: String, select: false },
    },
    isPhoneVerified: { type: Boolean, default: false },
    isEmailVerified: { type: Boolean, default: false },
    businessInfo: {
      legalName: { type: String, required: true },
      ownerName: { type: String, required: true },
      category: { type: String, required: true },
      logoUrl: { type: String },
      gstin: { type: String, sparse: true },
      pan: { type: String, sparse: true },
      cin: { type: String, sparse: true },
      udyamRegNo: { type: String, sparse: true },
      address: { type: AddressSchema, required: true },
    },
    bankAccount: { type: BankAccountSchema, required: true },
    kyc: {
      pan: { type: KycDocumentSchema },
      gst: { type: KycDocumentSchema },
      aadhaar: { type: KycDocumentSchema },
      overallKycStatus: {
        type: String,
        enum: Object.values(VerificationStatus),
        default: VerificationStatus.PENDING,
      },
      rejectedOverall: { type: Boolean, default: false },
    },

    verificationStatus: {
      type: String,
      enum: Object.values(VerificationStatus),
      default: VerificationStatus.PENDING,
      index: true,
    },
    accountStatus: {
      type: String,
      enum: Object.values(LenderAccountStatus),
      default: LenderAccountStatus.ACTIVE,
      index: true,
    },
    lendingParameters: {
      maxLoanCap: { type: Number, required: true, default: 100000 },
      interestRateRange: {
        min: { type: Number, required: true, default: 12 },
        max: { type: Number, required: true, default: 36 },
      },
      allowedLoanTypes: [{ type: String }],
      autoApproveEnabled: { type: Boolean, default: false },
    },

    autoApprovalRules: [AutoApprovalRuleSchema],
    stats: {
      totalLoansFunded: { type: Number, default: 0 },
      emiCollected: { type: Number, default: 0 },
      emiDefaults: { type: Number, default: 0 },
      totalEarnings: { type: Number, default: 0 },
      commissionSplit: { type: Number, default: 0 },
    },

    internalNotes: [
      {
        note: String,
        addedBy: String,
        createdAt: { type: Date, default: Date.now },
      },
    ],
    notificationPreferences: {
      email: { type: Boolean, default: true },
      sms: { type: Boolean, default: true },
      push: { type: Boolean, default: true },
    },
    refreshToken: { type: String, select: false },
  },
  { timestamps: true }
);

// --- Middleware & Methods ---

LenderSchema.pre<ILender>("save", async function (next) {
  if (!this.isModified("password") || !this.password) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

LenderSchema.methods.comparePassword = async function (
  password: string
): Promise<boolean> {
  if (!this.password) return false;
  return bcrypt.compare(password, this.password);
};

// --- Indexes ---
LenderSchema.index({ email: 1 });
LenderSchema.index({ verificationStatus: 1, createdAt: -1 });
LenderSchema.index({ createdAt: -1 });

export const Lender: Model<ILender> = mongoose.model<ILender>(
  "Lender",
  LenderSchema
);
