import { Request, Response, NextFunction } from "express";
import {
  LoanApplication,
  LoanApplicationStatus,
} from "../../modals/loanApplication.model";
import { LoanOffer } from "../../modals/loanOffer.model"; // We need this to fetch associated offers
import ApiError from "../../utils/ApiError";
import ApiResponse from "../../utils/ApiResponse";
import { CommonService } from "../../services/common.services";
import {
  createLoanApplicationValidation,
  updateLoanApplicationValidation,
} from "../../utils/validate/loanApplication.validate";
import { User, UserStatus, VerificationStatus } from "../../modals/user.model";
import { isValidObjectId } from "../../utils/helper";
import mongoose from "mongoose";
import {
  sendLoanApplicationReceivedTemplate,
  sendLoanStatusUpdateTemplate,
} from "../../services/watiCustomTemplates.service";

const loanApplicationService = new CommonService(LoanApplication);

// Placeholder for the background matchmaking/routing service
const loanRoutingService = {
  startRouting: async (application: any) => {
    console.log(
      `[LoanRoutingService] Starting to route application ID: ${application.applicationId}`
    );
  },
};

export class LoanApplicationController {
  private static readonly terminalStatuses: LoanApplicationStatus[] = [
    LoanApplicationStatus.REJECTED,
    LoanApplicationStatus.CLOSED,
  ];

  private static async ensureNoActiveApplication(
    userId: string,
    loanType: string
  ) {
    const activeApplication = await LoanApplication.findOne({
      userId,
      "requestedLoan.loanType": loanType,
      status: { $nin: LoanApplicationController.terminalStatuses },
    })
      .select("applicationId status requestedLoan.loanType")
      .lean();

    if (!activeApplication) return;

    throw new ApiError(
      409,
      `An active ${loanType} loan application already exists (${activeApplication.applicationId || "N/A"} - ${activeApplication.status}). Please complete or close it before creating another ${loanType} application.`,
      activeApplication
    );
  }

  private static normalizeLoanPayload(body: Record<string, any>) {
    const normalized: Record<string, any> = {};

    Object.keys(body || {}).forEach((key) => {
      if (key.startsWith("requestedLoan.")) return;
      normalized[key] = body[key];
    });

    let requestedLoan = body.requestedLoan;
    if (typeof requestedLoan === "string") {
      try {
        requestedLoan = JSON.parse(requestedLoan);
      } catch {
        requestedLoan = undefined;
      }
    }

    if (!requestedLoan) {
      const amount = body["requestedLoan.amount"];
      const tenureMonths = body["requestedLoan.tenureMonths"];
      const purpose = body["requestedLoan.purpose"];
      const loanType = body["requestedLoan.loanType"];
      const hasAny =
        amount !== undefined ||
        tenureMonths !== undefined ||
        purpose !== undefined ||
        loanType !== undefined;
      if (hasAny) {
        requestedLoan = { amount, tenureMonths, purpose, loanType };
      }
    }

    if (requestedLoan) {
      normalized.requestedLoan = requestedLoan;
    }

    return normalized;
  }

  private static hasCoreKycWithoutSelfie(user: any): boolean {
    const pan = user?.kyc?.pan;
    const aadhaar = user?.kyc?.aadhaar;

    const hasPan = Boolean(pan?.url && pan?.number);
    const hasAadhaar = Boolean(aadhaar?.url && aadhaar?.number);
    const panNotRejected = pan?.status !== VerificationStatus.REJECTED;
    const aadhaarNotRejected =
      aadhaar?.status !== VerificationStatus.REJECTED;

    return hasPan && hasAadhaar && panNotRejected && aadhaarNotRejected;
  }

