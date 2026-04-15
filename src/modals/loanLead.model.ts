import mongoose, { Schema, Document, Model, Types } from "mongoose";

export type LoanLeadType =
  | "personal"
  | "home"
  | "home_loan"
  | "education"
  | "business";

export interface ILoanLead extends Document {
  userId?: Types.ObjectId;
  loanType: LoanLeadType;
  payload: Record<string, string>;
  progress?: number;
  applicantName?: string;
  contactEmail?: string;
  contactPhone?: string;
  status: "new" | "reviewing" | "closed";
}

const LoanLeadSchema = new Schema<ILoanLead>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    loanType: {
      type: String,
      enum: ["personal", "home", "home_loan", "education", "business"],
      required: true,
    },
    payload: { type: Schema.Types.Mixed, default: {} },
    progress: { type: Number, default: 0 },
    applicantName: { type: String },
    contactEmail: { type: String },
    contactPhone: { type: String },
    status: {
      type: String,
      enum: ["new", "reviewing", "closed"],
      default: "new",
      index: true,
    },
  },
  { timestamps: true },
);

export const LoanLead: Model<ILoanLead> = mongoose.model<ILoanLead>(
  "LoanLead",
  LoanLeadSchema,
);
