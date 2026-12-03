import { describe, expect, it } from 'vitest';
import { createFileLinks } from '../../src/modules/files/file-links.js';
import type { FileRef } from '../../src/modules/files/file-store.js';

const PHOTO: FileRef = {
  kind: 'photos',
  jobId: 12,
  name: '0b6a1c1e-2f6d-4a57-9d35-0a8a3f1f4c11.jpg',
};

function linksAt(iso: string, secret = 'test-secret', ttlSeconds = 3600) {
  let now = new Date(iso).getTime();
  const links = createFileLinks({ secret, ttlSeconds, now: () => new Date(now) });
  return { links, advance: (ms: number) => (now += ms) };
}

/** The exp and sig of a link. */
function partsOf(url: string) {
  const parsed = new URL(url, 'http://api.test');
  return {
    path: parsed.pathname,
    exp: parsed.searchParams.get('exp') ?? '',
    sig: parsed.searchParams.get('sig') ?? '',
  };
}

describe('file links', () => {
  it('point at the file under /api/files with an expiry and a signature', () => {
    const { links } = linksAt('2026-12-03T08:00:00Z');
    const { path, exp, sig } = partsOf(links.urlFor(PHOTO));
    expect(path).toBe(`/api/files/photos/12/${PHOTO.name}`);
    expect(Number(exp)).toBeGreaterThanOrEqual(new Date('2026-12-03T09:00:00Z').getTime() / 1000);
    expect(sig).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('verify a link they made, until it expires', () => {
    const { links, advance } = linksAt('2026-12-03T08:00:00Z');
    const { exp, sig } = partsOf(links.urlFor(PHOTO));
    expect(links.verify(PHOTO, exp, sig)).toBe(true);
    advance(Number(exp) * 1000 - new Date('2026-12-03T08:00:00Z').getTime());
    expect(links.verify(PHOTO, exp, sig)).toBe(true);
    advance(1000);
    expect(links.verify(PHOTO, exp, sig)).toBe(false);
  });

  it('refuse a signature used for another file, a changed expiry and a forged signature', () => {
    const { links } = linksAt('2026-12-03T08:00:00Z');
    const { exp, sig } = partsOf(links.urlFor(PHOTO));
    expect(links.verify({ ...PHOTO, jobId: 13 }, exp, sig)).toBe(false);
    expect(links.verify({ ...PHOTO, kind: 'reports' }, exp, sig)).toBe(false);
    expect(links.verify(PHOTO, String(Number(exp) + 3600), sig)).toBe(false);
    expect(links.verify(PHOTO, exp, `${sig.slice(0, -1)}A`)).toBe(false);
  });

  it.each([
    [undefined, undefined],
    ['abc', 'x'],
    [['1', '2'], 'x'],
    ['1e12', 'x'],
  ])('refuse malformed parameters exp=%j sig=%j', (exp, sig) => {
    const { links } = linksAt('2026-12-03T08:00:00Z');
    expect(links.verify(PHOTO, exp, sig)).toBe(false);
  });

  it('refuse a link signed with another secret', () => {
    const { links } = linksAt('2026-12-03T08:00:00Z', 'one-secret');
    const { links: other } = linksAt('2026-12-03T08:00:00Z', 'another-secret');
    const { exp, sig } = partsOf(other.urlFor(PHOTO));
    expect(links.verify(PHOTO, exp, sig)).toBe(false);
  });

  it('give the same link for a while, so browsers can cache the images', () => {
    // Off a 10-minute boundary: at the boundary itself the next second already starts a new window.
    const { links, advance } = linksAt('2026-12-03T08:00:30Z');
    const first = links.urlFor(PHOTO);
    advance(60_000);
    expect(links.urlFor(PHOTO)).toBe(first);
  });
});
