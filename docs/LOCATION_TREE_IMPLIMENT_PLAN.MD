# Location Tree — Schema Extraction & Implementation Planning Audit

Act as a **senior backend architect with 16+ years of experience designing multi-tenant enterprise Node.js/TypeScript systems**.

We currently have:

```http
GET /api/v1/locations/tree
```

The current endpoint returns a recursive location hierarchy similar to:

```text
TENANT
 └── ZONE
      └── AREA
           └── SITE
                └── BUILDING
                     └── FLOOR
                          └── ROOM
                               └── ASSET
```

The required hierarchy should become:

```text
COMPANY
 └── TENANT
      └── ZONE
           └── AREA
                └── SITE
                     ├── BUILDING
                     ├── FLOOR
                     ├── ROOM
                     └── ASSET
```

The immediate task is **NOT to modify the code**.

First extract the actual database schema, relationships, current implementation, API contract, and architectural implications. Then produce an implementation plan.

---

# 1. Use Existing Antigravity Skills

First inspect the installed skills and use the relevant ones.

Prioritize:

### Architecture

- `backend-architect`
- `architecture-patterns`
- `api-design-principles`
- `backend-development-feature-development`

### Database

- `application-performance-performance-optimization`
- relevant Prisma/database skills available in the environment

### Node.js / TypeScript

- `nodejs-backend-patterns`
- `typescript-pro`
- `typescript-advanced-types`
- `javascript-pro`

### Security

- `backend-security-coder`

### API / Documentation

- `api-documenter`
- `openapi-spec-generation`
- `code-documentation-doc-generate`

### Testing

- `javascript-testing-patterns`
- relevant backend testing skills available

Use the skills based on the actual implementation.

---

# 2. Locate the Existing Location Implementation

Find and inspect the complete Location module.

Start with:

```text
src/modules/location/
```

or wherever the Location module actually exists.

Inspect:

```text
location.controller.ts
location.service.ts
location.repository.ts
location.dto.ts
location.routes.ts
location.types.ts
location.constants.ts
```

Only include files that actually exist.

Also inspect:

```text
src/app.ts
src/common/
src/config/
prisma/schema.prisma
```

Search the entire repository for:

```text
locations/tree
location
parentId
locationId
sochiotLocationId
TENANT
COMPANY
ZONE
AREA
SITE
BUILDING
FLOOR
ROOM
ASSET
```

Do not assume the current hierarchy exists exactly as described.

---

# 3. Extract the Actual Prisma Schema

Inspect `prisma/schema.prisma` and identify every model relevant to the location hierarchy.

For each relevant model extract:

```text
Model name
Primary key
Important fields
Foreign keys
Relations
Relation direction
Nullable relationships
Unique constraints
Indexes
Enums
Delete behavior
```

Pay particular attention to whether Company and Tenant are already separate entities.

Determine:

```text
Company
 ↓
Tenant
 ↓
Zone
 ↓
Area
 ↓
Site
 ↓
Building
 ↓
Floor
 ↓
Room
 ↓
Asset
```

or whether some of these entities currently have different relationships.

Do NOT assume that a database model named `Company` necessarily represents the desired Company layer.

---

# 4. Produce a Relationship Diagram

Create a clear representation of the actual database relationship.

For example:

```text
Company
  │
  ├── tenants
  │      │
  │      └── zones
  │            │
  │            └── areas
  │                  │
  │                  └── sites
  │                        ├── buildings
  │                        ├── floors
  │                        ├── rooms
  │                        └── assets
```

But replace this with the **actual relationships found in Prisma**.

Explicitly identify:

- missing relationships
- optional relationships
- indirect relationships
- relationships currently inferred in application code
- relationships that require joins

---

# 5. Audit the Current `/locations/tree` Implementation

Trace:

```text
HTTP
 ↓
Route
 ↓
Controller
 ↓
Service
 ↓
Repository
 ↓
Prisma
 ↓
Tree transformation
 ↓
Response
```

Identify exactly where the recursive tree is constructed.

Determine whether the current implementation:

