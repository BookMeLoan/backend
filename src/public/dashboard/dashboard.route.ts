import { Router } from "express";
import { DashboardController } from "./dashboard.controller";
import { authenticateToken } from "../../middlewares/authMiddleware";
import { asyncHandler } from "../../utils/asyncHandler";

const router = Router();

router.post(
  "/get-data",
  authenticateToken, // PROTECTS: Only a logged-in user can initiate an agreement.
  asyncHandler(DashboardController.getDashboardStats)
);

export default router;
