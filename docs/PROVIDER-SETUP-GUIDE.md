# Provider setup guide

Use Node.js 22 or later. Install the backend dependencies, configure the ignored `backend/.env`, then start the backend. On this workstation the service is available at [the local owner portal](http://127.0.0.1:3072/owner/).

## Enrollment and queue

- Set a strong random `OWNER_SETUP_TOKEN` and a separate persistent random 32-byte hex `MFA_ENCRYPTION_KEY` in the local environment. A local copy was already initialized on this workstation. Open the ignored `backend/.env` locally to obtain the setup token. Keep the encryption key backed up privately because MFA seeds depend on it.
- In the portal, expand first-time enrollment, enter an email, choose your password, and enter the setup token. Sign in as `naifalsrwanii-dot` and configure a time-based authenticator using the displayed key. The owner setup endpoint permits a single owner.
- Set `NEXUS_AI_QUEUE_PATH` to a separate SQLite file in an existing directory. Keep the file private. It contains persisted prompts, results, and task metadata in plaintext. Back up the financial ledger separately. The agent integration creates its own queue and does not migrate ledger tables.
- Run migrations for a pre-existing, unmigrated owner database only through `backend/database/migrate-security.js` using its backup and rehearsal workflow.

## Environment variables

For each chosen provider set `NEXUS_AI_<NAME>_URL`, `NEXUS_AI_<NAME>_MODEL`, and `NEXUS_AI_<NAME>_API_KEY`.

| NAME | URL to configure |
| --- | --- |
| OPENAI | Full HTTPS OpenAI-compatible chat-completions endpoint |
| ANTHROPIC | Full HTTPS messages endpoint |
| GOOGLE | HTTPS models collection endpoint. The connector appends the model and generateContent action. |
| LOCAL | Full OpenAI-compatible endpoint at localhost, 127.0.0.1 or ::1. A key is required for an authenticated connection status. |
| EXTERNAL | Full HTTPS OpenAI-compatible endpoint operated by an authorized service |

Set `NEXUS_AI_REMOTE_ENABLED=true` after approving remote data egress and any usage charges. External services also require `NEXUS_AI_EXTERNAL_AUTHORIZED=true`. Keep credentials in the server environment. Use forward slashes for Windows paths in double-quoted dotenv values.

Reload the service, sign in with MFA, open the agent panel, and choose the provider connection test. The probe sends a short model request and can incur usage. A successful authenticated response changes the provider status to connected. A successful keyless loopback request is reported separately. Start with simulation to verify the local queue without a model call. Use nonsensitive test input when activating a remote provider.

## Private data sources

- The wallet registry accepts a JSON array of asset, network and address records at `NEXUS_OWNER_WALLET_REGISTRY`. Keep it in private local storage. Set `NEXUS_WALLET_BALANCE_SNAPSHOT` to a JSON array of asset, network, address, decimal amount string and ISO observation time records. Balances are read-only observations.
- `NEXUS_REVENUE_INPUT_DIR` accepts local JSON arrays of observations with category, market, problem, offer, source, requiresUpfrontSpend and effortHours. The scanner reevaluates these files each minute. Live market collection and service delivery require their own authorized sources.
