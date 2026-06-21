# ──────────────────────────────────────────────
# Stage 1: Build
# ──────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

# Copy dependency manifests first (better layer caching)
COPY package.json package-lock.json ./

# Install ALL dependencies (including devDeps for tsc & prisma)
RUN npm ci

# Copy Prisma schema & config, then generate the client
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npx prisma generate

# Copy source code and compile TypeScript
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ──────────────────────────────────────────────
# Stage 2: Production
# ──────────────────────────────────────────────
FROM node:22-alpine AS production

WORKDIR /app

# Copy dependency manifests and install production-only deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# tsx is needed at runtime for Prisma ESM/CJS interop
RUN npm install tsx

# Copy Prisma assets & regenerate client for the production image
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npx prisma generate

# Copy compiled JS from builder
COPY --from=builder /app/dist ./dist

# Create directory for reports (used by pdfkit/xlsx exports)
RUN mkdir -p ./reports

# Expose the application port
EXPOSE 3001

# Run migrations, then start the server using tsx for ESM compatibility
CMD ["sh", "-c", "npx prisma migrate deploy && node --import tsx dist/index.js"]
