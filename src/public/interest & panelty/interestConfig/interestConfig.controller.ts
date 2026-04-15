import { Request, Response, NextFunction } from "express";
import ApiError from "../../../utils/ApiError";
import ApiResponse from "../../../utils/ApiResponse";
import {
  InterestConfig,
  IInterestConfig,
  InterestType,
} from "../../../modals/interestConfig.model";
import { CommonService } from "../../../services/common.services";

const interestConfigService = new CommonService(InterestConfig);

// --- Utility function to calculate EMI, total interest & payable ---
function calculateEMI(
  amount: number,
  rate: number,
  tenure: number,
  type: InterestType
) {
  const monthlyRate = rate / (12 * 100);
  let emi = 0,
    totalPayment = 0,
    totalInterest = 0;

  if (type === InterestType.FLAT) {
    totalInterest = (amount * rate * tenure) / (12 * 100);
    totalPayment = amount + totalInterest;
    emi = totalPayment / tenure;
  } else if (type === InterestType.REDUCING) {
    emi =
      (amount * monthlyRate * Math.pow(1 + monthlyRate, tenure)) /
      (Math.pow(1 + monthlyRate, tenure) - 1);
    totalPayment = emi * tenure;
    totalInterest = totalPayment - amount;
  }

  return { emi, totalInterest, totalPayment };
}

export class InterestConfigController {
  static async createInterestConfig(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const {
        loanType,
        interestType,
        minAmount,
        maxAmount,
        interestRate,
        tenure,
        gstIncluded,
      } = req.body;

      if (!loanType) throw new ApiError(400, "Loan type is required");
      if (!interestType || !Object.values(InterestType).includes(interestType))
        throw new ApiError(400, "Valid interest type is required");

      const newConfig = await interestConfigService.create({
        loanType,
        interestType,
        minAmount,
        maxAmount,
        interestRate,
        tenure,
        gstIncluded: gstIncluded ?? false,
      } as IInterestConfig);

      return res
        .status(201)
        .json(
          new ApiResponse(
            201,
            newConfig,
            "Interest configuration created successfully"
          )
        );
    } catch (error) {
      next(error);
    }
  }

  static async getAllInterestConfigs(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const result = await interestConfigService.getAll(req.query, []);
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            result,
            "Interest configurations fetched successfully"
          )
        );
    } catch (error) {
      next(error);
    }
  }

  static async getInterestConfigById(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const config = await interestConfigService.getById(req.params.id);
      if (!config) throw new ApiError(404, "Interest configuration not found");
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            config,
            "Interest configuration fetched successfully"
          )
        );
    } catch (error) {
      next(error);
    }
  }

  static async updateInterestConfig(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const existingConfig = await interestConfigService.getById(req.params.id);
      if (!existingConfig)
        throw new ApiError(404, "Interest configuration not found");

      const updateData: Partial<IInterestConfig> = { ...req.body };
      if (
        updateData.interestType &&
        !Object.values(InterestType).includes(updateData.interestType)
      )
        throw new ApiError(400, "Invalid interest type");

      const updatedConfig = await interestConfigService.updateById(
        req.params.id,
        updateData
      );
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            updatedConfig,
            "Interest configuration updated successfully"
          )
        );
    } catch (error) {
      next(error);
    }
  }

  static async deleteInterestConfig(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const existingConfig = await interestConfigService.getById(req.params.id);
      if (!existingConfig)
        throw new ApiError(404, "Interest configuration not found");

      await interestConfigService.deleteById(req.params.id);
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            {},
            "Interest configuration deleted successfully"
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Calculate EMI preview based on given parameters
   * POST /api/interest-config/calculate
   */
  static async calculateEMIPreview(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { loanAmount, interestRate, tenure, interestType, gstIncluded } =
        req.body;

      if (!loanAmount || !interestRate || !tenure || !interestType)
        throw new ApiError(400, "All input parameters are required");

      const result = calculateEMI(
        loanAmount,
        interestRate,
        tenure,
        interestType
      );

      if (gstIncluded) {
        const gst = 0.18; // 18% GST
        result.emi += result.emi * gst;
        result.totalPayment += result.totalPayment * gst;
        result.totalInterest += result.totalInterest * gst;
      }

      return res
        .status(200)
        .json(new ApiResponse(200, result, "EMI calculation successful"));
    } catch (error) {
      next(error);
    }
  }
}
