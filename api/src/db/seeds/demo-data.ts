import type { JobPriority, JobStatus } from '../types.js';

/*
 * Made-up demo data: a small service company in Stara Zagora. Street names are real and the
 * coordinates are OpenStreetMap's for each address, so the map looks right; every business,
 * person, phone number and email address is invented.
 */

export const DEMO_TIME_ZONE = 'Europe/Sofia';

export const DEMO_DISPATCHER = { name: 'Maria Petrova', email: 'dispatcher@fieldops.local' };

export const DEMO_TECHNICIANS = [
  { name: 'Georgi Ivanov', email: 'tech1@fieldops.local' },
  { name: 'Nikolay Dimitrov', email: 'tech2@fieldops.local' },
  { name: 'Stefan Kolev', email: 'tech3@fieldops.local' },
  { name: 'Petar Angelov', email: 'tech4@fieldops.local' },
] as const;

/**
 * The company's yard, where the simulated technicians start the day and go back to (in the
 * industrial quarter; OpenStreetMap's point for the boulevard).
 */
export const DEMO_DEPOT = {
  address: 'bul. Sv. Patriarh Evtimiy, Industrialen, Stara Zagora',
  lat: 42.412334,
  lng: 25.638974,
} as const;

export interface DemoCustomer {
  name: string;
  phone: string;
  address: string;
  lat: number;
  lng: number;
}

export const DEMO_CUSTOMERS: readonly DemoCustomer[] = [
  {
    name: 'Sunrise Bakery',
    phone: '+359 42 600 101',
    address: 'bul. Tsar Simeon Veliki 112, Stara Zagora',
    lat: 42.424626,
    lng: 25.6305583,
  },
  {
    name: 'Hotel Vereya Garden',
    phone: '+359 42 600 102',
    address: 'ul. General Gurko 54, Stara Zagora',
    lat: 42.4226624,
    lng: 25.6259066,
  },
  {
    name: 'Lipa Dental Clinic',
    phone: '+359 42 600 103',
    address: 'bul. Ruski 31, Stara Zagora',
    lat: 42.4301638,
    lng: 25.6263862,
  },
  {
    name: 'Ivelina Georgieva',
    phone: '+359 88 600 104',
    address: 'ul. Hristo Botev 87, Stara Zagora',
    lat: 42.4174972,
    lng: 25.6130463,
  },
  {
    name: 'Corner Pharmacy 24',
    phone: '+359 42 600 105',
    address: 'bul. Mitropolit Metodi Kusev 18, Stara Zagora',
    lat: 42.4258488,
    lng: 25.6259822,
  },
  {
    name: 'Ayazmo Fitness',
    phone: '+359 42 600 106',
    address: 'ul. Sv. Knyaz Boris 72, Stara Zagora',
    lat: 42.4243485,
    lng: 25.6205904,
  },
  {
    name: 'Dimitar Kostov',
    phone: '+359 87 600 107',
    address: 'bul. Slavyanski 45, Stara Zagora',
    lat: 42.4186492,
    lng: 25.6241308,
  },
  {
    name: 'Green Valley Kindergarten',
    phone: '+359 42 600 108',
    address: 'ul. Kolyo Ganchev 23, Stara Zagora',
    lat: 42.4209432,
    lng: 25.6342875,
  },
  {
    name: 'Orbit Print Shop',
    phone: '+359 42 600 109',
    address: 'bul. Patriarh Evtimiy 9, Stara Zagora',
    lat: 42.4249807,
    lng: 25.6348358,
  },
  {
    name: 'Radostina Mihaylova',
    phone: '+359 89 600 110',
    address: 'ul. Hadzhi Dimitar 140, Stara Zagora',
    lat: 42.4271033,
    lng: 25.6238705,
  },
  {
    name: 'Riverside Offices',
    phone: '+359 42 600 111',
    address: 'bul. Nikola Petkov 4, Stara Zagora',
    lat: 42.4295938,
    lng: 25.6641718,
  },
  {
    name: 'Old Town Cafe',
    phone: '+359 42 600 112',
    address: 'ul. Tsar Ivan Shishman 33, Stara Zagora',
    lat: 42.4248469,
    lng: 25.6297305,
  },
];

/** Which day the job is on, relative to the day the seed runs. */
export type DemoDay = -1 | 0 | 1;

