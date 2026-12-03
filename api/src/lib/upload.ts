import type { Request, RequestHandler } from 'express';
import multer from 'multer';
import { HttpError, validationError } from './http-error.js';

/*
 * multipart/form-data with one file (a photo, a signature), kept in memory: the files are
 * small and are re-encoded before anything is written to disk. The text fields arrive in
 * req.body and are read with parseFields().
 */

const MULTER_MESSAGES: Partial<Record<multer.ErrorCode, string>> = {
  LIMIT_UNEXPECTED_FILE: 'is not an expected file',
  LIMIT_FILE_COUNT: 'must be a single file',
  LIMIT_FIELD_COUNT: 'has too many fields',
  LIMIT_FIELD_VALUE: 'is too long',
  LIMIT_PART_COUNT: 'has too many parts',
};

export function multipartUpload({
  field,
  maxBytes,
}: {
  field: string;
  maxBytes: number;
}): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 10, fieldSize: 16 * 1024 },
  }).single(field);

  return (req, res, next) => {
    if (!req.is('multipart/form-data')) {
      next(
        new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Request body must be multipart/form-data'),
      );
      return;
    }
    upload(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        next(
          error.code === 'LIMIT_FILE_SIZE'
            ? new HttpError(
                413,
                'PAYLOAD_TOO_LARGE',
                `The file must be at most ${maxBytes / 1024 / 1024} MB`,
              )
            : validationError([
                {
                  field: error.field ?? field,
                  message: MULTER_MESSAGES[error.code] ?? error.message,
                },
              ]),
        );
        return;
      }
      next(error);
    });
  };
}

/** The uploaded file's bytes; 400 when it was not sent. */
export function uploadedFile(req: Request, field: string): Buffer {
  const file = req.file;
  if (file?.fieldname !== field) throw validationError([{ field, message: 'is required' }]);
  return file.buffer;
}
