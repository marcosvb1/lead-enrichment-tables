import { createFileRoute } from "@tanstack/react-router";
import { asMember, jsonBody } from "@/server/api";
import * as tables from "@/server/tables";

export const Route = createFileRoute("/api/tables/$tableId")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        asMember(request, async (user) => Response.json(await tables.getTableByName(user, params.tableId))),
      // Rename or share: the creator or an admin.
      PATCH: ({ request, params }) =>
        asMember(request, async (user) => {
          const body = (await jsonBody(request)) as Record<string, unknown>;
          const input = tables.updateTableInput.parse({ ...body, tableId: params.tableId });
          const table = await tables.updateTable(user, input);
          return Response.json({ table: { id: table.id, name: table.name, shared: table.shared } });
        }),
      DELETE: ({ request, params }) =>
        asMember(request, async (user) => Response.json(await tables.deleteTable(user, params.tableId))),
    },
  },
});
