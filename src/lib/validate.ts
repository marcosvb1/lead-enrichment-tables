import { extractDomain } from "./formula";
import type { DataPoint } from "./model";

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/** A plain column's value, normalised, or an error to show. */
export function checkPlainValue(
  type: string,
  value: string,
): { ok: true; value: string } | { ok: false } {
  const text = value.trim();
  if (!text) return { ok: true, value: "" };
  if (type === "number") {
    const number = Number(text.replaceAll(",", ""));
    return Number.isFinite(number) ? { ok: true, value: String(number) } : { ok: false };
  }
  if (type === "email") return EMAIL.test(text) ? { ok: true, value: text } : { ok: false };
  if (type === "url") {
    const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
    try {
      const url = new URL(withScheme);
      return url.hostname.includes(".") ? { ok: true, value: text } : { ok: false };
    } catch {
      return { ok: false };
    }
  }
  return { ok: true, value };
}

/**
 * Whether a source's answer is good enough to stop the waterfall. Returns
 * the cleaned value or null.
 */
export function validateDataPoint(
  dataPoint: DataPoint,
  raw: string | null | undefined,
  context: { domain?: string },
): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  switch (dataPoint) {
    case "company_description":
      return value.length >= 20 ? value.slice(0, 600) : null;
    case "industry":
      return value.length <= 80 ? value : null;
    case "employee_range":
      return /\d/.test(value) && value.length <= 40 ? value : null;
    case "work_email": {
      if (!EMAIL.test(value)) return null;
      const domain = context.domain ? extractDomain(context.domain) : "";
      return !domain || value.toLowerCase().endsWith(`@${domain}`) ? value.toLowerCase() : null;
    }
    case "phone": {
      const digits = value.replace(/\D/g, "");
      return digits.length >= 7 && digits.length <= 15 && /^[+\d\s().-]+$/.test(value) ? value : null;
    }
    case "profile_url":
      return /^https:\/\/([a-z]+\.)?linkedin\.com\/(in|company)\/[^/?#\s]+/i.test(value)
        ? value.replace(/[?#].*$/, "").replace(/\/$/, "")
        : null;
  }
}
