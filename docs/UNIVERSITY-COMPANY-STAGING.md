# University and Companies Network | Staging

The network is part of the customer workspace at `/customer/`. It uses the existing email-verified customer accounts and the company verification workflow in the [Enterprise Intelligence staging guide](ENTERPRISE-INTELLIGENCE-STAGING.md). The separate owner university continues to manage training for registered AI agents.

## Workflow

1. Sign in with a staging customer account and save a student profile with a university, major, country and skills.
2. From a separate verified company account, publish an opportunity with a title, brief and required skill.
3. Sign in as the student, open the University and Companies Network, and apply. The list prioritizes exact matches on the normalized required skill.
4. As the verified company founder, review applicants and assign one. As the assigned student, submit the work as text. The company founder can accept it after submission. Acceptance increments the student's completed-task count.

Applicants share their university, major, country, and skills with the company they apply to. Their submission is visible to that company. The application queries scope company access to its own opportunities. Assignment is unique per opportunity, and posting and application transitions are recorded in the enterprise audit log.

## Offline migration and rehearsal

Use only a dedicated staging customer database and synthetic accounts. Stop staging writers and start with a migrated version 3 customer database. From `backend`, run the additive version 4 migration with absolute paths. Choose a new backup filename.

```text
node services/enterpriseMigration.js --source ABSOLUTE_STAGING_DB --backup NEW_ABSOLUTE_BACKUP --confirm-offline --university-network
```

The migration verifies the source and backup, adds three network tables and the assignment uniqueness index, then verifies the resulting database. Keep backups on protected storage. Restart staging with `NEXUS_CUSTOMER_DB_PATH` pointing to the migrated copy. Rehearse the entire workflow with separate student, founder, and owner sessions. The customer integration test exercises migration and checks company authorization, skill matching, duplicate application rejection, assignment, submission, acceptance, and tenant isolation.

## Scope of this staging version

The two supplied copies of the specification end mid-rule in section 5. This version covers the visible manual opportunity workflow. Student academic details are self-reported, with identity based on existing account email verification. Phone verification, university and company document uploads, and verification against institutional registries are pending.

Matching uses skill equality and the founder assigns and reviews work. AI task distribution, automated evaluation, targets, leaderboards, training credentials, verified sales and revenue metrics, rewards, and payroll remain outside this implementation. The network has no payment route. Keep personal identifiers and sensitive business material out of opportunity briefs and text submissions during staging.

## AI employee promotion

The owner university has a separate AI employee rank, from AI_TRAINEE through AI_ELITE. The owner scores an approved, completed AI training project once on seven criteria. A score of at least 80 on each criterion and 90 on security advances the eligible agent by one rank. Decisions and rank changes are audited. The rank is separate from the academic rank and carries no automatic access, model changes, or compensation.

Each promoted rank makes a corresponding read-only responsibility available in the owner portal, starting with evidence review and progressing through specialist planning, team review, portfolio review, strategy, and benchmark design. The owner explicitly approves each assignment. The existing local queue retains the task and the operations store audits the authorization. Repeating the same approval reuses the original task. These assignments grant no general privileges or financial authority. Specialized model assignment by rank is pending; execution uses the authenticated local provider already configured for the agent.
