import { Router } from 'express';
import { z } from 'zod';
import { dateTime } from '../../lib/fields.js';
import { parseFields, parseId } from '../../lib/request.js';
import { multipartUpload, uploadedFile } from '../../lib/upload.js';
import { currentUser } from '../auth/require-auth.js';
import { MAX_PHOTO_BYTES } from './image-processing.js';
import type { Photos } from './photos.js';

export const PHOTO_FIELD = 'photo';

/** The text fields sent with a photo (multipart/form-data). */
export const PhotoUpload = z.strictObject({
  clientId: z
    .string({ error: 'must be a string' })
    .regex(/^[A-Za-z0-9_-]{8,64}$/, {
      error: 'must be 8 to 64 characters: letters, digits, "-" or "_" (a UUID)',
    })
    .meta({
      description: 'A UUID the app makes when the photo is taken; a retried upload is stored once.',
    }),
  takenAt: dateTime().meta({ description: 'When the photo was taken.' }),
});

export function createPhotosRouter({ photos }: { photos: Photos }): Router {
  const router = Router();

  router.post(
    '/jobs/:id/photos',
    multipartUpload({ field: PHOTO_FIELD, maxBytes: MAX_PHOTO_BYTES }),
    async (req, res) => {
      const jobId = parseId(req);
      const { clientId, takenAt } = parseFields(req, PhotoUpload);
      const { photo, created } = await photos.add(
        jobId,
        { clientId, takenAt, image: uploadedFile(req, PHOTO_FIELD) },
        currentUser(req),
      );
      res.status(created ? 201 : 200).json(photo);
    },
  );

  return router;
}
