# Customer platform staging

The customer portal is at `/customer/`. It uses a dedicated SQLite file with its own schema and an application identifier. A non-customer SQLite database is refused without a write. The existing owner database has no migration for this feature.

## Isolated acceptance

1. Provision a new directory and absolute `NEXUS_CUSTOMER_DB_PATH` for synthetic customer data. Keep it separate from both the owner ledger and agent queue.
2. Configure a verified staging sender and separate `NEXUS_CUSTOMER_RESEND_KEY` and `NEXUS_CUSTOMER_EMAIL_FROM` through the secret store. Use only controlled test inboxes. To test customer MFA, inject a separate `NEXUS_CUSTOMER_MFA_KEY` with 64 hexadecimal characters. An unavailable email transport blocks sending; existing signed-in or verified customer accounts can still use supported operations.
3. Run `npm test` from `backend`. The customer integration test uses isolated databases, a synthetic email transport and actual HTTP routes. It verifies registration, email confirmation and replay rejection, profile permissions, logout, recovery and session revocation, optional TOTP, scoped portfolio and tickets, and marketing consent withdrawal. No external message is sent by this test.
4. After deployment, test real email delivery against a staging inbox. Verify two customer accounts cannot access each other's tickets or the owner dashboard. Check expiry and session revocation and test restoration into a separate instance. For disposable Cloud Run smoke testing, the database is replaced on instance replacement.

The portfolio stores the existence of an account-scoped record. It reports no assets or transaction history until there is a source. The service has no funding endpoint, real wallet custody, money movement, or auto-outreach. Tickets and customer messages are persisted, while staffed handoff and a hosted AI assistant are pending. Marketing consent is off by default and auditable; there are no campaigns or automated communications. Live prices and ledger reconciliation require a separate approved integration.
