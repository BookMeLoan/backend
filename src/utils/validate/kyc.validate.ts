import Joi from "joi";
import { VerificationStatus } from "../../modals/user.model"; // Reusing the enum

/**
 * @description Validates the data an admin provides when verifying a KYC document.
 */
export const verifyKycDocumentValidation = Joi.object({
  status: Joi.string()
    .valid(VerificationStatus.VERIFIED, VerificationStatus.REJECTED)
    .required(),
  rejectionReason: Joi.string()
    .when("status", {
      is: VerificationStatus.REJECTED,
      then: Joi.string().min(10).required(),
      otherwise: Joi.optional(),
    })
    .messages({
      "any.required":
        "A rejection reason is required when rejecting a document.",
    }),
});
