import { Request, Response, NextFunction } from "express";
import { Lender } from "../../../modals/lender.model";
import { VerificationStatus } from "../../../modals/user.model";
import ApiError from "../../../utils/ApiError";
import ApiResponse from "../../../utils/ApiResponse";
const ADMIN_ROLES = ["admin", "superadmin"];

export class LenderKycController {
  /**
   * @description [LENDER ONLY] Uploads and updates the lender's PAN card details.
   * @route PATCH /api/lenders/me/kyc/pan
   */
  static async uploadPan(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const fileUrl = req.body.panImage[0].url;
      if (!fileUrl) throw new ApiError(400, "PAN card image file is required.");

      const lender = await Lender.findByIdAndUpdate(
        req.user._id,
        {
          $set: {
            "kyc.pan": {
              url: fileUrl,
              status: "pending",
            },
          },
        },
        { new: true }
      );

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            lender?.kyc.pan,
            "PAN card uploaded successfully. Awaiting verification."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description [LENDER ONLY] Uploads and updates the lender's Aadhaar card details.
   * @route PATCH /api/lenders/me/kyc/aadhaar
   */
  static async uploadAadhaar(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const fileUrl = req.body.aadhaarImage[0].url;

      if (!fileUrl)
        throw new ApiError(400, "Aadhaar card image file is required.");

      const lender = await Lender.findByIdAndUpdate(
        req.user._id,
        {
          $set: {
            "kyc.aadhaar": {
              url: fileUrl,
              status: "pending",
            },
          },
        },
        { new: true }
      );

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            lender?.kyc.aadhaar,
            "Aadhaar card uploaded successfully. Awaiting verification."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  static async updateVerificationStatus(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      // 1. Security Check: Ensure the user is an admin.
      //   if (!req.user || !ADMIN_ROLES.includes(req.user.role)) {
      //     throw new ApiError(
      //       403,
      //       "Forbidden: This action is restricted to administrators."
      //     );
      //   }

      const { lenderId } = req.params;
      const { status } = req.body;

      // 2. Input Validation: Check if the provided status is valid.
      if (!status || !Object.values(VerificationStatus).includes(status)) {
        throw new ApiError(
          400,
          "Invalid status provided. Must be 'pending', 'verified', or 'rejected'."
        );
      }

      // 3. Find the lender in the database.
      const lender = await Lender.findById(lenderId);
      if (!lender) {
        throw new ApiError(404, "Lender not found.");
      }

      // 4. Update the status and save the document.
      lender.verificationStatus = status;
      await lender.save();

      // (Optional but recommended): Trigger a notification to the lender about their status change.

      // 5. Send a success response with the updated lender profile.
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            lender,
            `Lender verification status has been successfully updated to '${status}'.`
          )
        );
    } catch (error) {
      next(error);
    }
  }
}
