import multer from "multer";
import { uploadToS3 } from "../config/s3Uploader";
import { Request, Response, NextFunction } from "express";

const memoryStorage = multer.memoryStorage();

type UploadValidationOptions = {
  allowedMimeTypes?: string[];
  maxFileSizeMB?: number;
};

// Dynamically configure multer field-based upload
export const dynamicUpload = (
  fields: { name: string; maxCount?: number }[],
  options: UploadValidationOptions = {}
) => {
  const maxFileSizeMB = options.maxFileSizeMB;
  const limits = maxFileSizeMB
    ? { fileSize: maxFileSizeMB * 1024 * 1024 }
    : undefined;

  const fileFilter = options.allowedMimeTypes?.length
    ? (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
        if (options.allowedMimeTypes?.includes(file.mimetype)) {
          return cb(null, true);
        }
        const err: any = new Error(
          `Unsupported file type (${file.mimetype || "unknown"}).`
        );
        err.status = 415;
        err.code = "UNSUPPORTED_MEDIA_TYPE";
        return cb(err);
      }
    : undefined;

  return multer({ storage: memoryStorage, limits, fileFilter }).fields(fields);
};

// S3 upload middleware that maps file + metadata
export const s3UploaderMiddleware = (folder: string) => {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const files = req.files as Record<string, Express.Multer.File[]>;

      if (!files || Object.keys(files).length === 0) {
        console.log("No files found in request");
        return next();
      }

      for (const fieldName in files) {
        const uploads = await Promise.all(
          files[fieldName].map(async (file, index) => {
            const url = await uploadToS3(
              file.buffer,
              file.originalname,
              folder
            );

            const customName = Array.isArray(req.body.name)
              ? req.body.name[index] ?? file.originalname
              : req.body.name || file.originalname;

            return {
              url,
              size: file.size,
              tags: req.body.tags,
              mimetype: file.mimetype,
              originalname: file.originalname,
              name: customName || file.originalname,
            };
          })
        );

        req.body[fieldName] = uploads;
      }

      next();
    } catch (error) {
      console.log("S3 Upload Error:", error);
      res
        .status(500)
        .json({ success: false, message: "S3 Upload failed", error });
      return;
    }
  };
};
