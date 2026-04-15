import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { LoanOfferController } from "./loanOffer.controller";
import { authenticateToken, authorize } from "../../middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);

/**
 * @route   POST /api/loan-offers/:applicationId
 * @desc    [LENDER] Creates a new loan offer for a user's application
 * @access  Private (LENDER , Admin)
 */
router.post(
  "/create/:applicationId/:lenderId?",
  authorize("lender", "admin", "superadmin"),
  asyncHandler(LoanOfferController.createOffer)
);

router.post(
  "/create-global",
  authorize("admin"),
  asyncHandler(LoanOfferController.createGlobalOffer)
);

/**
 * @route   POST /api/loan-offers/:offerId/accept
 * @desc    [USER] Accepts a loan offer
 * @access  Private (USER)
 */
router.post(
  "/:offerId/accept",
  authorize("user"),
  asyncHandler(LoanOfferController.acceptOffer)
);

/**
 * @route   GET /api/loan-offers/application/:applicationId
 * @desc    [USER] Get all offers for a specific application
 * @access  Private (USER)
 */
// this is display the all offer for the application
router.get(
  "/application/:applicationId",
  authorize("user", "admin", "superadmin"),
  asyncHandler(LoanOfferController.getOffersForApplication)
);

router.get("/my", authorize("user"), asyncHandler(LoanOfferController.getMyOffers));

/**
 * @route   GET /api/loan-offers/my/history
 * @desc    [USER] Get user’s offer history (paginated)
 * @access  Private (USER)
 */
// this is display the all offer for the user for all application
router.get(
  "/my/history",
  authorize("user"),
  asyncHandler(LoanOfferController.getMyOfferHistory)
);

router.get(
  "/",
  authorize("admin", "superadmin", "lender"),
  asyncHandler(LoanOfferController.getAllLoanOffers)
);

export default router;
