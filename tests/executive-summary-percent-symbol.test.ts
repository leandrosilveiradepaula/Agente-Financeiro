import { describe, expect, it } from "vitest";
import { generateExecutiveSummary } from "@/lib/generateExecutiveSummary";

describe("percentage-symbol metrics in executive summaries", () => {
  const columns = ["entidade", "ranking_taxa", "taxa%"];

  it.each([
    [0.5, "50,00%"],
    ["0,50%", "0,50%"]
  ])("includes the leader's taxa%% value %j", (metric, expected) => {
    const summary = generateExecutiveSummary({
      columns,
      data: [{ entidade: "Alfa", ranking_taxa: 1, "taxa%": metric }]
    });

    expect(summary.highlights).toEqual([
      `ranking_taxa: liderança na posição 1 para Alfa, com taxa% de ${expected}.`
    ]);
  });

  it("does not present a currency value as the leader's percentage", () => {
    const summary = generateExecutiveSummary({
      columns,
      data: [
        { entidade: "Alfa", ranking_taxa: 1, "taxa%": "R$ 50,00" },
        { entidade: "Beta", ranking_taxa: 2, "taxa%": 0.2 }
      ]
    });

    expect(summary.highlights).toEqual(["ranking_taxa: liderança na posição 1 para Alfa."]);
  });

  it("recognizes a percentage-symbol metric in a generic result", () => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "taxa%"],
      data: [{ entidade: "Alfa", "taxa%": 0.5 }]
    });

    expect(summary.paragraphs).toContain("Foram identificadas métricas financeiras como taxa%.");
  });
});
