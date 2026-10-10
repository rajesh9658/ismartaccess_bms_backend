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
RUN npx prisma generate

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

# Copy Prisma schema (needed for migrate deploy at startup)
COPY prisma ./prisma
COPY prisma.config.ts ./

# Copy the fully-built dist (includes compiled JS + generated prisma client)
COPY --from=builder /app/dist ./dist

# Create directory for reports (used by pdfkit/xlsx exports)
RUN mkdir -p ./reports

# Expose the application port
EXPOSE 3001

# Apply pending database migrations on startup, then start the server
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
