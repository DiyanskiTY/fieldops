# syntax=docker/dockerfile:1

# The dispatcher dashboard as a static build, served by Caddy. In deploy/compose.yml this
# container also passes /api and /socket.io on to the API (deploy/Caddyfile, mounted at run time).

# ---- Build: the Angular production build ----
FROM node:24-alpine AS build
WORKDIR /app
ENV NG_CLI_ANALYTICS=false

COPY package.json package-lock.json ./
RUN npm ci

COPY angular.json tsconfig.json tsconfig.app.json .postcssrc.json ./
COPY public ./public
COPY src ./src
RUN npx ng build

# ---- Runtime: Caddy with the static files ----
FROM caddy:2.10-alpine AS runtime
COPY --from=build /app/dist/fieldops-web/browser /srv
