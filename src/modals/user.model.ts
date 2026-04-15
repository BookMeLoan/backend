import crypto from "crypto";
import jwt from "jsonwebtoken";
import { config } from "../config/config";
import mongoose, { Schema, Document, Model } from "mongoose";

// --- Enums ---
export enum UserRole {
  USER = "user",
}
export enum UserStatus {
  ACTIVE = "active",
  SUSPENDED = "suspended",
  PENDING_VERIFICATION = "pending_verification",
}

export enum Gender {
  MALE = "male",
  FEMALE = "female",
  OTHER = "other",
  PREFER_NOT_TO_SAY = "prefer_not_to_say",
}
// This is also use by lender model
export enum VerificationStatus {
  PENDING = "pending",
  VERIFIED = "verified",
  REJECTED = "rejected",
}

// --- Interfaces ---

export interface ICoordinates {
  latitude: number;
  longitude: number;
}

export interface IKycDocument {
  number?: string;
  url?: string;
  status: VerificationStatus;
  verifiedAt?: Date;
  uploadedAt?: Date;
  rejectionReason?: string;
}

export interface IBankAccount {
  _id?: string;
  accountHolderName: string;
  accountNumber: string;
  bankName: string;
  branchName: string; // ✨ REFINEMENT: Corrected type from 'String' to 'string'
  ifscCode: string;
  isDefault: boolean;
  verificationStatus: VerificationStatus;
  verifiedAt?: Date;
  rejectionReason?: string;
}

// This is also use by lender model
export interface IAddress {
  _id?: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  label?: "home" | "office";
  coordinates?: ICoordinates;
  isDefault?: boolean;
  verificationStatus: VerificationStatus;
  verifiedAt?: Date;
  rejectionReason?: string;
}

interface IEmergencyContact {
  name: string; // ✨ REFINEMENT: Added name for a complete contact
  phoneNumber: string;
  relationship: string;
}

interface IProfessionalDetails {
  employmentType?: string;
  industry?: string;
  companyName?: string;
  monthlyIncome?: string;
  businessAddress?: string;
  gstNumber?: string;
  gstVerificationStatus?: VerificationStatus;
  gstVerifiedAt?: Date;
  gstLegalName?: string;
}

interface IUser extends Document {
  name: string;
  phone: { countryCode: string; number: string };
  email?: string;
  gender?: Gender;
  maritalStatus?: "Single" | "Married" | "Divorced" | "Widowed";
  profilePicture?: string;
  dateOfBirth?: Date;
  role: UserRole;
  status: UserStatus;
  isPhoneVerified: boolean;
  isEmailVerified: boolean;
  privacyPolicyAccepted: boolean;
  kyc: {
    overallStatus: VerificationStatus;
    overallRejectionReason?: string;
    pan: IKycDocument;
    aadhaar: IKycDocument;
    electricity?: IKycDocument;
    salarySlip?: IKycDocument;
    itrFiling?: IKycDocument;
    bankStatement?: IKycDocument;
    selfie: {
      url?: string;
      livenessStatus: VerificationStatus;
    };
  };
  bankAccounts: IBankAccount[];
  addresses: IAddress[];
  emergencyContact?: IEmergencyContact;
  professionalDetails?: IProfessionalDetails;
  notificationPreferences: {
    sms: boolean;
    push: boolean;
    email: boolean;
  };
  fcmToken?: string;
  refreshToken?: string;
  lastLoginAt?: Date;
  generateJWT(): string;

  note: string;
}

// --- Sub-Schemas (Dependencies defined before use) ---

const CoordinatesSchema = new Schema<ICoordinates>(
  {
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
  },
  { _id: false }
);

export const KycDocumentSchema = new Schema<IKycDocument>(
  {
    number: { type: String, sparse: true },
    url: { type: String },
    status: {
      type: String,
      enum: Object.values(VerificationStatus),
      default: VerificationStatus.PENDING,
    },
    verifiedAt: { type: Date },
    rejectionReason: { type: String },
    uploadedAt: { type: Date },
  },
  { _id: false }
);

// This is also use by lender model
export const BankAccountSchema = new Schema<IBankAccount>({
  accountHolderName: { type: String, required: true },
  accountNumber: { type: String, required: true },
  bankName: { type: String, required: true },
  branchName: { type: String, required: true },
  ifscCode: { type: String, required: true },
  isDefault: { type: Boolean, default: false },
  verificationStatus: {
    type: String,
    enum: Object.values(VerificationStatus),
    default: VerificationStatus.PENDING,
  },
  verifiedAt: { type: Date }, // ✨ REFINEMENT: Added to match interface
  rejectionReason: { type: String }, // ✨ REFINEMENT: Added to match interface
});

