import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { WatiController } from "./wati.controller";
import { authenticateToken, authorize } from "../../middlewares/authMiddleware";

const router = Router();

router.use(authenticateToken);
router.use(authorize("admin", "superadmin", "lender"));

router.get("/templates", asyncHandler(WatiController.listTemplates));
router.post("/send", asyncHandler(WatiController.sendTemplate));
router.post("/send-bulk", asyncHandler(WatiController.sendBulkTemplates));

export default router;

