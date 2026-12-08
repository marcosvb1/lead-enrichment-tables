import { env } from "cloudflare:workers";
import { aiBaseUrl, createGatewayFetch, gatewayRefusal, refusalFromError } from "@every-app/sdk/server";
import type { AiConfig } from "@/lib/model";
import { exaSearch, serperSearch, type Outcome } from "./sources";

const OUTPUT_RULES: Record<AiConfig["output"], string> = {
  text: 'a short string, or "" when you cannot tell',
  number: "a number (no units), or null when you cannot tell",
  boolean: "true or false, or null when you cannot tell",
  list: "an array of short strings, empty when you cannot tell",
};

const SETUP_FALLBACK = "Set up an AI model on your Gateway to run this column.";

/** The prompt with each {{Column}} replaced by this row's value. */
export function fillPrompt(prompt: string, valuesByName: Record<string, string>) {
  return prompt.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, name: string) => valuesByName[name.toLowerCase()] ?? "");
}

function normalise(output: AiConfig["output"], answer: unknown): string {
  if (answer === null || answer === undefined) return "";
  if (output === "boolean") {
    if (typeof answer === "boolean") return answer ? "Yes" : "No";
    const text = String(answer).trim().toLowerCase();
    if (["yes", "true"].includes(text)) return "Yes";
    if (["no", "false"].includes(text)) return "No";
    return "";
  }
  if (output === "number") {
    const number = typeof answer === "number" ? answer : Number(String(answer).replace(/[^\d.-]/g, ""));
    return Number.isFinite(number) && String(answer).trim() !== "" ? String(number) : "";
  }
  if (output === "list") {
    const items = Array.isArray(answer) ? answer : String(answer).split(/[,\n]/);
    return items.map((item) => String(item).trim()).filter(Boolean).join(", ");
  }
  return String(answer).trim();
}

function parseReply(content: string): { answer: unknown; reasoning: string } {
  const match = content.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as { answer?: unknown; reasoning?: unknown };
      return { answer: parsed.answer ?? null, reasoning: typeof parsed.reasoning === "string" ? parsed.reasoning : "" };
    } catch {
      // Not JSON after all: use the text as it is.
    }
  }
  return { answer: content.trim(), reasoning: "" };
}

interface WebUse {
  source: "exa" | "serper";
  outcome: Outcome;
}

async function research(question: string, orgId: string) {
  const used: WebUse[] = [];
  for (const [source, search] of [["exa", exaSearch], ["serper", serperSearch]] as const) {
    const found = await search(question.slice(0, 300), orgId);
    if ("unavailable" in found) {
      used.push({ source, outcome: "unavailable" });
      continue;
    }
    if ("error" in found) {
      used.push({ source, outcome: "error" });
      continue;
    }
    used.push({ source, outcome: found.results.length ? "found" : "not_found" });
    if (found.results.length) return { results: found.results.slice(0, 5), used };
  }
  return { results: [], used };
}

/** One AI cell: fills the prompt, optionally searches the web, asks the default model. */
export async function runAi(config: AiConfig, valuesByName: Record<string, string>, scope: { orgId: string }) {
  const question = fillPrompt(config.prompt, valuesByName);
  const web = config.webResearch ? await research(question, scope.orgId) : { results: [], used: [] as WebUse[] };
  const base = { webSources: web.used, sources: web.results.map(({ title, url }) => ({ title, url })) };
  const messages = [
    {
      role: "system",
      content:
        "You research companies and people for a sales team. Answer the question about one row of a table." +
        (web.results.length ? " Use the web results given; don't invent facts they don't support." : "") +
        ` Reply with JSON only: {"answer": ..., "reasoning": "one or two sentences on how you got it"}. The answer is ${OUTPUT_RULES[config.output]}.`,
    },
    {
      role: "user",
      content:
        question +
        (web.results.length
          ? "\n\nWeb results:\n" + web.results.map((r, i) => `${i + 1}. ${r.title} (${r.url})\n${r.text.slice(0, 1200)}`).join("\n\n")
          : ""),
    },
  ];
  try {
    const fetcher = createGatewayFetch({ env, for: { background: true, organizationId: scope.orgId } });
    const response = await fetcher(`${aiBaseUrl()}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "default", messages, temperature: 0 }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok) {
      const refusal = await gatewayRefusal(response);
      if (refusal?.code.includes("not_configured")) {
        const setup = refusal.setup ?? SETUP_FALLBACK;
        return { ...base, status: "error" as const, value: "", reasoning: "", message: setup, setupNeeded: setup };
      }
      return { ...base, status: "error" as const, value: "", reasoning: "", message: refusal?.message ?? `The AI model answered ${response.status}.`, setupNeeded: null };
    }
    const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const reply = parseReply(body.choices?.[0]?.message?.content ?? "");
    const value = normalise(config.output, reply.answer);
    return { ...base, status: value ? ("found" as const) : ("not_found" as const), value, reasoning: reply.reasoning, message: null, setupNeeded: null };
  } catch (error) {
    const refusal = refusalFromError(error);
    if (refusal?.code.includes("not_configured")) {
      const setup = refusal.setup ?? SETUP_FALLBACK;
      return { ...base, status: "error" as const, value: "", reasoning: "", message: setup, setupNeeded: setup };
    }
    return { ...base, status: "error" as const, value: "", reasoning: "", message: error instanceof Error ? error.message : "The AI call failed.", setupNeeded: null };
  }
}
