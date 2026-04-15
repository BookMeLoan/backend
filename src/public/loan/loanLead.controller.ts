import ApiError from "../../utils/ApiError";
import { User } from "../../modals/user.model";
import ApiResponse from "../../utils/ApiResponse";
import { Request, Response, NextFunction } from "express";
import { LoanLead, LoanLeadType } from "../../modals/loanLead.model";

const FIELD_MAP: Record<LoanLeadType, string[]> = {
  personal: [
    "fullName",
    "requestedAmount",
    "tenure",
    "monthlyIncome",
    "employmentType",
    "existingEmi",
    "purpose",
    // "addressProof",
  ],
  home: [
    "propertyCity",
    "propertyValue",
    "downPayment",
    "annualIncome",
    "coApplicant",
    "constructionStage",
    "balanceTransfer",
    "usageType",
  ],
  home_loan: [
    "propertyLocation",
    "propertyType",
    "propertyValue",
    "existingLoanBalance",
    "monthlyRentalIncome",
    "downPaymentAmount",
    "employmentStatus",
    "annualIncome",
    "propertyCity",
    "propertyValue",
    "downPayment",
    "annualIncome",
    "coApplicant",
    "constructionStage",
    "balanceTransfer",
    "usageType",
  ],
  education: [
    "courseName",
    "university",
    "country",
    "sessionStart",
    "tuitionCost",
    "livingCost",
    "scholarshipStatus",
    "guardianIncome",
    "collateral",
  ],
  business: [
    "businessName",
    "constitution",
    "gstNumber",
    "incorporationYear",
    "annualRevenue",
    "profitMargin",
    "workingCapitalNeed",
    "collateralOffered",
    "avgBankBalance",
  ],
};

export class LoanLeadController {
  /**
   * @description Accept lead submission from explore loan type screens.
   * @route POST /api/loan/:loanType/apply
   * @access Private (user/admin)
   */
  static async submitLead(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const loanType = (
        req.params.loanType || ""
      ).toLowerCase() as LoanLeadType;
      if (!Object.keys(FIELD_MAP).includes(loanType)) {
        throw new ApiError(400, "Unsupported loan type.");
      }

      const allowedFields = FIELD_MAP[loanType];
      const payload: Record<string, string> = {};
      allowedFields.forEach((key) => {
        const value = req.body?.[key];
        if (typeof value === "string") {
          payload[key] = value;
        }
      });

      const progress =
        typeof req.body?.progress === "number"
          ? req.body.progress
          : Number(req.body?.progress) || 0;

      const user =
        req.user?._id &&
        (await User.findById(req.user._id).select("name email phone"));

      const applicantName =
        payload.fullName ||
        payload.businessName ||
        user?.name ||
        req.body?.name ||
        "Guest User";

      const lead = await LoanLead.create({
        userId: user?._id,
        loanType,
        payload,
        progress,
        applicantName,
        contactEmail: user?.email,
        contactPhone: user?.phone?.number,
      });

      return res
        .status(201)
        .json(new ApiResponse(201, lead, "Loan request captured."));
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Get all leads (admin only)
   * @route GET /api/loan/leads
   */
  static async getAllLeads(req: Request, res: Response, next: NextFunction) {
    try {
      const { status, from, to } = req.query;
      const filter: any = {};
      if (status && typeof status === "string") filter.status = status;
      if (from || to) {
        filter.createdAt = {};
        if (from && !isNaN(Date.parse(String(from)))) {
          filter.createdAt.$gte = new Date(String(from));
        }
        if (to && !isNaN(Date.parse(String(to)))) {
          filter.createdAt.$lte = new Date(String(to));
        }
      }

      const leads = await LoanLead.find(filter).sort({ createdAt: -1 });
      return res
        .status(200)
        .json(new ApiResponse(200, leads, "Leads fetched successfully."));
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Get leads for logged-in user
   * @route GET /api/loan/leads/my
   */
  static async getMyLeads(
    req: Request | any,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const { status, from, to } = req.query;
      const filter: any = { userId: req.user?._id };
      if (status && typeof status === "string") filter.status = status;
      if (from || to) {
        filter.createdAt = {};
        if (from && !isNaN(Date.parse(String(from)))) {
          filter.createdAt.$gte = new Date(String(from));
        }
        if (to && !isNaN(Date.parse(String(to)))) {
          filter.createdAt.$lte = new Date(String(to));
        }
      }

      const leads = await LoanLead.find(filter).sort({ createdAt: -1 });
      return res
        .status(200)
        .json(new ApiResponse(200, leads, "My leads fetched successfully."));
    } catch (error) {
      next(error);
    }
  }
}
