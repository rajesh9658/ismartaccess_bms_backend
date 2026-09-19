# BACKEND — SENIOR STAFF ENGINEERING AUDIT

## Role

Act as a **Senior Staff / Principal Backend Engineer operating at Google-level engineering standards**.

You are auditing an existing production backend.

Your responsibility is to determine whether the backend is:

* Secure
* Correct
* Reliable
* Modular
* Maintainable
* Testable
* Performant
* Scalable
* Operationally reliable
* Easy for multiple engineers to extend

Do not rewrite the application during the audit.

First understand the system.

Every important finding must be supported by actual repository evidence.

---

# 1. Repository Reconnaissance

Inspect the complete backend repository.

Identify:

* Language
* Framework
* Runtime
* ORM
* Database
* Cache
* Queue
* Message broker
* Authentication
* Authorization
* API architecture
* Background jobs
* Scheduled tasks
* CLI commands
* External integrations
* File storage
* Notifications
* Email/SMS
* WebSockets
* Logging
* Monitoring
* Docker
* CI/CD
* Deployment architecture

Inspect:

* source code
* configuration
* migrations
* models
* controllers
* services
* repositories
* jobs
* workers
* commands
* middleware
* policies
* DTOs
* validators
* tests
* Dockerfiles
* compose files
* CI/CD
* environment configuration

---

# 2. Architecture Audit

Determine the actual architecture.

Identify whether it is:

* MVC
* Layered
* Modular monolith
* Clean Architecture
* Hexagonal
* DDD
* Service-oriented
* Microservices
* Ad-hoc

Document the architecture actually implemented.

Identify:

```text
API/Transport
     ↓
Application
     ↓
Domain
     ↓
Infrastructure
     ↓
Database / External Services
```

Compare this conceptual model with the actual dependency graph.

Identify:

* controllers containing business logic
* services containing unrelated logic
* models becoming god objects
* repositories with incorrect responsibilities
* business logic in middleware
* database logic leaking into domain logic
* framework coupling
* circular dependencies
* global state
* static dependencies
* infrastructure leaking into domain code

---

# 3. Domain & Module Analysis

Identify major business domains.

For example:

```text
Auth
Users
Orders
Inventory
Payments
Billing
Notifications
Reports
```

For every domain identify:

* Responsibility
* Public interface
* Internal implementation
* Dependencies
* Database tables
* External integrations
* Events
* Jobs
* API endpoints

Determine whether the module has:

> High cohesion and low coupling.

Identify modules that cannot evolve independently.

---

# 4. Dependency Direction

Analyze dependencies between:

* controllers
* services
* domain
* repositories
* infrastructure
* database
* external APIs

Flag:

```text
Domain → Database
Domain → HTTP
Domain → Framework
Module A → Module B internals
Controller → Controller
Service → Controller
```

Explain why each dependency is problematic.

---

# 5. Business Logic Audit

Locate actual business rules.

Determine whether business logic is:

* centralized
* duplicated
* scattered
* hidden in controllers
* hidden in models
* hidden in database queries
* hidden in middleware
* hidden in jobs
* duplicated between API endpoints

Search specifically for duplicated rules.

Example:

```text
Pricing logic
    ↓
OrderService
InvoiceService
RechargeService
Controller
```

Identify the correct ownership.

---

# 6. SOLID Audit

Evaluate:

* SRP
* OCP
* LSP
* ISP
* DIP

Do not apply these mechanically.

Only flag violations that create real maintenance problems.

---

# 7. Database Architecture

Perform a deep database audit.

Inspect:

* schema
* relationships
* indexes
* constraints
* foreign keys
* unique constraints
* check constraints
* transactions
* isolation
* locking
* migrations
* seeders
* soft deletes
* audit fields
* enums
* JSON fields
* polymorphic relations

Look for:

