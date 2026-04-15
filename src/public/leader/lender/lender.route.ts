// routes/lender.routes.ts

import { Router } from "express";
import { LenderController } from "./lender.controller";
import { asyncHandler } from "../../../utils/asyncHandler";
import {
  authenticateToken,
  authorize,
} from "../../../middlewares/authMiddleware";
import {
  dynamicUpload,
  s3UploaderMiddleware,
} from "../../../middlewares/s3FileUploadMiddleware";
import kycRoutes from "../kyc/kyc.routes";

const router = Router();

/* -------------------------------- PUBLIC ROUTES -------------------------------- */

router.post("/send-otp", asyncHandler(LenderController.GenerateOtp));

router.post("/verify-otp", asyncHandler(LenderController.verifyOtp));

// Lender Login
router.post("/login", asyncHandler(LenderController.login));

// Create a new lender (Admin Only)
router.post(
  "/",
  authenticateToken,
  authorize("admin"),
  dynamicUpload([
    { name: "pan", maxCount: 1 },
    { name: "gst", maxCount: 1 },
    { name: "aadhaar", maxCount: 1 },
  ]),
  s3UploaderMiddleware("Lender"),
  asyncHandler(LenderController.createLender)
);

/* ------------------------------- PROTECTED ROUTES ------------------------------- */
router.use(authenticateToken);

/* ------------------------------ ADMIN-ONLY ROUTES ------------------------------- */

// Get all lenders
router.get(
  "/",
  authorize("admin"),
  asyncHandler(LenderController.getAllLenders)
);

// Delete lender
router.delete(
  "/:lenderId",
  authorize("admin"),
  asyncHandler(LenderController.deleteLender)
);

/* -------------------------------- LENDER ROUTES -------------------------------- */

// Get lender by ID
router.get(
  "/get-lender/:lenderId?",
  asyncHandler(LenderController.getLenderById)
);

// Update lender
router.put(
  "/:lenderId",
  dynamicUpload([
    { name: "pan", maxCount: 1 },
    { name: "gst", maxCount: 1 },
    { name: "aadhaar", maxCount: 1 },
    { name: "logo", maxCount: 1 },
  ]),
  s3UploaderMiddleware("Lender"),
  asyncHandler(LenderController.updateLender)
);

/* --------------------------------- KYC ROUTES ---------------------------------- */
router.use("/kyc", kycRoutes);

export default router;
