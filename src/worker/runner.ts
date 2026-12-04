import os from "node:os";
import { q, q1 } from "../lib/db";
import { runPipeline } from "./pipeline";

const LEASE_SECONDS = Number(process.env.WORKER_LEASE_SECONDS ?? 90);
const HEARTBEAT_MS = Math.max(1000, (LEASE_SECONDS * 1000) / 4);
const POLL_MS = 2_000;
const MAX_JOBS = Math.max(1, Number(process.env.WORKER_MAX_JOBS ?? 2));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Claim the next runnable campaign. A campaign is runnable when it is queued, or "running"
 * with an expired lease (its worker crashed) — that is how interrupted jobs are recovered.
 * FOR UPDATE SKIP LOCKED lets several workers poll safely.
 */
async function claim(workerId: string) {
  return q1(
    `UPDATE campaigns SET status = 'running', locked_by = $1,
            lock_expires_at = now() + make_interval(secs => $2),
            started_at = coalesce(started_at, now()), error = NULL, updated_at = now()
     WHERE id = (
       SELECT id FROM campaigns
       WHERE status IN ('queued', 'running') AND (lock_expires_at IS NULL OR lock_expires_at < now())
       ORDER BY updated_at
       LIMIT 1
       FOR UPDATE SKIP LOCKED)
     RETURNING id, name, stage`,
    [workerId, LEASE_SECONDS],
  );
}

async function runJob(job: { id: string; name: string; stage: string }, workerId: string) {
  const log = (m: string) => console.log(`[worker ${workerId}] [${job.name}] ${m}`);
  let active = true;

  // Heartbeat: extend the lease while we hold it; notice pause/re-queue from the UI.
  const hb = setInterval(async () => {
    try {
      const row = await q1(
        `UPDATE campaigns SET lock_expires_at = now() + make_interval(secs => $3)
         WHERE id = $1 AND locked_by = $2 RETURNING status`,
        [job.id, workerId, LEASE_SECONDS],
      );
      if (!row || row.status !== "running") active = false;
    } catch (e) {
      log(`heartbeat failed: ${(e as Error).message}`);
    }
  }, HEARTBEAT_MS);

  // Also check status synchronously between batches so Pause reacts within one batch.
  let lastCheck = 0;
  let lastStatus = "running";
  const refresh = async () => {
    if (Date.now() - lastCheck < 1000) return;
    lastCheck = Date.now();
    const r = await q1(`SELECT status, locked_by FROM campaigns WHERE id = $1`, [job.id]);
    lastStatus = r?.locked_by === workerId ? r.status : "lost";
  };
  const poller = setInterval(() => refresh().catch(() => {}), 1500);

  log(`claimed (stage=${job.stage})`);
  try {
    const result = await runPipeline({
      id: job.id,
      workerId,
      shouldContinue: () => active && lastStatus === "running",
      log,
    });
    log(`finished: ${result}`);
  } catch (err) {
    const msg = (err as Error)?.message ?? String(err);
    log(`FAILED: ${msg}`);
    await q(
      `UPDATE campaigns SET status = 'failed', error = $3, updated_at = now() WHERE id = $1 AND locked_by = $2`,
      [job.id, workerId, msg.slice(0, 2000)],
    ).catch(() => {});
  } finally {
    clearInterval(hb);
    clearInterval(poller);
    // release the lease without touching status (it may have been set to paused/queued by the UI)
    await q(
      `UPDATE campaigns SET locked_by = NULL, lock_expires_at = NULL WHERE id = $1 AND locked_by = $2`,
      [job.id, workerId],
    ).catch(() => {});
  }
}

let started = false;

export function startWorker() {
  if (started) return;
  started = true;
  const workerId = `${os.hostname()}-${process.pid}`;
  let running = 0;
  console.log(`[worker ${workerId}] started (max ${MAX_JOBS} concurrent campaigns)`);

  (async () => {
    for (;;) {
      try {
        while (running < MAX_JOBS) {
          const job = await claim(workerId);
          if (!job) break;
          running++;
          runJob(job, workerId).finally(() => running--);
        }
      } catch (e) {
        console.error(`[worker] poll error: ${(e as Error).message}`);
      }
      await sleep(POLL_MS);
    }
  })();
}
