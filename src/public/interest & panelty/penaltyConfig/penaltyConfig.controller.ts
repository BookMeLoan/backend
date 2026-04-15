import { Request, Response, NextFunction } from "express";
import {
  PenaltyConfig,
  IPenaltyConfig,
} from "../../../modals/penaltyConfig.model";
import { CommonService } from "../../../services/common.services";
import ApiError from "../../../utils/ApiError";
import ApiResponse from "../../../utils/ApiResponse";

const penaltyConfigService = new CommonService(PenaltyConfig);

export class PenaltyConfigController {
  /**
   * Create a new penalty configuration
   */
  static async createPenaltyConfig(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const {
        lenderId,
        loanType,
        prepaymentPenaltyPercent,
        partPaymentAllowed,
        partPaymentMinPercent,
        lockInPeriodMonths,
      } = req.body;

      if (
        prepaymentPenaltyPercent === undefined ||
        isNaN(prepaymentPenaltyPercent)
      )
        throw new ApiError(
          400,
          "Prepayment penalty percentage is required and must be a number"
        );

      if (lockInPeriodMonths === undefined || isNaN(lockInPeriodMonths))
        throw new ApiError(
          400,
          "Lock-in period (months) is required and must be a number"
        );

      if (
        partPaymentAllowed &&
        (partPaymentMinPercent === undefined || isNaN(partPaymentMinPercent))
      )
        throw new ApiError(
          400,
          "Minimum part payment percent is required when part payment is allowed"
        );

      const newConfig = await penaltyConfigService.create({
        lenderId,
        loanType,
        prepaymentPenaltyPercent,
        partPaymentAllowed,
        partPaymentMinPercent,
        lockInPeriodMonths,
      } as IPenaltyConfig);

      return res
        .status(201)
        .json(
          new ApiResponse(
            201,
            newConfig,
            "Penalty configuration created successfully"
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get all penalty configurations
   */
  static async getAllPenaltyConfigs(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const result = await penaltyConfigService.getAll(req.query, []);
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            result,
            "Penalty configurations fetched successfully"
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get single penalty configuration by ID
   */
  static async getPenaltyConfigById(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const config = await penaltyConfigService.getById(req.params.id);
      if (!config) throw new ApiError(404, "Penalty configuration not found");

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            config,
            "Penalty configuration fetched successfully"
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update penalty configuration by ID
   */
  static async updatePenaltyConfig(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const existingConfig = await penaltyConfigService.getById(req.params.id);
      if (!existingConfig)
        throw new ApiError(404, "Penalty configuration not found");

      const updateData: Partial<IPenaltyConfig> = { ...req.body };
      const updatedConfig = await penaltyConfigService.updateById(
        req.params.id,
        updateData
      );

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            updatedConfig,
            "Penalty configuration updated successfully"
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Delete penalty configuration by ID
   */
  static async deletePenaltyConfig(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const existingConfig = await penaltyConfigService.getById(req.params.id);
      if (!existingConfig)
        throw new ApiError(404, "Penalty configuration not found");

      await penaltyConfigService.deleteById(req.params.id);
      return res
        .status(200)
        .json(
          new ApiResponse(200, {}, "Penalty configuration deleted successfully")
        );
    } catch (error) {
      next(error);
    }
  }
}
