import Otp from "../../../modals/otp.model";
import ApiError from "../../../utils/ApiError";
import ApiResponse from "../../../utils/ApiResponse";
import { sendEmail } from "../../../utils/emailService";
import { Request, Response, NextFunction } from "express";
import {
  User,
  UserStatus,
  VerificationStatus,
} from "../../../modals/user.model";
import Razorpay from "razorpay";
import mongoose from "mongoose";
import { unflatten } from "flat";
import { generateAccessToken } from "../../../utils/token";
import { CommonService } from "../../../services/common.services";
import { NotificationService } from "../../../services/notification.service";
import { sendWelcomeSignupTemplate } from "../../../services/watiCustomTemplates.service";
import {
  extractPanComprehensiveIdentity,
  fetchSurepassGstinDetails,
  fetchSurepassPanComprehensiveDetails,
  prepareSurepassGstinPayload,
  prepareSurepassPanComprehensivePayload,
} from "../../../services/surepass.service";
import { sendOtpViaWatiTemplates } from "../../../services/watiOtp.service";

const userService = new CommonService(User);
const ADMIN_ROLES = ["user", "admin", "superadmin"];

const normalizePhone = (value?: string | null) => {
  if (!value) return "";
  const digits = value.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
};

const sendWelcomeSignupMessage = async (phoneNumber?: string | null) => {
  const normalized = normalizePhone(phoneNumber || "");
  if (!normalized) return;

  try {
    await sendWelcomeSignupTemplate({
      phoneNumber: normalized,
      skipIfDisabled: true,
    });
  } catch (error: any) {
    console.log(
      "WATI welcome_signup send failed:",
      error?.message || error,
      error?.data || ""
    );
  }
};

const PAN_NUMBER_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const AADHAAR_NUMBER_REGEX = /^[0-9]{12}$/;
const GST_NUMBER_REGEX =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const normalizePanNumber = (value?: string | null) =>
  String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

const normalizeAadhaarNumber = (value?: string | null) =>
  String(value || "").replace(/\D/g, "");

const normalizeGstNumber = (value?: string | null) =>
  String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

const normalizeNameForCompare = (value?: string | null) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const normalizeDateForCompare = (value?: Date | string | null) => {
  if (!value) return "";
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime()))
      return parsed.toISOString().slice(0, 10);

    const ddMmYyyy = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (ddMmYyyy) {
      const [, dd, mm, yyyy] = ddMmYyyy;
      return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(
        2,
        "0",
      )}`;
    }
    const yyyyMmDd = value.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
    if (yyyyMmDd) {
      const [, yyyy, mm, dd] = yyyyMmDd;
      return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(
        2,
        "0",
      )}`;
    }
    return "";
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
};

const namesMatch = (left?: string | null, right?: string | null) => {
  const l = normalizeNameForCompare(left);
  const r = normalizeNameForCompare(right);
  if (!l || !r) return false;
  return l === r || l.includes(r) || r.includes(l);
};

