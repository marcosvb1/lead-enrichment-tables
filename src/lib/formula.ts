import type { FormulaConfig } from "./model";

/** The domain of a URL, an email address or a bare host, without www. */
export function extractDomain(value: string): string {
  const text = value.trim().toLowerCase();
  if (!text) return "";
  const at = text.lastIndexOf("@");
  if (at >= 0 && !text.includes("/")) return text.slice(at + 1);
  const host = text
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .split(/[/?#]/)[0]!
    .split("@")
    .pop()!
    .replace(/:\d+$/, "");
  return host.replace(/^www\./, "");
}

function nameParts(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

/** A formula's value from its inputs' values, in the formula's order. */
export function computeFormula(config: FormulaConfig, values: string[]): string {
  const first = values[0] ?? "";
  switch (config.fn) {
    case "join":
      return values
        .map((value) => value.trim())
        .filter(Boolean)
        .join(config.separator ?? " ");
    case "upper":
      return first.toUpperCase();
    case "lower":
      return first.toLowerCase();
    case "extract_domain":
      return extractDomain(first);
    case "first_name":
      return nameParts(first)[0] ?? "";
    case "last_name": {
      const parts = nameParts(first);
      return parts.length > 1 ? parts[parts.length - 1]! : "";
    }
    case "first_non_empty":
      return values.find((value) => value.trim() !== "")?.trim() ?? "";
  }
}
