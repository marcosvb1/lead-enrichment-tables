// Shapes and constants the pages and the server share.

export const PLAIN_TYPES = ["text", "number", "url", "email"] as const;
export type PlainType = (typeof PLAIN_TYPES)[number];
export type ColumnType = PlainType | "enrichment" | "ai" | "formula";
export type TableKind = "company" | "person";
export type CellStatus =
  | "queued"
  | "running"
  | "found"
  | "not_found"
  | "skipped"
  | "error";

export const TYPE_LABELS: Record<ColumnType, string> = {
  text: "Text",
  number: "Number",
  url: "URL",
  email: "Email",
  enrichment: "Enrichment",
  ai: "AI",
  formula: "Formula",
};

export const STATUS_LABELS: Record<CellStatus, string> = {
  queued: "Queued",
  running: "Running",
  found: "Found",
  not_found: "Not found",
  skipped: "Skipped",
  error: "Error",
};

/** What feeds an enrichment: each a column of the table, or none. */
export const INPUT_ROLES = ["domain", "fullName", "company", "profileUrl"] as const;
export type InputRole = (typeof INPUT_ROLES)[number];
export const INPUT_LABELS: Record<InputRole, string> = {
  domain: "Domain",
  fullName: "Full name",
  company: "Company",
  profileUrl: "Profile URL",
};

export const DATA_POINTS = [
  "company_description",
  "industry",
  "employee_range",
  "work_email",
  "phone",
  "profile_url",
] as const;
export type DataPoint = (typeof DATA_POINTS)[number];

export const SOURCE_IDS = ["context", "exa", "serper"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];
export const SOURCE_LABELS: Record<SourceId, string> = {
  context: "Context.dev",
  exa: "Exa",
  serper: "Serper",
};

export const DATA_POINT_INFO: Record<
  DataPoint,
  {
    label: string;
    /** Any one of these groups of inputs is enough to look it up. */
    needs: InputRole[][];
    sources: SourceId[];
  }
> = {
  company_description: {
    label: "Company description",
    needs: [["domain"], ["company"]],
    sources: ["context", "exa", "serper"],
  },
  industry: {
    label: "Industry",
    needs: [["domain"], ["company"]],
    sources: ["context", "serper"],
  },
  employee_range: {
    label: "Employee range",
    needs: [["domain"], ["company"]],
    sources: ["serper", "exa"],
  },
  work_email: {
    label: "Work email",
    needs: [["fullName", "domain"]],
    sources: ["exa", "serper"],
  },
  phone: {
    label: "Phone",
    needs: [["domain"], ["fullName", "company"]],
    sources: ["context", "exa", "serper"],
  },
  profile_url: {
    label: "Profile URL",
    needs: [["profileUrl"], ["fullName"], ["company"], ["domain"]],
    sources: ["context", "exa", "serper"],
  },
};

export interface RunIf {
  columnId: string;
  op: "not_empty" | "equals";
  value?: string;
}

export interface RunRules {
  autoRun?: boolean;
  runIf?: RunIf | null;
}

export interface EnrichmentConfig extends RunRules {
  dataPoint: DataPoint;
  inputs: Partial<Record<InputRole, string>>;
  sources: SourceId[];
}

export type AiOutput = "text" | "number" | "boolean" | "list";
export const AI_OUTPUT_LABELS: Record<AiOutput, string> = {
  text: "Text",
  number: "Number",
  boolean: "Yes/No",
  list: "List",
};

export interface AiConfig extends RunRules {
  prompt: string;
  output: AiOutput;
  webResearch: boolean;
}

export const FORMULA_FNS = [
  "join",
  "upper",
  "lower",
  "extract_domain",
  "first_name",
  "last_name",
  "first_non_empty",
] as const;
export type FormulaFn = (typeof FORMULA_FNS)[number];
export const FORMULA_LABELS: Record<FormulaFn, string> = {
  join: "Join",
  upper: "Uppercase",
  lower: "Lowercase",
  extract_domain: "Extract domain",
  first_name: "First name",
  last_name: "Last name",
  first_non_empty: "First non-empty",
};

export interface FormulaConfig {
  fn: FormulaFn;
  inputs: string[];
  separator?: string;
}

export type ColumnConfig =
  | EnrichmentConfig
  | AiConfig
  | FormulaConfig
  | Record<string, never>;

/** The column names a prompt mentions as {{Name}}. */
export function promptReferences(prompt: string): string[] {
  return [...prompt.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map((m) => m[1]!);
}