- uses Prisma nested `include`
- performs multiple queries
- recursively queries the database
- loads everything and builds the tree in memory
- uses a recursive helper
- uses parent/child relationships
- uses separate queries for each hierarchy level

Document the actual implementation.

---

# 6. Extract the Current API Contract

Document the current response schema.

For the provided response, identify fields such as:

```json
{
  "id": "...",
  "name": "...",
  "type": "...",
  "parentId": "...",
  "siteId": "...",
  "sochiotLocationId": "...",
  "children": []
}
```

Determine which fields are:

- universal across all location types
- tenant-specific
- site-specific
- legacy fields
- optional
- derived fields

Do not remove or rename fields at this stage.

---

# 7. Design the Required Company → Tenant Hierarchy

Determine exactly where the Company layer should come from.

Answer:

### Is Company already represented in the database?

If yes:

- identify the model
- identify its relationship to Tenant
- identify its ID
- identify its name
- identify authorization/ownership relationship

If no:

- identify what currently represents Company
- determine whether a new database entity is actually required
- identify migration implications

Do not implement a new Company table simply because the API needs a new tree level.

---

# 8. Important Tenant/Company Semantics Audit

Because this is a multi-tenant BMS, explicitly determine:

```text
Company
   ↓
Tenant
```

semantics.

Answer:

- Can one Company have multiple Tenants?
- Can one Tenant belong to multiple Companies?
- Is Tenant currently the top-level organization?
- Is Company an owner/group/parent organization?
- Which entity owns users?
- Which entity owns sites?
- Which entity owns locations?
- Which entity controls permissions?
- Which entity should be used for authorization?

Do not infer these relationships from naming alone.

Use the actual schema and existing code.

---

# 9. Multi-Tenant Security Review

Before proposing the implementation, verify that adding Company does not weaken tenant isolation.

Audit whether:

```text
GET /locations/tree
```

currently filters by:

- authenticated user
- tenant
- organization
- company
- permissions
- site access

Determine whether the current endpoint can accidentally expose locations belonging to another tenant.

This must be explicitly documented.

---

# 10. Tree Construction Architecture

Evaluate the current tree-building implementation.

Compare:

### Approach A

Fetch everything once and build the tree in memory.

### Approach B

Use Prisma nested relations.

### Approach C

Perform recursive database queries.

### Approach D

Use a dedicated location hierarchy query/service.

Determine which approach the existing project currently uses.

Then identify:

- query count
- N+1 risks
- memory usage
- maximum tree depth
- duplicate nodes
- orphaned nodes
- circular relationship risks
- performance with large location trees

Do not recommend a new approach merely because it is theoretically cleaner.

Base the recommendation on the actual schema and expected BMS scale.

---

# 11. Required Target API

The intended logical response should become:

```text
Company
 └── Tenant
      └── Zone
           └── Area
                └── Site
                     ├── Building
                     ├── Floor
                     ├── Room
                     └── Asset
```

However, **do not implement this yet**.

First determine the exact response shape that should be generated from the existing schema.

Propose a target JSON schema such as:

```json
{
  "id": "...",
  "name": "...",
  "type": "COMPANY",
  "children": [
    {
      "id": "...",
      "name": "...",
      "type": "TENANT",
      "parentId": "...",
      "children": []
    }
  ]
}
```

But adapt the actual schema to the project's existing API conventions.

---

# 12. Backward Compatibility Audit

Determine which frontend modules consume:

```text
GET /api/v1/locations/tree
```

Search the frontend repository for:

```text
/locations/tree
locations/tree
locationTree
location tree
```

Identify:

- location pickers
- zone assignment
- user assignment
- invitation flows
- site selectors
- configuration pages
- device management
- dashboards

Document whether changing:

```text
TENANT → ZONE
```

to:

```text
COMPANY → TENANT → ZONE
```

will affect existing consumers.

Do not silently break existing frontend consumers.

---

# 13. API Contract Compatibility

Determine whether the current response should:

### Option A

Change directly to:

