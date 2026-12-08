import { createFileRoute } from "@tanstack/react-router";
import { asMember, jsonBody } from "@/server/api";
import * as tables from "@/server/tables";

// Rows keyed by column name.
export const Route = createFileRoute("/api/tables/$tableId/rows")({
  server: {
    handlers: {
      POST: ({ request, params }) =>
        asMember(request, async (user) => {
          const body = (await jsonBody(request)) as Record<string, unknown>;
          const input = tables.addRowsInput.parse({ ...body, tableId: params.tableId });
          const { added } = await tables.addRowsByName(user, input);
          return Response.json({ added }, { status: 201 });
        }),
    },
  },
});
