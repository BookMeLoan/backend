import axios, { AxiosError } from "axios";
import ApiError from "../utils/ApiError";
import { config } from "../config/config";

type SurepassEnvironment = "sandbox" | "production";

interface SurepassEnvConfig {
  baseUrl: string;
  token: string;
}

export interface SurepassCibilRequestPayload {
  mobile: string;
  pan: string;
  name: string;
  gender: "male" | "female";
  consent: string;
}

export interface SurepassCibilInput extends Partial<SurepassCibilRequestPayload> {
  mobileNumber?: string;
  phoneNumber?: string;
  contactNumber?: string;
  panCard?: string;
  panNumber?: string;
  pancard?: string;
}

export interface SurepassRcRequestPayload {
  id_number: string;
  enrich: boolean;
}

export interface SurepassRcInput {
  id_number?: string;
  idNumber?: string;
  carNumber?: string;
  vehicleNumber?: string;
  enrich?: boolean;
}

export interface SurepassGstinRequestPayload {
  id_number: string;
}

export interface SurepassGstinInput {
  id_number?: string;
  idNumber?: string;
  gstin?: string;
  gstNumber?: string;
  gst?: string;
}

export interface SurepassPanComprehensiveRequestPayload {
  id_number: string;
}

export interface SurepassPanComprehensiveInput {
  id_number?: string;
  idNumber?: string;
  pan?: string;
  panNumber?: string;
  panCard?: string;
  pancard?: string;
}

export interface SurepassPanIdentity {
  fullName?: string;
  dateOfBirth?: string;
}

const sanitizeNumber = (value: string) => value.replace(/\D/g, "");

const sanitizePan = (value: string) =>
  value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
const sanitizeRcNumber = (value: string) =>
  value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
const sanitizeGstin = (value: string) =>
  value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

const normalizeGender = (value: string) => value.trim().toLowerCase();

const normalizeConsent = (value: string) => value.trim().toLowerCase();

const normalizeDateValue = (value?: string): string | undefined => {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  const yyyyMmDd = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (yyyyMmDd) {
    const [, yyyy, mm, dd] = yyyyMmDd;
    return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(
      2,
      "0",
    )}`;
  }

  const ddMmYyyy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (ddMmYyyy) {
    const [, dd, mm, yyyy] = ddMmYyyy;
    return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(
      2,
      "0",
    )}`;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString().slice(0, 10);
};

const findFirstStringByKeys = (
  value: any,
  keys: Set<string>,
  depth = 0,
): string | undefined => {
  if (depth > 6 || value === null || value === undefined) return undefined;
  if (typeof value === "string") return undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findFirstStringByKeys(item, keys, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof value !== "object") return undefined;

  for (const [rawKey, rawVal] of Object.entries(value)) {
    const key = rawKey.toLowerCase().replace(/[^a-z]/g, "");
    if (keys.has(key) && typeof rawVal === "string" && rawVal.trim()) {
      return rawVal.trim();
    }
  }

  for (const nested of Object.values(value)) {
    const found = findFirstStringByKeys(nested, keys, depth + 1);
    if (found) return found;
  }

  return undefined;
};

const ensureEnvConfig = (
  env: SurepassEnvironment,
): SurepassEnvConfig & { environment: SurepassEnvironment } => {
  const targetEnv = env === "production" ? "production" : "sandbox";
  const envConfig =
    targetEnv === "production"
      ? config.surepass.production
      : config.surepass.sandbox;

  if (!envConfig?.token) {
    throw new ApiError(
      500,
      `Surepass token is not configured for ${targetEnv} environment`,
    );
  }

  return {
    ...envConfig,
    environment: targetEnv,
  };
};

