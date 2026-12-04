import type { Knex } from 'knex';
import type { CustomerRow, LocatedBy } from '../../db/types.js';
import { insertedId, isReferencedRowError } from '../../lib/db-errors.js';
import { conflict, notFound } from '../../lib/http-error.js';
import type { Geocoder } from './geocoder.js';
import { placeAddress, type AddressFields } from './place-address.js';

export interface CustomerDto {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: string;
  lat: number;
  lng: number;
  /** "address": lat and lng are where the address was found; "map": a point set on the map. */
  locatedBy: LocatedBy;
  createdAt: string;
  updatedAt: string;
}

/** lat and lng come together (a point set on the map) or not at all: then the address is geocoded. */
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
  locatedBy: row.located_by,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

const ADDRESS_FIELDS: AddressFields = { address: 'address', point: 'lat and lng' };

/** LIKE pattern for a substring search, with % and _ in the text matched literally. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function createCustomers({ db, geocoder }: { db: Knex; geocoder: Geocoder }): Customers {
  async function find(id: number): Promise<CustomerRow> {
    const row = await db<CustomerRow>('customers').where({ id }).first();
    if (!row) throw notFound(`Customer ${id} does not exist`);
    return row;
  }

  /** The columns for where the customer is: the point as sent, or the address looked up. */
  async function locate(input: Partial<CustomerInput>, address: string) {
    const placed = await placeAddress(geocoder, address, input, ADDRESS_FIELDS);
    return { lat: placed.lat, lng: placed.lng, located_by: placed.locatedBy };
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
      const ids = await db('customers').insert({
        name: input.name,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address,
        ...(await locate(input, input.address)),
      });
      return toCustomerDto(await find(insertedId(ids)));
    },

    async update(id, input) {
      const current = await find(id);
      // A new point, a changed address, or the address sent without a point for a customer
      // whose point was set on the map: the address is to be looked up instead. An unchanged
      // address that was looked up before would only be found in the same place again.
      const relocate =
        input.lat !== undefined ||
        (input.address !== undefined &&
          (input.address !== current.address || current.located_by === 'map'));
      const { lat: _lat, lng: _lng, ...fields } = input;
      const location = relocate ? await locate(input, input.address ?? current.address) : {};
      await db('customers')
        .where({ id })
        .update({ ...fields, ...location });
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
