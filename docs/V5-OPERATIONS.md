# V5 operations

## Dedicated startup task

Use the [V4 supervisor runbook](V4-RUNTIME-RUNBOOK.md) to configure and validate the ignored environment file. Keep the Node executable, checkout and model files on persistent storage accessible to the Windows task account. In Task Scheduler, create one task with an **At startup** trigger, the absolute Node executable as the program, `supervise-local.js` as the argument, and the backend directory as **Start in**. Use the intended account with **Run whether user is logged on or not**, **Do not start a new instance**, and restart-on-failure enabled. Leave the execution time limit disabled for continuous operation. Stop the previous listeners during an approved handoff. Record readiness, process recovery, reboot and 24-hour evidence separately. No startup task has been registered by this change.

## Provider usage

The existing enable flags still apply. Set `NEXUS_AI_REMOTE_DAILY_REQUEST_LIMIT` to a positive maximum per provider per UTC day only after approving the provider and its billing. The default zero blocks external network attempts in the application. The limit includes probes and failed attempts. The owner-only `GET /api/owner/agents/control/usage` shows durable attempt counts and the input/output token counts reported by successful responses that include supported usage metadata. Unknown usage stays unmeasured. Provider invoices and effective prices are still needed to establish actual costs.

## Investment principal reconciliation

An authorized operator can maintain an ignored local JSON array at `NEXUS_OWNER_INVESTMENT_LINKS_PATH`. Each item contains `investmentId`, `journalEntryId`, `principalLineId`, and optionally `opportunityId`. The journal entry and investment IDs must be unique within this file. Use trustworthy records to establish the mapping. The read path verifies posted status, ownership, asset, a debit to an investment account, balanced lines, and exact principal at a common decimal precision. The optional opportunity identifier is operator-supplied metadata; it has not been cross-verified with the opportunity store. The dashboard leaves realized and unrealized profit attribution to a separate accounting process.

## Independent checkpoint collection

Run `node collect-audit-checkpoint.js` under a collector account with queue read access and write permission to a separate protected checkpoint location. Set `NEXUS_AI_QUEUE_PATH`, `NEXUS_AI_AUDIT_CHECKPOINT_PATH`, and the established signing key via secure environment injection. For the collector, pass the established key as `NEXUS_AI_AUDIT_KEY`, even if the current queue used its legacy fallback key. The collector verifies the chain and any prior checkpoint before replacing it. Protect the directory from writes by the runtime account. Investigate a stale lock or temporary file before clearing it. A signing-key migration is a separate operation and has not been performed.
