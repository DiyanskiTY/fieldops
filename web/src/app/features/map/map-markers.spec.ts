import { STATUS_COLORS } from '../../shared/job-labels';
import { jobSummary, technician } from '../../testing/fixtures';
import { initials, jobPin, technicianMarker } from './map-markers';

describe('jobPin', () => {
  it('sits where the work is and takes the colour of the status', () => {
    expect(jobPin(jobSummary({ id: 5, status: 'en_route' }))).toEqual({
      id: 5,
      lat: 42.4246,
      lng: 25.6306,
      status: 'en_route',
      color: STATUS_COLORS.en_route,
      label: 'Boiler annual service · Hotel Vereya',
    });
  });

  it("sits at the job's own address when it has one, not at the customer", () => {
    const elsewhere = jobSummary({
      site: {
        address: 'Field by the lake',
        lat: 42.5,
        lng: 25.5,
        locatedBy: 'map',
        atCustomerAddress: false,
      },
    });
    expect(jobPin(elsewhere)).toMatchObject({ lat: 42.5, lng: 25.5 });
  });

  it('gives every status its own colour', () => {
    const colours = new Set(Object.values(STATUS_COLORS));
    expect(colours.size).toBe(Object.keys(STATUS_COLORS).length);
  });
});

describe('technicianMarker', () => {
  const now = new Date('2026-03-10T08:10:00.000Z');
  const onShift = (at: string) =>
    technician({ onShift: true, position: { lat: 42.43, lng: 25.64, accuracy: 8, at } });

  it('marks a technician on shift at their last position', () => {
    expect(technicianMarker(onShift('2026-03-10T08:09:30.000Z'), now)).toEqual({
      id: 2,
      lat: 42.43,
      lng: 25.64,
      initials: 'GI',
      name: 'Georgi Ivanov',
      stale: false,
      minutesAgo: 0,
    });
  });

  it('fades a position older than two minutes', () => {
    expect(technicianMarker(onShift('2026-03-10T08:07:00.000Z'), now)).toMatchObject({
      stale: true,
      minutesAgo: 3,
    });
  });

  it('draws nothing for a position over ten minutes old, as the API', () => {
    expect(technicianMarker(onShift('2026-03-10T07:59:00.000Z'), now)).toBeNull();
  });

  it('draws nothing for a technician off shift or without a position', () => {
    expect(technicianMarker(technician({ onShift: false }), now)).toBeNull();
    expect(technicianMarker(technician({ onShift: true, position: null }), now)).toBeNull();
  });
});

describe('initials', () => {
  it.each([
    ['Georgi Ivanov', 'GI'],
    ['Stefan', 'S'],
    ['  maria  de la cruz ', 'MC'],
    ['Николай Димитров', 'НД'],
  ])('%j → %s', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});
