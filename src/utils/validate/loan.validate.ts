// In loan.validation.ts
import Joi from "joi";

export const confirmDisbursalValidation = Joi.object({
  utrNumber: Joi.string()
    .trim()
    .alphanum()
    .min(16)
    .max(22)
    .required()
    .messages({
      "string.empty": "UTR Number is required.",
      "string.min": "UTR Number must be between 16 and 22 characters.",
      "string.max": "UTR Number must be between 16 and 22 characters.",
    }),
  disbursedAmount: Joi.number().positive().required().messages({
    "number.base": "Disbursed amount is required.",
  }),
});
