import { Router } from "express";
import { EMIMonitorController } from "./emiMonitor.controller";
import { asyncHandler } from "../../utils/asyncHandler";
import { authenticateToken } from "../../middlewares/authMiddleware";
const {
    collectionSummary,
    emiBreakdown,
    retryEMI,
    applyPenalties,
} = EMIMonitorController;

const router = Router();

router.get("/summary", asyncHandler(collectionSummary));
router.get("/breakdown", asyncHandler(emiBreakdown));
router.post("/retry/:id", asyncHandler(retryEMI));
router.post("/apply-penalties",authenticateToken, asyncHandler(applyPenalties));

export default router;
