import { Router } from "express";
import { UserController } from "./user.controller";
import { asyncHandler } from "../../../utils/asyncHandler";
import {
  authorize,
  authenticateToken,
} from "../../../middlewares/authMiddleware";
import {
  dynamicUpload,
  s3UploaderMiddleware,
} from "../../../middlewares/s3FileUploadMiddleware";
import {
  getAllNotifications,
  getNotificationStats,
  markNotificationRead,
} from "../../../services/notification.service";

// address routes
import addressRoutes from "../address/address.routes";
import bankAccountRoutes from "../bankAccounts/bankAccounts.routes";
// kyc routes
import kycRoutes from "../kyc/kyc.route";

const router = Router();

/* ----------- PUBLIC ROUTES ----------- */
router.post("/", asyncHandler(UserController.createUser));
router.post("/send-otp", asyncHandler(UserController.GenerateOtp));
router.post("/verify-otp", asyncHandler(UserController.verifyOtp));

/* ----------- PROTECTED ROUTES ----------- */
router.use(authenticateToken);
router.post(
  "/upload-selfie",
  dynamicUpload([{ name: "selfie", maxCount: 1 }]),
  s3UploaderMiddleware("KYC"),
  asyncHandler(UserController.uploadSelfieDirect),
);
router.post(
  "/upload-kyc-docs",
  dynamicUpload([
    { name: "pan", maxCount: 1 },
    { name: "aadhaar", maxCount: 1 },
    { name: "salarySlip", maxCount: 1 },
    { name: "itrFiling", maxCount: 1 },
    { name: "bankStatement", maxCount: 1 },
  ]),
  s3UploaderMiddleware("KYC"),
  asyncHandler(UserController.uploadKycDocs),
);
router.post(
  "/upload-profile-picture",
  dynamicUpload([{ name: "profilePicture", maxCount: 1 }]),
  s3UploaderMiddleware("PROFILE"),
  asyncHandler(UserController.uploadProfilePicture),
);

router.get("/", authorize("admin"), asyncHandler(UserController.getAllUsers));
router.get("/getUser/:userId?", asyncHandler(UserController.getUserById));
router.get("/get-current-user", asyncHandler(UserController.getCurrentUser));
router.delete("/:userId?", asyncHandler(UserController.deleteUserById));
router.delete(
  "/me",
  authenticateToken,
  asyncHandler(UserController.deleteSelf),
);

router.put("/:userId?", asyncHandler(UserController.updateUser));

// this is for the admin only
router.patch(
  "/:userId/status",
  authorize("admin"),
  asyncHandler(UserController.updateUserAndKycStatus),
);

// this is for vip
router.post(
  "/addNote/:userId",
  authorize("admin"),
  asyncHandler(UserController.addUserNote),
);

// Verify Phone or email
router.post(
  "/verify-contact",
  asyncHandler(UserController.verifyProfileContact),
);
router.post("/verify-gst", asyncHandler(UserController.verifyGstNumber));

// address routes
router.use("/kyc", kycRoutes);
router.use("/addresses", addressRoutes);
router.use("/bank-accounts", bankAccountRoutes);

/* ----------- NOTIFICATIONS ----------- */
router.get("/notifications", asyncHandler(getAllNotifications));
router.get("/notifications-stats", asyncHandler(getNotificationStats));
router.put("/notifications/mark-read", asyncHandler(markNotificationRead));

// Support generic REST-style fetch-by-id used by admin UI.
router.get("/:userId", asyncHandler(UserController.getUserById));

export default router;
