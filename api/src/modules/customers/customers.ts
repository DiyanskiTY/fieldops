import type { Knex } from 'knex';
import type { CustomerRow } from '../../db/types.js';
import { insertedId, isReferencedRowError } from '../../lib/db-errors.js';
import { conflict, HttpError, notFound, validationError } from '../../lib/http-error.js';
import { GeocoderUnavailableError, type Coordinates, type Geocoder } from './geocoder.js';

export interface CustomerDto {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: string;
  lat: number;
  lng: number;
  createdAt: string;
  updatedAt: string;
}

/** lat and lng come together or not at all; without them the address is geocoded. */
export interface CustomerInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  address: string;
  lat?: number;
  lng?: number;
}

export interface Customers {
  list(query: { q?: string }): Promise<CustomerDto[]>;
  get(id: number): Promise<CustomerDto>;
  create(input: CustomerInput): Promise<CustomerDto>;
  update(id: number, input: Partial<CustomerInput>): Promise<CustomerDto>;
  /** 409 CONFLICT while any job belongs to the customer. */
  remove(id: number): Promise<void>;
}

export const toCustomerDto = (row: CustomerRow): CustomerDto => ({
  id: row.id,
  name: row.name,
  phone: row.phone,
  email: row.email,
  address: row.address,
  lat: row.lat,
  lng: row.lng,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

/** LIKE pattern for a substring search, with % and _ in the text matched literally. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function createCustomers({ db, geocoder }: { db: Knex; geocoder: Geocoder }): Customers {
  async function find(id: number): Promise<CustomerRow> {
    const row = await db<CustomerRow>('customers').where({ id }).first();
    if (!row) throw notFound(`Customer ${id} does not exist`);
    return row;
  }

  /** The coordinates as sent, or the address geocoded when they were not. */
  async function locate(input: Partial<CustomerInput>, address: string): Promise<Coordinates> {
    if (input.lat !== undefined && input.lng !== undefined)
      return { lat: input.lat, lng: input.lng };
    let found: Coordinates | null;
    try {
      found = await geocoder.locate(address);
    } catch (error) {
      if (error instanceof GeocoderUnavailableError) {
        throw new HttpError(
          503,
          'UPSTREAM_UNAVAILABLE',
          `${error.message}; send lat and lng instead`,
        );
      }
      throw error;
    }
    if (!found) {
      throw validationError([
        { field: 'address', message: 'could not be found on the map; send lat and lng' },
      ]);
    }
    return found;
  }

  return {
    async list({ q }) {
      const query = db<CustomerRow>('customers').orderBy([{ column: 'name' }, { column: 'id' }]);
      // The columns' collation ignores case, so LIKE does too.
      if (q) query.whereRaw('(name LIKE ? OR address LIKE ?)', [containing(q), containing(q)]);
      return (await query).map(toCustomerDto);
    },

    async get(id) {
      return toCustomerDto(await find(id));
    },

    async create(input) {
      const { lat, lng } = await locate(input, input.address);
      const ids = await db('customers').insert({
        name: input.name,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address,
        lat,
        lng,
      });
      return toCustomerDto(await find(insertedId(ids)));
    },

    async update(id, input) {
      const current = await find(id);
      const moved =
        (input.address !== undefined && input.address !== current.address) ||
        input.lat !== undefined;
      const { lat: _lat, lng: _lng, ...fields } = input;
      const coordinates = moved ? await locate(input, input.address ?? current.address) : {};
      await db('customers')
        .where({ id })
        .update({ ...fields, ...coordinates });
      return toCustomerDto(await find(id));
    },

    async remove(id) {
      // One statement: the jobs' foreign key refuses the delete while any job refers to it.
      let deleted: number;
      try {
        deleted = await db('customers').where({ id }).del();
      } catch (error) {
        if (isReferencedRowError(error))
          throw conflict('The customer has jobs and cannot be deleted');
        throw error;
      }
      if (deleted === 0) throw notFound(`Customer ${id} does not exist`);
    },
  };
}
