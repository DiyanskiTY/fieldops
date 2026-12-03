const errorCode = (error: unknown): unknown =>
  typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;

/** A unique index rejected the insert or update (MariaDB ER_DUP_ENTRY, 1062). */
export function isDuplicateKeyError(error: unknown): boolean {
  return errorCode(error) === 'ER_DUP_ENTRY';
}

/** A row could not be deleted because other rows refer to it (ER_ROW_IS_REFERENCED_2, 1451). */
export function isReferencedRowError(error: unknown): boolean {
  return errorCode(error) === 'ER_ROW_IS_REFERENCED_2';
}

/** The id MariaDB gave the row a single-row insert created. */
export function insertedId(result: readonly number[]): number {
  const [id] = result;
  if (id === undefined) throw new Error('The insert returned no id');
  return id;
}
