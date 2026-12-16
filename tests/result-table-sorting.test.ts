import { describe, expect, it } from "vitest";
import { compareResultValues } from "@/lib/result-table-sorting";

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

  it("does not coerce unmarked, contradictory, malformed or ranking strings as currency", () => {
    expect(compareResultValues("10", "2", "ascending", "valor_rs")).toBeLessThan(0);
    expect(compareResultValues("R$ 10", "R$ 2", "ascending", "codigo")).toBeLessThan(0);
    expect(compareResultValues("R$ 10", "R$ 2", "ascending", "ranking_valor_rs")).toBeLessThan(0);
    expect(compareResultValues("R$ 10%", 2, "ascending", "valor_rs")).toBeGreaterThan(0);
    expect(compareResultValues("R$ inválido", 2, "ascending", "valor_rs")).toBeGreaterThan(0);
  });
});
