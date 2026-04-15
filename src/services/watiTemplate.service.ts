import axios, { AxiosError } from "axios";
import { config } from "../config/config";
import ApiError from "../utils/ApiError";

type WatiParameterValue = unknown;

export const WATI_TEMPLATES = {
  OTP_VERIFICATION1: "otp_verification1",
  WELCOME_SIGNUP: "welcome_signup",
  LOAN_APPLICATION_RECEIVED: "loan_application_received",
  LOAN_STATUS_UPDATE: "loan_status_update",
} as const;

export type WatiTemplateKey = keyof typeof WATI_TEMPLATES;

export interface WatiTemplateParameter {
  name: string;
  value: WatiParameterValue;
}

export interface SendWatiTemplateOptions {
  phoneNumber: string;
  template: WatiTemplateKey | string;
  parameters?: Record<string, WatiParameterValue> | WatiTemplateParameter[];
  broadcastName?: string;
  endpoint?: string;
  extraQueryParams?: Record<string, string | number | boolean>;
  skipIfDisabled?: boolean;
}

export interface SendWatiTemplateResult {
  success: boolean;
  skipped?: boolean;
  templateName: string;
  phoneNumber: string;
  endpoint: string;
  data?: any;
  error?: any;
}

const FALLBACK_TEMPLATE_ENDPOINT = "/api/v1/sendTemplateMessage";

const trimTrailingSlash = (value: string) => value.replace(/\/+$/, "");
const trimLeadingSlash = (value: string) => value.replace(/^\/+/, "");

const ensureLeadingSlash = (value: string) =>
  value.startsWith("/") ? value : `/${value}`;

const sanitizeDigits = (value: string) => value.replace(/\D/g, "");

const normalizePhoneNumber = (value: string): string => {
  const digits = sanitizeDigits(value);
  if (!digits) {
    throw new ApiError(400, "WhatsApp phone number is required.");
  }

  if (digits.length >= 11) {
    return digits;
  }

  const countryCode = config.wati.defaultCountryCode || "91";
  return `${countryCode}${digits}`;
};

const serializeParameterValue = (value: WatiParameterValue): string => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

const buildDefaultBroadcastName = (templateName: string) => {
  const safeTemplate = String(templateName || "template")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "template";
  return `bm_${safeTemplate}_${Date.now()}`;
};

const normalizeTemplateParameters = (
  parameters?: Record<string, WatiParameterValue> | WatiTemplateParameter[]
): Array<{ name: string; value: string }> => {
  if (!parameters) return [];

  if (Array.isArray(parameters)) {
    return parameters
      .map((item) => ({
        name: String(item?.name || "").trim(),
        value: serializeParameterValue(item?.value),
      }))
      .filter((item) => item.name.length > 0);
  }

  return Object.entries(parameters)
    .filter(([name]) => String(name).trim().length > 0)
    .map(([name, value]) => ({
      name: String(name).trim(),
      value: serializeParameterValue(value),
    }));
};

const resolveTemplateName = (template: WatiTemplateKey | string): string => {
  const candidate = String(template || "").trim();
  if (!candidate) {
    throw new ApiError(400, "WATI template name is required.");
  }

  if (Object.prototype.hasOwnProperty.call(WATI_TEMPLATES, candidate)) {
    return WATI_TEMPLATES[candidate as WatiTemplateKey];
  }

  const allowedTemplateNames = Object.values(WATI_TEMPLATES);
  if (allowedTemplateNames.includes(candidate as (typeof allowedTemplateNames)[number])) {
    return candidate;
  }

  throw new ApiError(
    400,
    `Unsupported WATI template '${candidate}'. Allowed templates: ${allowedTemplateNames.join(
      ", "
    )}.`
  );
};

const buildAuthorizationHeader = () => {
  const token = String(config.wati.token || "").trim();
  if (!token) {
    throw new ApiError(
      500,
      "WATI_API_TOKEN is missing. Configure it before sending template messages."
    );
  }

  const scheme = String(config.wati.authScheme || "").trim();
  if (!scheme) return token;
  if (token.toLowerCase().startsWith(`${scheme.toLowerCase()} `)) return token;
  return `${scheme} ${token}`;
};

const decodeJwtPayload = (token: string): Record<string, any> | null => {
  try {
    const raw = token.includes(" ") ? token.split(" ").pop() || "" : token;
    const parts = raw.split(".");
    if (parts.length < 2) return null;
    const payloadPart = parts[1];
    const normalized = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const json = Buffer.from(padded, "base64").toString("utf8");
    return JSON.parse(json);
  } catch {
    return null;
  }
};

const resolveTenantId = () => {
  const fromEnv = String(config.wati.tenantId || "").replace(/\D/g, "");
  if (fromEnv) return fromEnv;

  const token = String(config.wati.token || "").trim();
  if (!token) return "";
  const payload = decodeJwtPayload(token);
  const fromToken = String(payload?.tenant_id || "").replace(/\D/g, "");
  return fromToken;
};