export class UserController {
  private static razorpayx: Razorpay & any = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID!,
    key_secret: process.env.RAZORPAY_KEY_SECRET!,
  });

  private static extractGstDisplayName(response: any): string | undefined {
    const candidates = [
      response?.data?.business_name,
      response?.data?.legal_name,
      response?.data?.trade_name,
      response?.business_name,
      response?.legal_name,
      response?.trade_name,
    ];
    const found = candidates.find(
      (value) => typeof value === "string" && value.trim(),
    );
    return found?.trim();
  }

  private static async applyPanVerificationFromComprehensive(
    user: any,
    panNumber: string,
  ) {
    try {
      const { id_number } = prepareSurepassPanComprehensivePayload({
        panNumber,
      });
      const { data } = await fetchSurepassPanComprehensiveDetails({
        id_number,
      });
      const identity = extractPanComprehensiveIdentity(data);

      const isNameMatch = namesMatch(identity.fullName, user?.name);
      const isDobMatch =
        normalizeDateForCompare(identity.dateOfBirth) ===
        normalizeDateForCompare(user?.dateOfBirth);

      if (isNameMatch && isDobMatch) {
        user.kyc.pan.status = VerificationStatus.VERIFIED;
        user.kyc.pan.verifiedAt = new Date();
        user.kyc.pan.rejectionReason = undefined;
        return;
      }

      user.kyc.pan.status = VerificationStatus.REJECTED;
      user.kyc.pan.verifiedAt = undefined;
      user.kyc.pan.rejectionReason =
        "PAN details do not match profile name and date of birth.";
    } catch (error) {
      // Keep PAN in pending state when verification service is unavailable.
      user.kyc.pan.status = VerificationStatus.PENDING;
      user.kyc.pan.verifiedAt = undefined;
      user.kyc.pan.rejectionReason = undefined;
    }
  }

  // working
  /**
   * @description Handles user login/registration by sending an OTP.
   * If a user doesn't exist, it creates a new one with default values.
   * This function is now updated to use the new User schema.
   * @route POST /api/users/request-otp
   */
  static async GenerateOtp(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<any> {
    try {
      const { phone, email, mobile } = req.body;
      const phoneNumber = normalizePhone(phone?.number || mobile);
      const normalizedEmail = email?.trim().toLowerCase();

      if (!phoneNumber && !normalizedEmail) {
        throw new ApiError(400, "Phone number or Email is required.");
      }

      const query: any = {};
      if (phoneNumber) query["phone.number"] = phoneNumber;
      if (normalizedEmail) query["email"] = normalizedEmail;

      // --- OTP Logic (remains similar, but adapted) ---
      const otpCode =
        phoneNumber === "9354697528" ||
        normalizedEmail === "guptarishabh792@gmail.com"
          ? "123456"
          : Math.floor(100000 + Math.random() * 900000).toString();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 mins expiry
      const otpQuery: any = {};
      if (phoneNumber) otpQuery.mobile = phoneNumber;
      if (normalizedEmail) otpQuery.email = normalizedEmail;

      const data = await Otp.findOneAndUpdate(
        otpQuery,
        {
          expiresAt,
          otp: otpCode,
          verified: false,
          email: normalizedEmail || null,
          mobile: phoneNumber || null,
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );

      if (phoneNumber) {
        try {
          await sendOtpViaWatiTemplates({
            phoneNumber,
            otp: otpCode,
            name: req.body?.name,
            skipIfDisabled: true,
          });
        } catch (watiError: any) {
          console.log(
            "WATI OTP send failed for user flow:",
            watiError?.message || watiError,
            watiError?.data || ""
          );
        }
        console.log(`OTP sent to +91${phoneNumber}: ${otpCode}`);
        return res.status(200).json({
          otp: otpCode,
          success: true,
          message: "OTP has been sent successfully to your phone number",
        });
      } else if (normalizedEmail) {
        await sendEmail({ to: normalizedEmail, otp: otpCode });
        return res.status(200).json({
          otp: otpCode,
          success: true,
          message: "OTP has been sent successfully to your email address",
        });
      } else {
        return res.status(400).json({
          success: false,
          message: "Please provide a valid phone number or email address",
        });
      }
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Create a new user in the system.
   * @route       POST /api/v1/users
   * @access      Public (or Admin, depending on your routing)
   * @body        { name: string, phone: { number: string, countryCode?: string }, email: string, dateOfBirth?: Date, gender?: Gender }
   */
  static async createUser(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const { name, phone, email, dateOfBirth, gender } = req.body;

      // Basic validation for required fields
      if (!name || !phone?.number || !email) {
        throw new ApiError(400, "Name, phone number, and email are required.");
      }

      // 2. Check for Existing User
      const existingUser = await User.findOne({
        $or: [{ email: email.toLowerCase() }, { "phone.number": phone.number }],
      });

      if (existingUser) {
        throw new ApiError(
          409,
          "A user with this email or phone number already exists.",
        );
      }

      // 3. Direct Database Operation
      const newUser: any = await User.create({
        name,
        phone,
        email,
        dateOfBirth,
        gender,
      });

      await sendWelcomeSignupMessage(newUser?.phone?.number);

      // notify user (self as sender)
      NotificationService.send(
        {
          title: "Welcome",
          type: "account-created",
          toRole: "user" as any,
          toUserId: newUser._id.toString(),
          message: "Account created successfully.",
          fromUser: { _id: newUser._id.toString(), role: "user" as any },
        },
        { _id: newUser._id as any, role: "user" as any },
      ).catch(() => {});

      // 4. Success Response
      return res
        .status(201)
        .json(new ApiResponse(201, newUser, "User created successfully"));
    } catch (err) {
      next(err);
    }
  }

  /**
   * @description Returns the currently authenticated user's profile.
   * @route GET /api/user/get-currentuser
   */
  static async getCurrentUser(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?._id;
      const user = await userService.getById(userId);
      if (!user) throw new ApiError(404, "User not found");
      return res
        .status(200)
        .json(new ApiResponse(200, user, "Current user fetched successfully."));
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Upload selfie (FormData file via s3UploaderMiddleware) and store URL on KYC.selfie
   * @route POST /api/user/upload-selfie
   */
  static async uploadSelfieDirect(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?._id;
      if (!userId) throw new ApiError(401, "Unauthorized");

      const fileUrl = req.body.selfie?.[0]?.url;
      if (!fileUrl) throw new ApiError(400, "Selfie file is required.");

      const user = await User.findById(userId);
      if (!user) throw new ApiError(404, "User not found.");

      if (!user.kyc) {
        user.kyc = {
          overallStatus: VerificationStatus.PENDING,
          pan: { status: VerificationStatus.PENDING },
          aadhaar: { status: VerificationStatus.PENDING },
          electricity: { status: VerificationStatus.PENDING },
          salarySlip: { status: VerificationStatus.PENDING },
          itrFiling: { status: VerificationStatus.PENDING },
          bankStatement: { status: VerificationStatus.PENDING },
          selfie: { livenessStatus: VerificationStatus.PENDING },
        } as any;
      }

      user.kyc.selfie = {
        url: fileUrl,
        livenessStatus: VerificationStatus.PENDING,
      };

      await user.save();
      return res
        .status(200)
        .json(new ApiResponse(200, { selfieUrl: fileUrl }, "Selfie uploaded"));
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Upload PAN/Aadhaar images (FormData via s3UploaderMiddleware) and store URLs on KYC docs
   * @route POST /api/user/upload-kyc-docs
   */
  static async uploadKycDocs(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?._id;
      if (!userId) throw new ApiError(401, "Unauthorized");

      const panUrl = req.body.pan?.[0]?.url || req.body.panUrl;
      const aadhaarUrl = req.body.aadhaar?.[0]?.url || req.body.aadhaarUrl;
      const salarySlipUrl =
        req.body.salarySlip?.[0]?.url || req.body.salarySlipUrl;
      const itrFilingUrl =
        req.body.itrFiling?.[0]?.url || req.body.itrFilingUrl;
      const bankStatementUrl =
        req.body.bankStatement?.[0]?.url || req.body.bankStatementUrl;

      const user: any = await User.findById(userId);
      if (!user) throw new ApiError(404, "User not found.");

      if (!panUrl || !aadhaarUrl) {
        throw new ApiError(400, "PAN and Aadhaar documents are required.");
      }

      if (!user.kyc) {
        user.kyc = {
          overallStatus: VerificationStatus.PENDING,
          pan: { status: VerificationStatus.PENDING },
          aadhaar: { status: VerificationStatus.PENDING },
          electricity: { status: VerificationStatus.PENDING },
          salarySlip: { status: VerificationStatus.PENDING },
          itrFiling: { status: VerificationStatus.PENDING },
          bankStatement: { status: VerificationStatus.PENDING },
          selfie: { livenessStatus: VerificationStatus.PENDING },
        } as any;
      }

      const panNumber = normalizePanNumber(
        req.body.panNumber || user.kyc.pan?.number,
      );
      const aadhaarNumber = normalizeAadhaarNumber(
        req.body.aadhaarNumber || user.kyc.aadhaar?.number,
      );

      if (!panNumber || !aadhaarNumber) {
        throw new ApiError(400, "PAN and Aadhaar numbers are required.");
      }
      if (!PAN_NUMBER_REGEX.test(panNumber)) {
        throw new ApiError(400, "PAN number format is invalid.");
      }
      if (!AADHAAR_NUMBER_REGEX.test(aadhaarNumber)) {
        throw new ApiError(400, "Aadhaar number must be exactly 12 digits.");
      }

      const employmentType = String(
        user.professionalDetails?.employmentType || "",
      ).toLowerCase();
      const isSelfEmployed = employmentType.includes("self");
      const isEmployed = !isSelfEmployed;

      if (isSelfEmployed) {
        if (!itrFilingUrl || !bankStatementUrl) {
          throw new ApiError(
            400,
            "Self-employed users must upload both ITR filing and bank statement.",
          );
        }
      } else if (isEmployed) {
        if (!salarySlipUrl) {
          throw new ApiError(400, "Employed users must upload a salary slip.");
        }
      }

      if (panUrl) {
        user.kyc.pan = {
          ...(user.kyc.pan || {}),
          url: panUrl,
          status: VerificationStatus.PENDING,
          number: panNumber,
        };
      }

      if (aadhaarUrl) {
        user.kyc.aadhaar = {
          ...(user.kyc.aadhaar || {}),
          url: aadhaarUrl,
          status: VerificationStatus.PENDING,
          number: aadhaarNumber,
        };
      }

      if (salarySlipUrl) {
        user.kyc.salarySlip = {
          ...(user.kyc.salarySlip || {}),
          url: salarySlipUrl,
          status: VerificationStatus.PENDING,
        };
      }

      if (itrFilingUrl) {
        user.kyc.itrFiling = {
          ...(user.kyc.itrFiling || {}),
          url: itrFilingUrl,
          status: VerificationStatus.PENDING,
        };
      }

      if (bankStatementUrl) {
        user.kyc.bankStatement = {
          ...(user.kyc.bankStatement || {}),
          url: bankStatementUrl,
          status: VerificationStatus.PENDING,
        };
      }

      if (user?.kyc?.pan?.number) {
        await UserController.applyPanVerificationFromComprehensive(
          user,
          user.kyc.pan.number,
        );
      }

      await user.save();

      NotificationService.send(
        {
          toRole: "user" as any,
          type: "documents-uploaded",
          title: "Documents uploaded",
          toUserId: user._id.toString(),
          message: "Your KYC documents were uploaded.",
          fromUser: { _id: user._id.toString(), role: "user" as any },
        },
        { _id: user._id as any, role: "user" as any },
      ).catch(() => {});

      return res.status(200).json(
        new ApiResponse(
          200,
          {
            panUrl,
            aadhaarUrl,
            salarySlipUrl,
            itrFilingUrl,
            bankStatementUrl,
          },
          "KYC docs uploaded successfully.",
        ),
      );
    } catch (error) {
      next(error);
    }
  }

  static async getUserById(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const currentUser = req.user;
      const targetId = req.params.userId || currentUser?._id;

      if (!targetId) throw new ApiError(400, "User ID is missing.");

      const isAdmin = currentUser && ADMIN_ROLES.includes(currentUser.role);
      const isSelf =
        currentUser && String(currentUser._id) === String(targetId);

      if (!isAdmin && !isSelf) {
        throw new ApiError(
          403,
          "Forbidden: You do not have permission to view this profile.",
        );
      }

      const user = await userService.getById(targetId);
      if (!user) throw new ApiError(404, "User not found.");
      return res
        .status(200)
        .json(new ApiResponse(200, user, "User fetched successfully."));
    } catch (error) {
      next(error);
    }
  }
  /**
   * @description [ADMIN ONLY] Deletes a user by their ID.
   * @route DELETE /api/users/:id
   */
  static async deleteUserById(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      // 1. Permission Check
      if (!req.user || !ADMIN_ROLES.includes(req.user.role)) {
        throw new ApiError(
          403,
          "Forbidden: This action is restricted to administrators.",
        );
      }

      const targetId = req.params.userId || req.user._id;

      if (!targetId) {
        throw new ApiError(400, "User ID must be provided in the URL.");
      }

      const result = await userService.deleteById(targetId);
      if (!result) {
        throw new ApiError(404, "User not found.");
      }

      return res
        .status(200)
        .json(new ApiResponse(200, { result }, "User deleted successfully."));
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /users
   * Admin-only endpoint to list users with optional filters, pagination & search.
   */
  static async getAllUsers(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      // 1. Permission Check
      if (!req.user || !ADMIN_ROLES.includes(req.user.role)) {
        throw new ApiError(
          403,
          "Forbidden: This action is restricted to administrators.",
        );
      }

      const users = await userService.getAll({ ...req.query });
      return res
        .status(200)
        .json(new ApiResponse(200, users, "All users fetched"));
    } catch (err) {
      next(err);
    }
  }

  static async verifyGstNumber(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?._id;
      if (!userId) throw new ApiError(401, "Unauthorized");

      const gstNumber = normalizeGstNumber(
        req.body?.gstNumber || req.body?.gstin || req.body?.id_number,
      );
      if (!GST_NUMBER_REGEX.test(gstNumber)) {
        throw new ApiError(400, "GST number format is invalid.");
      }

      const user: any = await User.findById(userId);
      if (!user) throw new ApiError(404, "User not found.");

      const professionalDetails = user.professionalDetails || {};
      const existingGstNumber = normalizeGstNumber(
        professionalDetails.gstNumber,
      );
      const existingGstStatus = professionalDetails.gstVerificationStatus;

      if (
        existingGstStatus === VerificationStatus.VERIFIED &&
        existingGstNumber &&
        existingGstNumber !== gstNumber
      ) {
        throw new ApiError(
          400,
          "GST is already verified and cannot be changed.",
        );
      }

      if (
        existingGstStatus === VerificationStatus.VERIFIED &&
        existingGstNumber === gstNumber
      ) {
        return res.status(200).json(
          new ApiResponse(
            200,
            {
              gstNumber: existingGstNumber,
              gstVerificationStatus: existingGstStatus,
              gstVerifiedAt: professionalDetails.gstVerifiedAt,
              gstLegalName: professionalDetails.gstLegalName,
            },
            "GST is already verified.",
          ),
        );
      }

      const payload = prepareSurepassGstinPayload({ gstNumber });
      const { data } = await fetchSurepassGstinDetails(payload);
      const resolvedGstNumber = normalizeGstNumber(
        String(
          data?.data?.id_number ||
            data?.data?.gstin ||
            data?.id_number ||
            data?.gstin ||
            payload.id_number,
        ),
      );
      if (resolvedGstNumber !== payload.id_number) {
        throw new ApiError(400, "GST verification failed for this GST number.");
      }

      user.professionalDetails = {
        ...professionalDetails,
        gstNumber: payload.id_number,
        gstVerificationStatus: VerificationStatus.VERIFIED,
        gstVerifiedAt: new Date(),
        gstLegalName:
          UserController.extractGstDisplayName(data) ||
          professionalDetails.gstLegalName,
      };

      await user.save();

      return res.status(200).json(
        new ApiResponse(
          200,
          {
            gstNumber: user.professionalDetails?.gstNumber,
            gstVerificationStatus:
              user.professionalDetails?.gstVerificationStatus,
            gstVerifiedAt: user.professionalDetails?.gstVerifiedAt,
            gstLegalName: user.professionalDetails?.gstLegalName,
          },
          "GST verified successfully.",
        ),
      );
    } catch (error) {
      next(error);
    }
  }

  static async updateUser(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const targetId = req.params.userId || req.user._id;
      const updateData = unflatten(req.body);
      const value: any = updateData;

      // Validate with Joi
      // const { error, value } = updateUserBySelfValidation.validate(updateData, {
      //   abortEarly: false,
      //   stripUnknown: true,
      // });

      // if (error) {
      //   const details = error.details.map((d) => d.message).join(", ");
      //   throw new ApiError(400, `Validation failed: ${details}`);
      // }

      // Fetch current user
      const user: any = await User.findById(targetId);
      if (!user) throw new ApiError(404, "User not found.");

      let verificationResetNeeded = false;

      // === EMAIL ===
      if (value.email && value.email !== user.email) {
        const emailConflict = await User.findOne({
          email: value.email,
          _id: { $ne: targetId },
        });

        if (emailConflict) {
          throw new ApiError(
            400,
            "This email address is already in use by another account.",
          );
        }

        user.email = value.email;
        // user.isEmailVerified = false;
        verificationResetNeeded = true;
      }

      // === PHONE ===
      if (
        value.phone &&
        (value.phone.number !== user.phone?.number ||
          value.phone.countryCode !== user.phone?.countryCode)
      ) {
        const phoneConflict = await User.findOne({
          "phone.number": value.phone.number,
          "phone.countryCode": value.phone.countryCode || "+91",
          _id: { $ne: targetId },
        });

        if (phoneConflict) {
          throw new ApiError(
            400,
            "This phone number is already in use by another account.",
          );
        }

        user.phone = {
          number: value.phone.number,
          countryCode: value.phone.countryCode || "+91",
        };
        // user.isPhoneVerified = false;
        verificationResetNeeded = true;
      }

      // === ALLOWED FIELDS TO UPDATE ===
      const allowedFields = [
        "name",
        "gender",
        "dateOfBirth",
        "emergencyContact",
        "maritalStatus",
        "profilePicture",
        "notificationPreferences",
      ];

      for (const key of allowedFields) {
        if (value[key] !== undefined) {
          user.set(key, value[key]); // mongoose-aware setter
        }
      }

      if (Array.isArray(value.bankAccounts) && value.bankAccounts.length > 0) {
        user.bankAccounts = value.bankAccounts.map((acc: any) => ({
          accountHolderName: acc.accountHolderName,
          bankName: acc.bankName,
          branchName: acc.branchName,
          accountNumber: acc.accountNumber,
          ifscCode: acc.ifscCode,
          isDefault: acc.isDefault ?? false,
          verificationStatus:
            acc.verificationStatus || VerificationStatus.PENDING,
          verifiedAt: acc.verifiedAt,
          rejectionReason: acc.rejectionReason,
        }));
      }

      if (value.professionalDetails) {
        const existingProfessionalDetails = user.professionalDetails || {};
        const professionalUpdates: any = {};
        const editableFields = [
          "employmentType",
          "industry",
          "companyName",
          "monthlyIncome",
          "businessAddress",
        ];

        editableFields.forEach((field) => {
          if (value.professionalDetails[field] !== undefined) {
            professionalUpdates[field] = value.professionalDetails[field];
          }
        });

        if (value.professionalDetails.gstNumber !== undefined) {
          const incomingGstNumber = normalizeGstNumber(
            value.professionalDetails.gstNumber,
          );
          const existingGstNumber = normalizeGstNumber(
            existingProfessionalDetails.gstNumber,
          );
          const isGstVerified =
            existingProfessionalDetails.gstVerificationStatus ===
            VerificationStatus.VERIFIED;

          if (isGstVerified && incomingGstNumber !== existingGstNumber) {
            throw new ApiError(
              400,
              "GST is already verified and cannot be updated.",
            );
          }

          if (incomingGstNumber && !GST_NUMBER_REGEX.test(incomingGstNumber)) {
            throw new ApiError(400, "GST number format is invalid.");
          }

          professionalUpdates.gstNumber = incomingGstNumber || undefined;

          if (incomingGstNumber && incomingGstNumber !== existingGstNumber) {
            professionalUpdates.gstVerificationStatus =
              VerificationStatus.PENDING;
            professionalUpdates.gstVerifiedAt = undefined;
            professionalUpdates.gstLegalName = undefined;
          }
        }

        user.professionalDetails = {
          ...existingProfessionalDetails,
          ...professionalUpdates,
        };
      }

      if (Array.isArray(value.addresses) && value.addresses.length > 0) {
        user.addresses = value.addresses.map((addr: any) => ({
          street: addr.street,
          city: addr.city,
          state: addr.state,
          postalCode: addr.postalCode,
          country: addr.country || "India",
          label: addr.label || "home",
          isDefault: addr.isDefault ?? false,
          verificationStatus:
            addr.verificationStatus || VerificationStatus.PENDING,
          verifiedAt: addr.verifiedAt,
          rejectionReason: addr.rejectionReason,
          coordinates: addr.coordinates,
        }));
      }

      // === SAVE CHANGES ===
      const updatedUser = await user.save();

      NotificationService.send(
        {
          type: "profile-updated",
          title: "Profile updated",
          message: "Your profile changes were saved.",
          toUserId: user._id.toString(),
          toRole: "user" as any,
          fromUser: { _id: user._id.toString(), role: "user" as any },
        },
        { _id: user._id as any, role: "user" as any },
      ).catch(() => {});

      // === SANITIZE RESPONSE ===
      const userObj = updatedUser.toObject();

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            userObj,
            verificationResetNeeded
              ? "Your profile has been updated. Please verify your new phone or email."
              : "Your profile has been updated successfully.",
          ),
        );
    } catch (error) {
      if (error instanceof ApiError) {
        return next(error);
      }

      if (error instanceof Error) {
        console.error(error.message);
        return next(error);
      }

      // fallback for non-Error cases
      return next(new ApiError(500, "Unknown error occurred"));
    }
  }

  /**
   * @description
   * Update user account status and/or KYC overall status.
   * - Users can update their own KYC.
   * - Admins can update any user's status and KYC.
   * - Handles rejection reasons and automatically verifies individual documents if overallStatus is VERIFIED.
   * @route PATCH /api/users/:userId?/status
   * @access Private (USER for own KYC, ADMIN for any user)
   */
  static async updateUserAndKycStatus(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const { userId } = req.params;
      const { status, kycOverallStatus, overallRejectionReason } = req.body;

      const targetUserId = userId || req.user._id;

      const isAdmin = req.user && ADMIN_ROLES.includes(req.user.role);
      if (!isAdmin && targetUserId !== req.user._id.toString()) {
        throw new ApiError(
          403,
          "Forbidden: You cannot update this user's status.",
        );
      }

      if (!status && !kycOverallStatus) {
        throw new ApiError(
          400,
          "Provide 'status' or 'kycOverallStatus' to update.",
        );
      }

      if (status && !Object.values(UserStatus).includes(status)) {
        throw new ApiError(
          400,
          `Invalid 'status'. Must be one of: ${Object.values(UserStatus).join(
            ", ",
          )}`,
        );
      }

      if (
        kycOverallStatus &&
        !Object.values(VerificationStatus).includes(kycOverallStatus)
      ) {
        throw new ApiError(
          400,
          `Invalid 'kycOverallStatus'. Must be one of: ${Object.values(
            VerificationStatus,
          ).join(", ")}`,
        );
      }

      if (
        kycOverallStatus === VerificationStatus.REJECTED &&
        !overallRejectionReason
      ) {
        throw new ApiError(
          400,
          "A 'overallRejectionReason' is required when rejecting KYC.",
        );
      }

      // Fetch the user document
      const user = await User.findById(targetUserId);
      if (!user) throw new ApiError(404, "User not found.");

      // Prepare dynamic updates
      if (status) {
        user.status = status;
      }

      if (kycOverallStatus) {
        user.kyc.overallStatus = kycOverallStatus;

        if (kycOverallStatus === VerificationStatus.VERIFIED) {
          user.kyc.overallRejectionReason = undefined;
          if (user.kyc.pan) user.kyc.pan.status = VerificationStatus.VERIFIED;
          if (user.kyc.aadhaar)
            user.kyc.aadhaar.status = VerificationStatus.VERIFIED;
          if (user.kyc.selfie)
            user.kyc.selfie.livenessStatus = VerificationStatus.VERIFIED;
        } else if (kycOverallStatus === VerificationStatus.REJECTED) {
          user.kyc.overallRejectionReason = overallRejectionReason;
        } else {
          // PENDING
          user.kyc.overallRejectionReason = undefined;
        }
      }

      await user.save();

      return res.status(200).json(
        new ApiResponse(
          200,
          {
            userId: user._id,
            status: user.status,
            kyc: user.kyc,
          },
          "User status and KYC updated successfully.",
        ),
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * @description Verifies an OTP for a given phone number or email.
   * If valid, it updates the user's verification status and logs them in
   * by providing an access and refresh token.
   * @route POST /api/users/verify-otp
   */
  static async verifyOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { phone, email, otp, mobile } = req.body;
      const phoneNumber = normalizePhone(phone?.number || mobile);

      if ((!phoneNumber && !email) || !otp) {
        throw new ApiError(400, "Phone number or Email, and OTP are required.");
      }

      // --- 1. Find and Validate the OTP ---
      const otpQuery: any = { otp };
      if (phoneNumber) otpQuery.mobile = phoneNumber;
      if (email) otpQuery.email = email;

      const otpDoc = await Otp.findOne(otpQuery);

      if (!otpDoc || otpDoc.expiresAt < new Date()) {
        throw new ApiError(400, "Invalid or expired OTP.");
      }

      if (otpDoc.verified) {
        throw new ApiError(400, "This OTP has already been used.");
      }

      // --- 2. Find or Create the User ---
      const userQuery: any = {};
      if (phoneNumber) userQuery["phone.number"] = phoneNumber;
      if (email) userQuery["email"] = email;

      let user = await User.findOne(userQuery);
      let isNewUser = false;

      // ✅ If user doesn’t exist, create a default one
      if (!user) {
        const defaultData = {
          name: "Guest User",
          ...(email ? { email } : {}),
          ...(phoneNumber
            ? {
                phone: {
                  number: phoneNumber,
                  countryCode: phone?.countryCode || "+91",
                },
              }
            : {}),
        };
        user = await User.create(defaultData);
        isNewUser = true;
      }

      otpDoc.verified = true;
      await otpDoc.save();

      if (phoneNumber) user.isPhoneVerified = true;
      if (email) user.isEmailVerified = true;

      if (user.status === UserStatus.PENDING_VERIFICATION) {
        user.status = UserStatus.ACTIVE;
      }

      user.lastLoginAt = new Date();
      await user.save();

      if (isNewUser) {
        await sendWelcomeSignupMessage(user?.phone?.number);
      }

      // --- 4. Generate JWT Token ---
      const payload = { _id: user.id, role: user.role || "user" };
      const token = generateAccessToken(payload);

      // --- 5. Send Response ---
      const responseData = {
        token,
        user: user.toObject(),
      };

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            responseData,
            "OTP verified successfully. Login complete.",
          ),
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Verifies a phone or email for an already authenticated user.
   * @route       POST /api/v1/profile/verify-contact
   * @access      Private (Requires user to be logged in)
   * @body        { type: 'phone' | 'email', otp: string }
   */
  static async verifyProfileContact(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?._id;
      if (!userId) {
        throw new ApiError(401, "Unauthorized: You must be logged in.");
      }

      // 2. Input Validation
      const { type, otp } = req.body;
      if (!["phone", "email"].includes(type) || !otp) {
        throw new ApiError(
          400,
          "A 'type' (phone/email) and 'otp' are required.",
        );
      }

      // 3. Find the User
      const user = await User.findById(userId);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      // 4. Find and Validate the OTP
      const otpQuery: any = { otp };
      let contactToVerify: string | undefined;

      if (type === "phone") {
        contactToVerify = user.phone?.number;
        if (!contactToVerify)
          throw new ApiError(
            400,
            "No phone number found on profile to verify.",
          );
        otpQuery.mobile = contactToVerify;
      } else {
        // type === 'email'
        contactToVerify = user.email;
        if (!contactToVerify)
          throw new ApiError(400, "No email found on profile to verify.");
        otpQuery.email = contactToVerify;
      }

      const otpDoc = await Otp.findOne(otpQuery);

      if (!otpDoc || otpDoc.expiresAt < new Date() || otpDoc.verified) {
        throw new ApiError(400, "Invalid, expired, or already used OTP.");
      }

      // 5. Update Verification Status
      otpDoc.verified = true;

      if (type === "phone") {
        user.isPhoneVerified = true;
      } else {
        // type === 'email'
        user.isEmailVerified = true;
      }

      // Save both documents in parallel for efficiency
      await Promise.all([
        otpDoc.save(),
        user.save({ validateModifiedOnly: true }),
      ]);

      // 6. Success Response
      // No need to return a token, as the user is already logged in.
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            { user },
            `Your ${type} has been successfully verified.`,
          ),
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Upload and save profile picture for the logged-in user.
   * @route POST /api/user/upload-profile-picture
   * @access Private
   */
  static async uploadProfilePicture(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?._id;
      if (!userId) {
        throw new ApiError(401, "Unauthorized: You must be logged in.");
      }

      const uploads = req.body?.profilePicture;
      const fileUrl = Array.isArray(uploads) ? uploads[0]?.url : undefined;

      if (!fileUrl) {
        throw new ApiError(400, "Profile picture file is required.");
      }

      const user = await User.findById(userId);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      user.profilePicture = fileUrl;
      await user.save({ validateModifiedOnly: true });

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            { profilePicture: fileUrl },
            "Profile picture updated successfully.",
          ),
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Add or update a note for a specific user
   * @route PATCH /api/users/:userId/note
   * @body { note: string }
   */
  static async addUserNote(req: Request, res: Response, next: NextFunction) {
    try {
      const { userId } = req.params;
      const { note } = req.body;

      // 1️⃣ Validate userId
      if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
        throw new ApiError(400, "Invalid or missing user ID.");
      }

      // 2️⃣ Validate note field
      if (!note || note.trim().length === 0) {
        throw new ApiError(400, "Note cannot be empty.");
      }

      // 3️⃣ Find and update user's note field
      const updatedUser = await User.findByIdAndUpdate(
        userId,
        { $set: { note } },
        { new: true, lean: true },
      );

      if (!updatedUser) {
        throw new ApiError(404, "User not found.");
      }

      // 4️⃣ Return response
      return res
        .status(200)
        .json(
          new ApiResponse(200, updatedUser, "User note updated successfully."),
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Delete currently authenticated user.
   * @route DELETE /api/user/me
   * @access  Private (User)
   */
  static async deleteSelf(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?._id;
      if (!userId) throw new ApiError(401, "Unauthorized");

      const deleted = await User.findByIdAndDelete(userId);
      if (!deleted) throw new ApiError(404, "User not found");

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            { deleted: true },
            "Account deleted successfully.",
          ),
        );
    } catch (error) {
      next(error);
    }
  }
}
