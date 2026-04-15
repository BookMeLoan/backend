import { NextFunction, Request, Response } from "express";
import ApiError from "../../utils/ApiError";
import ApiResponse from "../../utils/ApiResponse";
import {
  sendWatiTemplate,
  SendWatiTemplateOptions,
  WATI_TEMPLATES,
} from "../../services/watiTemplate.service";

type Primitive = string | number | boolean;
type TemplateParameters =
  | Record<string, unknown>
  | Array<{ name: string; value: unknown }>;

interface BulkSendItemInput {
  phoneNumber?: string;
  template?: string;
  parameters?: TemplateParameters;
  broadcastName?: string;
  endpoint?: string;
  extraQueryParams?: Record<string, Primitive>;
}

interface BulkSendBody extends Omit<BulkSendItemInput, "phoneNumber"> {
  continueOnError?: boolean;
  skipIfDisabled?: boolean;
  messages?: BulkSendItemInput[];
}

interface SharedSendDefaults {
  template?: string;
  parameters?: TemplateParameters;
  broadcastName?: string;
  endpoint?: string;
  extraQueryParams?: Record<string, Primitive>;
  skipIfDisabled?: boolean;
}

const MAX_BULK_MESSAGES = 100;

const cleanString = (value: unknown): string => String(value ?? "").trim();

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseBoolean = (value: unknown, fallback = false): boolean => {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
  }
  return fallback;
};

const normalizeExtraQueryParams = (
  value: unknown
): Record<string, Primitive> | undefined => {
  if (!isPlainObject(value)) return undefined;

  const normalized: Record<string, Primitive> = {};
  Object.entries(value).forEach(([key, raw]) => {
    const name = cleanString(key);
    if (!name) return;
    if (
      typeof raw === "string" ||
      typeof raw === "number" ||
      typeof raw === "boolean"
    ) {
      normalized[name] = raw;
    }
  });

  return Object.keys(normalized).length ? normalized : undefined;
};

const buildSendOptions = (
  payload: BulkSendItemInput,
  defaults: SharedSendDefaults
): SendWatiTemplateOptions => {
  const phoneNumber = cleanString(payload.phoneNumber);
  if (!phoneNumber) {
    throw new ApiError(400, "phoneNumber is required for each message.");
  }

  const template = cleanString(payload.template || defaults.template);
  if (!template) {
    throw new ApiError(
      400,
      "template is required. You can pass it per message or at request level."
    );
  }

  return {
    phoneNumber,
    template,
    parameters: payload.parameters ?? defaults.parameters,
    broadcastName:
      cleanString(payload.broadcastName) || cleanString(defaults.broadcastName) || undefined,
    endpoint: cleanString(payload.endpoint) || cleanString(defaults.endpoint) || undefined,
    extraQueryParams:
      normalizeExtraQueryParams(payload.extraQueryParams) || defaults.extraQueryParams,
    skipIfDisabled: defaults.skipIfDisabled,
  };
};

const isApiError = (error: unknown): error is ApiError =>
  typeof error === "object" &&
  error !== null &&
  "statusCode" in error &&
  "message" in error;

export class WatiController {
  static async listTemplates(req: Request, res: Response, next: NextFunction) {
    try {
      return res.status(200).json(
        new ApiResponse(
          200,
          {
            keys: Object.keys(WATI_TEMPLATES),
            templates: WATI_TEMPLATES,
          },
          "WATI templates fetched successfully."
        )
      );
    } catch (error) {
      next(error);
    }
  }

  static async sendTemplate(req: Request, res: Response, next: NextFunction) {
    try {
      const body = (req.body || {}) as BulkSendItemInput & {
        skipIfDisabled?: boolean;
      };

      const options = buildSendOptions(body, {
        template: cleanString(body.template),
        parameters: body.parameters,
        broadcastName: body.broadcastName,
        endpoint: body.endpoint,
        extraQueryParams: normalizeExtraQueryParams(body.extraQueryParams),
        skipIfDisabled: parseBoolean(body.skipIfDisabled, false),
      });

      const result = await sendWatiTemplate(options);
      return res
        .status(200)
        .json(new ApiResponse(200, result, "WATI template message sent."));
    } catch (error) {
      next(error);
    }
  }

  static async sendBulkTemplates(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const body = (req.body || {}) as BulkSendBody;
      const messages = Array.isArray(body.messages) ? body.messages : [];
      if (!messages.length) {
        throw new ApiError(400, "messages array is required.");
      }
      if (messages.length > MAX_BULK_MESSAGES) {
        throw new ApiError(
          400,
          `messages array supports up to ${MAX_BULK_MESSAGES} entries per request.`
        );
      }

      const continueOnError = parseBoolean(body.continueOnError, true);
      const sharedOptions: SharedSendDefaults = {
        template: cleanString(body.template),
        parameters: body.parameters,
        broadcastName: body.broadcastName,
        endpoint: body.endpoint,
        extraQueryParams: normalizeExtraQueryParams(body.extraQueryParams),
        skipIfDisabled: parseBoolean(body.skipIfDisabled, false),
      };

      const results: Array<{
        index: number;
        phoneNumber?: string;
        template?: string;
        success: boolean;
        data?: any;
        error?: { statusCode: number; message: string; details?: unknown };
      }> = [];

      for (let index = 0; index < messages.length; index += 1) {
        const message = messages[index];
        try {
          const options = buildSendOptions(message, sharedOptions);
          const data = await sendWatiTemplate(options);
          results.push({
            index,
            phoneNumber: options.phoneNumber,
            template: String(options.template),
            success: true,
            data,
          });
        } catch (error) {
          const statusCode = isApiError(error) ? error.statusCode : 500;
          const messageText =
            error instanceof Error ? error.message : "Failed to send WATI message.";
          const details = isApiError(error) ? (error as any).data : undefined;

          results.push({
            index,
            phoneNumber: cleanString(message?.phoneNumber),
            template: cleanString(message?.template || sharedOptions.template),
            success: false,
            error: { statusCode, message: messageText, details },
          });

          if (!continueOnError) {
            throw error;
          }
        }
      }

      const successCount = results.filter((item) => item.success).length;
      const failedCount = results.length - successCount;

      return res.status(200).json(
        new ApiResponse(
          200,
          {
            total: results.length,
            successCount,
            failedCount,
            continueOnError,
            results,
          },
          failedCount
            ? "Bulk WATI template processing completed with some failures."
            : "Bulk WATI template messages sent successfully."
        )
      );
    } catch (error) {
      next(error);
    }
  }
}
