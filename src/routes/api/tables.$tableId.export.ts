import { createFileRoute } from "@tanstack/react-router";
import { asMember } from "@/server/api";
import * as tables from "@/server/tables";

// The table as CSV. With ?columns=<ids>&filterColumn=&filterValue=&sortColumn=&sortDir=,
// only the rows and columns a grid view shows.
export const Route = createFileRoute("/api/tables/$tableId/export")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        asMember(request, async (user) => {
          const query = new URL(request.url).searchParams;
          const input = tables.exportInput.parse({
            tableId: params.tableId,
            columnIds: query.get("columns")?.split(",").filter(Boolean),
            filterColumnId: query.get("filterColumn"),
            filterValue: query.get("filterValue"),
            sortColumnId: query.get("sortColumn"),
            sortDir: query.get("sortDir"),
          });
          const { csv, filename } = await tables.exportCsv(user, input);
          return new Response(csv, {
            headers: {
              "content-type": "text/csv; charset=utf-8",
              "content-disposition": `attachment; filename="${filename}"`,
              "cache-control": "no-store",
            },
          });
        }),
    },
  },
});
