// validations/loanOffer.validation.ts
import Joi from "joi";

/* -------------------- Rate Type -------------------- */
const rateTypeSchema = Joi.string().valid("FLAT", "REDUCING");

/* -------------------- Status -------------------- */
const statusSchema = Joi.string().valid(
  "pre-approved",
  "approved",
  "conditional",
  "expired",
  "rejected"
);

/* -------------------- Loan Offer Create Validation -------------------- */
// export const createLoanOfferValidation = Joi.object({
//   // lender: Joi.string().required().messages({
//   //   "any.required": "Lender ID is required",
//   // }),
//   loanType: Joi.string().trim().min(2).max(100).required(),
//   amount: Joi.number().positive().required(),
//   interestRate: Joi.number().positive().required(),
//   rateType: rateTypeSchema.optional(),
//   tenureMonths: Joi.number().integer().positive().required(),
//   emiAmount: Joi.number().positive().required(),
//   processingFee: Joi.number().positive().required(),
//   insuranceOptIn: Joi.boolean().optional(),
//   status: statusSchema.optional(),
//   lockedUntil: Joi.date().optional(),
//   metadata: Joi.object().optional(),
// }).required();
export const createLoanOfferValidation = Joi.object({
  // applicationId: Joi.string().required(),
  // lenderId: Joi.string().required(),
  // userId: Joi.string().required(),
  loanType: Joi.string()
    .valid("personal", "home", "education", "business")
    .optional(),
  title: Joi.string().max(120).optional(),
  subtitle: Joi.string().max(240).optional(),
  badge: Joi.string().max(60).optional(),
  eligibility: Joi.object({
    minIncome: Joi.number().positive().optional(),
    maritalStatus: Joi.array().items(Joi.string()).optional(),
    employmentTypes: Joi.array().items(Joi.string()).optional(),
  }).optional(),
  isGlobal: Joi.boolean().optional(),

  offerDetails: Joi.object({
    offeredAmount: Joi.number().positive().required(),
    interestRate: Joi.number().positive().required(),
    interestType: Joi.string().valid("Flat", "Reducing").required(),
    tenureMonths: Joi.number().integer().positive().required(),
    emiAmount: Joi.number().positive().required(),
    processingFee: Joi.number().positive().required(),
    apr: Joi.number().positive().required(),
    insuranceDetails: Joi.object({
      provider: Joi.string().optional(),
      premium: Joi.number().positive().optional(),
    }).optional(),
  }).required(),

  status: Joi.string()
    .valid("pending", "accepted", "rejected", "expired", "withdrawn")
    .optional(),

  expiresAt: Joi.date().optional(),
}).required();

/* -------------------- Loan Offer Update Validation -------------------- */
export const updateLoanOfferValidation = Joi.object({
  lender: Joi.string().optional(),
  loanType: Joi.string().trim().min(2).max(100).optional(),
  amount: Joi.number().positive().optional(),
  interestRate: Joi.number().positive().optional(),
  rateType: rateTypeSchema.optional(),
  tenureMonths: Joi.number().integer().positive().optional(),
  emiAmount: Joi.number().positive().optional(),
  processingFee: Joi.number().positive().optional(),
  insuranceOptIn: Joi.boolean().optional(),
  status: statusSchema.optional(),
  lockedUntil: Joi.date().optional(),
  metadata: Joi.object().optional(),
})
  .min(1)
  .messages({
    "object.min": "At least one field must be provided for update",
  });
