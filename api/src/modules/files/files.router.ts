import { Router } from 'express';
import { forbidden, notFound } from '../../lib/http-error.js';
import type { FileLinks } from './file-links.js';
import { CONTENT_TYPES, fileRefOf, type FileStore } from './file-store.js';

/**
 * GET /files/{kind}/{jobId}/{name}?exp&sig: public, because <img> tags send no token; the
 * signed link is the permission. Mounted before requireAuth.
 */
export function createFilesRouter({
  store,
  links,
}: {
  store: FileStore;
  links: FileLinks;
}): Router {
  const router = Router();

  router.get('/files/:kind/:jobId/:name', (req, res, next) => {
    const file = fileRefOf(req.params.kind, req.params.jobId, req.params.name);
    if (!file) throw notFound(`No file at ${req.path}`);
    const { exp, sig } = req.query;
    if (!links.verify(file, exp, sig)) throw forbidden('This link is not valid or has expired');

    const extension = file.name.split('.').pop() ?? '';
    const secondsLeft = Math.max(0, Number(exp) - Math.floor(Date.now() / 1000));
    res.set({
      'Content-Type': CONTENT_TYPES[extension] ?? 'application/octet-stream',
      'Cache-Control': `private, max-age=${secondsLeft}`,
      // The dashboard may be served from another origin (in development it is).
      'Cross-Origin-Resource-Policy': 'cross-origin',
      ...(extension === 'pdf'
        ? { 'Content-Disposition': `inline; filename="job-${file.jobId}-report.pdf"` }
        : {}),
    });
    res.sendFile(store.pathOf(file), (error?: Error & { code?: string }) => {
      if (!error) return;
      next(error.code === 'ENOENT' ? notFound('The file no longer exists') : error);
    });
  });

  return router;
}
