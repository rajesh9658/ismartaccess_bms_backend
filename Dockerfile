# ──────────────────────────────────────────────
# Stage 1: Build
# ──────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

# Copy dependency manifests first (better layer caching)
COPY package.json package-lock.json ./

# Install ALL dependencies (including devDeps for tsc & prisma)
RUN npm ci --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

# Copy Prisma schema & config, then generate the client
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build" npx prisma generate

# Copy source code and compile TypeScript
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# prisma-client-js generates plain .js files into src/generated/prisma.
# tsc does NOT copy .js source files to dist, so we must do it manually.
RUN cp -r ./src/generated/prisma ./dist/generated/prisma

# ──────────────────────────────────────────────
# Stage 2: Production
# ──────────────────────────────────────────────
FROM node:22-alpine AS production

WORKDIR /app

# Copy dependency manifests and install production-only deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

# Copy Prisma schema & config (used by the explicit one-shot migration step)
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node prisma.config.ts ./

# Copy the fully-built dist (includes compiled JS + generated prisma client)
COPY --chown=node:node --from=builder /app/dist ./dist

# Drop root privileges for runtime
RUN chown -R node:node /app
USER node

# Expose the application port
EXPOSE 3001

# Container liveness probe (readiness is checked on /ready during promotion)
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

# Start the server directly so Node receives SIGTERM without running migrations on every replica startup
CMD ["node", "dist/index.js"]