export const prepareSurepassCibilPayload = (
  input: SurepassCibilInput,
): SurepassCibilRequestPayload => {
  const mobileCandidate =
    input.mobile ||
    input.mobileNumber ||
    input.phoneNumber ||
    input.contactNumber;

  const panCandidate =
    input.pan || input.panCard || input.panNumber || input.pancard;

  if (!mobileCandidate) {
    throw new ApiError(
      400,
      "Mobile number is required to fetch the CIBIL report",
    );
  }

  if (!panCandidate) {
    throw new ApiError(400, "PAN number is required to fetch the CIBIL report");
  }

  if (!input.name) {
    throw new ApiError(400, "Full name is required to fetch the CIBIL report");
  }

  if (!input.gender) {
    throw new ApiError(400, "Gender is required to fetch the CIBIL report");
  }

  if (!input.consent) {
    throw new ApiError(
      400,
      "Customer consent is required to fetch the CIBIL report",
    );
  }

  const mobile = sanitizeNumber(String(mobileCandidate));
  if (mobile.length < 10) {
    throw new ApiError(400, "Mobile number should be at least 10 digits");
  }

  const pan = sanitizePan(String(panCandidate));
  if (pan.length < 5) {
    throw new ApiError(400, "PAN number appears to be invalid");
  }

  const gender = normalizeGender(String(input.gender)) as "male" | "female";
  if (!["male", "female"].includes(gender)) {
    throw new ApiError(400, "Gender must be either 'male' or 'female'");
  }

  const consent = normalizeConsent(String(input.consent));

  return {
    mobile,
    pan,
    name: String(input.name).trim(),
    gender,
    consent,
  };
};

export const fetchSurepassCibilReport = async (
  payload: SurepassCibilRequestPayload,
  options?: { environment?: SurepassEnvironment },
) => {
  const environment =
    options?.environment ||
    (config.surepass.environment === "production" ? "production" : "sandbox");

  const envConfig = ensureEnvConfig(environment);

  try {
    const url = `${envConfig.baseUrl}${config.surepass.endpoints.cibil}`;
    payload = { ...payload, consent: "Y" };
    console.log(payload, envConfig, url);
    const { data } = await axios.post(url, payload, {
      headers: {
        Authorization: `Bearer ${envConfig.token}`,
        "Content-Type": "application/json",
      },
      timeout: config.surepass.timeoutMs,
    });

    return {
      environment: envConfig.environment,
      data,
    };
  } catch (error) {
    const err = error as AxiosError<any>;
    const status = err.response?.status || 500;
    const message =
      (err.response?.data as any)?.message ||
      (err.response?.data as any)?.error ||
      err.message ||
      "Failed to fetch CIBIL report";
    throw new ApiError(status, message, err.response?.data);
  }
};

export const fetchSurepassCibilPdfReport = async (
  payload: SurepassCibilRequestPayload,
  options?: { environment?: SurepassEnvironment },
) => {
  const environment =
    options?.environment ||
    (config.surepass.environment === "production" ? "production" : "sandbox");

  const envConfig = ensureEnvConfig(environment);

  try {
    const url = `${envConfig.baseUrl}${config.surepass.endpoints.cibilPdf}`;
    payload = { ...payload, consent: "Y" };

    const { data } = await axios.post(url, payload, {
      headers: {
        Authorization: `Bearer ${envConfig.token}`,
        "Content-Type": "application/json",
      },
    });
    return {
      environment: envConfig.environment,
      data,
    };
  } catch (error) {
    const err = error as AxiosError<any>;
    const status = err.response?.status || 500;
    const message =
      (err.response?.data as any)?.message ||
      (err.response?.data as any)?.error ||
      err.message ||
      "Failed to fetch CIBIL PDF report";
    throw new ApiError(status, message, err.response?.data);
  }
};

export const prepareSurepassRcPayload = (
  input: SurepassRcInput,
): SurepassRcRequestPayload => {
  const candidate =
    input.id_number || input.idNumber || input.carNumber || input.vehicleNumber;

  if (!candidate) {
    throw new ApiError(400, "Car registration number is required");
  }

  const id_number = sanitizeRcNumber(String(candidate));
  if (id_number.length < 6) {
    throw new ApiError(400, "Car registration number appears to be invalid");
  }

  return {
    id_number,
    enrich: input.enrich !== false,
  };
};

export const prepareSurepassGstinPayload = (
  input: SurepassGstinInput,
): SurepassGstinRequestPayload => {
  const candidate =
    input.id_number ||
    input.idNumber ||
    input.gstin ||
    input.gstNumber ||
    input.gst;

  if (!candidate) {
    throw new ApiError(400, "GSTIN is required");
  }

  const id_number = sanitizeGstin(String(candidate));
  if (id_number.length !== 15) {
    throw new ApiError(400, "GSTIN should be 15 characters long");
  }

  return { id_number };
};

