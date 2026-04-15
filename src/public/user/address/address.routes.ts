// In address.routes.ts
import { Router } from "express";
import { AddressController } from "./address.controller";
import { authenticateToken } from "../../../middlewares/authMiddleware";
import { asyncHandler } from "../../../utils/asyncHandler";

const router = Router();

// All address routes require the user to be logged in
router.use(authenticateToken);

// this work for admin and user both
router.get("/:userId?", asyncHandler(AddressController.getAllAddresses));
router.post("/add", asyncHandler(AddressController.addAddress));
router.put("/:addressId?", asyncHandler(AddressController.updateAddress));
router.delete("/:addressId?", asyncHandler(AddressController.deleteAddress));
router.patch(
  "/:addressId/set-default",
  asyncHandler(AddressController.setDefaultAddress)
);
router.patch(
  "/:addressId/verify",
  asyncHandler(AddressController.verifyAddressStatus)
);

export default router;
