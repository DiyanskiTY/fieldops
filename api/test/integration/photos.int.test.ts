import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JobDetailDto } from '../../src/modules/jobs/jobs.js';
import { cameraPhoto } from '../support/images.js';
import { expectDocumented } from '../support/openapi.js';
import {
  closeApiFixture,
  DISPATCHER_EMAIL,
  inProgressJob,
  jobByTitle,
  signIn,
  startApiFixture,
  TECH_EMAILS,
  type ApiFixture,
  type SignedIn,
} from './api-fixture.js';

let fx: ApiFixture;
let dispatcher: SignedIn;
let tech: SignedIn;
let otherTech: SignedIn;
let photo: Buffer;

beforeAll(async () => {
  fx = await startApiFixture();
  dispatcher = await signIn(fx.app, DISPATCHER_EMAIL);
  tech = await signIn(fx.app, TECH_EMAILS[0]);
  otherTech = await signIn(fx.app, TECH_EMAILS[1]);
  photo = await cameraPhoto(3000, 2000);
});
afterAll(async () => {
  await closeApiFixture(fx);
});

function upload(
  who: SignedIn,
  jobId: number,
  clientId: string = randomUUID(),
  file: Buffer | null = photo,
) {
  const req = request(fx.app)
    .post(`/api/jobs/${jobId}/photos`)
    .set(who.auth)
    .field('clientId', clientId)
    .field('takenAt', '2026-03-10T09:30:00Z');
  return file
    ? req.attach('photo', file, { filename: 'IMG_0001.jpg', contentType: 'image/jpeg' })
    : req;
}

const photoFiles = async (jobId: number) =>
  readdir(path.join(fx.uploadDir, 'photos', String(jobId))).catch(() => []);

describe('POST /api/jobs/{id}/photos', () => {
  it('stores a photo of a job in progress, resized, and lists it on the job', async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    const res = await upload(tech, id);
    expect(res.status).toBe(201);
    expectDocumented(res, 'post', '/jobs/{id}/photos');
    expect(res.body).toMatchObject({ takenAt: '2026-03-10T09:30:00.000Z' });

    const image = await request(fx.app).get(res.body.url as string);
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toBe('image/jpeg');
    const meta = await sharp(image.body as Buffer).metadata();
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(1600);
    expect(meta.exif).toBeUndefined();

    const job = await request(fx.app).get(`/api/jobs/${id}`).set(dispatcher.auth);
    expect((job.body as JobDetailDto).photos).toEqual([res.body]);
  });

  it('stores a photo sent twice with the same clientId once', async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    const clientId = randomUUID();
    const first = await upload(tech, id, clientId);
    const again = await upload(tech, id, clientId);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expectDocumented(again, 'post', '/jobs/{id}/photos');
    expect(again.body.id).toBe(first.body.id);
    expect(await photoFiles(id)).toHaveLength(1);
  });

  it('refuses a clientId already used on another job', async () => {
    const a = await inProgressJob(fx, dispatcher, tech);
    const b = await inProgressJob(fx, dispatcher, tech);
    const clientId = randomUUID();
    expect((await upload(tech, a.id, clientId)).status).toBe(201);
    const res = await upload(tech, b.id, clientId);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(await photoFiles(b.id)).toHaveLength(0);
  });

  it('takes photos only while the job is in progress', async () => {
    const { id } = await jobByTitle(fx.db, 'Install split AC unit'); // assigned to tech1, not started
    const res = await upload(tech, id);
    expect(res.status).toBe(409);
    expectDocumented(res, 'post', '/jobs/{id}/photos');
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
  });

  it("hides another technician's job and refuses dispatchers", async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    expect((await upload(otherTech, id)).status).toBe(404);
    expect((await upload(dispatcher, id)).status).toBe(403);
    expect(await photoFiles(id)).toHaveLength(0);
  });

  it.each([
    ['a file that is not an image', Buffer.from('not an image'), 'photo'],
    ['no file', null, 'photo'],
  ])('rejects %s', async (_case, file, field) => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    const res = await upload(tech, id, randomUUID(), file);
    expect(res.status).toBe(400);
    expectDocumented(res, 'post', '/jobs/{id}/photos');
    expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
  });

  it('rejects a bad clientId, and a photo over 10 MB', async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    const badId = await upload(tech, id, 'x');
    expect(badId.status).toBe(400);
    expect(badId.body.error.details[0].field).toBe('clientId');

    const huge = await upload(tech, id, randomUUID(), Buffer.alloc(10 * 1024 * 1024 + 1));
    expect(huge.status).toBe(413);
    expectDocumented(huge, 'post', '/jobs/{id}/photos');
  });

  it('asks for multipart/form-data', async () => {
    const { id } = await inProgressJob(fx, dispatcher, tech);
    const res = await request(fx.app)
      .post(`/api/jobs/${id}/photos`)
      .set(tech.auth)
      .send({ clientId: randomUUID() });
    expect(res.status).toBe(415);
    expectDocumented(res, 'post', '/jobs/{id}/photos');
  });
});
