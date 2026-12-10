import { describe, expect, it } from "vitest";
import { normalizeReportRow, parseReportNumber } from "@/lib/report-row-normalization";

describe("report row normalization", () => {
  it("preserves subunit dot decimals while recognizing Brazilian thousands", () => {
    expect(parseReportNumber("0.125")).toBe(0.125);
    expect(parseReportNumber("-0.125")).toBe(-0.125);
    expect(parseReportNumber("0,125")).toBe(0.125);
    expect(parseReportNumber("1.234")).toBe(1234);
  });

  it("parses Brazilian currency and negative values", () => {
    expect(parseReportNumber("-R$ 999.476,60")).toBe(-999476.6);
    expect(parseReportNumber("R$ 1.234,56")).toBe(1234.56);
    expect(parseReportNumber("-999476.60")).toBe(-999476.6);
    expect(parseReportNumber("")).toBeNull();
    expect(parseReportNumber(null)).toBeNull();
  });

  it("parses accounting currency with the symbol outside the parentheses", () => {
    expect(parseReportNumber("R$ (1.234,56)")).toBe(-1234.56);
    expect(parseReportNumber("R$\u00a0(2e3)")).toBe(-2000);
    expect(parseReportNumber("(R$ 1.234,56)")).toBe(-1234.56);
    expect(parseReportNumber("R$ (-100)")).toBeNull();
    expect(parseReportNumber("R$ (100%)")).toBeNull();
    expect(parseReportNumber("R$ (100) ajuste")).toBeNull();
  });

  it("parses scientific notation with signed exponents and rejects overflow", () => {
    expect(parseReportNumber("1e-3")).toBe(0.001);
    expect(parseReportNumber(" -2.5E+4 ")).toBe(-25000);
    expect(parseReportNumber("1e309")).toBeNull();
  });

  it("parses scientific notation with currency and percentage affixes", () => {
    expect(parseReportNumber("R$ 1e3")).toBe(1000);
    expect(parseReportNumber("R$ - 2.5E+3")).toBe(-2500);
    expect(parseReportNumber("(R$ 2.5e3)")).toBe(-2500);
    expect(parseReportNumber("5e-1%")).toBe(0.5);
    expect(parseReportNumber("(5e-1%)")).toBe(-0.5);
    expect(parseReportNumber("1e309%")).toBeNull();
    expect(parseReportNumber("1e-3% ajuste")).toBeNull();
    expect(parseReportNumber("(--1e3%)")).toBeNull();
  });

  it.each(["100-200", "100+200", "--100", "(100", "100)"])(
    "rejects misplaced signs or parentheses in %s",
    (value) => {
      expect(parseReportNumber(value)).toBeNull();
    }
  );

  it("does not calculate variance from a value with an embedded sign", () => {
    const row = normalizeReportRow({ realizado_rs: "100-200", orcado_rs: 100 });

    expect(row.realizado_rs).toBe("100-200");
    expect(row.variancia_rs).toBeUndefined();
    expect(row.variancia_perc).toBeUndefined();
    expect(row.tipo_variacao).toBeUndefined();
  });

  it.each(["100 BRL ajuste 200", "100R$200", "10%20", "1e309%"])(
    "does not extract a financial amount from %s",
    (value) => {
      const row = normalizeReportRow({ realizado_rs: value, orcado_rs: 100 });

      expect(parseReportNumber(value)).toBeNull();
      expect(row.realizado_rs).toBe(value);
      expect(row.variancia_rs).toBeUndefined();
      expect(row.variancia_perc).toBeUndefined();
      expect(row.tipo_variacao).toBeUndefined();
    }
  );

  it("accepts a trailing percent sign on an explicit variance", () => {
    expect(normalizeReportRow({ variancia_perc: "-12,50%" }).variancia_perc).toBe(-12.5);
  });

  it.each(["R$ 100%", "-R$ 100,00%", "(R$ 1e3%)", "R$ - 100 %"])(
    "rejects contradictory currency and percentage units in %s",
    (value) => {
      expect(parseReportNumber(value)).toBeNull();
      expect(normalizeReportRow({ realizado_rs: value, orcado_rs: 50 })).toEqual({
        realizado_rs: value,
        orcado_rs: 50
      });
    }
  );

  it("still parses amounts and percentages with a single unit", () => {
    expect(parseReportNumber("R$ 100,00")).toBe(100);
    expect(parseReportNumber("(100%)")).toBe(-100);
    expect(parseReportNumber("R$ 1e3")).toBe(1000);
    expect(parseReportNumber("1e3%")).toBe(1000);
  });

  it.each(["10 20", "100 200,30 40", "100\n200", "100, 25"])(
    "preserves malformed spacing in %j without deriving variance",
    (value) => {
      expect(parseReportNumber(value)).toBeNull();
      expect(normalizeReportRow({ realizado_rs: value, orcado_rs: 100 })).toEqual({
        realizado_rs: value,
        orcado_rs: 100
      });
    }
  );

  it("accepts spaced thousands groups and currency affixes", () => {
    expect(parseReportNumber("(R$ 100\u00a0200,30)")).toBe(-100200.3);
    expect(parseReportNumber("R$ - 100 200.304")).toBe(-100200.304);
  });

  it("parses grouped decimals with a dot decimal separator alongside Brazilian amounts", () => {
    expect(parseReportNumber("1,234.56")).toBe(1234.56);
    expect(parseReportNumber("(1,234,567.89)")).toBe(-1234567.89);
    expect(parseReportNumber("1.234,56")).toBe(1234.56);
  });

  it("parses integers with multiple comma grouping separators", () => {
    expect(parseReportNumber("1,234,567")).toBe(1234567);
    expect(parseReportNumber("(12,345,678)")).toBe(-12345678);
    expect(parseReportNumber("1,234")).toBe(1.234);
    expect(parseReportNumber("1,23,456")).toBeNull();
  });

  it("uses scientific notation values to calculate report variance", () => {
    const row = normalizeReportRow({
      realizado_rs: "2.5e+4",
      orcado_rs: "2e4"
    });

    expect(row.realizado_rs).toBe(25000);
    expect(row.orcado_rs).toBe(20000);
    expect(row.variancia_rs).toBe(5000);
    expect(row.variancia_perc).toBe(25);
    expect(row.tipo_variacao).toBe("Impacto positivo versus orçamento");
  });

  it("calculates report variance from scientific currency values", () => {
    const row = normalizeReportRow({ realizado_rs: "R$ 2e3", orcado_rs: "R$ 1e3" });

    expect(row.realizado_rs).toBe(2000);
    expect(row.orcado_rs).toBe(1000);
    expect(row.variancia_rs).toBe(1000);
    expect(row.variancia_perc).toBe(100);
  });

  it.each(["1..200", "1.2.300", "12.34,56", "1..234,56"])(
    "preserves malformed amount %s without deriving variance",
    (value) => {
      const row = normalizeReportRow({ realizado_rs: value, orcado_rs: 100 });

      expect(parseReportNumber(value)).toBeNull();
      expect(row.realizado_rs).toBe(value);
      expect(row.variancia_rs).toBeUndefined();
      expect(row.variancia_perc).toBeUndefined();
      expect(row.tipo_variacao).toBeUndefined();
    }
  );

  it("preserves valid Brazilian grouping with multiple separators", () => {
    expect(parseReportNumber("1.234.567")).toBe(1234567);
    expect(parseReportNumber("1.234.567,89")).toBe(1234567.89);
  });

  it("uses populated aliases when canonical fields are empty, preserving explicit zero", () => {
    const row = normalizeReportRow({
      realizado_rs: null,
      realizado: "R$ 120,00",
      orcado_rs: "",
      "ORÇADO": "R$ 100,00",
      variancia_rs: null,
      variacao_rs: 0
    });

    expect(row.realizado_rs).toBe(120);
    expect(row.orcado_rs).toBe(100);
    expect(row.variancia_rs).toBe(0);
    expect(row.variancia_perc).toBe(0);
    expect(row.tipo_variacao).toBe("Sem variação");
  });

  it("calculates variance fields and impact type when Watson returns empty values", () => {
    const row = normalizeReportRow({
      grupo_dre: "14 - IMPOSTO SOBRE O LUCRO",
      subgrupo: "Imposto sobre o lucro",
      conta_contabil: "4.03.01.01.01",
      realizado_rs: "-R$ 999.476,60",
      orcado_rs: "-R$ 437.283,28",
      variancia_rs: "",
      variancia_perc: ""
    });

    expect(row.realizado_rs).toBe(-999476.6);
    expect(row.orcado_rs).toBe(-437283.28);
    expect(row.variancia_rs).toBe(-562193.32);
    expect(row.variancia_perc).toBeCloseTo(-128.57, 2);
    expect(row.tipo_variacao).toBe("Impacto negativo versus orçamento");
  });
});
