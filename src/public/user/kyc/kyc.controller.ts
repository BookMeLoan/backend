import { Request, Response, NextFunction } from "express";
import { User, VerificationStatus } from "../../../modals/user.model";
import ApiError from "../../../utils/ApiError";
import ApiResponse from "../../../utils/ApiResponse";
import mongoose from "mongoose";
import {
  extractPanComprehensiveIdentity,
  fetchSurepassPanComprehensiveDetails,
  prepareSurepassPanComprehensivePayload,
} from "../../../services/surepass.service";

/**
 * Simulates calling external KYC verification APIs (e.g., NSDL, UIDAI-approved vendor).
 * This process is asynchronous ("fire-and-forget").
 */
const kycVerificationService = {
  verifyAadhaar: async (imageUrl: string) => {
    if (!imageUrl) throw new Error("Aadhaar image URL is required");

    // make the logic to test the aadhar card
    const extractedNumber = "1234 5678 9012"; // demo number

    return {
      number: extractedNumber,
      isVerified: true,
    };
  },
};

const normalizeNameForCompare = (value?: string | null) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const namesMatch = (left?: string | null, right?: string | null) => {
  const l = normalizeNameForCompare(left);
  const r = normalizeNameForCompare(right);
  if (!l || !r) return false;
  return l === r || l.includes(r) || r.includes(l);
};

