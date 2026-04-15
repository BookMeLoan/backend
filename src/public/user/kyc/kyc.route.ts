// In kyc.routes.ts
import { Router } from "express";
import { KycController } from "./kyc.controller";
import {
  authenticateToken,
  authorize,
} from "../../../middlewares/authMiddleware";
import { asyncHandler } from "../../../utils/asyncHandler";
import {
  dynamicUpload,
  s3UploaderMiddleware,
} from "../../../middlewares/s3FileUploadMiddleware";

const router = Router();

router.use(authenticateToken);

router.get("/kyc-status", asyncHandler(KycController.getKycStatus));

router.post(
  "/update-kyc-status",
  authorize("admin", "superadmin"),
  asyncHandler(KycController.updateOverallStatus)
);

router.post(
  "/upload",
  dynamicUpload([
    { name: "panImage", maxCount: 1 },
    { name: "aadhaarImage", maxCount: 1 },
  ]),
  s3UploaderMiddleware("KYC"),
  asyncHandler(KycController.uploadKycDocuments)
);
router.post(
  "/selfie",
  dynamicUpload([{ name: "selfieImage", maxCount: 1 }]),
  s3UploaderMiddleware("KYC"),
  asyncHandler(KycController.uploadSelfie)
);

export default router;
