# Enterprise Intelligence | Staging

The company workspace uses an existing verified customer login. A customer can register one company. The project owner uses the separate owner portal to record a decision and a reference to externally checked evidence. The reference is an audit record. The system does not query a corporate registry.

Once verified, a company can submit a business requirement and receive a rules-based review plan with a suggested specialty agent when that agent exists. Financial analysis and security requests remain pending human approval. The plan is stored only for its company. This version does not dispatch company inputs to any model or automatically execute plans. It records registration, review decisions, and plan creation in the enterprise audit table.

## Staging setup

1. Stop the staging process and prepare an isolated version 2 customer database. Never point this command at owner or production data during rehearsal.
2. From `backend`, run the explicit migration using an existing absolute source path and a new absolute backup path.

```text
node services/enterpriseMigration.js --source ABSOLUTE_CUSTOMER_DB --backup NEW_ABSOLUTE_BACKUP --confirm-offline
```

3. Start the staging instance with that database as `NEXUS_CUSTOMER_DB_PATH`. Open `/customer/`, sign in with a staging account, and select Company workspace. Use a separate authenticated staging owner session at `/owner/` to review the request.

## Remaining specification

Company team memberships and granular roles, registry integration, AI-assisted discovery and delivery, professional certification, outreach, plan entitlements and pricing, invoices and payments, satellite connectors, and continuous innovation are pending. Proposed plan names are informational. The existing market and growth engines keep their current scope. This module uses tenant-scoped SQLite queries and transport protections inherited from the host. It does not add field-level encryption. Use an approved encrypted volume for company records in deployment.
