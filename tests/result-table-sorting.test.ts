import { describe, expect, it } from "vitest";
import { compareResultValues } from "@/lib/result-table-sorting";

describe("missing result values", () => {
  it.each(["ascending", "descending"] as const)("keeps empty cells last in %s order", (direction) => {
    for (const column of ["nome", "valor_rs", "margem_perc", "ranking"]) {
      for (const missing of ["", null, undefined]) {
        expect(compareResultValues(missing, "A", direction, column)).toBeGreaterThan(0);
        expect(compareResultValues("A", missing, direction, column)).toBeLessThan(0);
        expect(compareResultValues(missing, "", direction, column)).toBe(0);
      }
      expect(compareResultValues("", 0, direction, column)).toBeGreaterThan(0);
    }
    // Whitespace is displayed as text, not as the empty-cell placeholder.
    expect(compareResultValues(" ", "", direction, "nome")).toBeLessThan(0);
  });
});

describe("result table percentage sorting", () => {
  it("compares numeric percurso values without scaling them as percentages", () => {
    expect(compareResultValues(0.5, 2, "ascending", "margem_percurso")).toBeLessThan(0);
    expect(compareResultValues(0.5, 2, "descending", "margem_percurso")).toBeGreaterThan(0);
    expect(compareResultValues(0.5, 2, "ascending", "margem_perc")).toBeGreaterThan(0);
  });

  it("compares explicit percentages numerically and preserves equivalent ties", () => {
    expect(compareResultValues("10%", "2%", "ascending", "margem%")).toBeGreaterThan(0);
    expect(compareResultValues("0,50%", 0.005, "ascending", "margem%")).toBe(0);
    expect(compareResultValues("(0,50%)", "2%", "descending", "margem%")).toBeGreaterThan(0);
  });

  it("does not coerce codes, rankings, currency or malformed percentages", () => {
    expect(compareResultValues("10", "2", "ascending", "codigo")).toBeLessThan(0);
    expect(compareResultValues("1%", 1, "ascending", "ranking_perc")).toBeGreaterThan(0);
    expect(compareResultValues("R$ 50%", 0.5, "ascending", "margem%")).toBeGreaterThan(0);
    expect(compareResultValues("inválido%", 0.5, "ascending", "margem%")).toBeGreaterThan(0);
  });

  it("sorts explicitly formatted currency in monetary columns by amount", () => {
    expect(compareResultValues("R$ 10,00", "R$ 2,00", "ascending", "valor_rs")).toBeGreaterThan(0);
    expect(compareResultValues("R$ 2,00", 2, "ascending", "valor_RS")).toBe(0);
    expect(compareResultValues("(R$ 10,00)", -2, "descending", "valor_rs")).toBeGreaterThan(0);
    expect(compareResultValues(null, "R$ 2,00", "descending", "valor_rs")).toBeGreaterThan(0);
  });

  it("sorts valid textual ranking positions numerically alongside numeric ranks", () => {
    expect(compareResultValues("10", "2", "ascending", "ranking_geral")).toBeGreaterThan(0);
    expect(compareResultValues("10", 2, "descending", "ranking_geral")).toBeLessThan(0);
    expect(compareResultValues("1,0", 1, "ascending", "ranking_perc")).toBe(0);
    expect(compareResultValues(null, "1", "descending", "ranking_geral")).toBeGreaterThan(0);
    expect(compareResultValues("1%", 1, "ascending", "ranking_geral")).toBeGreaterThan(0);
    expect(compareResultValues("R$ 1", 1, "ascending", "ranking_geral")).toBeGreaterThan(0);
    expect(compareResultValues("1,5", 1, "ascending", "ranking_geral")).toBeGreaterThan(0);
    expect(compareResultValues("10", "2", "ascending", "codigo")).toBeLessThan(0);
  });

  it("treats invalid numeric ranks like invalid textual ranks", () => {
    for (const invalid of [0, -2, 0.5, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      for (const direction of ["ascending", "descending"] as const) {
        const expectedSign = direction === "ascending" ? 1 : -1;
        expect(Math.sign(compareResultValues(invalid, 1, direction, "ranking_geral"))).toBe(expectedSign);
        expect(Math.sign(compareResultValues(String(invalid), 1, direction, "ranking_geral"))).toBe(expectedSign);
        expect(Math.sign(compareResultValues(1, invalid, direction, "ranking_geral"))).toBe(-expectedSign);
      }
    }
    expect(compareResultValues(2, "10", "ascending", "ranking_geral")).toBeLessThan(0);
    expect(compareResultValues(0.5, 1, "ascending", "valor")).toBeLessThan(0);
  });

  it("does not coerce unmarked, contradictory, malformed or ranking strings as currency", () => {
    expect(compareResultValues("10", "2", "ascending", "valor_rs")).toBeLessThan(0);
    expect(compareResultValues("R$ 10", "R$ 2", "ascending", "codigo")).toBeLessThan(0);
    expect(compareResultValues("R$ 10", "R$ 2", "ascending", "ranking_valor_rs")).toBeLessThan(0);
    expect(compareResultValues("R$ 10%", 2, "ascending", "valor_rs")).toBeGreaterThan(0);
    expect(compareResultValues("R$ inválido", 2, "ascending", "valor_rs")).toBeGreaterThan(0);
  });
});

describe("currency columns with surrounding whitespace", () => {
  it("sorts currency strings and numbers as amounts, not as text or percentages", () => {
    for (const column of [" valor_rs ", " variancia_perc_RS "]) {
      expect(compareResultValues("R$ 10,00", "R$ 2,00", "ascending", column)).toBeGreaterThan(0);
      expect(compareResultValues("R$ 2,00", 2, "ascending", column)).toBe(0);
      expect(compareResultValues(0.5, 2, "ascending", column)).toBeLessThan(0);
    }
  });
});
