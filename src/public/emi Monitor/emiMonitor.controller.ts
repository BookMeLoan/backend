import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import ApiResponse from "../../utils/ApiResponse";
import ApiError from "../../utils/ApiError";
import { EMITransaction, IEMITransaction, EMIStatus } from "../../modals/emiTransaction.model";
import { PenaltyConfig } from "../../modals/penaltyConfig.model"; // assume exists
import dayjs from "dayjs";

export class EMIMonitorController {
  /**
   * Collection Summary
   * GET /api/emi/summary?period=day|week|month
   */
  static async collectionSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const period = (req.query.period as string) || "day"; // default today
      let startDate: Date;

      if (period === "day") startDate = dayjs().startOf("day").toDate();
      else if (period === "week") startDate = dayjs().startOf("week").toDate();
      else if (period === "month") startDate = dayjs().startOf("month").toDate();
      else throw new ApiError(400, "Invalid period, use day|week|month");

      // EMI collected within period (status = PAID and paidAt >= startDate)
      const collectedAgg = await EMITransaction.aggregate([
        { $match: { status: EMIStatus.PAID, paidAt: { $gte: startDate } } },
        { $group: { _id: null, collected: { $sum: "$amount" } } },
      ]);

      const collected = collectedAgg.length ? collectedAgg[0].collected : 0;

      // Total outstanding = sum of outstanding across pending/overdue/failed
      const outstandingAgg = await EMITransaction.aggregate([
        { $match: { status: { $in: [EMIStatus.PENDING, EMIStatus.OVERDUE, EMIStatus.FAILED, EMIStatus.BOUNCED] } } },
        { $group: { _id: null, totalOutstanding: { $sum: "$outstanding" } } },
      ]);
      const totalOutstanding = outstandingAgg.length ? outstandingAgg[0].totalOutstanding : 0;

