# NEXUS PAY AI - Production readiness report (2026-12-16)

Status: NOT production. No changes were made to the Railway project, data or variables.

## Evidence base
- Code review of /app (Dockerfile, staging/boot.js, backend, docs, workflows).
- Railway project truthful-light, environment "production": one service `-nexus-pay-ai`, one 5 GB volume at /railway-data, no database service, no bucket.
- Local `npm test`: 83/83 pass; `npm audit --omit=dev`: 0 vulnerabilities. (Local tests are NOT proof of live operation.)
- Live probes of https://nexus-pay-ai-production.up.railway.app: /api/health 200, /api/ready 200, /owner/ 200, /api/owner/agents 401 (auth enforced), HSTS and CSP headers present.

## Key finding
The service named "production" runs the synthetic staging build:
- Dockerfile sets NEXUS_CLOUD_STAGING=true and starts staging/boot.js.
- boot.js writes owner, customer and queue SQLite files to a random temp dir (ephemeral). The mounted volume /railway-data is unused. Every restart loses all data and re-creates synthetic stores.
- boot.js forces: AI remote off, external AI unauthorized, no local model, SMS off, research radar off, no bank IBAN, no wallets, no revenue inputs, no audit checkpoint. Growth and University modules are forced on.
- Deployed from branch dev/nexus-launch-readiness, not a release branch.
- Only variables set: MFA_ENCRYPTION_KEY, NEXUS_STAGING_VOLUME, RAILWAY_RUN_UID.

## 1. Services actually running (verified live)
- Web/API process (health, ready, owner portal static pages, auth boundary 401).
- TLS with HSTS on the Railway domain.

## 2. Still synthetic / experimental
- All data (owner DB, customer DB, agent queue): synthetic, ephemeral.
- AI agents (31 roles): run in simulation only; no provider connected.
- Paper trading lab, Market Lab, quant analysis: paper/synthetic only by design (no execution).
- Market news/signals, research radar: fixtures; radar disabled.
- Growth and University modules: enabled on synthetic queue.
- Owner email: only if NEXUS_OWNER_RESEND_API_KEY is set (it is not).

## 3. Not connected / not enabled
- AI providers (OPENAI/ANTHROPIC/GOOGLE/EXTERNAL): no URL/model/key.
- Owner OTP delivery (email Resend key; SMS Twilio/Taqnyat).
- Bank IBAN/email channel; wallet registry and balance feed; revenue input; World Bank state.
- Customer service email and independent customer MFA key (NEXUS_CUSTOMER_MFA_KEY).
- Persistent audit checkpoint and NEXUS_AI_AUDIT_KEY.
- Backups: none. Monitoring/alerting: none (only /api/ready healthcheck). Auto-recovery: only Railway restart policy.
- Scheduled jobs: growth scheduler runs in-process only; not durable.
- Custom domain: none.

## 4. Test results
- Local unit tests 83/83 (simulated, not proof of production).
- Live: health/ready/auth-boundary/headers as listed above.
- NOT run: live AI provider probe, live email/SMS, backup restore, load, penetration test, MFA enrollment on the live host. These need credentials or owner approval.

## 5. Costs
Not measured. Known billable items: Railway service (1 replica, usage-based CPU/RAM), 5 GB volume, egress; backups storage when enabled. Not yet incurring: AI provider usage, SMS (per message), email (Resend plan). Provider charges depend on the owner's chosen models and limits; set NEXUS_AI_REMOTE_DAILY_REQUEST_LIMIT before enabling. Exact figures need Railway usage data and provider pricing.

## 6. Blockers before commercial launch
1. Replace staging boot with a production entrypoint using DATABASE_PATH, NEXUS_CUSTOMER_DB_PATH, NEXUS_AI_QUEUE_PATH on /railway-data (code change, PR to a release branch).
2. Initialize/migrate the production owner DB offline (backend refuses to create it in production). Existing data: none persisted today, so nothing to lose, but confirm with owner.
3. Encryption at rest: SQLite files are plaintext; the volume is not application-encrypted. Needs volume/disk encryption confirmation or SQLCipher/field-level encryption. MFA key backed up separately.
4. Backups: scheduled SQLite online-backup to an external encrypted bucket, plus a tested restore.
5. Owner approval and keys: AI provider keys (and NEXUS_AI_REMOTE_ENABLED, daily limit), email/SMS provider, OWNER_SETUP_TOKEN for first enrollment only.
6. Monitoring/alerts and external uptime probe; error tracking.
7. Single-instance only: SQLite and in-process rate limiting prevent scaling or zero-downtime deploys. A managed Postgres would require a migration project.
8. Regulatory: payment/financial services licensing (e.g. SAMA or equivalent), KYC/AML, PDPL/GDPR, PCI scope. None verified; needs legal review. Owner approval stays required for transfers, spending, investments.
9. Independent security test (pentest) on the live host.

## 7. Production URL
Not ready to certify. Current URL (synthetic staging build): https://nexus-pay-ai-production.up.railway.app
