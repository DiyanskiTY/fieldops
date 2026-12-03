import type { Knex } from 'knex';
import type { JobPhotoRow, JobRow } from '../../db/types.js';
import { insertedId, isDuplicateKeyError } from '../../lib/db-errors.js';
import { conflict, forbidden, HttpError, notFound, validationError } from '../../lib/http-error.js';
import type { AuthUser } from '../auth/require-auth.js';
import type { FileLinks } from '../files/file-links.js';
import { newFileRef, storedPath, type FileStore } from '../files/file-store.js';
import { toPhotoDto, type JobPhotoDto } from '../jobs/job-views.js';
import { InvalidImageError, preparePhoto } from './image-processing.js';

/*
 * Photos the technician takes on site. The app makes a clientId for each photo when it is
 * taken, so an upload retried after a lost answer is stored once.
 */

export interface NewPhoto {
  clientId: string;
  takenAt: Date;
  /** The uploaded image, as sent. */
  image: Buffer;
}

export interface Photos {
  /** created is false when the photo was already stored under this clientId. */
  add(
    jobId: number,
    photo: NewPhoto,
    actor: AuthUser,
  ): Promise<{ photo: JobPhotoDto; created: boolean }>;
}

export function createPhotos({
  db,
  files,
  links,
}: {
  db: Knex;
  files: FileStore;
  links: FileLinks;
}): Photos {
  /** The photo already stored under the clientId, if it belongs to this job; 409 if another's. */
  async function existing(clientId: string, jobId: number): Promise<JobPhotoRow | undefined> {
    const row = await db<JobPhotoRow>('job_photos').where({ client_id: clientId }).first();
    if (row && row.job_id !== jobId)
      throw conflict('This clientId was already used for a photo of another job');
    return row;
  }

  return {
    async add(jobId, { clientId, takenAt, image }, actor) {
      if (actor.role !== 'technician')
        throw forbidden('Only the technician on the job adds photos');
      const job = await db<JobRow>('jobs').where({ id: jobId, technician_id: actor.id }).first();
      if (!job) throw notFound(`Job ${jobId} does not exist`);

      const stored = await existing(clientId, jobId);
      if (stored) return { photo: toPhotoDto(stored, links), created: false };
      if (job.status !== 'in_progress') {
        throw new HttpError(
          409,
          'INVALID_TRANSITION',
          'Photos can be added while the job is in progress',
        );
      }

      let jpeg: Buffer;
      try {
        jpeg = await preparePhoto(image);
      } catch (error) {
        if (error instanceof InvalidImageError)
          throw validationError([{ field: 'photo', message: error.message }]);
        throw error;
      }
      const file = newFileRef('photos', jobId, 'jpg');
      await files.save(file, jpeg);
      try {
        const id = insertedId(
          await db('job_photos').insert({
            job_id: jobId,
            client_id: clientId,
            path: storedPath(file),
            taken_at: takenAt,
          }),
        );
        const row = await db<JobPhotoRow>('job_photos').where({ id }).first();
        if (!row) throw new Error(`Photo ${id} vanished right after it was stored`);
        return { photo: toPhotoDto(row, links), created: true };
      } catch (error) {
        await files.remove(file);
        // The same photo sent twice at the same moment: the first one is the answer.
        const first = isDuplicateKeyError(error) ? await existing(clientId, jobId) : undefined;
        if (first) return { photo: toPhotoDto(first, links), created: false };
        throw error;
      }
    },
  };
}
