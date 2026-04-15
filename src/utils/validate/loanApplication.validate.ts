import Joi from "joi";
import {
  LoanApplicationStatus,
  LoanPurpose,
  LoanType,
} from "../../modals/loanApplication.model";

// This schema validates the data a user submits when creating a new loan application.
export const createLoanApplicationValidation = Joi.object({
  userId: Joi.string().optional(), // Added optional userId

  requestedLoan: Joi.object({
    amount: Joi.number().positive().required(),
    tenureMonths: Joi.number().integer().min(1).max(120).required(),
    purpose: Joi.string()
      .valid(...Object.values(LoanPurpose))
      .required(),
    loanType: Joi.string()
      .valid(...Object.values(LoanType))
      .required(),
  }).required(),

  income_proof: Joi.any().required(),
  bank_statement: Joi.any().required(),
});

// Validation schema for admin updates (partial)
export const updateLoanApplicationValidation = Joi.object({
  requestedLoan: Joi.object({
    amount: Joi.number().positive(),
    tenureMonths: Joi.number().integer().min(1).max(120),
    purpose: Joi.string().valid(...Object.values(LoanPurpose)),
    loanType: Joi.string().valid(...Object.values(LoanType)),
  }).min(1),
  status: Joi.string().valid(...Object.values(LoanApplicationStatus)),
  statusNote: Joi.string().allow("").max(500),
}).min(1);
