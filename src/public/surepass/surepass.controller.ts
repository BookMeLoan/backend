import { Request, Response, NextFunction } from "express";
import ApiError from "../../utils/ApiError";
import ApiResponse from "../../utils/ApiResponse";
import { config } from "../../config/config";
import {
  SurepassGstinCache,
  ISurepassGstinCache,
} from "../../modals/surepassGstin.model";
import {
  fetchSurepassGstinDetails,
  prepareSurepassGstinPayload,
  SurepassGstinInput,
} from "../../services/surepass.service";

const getEnvironment = () =>
  config.surepass.environment === "production" ? "production" : "sandbox";

const parseRefreshFlag = (value: any) => {
  if (value === true || value === "true" || value === 1 || value === "1")
    return true;
  return false;
};

export class SurepassController {
  static async fetchGstin(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const refresh = parseRefreshFlag(req.query.refresh ?? req.body?.refresh);
      const input = (req.body || {}) as SurepassGstinInput;
      const payload = prepareSurepassGstinPayload(input);
      const environment = getEnvironment();

      const existing = await SurepassGstinCache.findOne({
        idNumber: payload.id_number,
        environment,
      }).lean<ISurepassGstinCache | null>();

      if (existing && !refresh) {
        await SurepassGstinCache.updateOne(
          { idNumber: payload.id_number, environment },
          {
            $set: { lastRequestedAt: new Date() },
            $inc: { requestCount: 1 },
          }
        );
        return res.status(200).json(
          new ApiResponse(
            200,
            {
              id_number: payload.id_number,
              environment,
              source: "cache",
              fetchedAt: existing.fetchedAt,
              response: existing.response,
            },
            "GSTIN fetched from cache."
          )
        );
      }

      const { data, environment: envUsed } = await fetchSurepassGstinDetails(
        payload,
        { environment }
      );

      const now = new Date();
      const saved = await SurepassGstinCache.findOneAndUpdate(
        { idNumber: payload.id_number, environment },
        {
          $set: {
            response: data,
            fetchedAt: now,
            lastRequestedAt: now,
          },
          $setOnInsert: {
            idNumber: payload.id_number,
            environment,
            provider: "surepass",
          },
          $inc: { requestCount: 1 },
        },
        { upsert: true, new: true }
      ).lean<ISurepassGstinCache | null>();

      if (!saved) {
        throw new ApiError(500, "Unable to save GSTIN response.");
      }

      return res.status(200).json(
        new ApiResponse(
          200,
          {
            id_number: payload.id_number,
            environment: envUsed,
            source: "fresh",
            fetchedAt: saved.fetchedAt,
            response: saved.response,
          },
          "GSTIN fetched successfully."
        )
      );
    } catch (error) {
      next(error);
    }
  }

  static async getCachedGstin(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const payload = prepareSurepassGstinPayload({
        id_number: req.params.idNumber,
      });
      const environment = getEnvironment();
      const record = await SurepassGstinCache.findOne({
        idNumber: payload.id_number,
        environment,
      }).lean<ISurepassGstinCache | null>();

      if (!record) {
        throw new ApiError(404, "GSTIN not found in cache.");
      }

      return res.status(200).json(
        new ApiResponse(
          200,
          {
            id_number: payload.id_number,
            environment,
            source: "cache",
            fetchedAt: record.fetchedAt,
            response: record.response,
          },
          "GSTIN fetched from cache."
        )
      );
    } catch (error) {
      next(error);
    }
  }
}