const normalizeDateForCompare = (value?: Date | string | null) => {
  if (!value) return "";
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  const ddMmYyyy = String(value).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (ddMmYyyy) {
    const [, dd, mm, yyyy] = ddMmYyyy;
    return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(
      2,
      "0"
    )}`;
  }
  return "";
};

export class KycController {
  /**
   * @description Fetches the current KYC status for the logged-in user.
   * @route GET /api/users/me/kyc
   */
  static async getKycStatus(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const userId = req.user._id;
      // const user = await User.findById(req.user.id).select("kyc").lean();
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(400).json({ message: "Invalid user ID" });
      }

      const user = await User.findById(userId).select("kyc").lean();
      if (!user) {
        throw new ApiError(404, "User not found.");
      }
      return res
        .status(200)
        .json(
          new ApiResponse(200, user.kyc, "KYC status fetched successfully.")
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Handles uploading and processing PAN and/or Aadhaar documents.
   * @route POST /api/users/me/kyc/upload
   */
  static async uploadKycDocuments(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const user = await User.findById(req.user._id);
      if (!user) throw new ApiError(404, "User not found.");

      // Ensure the KYC object exists
      if (!user.kyc) {
        user.kyc = {
          overallStatus: VerificationStatus.PENDING,
          overallRejectionReason: undefined,
          pan: {
            number: "",
            url: "",
            status: VerificationStatus.PENDING,
            verifiedAt: undefined,
            uploadedAt: undefined,
            rejectionReason: undefined,
          },
          aadhaar: {
            number: "",
            url: "",
            status: VerificationStatus.PENDING,
            verifiedAt: undefined,
            uploadedAt: undefined,
            rejectionReason: undefined,
          },
          selfie: {
            url: "",
            livenessStatus: VerificationStatus.PENDING,
          },
        };
      }

      // Ensure PAN object exists
      if (req.body.panImage?.length) {
        if (!user.kyc.pan) {
          user.kyc.pan = {
            number: "",
            url: "",
            status: VerificationStatus.PENDING,
            verifiedAt: undefined,
            uploadedAt: undefined,
            rejectionReason: undefined,
          };
        }

        user.kyc.pan.url = req.body.panImage[0].url;
        user.kyc.pan.number = req.body.panNumber || "00000000A";
        user.kyc.pan.status = VerificationStatus.PENDING;

        try {
          const payload = prepareSurepassPanComprehensivePayload({
            panNumber: user.kyc.pan.number,
          });
          const { data } = await fetchSurepassPanComprehensiveDetails(payload);
          const identity = extractPanComprehensiveIdentity(data);

          const isVerified =
            namesMatch(identity.fullName, user.name) &&
            normalizeDateForCompare(identity.dateOfBirth) ===
              normalizeDateForCompare(user.dateOfBirth);

          if (isVerified) {
            user.kyc.pan.verifiedAt = new Date();
            user.kyc.pan.status = VerificationStatus.VERIFIED;
            user.kyc.pan.rejectionReason = undefined;
          } else {
            user.kyc.pan.status = VerificationStatus.REJECTED;
            user.kyc.pan.rejectionReason =
              "PAN details do not match profile name and date of birth.";
          }
        } catch (err) {
          console.error("PAN verification failed:", err);
          user.kyc.pan.status = VerificationStatus.PENDING;
          user.kyc.pan.rejectionReason = undefined;
        }
      }

      // Ensure Aadhaar object exists
      if (req.body.aadhaarImage?.length) {
        if (!user.kyc.aadhaar) {
          user.kyc.aadhaar = {
            number: "",
            url: "",
            status: VerificationStatus.PENDING,
            verifiedAt: undefined,
            uploadedAt: undefined,
            rejectionReason: undefined,
          };
        }

        user.kyc.aadhaar.url = req.body.aadhaarImage[0].url;
        user.kyc.aadhaar.number = req.body.aadhaarNumber || "0000 0000 0000";
        user.kyc.aadhaar.status = VerificationStatus.PENDING;

        try {
          // Trigger verification
          const { number, isVerified } =
            await kycVerificationService.verifyAadhaar(
              req.body.aadhaarImage[0].url
            );

          user.kyc.aadhaar.number = number;
          user.kyc.aadhaar.status = isVerified
            ? VerificationStatus.VERIFIED
            : VerificationStatus.REJECTED;
          if (isVerified) {
            user.kyc.aadhaar.verifiedAt = new Date();
          } else {
            user.kyc.aadhaar.rejectionReason = "Invalid Aadhaar number";
          }
        } catch (err) {
          console.error("Aadhaar verification failed:", err);
          user.kyc.aadhaar.status = VerificationStatus.REJECTED;
          user.kyc.aadhaar.rejectionReason = "Aadhaar verification error";
        }
      }

      await user.save();

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            user.kyc,
            "KYC document(s) uploaded. Verification is in progress."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Handles the upload of the user's selfie for liveness check.
   * @route POST /api/users/me/kyc/selfie
   */
  static async uploadSelfie(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const fileUrl = req.body.selfieImage[0].url;
      if (!fileUrl) throw new ApiError(400, "Selfie image is required.");

      const user = await User.findById(req.user._id);
      if (!user) throw new ApiError(404, "User not found.");

      user.kyc.selfie.url = fileUrl;
      user.kyc.selfie.livenessStatus = VerificationStatus.PENDING;
      await user.save();

      // In a real app, you would trigger a liveness detection API here.

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            { selfie: user.kyc.selfie },
            "Selfie uploaded. Liveness check is in progress."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Update the overall KYC status for a user.
   * Optionally provide rejection reason.
   * If overallStatus is "verified", all documents are marked verified.
   * @route PATCH /api/users/me/kyc/overall-status
   */
  static async updateOverallStatus(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { overallStatus, rejectionReason, userId } = req.body;

      if (
        ![
          VerificationStatus.PENDING,
          VerificationStatus.VERIFIED,
          VerificationStatus.REJECTED,
        ].includes(overallStatus)
      ) {
        throw new ApiError(400, "Invalid overallStatus value.");
      }

      const targetUserId = userId || req.user?._id;
      const user = await User.findById(targetUserId);
      if (!user) throw new ApiError(404, "User not found.");

      if (!user.kyc) {
        throw new ApiError(400, "User KYC data is missing.");
      }

      // Update overall status
      user.kyc.overallStatus = overallStatus;

      // Handle REJECTED reason
      if (overallStatus === VerificationStatus.REJECTED && rejectionReason) {
        user.kyc.overallRejectionReason = rejectionReason;
      } else {
        user.kyc.overallRejectionReason = undefined;
      }

      // If overallStatus is VERIFIED, mark all documents verified
      if (overallStatus === VerificationStatus.VERIFIED) {
        if (user.kyc.pan) user.kyc.pan.status = VerificationStatus.VERIFIED;
        if (user.kyc.aadhaar)
          user.kyc.aadhaar.status = VerificationStatus.VERIFIED;
        if (user.kyc.selfie)
          user.kyc.selfie.livenessStatus = VerificationStatus.VERIFIED;
      }

      await user.save();

      return res.status(200).json(
        new ApiResponse(
          200,
          {
            overallStatus: user.kyc.overallStatus,
            overallRejectionReason: user.kyc.overallRejectionReason,
            pan: user.kyc.pan,
            aadhaar: user.kyc.aadhaar,
            selfie: user.kyc.selfie,
          },
          "Overall KYC status updated successfully."
        )
      );
    } catch (error) {
      next(error);
    }
  }
}