const buildEndpointCandidates = (
  endpointOverride?: string,
  tenantId?: string,
  baseUrl?: string
): string[] => {
  const configured = String(
    endpointOverride || config.wati.templateMessageEndpoint || ""
  ).trim();
  const fallback = String(
    config.wati.fallbackTemplateMessageEndpoint || FALLBACK_TEMPLATE_ENDPOINT
  ).trim();

  const rawValues = [configured || "/api/v2/sendTemplateMessage", fallback].map(
    (value) => ensureLeadingSlash(value)
  );

  const values: string[] = [];
  const isTenantAlreadyInBase = hasTenantInBaseUrl(String(baseUrl || ""), tenantId);
  rawValues.forEach((value) => {
    if (tenantId && !isTenantAlreadyInBase) {
      const withTenant = `/${tenantId}/${trimLeadingSlash(value)}`;
      values.push(ensureLeadingSlash(withTenant));
    }
    values.push(value);
  });

  return Array.from(new Set(values));
};

const buildBaseUrlCandidates = (baseUrl: string, tenantId?: string): string[] => {
  const values: string[] = [trimTrailingSlash(baseUrl)];

  if (tenantId && baseUrl.includes("live-mt-server.wati.io")) {
    values.unshift(
      trimTrailingSlash(baseUrl.replace("live-mt-server.wati.io", `live-server-${tenantId}.wati.io`))
    );
  }

  return Array.from(new Set(values));
};

/**
 * Send a WATI WhatsApp template message.
 * You only need to call this function from anywhere in your code.
 */
export const sendWatiTemplate = async (
  options: SendWatiTemplateOptions
): Promise<SendWatiTemplateResult> => {
  const skipIfDisabled = options.skipIfDisabled === true;
  if (!config.wati.enabled) {
    if (skipIfDisabled) {
      return {
        success: false,
        skipped: true,
        templateName: resolveTemplateName(options.template),
        phoneNumber: options.phoneNumber,
        endpoint: "",
      };
    }
    throw new ApiError(503, "WATI integration is disabled.");
  }

  const templateName = resolveTemplateName(options.template);
  const phoneNumber = normalizePhoneNumber(options.phoneNumber);
  const parameters = normalizeTemplateParameters(options.parameters);
  const baseUrl = trimTrailingSlash(String(config.wati.baseUrl || "").trim());
  const tenantId = resolveTenantId();

  if (!baseUrl) {
    throw new ApiError(
      500,
      "WATI_BASE_URL is missing. Configure it before sending template messages."
    );
  }

  const payload: Record<string, any> = {
    template_name: templateName,
    broadcast_name:
      String(options.broadcastName || "").trim() ||
      buildDefaultBroadcastName(templateName),
  };
  if (parameters.length) {
    payload.parameters = parameters;
  }

  const queryParams: Record<string, string | number | boolean> = {
    whatsappNumber: phoneNumber,
    ...(options.extraQueryParams || {}),
  };

  const headers = {
    Authorization: buildAuthorizationHeader(),
    "Content-Type": "application/json",
  };

  const endpoints = buildEndpointCandidates(options.endpoint, tenantId, baseUrl);
  const baseUrls = buildBaseUrlCandidates(baseUrl, tenantId);
  let lastError: AxiosError<any> | null = null;
  const attemptedUrls: string[] = [];

  for (const baseUrlCandidate of baseUrls) {
    for (const endpoint of endpoints) {
      try {
        const url = `${baseUrlCandidate}${endpoint}`;
        attemptedUrls.push(url);
        console.log(
          "[WATI] Sending template payload:",
          JSON.stringify(
            {
              url,
              endpoint,
              tenantId: tenantId || undefined,
              templateName,
              payload,
              queryParams,
            },
            null,
            2
          )
        );
        const { data } = await axios.post(url, payload, {
          headers,
          params: queryParams,
          timeout: config.wati.timeoutMs,
        });
        console.log(
          "[WATI] Template send success:",
          JSON.stringify(
            {
              url,
              endpoint,
              templateName,
              phoneNumber,
              providerData: data,
            },
            null,
            2
          )
        );
        return {
          success: true,
          templateName,
          phoneNumber,
          endpoint,
          data,
        };
      } catch (error) {
        const err = error as AxiosError<any>;
        lastError = err;
        console.log(
          "[WATI] Template send failed:",
          JSON.stringify(
            {
              url: `${baseUrlCandidate}${endpoint}`,
              endpoint,
              tenantId: tenantId || undefined,
              templateName,
              phoneNumber,
              providerStatus: err.response?.status,
              providerData: err.response?.data,
              errorMessage: err.message,
            },
            null,
            2
          )
        );
        const status = err.response?.status;
        const isLastEndpoint = endpoints[endpoints.length - 1] === endpoint;
        const isLastBaseUrl = baseUrls[baseUrls.length - 1] === baseUrlCandidate;
        if (status === 404 && (!isLastEndpoint || !isLastBaseUrl)) {
          continue;
        }
        break;
      }
    }
  }

  const statusCode = lastError?.response?.status || 500;
  const providerMessage =
    lastError?.response?.data?.message ||
    lastError?.response?.data?.error ||
    lastError?.message ||
    "Failed to send template message via WATI.";

  throw new ApiError(statusCode, providerMessage, {
    templateName,
    phoneNumber,
    endpointTried: endpoints,
    urlTried: attemptedUrls,
    tenantId: tenantId || undefined,
    providerResponse: lastError?.response?.data,
  });
};
const hasTenantInBaseUrl = (baseUrl: string, tenantId?: string) => {
  const normalizedTenant = String(tenantId || "").replace(/\D/g, "");
  if (!normalizedTenant) return false;
  return new RegExp(`/${normalizedTenant}(/|$)`).test(baseUrl);
};
