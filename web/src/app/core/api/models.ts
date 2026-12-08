/*
 * Names for the API's types. Everything here comes from schema.d.ts, which is generated from the
 * API's OpenAPI document (npm run api:types), so the dashboard cannot drift from the API.
 * The one exception is LiveEvent: Socket.IO is not in the OpenAPI document, so its events are
 * written here, after api/src/modules/realtime/socket-hub.ts.
 */

import type { components } from './schema';

type Schemas = components['schemas'];

export type User = Schemas['User'];
export type UserRole = User['role'];
export type LoginRequest = Schemas['LoginRequest'];
export type LoginResponse = Schemas['LoginResponse'];
export type DemoLoginRequest = Schemas['DemoLoginRequest'];
export type ClientConfig = Schemas['ClientConfig'];

export type ApiErrorCode = Schemas['Error']['error']['code'];
export type ErrorDetail = NonNullable<Schemas['Error']['error']['details']>[number];

export type Technician = Schemas['Technician'];
export type TechnicianList = Schemas['TechnicianList'];
export type Position = NonNullable<Technician['position']>;

export type Customer = Schemas['Customer'];
/** How a point on the map was found: the address looked up, or set on the map. */
export type LocatedBy = Customer['locatedBy'];
export type JobSite = JobSummary['site'];
export type CustomerList = Schemas['CustomerList'];
export type CustomerCreate = Schemas['CustomerCreate'];
export type CustomerUpdate = Schemas['CustomerUpdate'];

export type JobSummary = Schemas['JobSummary'];
export type JobDetail = Schemas['JobDetail'];
export type JobList = Schemas['JobList'];
export type JobEvent = Schemas['JobEvent'];
export type JobPhoto = Schemas['JobPhoto'];
export type JobReport = Schemas['JobReport'];
export type JobCreate = Schemas['JobCreate'];
export type JobUpdate = Schemas['JobUpdate'];
export type JobActionRequest = Schemas['JobActionRequest'];
export type JobStatus = JobSummary['status'];
export type JobPriority = JobSummary['priority'];
/** What the signed-in user may do with a job: the workflow's actions, plus edit. */
export type JobCapability = JobSummary['allowedActions'][number];

/** The live events a dispatcher receives (Socket.IO). */
export type LiveEvent =
  | { type: 'job.changed'; job: JobSummary }
  | { type: 'job.removed'; id: number }
  | { type: 'technician.position'; technicianId: number; position: Position }
  | { type: 'technician.shift'; technicianId: number; onShift: boolean };
