import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/*
 * The job files on disk, under UPLOAD_DIR: <kind>/<jobId>/<uuid>.<ext>. Names are made here,
 * never taken from a request, so a stored path can always be trusted; a path read back from
 * a URL is checked against the same pattern before it touches the disk. file-links.ts signs
 * links to these files. Each database has its own UPLOAD_DIR (claimUploadDir).
 */

export const FILE_KINDS = ['photos', 'signatures', 'reports'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

/** A stored file: photos/12/<uuid>.jpg is { kind: 'photos', jobId: 12, name: '<uuid>.jpg' }. */
export interface FileRef {
  kind: FileKind;
  jobId: number;
  name: string;
}

const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|pdf)$/;

export const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf',
};

/** A new, unique file of the kind for the job. */
export function newFileRef(
  kind: FileKind,
  jobId: number,
  extension: 'jpg' | 'png' | 'pdf',
): FileRef {
  return { kind, jobId, name: `${randomUUID()}.${extension}` };
}

/** The path stored in the database: photos/12/<uuid>.jpg */
export const storedPath = (file: FileRef) => `${file.kind}/${file.jobId}/${file.name}`;

const isFileKind = (value: string): value is FileKind => FILE_KINDS.some((kind) => kind === value);

/** A file named by the parts of a URL or a stored path, or null when they cannot name one. */
export function fileRefOf(kind: unknown, jobId: unknown, name: unknown): FileRef | null {
  const id = Number(jobId);
  if (
    typeof kind !== 'string' ||
    !isFileKind(kind) ||
    typeof jobId !== 'string' ||
    !/^[1-9]\d{0,9}$/.test(jobId) ||
    typeof name !== 'string' ||
    !NAME.test(name)
  ) {
    return null;
  }
  return { kind, jobId: id, name };
}

/** The file a stored path names. A stored path the API did not write is a bug. */
export function fileRefFromStoredPath(stored: string): FileRef {
  const [kind, jobId, name, ...rest] = stored.split('/');
  const file = rest.length === 0 ? fileRefOf(kind, jobId, name) : null;
  if (!file) throw new Error(`Not a stored file path: ${stored}`);
  return file;
}

/** In an upload folder: the name of the database whose files it holds. Never served (not a FileKind). */
const OWNER_FILE = '.database';

/**
 * Makes the upload folder hold the files of `database`: a folder no database has claimed yet
 * becomes its own, and one another database claimed is refused. Two databases sharing a folder
 * would serve each other's files, and loading the demo data into one would delete the other's.
 */
export function claimUploadDir(uploadDir: string, database: string): void {
  mkdirSync(uploadDir, { recursive: true });
  const ownerFile = path.join(uploadDir, OWNER_FILE);
  try {
    // Created only if it is not there: of two processes starting together, one claims the folder
    // and the other reads its claim.
    writeFileSync(
      ownerFile,
      `${database}
`,
      { flag: 'wx' },
    );
    return;
  } catch (error) {
    if (!hasErrorCode(error, 'EEXIST')) throw error;
  }
  const owner = readFileSync(ownerFile, 'utf8').trim();
  if (owner !== database) {
    throw new Error(
      `UPLOAD_DIR ${uploadDir} holds the files of database ${owner}, not ${database}: ` +
        'give each database its own UPLOAD_DIR',
    );
  }
}

/** A Node error with this code (EEXIST, ENOENT, ...). */
function hasErrorCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

export interface FileStore {
  save(file: FileRef, content: Buffer): Promise<void>;
  /** Deletes the file; a file that is already gone is fine. */
  remove(file: FileRef): Promise<void>;
  /** The file's absolute path on disk. */
  pathOf(file: FileRef): string;
}

export function createFileStore(uploadDir: string): FileStore {
  const pathOf = (file: FileRef) => path.join(uploadDir, file.kind, String(file.jobId), file.name);
  return {
    pathOf,
    async save(file, content) {
      await mkdir(path.dirname(pathOf(file)), { recursive: true });
      await writeFile(pathOf(file), content, { flag: 'wx' });
    },
    async remove(file) {
      await rm(pathOf(file), { force: true });
    },
  };
}
