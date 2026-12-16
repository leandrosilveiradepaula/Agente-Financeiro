import { describe, expect, it } from "vitest";
import { formatCellValue, isNumericDisplayColumn, isPercentageDisplayColumn, isRankingDisplayColumn, toPercentagePoints } from "@/lib/number-formatting";

describe("toPercentagePoints", () => {
  it("converts decimal ratios without introducing comparison errors", () => {
    expect(toPercentagePoints(0.29)).toBe(29);
    expect(toPercentagePoints(0.07)).toBe(7);
    expect(toPercentagePoints(-0.29)).toBe(-29);
    expect(toPercentagePoints(1e-7)).toBe(0.00001);
  });

  it("preserves explicit percentage points and values outside the ratio range", () => {
    expect(toPercentagePoints(0.29, "percent")).toBe(0.29);
    expect(toPercentagePoints(29)).toBe(29);
    expect(toPercentagePoints(0)).toBe(0);
    expect(toPercentagePoints(-0)).toBe(-0);
  });
});

describe("ranking display", () => {
  it.each(["ranking_por_perc_rol", "RANKING_POR_VALOR_RS", "ranking_%"])(
    "treats %s as positions rather than the ranked metric",
    (column) => {
      expect(isPercentageDisplayColumn(column)).toBe(false);
      expect(formatCellValue(column, 1)).toBe("1");
      expect(formatCellValue(column, 2)).toBe("2");
      expect(formatCellValue(column, 0.5)).toBe("0.5");
    }
  );

  it.each(["rank_perc_rol", "posição_por_perc_rol", "classificação_valor_rs", "RANK-VALOR-RS"])(
    "treats the position alias %s as a ranking, not its underlying metric",
    (column) => {
      expect(isRankingDisplayColumn(column)).toBe(true);
      expect(isNumericDisplayColumn(column)).toBe(true);
      expect(isPercentageDisplayColumn(column)).toBe(false);
      expect(formatCellValue(column, 1)).toBe("1");
      expect(formatCellValue(column, 2)).toBe("2");
      expect(formatCellValue(column, 0.5)).toBe("0.5");
    }
  );

  it("does not mistake embedded position words for ranking tokens", () => {
    expect(isRankingDisplayColumn("composicao_perc")).toBe(false);
    expect(formatCellValue("composicao_perc", 0.5)).toBe("50,00%");
  });

  it("does not interpret words containing perc as percentages", () => {
    for (const column of ["margem_percurso", "percepcao", "percorrido"]) {
      expect(isPercentageDisplayColumn(column)).toBe(false);
      expect(isNumericDisplayColumn(column)).toBe(false);
      expect(formatCellValue(column, 0.5)).toBe("0,5");
    }
  });

  it.each(["variacao_perc", "margemPerc", "percMargem", "PERC", "percentual_variacao", "margem%"])(
    "still recognizes the percentage column %s",
    (column) => {
      expect(isPercentageDisplayColumn(column)).toBe(true);
      expect(isNumericDisplayColumn(column)).toBe(true);
      expect(formatCellValue(column, 0.5)).toBe("50,00%");
    }
  );

  it("still formats non-ranking percentage and currency columns normally", () => {
    expect(formatCellValue("resultado_perc_rol", 0.5)).toBe("50,00%");
    expect(formatCellValue("valor_rs", 2)).toMatch(/2,00/);
    expect(isPercentageDisplayColumn("resultado_perc_rol")).toBe(true);
  });
});
