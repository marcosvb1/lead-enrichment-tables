import { useRouter } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/client/components/CopyButton";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/client/components/ui/sheet";
import { Spinner } from "@/client/components/ui/spinner";
import { errorMessage } from "@/client/lib/errors";
import { SOURCE_LABELS, STATUS_LABELS, type CellStatus, type SourceId } from "@/lib/model";
import { getCellDetail, runColumn } from "@/serverFunctions/tables";
import type { CellDetail, GridColumn } from "./types";

type Detail = CellDetail | null;

const OUTCOME_LABELS: Record<string, string> = {
  found: "Found",
  not_found: "Nothing found",
  unavailable: "Not set up",
  error: "Error",
};

export function sourceLabel(source: string | null | undefined) {
  if (!source) return "";
  if (source === "ai") return "AI model";
  if (source === "input") return "The row's own profile URL";
  return SOURCE_LABELS[source as SourceId] ?? source;
}

export function CellSheet({
  tableId,
  rowId,
  column,
  version,
  onClose,
}: {
  tableId: string;
  rowId: string;
  column: GridColumn;
  /** Changes when the grid's copy of the cell changes. */
  version: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [detail, setDetail] = useState<Detail | undefined>(undefined);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let live = true;
    void getCellDetail({ data: { tableId, rowId, columnId: column.id } }).then((found) => {
      if (live) setDetail(found as Detail);
    });
    return () => {
      live = false;
    };
  }, [tableId, rowId, column.id, version]);

  async function runAgain() {
    setRunning(true);
    try {
      await runColumn({ data: { tableId, columnId: column.id, rowIds: [rowId] } });
      await router.invalidate();
    } catch (cause) {
      toast.error(errorMessage(cause));
    } finally {
      setRunning(false);
    }
  }

  const info = (detail?.detail ? JSON.parse(detail.detail) : {}) as {
    attempts?: { source: string; outcome: string; message?: string }[];
    reasoning?: string;
    sources?: { title: string; url: string }[];
    message?: string | null;
    reason?: string;
  };
  const status = detail?.status as CellStatus | null | undefined;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent data-testid="cell-sheet" className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{column.name}</SheetTitle>
          {status ? (
            <SheetDescription render={<div />}>
              <Badge variant={status === "found" ? "success" : status === "error" ? "destructive" : "secondary"}>
                {STATUS_LABELS[status]}
              </Badge>
            </SheetDescription>
          ) : null}
        </SheetHeader>
        <div className="space-y-6 px-4 pb-6 text-sm">
          {detail === undefined ? (
            <Spinner />
          ) : (
            <>
              <section className="space-y-2">
                <p className="break-words whitespace-pre-wrap">{detail?.value || "—"}</p>
                <div className="flex gap-2">
                  {detail?.value ? <CopyButton value={detail.value} successMessage="Copied" /> : null}
                  <Button size="xs" variant="outline" data-testid="run-cell" pending={running} onClick={runAgain}>
                    <Play data-icon="inline-start" aria-hidden />
                    Run again
                  </Button>
                </div>
              </section>
              {detail?.source ? (
                <section className="space-y-1">
                  <h3 className="font-medium">Source</h3>
                  <p className="text-muted-foreground">{sourceLabel(detail.source)}</p>
                </section>
              ) : null}
              {info.reason || info.message ? (
                <p className="text-muted-foreground">{info.reason ?? info.message}</p>
              ) : null}
              {info.attempts?.length ? (
                <section className="space-y-1">
                  <h3 className="font-medium">Sources tried</h3>
                  <ol className="space-y-1">
                    {info.attempts.map((attempt, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span>{sourceLabel(attempt.source)}</span>
                        <span className="text-muted-foreground">{OUTCOME_LABELS[attempt.outcome] ?? attempt.outcome}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              ) : null}
              {info.reasoning ? (
                <section className="space-y-1">
                  <h3 className="font-medium">Reasoning</h3>
                  <p className="text-muted-foreground">{info.reasoning}</p>
                </section>
              ) : null}
              {info.sources?.length ? (
                <section className="space-y-1">
                  <h3 className="font-medium">Web results used</h3>
                  <ul className="space-y-1">
                    {info.sources.map((source) => (
                      <li key={source.url} className="truncate">
                        <a href={source.url} target="_blank" rel="noreferrer noopener" className="text-primary underline-offset-4 hover:underline">
                          {source.url}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
