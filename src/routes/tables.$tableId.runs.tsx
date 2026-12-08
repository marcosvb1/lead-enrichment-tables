import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/client/components/AppShell";
import { BackLink } from "@/client/components/BackLink";
import { EmptyState } from "@/client/components/EmptyState";
import { PageHeader } from "@/client/components/PageHeader";
import { Badge } from "@/client/components/ui/badge";
import { sourceLabel } from "@/client/grid/CellSheet";
import { getRuns } from "@/serverFunctions/tables";

export const Route = createFileRoute("/tables/$tableId/runs")({
  loader: ({ params }) => getRuns({ data: { tableId: params.tableId } }),
  head: () => ({ meta: [{ title: "Run history · Lead Enrichment Tables" }] }),
  component: RunsPage,
});

interface Counts {
  source: string;
  found: number;
  notFound: number;
  skipped: number;
  errors: number;
}

const label = (source: string) => (source ? sourceLabel(source) : "Not sent to a source");

function CountCells({ counts }: { counts: Counts }) {
  return (
    <>
      <td className="px-3 py-2 text-right tabular-nums" data-testid="count-found">{counts.found}</td>
      <td className="px-3 py-2 text-right tabular-nums" data-testid="count-not-found">{counts.notFound}</td>
      <td className="px-3 py-2 text-right tabular-nums" data-testid="count-skipped">{counts.skipped}</td>
      <td className="px-3 py-2 text-right tabular-nums" data-testid="count-errors">{counts.errors}</td>
    </>
  );
}

function CountHead({ first }: { first: string }) {
  return (
    <thead className="border-b border-border bg-muted/40 text-left">
      <tr>
        <th className="px-3 py-2 font-medium">{first}</th>
        <th className="px-3 py-2 text-right font-medium">Found</th>
        <th className="px-3 py-2 text-right font-medium">Not found</th>
        <th className="px-3 py-2 text-right font-medium">Skipped</th>
        <th className="px-3 py-2 text-right font-medium">Errors</th>
      </tr>
    </thead>
  );
}

function RunsPage() {
  const data = Route.useLoaderData();
  const { tableId } = Route.useParams();
  if (!data.found) {
    return (
      <AppShell>
        <PageHeader title="Table not found" backLink={<BackLink to="/">Tables</BackLink>} />
        <div data-testid="table-not-found">
          <EmptyState kind="error" title="This table doesn't exist or isn't shared with you." />
        </div>
      </AppShell>
    );
  }
  return (
    <AppShell>
      <PageHeader
        backLink={<BackLink to="/tables/$tableId" params={{ tableId }}>{data.table.name}</BackLink>}
        title="Run history"
      />
      {data.runs.length === 0 ? (
        <EmptyState title="No runs yet" description="Runs of enrichment and AI columns appear here." />
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Use by source</h2>
            <div className="overflow-x-auto rounded-lg border border-border bg-card">
              <table className="w-full text-sm">
                <CountHead first="Source" />
                <tbody>
                  {data.usage.map((counts) => (
                    <tr key={counts.source} data-testid={`usage-${counts.source || "none"}`} className="border-b border-border last:border-0">
                      <td className="px-3 py-2">{label(counts.source)}</td>
                      <CountCells counts={counts} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Runs</h2>
            <ul className="space-y-3">
              {data.runs.map((run) => (
                <li key={run.id} data-testid="run-item" className="space-y-2 rounded-lg border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{run.columnName}</span>
                    <Badge variant="secondary">{run.trigger === "auto" ? "Automatic" : "Manual"}</Badge>
                    <span className="text-sm text-muted-foreground">
                      {run.cellCount === 1 ? "1 cell" : `${run.cellCount} cells`} · {run.userEmail} ·{" "}
                      {new Date(`${run.startedAt.replace(" ", "T")}Z`).toLocaleString()}
                    </span>
                  </div>
                  {run.counts.length ? (
                    <table className="w-full text-sm">
                      <CountHead first="Source" />
                      <tbody>
                        {run.counts.map((counts) => (
                          <tr key={counts.source} className="border-b border-border last:border-0">
                            <td className="px-3 py-2">{label(counts.source)}</td>
                            <CountCells counts={counts} />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </AppShell>
  );
}
