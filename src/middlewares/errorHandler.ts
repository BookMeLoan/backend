import { logger } from "../config/logger";
import { config as manualConfig } from "../config/config";
import { Request, Response, NextFunction } from "express";

export const globalErrorHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  let statusCode = err.status || err.statusCode || 500;
  let message = err.message || "Internal Server Error";

  if (err?.code === "LIMIT_FILE_SIZE") {
    statusCode = 413;
    const maxSize = manualConfig.uploads?.maxFileSizeMB || 10;
    message = `File too large. Max allowed size is ${maxSize} MB.`;
  } else if (err?.code === "LIMIT_UNEXPECTED_FILE") {
    statusCode = 400;
    message = "Unexpected file field in upload request.";
  } else if (err?.code === "UNSUPPORTED_MEDIA_TYPE") {
    statusCode = 415;
  }

  // Log detailed error info with request path and method
  logger.error(
    `[${new Date().toISOString()}] Error on ${req.method} ${req.originalUrl
    } - Status: ${statusCode} - Message: ${message}`,
    { stack: err.stack }
  );

  res.status(statusCode).json({
    success: false,
    message,
    // Include stack trace only in development for debugging
    ...(manualConfig.env === "development" && { stack: err.stack }),
    timestamp: new Date().toISOString(),
    path: req.originalUrl,
  });
};
