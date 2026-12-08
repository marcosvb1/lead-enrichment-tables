import { createFileRoute } from "@tanstack/react-router";
import { asMember, jsonBody } from "@/server/api";
import * as tables from "@/server/tables";

// The tables this member can open, and a new one.
export const Route = createFileRoute("/api/tables")({
  server: {
    handlers: {
      GET: ({ request }) => asMember(request, async (user) => Response.json({ tables: await tables.listTables(user) })),
      POST: ({ request }) =>
        asMember(request, async (user) => {
          const input = tables.createTableInput.parse(await jsonBody(request));
          return Response.json({ table: await tables.createTable(user, input) }, { status: 201 });
        }),
    },
  },
});
