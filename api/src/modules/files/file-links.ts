import { createHmac, timingSafeEqual } from 'node:crypto';
import { storedPath, type FileRef } from './file-store.js';

/*
 * Links to the job files (photos, signatures, PDF reports) that work without a login token
 * until they expire, so <img> tags and download links can use them. Each link carries an
 * expiry time and an HMAC signature of the file's stored path and that time.
 */

export const FILES_PATH = '/api/files';

export interface FileLinks {
  /** /api/files/<kind>/<jobId>/<name>?exp=<unix seconds>&sig=<signature> */
  urlFor(file: FileRef): string;
  /** Whether exp and sig are a valid signature for the file that has not expired. */
  verify(file: FileRef, exp: unknown, sig: unknown): boolean;
}

export interface FileLinksOptions {
  /** Signing key material (the API derives it from JWT_SECRET). */
  secret: string;
  /** How long a link works, at least (default 1 hour). */
  ttlSeconds?: number;
  now?: () => Date;
}

/** Links expire on these boundaries, so the same file gets the same URL for a while. */
const ROUND_SECONDS = 600;

export function createFileLinks({
  secret,
  ttlSeconds = 3600,
  now = () => new Date(),
}: FileLinksOptions): FileLinks {
  // A key of its own, so a file link can never pass as a login token or the other way round.
  const key = createHmac('sha256', secret).update('fieldops file links v1').digest();
  const sign = (file: FileRef, exp: number) =>
    createHmac('sha256', key)
      .update(`${storedPath(file)}:${exp}`)
      .digest('base64url');
  const nowSeconds = () => Math.floor(now().getTime() / 1000);

  return {
    urlFor(file) {
      const exp = Math.ceil((nowSeconds() + ttlSeconds) / ROUND_SECONDS) * ROUND_SECONDS;
      return `${FILES_PATH}/${storedPath(file)}?exp=${exp}&sig=${sign(file, exp)}`;
    },

    verify(file, exp, sig) {
      if (typeof exp !== 'string' || typeof sig !== 'string' || !/^\d{1,10}$/.test(exp)) {
        return false;
      }
      if (Number(exp) < nowSeconds()) return false;
      const expected = Buffer.from(sign(file, Number(exp)));
      const given = Buffer.from(sig);
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
}
