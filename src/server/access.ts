import { and, eq } from "drizzle-orm";
import { isAdmin, type EveryAppUser } from "@every-app/sdk/server";
import { db } from "@/db";
import { dataTables, users } from "@/db/schema";
import { AppError, notFound } from "./errors";

export type Member = Pick<EveryAppUser, "id" | "email" | "orgId" | "orgRole">;
export type TableRow = typeof dataTables.$inferSelect;

/** The member's own record, made the first time they're seen. */
export async function ensureUser(user: Member): Promise<void> {
  await db
    .insert(users)
    .values({ id: user.id, email: user.email })
    .onConflictDoUpdate({ target: users.id, set: { email: user.email } });
}

export function canManage(user: Member, table: TableRow): boolean {
  return table.ownerId === user.id || isAdmin(user);
}

/**
 * The table, when this member may read it: its creator, or any member of
 * its organization once it's shared. `manage` also needs the creator or
 * an admin. Anything else is "not found", so private tables stay unseen.
 */
export async function tableFor(
  user: Member,
  tableId: string,
  need: "read" | "manage" = "read",
): Promise<TableRow> {
  const [table] = await db
    .select()
    .from(dataTables)
    .where(and(eq(dataTables.id, tableId), eq(dataTables.orgId, user.orgId)))
    .limit(1);
  if (!table || (table.ownerId !== user.id && !table.shared)) throw notFound();
  if (need === "manage" && !canManage(user, table)) {
    throw new AppError(403, "Only the table's creator or an admin can do that.");
  }
  return table;
}
