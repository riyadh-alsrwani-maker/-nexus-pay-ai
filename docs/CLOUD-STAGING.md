# Synthetic Cloud Staging

The manual staging workflow is restricted to dev/nexus-launch-readiness and the staging GitHub environment. Pushes continue to run backend checks. Manual dispatch requires the workflow to be present on the GitHub default branch before selecting the development ref. Until then, the files on the branch are available for review.

Docker uses a non-root runtime. On each start the staging wrapper creates separate synthetic owner, customer, and operations SQLite stores, verifies the additive migrations, and keeps local pre-migration backups. Do not use production data. The temporary volume and backups are ephemeral and do not provide cloud restart persistence.

## Setup

Configure the environment variables referenced by the workflow on a dedicated Google Cloud staging project. Authorize Workload Identity Federation for the staging ref and configure dedicated deployment and runtime identities, the regional artifact repository, Cloud Run and staging Secret Manager entries. Permit the deploy identity to invoke the test service and allow the runtime identity to read only those staging secret versions. Use a staging-only mail identity. Keep real bank details and external model credentials out of this environment.

The workflow checks the Cloud Run IAM boundary, HTTPS readiness, and the independent application owner authorization boundary. Service-level tests use X-Serverless-Authorization, leaving Authorization available for an application session. The default staging boot does not connect AI providers. For browser acceptance, use an approved authenticated connection to the private Cloud Run service.


## Optional persistent synthetic rehearsal

For a single staging replica on a host with a persistent volume, set `NEXUS_STAGING_VOLUME` to the absolute mount path. The mount must be writable by the Docker service user. The boot process creates fresh isolated synthetic stores in a temporary subdirectory of that mount, applies the initial migrations, then publishes the directory atomically as `nexus-synthetic-v1`. On subsequent boots it opens the same marked stores and refuses to initialize an incomplete or unrecognized directory.

For Railway, attach the synthetic volume at /railway-data and set NEXUS_STAGING_VOLUME=/railway-data and RAILWAY_RUN_UID=0. The wrapper creates an owner-only directory for the container node user (UID/GID 1000) and drops privileges before opening databases or starting the server.

Leave this setting unset for the ephemeral Cloud Run workflow. Keep the service private, use a separate staging encryption key, and use synthetic accounts on the volume. The pre-migration files on the same disk are not off-volume disaster recovery backups. Validate a separate encrypted backup and restoration before considering production or changes to existing stores.
## Latest rehearsal

On source commit 218f8f3 the isolated local browser reached the current owner dashboard, performed an authorized synthetic bank review and exercised the Market Lab. A separate model-backed activation run completed all 31 registered roles and one university lesson through graduation. The rehearsal used synthetic email, market and citation fixtures. All three temporary SQLite stores passed integrity and foreign-key checks, and the ledger remained empty.

Cloud build, IAM, TLS, live cloud email and external model credentials remain to be verified. The repository workflow has not been configured to deploy on push.

References: [GitHub manual workflow requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow), [Cloud Run authentication headers](https://docs.cloud.google.com/run/docs/authenticating/service-to-service).
