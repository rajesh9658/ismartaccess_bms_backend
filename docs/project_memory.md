# Project Memory: iSmartAccess BMS Backend

## Overview
This is a Node.js based backend application for a Building Management System (BMS). The system handles real-time telemetry, device management, users, sites, areas, building data, and alarms/deviations.

### Core Tech Stack
- **Language**: TypeScript (Node.js)
- **Framework**: Express.js
- **Primary Database**: PostgreSQL via Prisma ORM
- **Secondary Database**: MongoDB (Mongoose) for high-volume device events and raw telemetry.
- **Messaging/Queue**: RabbitMQ (amqplib)
- **Caching/Realtime**: Redis (ioredis), Socket.io
- **Validation**: Zod
- **Scheduling**: Node-cron

## Project Structure (High Level)
- `/src`: Application source code (TypeScript).
- `/prisma`: Prisma schema and seeds for PostgreSQL.
- `/docs`: Swagger/OpenAPI documentation.
- `/dist`: Compiled JavaScript output.
- `.github`: GitHub Actions workflows (CI/CD).
- `Dockerfile`, `docker-compose.yml`: Containerization and deployment.
- `.env`, `.env.example`, `.env.production`: Environment variables configuration.
- `package.json`: Project dependencies and scripts.

## Source Details (`/src`)

The source code follows a modular architectural pattern.

### Key Directories
- **`/src/modules`**: Contains business logic categorized by domains.
  - **`aqi-deviation`**: AQI alarms and deviations. Includes: `aqi-deviation.controller.ts`, `aqi-deviation.dto.ts`, `aqi-deviation.routes.ts`, `aqi-deviation.service.ts`.
  - **`area`**: Area management. Includes: `area.controller.ts`, `area.dto.ts`, `area.repository.ts`, `area.routes.ts`, `area.service.ts`.
  - **`building`**: Building management. Includes: `building.controller.ts`, `building.dto.ts`, `building.repository.ts`, `building.routes.ts`, `building.service.ts`.
  - **`command`**: Device command execution. Includes: `command.controller.ts`, `command.dto.ts`, `command.repository.ts`, `command.routes.ts`, `command.service.ts`.
  - **`device`**: Device management. Includes: `device-template.controller.ts`, `device.controller.ts`, `device.dto.ts`, `device.repository.ts`, `device.routes.ts`, `device.service.ts`.
  - **`device role`**: Device rules and payload parsing. Includes: `device-role.dto.ts`, `device_rule.controller.ts`, `device_rule.routes.ts`, `device_rule.service.ts`, `sochiot-payload.builder.ts`.
  - **`dg`**: Diesel Generator management. Includes: `dg.controller.ts`, `dg.dto.ts`, `dg.repository.ts`, `dg.routes.ts`, `dg.service.ts`.
  - **`energy-group`**: Energy grouping and monitoring. Includes: `energy-group.controller.ts`, `energy-group.dto.ts`, `energy-group.repository.ts`, `energy-group.routes.ts`, `energy-group.service.ts`.
  - **`profile`**: User profiles. Includes: `profile.controller.ts`, `profile.dto.ts`, `profile.repository.ts`, `profile.routes.ts`, `profile.service.ts`.
  - **`raw-telemetry`**: Raw telemetry ingestion. Includes: `raw-telemetry.controller.ts`, `raw-telemetry.dto.ts`, `raw-telemetry.repository.ts`, `raw-telemetry.routes.ts`, `raw-telemetry.service.ts`.
  - **`rbac`**: Relational Role-Based Access Control, permission resolver, entitlement filtering, and role CRUD. Includes: `permissions.registry.ts`, `permission-resolver.ts`, `entitlement.service.ts`, `feature-role-converter.ts`, `role.controller.ts`, `role.dto.ts`, `role.routes.ts`, `role.service.ts`, `rbac.seed.ts`.
  - **`report`**: Automated report generation and PDF building. Includes: `pdf.generator.ts`, `report.controller.ts`, `report.dto.ts`, `report.repository.ts`, `report.routes.ts`, `report.service.ts`.
  - **`reports`**: Report API endpoints. Includes: `reports.controller.ts`, `reports.routes.ts`.
  - **`site`**: Site management. Includes: `site.controller.ts`, `site.dto.ts`, `site.repository.ts`, `site.routes.ts`, `site.service.ts`.
  - **`telemetry`**: Processed telemetry and aggregation. Includes: `telemetry.controller.ts`, `telemetry.dto.ts`, `telemetry.repository.ts`, `telemetry.routes.ts`, `telemetry.service.ts`.
  - **`ticket`**: Ticketing system for maintenance/issues. Includes: `ticket.controller.ts`, `ticket.dto.ts`, `ticket.repository.ts`, `ticket.routes.ts`, `ticket.service.ts`.
  - **`user`**: User management, roles, and profiles with last-admin protection and automatic feature-to-role conversion. Includes: `user.controller.ts`, `user.dto.ts`, `user.repository.ts`, `user.routes.ts`, `user.service.ts`.

- **`/src/common`**: Reusable utilities, middleware (auth, error handling), custom errors, and types.
- **`/src/config`**: Configuration loaders for environment, mongo, prisma, rabbitmq, redis.
- **`/src/calculators`**: Domain-specific calculation engines (dg, energy-meter, pump, tank, temperature-humidity).
- **`/src/consumer`**: RabbitMQ consumers and event processors.
- **`/src/gateway`**: Socket.io gateways for real-time bidirectional communication.
- **`/src/scheduler`**: Cron jobs (e.g., `telemetryRollup.ts`, `raw-telemetry-scheduler.ts`).
- **`/src/services`**: Shared cross-module services (aggregation, mongo-query, reports).
- **`/src/workers`**: Background workers (telemetry aggregation).
- **`/src/mongo`**: Mongoose models (e.g., `deviceEvent.model.ts`).
- **`/src/factories`**: Factory pattern implementations (e.g., `report-calculator.factory.ts`).

## Main Entry Points
- `src/index.ts`: Application bootstrap.
- `src/app.ts`: Express application setup, middleware, and route registration.

## Notable Files
- `package.json`: Defines build scripts (`db:generate`, `db:migrate`, `build`, `dev`).
- `docker-compose.yml`: Defines related services (Postgres, Redis, RabbitMQ, Mongo) for local development or deployment.
- `prisma/schema.prisma`: The primary relational database schema.

---
*Generated automatically based on project structure.*
