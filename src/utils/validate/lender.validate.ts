import Joi from "joi";
import { VerificationStatus } from "../../modals/user.model"; // adjust path

// --- Address & Bank Schemas ---
export const addressSchema = Joi.object({
  street: Joi.string().required(),
  city: Joi.string().required(),
  state: Joi.string().required(),
  postalCode: Joi.string().required(),
  country: Joi.string().required(),
});

export const bankAccountSchema = Joi.object({
  accountHolderName: Joi.string().required(),
  bankName: Joi.string().required(),
  accountNumber: Joi.string().required(),
  ifscCode: Joi.string().required(),
  branchName: Joi.string().required(),
});

// --- KYC Schema ---
const kycDocumentSchema = Joi.object({
  number: Joi.string().optional(),
  url: Joi.string().uri().optional(),
  status: Joi.string()
    .valid(...Object.values(VerificationStatus))
    .optional(),
  verifiedAt: Joi.date().optional(),
  uploadedAt: Joi.date().optional(),
  rejectionReason: Joi.string().optional(),
}).optional();

// --- Auto-Approval Rule Schema ---
const autoApprovalRuleSchema = Joi.object({
  ruleName: Joi.string().required(),
  isEnabled: Joi.boolean().default(true),
  maxLoanAmount: Joi.number().required(),
  maxTenureMonths: Joi.number().required(),
  minUserIncome: Joi.number().optional(),
  autoSetInterestRate: Joi.number().required(),
});

// --- Lending Parameters Schema ---
const lendingParametersSchema = Joi.object({
  maxLoanCap: Joi.number().required(),
  interestRateRange: Joi.object({
    min: Joi.number().required(),
    max: Joi.number().required(),
  }).required(),
  allowedLoanTypes: Joi.array().items(Joi.string()).required(),
  autoApproveEnabled: Joi.boolean().required(),
});

// --- Notification Preferences Schema ---
const notificationPreferencesSchema = Joi.object({
  email: Joi.boolean().optional(),
  sms: Joi.boolean().optional(),
  push: Joi.boolean().optional(),
});

// --- KYC Schema ---
// const kycSchema = Joi.object({
//   pan: Joi.object({
//     number: Joi.string()
//       .pattern(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/)
//       .uppercase()
//       .optional(),
//     url: Joi.string().uri().optional(),
//     status: Joi.string()
//       .valid(...Object.values(VerificationStatus))
//       .optional(),
//     verifiedAt: Joi.date().optional(),
//     rejectionReason: Joi.string().optional(),
//   }).optional(),
//   aadhaar: Joi.object({
//     number: Joi.string()
//       .pattern(/^\d{12}$/)
//       .optional(),
//     url: Joi.string().uri().optional(),
//     status: Joi.string()
//       .valid(...Object.values(VerificationStatus))
//       .optional(),
//     verifiedAt: Joi.date().optional(),
//     rejectionReason: Joi.string().optional(),
//   }).optional(),
//   gst: Joi.object({
//     url: Joi.string().uri().optional(),
//     status: Joi.string()
//       .valid(...Object.values(VerificationStatus))
//       .optional(),
//     verifiedAt: Joi.date().optional(),
//     rejectionReason: Joi.string().optional(),
//   }).optional(),
// });

// --- Business Info Schema ---
const businessInfoSchema = Joi.object({
  legalName: Joi.string().min(3).required(),
  ownerName: Joi.string().min(3).required(),
  category: Joi.string().required(),
  logoUrl: Joi.string().uri().optional(),
  gstin: Joi.string().optional(),
  pan: Joi.string().optional(),
  cin: Joi.string().optional(),
  udyamRegNo: Joi.string().optional(),
  address: addressSchema.required(),
});

export const kycSchema = Joi.object({
  pan: kycDocumentSchema,
  gst: kycDocumentSchema,
  aadhaar: kycDocumentSchema,
}).optional();

// --- REGISTER LENDER VALIDATION (All required fields) ---
export const registerLenderValidation = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().min(8).required(),
  internalNotes: Joi.object({
    note: Joi.string().optional(),
  }),
  phone: Joi.object({
    countryCode: Joi.string()
      .pattern(/^\+\d{1,3}$/)
      .default("+91")
      .required(),
    number: Joi.string()
      .pattern(/^[6-9]\d{9}$/)
      .required(),
  }).required(),
  businessInfo: businessInfoSchema.required(),
  bankAccount: bankAccountSchema.required(),
  lendingParameters: lendingParametersSchema.required(),
  autoApprovalRules: Joi.array().items(autoApprovalRuleSchema).optional(),
  notificationPreferences: notificationPreferencesSchema.optional(),
  kyc: kycSchema.optional(),
});

// --- Main Lender Update Validation Schema ---
export const updateLenderValidation = Joi.object({
  email: Joi.string().email().optional(),
  password: Joi.string().min(8).optional(),
  internalNotes: Joi.array()
    .items(
      Joi.object({
        note: Joi.string().optional(),
        addedBy: Joi.string().optional(),
        createdAt: Joi.date().optional(),
      })
    )
    .optional(),
  phone: Joi.object({
    countryCode: Joi.string()
      .pattern(/^\+\d{1,3}$/)
      .optional(),
    number: Joi.string()
      .pattern(/^[6-9]\d{9}$/)
      .optional(),
  }).optional(),
  businessInfo: Joi.object({
    legalName: Joi.string().min(3).optional(),
    ownerName: Joi.string().min(3).optional(),
    category: Joi.string().optional(),
    logoUrl: Joi.string().uri().optional(),
    gstin: Joi.string().optional(),
    pan: Joi.string().optional(),
    cin: Joi.string().optional(),
    udyamRegNo: Joi.string().optional(),
    address: addressSchema
      .fork(Object.keys(addressSchema.describe().keys), (schema) =>
        schema.optional()
      )
      .optional(),
  }).optional(),
  bankAccount: bankAccountSchema
    ? bankAccountSchema
        .fork(Object.keys(bankAccountSchema.describe().keys), (schema) =>
          schema.optional()
        )
        .optional()
    : Joi.object().optional(),
  lendingParameters: lendingParametersSchema
    ? lendingParametersSchema
        .fork(Object.keys(lendingParametersSchema.describe().keys), (schema) =>
          schema.optional()
        )
        .optional()
    : Joi.object().optional(),
  autoApprovalRules: Joi.array().items(autoApprovalRuleSchema).optional(),
  notificationPreferences: notificationPreferencesSchema
    ? notificationPreferencesSchema
        .fork(
          Object.keys(notificationPreferencesSchema.describe().keys),
          (schema) => schema.optional()
        )
        .optional()
    : Joi.object().optional(),

  kyc: kycSchema,
})
  .min(1)
  .messages({
    "object.min":
      "At least one field must be provided to update the lender profile.",
  });
