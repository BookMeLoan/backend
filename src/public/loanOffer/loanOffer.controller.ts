import { Request, Response, NextFunction } from "express";
import {
  LoanApplication,
  LoanApplicationStatus,
} from "../../modals/loanApplication.model";
import mongoose from "mongoose";
import ApiError from "../../utils/ApiError";
import { User } from "../../modals/user.model";
import ApiResponse from "../../utils/ApiResponse";
import { CommonService } from "../../services/common.services";
import { Lender, LenderAccountStatus } from "../../modals/lender.model";
import { LoanOffer, LoanOfferStatus } from "../../modals/loanOffer.model";
import { createLoanOfferValidation } from "../../utils/validate/loanOffer.validate";
import { NotificationService } from "../../services/notification.service";
import { sendLoanStatusUpdateTemplate } from "../../services/watiCustomTemplates.service";

const loanOfferService = new CommonService(LoanOffer);

export class LoanOfferController {
  /**
   * @description [LENDER ONLY] Creates a new loan offer for a specific application.
   * Includes checks for application status, duplicate offers, and lender blacklist status.
   * @route POST /api/loan-offers/:applicationId
   */
  static async createOffer(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      // 1. Validate Input and Get Authenticated Lender
      const { applicationId, lenderId: lenderIdParam } = req.params;
      const actorRole = req.user?.role;
      let lenderId: string | undefined;

      if (actorRole === "lender") {
        lenderId = req.user?._id;
      } else if (actorRole === "admin" || actorRole === "superadmin") {
        lenderId = lenderIdParam;
      }

      if (!lenderId) {
        throw new ApiError(400, "Lender ID is required to create an offer.");
      }

      if (!mongoose.Types.ObjectId.isValid(lenderId)) {
        throw new ApiError(400, "Invalid Lender ID format.");
      }

      const { error, value } = createLoanOfferValidation.validate(req.body);
      if (error) {
        throw new ApiError(
          400,
          `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
        );
      }

      // 2. Fetch Application & Lender in parallel, Perform Checks
      const [application, lender] = await Promise.all([
        LoanApplication.findById(applicationId),
        Lender.findById(lenderId)
          .select("accountStatus lendingParameters.maxLoanCap")
          .lean(),
      ]);

      // Check Application
      if (!application) {
        throw new ApiError(404, "Loan application not found.");
      }
      const validStatuses = [
        LoanApplicationStatus.SUBMITTED,
        LoanApplicationStatus.ROUTED_TO_LENDERS,
        LoanApplicationStatus.OFFERS_AVAILABLE,
      ];
      if (!validStatuses.includes(application.status)) {
        throw new ApiError(
          400,
          `Cannot create offer. Application status is '${application.status}'.`
        );
      }

      if (!lender) {
        throw new ApiError(404, "Lender profile not found.");
      }
      if (lender.accountStatus === LenderAccountStatus.BLACKLISTED) {
        throw new ApiError(
          403,
          "Forbidden: Your account is currently blacklisted and cannot create offers."
        );
      }

      const offeredAmount = value.offerDetails.offeredAmount;
      const maxLoanCap = lender.lendingParameters?.maxLoanCap;

      if (maxLoanCap && offeredAmount > maxLoanCap) {
        throw new ApiError(
          400,
          `Offer amount (₹${offeredAmount}) exceeds your maximum allowed limit (₹${maxLoanCap}).`
        );
      }

      // Check for Existing Offer (Your logic is good)
      const existingOffer = await LoanOffer.findOne({
        applicationId,
        lenderId,
      });
      if (existingOffer) {
        throw new ApiError(
          400,
          "You have already submitted an offer for this application."
        );
      }

      // 3. Create the Loan Offer (Your logic is good)
      const newOffer = await LoanOffer.create({
        ...value,
        applicationId,
        lenderId,
        userId: application.userId,
      });

      NotificationService.send(
        {
          type: "offer-unlocked",
          title: "New loan offer unlocked",
          message: `A new ${value.loanType || "loan"} offer is ready to view.`,
          toUserId: application.userId.toString(),
          toRole: "user" as any,
          fromUser: { _id: lenderId.toString(), role: "lender" as any },
        },
        { _id: lenderId as any, role: "lender" as any }
      ).catch(() => {});

      // 4. Update the parent application's status if necessary (Your logic is good)
      if (application.status !== LoanApplicationStatus.OFFERS_AVAILABLE) {
        application.status = LoanApplicationStatus.OFFERS_AVAILABLE;
        await application.save();

        try {
          await sendLoanStatusUpdateTemplate({
            phoneNumber: application?.applicantSnapshot?.phone?.number || "",
            name: application?.applicantSnapshot?.name,
            loanType: application?.requestedLoan?.loanType,
            applicationId: application?.applicationId,
            status: application?.status,
            skipIfDisabled: true,
          });
        } catch (watiError: any) {
          console.log(
            "WATI loan_status_update send failed (offers_available):",
            watiError?.message || watiError,
            watiError?.data || ""
          );
        }
      }

      return res
        .status(201)
        .json(
          new ApiResponse(
            201,
            newOffer,
            "Loan offer has been successfully created and sent to the user."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description [USER ONLY] Accepts a specific loan offer. This is a critical, multi-step process.
   * This is triggered by a user from their "Compare Offers" screen.
   * @route POST /api/loan-offers/:offerId/accept
   */
  static async acceptOffer(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    let session: mongoose.ClientSession | null = null;
    try {
      const { offerId } = req.params;
      const userId = req.user._id;
      let acceptedOffer: any = null;
      let acceptedApplication: any = null;

      session = await mongoose.startSession();
      const txSession = session;
      await txSession.withTransaction(async () => {
        const offerToAccept = await LoanOffer.findOne({
          _id: offerId,
          userId,
        }).session(txSession);

        if (!offerToAccept) {
          throw new ApiError(
            404,
            "Loan offer not found or you do not have permission to accept it."
          );
        }

        if (offerToAccept.status !== LoanOfferStatus.PENDING) {
          throw new ApiError(
            400,
            "This offer is no longer available. It may have been accepted or expired."
          );
        }

        const application = await LoanApplication.findById(
          offerToAccept.applicationId
        ).session(txSession);
        if (!application) {
          throw new ApiError(404, "Parent loan application not found.");
        }

        if (
          application.acceptedOfferId &&
          String(application.acceptedOfferId) !== String(offerToAccept._id)
        ) {
          throw new ApiError(
            409,
            "A different offer has already been accepted for this application."
          );
        }

        const updatedOffer = await LoanOffer.findOneAndUpdate(
          {
            _id: offerId,
            userId,
            status: LoanOfferStatus.PENDING,
          },
          {
            $set: { status: LoanOfferStatus.ACCEPTED },
          },
          { new: true, session: txSession }
        );

        if (!updatedOffer) {
          throw new ApiError(
            409,
            "Offer state changed. Please refresh and try again."
          );
        }

        const updatedApplication = await LoanApplication.findOneAndUpdate(
          {
            _id: offerToAccept.applicationId,
            $or: [
              { acceptedOfferId: { $exists: false } },
              { acceptedOfferId: null },
              { acceptedOfferId: updatedOffer._id },
            ],
          },
          {
            $set: {
              status: LoanApplicationStatus.OFFER_ACCEPTED,
              acceptedOfferId: updatedOffer._id,
            },
            $push: {
              statusHistory: {
                status: LoanApplicationStatus.OFFER_ACCEPTED,
                timestamp: new Date(),
                notes: "Offer accepted by user.",
                changedBy: "user",
              },
            },
          },
          { new: true, session: txSession }
        );

        if (!updatedApplication) {
          throw new ApiError(
            409,
            "Application state changed. Please refresh and try again."
          );
        }
        acceptedApplication = updatedApplication;

        await LoanOffer.updateMany(
          {
            applicationId: offerToAccept.applicationId,
            _id: { $ne: updatedOffer._id },
            status: LoanOfferStatus.PENDING,
          },
          { $set: { status: LoanOfferStatus.REJECTED } },
          { session: txSession }
        );

        acceptedOffer = updatedOffer;
      });

      if (acceptedApplication) {
        try {
          await sendLoanStatusUpdateTemplate({
            phoneNumber: acceptedApplication?.applicantSnapshot?.phone?.number || "",
            name: acceptedApplication?.applicantSnapshot?.name,
            loanType: acceptedApplication?.requestedLoan?.loanType,
            applicationId: acceptedApplication?.applicationId,
            status: acceptedApplication?.status,
            skipIfDisabled: true,
          });
        } catch (watiError: any) {
          console.log(
            "WATI loan_status_update send failed (offer_accepted):",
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
            acceptedOffer,
            "Offer accepted successfully. You may now proceed to sign the agreement."
          )
        );
    } catch (error) {
      next(error);
    } finally {
      if (session) {
        session.endSession();
      }
    }
  }

  /**
   * @description [USER] Get offers for current user, optionally filtered by loanType.
   * @route GET /api/loan-offers/my
   */
  static async getMyOffers(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const userId = req.user?._id;
      if (!userId) throw new ApiError(401, "Unauthorized");

      const { loanType } = req.query;
      const filter: any = {};
      if (loanType && typeof loanType === "string") filter.loanType = loanType;

      const user = await User.findById(userId).lean();
      const maritalStatus = user?.maritalStatus;
      const incomeRaw = user?.professionalDetails?.monthlyIncome;
      const employmentType = user?.professionalDetails?.employmentType;

      const parseIncome = (value?: any) => {
        if (!value || typeof value !== "string") return undefined;
        const digits = value.replace(/[^\d.]/g, "");
        const num = Number(digits);
        return Number.isFinite(num) ? num : undefined;
      };

      const income = parseIncome(incomeRaw);
      const eligibilityFilters: any[] = [];
      if (income !== undefined) {
        eligibilityFilters.push({
          $or: [
            { "eligibility.minIncome": { $exists: false } },
            { "eligibility.minIncome": { $lte: income } },
          ],
        });
      }

      if (maritalStatus) {
        eligibilityFilters.push({
          $or: [
            { "eligibility.maritalStatus": { $exists: false } },
            { "eligibility.maritalStatus": { $size: 0 } },
            { "eligibility.maritalStatus": maritalStatus },
          ],
        });
      }

      if (employmentType) {
        eligibilityFilters.push({
          $or: [
            { "eligibility.employmentTypes": { $exists: false } },
            { "eligibility.employmentTypes": { $size: 0 } },
            { "eligibility.employmentTypes": employmentType },
          ],
        });
      }

      const baseFilter = {
        $or: [{ userId }, { isGlobal: true }],
      };

      const query =
        eligibilityFilters.length > 0
          ? { $and: [baseFilter, ...eligibilityFilters, filter] }
          : { ...baseFilter, ...filter };

      const offers = await LoanOffer.find(query).sort({ createdAt: -1 }).lean();

      return res
        .status(200)
        .json(new ApiResponse(200, offers, "Offers fetched successfully."));
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description [ADMIN] Create a global offer not tied to a specific application/user.
   * @route POST /api/loan-offers/create-global
   */
  static async createGlobalOffer(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { error, value } = createLoanOfferValidation.validate(req.body);
      if (error) {
        throw new ApiError(
          400,
          `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
        );
      }

      if (!value.loanType) {
        throw new ApiError(400, "loanType is required for global offers.");
      }

      const newOffer = await LoanOffer.create({
        ...value,
        isGlobal: true,
      });

      return res
        .status(201)
        .json(
          new ApiResponse(
            201,
            newOffer,
            "Global loan offer created successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description ✨ NEW FUNCTION ✨
   * [USER ONLY] Fetches all offers for a single, specific loan application.
   * This is used to populate the "Compare Offers" screen.
   * @route GET /api/loan-offers/application/:applicationId
   */
  static async getOffersForApplication(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { applicationId } = req.params;
      let application;

      if (mongoose.Types.ObjectId.isValid(applicationId)) {
        application = await LoanApplication.findOne({
          _id: applicationId,
        }).lean();
      } else {
        application = await LoanApplication.findOne({
          applicationId: applicationId,
        }).lean();
      }

      if (!application) {
        throw new ApiError(404, "Loan application not found.");
      }

      if (
        req.user?.role === "user" &&
        String(application.userId) !== String(req.user?._id)
      ) {
        throw new ApiError(403, "Forbidden: You cannot view this application.");
      }

      // 2. Fetch offers using CommonService
      const offersData = await loanOfferService.getAll({
        applicationId: application._id.toString(),
        ...req.query,
      });

      return res.status(200).json(
        new ApiResponse(
          200,
          {
            offersData,
          },
          "Offers for this application fetched successfully."
        )
      );
    } catch (error) {
      next(error);
    }
  }

  static async getMyOfferHistory(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const userId = req.user._id;

      // Pass pagination & filter params through query
      const query = {
        ...req.query,
        userId: userId.toString(),
        sortField: "createdAt",
        sortOrder: -1,
      };

      // Use CommonService to fetch data
      const data = await loanOfferService.getAll(query);

      return res
        .status(200)
        .json(
          new ApiResponse(200, data, "Offer history fetched successfully.")
        );
    } catch (error) {
      next(error);
    }
  }

  static async getAllLoanOffers(
    req: Request | any,
    res: Response,
    next: NextFunction
  ): Promise<any> {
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
        { $unwind: { path: "$userData", preserveNullAndEmptyArrays: true } },

        {
          $lookup: {
            from: "lenders",
            localField: "lenderId",
            foreignField: "_id",
            as: "lenderData",
          },
        },
        // STAGE: Unwind the Lender array
        { $unwind: { path: "$lenderData", preserveNullAndEmptyArrays: true } },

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
      ];

      const query =
        req.user?.role === "lender"
          ? { ...req.query, lenderId: req.user?._id }
          : req.query;

      const result = await loanOfferService.getAll(query, pipeline);

      return res
        .status(200)
        .json(
          new ApiResponse(200, result, "Loan offers fetched successfully.")
        );
    } catch (error) {
      next(error);
    }
  }
}
