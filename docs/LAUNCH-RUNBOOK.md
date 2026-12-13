# NEXUS PAY AI launch runbook

Use a single Node.js process and an encrypted persistent volume with restricted directory and file permissions. Keep the application bound to loopback. Place an HTTPS reverse proxy on the approved hostname. The proxy must replace client-supplied forwarding headers with values derived from its own connection. Enable `NEXUS_TRUST_LOOPBACK_PROXY` only for this configuration. Use the same origin for the portal and API and leave `FRONTEND_URL` unset in that topology. Apply request and authentication limits at the proxy in addition to the application limits. Review rate limiting before moving to multiple instances.

## Prepare staging

1. Pin and verify backend dependencies for the selected Node.js runtime. Install dependencies and run `npm test`. Record the tested commit and dependency versions.
2. Configure server variables from `docs/production.env.example`, with fresh paths and an isolated pre-migrated owner database. The backend refuses to initialize missing production databases. For a genuinely new installation, create a new isolated database using the explicit initialization option in a non-production process, stop that process, then move the reviewed database into the restricted production volume. For an existing ledger, use the offline migration workflow.
3. Obtain an approved test domain and TLS certificate. Verify DNS, certificate hostname, chain, expiry, renewal, HTTP-to-HTTPS redirection, HSTS and rejection of direct public access to the backend port.
4. Inject the persistent MFA encryption key from a controlled secret store and back it up separately. Enroll a synthetic owner only in staging. For a first production enrollment, inject a random single-use setup token, allow enrollment only to the intended owner, then remove the setup token configuration and restart.
5. Check `GET /api/health` for liveness and `GET /api/ready` for the owner database query. Use an owner-authorized synthetic flow to verify queue readiness, provider status, private dashboard, MFA, logouts, wallet observations and settlement reporting. Configure alerting on failed probes, queue errors, excessive worker retries, 5xx responses, certificate expiry, full disks and failed backups. Alerts should omit credentials and owner data.

## Backup and recovery

- Back up the owner database and independent agent queue using SQLite's online backup API, or take filesystem copies only while all writers are offline. Store them on encrypted, access-controlled storage with tested retention. Back up wallet source configuration and the MFA encryption key separately. Keep queue prompts and results out of general log exports.
- The security migration command requires the source, a new backup path, a new rehearsal path and confirmation that writers are stopped. It verifies integrity and record counts before applying changes. Rehearse on a copy first. Keep restore targets distinct from source paths.
- Restore into a new isolated file and run SQLite integrity and foreign-key checks, then test an owner session and financial reads before switching paths. Record elapsed restore time. A database rollback must account for records written after the snapshot.
- To roll back an application-only change, restore the last compatible reviewed artifact. Switch to a restored database only with owner approval and a documented reconciliation plan.

## Go-live gates

Owner enrollment, hostname and trusted TLS, a tested staging release, monitored backups and documented recovery must be verified against the intended environment. Enable outbound AI only after owner approval of the endpoint, charges and permitted data. Run an authenticated probe using nonsensitive text and record the provider status. Keep local simulation available for functional checks. Wallet balances depend on the configured read-only observation feed. Agent outputs and revenue observations are reviewed by the owner before outreach or any financial or irreversible action.

## Owner SMS sign-in

- Configure the owner’s existing, verified E.164 number as `NEXUS_OWNER_SMS_TO` through the server secret store. Select Twilio or Taqnyat and configure its account and approved sender in `backend/.env.example` and enable `NEXUS_OWNER_SMS_AUTH` only after approving usage charges. The portal accepts local numbers with a selected country or full international numbers. The submitted phone is an assertion and never changes the send destination.
- Keep dialing metadata current through the pinned `libphonenumber-js` dependency. Its country list covers current project markets and additional eligible numbering territories. Check the chosen provider’s sender registration and destination permissions. For Taqnyat use an active service sender, an API token and an allowlisted server IP. SMS acceptance does not confirm handset delivery.
- Existing authenticator enrollment is preserved. SMS-protected users cannot create a replacement authenticator using the password alone. Restarting the backend requires a fresh verification for SMS sessions. Validate delivery using the owner’s authorized number after staging configuration.
