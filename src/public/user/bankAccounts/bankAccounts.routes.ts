import { Router } from "express";
import { BankAccountController } from "../bankAccounts/bankAccounts.controller";
import { authenticateToken } from "../../../middlewares/authMiddleware";
import { asyncHandler } from "../../../utils/asyncHandler";

const router = Router();

router.use(authenticateToken);

// this work for admin and user both
router.get("/:userId?", asyncHandler(BankAccountController.getAllBankAccounts));

router.post("/", asyncHandler(BankAccountController.addBankAccount));

router.delete(
  "/:accountId",
  asyncHandler(BankAccountController.deleteBankAccount)
);

router.patch(
  "/:accountId/verify",
  asyncHandler(BankAccountController.verifyBankAccount)
);

router.patch(
  "/set-accountIsDefault/:accountId",
  asyncHandler(BankAccountController.setDefaultBankAccount)
);

export default router;