// This is also use by lender model
export const AddressSchema = new Schema<IAddress>({
  street: { type: String, required: true },
  city: { type: String, required: true },
  state: { type: String, required: true },
  postalCode: { type: String, required: true },
  country: { type: String, required: true, default: "India" },
  label: { type: String, enum: ["home", "office"] },
  isDefault: { type: Boolean, default: false },
  coordinates: { type: CoordinatesSchema },
  verificationStatus: {
    type: String,
    enum: Object.values(VerificationStatus),
    default: VerificationStatus.PENDING,
  },
  verifiedAt: { type: Date },
  rejectionReason: { type: String },
});

const ProfessionalDetailsSchema = new Schema<IProfessionalDetails>(
  {
    employmentType: { type: String },
    industry: { type: String },
    companyName: { type: String },
    monthlyIncome: { type: String },
    businessAddress: { type: String },
    gstNumber: { type: String },
    gstVerificationStatus: {
      type: String,
      enum: Object.values(VerificationStatus),
    },
    gstVerifiedAt: { type: Date },
    gstLegalName: { type: String },
  },
  { _id: false }
);

// --- Main User Schema Definition ---

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    phone: {
      countryCode: { type: String, default: "+91" },
      number: { type: String, unique: true, sparse: true, index: true },
    },
    email: {
      type: String,
      unique: true,
      sparse: true, // Allows multiple nulls, but ensures uniqueness for provided emails
      lowercase: true,
      trim: true,
    },
    gender: {
      type: String,
      enum: Object.values(Gender),
      default: Gender.PREFER_NOT_TO_SAY,
    },
    maritalStatus: {
      type: String,
      enum: ["Single", "Married", "Divorced", "Widowed"],
      default: "Single",
    },
    profilePicture: { type: String },
    dateOfBirth: { type: Date },
    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.USER,
    },
    status: {
      type: String,
      enum: Object.values(UserStatus),
      default: UserStatus.PENDING_VERIFICATION,
      index: true,
    },
    isPhoneVerified: { type: Boolean, default: false },
    isEmailVerified: { type: Boolean, default: false },
    privacyPolicyAccepted: { type: Boolean, default: false },
    kyc: {
      overallStatus: {
        type: String,
        enum: Object.values(VerificationStatus),
        default: VerificationStatus.PENDING,
        index: true,
      },
      overallRejectionReason: { type: String },
      pan: KycDocumentSchema,
      aadhaar: KycDocumentSchema,
      electricity: KycDocumentSchema,
      salarySlip: KycDocumentSchema,
      itrFiling: KycDocumentSchema,
      bankStatement: KycDocumentSchema,
      selfie: {
        url: String,
        livenessStatus: {
          type: String,
          enum: Object.values(VerificationStatus),
          default: VerificationStatus.PENDING,
        },
      },
    },
    bankAccounts: [BankAccountSchema],
    addresses: [AddressSchema],
    emergencyContact: {
      name: { type: String },
      phoneNumber: { type: String },
      relationship: { type: String },
    },
    professionalDetails: ProfessionalDetailsSchema,
    notificationPreferences: {
      sms: { type: Boolean, default: true },
      push: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
    },
    fcmToken: { type: String, sparse: true, unique: true },
    refreshToken: { type: String, select: false }, // Hides from default query results for security
    lastLoginAt: { type: Date },
    note: { type: String },
  },
  { timestamps: true }
);

// // --- Methods & Indexes ---

UserSchema.methods.generateJWT = function (): string {
  return jwt.sign(
    { id: this._id, role: this.role || "user" },
    config.jwt.secret,
    {
      expiresIn: "7d",
    }
  );
};

// ✨ REFINEMENT: Optimized indexes for common queries
UserSchema.index({ email: 1 }); // Index for login
UserSchema.index({ status: 1, createdAt: -1 }); // For admin queries like "find new suspended users"
UserSchema.index({ "kyc.overallStatus": 1, createdAt: -1 }); // For KYC dashboard queries
UserSchema.index({ createdAt: -1 }); // Dashboard date range queries

// --- Utility Functions ---

export const generateReferralCode = (userId: string) => {
  const prefix = "REF";
  const randomPart = crypto.randomBytes(2).toString("hex");
  const userPart = userId.toString().slice(-4);
  return `${prefix}-${randomPart}-${userPart}`.toUpperCase();
};

export const User: Model<IUser> = mongoose.model<IUser>("User", UserSchema);
