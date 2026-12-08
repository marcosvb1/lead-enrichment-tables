import { env } from "cloudflare:workers";
import { gatewayRefusal, integrationFetch } from "@every-app/sdk/server";
import { extractDomain } from "@/lib/formula";
import { SOURCE_LABELS, type DataPoint, type EnrichmentConfig, type InputRole, type SourceId, type TableKind } from "@/lib/model";
import { validateDataPoint } from "@/lib/validate";

export type Inputs = Partial<Record<InputRole, string>>;
export type Outcome = "found" | "not_found" | "unavailable" | "error";
export interface Attempt {
  source: SourceId;
  outcome: Outcome;
  message?: string;
}

/** A source answered with candidates, or couldn't be reached. */
type Answer = { candidates: string[] } | { unavailable: true } | { error: string };

const TIMEOUT_MS = 30_000;

async function call(source: SourceId, orgId: string, url: string, body: unknown): Promise<{ ok: true; body: unknown } | Exclude<Answer, { candidates: string[] }>> {
  const fetcher = integrationFetch({ env, provider: source, for: { background: true, organizationId: orgId } });
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    return { error: `${SOURCE_LABELS[source]} didn't answer (${error instanceof Error ? error.message : "network error"}).` };
  }
  const refusal = await gatewayRefusal(response.clone());
  if (refusal) {
    if (refusal.code.includes("not_configured") || refusal.code === "capability_not_requested") return { unavailable: true };
    return { error: refusal.message };
  }
  if (response.status === 404 || response.status === 422) return { ok: true, body: null };
  if (!response.ok) return { error: `${SOURCE_LABELS[source]} answered ${response.status}.` };
  return { ok: true, body: await response.json().catch(() => null) };
}

const EMAILS = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const PHONES = /\+?\d[\d\s().-]{6,18}\d/g;
const EMPLOYEES = /(\d[\d,]*\s*(?:-|–|to)\s*\d[\d,]*|\d[\d,]*\+?)\s+employees/i;

