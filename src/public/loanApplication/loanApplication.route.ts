import { Router } from "express";
import { LoanApplicationController } from "./loanApplication.contoller";
import { authenticateToken, authorize } from "../../middlewares/authMiddleware";
import { asyncHandler } from "../../utils/asyncHandler";
import {
  dynamicUpload,
  s3UploaderMiddleware,
} from "../../middlewares/s3FileUploadMiddleware";
import { config } from "../../config/config";

const documentUploadOptions = {
  allowedMimeTypes: [
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "application/pdf",
  ],
  maxFileSizeMB: config.uploads?.maxFileSizeMB,
};

const router = Router();

// Protect all routes
router.use(authenticateToken);

/**
 * @route   GET /api/loan-applications
 * @desc    [ADMIN, LENDER] Fetch all loan applications in the system
 * @access  Private (ADMIN, LENDER)
 */
// this route lists all loan applications (used by admins or lenders)
router.get(
  "/",
  authorize("admin", "superadmin", "lender"),
  asyncHandler(LoanApplicationController.getAllApplications)
);

/**
 * @route   GET /api/loan-applications/my-history
 * @desc    [USER, ADMIN] Fetch all loan applications created by the logged-in user
 * @access  Private (USER, ADMIN)
 */
// this route displays all loan applications for the currently logged-in user
router.get(
  "/my-history",
  authorize("user", "admin", "superadmin"),
  asyncHandler(LoanApplicationController.getMyLoanApplications)
);

/**
 * @route   GET /api/loan-applications/:id
 * @desc    [USER, LENDER, ADMIN] Fetch details of a specific loan application by ID
 * @access  Private (USER, LENDER, ADMIN)
 */
// this route displays a single loan application’s details by its ID
router.get(
  "/:applicationId",
  authorize("user", "admin", "superadmin"),
  asyncHandler(LoanApplicationController.getLoanApplicationById)
);

/**
 * @route   PATCH /api/loan-applications/:applicationId
 * @desc    [ADMIN] Update a loan application (status/loan details)
 * @access  Private (ADMIN)
 */
router.patch(
  "/:applicationId",
  authorize("admin", "superadmin"),
  asyncHandler(LoanApplicationController.updateLoanApplicationByAdmin)
);

/**
 * @route   POST /api/loan-applications
 * @desc    [Admin] Create a new loan application (with document upload)
 * @access  Admin
 */
// this route allows a user to create a new loan application and upload supporting documents
router.post(
  "/createByAdmin",
  authorize("admin", "superadmin"),
  dynamicUpload(
    [
      { name: "income_proof", maxCount: 1 },
      { name: "bank_statement", maxCount: 1 },
    ],
    documentUploadOptions
  ),
  s3UploaderMiddleware("loan-docs"),
  asyncHandler(LoanApplicationController.createLoanApplicationByAdmin)
);

/**
 * @route   POST /api/loan-applications
 * @desc    [USER] Create a new loan application (with document upload)
 * @access  Private (USER)
 */
// this route allows a user to create a new loan application and upload supporting documents
router.post(
  "/",
  authorize("user"),
  dynamicUpload(
    [
      { name: "income_proof", maxCount: 1 },
      { name: "bank_statement", maxCount: 1 },
    ],
    documentUploadOptions
  ),
  s3UploaderMiddleware("loan-docs"),
  asyncHandler(LoanApplicationController.createLoanApplication)
);

export default router;
