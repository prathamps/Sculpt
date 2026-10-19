# audit

Tamper-evident audit log: every security-relevant action is chained by hash (`audit.service.ts`).

Labels already written to the log never change; asset events keep their original `image` labels through `audit-targets.ts`.
