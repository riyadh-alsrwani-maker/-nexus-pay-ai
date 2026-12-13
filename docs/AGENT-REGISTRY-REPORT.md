# Agent registry report

All 17 entries are registered. All have a simulation option and are unverified against real models. Each task starts with an MFA-authenticated owner request and is scoped to that owner.

| Agent | Task scope | Permitted connectors |
| --- | --- | --- |
| GLOBAL_RESEARCH | Summarize submitted research evidence | All configured |
| MARKET_INTELLIGENCE | Compare markets and identify evidence gaps | All configured |
| BUSINESS_DISCOVERY | Identify low-upfront-cost business opportunities | All configured |
| PROBLEM_SOLVER | Propose technical solutions | All configured |
| SOFTWARE_DEVELOPMENT | Plan software changes | All configured |
| BACKEND_ENGINEERING | Review backend architecture | All configured |
| FRONTEND_DEVELOPMENT | Review interfaces | All configured |
| DATABASE_ENGINEERING | Review schemas and migration plans | Simulation and loopback |
| QUALITY_ASSURANCE | Plan regression tests and review results | All configured |
| DIGITAL_PRODUCTS | Outline products and validation | All configured |
| REVENUE_GENERATION | Evaluate low-cost revenue opportunities | All configured |
| MARKETING | Draft plans and copy for review | All configured |
| FINANCIAL_ANALYSIS | Summarize owner-provided figures | Simulation and loopback |
| OWNER_ASSET_MANAGEMENT | Summarize owner-provided asset observations | Simulation and loopback |
| SECURITY | Review defensive controls | Simulation and loopback |
| SYSTEM_MONITORING | Summarize service health observations | Simulation and loopback |
| CENTRAL_ORCHESTRATOR | Propose task plans for owner review | Simulation and loopback |

The backend orchestrator claims tasks, enforces the registry rules before execution, and records queue state, attempts, timestamps, results and failure summaries. The similarly named registry role proposes plans as text. Agent outputs are displayed for owner review. They have no tool access to wallets, databases, browsers, shell commands or external messaging.

Development work was assigned in parallel to the provider, queue and owner-dashboard collaborators. Separate security and QA reviews checked the integrated result. The orchestration, registration and reporting changes were integrated in the same working tree.
