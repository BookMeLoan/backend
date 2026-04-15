import express from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { authenticateToken } from "../../middlewares/authMiddleware";
import { SurepassController } from "./surepass.controller";

const router = express.Router();

router.post(
  "/gstin",
  authenticateToken,
  asyncHandler(SurepassController.fetchGstin)
);

router.get(
  "/gstin/:idNumber",
  authenticateToken,
  asyncHandler(SurepassController.getCachedGstin)
);

export default router;
