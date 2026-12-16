import { describe, expect, it } from "vitest";
import { compareResultValues } from "@/lib/result-table-sorting";

describe("result table percentage sorting", () => {
  it("compares explicit percentages numerically and preserves equivalent ties", () => {
    expect(compareResultValues("10%", "2%", "ascending", "margem%")).toBeGreaterThan(0);
    expect(compareResultValues("0,50%", 0.005, "ascending", "margem%")).toBe(0);
    expect(compareResultValues("(0,50%)", "2%", "descending", "margem%")).toBeGreaterThan(0);
  });

  it("sorts ordinary numeric fields containing perc without percentage scaling", () => {
    expect(compareResultValues(0.5, 2, "ascending", "margem_percurso")).toBeLessThan(0);
    expect(compareResultValues(0.5, 2, "descending", "margem_percurso")).toBeGreaterThan(0);
    expect(compareResultValues(0.5, 2, "ascending", "margem_perc")).toBeGreaterThan(0);
  });

  it("does not coerce codes, rankings, currency or malformed percentages", () => {
    expect(compareResultValues("10", "2", "ascending", "codigo")).toBeLessThan(0);
    expect(compareResultValues("1%", 1, "ascending", "ranking_perc")).toBeGreaterThan(0);
    expect(compareResultValues("R$ 50%", 0.5, "ascending", "margem%")).toBeGreaterThan(0);
    expect(compareResultValues("inválido%", 0.5, "ascending", "margem%")).toBeGreaterThan(0);
  });
});
