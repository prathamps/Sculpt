# agents

AI agents as project members. People mention `@handle` in a comment and the agent looks, replies and proposes edits; it can never accept, upload or delete.

Entry: `agents.routes.ts`. A mention becomes an `AgentRun` (`agent-mentions.ts` → `agent-runs.service.ts`). HOSTED runs execute in the job worker (`agent-run.job.ts` → `hosted-runner.ts`, Anthropic API with the owner's key); LOCAL runs are claimed by `apps/agent-bridge`, which runs Claude Code.

Every run gets a `sculpt_agt_` token (`agent-run-tokens.ts`) that works only while the run is RUNNING, with read and feedback scopes, so agents go through the same REST authorization, audit and realtime paths as people.
