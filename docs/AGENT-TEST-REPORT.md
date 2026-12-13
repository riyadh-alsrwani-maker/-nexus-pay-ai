# Agent and owner test report

Local command: `node --test --test-reporter=spec test/*.test.js` from `backend`, using the already available local Node dependencies. **31 passed, 0 failed.** Independent QA reproduced the pass.

| Owner check | Observed result |
| --- | --- |
| 01 Enrollment | Bad setup token returned 403, enrollment returned 201, repeat returned 409 |
| 02 Owner login | Username, password and fresh TOTP issued a full session |
| 03 MFA enrollment | Setup session retrieved the enrollment secret and had no financial access |
| 04 MFA verification | Valid TOTP issued a full session and invalidated the setup session |
| 05 Invalid password | HTTP 401 |
| 06 Invalid MFA | HTTP 401, including a replayed code |
| 07 Session expiration | HTTP 401 |
| 08 Session revocation | Logout succeeded and subsequent access returned 401 |
| 09 Owner dashboard access | Full owner session returned HTTP 200 |
| 10 Unauthorized user | Anonymous and setup-only requests returned 401, authenticated non-owner returned 403 |
| 11 Financial privacy | Owner reports excluded the other account's entries even within a shared journal entry |
| 12 Wallet registration | Five owner entries validated in the private local registry; invalid fixtures were rejected |
| 13 Address validation | Passed positive and negative cases for supported encodings, checksums and network cases |
| 14 Network separation | Identical ETH and BNB address text had independent network-specific entries and balances |
| 15 Balance data retrieval | Read a nonzero and a zero value from local fixtures. Live balances remain unavailable |

Agent tests covered registry exposure, owner authorization, simulated task execution, authenticated HTTP communication with a local fake model, model task execution, blocked sensitive-role routing, provider timeouts, response size limits, error redaction, queue restart and exclusive leases, stale leases and bounded retries. Migration tests covered backup, rehearsal, repeated runs and rollback without altering production data. Revenue tests covered ranking, deduplication, rescan and missing data.

The local application's portal and agent API were additionally checked over HTTP. The owner's personal password and MFA enrollment remain for the owner to perform. Ownership of registered wallets remains unverified. No real financial transactions or production deployment occurred.
