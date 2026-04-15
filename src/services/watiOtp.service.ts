import ApiError from "../utils/ApiError";
import { sendOtpVerificationTemplate } from "./watiCustomTemplates.service";

export const sendOtpViaWatiTemplates = async (options: {
  phoneNumber: string;
  otp: string;
  name?: string;
  skipIfDisabled?: boolean;
}) => {
  const otp = String(options.otp || "").trim();
  if (!otp) {
    throw new ApiError(400, "OTP value is required for WATI template sending.");
  }

  const result = await sendOtpVerificationTemplate({
    phoneNumber: options.phoneNumber,
    otp,
    skipIfDisabled: options.skipIfDisabled,
  });

  if (result.skipped) {
    return {
      success: false,
      skipped: true,
      templateName: "otp_verification1",
      attempts: [],
    };
  }

  return {
    success: true,
    skipped: false,
    templateName: "otp_verification1",
    result,
    attempts: [{ template: "otp_verification1", success: true }],
  };
};
