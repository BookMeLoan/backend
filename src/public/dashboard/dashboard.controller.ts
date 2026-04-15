import { Request, Response, NextFunction } from "express";
import { User } from "../../modals/user.model";
import { Lender } from "../../modals/lender.model";
import { LoanApplication } from "../../modals/loanApplication.model";
import { Loan } from "../../modals/loan.model";
import ApiError from "../../utils/ApiError";
import ApiResponse from "../../utils/ApiResponse";

const ADMIN_ROLES = ["admin", "superadmin"];

export class DashboardController {
  /**
   * @description [ADMIN ONLY] Fetches high-level dashboard statistics for the entire platform.
   * @route GET /api/admin/dashboard-stats
   */
  static async getDashboardStats(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      // 1. Security Check: Ensure the user is an administrator.
      if (!req.user || !ADMIN_ROLES.includes(req.user.role)) {
        throw new ApiError(
          403,
          "Forbidden: This action is restricted to administrators."
        );
      }

      // 2. Efficiently query all models in parallel.
      const [
        totalUsers,
        totalLenders,
        totalLoanApplications,
        totalLoans,
        totalActiveLoans,
      ] = await Promise.all([
        User.countDocuments(),
        Lender.countDocuments(),
        LoanApplication.countDocuments(),
        Loan.countDocuments(),
        Loan.countDocuments({ status: "active" }), // A more specific and useful metric
      ]);

      // 3. Assemble the statistics into a clean response object.
      const stats = {
        totalUsers,
        totalLenders,
        totalLoanApplications,
        totalLoans,
        totalActiveLoans,
      };

      // 4. Send the successful response.
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            stats,
            "Dashboard statistics fetched successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  // ... (Other admin-specific controllers, like updating a lender's status, would go here)
}
