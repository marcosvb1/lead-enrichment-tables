import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { SimpleSelect } from "@/client/components/SimpleSelect";
import { Button } from "@/client/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { errorMessage } from "@/client/lib/errors";
import { importCsv } from "@/serverFunctions/tables";
import { isPlain, type GridColumn } from "./types";

const NEW = "__new";
const SKIP = "__skip";

export function ImportDialog({
  tableId,
  columns,
  csv,
  onClose,
}: {
  tableId: string;
  columns: GridColumn[];
  csv: { name: string; rows: string[][] };
  onClose: () => void;
}) {
  const router = useRouter();
  const [headerRow = [], ...dataRows] = csv.rows;
  const targets = columns.filter(isPlain);
  const [mapping, setMapping] = useState(() =>
    headerRow.map((header) => targets.find((c) => c.name.toLowerCase() === header.trim().toLowerCase())?.id ?? NEW),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = [
    { value: NEW, label: "New column" },
    { value: SKIP, label: "Don't import" },
    ...targets.map((c) => ({ value: c.id, label: c.name })),
  ];

  async function submit() {
    setPending(true);
    setError(null);
    const kept = headerRow.map((header, i) => ({ header: header.trim() || `Column ${i + 1}`, target: mapping[i]!, index: i }))
      .filter((m) => m.target !== SKIP);
    try {
      const result = await importCsv({
        data: {
          tableId,
          mapping: kept.map((m) => ({ header: m.header, columnId: m.target === NEW ? null : m.target })),
          rows: dataRows.map((row) => kept.map((m) => row[m.index] ?? "")),
        },
      });
      await router.invalidate();
      toast.success(
        `Imported ${result.added} ${result.added === 1 ? "row" : "rows"}.` +
          (result.blanked ? ` ${result.blanked} values didn't fit their column's type and were left empty.` : ""),
      );
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import {csv.name}</DialogTitle>
          <DialogDescription>
            {dataRows.length === 1 ? "1 row" : `${dataRows.length} rows`}
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {headerRow.map((header, i) => (
            <li key={i} className="grid grid-cols-2 items-center gap-3">
              <span className="truncate text-sm font-medium">{header || `Column ${i + 1}`}</span>
              <SimpleSelect
                testId={`mapping-${header.trim()}`}
                label={`Column for ${header}`}
                value={mapping[i]!}
                onChange={(value) => setMapping(mapping.map((m, j) => (j === i ? value : m)))}
                options={options}
              />
            </li>
          ))}
        </ul>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} pending={pending} disabled={!dataRows.length} data-testid="import-confirm">
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
