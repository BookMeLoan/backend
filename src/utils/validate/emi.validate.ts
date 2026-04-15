import Joi from "joi";

/**
 * @description Validates the data a user provides when initiating a manual EMI payment.
 */
export const initiatePaymentValidation = Joi.object({
  loanId: Joi.string()
    .hex()
    .length(24)
    .required()
    .messages({ "string.pattern.base": "Invalid Loan ID format." }),
  emiNumber: Joi.number()
    .integer()
    .positive()
    .required()
    .messages({ "number.base": "EMI number is required." }),
});
