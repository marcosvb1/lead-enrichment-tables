import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "./csv";
import { computeFormula, extractDomain } from "./formula";
import { checkPlainValue, validateDataPoint } from "./validate";
import { applyView } from "./view";

describe("csv", () => {
  it("parses quotes, commas and CRLF, and writes them back", () => {
    const rows = parseCsv('Name,Note\r\n"Fundmill, Inc.","He said ""hi"""\r\nLedgerly,\r\n');
    expect(rows).toEqual([["Name", "Note"], ["Fundmill, Inc.", 'He said "hi"'], ["Ledgerly", ""]]);
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe("formulas", () => {
  it("computes each function", () => {
    expect(extractDomain("https://www.Ledgerly.io/about?x=1")).toBe("ledgerly.io");
    expect(extractDomain("ana@paysway.com")).toBe("paysway.com");
    expect(computeFormula({ fn: "join", inputs: [], separator: " - " }, ["Ana", "", "Ruiz"])).toBe("Ana - Ruiz");
    expect(computeFormula({ fn: "upper", inputs: [] }, ["ana"])).toBe("ANA");
    expect(computeFormula({ fn: "lower", inputs: [] }, ["ANA"])).toBe("ana");
    expect(computeFormula({ fn: "first_name", inputs: [] }, [" Ana Maria Ruiz "])).toBe("Ana");
    expect(computeFormula({ fn: "last_name", inputs: [] }, ["Ana Maria Ruiz"])).toBe("Ruiz");
    expect(computeFormula({ fn: "first_non_empty", inputs: [] }, ["", " ", "b@x.io"])).toBe("b@x.io");
  });
});

describe("validation", () => {
  it("checks typed columns", () => {
    expect(checkPlainValue("number", "1,200")).toEqual({ ok: true, value: "1200" });
    expect(checkPlainValue("number", "lots")).toEqual({ ok: false });
    expect(checkPlainValue("email", "not-an-email")).toEqual({ ok: false });
    expect(checkPlainValue("url", "ledgerly.io")).toEqual({ ok: true, value: "ledgerly.io" });
  });
  it("only accepts answers that fit the data point", () => {
    expect(validateDataPoint("work_email", "ana@ledgerly.io", { domain: "https://ledgerly.io" })).toBe("ana@ledgerly.io");
    expect(validateDataPoint("work_email", "ana@gmail.com", { domain: "ledgerly.io" })).toBeNull();
    expect(validateDataPoint("profile_url", "https://www.linkedin.com/company/ledgerly/?x=1", {})).toBe("https://www.linkedin.com/company/ledgerly");
    expect(validateDataPoint("profile_url", "https://example.com", {})).toBeNull();
    expect(validateDataPoint("phone", "+1 (415) 555-0100", {})).toBe("+1 (415) 555-0100");
    expect(validateDataPoint("phone", "12", {})).toBeNull();
  });
});

describe("view", () => {
  it("filters by contains and sorts numbers by value", () => {
    const rows = [{ values: { a: "US", n: "10" } }, { values: { a: "UK", n: "9" } }, { values: { a: "us", n: "" } }];
    const columns = [{ id: "a", name: "A", type: "text" as const }, { id: "n", name: "N", type: "number" as const }];
    expect(applyView(rows, columns, { filterColumnId: "a", filterValue: "us" })).toHaveLength(2);
    expect(applyView(rows, columns, { sortColumnId: "n", sortDir: "asc" }).map((r) => r.values.n)).toEqual(["9", "10", ""]);
  });
});