      // Amount overdue by duration buckets
      const now = new Date();
      const overdueBuckets = await EMITransaction.aggregate([
        { $match: { status: EMIStatus.OVERDUE } },
        {
          $project: {
            amount: 1,
            daysOverdue: { $divide: [{ $subtract: [now, "$dueDate"] }, 1000 * 60 * 60 * 24] },
          },
        },
        {
          $group: {
            _id: {
              $cond: [
                { $lte: ["$daysOverdue", 7] },
                "0-7",
                { $cond: [{ $lte: ["$daysOverdue", 30] }, "8-30", "31+"] },
              ],
            },
            total: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
      ]);

      // Bounce count (where bounceCount > 0)
      const bounceAgg = await EMITransaction.aggregate([
        { $match: { bounceCount: { $gt: 0 } } },
        { $group: { _id: null, count: { $sum: "$bounceCount" } } },
      ]);
      const bounceCount = bounceAgg.length ? bounceAgg[0].count : 0;

      return res.status(200).json(
        new ApiResponse(200, {
          collected,
          totalOutstanding,
          overdueBuckets, // array with buckets
          bounceCount,
        }, "Collection summary")
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * EMI Breakdown Table
   * GET /api/emi/breakdown?status=paid|pending|overdue|failed&userId=&lenderId=&page=&limit=
   */
  static async emiBreakdown(req: Request, res: Response, next: NextFunction) {
    try {
      const { status, userId, lenderId, loanId, page = 1, limit = 20, sortBy = "dueDate", sortDir = "asc" } = req.query as any;

      const filter: any = {};
      if (status) filter.status = status;
      if (userId) filter.userId = new mongoose.Types.ObjectId(userId);
      if (lenderId) filter.lenderId = new mongoose.Types.ObjectId(lenderId);
      if (loanId) filter.loanId = new mongoose.Types.ObjectId(loanId);

      const skip = (Number(page) - 1) * Number(limit);
      const total = await EMITransaction.countDocuments(filter);

      const rows = await EMITransaction.find(filter)
        .sort({ [sortBy]: sortDir === "asc" ? 1 : -1 })
        .skip(skip)
        .limit(Number(limit))
        .populate("userId", "name email")
        .populate("lenderId", "name")
        .populate("loanId", "loanNumber") // example field
        .lean();

      return res.status(200).json(new ApiResponse(200, { total, page: Number(page), limit: Number(limit), rows }, "EMI breakdown"));
    } catch (err) {
      next(err);
    }
  }

  /**
   * Retry payment attempt for an EMI (simulate)
   * POST /api/emi/retry/:id
   * body: { simulateSuccess: boolean, note?: string }
   */
  static async retryEMI(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id;
      const { simulateSuccess = false } = req.body;

      const emi = await EMITransaction.findById(id);
      if (!emi) throw new ApiError(404, "EMI not found");

      // increment attempts and set lastAttemptAt
      emi.attempts += 1;
      emi.lastAttemptAt = new Date();

      if (simulateSuccess) {
        emi.status = EMIStatus.PAID;
        emi.paidAt = new Date();
        emi.outstanding = 0;
      } else {
        emi.status = EMIStatus.FAILED;
        // if failure is due to bounce, optionally increment bounceCount
        emi.bounceCount += 1;
      }

      await emi.save();
      return res.status(200).json(new ApiResponse(200, emi, "Retry processed"));
    } catch (err) {
      next(err);
    }
  }

  /**
   * Penalty Engine
   * POST /api/emi/apply-penalties
   * This runs through overdue EMIs and applies configured penalties.
   * Ideally run as a daily cron job.
   */
  static async applyPenalties(req: Request, res: Response, next: NextFunction) {
    try {
      // Load system-level penalty settings or fallback to PenaltyConfig defaults
      // For simplicity attempt to find a global PenaltyConfig with no lenderId/loanType
      const globalPenalty = await PenaltyConfig.findOne({ lenderId: null, loanType: null }).lean();
      const graceDays = globalPenalty?.gracePeriodDays ?? 3; // optional field; if not present set default
      const lateFeeFixed = globalPenalty?.lateFeeFixed ?? 0; // amount
      const lateFeePercent = globalPenalty?.lateFeePercent ?? 0; // percent of EMI
      const dailyPenaltyPercent = globalPenalty?.dailyPenaltyPercent ?? 0; // percent per day after due + grace

      const now = dayjs();

      // Find overdue EMIs (dueDate + graceDays < today) and status not PAID
      const overdueEMIs = await EMITransaction.find({
        status: { $in: [EMIStatus.PENDING, EMIStatus.OVERDUE, EMIStatus.FAILED] },
        dueDate: { $lt: now.subtract(graceDays, "day").toDate() },
      });

      const updates: any[] = [];
      for (const emi of overdueEMIs) {
        const daysLate = Math.floor(now.diff(dayjs(emi.dueDate), "day"));
        // If within grace, skip
        if (daysLate <= graceDays) continue;

        // compute penalty
        let penalty = 0;
        if (lateFeeFixed && lateFeeFixed > 0) penalty += lateFeeFixed;
        if (lateFeePercent && lateFeePercent > 0) penalty += (emi.amount * lateFeePercent) / 100;

        // daily penalty accumulation
        if (dailyPenaltyPercent && dailyPenaltyPercent > 0) {
          // days overdue beyond grace
          const extraDays = daysLate - graceDays;
          penalty += (emi.amount * (dailyPenaltyPercent / 100) * extraDays);
        }

        // assign penalty and mark EMI status overdue
        emi.penaltyAmount = Number((emi.penaltyAmount || 0) + penalty);
        emi.status = EMIStatus.OVERDUE;
        // add penalty to outstanding
        emi.outstanding = Number((emi.outstanding || emi.amount) + penalty);

        updates.push(emi.save());
      }

      await Promise.all(updates);

      return res.status(200).json(new ApiResponse(200, { processed: updates.length }, "Penalties applied"));
    } catch (err) {
      next(err);
    }
  }
}
