import { useRouter } from "@tanstack/react-router";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";
import { SimpleSelect } from "@/client/components/SimpleSelect";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Checkbox } from "@/client/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Switch } from "@/client/components/ui/switch";
import { Textarea } from "@/client/components/ui/textarea";
import { errorMessage } from "@/client/lib/errors";
import {
  AI_OUTPUT_LABELS,
  DATA_POINTS,
  DATA_POINT_INFO,
  FORMULA_FNS,
  FORMULA_LABELS,
  INPUT_LABELS,
  INPUT_ROLES,
  SOURCE_LABELS,
  TYPE_LABELS,
  type AiConfig,
  type AiOutput,
  type ColumnType,
  type DataPoint,
  type EnrichmentConfig,
  type FormulaConfig,
  type FormulaFn,
  type InputRole,
  type RunIf,
  type SourceId,
} from "@/lib/model";
import { addColumn, updateColumn } from "@/serverFunctions/tables";
import type { GridColumn } from "./types";

const NONE = "__none";
const ROLE_GUESS: Record<InputRole, RegExp> = {
  domain: /domain|website/i,
  fullName: /^(full )?name$/i,
  company: /^company( name)?$/i,
  profileUrl: /profile|linkedin/i,
};

function guessInputs(columns: GridColumn[]): Partial<Record<InputRole, string>> {
  const inputs: Partial<Record<InputRole, string>> = {};
  for (const role of INPUT_ROLES) {
    const found = columns.find((c) => ROLE_GUESS[role].test(c.name));
    if (found) inputs[role] = found.id;
  }
  return inputs;
}

function sourceList(dataPoint: DataPoint, chosen?: SourceId[]) {
  const all = DATA_POINT_INFO[dataPoint].sources;
  if (!chosen) return all.map((id) => ({ id, on: true }));
  return [
    ...chosen.filter((id) => all.includes(id)).map((id) => ({ id, on: true })),
    ...all.filter((id) => !chosen.includes(id)).map((id) => ({ id, on: false })),
  ];
}

