# NEXUS PAY AI V4 local runtime

## Supervised operation

The supervisor starts the Windows llama.cpp server and the portal as separate children. A child exit triggers restart with exponential delay capped at 60 seconds. The supervisor requires an existing owner database and keeps the model bound to `127.0.0.1`. The existing dedicated queue database remains the source of pending jobs and saved master controls.

Configure the existing ignored `backend/.env` with the existing absolute `DATABASE_PATH`, a separate `NEXUS_AI_QUEUE_PATH`, the absolute `NEXUS_MODEL_EXECUTABLE` and `NEXUS_MODEL_WEIGHTS`, and `NEXUS_AI_LOCAL_MODEL`, `NEXUS_AI_LOCAL_URL`, and `NEXUS_AI_LOCAL_API_KEY`. Use the same local API key for this supervisor and its model process. From the backend directory, run `node supervise-local.js`. Coordinate a port handoff from any existing portal and model processes before starting this supervisor. For unattended Windows startup, register that command with the intended service account in a single Windows Task Scheduler startup task and enable task restart on failure. Validate the task account's access to the executable, weights, ignored configuration, and private databases. OS-level task registration and a host reboot are separate acceptance steps.

## Agent audit checkpoints

The authenticated owner endpoint `GET /api/owner/agents/control/audit-checkpoint` returns the latest `{id, seal}` under `checkpoint`. Save that checkpoint object on separately protected storage and point `NEXUS_AI_AUDIT_CHECKPOINT_PATH` to the JSON file. On startup, the queue verifies the signed chain and requires the anchored record to exist unchanged. Extend the anchor periodically using a trusted collector with separate write permission. A locally writable checkpoint beside the queue offers weaker protection against rollback of both files together. Events added after the last external anchor are outside its rollback protection.

For a new chain, provision a distinct 32-byte key as 64 hexadecimal characters using `NEXUS_AI_AUDIT_KEY`. Existing chains must retain their established signing key pending a deliberate, verified key migration. Substituting a new key on an existing chain fails verification. Keep the audit key and checkpoint out of the repository.

## Provider and investment boundaries

External providers require explicit authorization and valid credentials. `NEXUS_AI_LOCAL_FALLBACK=true` allows a failed permitted external inference to fall back to an authenticated loopback model. Results record the actual provider. Local fallback output cannot be used as context for a remote handoff. Provider request counts are process-local and include connection probes. They are not token counts or cost estimates.

Investment cards report recorded principal and valuation independently of posted ledger totals. Legacy databases without investment tables remain usable. Journal links, transaction reconciliation, verified valuation evidence and realized or unrealized profit are separate pending work.

For supervised local queue maintenance, wait until active jobs release their leases. Set NEXUS_LOCAL_QUEUE_MAINTENANCE=true in the local runtime configuration and restart only the verified portal worker. The replacement must report queue_maintenance and leaves the agent, growth, and university queue connections closed. Verify no other writer uses the queue before running the backup-and-migrate command. Preserve the original audit key and queue path. Remove the maintenance setting and restart the portal worker again. Confirm readiness, the existing job count, the audit-chain check at queue startup, and authenticated access to the enabled modules.
