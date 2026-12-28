# Node 22: the version CI builds with (.github/workflows, node-version "22");
# Node 20 reached end of life in April 2026 (MEH-4270).
FROM node:22-alpine

# MEH-4440: lib/generated/ is not committed; the prebuild step of
# `npm run build` makes it from
# ../backend/openapi.json. The build context is frontend/, which has no spec,
# so docker-compose passes backend/ as a second context named `spec`
# (additional_contexts) and it is copied to /backend, which is ../backend
# from WORKDIR /app (MEH-4270).

# Next.js bakes the rewrites() destination into .next/routes-manifest.json
# at build time, so BACKEND_URL must be defined BEFORE `npm run build`
# runs. docker-compose passes this via build.args.
ARG BACKEND_URL=http://backend:8000
ENV BACKEND_URL=$BACKEND_URL
# MEH-1754 made NEXT_PUBLIC_API_URL required at build time (no fallback), so
# the build needs it too; the browser still calls /api through the rewrite,
# and server rendering calls the backend container directly (MEH-4270).
ARG NEXT_PUBLIC_API_URL=http://backend:8000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

WORKDIR /app
COPY --from=spec openapi.json /backend/openapi.json
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

EXPOSE 3000
CMD ["npm", "start"]