  /**
   * @description Admin creates a loan application for a user
   * @route POST /api/admin/loan-applications
   */
  static async createLoanApplicationByAdmin(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const normalizedBody = LoanApplicationController.normalizeLoanPayload(
        req.body
      );
      const { error, value } = createLoanApplicationValidation.validate(
        normalizedBody
      );
      if (error) {
        throw new ApiError(
          400,
          `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
        );
      }

      if (!req.body.income_proof || !req.body.income_proof[0]?.url) {
        throw new ApiError(400, "Income proof document is required.");
      }
      if (!req.body.bank_statement || !req.body.bank_statement[0]?.url) {
        throw new ApiError(400, "Bank statement document is required.");
      }

      const targetUserId = req.body.userId;
      if (!targetUserId) {
        throw new ApiError(400, "Target user ID is required.");
      }

      const user = await User.findById(targetUserId).lean();
      if (!user) {
        throw new ApiError(404, "User not found.");
      }
      await LoanApplicationController.ensureNoActiveApplication(
        targetUserId,
        value.requestedLoan.loanType
      );

      if (user.status === UserStatus.SUSPENDED) {
        throw new ApiError(
          403,
          "Cannot create a loan application for a suspended user."
        );
      }

      // For now, skip selfie/liveness hard-check and require core KYC only.
      if (!LoanApplicationController.hasCoreKycWithoutSelfie(user)) {
        throw new ApiError(
          403,
          "User must complete PAN and Aadhaar KYC before applying."
        );
      }

      // 5. Check Bank Account Status - must have at least one verified account
      const hasVerifiedBankAccount = user.bankAccounts.some(
        (acc) => acc.verificationStatus === VerificationStatus.VERIFIED
      );
      if (!hasVerifiedBankAccount) {
        throw new ApiError(
          403,
          "User must have at least one verified bank account."
        );
      }

      // 6. Fetch primary/default address
      const primaryAddress =
        user.addresses.find((addr) => addr.isDefault === true) ||
        user.addresses[0];
      if (!primaryAddress) {
        throw new ApiError(
          400,
          "Cannot create loan application for a user without a saved address."
        );
      }
      delete primaryAddress._id;

      // 7. Construct applicant snapshot
      const applicantSnapshot = {
        name: user.name,
        phone: user.phone,
        email: user.email,
        address: primaryAddress,
        kycStatus: user.kyc?.overallStatus || VerificationStatus.PENDING,
      };

      // 8. Construct documents array
      const documents = [
        {
          documentType: "income_proof",
          url: req.body.income_proof[0].url,
          verificationStatus: "pending",
        },
        {
          documentType: "bank_statement",
          url: req.body.bank_statement[0].url,
          verificationStatus: "pending",
        },
      ];

      // 9. Create the loan application
      const newApplication = await LoanApplication.create({
        ...value,
        userId: targetUserId,
        applicationId: `LA${Date.now()}`,
        documents,
        applicantSnapshot,
      });

      try {
        await sendLoanApplicationReceivedTemplate({
          phoneNumber: user?.phone?.number || "",
          loanType: value.requestedLoan.loanType,
          amount: value.requestedLoan.amount,
          skipIfDisabled: true,
        });
      } catch (watiError: any) {
        console.log(
          "WATI loan_application_received send failed (admin create):",
          watiError?.message || watiError,
          watiError?.data || ""
        );
      }

      // 10. Trigger async routing
      loanRoutingService.startRouting(newApplication);

      return res
        .status(201)
        .json(
          new ApiResponse(
            201,
            newApplication,
            "Loan application created successfully by admin."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Creates a new loan application for the logged-in user.
   * Includes checks for user status, KYC verification, bank account verification,
   * and creates an applicant snapshot.
   * @route POST /api/loan-applications
   */
  static async createLoanApplication(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      // 1. Validate the user's input (loan amount, tenure, etc.)
      const normalizedBody = LoanApplicationController.normalizeLoanPayload(
        req.body
      );
      const { error, value } = createLoanApplicationValidation.validate(
        normalizedBody
      );
      if (error) {
        throw new ApiError(
          400,
          `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
        );
      }

      // 2. Check for the presence of document URLs from middleware
      if (!req.body.income_proof || !req.body.income_proof[0]?.url) {
        throw new ApiError(400, "Income proof document is required.");
      }
      if (!req.body.bank_statement || !req.body.bank_statement[0]?.url) {
        throw new ApiError(400, "Bank statement document is required.");
      }

      // 3. Fetch the current user's full profile for checks and snapshot
      const user = await User.findById(req.user._id).lean();
      if (!user) {
        throw new ApiError(404, "User not found.");
      }
      await LoanApplicationController.ensureNoActiveApplication(
        String(req.user._id),
        value.requestedLoan.loanType
      );

      // 4. Check User Status - Cannot apply if suspended
      if (user.status === UserStatus.SUSPENDED) {
        throw new ApiError(
          403,
          "Your account is suspended. Please contact support."
        );
      }

      // For now, skip selfie/liveness hard-check and require core KYC only.
      if (!LoanApplicationController.hasCoreKycWithoutSelfie(user)) {
        throw new ApiError(
          403,
          "Please complete PAN and Aadhaar KYC before applying for a loan."
        );
      }

      // 6. Check Bank Account Status - Must have at least one verified account
      const hasVerifiedBankAccount = user.bankAccounts.some(
        (acc) => acc.verificationStatus === VerificationStatus.VERIFIED
      );
      if (!hasVerifiedBankAccount) {
        throw new ApiError(
          403,
          "You must have at least one verified bank account linked to apply for a loan."
        );
      }

      const primaryAddress =
        user.addresses.find((addr) => addr.isDefault === true) ||
        user.addresses[0];
      if (!primaryAddress) {
        throw new ApiError(
          400,
          "Cannot apply for a loan without a saved address."
        );
      }
      delete primaryAddress._id;

      const applicantSnapshot = {
        name: user.name,
        phone: user.phone,
        email: user.email,
        address: primaryAddress,
        kycStatus: user.kyc.overallStatus,
      };

      const documents = [
        {
          documentType: "income_proof",
          url: req.body.income_proof[0].url,
          verificationStatus: "pending",
        },
        {
          documentType: "bank_statement",
          url: req.body.bank_statement[0].url,
          verificationStatus: "pending",
        },
      ];

      const newApplication = await LoanApplication.create({
        ...value,
        userId: req.user._id,
        applicationId: `LA${Date.now()}`,
        documents: documents,
        applicantSnapshot: applicantSnapshot,
      });

      try {
        await sendLoanApplicationReceivedTemplate({
          phoneNumber: user?.phone?.number || "",
          loanType: value.requestedLoan.loanType,
          amount: value.requestedLoan.amount,
          skipIfDisabled: true,
        });
      } catch (watiError: any) {
        console.log(
          "WATI loan_application_received send failed (user create):",
          watiError?.message || watiError,
          watiError?.data || ""
        );
      }

      loanRoutingService.startRouting(newApplication);

      return res
        .status(201)
        .json(
          new ApiResponse(
            201,
            newApplication,
            "Loan application submitted successfully. We will notify you when offers are available."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Fetches a paginated list of all loan applications for the currently logged-in user.
   * @route GET /api/loan-applications/my-history
   */
  static async getMyLoanApplications(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const query = {
        ...req.query,
        userId: req.user._id,
      };

      const data = await loanApplicationService.getAll(query);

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
   * @description Fetches the details of a single loan application, including any offers made.
   * @route GET /api/loan-applications/:id
   */
  static async getLoanApplicationById(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { applicationId } = req.params;

      if (!isValidObjectId(applicationId)) {
        throw new ApiError(404, "Use the Valida Loan application Id.");
      }

      const applicationDoc = await LoanApplication.findById(applicationId)
        .select("userId")
        .lean();

      if (!applicationDoc) {
        throw new ApiError(404, "Loan application not found.");
      }

      if (
        req.user?.role === "user" &&
        String(applicationDoc.userId) !== String(req.user?._id)
      ) {
        throw new ApiError(
          403,
          "Forbidden: You cannot access another user's loan application."
        );
      }

      const application = await loanApplicationService.getById(applicationId);

      // 2️⃣ Handle not found
      if (!application) {
        throw new ApiError(404, "Loan application not found.");
      }

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            application,
            "Application details fetched successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  static async getAllApplications(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const pipeline = [
        {
          $lookup: {
            from: "users",
            localField: "userId",
            foreignField: "_id",
            as: "userData",
          },
        },
        {
          $unwind: {
            path: "$userData",
            preserveNullAndEmptyArrays: true,
          },
        },

        {
          $project: {
            _id: 1,
            applicationId: 1,
            requestedLoan: 1,
            status: 1,
            documents: 1,
            applicantSnapshot: 1,
            createdAt: 1,

            user: {
              _id: "$userData._id",
              name: "$userData.name",
              phone: "$userData.phone",
              email: "$userData.email",
              status: "$userData.status",
              kycOverallStatus: "$userData.kyc.overallStatus",
            },
          },
        },
      ];

      const data = await loanApplicationService.getAll(req.query, pipeline);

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
   * @description Update a loan application (Admin only)
   * @route PATCH /api/loan-applications/:applicationId
   */
  static async updateLoanApplicationByAdmin(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { applicationId } = req.params;
      if (!isValidObjectId(applicationId)) {
        throw new ApiError(400, "Invalid loan application ID.");
      }

      const normalizedBody = LoanApplicationController.normalizeLoanPayload(
        req.body
      );
      const { error, value } = updateLoanApplicationValidation.validate(
        normalizedBody
      );
      if (error) {
        throw new ApiError(
          400,
          `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
        );
      }

      const application = await LoanApplication.findById(applicationId);
      if (!application) {
        throw new ApiError(404, "Loan application not found.");
      }

      const previousStatus = application.status;
      const statusNote = value.statusNote;
      delete (value as any).statusNote;

      Object.assign(application, value);

      if (value.status && value.status !== previousStatus) {
        application.statusHistory.push({
          status: value.status,
          timestamp: new Date(),
          notes: statusNote || "Status updated by admin.",
          changedBy: "admin",
        });
      }

      const updated = await application.save();

      if (value.status && value.status !== previousStatus) {
        try {
          await sendLoanStatusUpdateTemplate({
            phoneNumber: updated?.applicantSnapshot?.phone?.number || "",
            name: updated?.applicantSnapshot?.name,
            loanType: updated?.requestedLoan?.loanType,
            applicationId: updated?.applicationId,
            status: updated?.status,
            skipIfDisabled: true,
          });
        } catch (watiError: any) {
          console.log(
            "WATI loan_status_update send failed (admin update):",
            watiError?.message || watiError,
            watiError?.data || ""
          );
        }
      }

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            updated,
            "Loan application updated successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }
}