export interface DemoJob {
  customer: number; // index into DEMO_CUSTOMERS
  title: string;
  description: string;
  day: DemoDay;
  /** Start of the time window, local time; the window is two hours long. */
  hour: number;
  priority: JobPriority;
  status: JobStatus;
  /** Index into DEMO_TECHNICIANS, for every status but new (and cancelled before assignment). */
  technician: number | null;
  /** Done jobs: the work done, as written in the report. */
  notes?: string;
}

export const DEMO_JOBS: readonly DemoJob[] = [
  {
    customer: 0,
    title: 'Air conditioner not cooling',
    description: 'Indoor unit runs, no cold air. Check refrigerant and filters.',
    day: 0,
    hour: 8,
    priority: 'high',
    status: 'done',
    notes:
      'Cleaned the filters and refilled the refrigerant. Cooling back to normal, tested for 20 minutes.',
    technician: 0,
  },
  {
    customer: 1,
    title: 'Boiler annual service',
    description: 'Yearly service of the gas boiler in the basement.',
    day: 0,
    hour: 9,
    priority: 'normal',
    status: 'in_progress',
    technician: 1,
  },
  {
    customer: 2,
    title: 'Internet down at reception',
    description: 'Router shows no WAN light since this morning.',
    day: 0,
    hour: 10,
    priority: 'urgent',
    status: 'en_route',
    technician: 2,
  },
  {
    customer: 3,
    title: 'Install split AC unit',
    description: '12000 BTU unit, bedroom, second floor. Customer has bought the unit.',
    day: 0,
    hour: 11,
    priority: 'normal',
    status: 'assigned',
    technician: 0,
  },
  {
    customer: 4,
    title: 'Fridge display flickering',
    description: 'Medicine fridge, temperature display flickers. Keep the fridge running.',
    day: 0,
    hour: 12,
    priority: 'high',
    status: 'assigned',
    technician: 1,
  },
  {
    customer: 5,
    title: 'Ventilation noise in gym hall',
    description: 'Loud rattle from the ceiling ventilation during evening hours.',
    day: 0,
    hour: 13,
    priority: 'normal',
    status: 'assigned',
    technician: 2,
  },
  {
    customer: 6,
    title: 'Router setup for new flat',
    description: 'New fibre line. Set up router and Wi-Fi in two rooms.',
    day: 0,
    hour: 14,
    priority: 'low',
    status: 'new',
    technician: null,
  },
  {
    customer: 7,
    title: 'Heating radiator leak',
    description: 'Small leak at the valve of a radiator in the playroom.',
    day: 0,
    hour: 15,
    priority: 'urgent',
    status: 'new',
    technician: null,
  },
  {
    customer: 8,
    title: 'Printer network share',
    description: 'Two office PCs cannot see the shared printer.',
    day: 0,
    hour: 16,
    priority: 'low',
    status: 'new',
    technician: null,
  },
  {
    customer: 9,
    title: 'Washing machine not draining',
    description: 'Error E21, water stays in the drum.',
    day: 0,
    hour: 16,
    priority: 'normal',
    status: 'cancelled',
    technician: null,
  },
  {
    customer: 10,
    title: 'AC filters and cleaning',
    description: 'Six indoor units, quarterly cleaning.',
    day: -1,
    hour: 9,
    priority: 'normal',
    status: 'done',
    notes: 'Cleaned the filters and coils of all six indoor units. Drain lines clear.',
    technician: 2,
  },
  {
    customer: 11,
    title: 'Coffee machine water line',
    description: 'Install a water line for the espresso machine.',
    day: -1,
    hour: 14,
    priority: 'normal',
    status: 'done',
    notes: 'Fitted a water line with a shut-off valve and a filter. No leaks under pressure.',
    technician: 0,
  },
  {
    customer: 3,
    title: 'Check AC after installation',
    description: 'Follow-up visit one day after the installation.',
    day: 1,
    hour: 10,
    priority: 'low',
    status: 'new',
    technician: null,
  },
  {
    customer: 1,
    title: 'Kitchen exhaust hood repair',
    description: 'Hood fan stops after a few minutes.',
    day: 1,
    hour: 11,
    priority: 'normal',
    status: 'assigned',
    technician: 1,
  },
  {
    customer: 10,
    title: 'Server room AC trips its breaker',
    description: 'The server room unit switches off around noon on warm days.',
    day: 0,
    hour: 9,
    priority: 'high',
    status: 'in_progress',
    technician: 3,
  },
  {
    customer: 11,
    title: 'Display fridge not cooling',
    description: 'The cake display fridge holds 12 °C instead of 4 °C.',
    day: 0,
    hour: 14,
    priority: 'normal',
    status: 'assigned',
    technician: 3,
  },
];
