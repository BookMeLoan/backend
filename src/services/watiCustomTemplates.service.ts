import { sendWatiTemplate } from "./watiTemplate.service";

const toDisplayName = (value?: string | null) =>
  String(value || "Customer").trim() || "Customer";

const toDisplayLoanType = (value?: string | null) =>
  String(value || "Loan").trim() || "Loan";

const toDisplayApplicationId = (value?: string | null) =>
  String(value || "-").trim() || "-";

const toDisplayStatus = (value?: string | null) => {
  const raw = String(value || "").trim();
  if (!raw) return "Updated";
  return raw
    .replace(/_/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
};

const toInrAmount = (value: unknown) => {
  const numeric = Number(value);
  if (Number.isFinite(numeric)) {
    return numeric.toLocaleString("en-IN", { maximumFractionDigits: 0 });
  }
  return String(value ?? "").trim() || "0";
};

const hasPhone = (value?: string | null) => String(value || "").trim().length > 0;

export const sendOtpVerificationTemplate = async (options: {
  phoneNumber: string;
  otp: string;
  skipIfDisabled?: boolean;
}) => {
  return sendWatiTemplate({
    phoneNumber: options.phoneNumber,
    template: "otp_verification1",
    parameters: { "1": String(options.otp || "").trim() },
    skipIfDisabled: options.skipIfDisabled,
  });
};

export const sendWelcomeSignupTemplate = async (options: {
  phoneNumber: string;
  skipIfDisabled?: boolean;
}) => {
  if (!hasPhone(options.phoneNumber)) {
    return { success: false, skipped: true, reason: "missing_phone" };
  }

  return sendWatiTemplate({
    phoneNumber: options.phoneNumber,
    template: "welcome_signup",
    skipIfDisabled: options.skipIfDisabled,
  });
};

export const sendLoanApplicationReceivedTemplate = async (options: {
  phoneNumber: string;
  loanType: string;
  amount: unknown;
  skipIfDisabled?: boolean;
}) => {
  if (!hasPhone(options.phoneNumber)) {
    return { success: false, skipped: true, reason: "missing_phone" };
  }

  return sendWatiTemplate({
    phoneNumber: options.phoneNumber,
    template: "loan_application_received",
    parameters: {
      "1": toDisplayLoanType(options.loanType),
      "2": toInrAmount(options.amount),
    },
    skipIfDisabled: options.skipIfDisabled,
  });
};

export const sendLoanStatusUpdateTemplate = async (options: {
  phoneNumber: string;
  name?: string;
  loanType?: string;
  applicationId?: string;
  status?: string;
  skipIfDisabled?: boolean;
}) => {
  if (!hasPhone(options.phoneNumber)) {
    return { success: false, skipped: true, reason: "missing_phone" };
  }

  return sendWatiTemplate({
    phoneNumber: options.phoneNumber,
    template: "loan_status_update",
    parameters: {
      "1": toDisplayName(options.name),
      "2": toDisplayLoanType(options.loanType),
      "3": toDisplayApplicationId(options.applicationId),
      "4": toDisplayStatus(options.status),
    },
    skipIfDisabled: options.skipIfDisabled,
  });
};
