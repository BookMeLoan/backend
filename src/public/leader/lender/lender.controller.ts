import { Request, Response, NextFunction } from "express";
import { Lender, LenderAccountStatus } from "../../../modals/lender.model";
import { VerificationStatus } from "../../../modals/user.model";
import ApiError from "../../../utils/ApiError";
import ApiResponse from "../../../utils/ApiResponse";
import {
  registerLenderValidation,
  updateLenderValidation,
} from "../../../utils/validate/lender.validate";
import { config } from "../../../config/config";
import {
  generateAccessToken,
  generateRefreshToken,
} from "../../../utils/token";
import { CommonService } from "../../../services/common.services";
import Otp from "../../../modals/otp.model";
import { sendEmail } from "../../../utils/emailService";
import { sendOtpViaWatiTemplates } from "../../../services/watiOtp.service";

const lenderService = new CommonService(Lender);

const ADMIN_ROLES = ["admin", "superadmin", "lender"];

export class LenderController {
  /**
   * @description Registers a new lender (admin only)
   * @route POST /api/lenders/register
   */
  static async createLender(req: Request, res: Response, next: NextFunction) {
    try {
      const { error, value } = registerLenderValidation.validate(req.body);
      if (error) {
        throw new ApiError(
          400,
          `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
        );
      }

      const existingLender = await Lender.findOne({
        $or: [{ email: value.email }, { "phone.number": value.phone.number }],
      });
      if (existingLender) {
        throw new ApiError(
          400,
          "A lender with this email or phone number already exists."
        );
      }

      const lender = await Lender.create(value);

      const lenderData = lender.toObject();
      delete lenderData.refreshToken;

      return res
        .status(201)
        .json(
          new ApiResponse(
            201,
            lenderData,
            "Lender registered successfully. Verification pending."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Lender login
   * @route POST /api/lenders/login
   */
  static async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = req.body;
      if (!email || !password)
        throw new ApiError(400, "Email and password are required.");

      const lender = await Lender.findOne({ email }).select("+password");
      if (!lender) {
        throw new ApiError(404, "Lender not found with this email.");
      }

      const isMatch = await lender.comparePassword(password);
      if (!isMatch) {
        throw new ApiError(401, "Invalid credentials.");
      }

      // --- NEW: Account Status Checks ---
      // Check the account status *after* password is verified
      if (lender.accountStatus === LenderAccountStatus.BLACKLISTED) {
        throw new ApiError(403, "This account has been blacklisted.");
      }

      if (lender.accountStatus === LenderAccountStatus.PENDING_APPROVAL) {
        throw new ApiError(
          403,
          "Your account is pending approval by an admin."
        );
      }

      if (lender.accountStatus === LenderAccountStatus.REJECTED) {
        throw new ApiError(
          403,
          "Your account application has been rejected. Please contact support."
        );
      }

      // At this point, lender.accountStatus must be ACTIVE
      if (lender.accountStatus !== LenderAccountStatus.ACTIVE) {
        throw new ApiError(
          403,
          "This account is not active. Please contact support."
        );
      }
      // --- End of new checks ---

      const payload = { _id: lender.id, email: lender.email, role: "lender" };
      const accessToken = generateAccessToken(payload);
      const refreshToken = generateRefreshToken(payload);

      lender.refreshToken = refreshToken;
      await lender.save();

      res.cookie("refreshToken", refreshToken, {
        httpOnly: true,
        secure: config.env === "production",
        sameSite: "strict",
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      });

      const lenderData = lender.toObject();
      // delete lenderData.password; // This is redundant if password is not selected
      delete lenderData.refreshToken;

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            { accessToken, lender: lenderData },
            "Login successful."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  static async GenerateOtp(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<any> {
    try {
      const { phone, email } = req.body;
      const phoneNumber = phone?.number;

      if (!phoneNumber && !email) {
        throw new ApiError(400, "Phone number or Email is required.");
      }

      const query: any = {};
      if (phoneNumber) query["phone.number"] = phoneNumber;
      if (email) query["email"] = email;

      // --- OTP Logic (remains similar, but adapted) ---

      const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 mins expiry
      const otpQuery: any = {};
      if (phoneNumber) otpQuery.mobile = phoneNumber;
      if (email) otpQuery.email = email;

      await Otp.findOneAndUpdate(
        otpQuery,
        {
          otp: otpCode,
          expiresAt,
          verified: false,
          mobile: phoneNumber || null,
          email: email || null,
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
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
            "WATI OTP send failed for lender flow:",
            watiError?.message || watiError,
            watiError?.data || ""
          );
        }
        // Send OTP to phone
        console.log(
          `OTP sent to ${phone.countryCode}${phoneNumber}: ${otpCode}`
        );

        return res.status(200).json({
          success: true,
          message: "OTP has been sent successfully to your phone number",
        });
      } else if (email) {
        // Send OTP to email
        await sendEmail({
          to: email,
          otp: otpCode,
        });

        return res.status(200).json({
          success: true,
          message: "OTP has been sent successfully to your email address",
        });
      } else {
        // No valid contact method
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
   * @description Verifies an OTP for a given phone number or email.
   * If valid, it updates the user's verification status and logs them in
   * by providing an access and refresh token.
   * @route POST /api/users/verify-otp
   */
  static async verifyOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { phone, email, otp } = req.body;
      const phoneNumber = typeof phone === "string" ? phone : phone?.number;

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

      // --- 2. Find the User ---
      const userQuery: any = {};
      if (phoneNumber) userQuery["phone.number"] = phoneNumber;
      if (email) userQuery["email"] = email;

      const lender = await Lender.findOne(userQuery);
      if (!lender) {
        throw new ApiError(404, "User not found.");
      }

      // --- 3. Update verification status ---
      otpDoc.verified = true;
      await otpDoc.save();

      if (phoneNumber) lender.isPhoneVerified = true;
      if (email) lender.isEmailVerified = true;

      await lender.save();

      return res
        .status(200)
        .json(new ApiResponse(200, "OTP verified successfully."));
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Fetch all lenders (admin only)
   * @route GET /api/lenders
   */
  static async getAllLenders(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const lenders = await lenderService.getAll({ ...req.query });
      return res
        .status(200)
        .json(
          new ApiResponse(200, lenders, "All lenders fetched successfully.")
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Get single lender by ID (self or admin)
   * @route GET /api/lenders/:lenderId
   */
  static async getLenderById(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const currentUser = req.user;
      const targetId = req.params.lenderId || currentUser?._id;
      console.log(req.user);
      if (!targetId) throw new ApiError(400, "Lender ID missing.");

      const isAdmin = currentUser && ADMIN_ROLES.includes(currentUser.role);
      const isSelf =
        currentUser && String(currentUser._id) === String(targetId);

      if (!isAdmin && !isSelf) {
        throw new ApiError(
          403,
          "Forbidden: You do not have permission to view this profile."
        );
      }

      const lender = await lenderService.getById(targetId, false);
      if (!lender) throw new ApiError(404, "Lender not found.");

      return res
        .status(200)
        .json(
          new ApiResponse(200, lender, "Lender profile fetched successfully.")
        );
    } catch (error) {
      next(error);
    }
  }

  static async updateLender(req: any, res: Response, next: NextFunction) {
    try {
      const lenderId = req.params.lenderId || req.user?._id;
      if (!lenderId) throw new ApiError(401, "User not authenticated.");

      const updatePayload = { ...req.body };

      for (const key in updatePayload) {
        if (
          typeof updatePayload[key] === "string" &&
          updatePayload[key].startsWith("{")
        ) {
          try {
            updatePayload[key] = JSON.parse(updatePayload[key]);
          } catch {
            throw new ApiError(
              400,
              "Invalid JSON format for form data fields."
            );
          }
        }
      }

      // Handle file uploads (KYC and logo)
      if (req.files) {
        const kycFields: ("pan" | "gst" | "aadhaar")[] = [
          "pan",
          "gst",
          "aadhaar",
        ];
        kycFields.forEach((field) => {
          const fileData = req.body[field]?.[0];
          if (fileData?.url || fileData?.location) {
            updatePayload.kyc = updatePayload.kyc || {};
            updatePayload.kyc[field] = {
              number: "hehehehe", // update dynamically if needed
              url: fileData.url || fileData.location,
              uploadedAt: new Date(),
              status: VerificationStatus.PENDING,
            };
          }
        });

        // Handle business logo
        const logoFile = req.body.logo?.[0];
        if (logoFile?.url || logoFile?.location) {
          updatePayload.businessInfo = updatePayload.businessInfo || {};
          updatePayload.businessInfo.logoUrl =
            logoFile.url || logoFile.location;
        }
      }

      // Prepare payload for validation (exclude top-level arrays)
      const cleanPayload = { ...updatePayload };
      delete cleanPayload.pan;
      delete cleanPayload.gst;
      delete cleanPayload.aadhaar;
      delete cleanPayload.logo;

      // Validate payload
      const { error, value } = updateLenderValidation.validate(cleanPayload, {
        abortEarly: false,
      });
      if (error) {
        const details = error.details.map((d) => d.message).join(", ");
        throw new ApiError(400, `Validation failed: ${details}`);
      }

      // Fetch lender
      const lender = await Lender.findById(lenderId);
      if (!lender) throw new ApiError(404, "Lender not found.");

      // Update allowed fields
      const allowedFields = ["businessInfo", "kyc", "contactInfo", "status"];
      allowedFields.forEach((key) => {
        if (value[key] !== undefined) lender.set(key, value[key]);
      });

      // Save changes
      const updatedLender = await lender.save();

      // Return response
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            updatedLender.toObject(),
            "Profile updated successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Update lender profile (self or by admin)
   * @route PATCH /api/lenders/:id
   */
  // static async updateLender(
  //   req: Request | any,
  //   res: Response,
  //   next: NextFunction
  // ) {
  //   try {
  //     const currentUser = req.user;
  //     const targetId = req.params.lenderId || currentUser?._id;

  //     // Step 1: Validate input
  //     const { error, value } = updateLenderValidation.validate(req.body);
  //     if (error) {
  //       throw new ApiError(
  //         400,
  //         `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
  //       );
  //     }

  //     // Step 2: Handle uploaded KYC documents (PAN / GST / Aadhaar)
  //     if (req.files) {
  //       const { pan, gst, aadhaar } = req.files;

  //       if (pan?.[0]?.location) {
  //         value["kyc.pan.documentUrl"] = pan[0].location;
  //         value["kyc.pan.uploadedAt"] = new Date();
  //       }
  //       if (gst?.[0]?.location) {
  //         value["kyc.gst.documentUrl"] = gst[0].location;
  //         value["kyc.gst.uploadedAt"] = new Date();
  //       }
  //       if (aadhaar?.[0]?.location) {
  //         value["kyc.aadhaar.documentUrl"] = aadhaar[0].location;
  //         value["kyc.aadhaar.uploadedAt"] = new Date();
  //       }
  //     }

  //     // Step 3: Update lender (partial-safe update)
  //     const updatedLender = await Lender.findByIdAndUpdate(
  //       targetId,
  //       { $set: value }, // ✅ use $set to avoid overwriting whole objects
  //       {
  //         new: true,
  //         runValidators: true,
  //         context: "query",
  //         validateModifiedOnly: true, // ✅ only validate changed fields
  //       }
  //     );

  //     if (!updatedLender) throw new ApiError(404, "Lender not found.");

  //     // Step 4: Send response
  //     return res
  //       .status(200)
  //       .json(
  //         new ApiResponse(200, updatedLender, "Lender updated successfully.")
  //       );
  //   } catch (error) {
  //     next(error);
  //   }
  // }

  /**
   * @description [ADMIN ONLY] Update verification status
   * @route PATCH /api/lenders/:id/status
   */
  static async updateVerificationStatus(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      if (!req.user || !ADMIN_ROLES.includes(req.user.role)) {
        throw new ApiError(403, "Forbidden: Admin access required.");
      }

      const { status } = req.body;
      if (!Object.values(VerificationStatus).includes(status)) {
        throw new ApiError(400, "Invalid verification status.");
      }

      const lender = await Lender.findByIdAndUpdate(
        req.params.id,
        { verificationStatus: status },
        { new: true }
      );
      if (!lender) throw new ApiError(404, "Lender not found.");

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            lender,
            `Lender verification status updated to ${status}.`
          )
        );
    } catch (error) {
      next(error);
    }
  }

  static async deleteLender(req: Request, res: Response, next: NextFunction) {
    try {
      const deleted = await Lender.findByIdAndDelete(req.params.lenderId);
      if (!deleted) throw new ApiError(404, "Lender not found.");

      return res
        .status(200)
        .json(new ApiResponse(200, null, "Lender deleted successfully."));
    } catch (error) {
      next(error);
    }
  }
}