```text
COMPANY → TENANT → ZONE...
```

### Option B

Add a versioned endpoint:

```text
GET /api/v1/locations/tree
GET /api/v2/locations/tree
```

### Option C

Add an optional query parameter:

```text
GET /api/v1/locations/tree?includeCompany=true
```

Do not choose a solution automatically.

Evaluate:

- number of consumers
- backward compatibility
- frontend migration cost
- API versioning conventions already used by the project
- security implications
- long-term maintainability

Then recommend the implementation strategy based on those findings.

---

# 14. Performance Audit

Specifically check for:

- N+1 queries
- recursive DB calls
- excessive Prisma `include`
- loading unnecessary fields
- duplicate location queries
- repeated tree transformation
- excessive memory allocation
- missing indexes

Determine the expected complexity of the current implementation.

If possible, estimate behavior for:

```text
10 sites
100 sites
1,000 sites
10,000 sites
```

Do not fabricate benchmark numbers.

Use code/query analysis and clearly label estimates.

---

# 15. Create Schema Extraction Report

Create:

```text
docs/architecture/location-tree-schema.md
```

Include:

```text
# Location Tree Schema

## Current Database Models

## Model Relationships

## Company
## Tenant
## Zone
## Area
## Site
## Building
## Floor
## Room
## Asset

## Relationship Diagram

## Current API Response

## Current Tree Construction

## Authorization / Tenant Isolation

## Frontend Consumers

## Missing Relationships

## Legacy Fields

## Proposed Target Hierarchy

## Open Questions
```

Every statement must be based on the actual repository.

---

# 16. Create Implementation Plan

Create:

```text
docs/architecture/location-tree-implementation-plan.md
```

The plan must contain:

## Phase 1 — Schema

- required model changes
- relationship changes
- migrations
- indexes
- constraints

## Phase 2 — Repository

- queries
- includes/selects
- performance improvements

## Phase 3 — Service

- tree construction
- hierarchy validation
- authorization
- orphan handling
- circular relationship protection

## Phase 4 — Controller/API

- response schema
- backward compatibility
- versioning decision

## Phase 5 — Frontend

Identify every consumer requiring changes.

## Phase 6 — Tests

Include:

- company tree
- tenant tree
- zone tree
- area tree
- site tree
- building tree
- floor tree
- room tree
- asset tree
- empty children
- missing parent
- invalid hierarchy
- unauthorized tenant
- multiple companies
- multiple tenants
- large tree
- regression tests

---

# 17. Do NOT Implement Yet

At the end of this task:

**STOP after producing the schema extraction and implementation plan.**

Do not:

- modify Prisma schema
- create migrations
- modify controller
- modify service
- modify repository
- modify frontend
- change API response
- commit code

We will review the extracted schema and implementation plan first.

---

# Final Deliverables

Produce exactly these two documents:

```text
docs/architecture/location-tree-schema.md
docs/architecture/location-tree-implementation-plan.md
```

And provide a concise terminal/chat summary containing:

```text
Current hierarchy:
Actual database hierarchy:
Company currently exists: YES/NO
Tenant relationship:
Current tree implementation:
Current query strategy:
Current API consumers:
Main architectural issue:
Recommended target hierarchy:
Recommended API strategy:
Migration required: YES/NO
Frontend changes required: YES/NO
Critical open questions:
```

## Most Important Instruction

**Do not assume that Company → Tenant is already represented by the database.**

Extract the actual Prisma schema and existing relationships first.

The source of truth for this audit is:

```text
Prisma schema
+
Location repository
+
Location service
+
Location controller
+
Location routes
+
Existing frontend consumers
+
Existing authorization model
```

Only after these are understood should you propose how:

```text
COMPANY
  ↓
TENANT
  ↓
ZONE
  ↓
AREA
  ↓
SITE
  ↓
BUILDING / FLOOR / ROOM / ASSET
```

should be represented and returned by `/locations/tree`.

**Audit → Extract Schema → Analyze Relationships → Analyze API → Analyze Consumers → Implementation Plan → STOP.**