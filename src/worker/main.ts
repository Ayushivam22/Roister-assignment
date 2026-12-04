import "../lib/load-env";
import { startWorker } from "./runner";

startWorker();

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    // Leases expire on their own; another worker (or this one after restart) resumes from the last batch.
    console.log(`[worker] ${sig} received, exiting`);
    process.exit(0);
  });
}
