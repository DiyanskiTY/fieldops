import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGeocoder,
  createNominatimGeocoder,
  GeocoderUnavailableError,
  noGeocoder,
  type Viewbox,
} from '../../src/modules/customers/geocoder.js';

const BASE = 'https://nominatim.example';

const nominatim = (fetchFn: typeof fetch, viewbox: Viewbox | null = null) =>
  createNominatimGeocoder({ baseUrl: BASE, viewbox }, fetchFn);

/** A fetch that answers every call with the body (or throws), recording the requests. */
function fakeFetch(answer: () => Response | Promise<Response>) {
  const requests: { url: URL; init: RequestInit | undefined }[] = [];
  const fetchFn = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: new URL(input instanceof Request ? input.url : input), init });
    return Promise.resolve().then(answer);
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, requests };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.useRealTimers();
});

describe('Nominatim geocoder', () => {
  it('asks for one result in Bulgaria and reads its coordinates', async () => {
    const { fetchFn, requests } = fakeFetch(() => json([{ lat: '42.4257', lon: '25.6345' }]));
    const geocoder = nominatim(fetchFn);
    expect(await geocoder.locate('bul. Ruski 31, Stara Zagora')).toEqual({
      lat: 42.4257,
      lng: 25.6345,
    });

    const [{ url, init }] = requests as [(typeof requests)[number]];
    expect(url.origin + url.pathname).toBe(`${BASE}/search`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: 'Ruski 31, Stara Zagora',
      format: 'jsonv2',
      limit: '1',
      countrycodes: 'bg',
    });
    // Nominatim's usage policy asks for an identifying User-Agent.
    expect(new Headers(init?.headers).get('user-agent')).toMatch(
      /^FieldOps\/\S+ \(\+https:\/\/palovtech\.com\)$/,
    );
  });

  // OpenStreetMap names streets without their type, and Nominatim finds nothing for "ul. X 54".
  it.each([
    ['ul. General Gurko 54, Stara Zagora', 'General Gurko 54, Stara Zagora'],
    ['ул. Генерал Гурко 54, Стара Загора', 'Генерал Гурко 54, Стара Загора'],
    ['улица Христо Ботев 87, Стара Загора', 'Христо Ботев 87, Стара Загора'],
    ['bul. Ruski 31, Stara Zagora', 'Ruski 31, Stara Zagora'],
    ['бул. Руски 31, Стара Загора', 'Руски 31, Стара Загора'],
    ['Stara Zagora, ul. Kolyo Ganchev 23', 'Stara Zagora, Kolyo Ganchev 23'],
    ['ж.к. Казански 12, Стара Загора', 'ж.к. Казански 12, Стара Загора'],
    ['Ulitsa 5, Sofia', 'Ulitsa 5, Sofia'],
  ])('searches for %j as %j', async (address, searched) => {
    const { fetchFn, requests } = fakeFetch(() => json([]));
    await nominatim(fetchFn).locate(address);
    expect(requests[0]?.url.searchParams.get('q')).toBe(searched);
  });

  it('keeps the search inside the service area when one is set', async () => {
    const { fetchFn, requests } = fakeFetch(() => json([]));
    const area: Viewbox = { west: 25.55, south: 42.38, east: 25.72, north: 42.46 };
    await nominatim(fetchFn, area).locate('Tsar Simeon Veliki 112, Stara Zagora');
    const params = requests[0]?.url.searchParams;
    expect(params?.get('viewbox')).toBe('25.55,42.46,25.72,42.38');
    expect(params?.get('bounded')).toBe('1');
  });

  it('resolves null when nothing is found', async () => {
    const { fetchFn } = fakeFetch(() => json([]));
    expect(await nominatim(fetchFn).locate('Nowhere 0')).toBeNull();
  });

  it('resolves null for a result without usable coordinates', async () => {
    const { fetchFn } = fakeFetch(() => json([{ lat: 'x', lon: '25' }]));
    expect(await nominatim(fetchFn).locate('Odd')).toBeNull();
  });

  it.each([
    ['an error status', () => json({ error: 'busy' }, 503)],
    ['a network failure', () => Promise.reject(new TypeError('fetch failed'))],
    ['a body that is not JSON', () => new Response('<html>', { status: 200 })],
  ])('rejects with GeocoderUnavailableError on %s', async (_case, answer) => {
    const { fetchFn } = fakeFetch(answer);
    await expect(nominatim(fetchFn).locate('x')).rejects.toBeInstanceOf(GeocoderUnavailableError);
  });

  it('spaces requests at least a second apart, and a failure does not stop the next one', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const { fetchFn } = fakeFetch(() =>
      ++calls === 1 ? json({}, 500) : json([{ lat: '1', lon: '2' }]),
    );
    const geocoder = nominatim(fetchFn);

    const first = geocoder.locate('a').catch((error: unknown) => error);
    const second = geocoder.locate('b');
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toBe(2);

    expect(await first).toBeInstanceOf(GeocoderUnavailableError);
    expect(await second).toEqual({ lat: 1, lng: 2 });
  });
});

describe('createGeocoder', () => {
  it('turns lookups off with GEOCODER=off', async () => {
    const geocoder = createGeocoder({ kind: 'off', nominatimUrl: BASE, viewbox: null });
    expect(geocoder).toBe(noGeocoder);
    expect(await geocoder.locate('anything')).toBeNull();
  });
});
