import tanstackEntry from "@tanstack/react-start/server-entry";
import { everyApp } from "@every-app/sdk/server";
import { failJob, processJob, type CellJob } from "./server/runs";

// everyApp() verifies the identity the Gateway sent before any request reaches
// the app (a request from anywhere else is a 401).
const app = everyApp<Env>(async (request) => tanstackEntry.fetch(request));

export default {
  ...app,
  // One message per cell of a run (src/server/runs.ts).
  async queue(batch: MessageBatch<CellJob>) {
    for (const message of batch.messages) {
      try {
        await processJob(message.body);
        message.ack();
      } catch (error) {
        console.error("cell run failed", error);
        if (message.attempts >= 3) {
          await failJob(message.body, "This cell couldn't be run. Try again.").catch(() => {});
          message.ack();
        } else message.retry({ delaySeconds: 2 });
      }
    }
  },
};
