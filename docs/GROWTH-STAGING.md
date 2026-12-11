# NEXUS AI Growth Engine — Phase 1 staging

The owner-only routes are under `/api/owner/growth`. The panel is in `/owner/`. Growth records and scheduling state reside in additive tables in the existing dedicated agent queue database. The owner ledger and customer database remain separate.

## Apply the migration offline to staging

1. Use an existing synthetic agent queue. Stop all writers to that queue. Confirm the app release is at least the release containing this migration, because older queue readers refuse unfamiliar tables.
2. Use the following command from `backend` with absolute paths and a new backup path:

   ```sh
   node services/growthStore.js migrate --source /path/to/staging-queue.sqlite --backup /path/to/new-staging-queue-backup.sqlite --confirm-offline
   ```

   The command rejects unrelated databases, validates the backup and source, and applies the additive migration in a transaction. Keep the backup in restricted storage and restore to a separate staged path before considering any cutover.
3. Enable `NEXUS_GROWTH_ENABLED=true` with `NEXUS_AI_QUEUE_PATH` pointing to the migrated fixture. Start the portal and sign in with a synthetic owner. Set automatic operation in the Growth panel when ready.

## Execution and data boundaries

- The scheduler makes at most one server-side daily claim per approved owner in Asia/Riyadh. If fresh public evidence exists and an authenticated local model is available, it queues a marketing brief for review. Otherwise it records why verified market evidence or local analysis is unavailable. A claimed run is not repeated after a failed dispatch. Continuous execution needs a host that stays running.
- Lead records are organization-level research. Personal contact fields are deliberately absent and there is no outreach route. Duplicate organizations are rejected after normalization.
- Drafts, campaigns, planned posts and support inquiries stay private to the owner. A due post becomes `awaiting_provider`; external social publication is not implemented. AI-generated drafts are advisory and require review. Marketing records never post to the financial ledger.
- Campaign observations are manually attributed and labelled. Registration conversion, spend-based acquisition cost and attributed revenue stay unavailable until verified data and attribution rules exist. The interface does not estimate them. The service rejects spend inputs and has no advertising, subscription or transfer path.