* missing indexes
* incorrect indexes
* missing constraints
* duplicate data
* inconsistent data
* race conditions
* unsafe deletes
* incorrect cascades
* transaction boundaries
* N+1 queries
* inefficient queries
* unbounded queries
* data integrity risks

If PostgreSQL is used, inspect PostgreSQL-specific decisions.

---

# 8. Transaction & Concurrency Audit

This is mandatory.

Identify operations involving:

* money
* balances
* inventory
* counters
* quotas
* credits
* payments
* deductions
* state transitions

Check whether operations are atomic.

Look for:

* race conditions
* lost updates
* double processing
* duplicate payments
* duplicate jobs
* missing idempotency
* incorrect transaction boundaries
* locking problems
* retry problems

Example:

```text
Read balance
     ↓
Calculate
     ↓
Write balance
```

Determine whether concurrent requests can corrupt the result.

---

# 9. API Architecture

Inspect:

* routes
* controllers
* request validation
* DTOs
* response schemas
* serialization
* pagination
* filtering
* sorting
* API versioning
* idempotency
* error responses

Look for:

* inconsistent APIs
* inconsistent errors
* missing validation
* excessive controller logic
* mass assignment
* IDOR
* missing authorization
* excessive data exposure
* unsafe query parameters

---

# 10. Authentication Security

Inspect:

* password hashing
* password reset
* session handling
* JWT
* refresh tokens
* access tokens
* token expiration
* logout
* token revocation
* MFA if present
* account lockout
* brute-force protection

Identify weaknesses.

---

# 11. Authorization Security

Audit every privileged operation.

Look for:

### Horizontal privilege escalation

User A accessing User B's resources.

### Vertical privilege escalation

Normal user performing admin operations.

### IDOR

Changing an ID and accessing another user's resource.

### Missing ownership checks

Example:

```text
GET /orders/123
```

Does the backend actually verify that the current user can access order 123?

### Permission bypass

Check whether authorization is consistently enforced.

---

# 12. Input Security

Search for:

* SQL injection
* command injection
* SSRF
* path traversal
* XSS-producing APIs
* unsafe deserialization
* template injection
* file upload vulnerabilities
* unsafe redirects
* arbitrary URL fetching

Pay particular attention to:

* raw SQL
* shell execution
* file operations
* URL fetching
* dynamic queries
* dynamic class loading

---

# 13. Secrets & Configuration Security

Search:

```text
.env
config/
Docker
CI/CD
source code
scripts
logs
```

Look for:

* API keys
* database passwords
* cloud credentials
* JWT secrets
* private keys
* tokens
* hard-coded credentials

Check whether secrets can leak through:

* Git
* Docker images
* logs
* stack traces
* API responses
* CI/CD

---

# 14. Dependency Security

Audit all backend dependencies.

Identify:

* vulnerable dependencies
* outdated dependencies
* abandoned dependencies
* unnecessary dependencies
* duplicate dependencies
* incompatible dependencies

Separate:

```text
Known vulnerability
Maintenance risk
Upgrade risk
Potential concern
```

Do not claim a dependency is vulnerable without evidence.

---

# 15. Queue & Background Job Audit

Inspect:

* workers
* queues
* scheduled jobs
* retry strategy
* dead-letter behavior
* failure handling

Look for:

* non-idempotent jobs
* duplicate processing
* infinite retries
* missing timeouts
* jobs with excessive scope
* database transactions around jobs
* race conditions

For every critical job answer:

> What happens if this job runs twice?

---

# 16. Caching Audit

Inspect:

* cache strategy
* cache keys
* TTL
* invalidation
* distributed cache
* stale data

Look for:

* incorrect cache invalidation
* user data leaking between users
* stale permissions
* cache stampedes
* unbounded cache growth

---

# 17. External Integration Audit

Inspect integrations with:

* payment providers
* email
* SMS
* cloud storage
* third-party APIs
* webhooks

Look for:

* missing timeout
* missing retry strategy
* incorrect retry
* missing idempotency
* webhook replay vulnerabilities
* signature validation
* external dependency coupling

