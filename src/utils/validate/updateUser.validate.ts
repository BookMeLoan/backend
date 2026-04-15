import Joi from "joi";
import { Gender } from "../../modals/user.model";

// --- Reusable Sub-Schemas ---

// --- Define a reusable sub-schema for phone ---
const phoneSchema = Joi.object({
  number: Joi.string()
    .pattern(/^[0-9]{6,15}$/)
    .message("Phone number must contain only digits and be 6–15 digits long.")
    .optional()
    .allow(null, ""),
  countryCode: Joi.string()
    .pattern(/^\+?[0-9]{1,4}$/)
    .message("Invalid country code format.")
    .optional()
    .allow(null, ""),
}).optional();

const coordinatesSchema = Joi.object({
  latitude: Joi.number().min(-90).max(90).required(),
  longitude: Joi.number().min(-180).max(180).required(),
});

export const addressSchema = Joi.object({
  street: Joi.string().trim().min(3).max(200).required(),
  city: Joi.string().trim().min(2).max(100).required(),
  state: Joi.string().trim().min(2).max(100).required(),
  postalCode: Joi.string()
    .pattern(/^\d{6}$/)
    .required()
    .messages({ "string.pattern.base": "Invalid 6-digit postal code." }),
  country: Joi.string().trim().default("India"),
  label: Joi.string().valid("home", "office").optional(),
  isDefault: Joi.boolean().optional(),
  coordinates: coordinatesSchema.optional(),
  // Verification fields are admin-only and should not be updatable by the user
});

export const updateAddressSchema = Joi.object({
  street: Joi.string().trim().min(3).max(200).optional(),
  city: Joi.string().trim().min(2).max(100).optional(),
  state: Joi.string().trim().min(2).max(100).optional(),
  postalCode: Joi.string()
    .pattern(/^\d{6}$/)
    .optional()
    .messages({ "string.pattern.base": "Invalid 6-digit postal code." }),
  country: Joi.string().trim().optional(),
  label: Joi.string().valid("home", "office").optional(),
  isDefault: Joi.boolean().optional(),
  coordinates: coordinatesSchema.optional(),
  // ... other fields
})
  .min(1)
  .messages({
    // Requires at least one field to be present for an update
    "object.min": "At least one field must be provided to update the address.",
  });

const emergencyContactSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required(),
  phoneNumber: Joi.string()
    .pattern(/^[6-9]\d{9}$/)
    .required()
    .messages({ "string.pattern.base": "Invalid 10-digit phone number." }),
  relationship: Joi.string().trim().min(2).max(50).required(),
});

const professionalDetailsSchema = Joi.object({
  employmentType: Joi.string().trim().optional(),
  industry: Joi.string().trim().optional(),
  companyName: Joi.string().trim().optional(),
  monthlyIncome: Joi.string().trim().optional(),
  businessAddress: Joi.string().trim().optional(),
  gstNumber: Joi.string()
    .trim()
    .uppercase()
    .pattern(/^[0-9A-Z]{15}$/)
    .optional()
    .messages({
      "string.pattern.base": "GST number must be 15 alphanumeric characters.",
    }),
}).optional();

export const bankAccountSchema = Joi.object({
  accountHolderName: Joi.string().trim().min(3).max(100).required(),
  accountNumber: Joi.string()
    .pattern(/^\d{9,18}$/)
    .required()
    .messages({ "string.pattern.base": "Invalid account number." }),
  ifscCode: Joi.string()
    .trim()
    .min(1)
    .max(50)
    .required()
    .messages({
      "string.empty": "IFSC code is required.",
    }),
  bankName: Joi.string().trim().min(2).max(100).required(),
  branchName: Joi.string().trim().min(2).max(100).required(),
  isDefault: Joi.boolean().optional(),
});

const notificationPreferencesSchema = Joi.object({
  sms: Joi.boolean(),
  push: Joi.boolean(),
  email: Joi.boolean(),
});

// --- Main Validation Schema for User Self-Update ---

export const updateUserBySelfValidation = Joi.object({
  // Core profile fields that a user can update
  name: Joi.string().trim().min(2).max(100).optional(),
  email: Joi.string().email().optional().allow(null, ""),
  phone: phoneSchema,
  gender: Joi.string()
    .valid(...Object.values(Gender))
    .optional(),
  dateOfBirth: Joi.date().max("now").optional(),
  emergencyContact: emergencyContactSchema.optional(),
  notificationPreferences: notificationPreferencesSchema.optional(),
  bankAccounts: Joi.array().items(bankAccountSchema).optional(),
  professionalDetails: professionalDetailsSchema,
  addresses: Joi.array().items(updateAddressSchema).optional(),
  // Other single fields
  privacyPolicyAccepted: Joi.boolean().valid(true).optional(),
  fcmToken: Joi.string().optional(),
})
  .min(1) // The user must provide at least one field to update.
  .messages({
    "object.min": "At least one field must be provided for the update.",
  });
