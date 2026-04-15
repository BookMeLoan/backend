import { Router } from "express";
import { InterestConfigController } from "./interestConfig.controller";
import { asyncHandler } from "../../../utils/asyncHandler";
import { authenticateToken } from "../../../middlewares/authMiddleware";

const interestConfigRouter = Router();

// =====================
// Interest Config CRUD
// =====================

// Create new interest configuration
interestConfigRouter.post(
  "/",
  authenticateToken,
  asyncHandler(InterestConfigController.createInterestConfig)
);

// Get all interest configurations (with pagination/filter support)
interestConfigRouter.get(
  "/",
  authenticateToken,
  asyncHandler(InterestConfigController.getAllInterestConfigs)
);

// Get a single interest configuration by ID
interestConfigRouter.get(
  "/:id",
  authenticateToken,
  asyncHandler(InterestConfigController.getInterestConfigById)
);

interestConfigRouter.post(
  "/calculate",
  asyncHandler(InterestConfigController.calculateEMIPreview)
);

// Update an existing interest configuration by ID
interestConfigRouter.put(
  "/:id",
  authenticateToken,
  asyncHandler(InterestConfigController.updateInterestConfig)
);

// Delete an interest configuration by ID
interestConfigRouter.delete(
  "/:id",
  authenticateToken,
  asyncHandler(InterestConfigController.deleteInterestConfig)
);

export default interestConfigRouter;
