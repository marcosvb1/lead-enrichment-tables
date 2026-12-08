import { env } from "cloudflare:workers";
import { integrationStatus } from "@every-app/sdk/server";
import { SOURCE_IDS, type SourceId } from "@/lib/model";

/** Which data sources have a key on the Gateway. */
export async function sourceStatus(): Promise<Record<SourceId, boolean>> {
  const entries = await Promise.all(
    SOURCE_IDS.map(async (id) => {
      try {
        const status = await integrationStatus({ env, provider: id });
        return [id, Boolean(status.ready)] as const;
      } catch {
        return [id, false] as const;
      }
    }),
  );
  return Object.fromEntries(entries) as Record<SourceId, boolean>;
}
