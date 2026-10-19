# jobs

Durable background jobs in Postgres. `job-queue.ts` claims work with `FOR UPDATE SKIP LOCKED` and leases; `worker.ts` runs handlers with heartbeats, retries and give-up hooks; `registry.ts` lists the handlers.

With `WORKER_MODE=inline` the API runs the worker itself; with `external`, `src/worker.ts` runs it as its own process.