export const prepareSurepassPanComprehensivePayload = (
  input: SurepassPanComprehensiveInput,
): SurepassPanComprehensiveRequestPayload => {
  const candidate =
    input.id_number ||
    input.idNumber ||
    input.pan ||
    input.panNumber ||
    input.panCard ||
    input.pancard;
  if (!candidate) {
    throw new ApiError(400, "PAN number is required");
  }

  const id_number = sanitizePan(String(candidate));
  if (!PAN_REGEX.test(id_number)) {
    throw new ApiError(400, "PAN number format is invalid");
  }
  return { id_number };
};

export const extractPanComprehensiveIdentity = (
  response: any,
): SurepassPanIdentity => {
  const nameKeys = new Set([
    "fullname",
    "full_name",
    "nameoncard",
    "name_on_card",
    "name",
    "panname",
    "pan_name",
    "registeredname",
    "registered_name",
  ]);
  const dobKeys = new Set([
    "dob",
    "dateofbirth",
    "date_of_birth",
    "birthdate",
    "birth_date",
  ]);

  const fullName = findFirstStringByKeys(response, nameKeys);
  const dobRaw = findFirstStringByKeys(response, dobKeys);

  return {
    fullName: fullName || undefined,
    dateOfBirth: normalizeDateValue(dobRaw),
  };
};

export const fetchSurepassRcDetails = async (
  payload: SurepassRcRequestPayload,
  options?: { environment?: SurepassEnvironment },
) => {
  const environment =
    options?.environment ||
    (config.surepass.environment === "production" ? "production" : "sandbox");

  const envConfig = ensureEnvConfig(environment);

  try {
    const url = `${envConfig.baseUrl}${config.surepass.endpoints.rcV2}`;
    const { data } = await axios.post(url, payload, {
      headers: {
        Authorization: `Bearer ${envConfig.token}`,
        "Content-Type": "application/json",
      },
      timeout: config.surepass.timeoutMs,
    });

    return {
      environment: envConfig.environment,
      data,
    };
  } catch (error) {
    const err = error as AxiosError<any>;
    const status = err.response?.status || 500;
    const message =
      (err.response?.data as any)?.message ||
      (err.response?.data as any)?.error ||
      err.message ||
      "Failed to fetch RC details";
    throw new ApiError(status, message, err.response?.data);
  }
};

export const fetchSurepassGstinDetails = async (
  payload: SurepassGstinRequestPayload,
  options?: { environment?: SurepassEnvironment },
) => {
  const environment =
    options?.environment ||
    (config.surepass.environment === "production" ? "production" : "sandbox");

  const envConfig = ensureEnvConfig(environment);

  try {
    const url = `${envConfig.baseUrl}${config.surepass.endpoints.gstin}`;
    const { data } = await axios.post(url, payload, {
      headers: {
        Authorization: `Bearer ${envConfig.token}`,
        "Content-Type": "application/json",
      },
      timeout: config.surepass.timeoutMs,
    });

    return {
      environment: envConfig.environment,
      data,
    };
  } catch (error) {
    const err = error as AxiosError<any>;
    const status = err.response?.status || 500;
    const message =
      (err.response?.data as any)?.message ||
      (err.response?.data as any)?.error ||
      err.message ||
      "Failed to fetch GSTIN details";
    throw new ApiError(status, message, err.response?.data);
  }
};

export const fetchSurepassPanComprehensiveDetails = async (
  payload: SurepassPanComprehensiveRequestPayload,
  options?: { environment?: SurepassEnvironment },
) => {
  const environment =
    options?.environment ||
    (config.surepass.environment === "production" ? "production" : "sandbox");

  const envConfig = ensureEnvConfig(environment);

  try {
    const url = `${envConfig.baseUrl}${config.surepass.endpoints.panComprehensive}`;
    const { data } = await axios.post(url, payload, {
      headers: {
        Authorization: `Bearer ${envConfig.token}`,
        "Content-Type": "application/json",
      },
      timeout: config.surepass.timeoutMs,
    });

    return {
      environment: envConfig.environment,
      data,
    };
  } catch (error) {
    const err = error as AxiosError<any>;
    const status = err.response?.status || 500;
    const message =
      (err.response?.data as any)?.message ||
      (err.response?.data as any)?.error ||
      err.message ||
      "Failed to fetch PAN comprehensive details";
    throw new ApiError(status, message, err.response?.data);
  }
};