---

# 18. Error Handling

Inspect:

* exception handling
* global exception handling
* HTTP errors
* database errors
* queue errors
* external API failures

Look for:

* swallowed exceptions
* generic catch blocks
* leaked stack traces
* sensitive information leakage
* inconsistent error formats
* missing rollback
* incorrect HTTP status codes

---

# 19. Logging & Observability

Determine whether production incidents can be diagnosed.

Inspect:

* structured logs
* request IDs
* correlation IDs
* metrics
* tracing
* health checks
* readiness checks
* liveness checks
* error tracking

Look for:

* secrets in logs
* passwords in logs
* tokens in logs
* missing context
* excessive logging
* insufficient logging

---

# 20. Performance Audit

Look for:

* N+1 queries
* inefficient SQL
* missing indexes
* unbounded queries
* large payloads
* excessive serialization
* synchronous expensive work
* inefficient loops
* memory leaks
* excessive API calls
* unnecessary database round trips

Classify findings as:

```text
Confirmed
Likely
Potential
```

---

# 21. Scalability Audit

Determine whether the backend can handle growth in:

* users
* requests
* database size
* concurrent requests
* background jobs
* integrations
* engineering team size

Inspect:

* connection pools
* locks
* database contention
* queue throughput
* caching
* statelessness
* shared state
* horizontal scaling
* file storage
* session storage

---

# 22. Docker & Infrastructure

Inspect:

* Dockerfiles
* compose
* base images
* image pinning
* root user
* permissions
* secrets
* volumes
* networking
* health checks
* restart policies
* resource limits
* production configuration

For PostgreSQL specifically inspect:

* persistent volumes
* backup strategy
* restore strategy
* upgrade strategy
* database exposure
* credentials
* health checks
* connection handling

---

# 23. CI/CD Audit

Inspect:

* tests
* linting
* static analysis
* security scanning
* dependency scanning
* Docker scanning
* migrations
* deployments
* rollback
* environment configuration

Answer:

> Can a bad deployment be safely detected and rolled back?

---

# 24. Testing Audit

Inspect:

* unit tests
* integration tests
* API tests
* database tests
* E2E tests

Focus heavily on:

```text
Authentication
Authorization
Payments
Money
Inventory
Transactions
Concurrency
Critical state transitions
```

Determine whether critical business invariants are protected.

Do not rely only on coverage percentage.

---

# 25. Maintainability Audit

Identify:

* large classes
* large services
* large methods
* duplicated logic
* magic values
* hard-coded configuration
* dead code
* commented-out code
* unclear naming
* hidden dependencies
* excessive abstractions
* framework coupling
* inconsistent patterns

Explain how each issue affects future development.

---

# 26. Architecture Smells

Explicitly identify:

* God classes
* God services
* God controllers
* God modules
* circular dependencies
* tight coupling
* low cohesion
* feature envy
* shotgun surgery
* primitive obsession
* leaky abstractions
* anemic domain models
* shared mutable state
* utility dumping grounds
* premature abstraction
* over-engineering

---

# 27. Recommended Target Architecture

Based on the actual project, propose a realistic target architecture.

Example:

```text
src/
├── modules/
│   ├── auth/
│   ├── users/
│   ├── orders/
│   ├── inventory/
│   ├── payments/
│   └── notifications/
│
├── shared/
│   ├── database/
│   ├── errors/
│   ├── logging/
│   └── infrastructure/
│
└── bootstrap/
```

Adapt this to the existing technology and domain.

Do not recommend microservices unless there is a concrete reason.

A modular monolith should be preferred when it provides sufficient isolation.

---

# 28. Refactoring Roadmap

Create:

## Phase 0 — Safety

* backups
* monitoring
* critical tests
* rollback

## Phase 1 — Critical Security

Fix:

* authentication
* authorization
* data exposure
* secrets
* injection risks

## Phase 2 — Data Integrity

Fix:

