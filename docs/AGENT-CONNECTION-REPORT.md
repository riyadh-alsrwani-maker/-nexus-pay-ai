# Agent connection report

The local owner API ran on 127.0.0.1:3072. The portal returned HTTP 200, the health check returned healthy, unauthenticated agent access returned 401, and the separate SQLite queue was present.

| Connector | Implementation | Actual verification | Activation requirement |
| --- | --- | --- | --- |
| OpenAI-compatible | HTTPS chat completions adapter | Mock request and response | Endpoint, model, API key, remote execution opt-in |
| Anthropic | HTTPS messages adapter | Mock request and response | Endpoint, model, API key, remote execution opt-in |
| Google AI | HTTPS generateContent adapter | Mock request and response | Models collection endpoint, model, API key, remote execution opt-in |
| Local model | OpenAI-compatible loopback adapter | Authenticated HTTP fixture with a test key | Running loopback model server, model and service credential for authenticated status |
| Authorized external | HTTPS OpenAI-compatible adapter | Mock request and response | Authorized endpoint, model, API key and both opt-ins |
| Simulation | Deterministic in-process response | Owner-only enqueue and execution passed | Dedicated local queue |

Real provider connections verified: **0**. Real external agents individually contacted: **0**. The project roles share provider connectors and represent task specializations. They can all use the built-in simulation, which is labeled separately from provider execution. The local fixture validates the wire protocol, rather than independent agent or model availability. The live environment had no configured AI provider credentials.

The three Codex collaborators contributed to development and testing. Their work does not establish a connection to a provider through the application.
