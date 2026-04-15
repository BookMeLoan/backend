import { Router } from "express";
import { LenderController } from "../lender/lender.controller";
import { LenderKycController } from "../kyc/kyc.controller"; // The new KYC controller
import { authenticateToken } from "../../../middlewares/authMiddleware"; // Middleware to protect lender-only routes
import { asyncHandler } from "../../../utils/asyncHandler";
import {
  dynamicUpload,
  s3UploaderMiddleware,
} from "../../../middlewares/s3FileUploadMiddleware";

const router = Router();

router.patch(
  "/pancardUpload",
  authenticateToken,
  dynamicUpload([{ name: "panImage", maxCount: 1 }]),
  s3UploaderMiddleware("KYC"),
  asyncHandler(LenderKycController.uploadPan)
);

// Route for a lender to upload their Aadhaar card details and image
// PATCH /api/lenders/me/kyc/aadhaar
router.patch(
  "/aadhaarUpload",
  authenticateToken,
  dynamicUpload([{ name: "aadhaarImage", maxCount: 1 }]),
  s3UploaderMiddleware("KYC"),
  asyncHandler(LenderKycController.uploadAadhaar)
);

router.patch(
  "/update-verification-status/:lenderId",
  asyncHandler(LenderKycController.updateVerificationStatus)
);
export default router;
