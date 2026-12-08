# syntax=docker/dockerfile:1

# ---- Build: compile TypeScript to dist/ ----
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- Runtime: production dependencies and compiled code only ----
FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NODE_OPTIONS=--enable-source-maps

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
# The simulated technicians' roads (the API reads it from its root folder).
COPY simulator-routes.json ./

# Photos, signatures and report PDFs (mounted as a volume by docker compose).
RUN mkdir -p /app/uploads && chown node:node /app/uploads

USER node
EXPOSE 3200

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${API_PORT:-3200}/api/health" || exit 1

CMD ["node", "dist/server.js"]
