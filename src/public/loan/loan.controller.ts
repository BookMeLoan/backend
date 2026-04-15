import { Request, Response, NextFunction } from "express";
import { Loan, LoanStatus, EMIStatus } from "../../modals/loan.model";
import { LoanOffer, LoanOfferStatus } from "../../modals/loanOffer.model";
import { Transaction } from "../../modals/transaction.model";
import ApiError from "../../utils/ApiError";
import ApiResponse from "../../utils/ApiResponse";
import { confirmDisbursalValidation } from "../../utils/validate/loan.validate";
import { User, VerificationStatus } from "../../modals/user.model";
import { CommonService } from "../../services/common.services";

const loanService = new CommonService(Loan);

// Mock service for e-signing providers like Digio/Leegality
const eSignService = {
  createAgreement: async (loan: any) => {
    console.log(
      `[ESignService] Creating agreement for loan ID: ${loan.loanId}`
    );
    // Simulate getting a session ID and URL from the provider
    const sessionId = `sess_${Date.now()}`;
    const signUrl = `https://esign-provider.com/session/${sessionId}`;
    return { sessionId, signUrl };
  },
};

export class LoanController {
  /**
   * @description [USER ONLY] Creates the final 'Loan' document and initiates the e-signing process.
   * This version correctly sets the status, handles e-sign session, and avoids storing EMI history.
   * @route POST /api/loans/:offerId/initiate-agreement
   */
  static async initiateESignAgreement(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { offerId } = req.params;

      // 1. Fetch and validate the accepted offer
      const offer = await LoanOffer.findById(offerId);
      if (
        !offer ||
        String(offer.userId) !== String(req.user._id) ||
        offer.status !== LoanOfferStatus.ACCEPTED
      ) {
        throw new ApiError(
          404,
          "Accepted loan offer not found or access denied."
        );
      }

      // 2. Prevent duplicate agreements
      const existingLoan = await Loan.findOne({ offerId: offer._id });
      if (existingLoan) {
        throw new ApiError(
          400,
          "An agreement for this loan offer has already been initiated."
        );
      }

      // 3. Extract and map loan details safely
      const offerDetails = offer.offerDetails || {};
      const {
        offeredAmount,
        interestRate,
        interestType,
        tenureMonths,
        emiAmount,
        processingFee,
      } = offerDetails;

      // Validate required offer fields
      if (!offeredAmount || !interestRate || !tenureMonths || !emiAmount) {
        throw new ApiError(
          400,
          "Invalid or incomplete offer details — missing principal, rate, or tenure."
        );
      }

      // 4. Create a new Loan document
      const newLoan = await Loan.create({
        loanId: `LN${Date.now()}`,
        applicationId: offer.applicationId,
        offerId: offer._id,
        userId: offer.userId,
        lenderId: offer.lenderId,

        // ✅ Map correctly to LoanSchema fields
        loanDetails: {
          principalAmount: offeredAmount,
          interestRate,
          interestType,
          tenureMonths,
          emiAmount,
          processingFee: processingFee || 0,
        },

        repaymentSummary: {
          remainingPrincipal: offeredAmount,
          nextDueDate: new Date(new Date().setMonth(new Date().getMonth() + 1)),
        },

        status: LoanStatus.AWAITING_DISBURSAL,
      });

      // 5. Start eSign process
      const { sessionId, signUrl } = await eSignService.createAgreement(
        newLoan
      );

      // 6. Save session details for webhook tracking
      newLoan.agreementDetails = {
        providerSessionId: sessionId,
        eSignProvider: "mock-provider",
      };
      await newLoan.save();

      // 7. Send response
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            { signUrl, loan: newLoan },
            "E-Sign agreement initiated successfully. Please complete the signing process."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description [LENDER ONLY] Confirms loan disbursal.
   * @route POST /api/loans/:loanId/confirm-disbursal
   */
  static async confirmDisbursal(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { loanId } = req.params;
      const lenderId = req.user._id;

      // 1️⃣ Validate input (UTR and amount only)
      const { error, value } = confirmDisbursalValidation.validate(req.body);
      if (error) {
        throw new ApiError(400, error.details[0].message);
      }

      // 2️⃣ Fetch loan and check lender access
      const loan = await Loan.findById(loanId);
      if (!loan || String(loan.lenderId) !== String(lenderId)) {
        throw new ApiError(404, "Loan not found or access denied.");
      }

      // 3️⃣ Ensure loan is ready for disbursal
      if (loan.status !== LoanStatus.AWAITING_DISBURSAL) {
        throw new ApiError(
          400,
          `Cannot confirm disbursal — current status is '${loan.status}'. Loan must be signed first.`
        );
      }

      // 4️⃣ Fetch borrower's verified default bank account only
      const user = await User.findById(loan.userId)
        .select("bankAccounts")
        .lean();

      if (!user?.bankAccounts?.length) {
        throw new ApiError(404, "Borrower has no bank accounts on record.");
      }

      const defaultAccount = user.bankAccounts.find(
        (acc) =>
          acc.isDefault === true &&
          acc.verificationStatus === VerificationStatus.VERIFIED
      );

      if (!defaultAccount) {
        throw new ApiError(
          400,
          "No verified default bank account found for this borrower."
        );
      }

      // 5️⃣ Update loan disbursal details (use default account only)
      loan.disbursalDetails = {
        disbursedAmount: value.disbursedAmount,
        utrNumber: value.utrNumber,
        disbursalDate: new Date(),
        destinationAccount: `**** **** **** ${defaultAccount.accountNumber.slice(
          -4
        )}`,
      };

      loan.status = LoanStatus.ACTIVE; // Move loan to Active
      await loan.save();

      // 6️⃣ Optionally trigger notifications / audit logs here
      // notificationService.sendDisbursalConfirmation(user.phone.number, value.disbursedAmount);

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            loan,
            "Disbursal confirmed successfully using borrower's default verified bank account."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description [USER ONLY] Gets details of an active loan and its transaction history.
   * Includes populating the lender's name for display purposes.
   * @route GET /api/loans/:loanId/details
   */
  static async getMyLoanDetails(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { loanId } = req.params;
      const userId = req.user._id;

      // 1. Find the loan belonging to the logged-in user
      const loan = await Loan.findOne({ _id: loanId, userId: userId })
        // ✨ REFINEMENT: Populate the lender's legal name from the referenced Lender document
        .populate({
          path: "lenderId",
          select: "businessInfo.legalName", // Only select the fields needed
        })
        .lean(); // Use .lean() for performance

      if (!loan) {
        throw new ApiError(404, "Loan not found or access denied.");
      }

      // 2. Find all transactions associated with this loan
      const transactions = await Transaction.find({ loanId: loan._id })
        .sort({ emiNumber: 1 }) // Sort by EMI number for chronological order
        .lean();

      // 3. Return the loan details and its transaction history
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            { loan, transactions },
            "Loan details and transaction history fetched successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  static async getMyLoans(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const statusRaw = req.query?.status;
      const filter: any = {
        userId: req.user._id,
      };

      if (typeof statusRaw === "string" && statusRaw.trim()) {
        filter.status = statusRaw.trim().toLowerCase();
      }

      const limitRaw = parseInt(String(req.query?.limit ?? "20"), 10);
      const limit = Number.isNaN(limitRaw) ? 20 : Math.max(limitRaw, 1);

      const loans = await Loan.find(filter)
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

      return res
        .status(200)
        .json(new ApiResponse(200, loans, "My loans fetched successfully."));
    } catch (error) {
      next(error);
    }
  }

  static async getAllLoans(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const pipeline = [
        // Join user data
        {
          $lookup: {
            from: "users",
            localField: "userId",
            foreignField: "_id",
            as: "userData",
          },
        },
        { $unwind: { path: "$userData", preserveNullAndEmptyArrays: true } },
        {
          $lookup: {
            from: "lenders",
            localField: "lenderId",
            foreignField: "_id",
            as: "lenderData",
          },
        },
        { $unwind: { path: "$lenderData", preserveNullAndEmptyArrays: true } },

        // Join application data
        {
          $lookup: {
            from: "loanapplications",
            localField: "applicationId",
            foreignField: "_id",
            as: "applicationData",
          },
        },
        {
          $unwind: {
            path: "$applicationData",
            preserveNullAndEmptyArrays: true,
          },
        },

        // Project only the fields we want
        {
          $project: {
            _id: 1,
            status: 1,
            createdAt: 1,
            updatedAt: 1,
            offerDetails: 1,
            user: {
              _id: "$userData._id",
              name: "$userData.name",
              email: "$userData.email",
              phone: "$userData.phone",
            },
            lender: {
              _id: "$lenderData._id",
              legalName: "$lenderData.businessInfo.legalName",
              logoUrl: "$lenderData.businessInfo.logoUrl",
            },
            application: {
              _id: "$applicationData._id",
              loanAmount: "$applicationData.loanAmount",
              purpose: "$applicationData.purpose",
              status: "$applicationData.status",
            },
          },
        },
        { $sort: { createdAt: -1 } }, // latest first
      ];
      const query =
        req.user?.role === "lender"
          ? { ...req.query, lenderId: req.user?._id }
          : req.query;

      const data = await loanService.getAll(query, pipeline);
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            data,
            "Loan application history fetched successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description [ADMIN ONLY] Get EMI Monitoring dashboard
   * @route GET /api/admin/loans/emi-monitoring
   */
  static async getEMIMonitoring(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const loans = await Loan.find({
        status: { $in: [LoanStatus.ACTIVE, LoanStatus.OVERDUE] },
      }).lean();

      const emiDashboard = loans.map((loan) => ({
        loanId: loan.loanId,
        userId: loan.userId,
        lenderId: loan.lenderId,
        totalEMIs: loan.emiHistory.length,
        emisPaid: loan.emiHistory.filter((e) => e.status === EMIStatus.PAID)
          .length,
        emisPending: loan.emiHistory.filter(
          (e) => e.status === EMIStatus.PENDING
        ).length,
        emisOverdue: loan.emiHistory.filter(
          (e) => e.status === EMIStatus.OVERDUE
        ).length,
        nextDueDate: loan.repaymentSummary.nextDueDate,
        remainingPrincipal: loan.repaymentSummary.remainingPrincipal,
      }));

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            emiDashboard,
            "EMI Monitoring fetched successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description [ADMIN ONLY] Get Finance & Commission dashboard
   * @route GET /api/admin/loans/finance-dashboard
   */
  static async getFinanceDashboard(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const loans = await Loan.find({ status: LoanStatus.ACTIVE }).lean();

      let totalPrincipalCollected = 0;
      let totalInterestCollected = 0;
      let totalCommission = 0;

      loans.forEach((loan) => {
        totalPrincipalCollected += loan.repaymentSummary.principalPaid || 0;
        totalInterestCollected += loan.repaymentSummary.interestPaid || 0;
        totalCommission += (loan.repaymentSummary.interestPaid || 0) * 0.02; // 2% commission
      });

      const financeDashboard = {
        totalLoans: loans.length,
        totalPrincipalCollected,
        totalInterestCollected,
        totalCommission,
      };

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            financeDashboard,
            "Finance dashboard fetched successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }
}
