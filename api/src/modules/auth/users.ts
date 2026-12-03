import type { Knex } from 'knex';
import type { UserRole, UserRow } from '../../db/types.js';

/** A user as the API returns it (never the password hash). */
export interface UserDto {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

export const toUserDto = (row: Pick<UserRow, 'id' | 'name' | 'email' | 'role'>): UserDto => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
});

/** Emails are stored and compared trimmed and lower-cased. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Active accounts only: a deactivated user can neither sign in nor use an old token. */
export const activeUsers = (db: Knex) => db<UserRow>('users').where({ active: 1 });
