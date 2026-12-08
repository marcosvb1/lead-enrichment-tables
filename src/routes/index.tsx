import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Building2, Plus, Users } from "lucide-react";
import { useState } from "react";
import { AppShell } from "@/client/components/AppShell";
import { EmptyState } from "@/client/components/EmptyState";
import { PageHeader } from "@/client/components/PageHeader";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/client/components/ui/radio-group";
import { errorMessage } from "@/client/lib/errors";
import { createTable, getTables } from "@/serverFunctions/tables";

export const Route = createFileRoute("/")({
  loader: () => getTables(),
  head: () => ({ meta: [{ title: "Tables · Lead Enrichment Tables" }] }),
  component: TablesPage,
});

function TablesPage() {
  const tables = Route.useLoaderData();
  const [creating, setCreating] = useState(false);
  const newButton = (
    <Button data-testid="new-table-button" onClick={() => setCreating(true)}>
      <Plus data-icon="inline-start" aria-hidden />
      New table
    </Button>
  );
  return (
    <AppShell>
      <PageHeader title="Tables" actions={tables.length ? newButton : null} />
      {tables.length === 0 ? (
        <div data-testid="tables-empty">
          <EmptyState
            title="No tables yet"
            description="Create a table of companies or people, then import a CSV or add rows."
            action={newButton}
          />
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {tables.map((table) => {
            const Icon = table.kind === "company" ? Building2 : Users;
            return (
              <li key={table.id}>
                <Link
                  to="/tables/$tableId"
                  params={{ tableId: table.id }}
                  data-testid="table-card"
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                >
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{table.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {table.kind === "company" ? "Companies" : "People"} ·{" "}
                      {table.rowCount === 1 ? "1 row" : `${table.rowCount} rows`}
                      {table.isOwner ? null : ` · ${table.ownerEmail ?? "Another member"}`}
                    </p>
                  </div>
                  {table.shared ? <Badge variant="secondary">Shared</Badge> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {creating ? <CreateTableDialog onClose={() => setCreating(false)} /> : null}
    </AppShell>
  );
}

function CreateTableDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"company" | "person">("company");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const table = await createTable({ data: { name, kind } });
      await navigate({ to: "/tables/$tableId", params: { tableId: table.id } });
    } catch (cause) {
      setError(errorMessage(cause));
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>New table</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="table-name">Name</Label>
            <Input id="table-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
          </div>
          <div className="space-y-2">
            <Label>Rows are</Label>
            <RadioGroup value={kind} onValueChange={(value) => setKind(value as "company" | "person")} className="flex gap-6">
              <Label className="font-normal">
                <RadioGroupItem value="company" /> Companies
              </Label>
              <Label className="font-normal">
                <RadioGroupItem value="person" /> People
              </Label>
            </RadioGroup>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" pending={pending} data-testid="create-table-submit">
              Create table
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