export function ColumnDialog({
  tableId,
  columns,
  sourceReady,
  editing,
  onClose,
}: {
  tableId: string;
  columns: GridColumn[];
  sourceReady: Record<SourceId, boolean>;
  editing?: GridColumn;
  onClose: () => void;
}) {
  const router = useRouter();
  const others = columns.filter((c) => c.id !== editing?.id);
  const config = (editing?.config ?? {}) as Partial<EnrichmentConfig & AiConfig & FormulaConfig>;
  const [name, setName] = useState(editing?.name ?? "");
  const [type, setType] = useState<ColumnType>(editing?.type ?? "text");
  const [dataPoint, setDataPoint] = useState<DataPoint>((config.dataPoint as DataPoint) ?? "company_description");
  const [inputs, setInputs] = useState<Partial<Record<InputRole, string>>>(
    (config.inputs as Partial<Record<InputRole, string>>) ?? guessInputs(others),
  );
  const [sources, setSources] = useState(() => sourceList(dataPoint, config.sources as SourceId[] | undefined));
  const [prompt, setPrompt] = useState(config.prompt ?? "");
  const [output, setOutput] = useState<AiOutput>(config.output ?? "text");
  const [webResearch, setWebResearch] = useState(config.webResearch ?? false);
  const [fn, setFn] = useState<FormulaFn>((config.fn as FormulaFn) ?? "join");
  const [formulaInputs, setFormulaInputs] = useState<string[]>((config.inputs as string[] | undefined) ?? []);
  const [separator, setSeparator] = useState(config.separator ?? " ");
  const [autoRun, setAutoRun] = useState(config.autoRun ?? false);
  const [runIf, setRunIf] = useState<RunIf | null>(config.runIf ?? null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runnable = type === "enrichment" || type === "ai";
  const columnOptions = others.map((c) => ({ value: c.id, label: c.name }));

  function buildColumn() {
    const rules = { autoRun, runIf: runIf && runIf.columnId ? runIf : null };
    if (type === "enrichment") {
      return {
        type,
        config: {
          dataPoint,
          inputs: Object.fromEntries(Object.entries(inputs).filter(([, v]) => v)),
          sources: sources.filter((s) => s.on).map((s) => s.id),
          ...rules,
        },
      } as const;
    }
    if (type === "ai") return { type, config: { prompt, output, webResearch, ...rules } } as const;
    if (type === "formula") {
      const ordered = others.filter((c) => formulaInputs.includes(c.id)).map((c) => c.id);
      return { type, config: { fn, inputs: ordered, ...(fn === "join" ? { separator } : {}) } } as const;
    }
    return { type } as const;
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const column = buildColumn();
      if (editing) {
        await updateColumn({ data: { tableId, columnId: editing.id, name, column } });
      } else {
        await addColumn({ data: { tableId, name, column } });
      }
      await router.invalidate();
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
      setPending(false);
    }
  }

  function move(index: number, by: -1 | 1) {
    const next = [...sources];
    const target = index + by;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    setSources(next);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.name}` : "Add column"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="column-name">Column name</Label>
            <Input id="column-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
          </div>
          {editing ? null : (
            <div className="space-y-2">
              <Label htmlFor="column-type">Type</Label>
              <SimpleSelect
                id="column-type"
                testId="column-type"
                value={type}
                onChange={(value) => setType(value as ColumnType)}
                options={(Object.keys(TYPE_LABELS) as ColumnType[]).map((value) => ({ value, label: TYPE_LABELS[value] }))}
              />
            </div>
          )}

          {type === "enrichment" ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="enrich-data-point">Find</Label>
                <SimpleSelect
                  id="enrich-data-point"
                  testId="enrich-data-point"
                  value={dataPoint}
                  onChange={(value) => {
                    setDataPoint(value as DataPoint);
                    setSources(sourceList(value as DataPoint));
                  }}
                  options={DATA_POINTS.map((value) => ({ value, label: DATA_POINT_INFO[value].label }))}
                />
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Look up with</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {INPUT_ROLES.map((role) => (
                    <div key={role} className="space-y-1">
                      <Label htmlFor={`input-${role}`} className="text-xs text-muted-foreground">
                        {INPUT_LABELS[role]}
                      </Label>
                      <SimpleSelect
                        id={`input-${role}`}
                        testId={`input-${role}`}
                        value={inputs[role] ?? NONE}
                        onChange={(value) => setInputs({ ...inputs, [role]: value === NONE ? undefined : value })}
                        options={[{ value: NONE, label: "None" }, ...columnOptions]}
                      />
                    </div>
                  ))}
                </div>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Sources, tried in order</legend>
                <ol className="divide-y divide-border rounded-lg border border-border">
                  {sources.map((source, index) => (
                    <li key={source.id} data-testid="source-item" className="flex items-center gap-3 px-3 py-2">
                      <Checkbox
                        checked={source.on}
                        aria-label={`Use ${SOURCE_LABELS[source.id]}`}
                        onCheckedChange={(on) =>
                          setSources(sources.map((s) => (s.id === source.id ? { ...s, on: Boolean(on) } : s)))
                        }
                      />
                      <span className="flex-1 text-sm">{SOURCE_LABELS[source.id]}</span>
                      {sourceReady[source.id] ? null : <Badge variant="outline">Not set up</Badge>}
                      <Button type="button" size="icon-xs" variant="ghost" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
                        <ArrowUp aria-hidden />
                      </Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label="Move down" disabled={index === sources.length - 1} onClick={() => move(index, 1)}>
                        <ArrowDown aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ol>
              </fieldset>
            </>
          ) : null}

          {type === "ai" ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="ai-prompt">Prompt</Label>
                <Textarea
                  id="ai-prompt"
                  data-testid="ai-prompt"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={4}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  Put a column name in double braces, like {"{{"}
                  {others[0]?.name ?? "Domain"}
                  {"}}"}, to use each row's value.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="ai-output">Answer</Label>
                  <SimpleSelect
                    id="ai-output"
                    testId="ai-output"
                    value={output}
                    onChange={(value) => setOutput(value as AiOutput)}
                    options={(Object.keys(AI_OUTPUT_LABELS) as AiOutput[]).map((value) => ({ value, label: AI_OUTPUT_LABELS[value] }))}
                  />
                </div>
                <Label className="mt-6 font-normal">
                  <Switch data-testid="ai-web" checked={webResearch} onCheckedChange={setWebResearch} />
                  Research the web
                </Label>
              </div>
            </>
          ) : null}

          {type === "formula" ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="formula-fn">Function</Label>
                <SimpleSelect
                  id="formula-fn"
                  testId="formula-fn"
                  value={fn}
                  onChange={(value) => setFn(value as FormulaFn)}
                  options={FORMULA_FNS.map((value) => ({ value, label: FORMULA_LABELS[value] }))}
                />
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">
                  {fn === "join" || fn === "first_non_empty" ? "Columns" : "Column"}
                </legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {others.map((c) => (
                    <Label key={c.id} className="font-normal">
                      <Checkbox
                        data-testid={`formula-input-${c.name}`}
                        checked={formulaInputs.includes(c.id)}
                        onCheckedChange={(on) =>
                          setFormulaInputs(on ? [...formulaInputs, c.id] : formulaInputs.filter((id) => id !== c.id))
                        }
                      />
                      {c.name}
                    </Label>
                  ))}
                </div>
              </fieldset>
              {fn === "join" ? (
                <div className="space-y-2">
                  <Label htmlFor="formula-separator">Separator</Label>
                  <Input id="formula-separator" value={separator} onChange={(e) => setSeparator(e.target.value)} maxLength={10} className="w-24" />
                </div>
              ) : null}
            </>
          ) : null}

          {runnable ? (
            <fieldset className="space-y-3 rounded-lg border border-border p-3">
              <legend className="px-1 text-sm font-medium">When it runs</legend>
              <Label className="font-normal">
                <Switch data-testid="auto-run" checked={autoRun} onCheckedChange={setAutoRun} />
                Run when rows are added or inputs change
              </Label>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr]">
                <SimpleSelect
                  testId="run-if-column"
                  label="Only run when"
                  value={runIf?.columnId ?? NONE}
                  onChange={(value) =>
                    setRunIf(value === NONE ? null : { columnId: value, op: runIf?.op ?? "not_empty", value: runIf?.value })
                  }
                  options={[{ value: NONE, label: "Every row" }, ...columnOptions]}
                />
                {runIf ? (
                  <SimpleSelect
                    testId="run-if-op"
                    label="Condition"
                    className="w-full sm:w-36"
                    value={runIf.op}
                    onChange={(value) => setRunIf({ ...runIf, op: value as RunIf["op"] })}
                    options={[
                      { value: "not_empty", label: "is not empty" },
                      { value: "equals", label: "equals" },
                    ]}
                  />
                ) : null}
                {runIf?.op === "equals" ? (
                  <Input
                    aria-label="Value"
                    data-testid="run-if-value"
                    value={runIf.value ?? ""}
                    onChange={(e) => setRunIf({ ...runIf, value: e.target.value })}
                  />
                ) : null}
              </div>
            </fieldset>
          ) : null}

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" pending={pending} data-testid="column-save">
              {editing ? "Save" : "Add column"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
