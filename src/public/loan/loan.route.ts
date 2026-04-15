import { Router } from "express";
import { LoanController } from "./loan.controller";
import { authenticateToken, authorize } from "../../middlewares/authMiddleware";
import { asyncHandler } from "../../utils/asyncHandler";
import { LoanLeadController } from "./loanLead.controller";

const router = Router();

// --- USER-SPECIFIC ROUTES (Requires User Authentication) ---
router.post(
  "/:loanType/apply",
  authenticateToken,
  authorize("user", "admin", "superadmin"),
  asyncHandler(LoanLeadController.submitLead)
);

router.get(
  "/leads/my",
  authenticateToken,
  authorize("user", "admin", "superadmin"),
  asyncHandler(LoanLeadController.getMyLeads)
);

router.get(
  "/leads",
  authenticateToken,
  authorize("admin"),
  asyncHandler(LoanLeadController.getAllLeads)
);

/**
 * @route   POST /api/loans/:offerId/initiate-agreement
 * @desc    A user initiates the e-signing process for an offer they have accepted.
 * @access  Private (User only)
 */
router.post(
  "/:offerId/initiate-agreement",
  authenticateToken,
  authorize("user", "admin", "superadmin"),
  asyncHandler(LoanController.initiateESignAgreement)
);

router.get(
  "/my",
  authenticateToken,
  authorize("user", "admin", "superadmin"),
  asyncHandler(LoanController.getMyLoans)
);

/**
 * @route   GET /api/loans/:loanId/details
 * @desc    A user fetches the details of one of their active loans, including payment history.
 * @access  Private (User only)
 */
router.get(
  "/:loanId/details",
  authenticateToken,
  authorize("user", "admin", "superadmin"),
  asyncHandler(LoanController.getMyLoanDetails)
);

// --- LENDER-SPECIFIC ROUTES (Requires Lender Authentication) ---

/**
 * @route   POST /api/loans/:loanId/confirm-disbursal
 * @desc    A lender confirms that they have sent the money to the user.
 * @access  Private (Lender only)
 */
router.post(
  "/:loanId/confirm-disbursal",
  authenticateToken,
  authorize("lender"),
  asyncHandler(LoanController.confirmDisbursal)
);

router.get(
  "/",
  authenticateToken,
  authorize("admin", "superadmin", "lender"),
  asyncHandler(LoanController.getAllLoans)
);

export default router;
