import { Router } from "express";
import { getDashboardStats } from "./dashboard.controller";
import { authenticateToken } from "../../middlewares/authMiddleware";
import { asyncHandler } from "../../utils/asyncHandler";

const router = Router();

router.get("/", authenticateToken, asyncHandler(getDashboardStats));

export default router;
