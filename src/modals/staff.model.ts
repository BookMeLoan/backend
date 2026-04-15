import mongoose, { Schema, Document, Model } from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { config } from "../config/config";

// --- Enums ---

export enum StaffRole {
  SUPER_ADMIN = "Super Admin",
  NBFC_MANAGER = "NBFC Manager",
  COMPLIANCE_OFFICER = "Compliance Officer",
  TECHNICAL_SUPPORT = "Technical Support",
  LOAN_OFFICER = "Loan Officer",
}

export enum StaffStatus {
  ACTIVE = "active",
  INACTIVE = "inactive", // An admin can deactivate a staff account
}

// --- Interfaces ---

export interface IStaff extends Document {
  name: string;
  email: string;
  password: string; // Stored as a hash
  role: StaffRole;
  status: StaffStatus;
  lastLoginAt?: Date;
  refreshToken?: string;

  // Methods
  comparePassword(password: string): Promise<boolean>;
  generateJWT(): string;
}

// --- Main Staff Schema Definition ---

const StaffSchema = new Schema<IStaff>(
  {
    name: { type: String, required: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true, select: false }, // Hide from default queries
    role: { type: String, enum: Object.values(StaffRole), required: true },
    status: {
      type: String,
      enum: Object.values(StaffStatus),
      default: StaffStatus.ACTIVE,
      index: true,
    },
    lastLoginAt: { type: Date },
    refreshToken: { type: String, select: false },
  },
  { timestamps: true }
);

// --- Middleware (Hooks) for Security ---

// Hash password before saving
StaffSchema.pre<IStaff>("save", async function (next) {
  if (!this.isModified("password") || !this.password) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// --- Methods ---

// Compare provided password with the stored hash
StaffSchema.methods.comparePassword = async function (
  password: string
): Promise<boolean> {
  if (!this.password) return false;
  return bcrypt.compare(password, this.password);
};

// Generate a JWT for session management
StaffSchema.methods.generateJWT = function (): string {
  return jwt.sign({ id: this._id, role: this.role }, config.jwt.secret, {
    expiresIn: "1d", // Admin sessions can be shorter
  });
};

export const Staff: Model<IStaff> = mongoose.model<IStaff>(
  "Staff",
  StaffSchema
);