function linkedinFrom(urls: string[], person: boolean) {
  return urls.filter((url) => (person ? /linkedin\.com\/in\//i : /linkedin\.com\/company\//i).test(url));
}

function textCandidates(dataPoint: DataPoint, texts: string[], urls: string[], person: boolean, inputs: Inputs): string[] {
  switch (dataPoint) {
    case "profile_url":
      return linkedinFrom(urls, person);
    case "work_email": {
      const found = texts.flatMap((t) => t.match(EMAILS) ?? []);
      const name = (inputs.fullName ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      return found.sort((a, b) => Number(name.some((n) => b.toLowerCase().includes(n))) - Number(name.some((n) => a.toLowerCase().includes(n))));
    }
    case "phone":
      return texts.flatMap((t) => t.match(PHONES) ?? []);
    case "employee_range":
      return texts.map((t) => t.match(EMPLOYEES)?.[1] ?? "").filter(Boolean);
    case "company_description":
      return texts.map((t) => t.replace(/\s+/g, " ").trim().slice(0, 400));
    case "industry":
      return [];
  }
}

function query(dataPoint: DataPoint, inputs: Inputs, person: boolean) {
  const who = person ? [inputs.fullName, inputs.company ?? inputs.domain] : [inputs.company ?? inputs.domain];
  const subject = who.filter(Boolean).join(" ");
  switch (dataPoint) {
    case "profile_url":
      return `${subject} LinkedIn ${person ? "profile" : "company page"}`;
    case "work_email":
      return `${inputs.fullName} email ${inputs.domain ? extractDomain(inputs.domain) : ""}`.trim();
    case "phone":
      return `${subject} phone number`;
    case "employee_range":
      return `${subject} number of employees`;
    case "company_description":
      return `${subject} ${inputs.domain ? extractDomain(inputs.domain) : ""} company overview`.trim();
    case "industry":
      return `${subject} industry`;
  }
}

async function context(dataPoint: DataPoint, inputs: Inputs, _person: boolean, orgId: string): Promise<Answer> {
  if (!inputs.domain) return { candidates: [] };
  const answer = await call("context", orgId, "https://api.context.dev/v1/brand/retrieve", {
    type: "by_domain",
    domain: extractDomain(inputs.domain),
  });
  if (!("ok" in answer)) return answer;
  const brand = (answer.body as { brand?: Record<string, unknown> } | null)?.brand;
  if (!brand) return { candidates: [] };
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  switch (dataPoint) {
    case "company_description":
      return { candidates: [str(brand.description)] };
    case "industry": {
      const eic = (brand.industries as { eic?: { industry?: string; subindustry?: string }[] } | null)?.eic ?? [];
      return { candidates: eic.map((e) => [e.industry, e.subindustry].filter(Boolean).join(" · ")) };
    }
    case "phone":
      return { candidates: [str(brand.phone)] };
    case "profile_url": {
      const socials = (brand.socials as { type?: string; url?: string }[] | undefined) ?? [];
      return { candidates: socials.filter((s) => s.type === "linkedin").map((s) => str(s.url)) };
    }
    default:
      return { candidates: [] };
  }
}

/** Exa web search: the top results' text. Also used for AI web research. */
export async function exaSearch(q: string, orgId: string) {
  const answer = await call("exa", orgId, "https://api.exa.ai/search", {
    query: q,
    numResults: 5,
    contents: { text: { maxCharacters: 1500 } },
  });
  if (!("ok" in answer)) return answer;
  const results = ((answer.body as { results?: { title?: string; url?: string; text?: string }[] } | null)?.results ?? [])
    .filter((r) => typeof r.url === "string")
    .map((r) => ({ title: r.title ?? r.url!, url: r.url!, text: r.text ?? "" }));
  return { results };
}

/** Serper Google search: knowledge panel and organic results. */
export async function serperSearch(q: string, orgId: string) {
  const answer = await call("serper", orgId, "https://google.serper.dev/search", { q, num: 10 });
  if (!("ok" in answer)) return answer;
  const body = (answer.body ?? {}) as {
    knowledgeGraph?: { description?: string; type?: string; attributes?: Record<string, string> };
    organic?: { title?: string; link?: string; snippet?: string }[];
  };
  const results = (body.organic ?? [])
    .filter((r) => typeof r.link === "string")
    .map((r) => ({ title: r.title ?? r.link!, url: r.link!, text: r.snippet ?? "" }));
  return { results, knowledge: body.knowledgeGraph ?? null };
}

async function exa(dataPoint: DataPoint, inputs: Inputs, person: boolean, orgId: string): Promise<Answer> {
  const found = await exaSearch(query(dataPoint, inputs, person), orgId);
  if (!("results" in found)) return found;
  let results = found.results;
  if (dataPoint === "company_description" && inputs.domain) {
    const domain = extractDomain(inputs.domain);
    results = [...results].sort((a, b) => Number(extractDomain(b.url).endsWith(domain)) - Number(extractDomain(a.url).endsWith(domain)));
  }
  return { candidates: textCandidates(dataPoint, results.map((r) => r.text), results.map((r) => r.url), person, inputs) };
}

async function serper(dataPoint: DataPoint, inputs: Inputs, person: boolean, orgId: string): Promise<Answer> {
  const found = await serperSearch(query(dataPoint, inputs, person), orgId);
  if (!("results" in found)) return found;
  const knowledge = found.knowledge;
  const attributes = knowledge?.attributes ?? {};
  const fromPanel: Partial<Record<DataPoint, string[]>> = {
    company_description: [knowledge?.description ?? ""],
    industry: [attributes["Industry"] ?? "", knowledge?.type ?? ""],
    employee_range: [attributes["Number of employees"] ?? ""],
    phone: [attributes["Phone"] ?? "", attributes["Customer service"] ?? ""],
  };
  const texts = found.results.map((r) => r.text);
  return {
    candidates: [
      ...(fromPanel[dataPoint] ?? []),
      ...textCandidates(dataPoint, texts, found.results.map((r) => r.url), person, inputs),
    ],
  };
}

const ADAPTERS: Record<SourceId, (d: DataPoint, i: Inputs, person: boolean, orgId: string) => Promise<Answer>> = {
  context,
  exa,
  serper,
};

/**
 * The waterfall: each source in order until one gives a value that passes
 * the data point's check. Later sources are never called.
 */
export async function runWaterfall(
  config: EnrichmentConfig,
  inputs: Inputs,
  kind: TableKind,
  scope: { orgId: string },
) {
  const person = kind === "person" || Boolean(inputs.fullName);
  if (config.dataPoint === "profile_url" && inputs.profileUrl) {
    const given = validateDataPoint("profile_url", inputs.profileUrl, inputs);
    if (given) return { status: "found" as const, value: given, source: "input", attempts: [] as Attempt[] };
  }
  const attempts: Attempt[] = [];
  for (const source of config.sources) {
    const answer = await ADAPTERS[source](config.dataPoint, inputs, person, scope.orgId);
    if ("unavailable" in answer) {
      attempts.push({ source, outcome: "unavailable", message: "Not set up on the Gateway." });
      continue;
    }
    if ("error" in answer) {
      attempts.push({ source, outcome: "error", message: answer.error });
      continue;
    }
    const value = answer.candidates.map((c) => validateDataPoint(config.dataPoint, c, inputs)).find(Boolean);
    if (value) {
      attempts.push({ source, outcome: "found" });
      return { status: "found" as const, value, source, attempts };
    }
    attempts.push({ source, outcome: "not_found" });
  }
  const allErrors = attempts.length > 0 && attempts.every((a) => a.outcome === "error");
  return { status: allErrors ? ("error" as const) : ("not_found" as const), value: "", source: null, attempts };
}
