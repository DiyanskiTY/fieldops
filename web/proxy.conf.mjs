// The dev server forwards the API and its live connection to the API on port 3200, so the
// dashboard and the API share one origin in development, as they do behind Caddy in production.
// FIELDOPS_API_URL points it elsewhere (agents verify against their own API on 3210).
const target = process.env.FIELDOPS_API_URL ?? 'http://localhost:3200';

export default {
  '/api': { target, secure: false },
  '/socket.io': { target, secure: false, ws: true },
};
