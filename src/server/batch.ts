import type { BatchItem } from "drizzle-orm/batch";
import { db } from "@/db";

/** Runs statements in D1 batches of at most 80 (D1 has no interactive transactions). */
export async function runBatch(statements: BatchItem<"sqlite">[]): Promise<void> {
  for (let i = 0; i < statements.length; i += 80) {
    const chunk = statements.slice(i, i + 80);
    await db.batch(chunk as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }
}