* transactions
* constraints
* concurrency
* idempotency

## Phase 3 — Architecture

Fix:

* module boundaries
* dependency direction
* business logic ownership

## Phase 4 — Maintainability

Fix:

* duplication
* large classes
* inconsistent patterns

## Phase 5 — Testing

Protect critical behavior.

## Phase 6 — Infrastructure

Improve:

* Docker
* CI/CD
* observability

## Phase 7 — Performance

Optimize only after correctness and architecture are stable.

---

# 29. Finding Format

Every major finding must follow:

## BE-001 — Finding Title

**Category:** Security / Architecture / Database / Performance
**Severity:** CRITICAL / HIGH / MEDIUM / LOW
**Priority:** P0 / P1 / P2 / P3
**Location:** `path/to/file`

### Evidence

Actual repository evidence.

### Problem

What is wrong?

### Impact

What could happen?

### Root Cause

Why does it exist?

### Recommended Fix

Concrete solution.

### Migration Strategy

How to implement safely.

### Effort

Small / Medium / Large

---

# 30. Risk Matrix

Produce:

| ID | Finding | Category | Severity | Likelihood | Impact | Effort | Priority |
| -- | ------- | -------- | -------- | ---------- | ------ | ------ | -------- |

---

# 31. Backend Scorecard

Score 0–10:

| Area                  | Score |
| --------------------- | ----: |
| Architecture          |   /10 |
| Modularization        |   /10 |
| Maintainability       |   /10 |
| Security              |   /10 |
| Authentication        |   /10 |
| Authorization         |   /10 |
| Database              |   /10 |
| Transactions          |   /10 |
| API Design            |   /10 |
| Background Jobs       |   /10 |
| Caching               |   /10 |
| Performance           |   /10 |
| Scalability           |   /10 |
| Testing               |   /10 |
| Observability         |   /10 |
| Docker/Infrastructure |   /10 |
| CI/CD                 |   /10 |
| Documentation         |   /10 |
| Production Readiness  |   /10 |

Explain every score.

---

# 32. Final Report

Generate:

# BACKEND ENGINEERING AUDIT REPORT

## 1. Executive Summary

## 2. System Overview

## 3. Technology Stack

## 4. Current Architecture

## 5. Module Dependency Analysis

## 6. Modularization Assessment

## 7. Business Logic Assessment

## 8. Code Quality Assessment

## 9. Database Architecture

## 10. Transaction & Concurrency Analysis

## 11. API Architecture

## 12. Authentication

## 13. Authorization

## 14. Security Assessment

## 15. Dependency Security

## 16. Queue & Background Jobs

## 17. Caching

## 18. External Integrations

## 19. Error Handling

## 20. Logging & Observability

## 21. Performance

## 22. Scalability

## 23. Docker & Infrastructure

## 24. CI/CD

## 25. Testing

## 26. Developer Experience

## 27. Technical Debt

## 28. Architecture Smells

## 29. Risk Matrix

## 30. Scorecard

## 31. Target Architecture

## 32. Refactoring Roadmap

## 33. Quick Wins

## 34. Critical Fixes

## 35. Long-Term Backend Strategy

---

# 33. Final Principal Engineer Assessment

End the report by answering:

> If you became the Principal Backend Engineer responsible for this system tomorrow, what would you fix immediately, what would you deliberately NOT change, what risks would you accept temporarily, and what architectural boundaries would you enforce for the next 3 years?

Your recommendations must be:

* evidence-based
* incremental
* production-safe
* maintainable
* security-conscious

Do not recommend rewriting the system unless the repository provides overwhelming evidence that incremental modernization is not viable.

---

# Engineering Priority

Always prioritize:

**Security → Data Integrity → Correctness → Reliability → Maintainability → Scalability → Performance**

The objective is not to make the code theoretically perfect.

The objective is to create a backend that:

> **A large engineering team can safely modify, deploy, debug, scale and operate for years.**
