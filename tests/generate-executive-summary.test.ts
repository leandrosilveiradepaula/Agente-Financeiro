import { describe, expect, it } from "vitest";
import { generateExecutiveSummary } from "@/lib/generateExecutiveSummary";
import { resolveManualWatsonExecution } from "@/lib/agent-interface-state";

function normalizeText(value: string) {
  return value.replace(/\u00a0/g, " ");
}

describe("generateExecutiveSummary", () => {
  it("uses populated dimension labels when preferred labels contain only whitespace", () => {
    const summary = generateExecutiveSummary({
      columns: ["grupo_dre", "setor", "realizado_rs", "orcado_rs", "variancia_rs"],
      data: [
        { grupo_dre: " \t", setor: "Logística", realizado_rs: 70, orcado_rs: 100, variancia_rs: -30 },
        { grupo_dre: "\u00a0", setor: "  ", realizado_rs: 110, orcado_rs: 100, variancia_rs: 10 }
      ]
    });

    expect(summary.paragraphs[0]).toContain("em Logística,");
    expect(summary.highlights.join(" ")).toContain("linha não identificada");
  });

  it("falls back from blank ranking labels without losing zero or false labels", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "entidade", "ranking_geral"],
      data: [
        { marca: " ", entidade: "Alfa", ranking_geral: 1 },
        { marca: 0, entidade: "Beta", ranking_geral: 1 },
        { marca: false, entidade: "Gama", ranking_geral: 1 },
        { marca: "\t", entidade: " ", ranking_geral: 1 }
      ]
    });

    expect(summary.highlights).toEqual([
      "ranking_geral: liderança na posição 1 para Alfa, 0, false, linha 4."
    ]);
  });

  it("does not substitute a different case-sensitive column for missing or null variance values", () => {
    const columns = ["centro_custo", "variancia_rs", "VARIANCIA_RS"];
    const data = [
      { centro_custo: "Ausente", variancia_rs: -500 },
      { centro_custo: "Nulo", variancia_rs: -300, VARIANCIA_RS: null },
      { centro_custo: "Válido", VARIANCIA_RS: 10 }
    ];
    const result = resolveManualWatsonExecution(JSON.stringify({ columns, data }));

    expect(result.error).toBe("");
    expect(result.response?.data).toEqual(data);
    const summary = generateExecutiveSummary({ columns: result.response!.columns, data: result.response!.data });
    expect(summary.highlights.map(normalizeText)).toEqual([
      "Melhor centro de custo: Válido, com variação de R$ 10,00.",
      "Pior centro de custo: Válido, com variação de R$ 10,00."
    ]);
  });

  it("reads uppercase result columns when the exact keys are present", () => {
    const summary = generateExecutiveSummary({
      columns: ["CENTRO_CUSTO", "VARIANCIA_RS"],
      data: [
        { CENTRO_CUSTO: "Alfa", VARIANCIA_RS: -5 },
        { CENTRO_CUSTO: "Beta", VARIANCIA_RS: 10 }
      ]
    });

    expect(summary.highlights.map(normalizeText)).toEqual([
      "Melhor centro de custo: Beta, com variação de R$ 10,00.",
      "Pior centro de custo: Alfa, com variação de -R$ 5,00."
    ]);
  });

  it("treats monetary metrics with percentage words as currency in ranking highlights", () => {
    const columns = ["entidade", "ranking_receita_percentual", "receita_percentual_rs"];
    const summarize = (metric: string | number) => generateExecutiveSummary({
      columns,
      data: [{ entidade: "Alfa", ranking_receita_percentual: 1, receita_percentual_rs: metric }]
    }).highlights.map(normalizeText);

    expect(summarize("R$ 1.000,00")).toEqual([
      "ranking_receita_percentual: liderança na posição 1 para Alfa, com receita_percentual_rs de R$ 1.000,00."
    ]);
    expect(summarize(1000)).toEqual(summarize("R$ 1.000,00"));
    expect(summarize("50%")).toEqual([
      "ranking_receita_percentual: liderança na posição 1 para Alfa."
    ]);
  });

  it("ignores nonpositive, fractional and unsafe ranking positions in generic rankings", () => {
    const columns = ["entidade", "ranking_receita"];
    const data = [
      { entidade: "Negativo", ranking_receita: -1 },
      { entidade: "Zero", ranking_receita: 0 },
      { entidade: "Fração", ranking_receita: 0.5 },
      { entidade: "Impreciso", ranking_receita: 9007199254740992 },
      { entidade: "Alfa", ranking_receita: "2" },
      { entidade: "Beta", ranking_receita: 2 }
    ];
    const original = JSON.stringify(data);

    expect(generateExecutiveSummary({ columns, data }).highlights).toEqual([
      "ranking_receita: liderança na posição 2 para Alfa, Beta."
    ]);
    expect(generateExecutiveSummary({ columns, data: data.slice(0, 4) }).highlights.join(" "))
      .not.toContain("liderança na posição");
    expect(JSON.stringify(data)).toBe(original);
  });

  it("ignores invalid positions independently in each cost center ranking", () => {
    const columns = ["centro_custo", "ranking_melhores", "ranking_menores"];
    const data = [
      { centro_custo: "Inválido", ranking_melhores: -2, ranking_menores: 0.5 },
      { centro_custo: "Alfa", ranking_melhores: 1, ranking_menores: 0 },
      { centro_custo: "Beta", ranking_melhores: 2, ranking_menores: "1" }
    ];

    expect(generateExecutiveSummary({ columns, data }).highlights).toEqual([
      "Melhor centro de custo: Alfa.",
      "Pior centro de custo: Beta."
    ]);
    const unavailable = generateExecutiveSummary({ columns, data: data.slice(0, 1) });
    expect(unavailable.highlights).toEqual([]);
    expect(unavailable.paragraphs).toContain("Não há valores numéricos disponíveis para comparar os centros de custo.");
  });

  it("does not treat currency or percentages as generic ranking positions", () => {
    const columns = ["entidade", "ranking_receita"];
    const data = [
      { entidade: "Moeda", ranking_receita: "R$ 1,00" },
      { entidade: "Percentual", ranking_receita: "1%" },
      { entidade: "Alfa", ranking_receita: "2" },
      { entidade: "Beta", ranking_receita: 2 },
      { entidade: "Gama", ranking_receita: 3 }
    ];
    const original = JSON.stringify(data);

    expect(generateExecutiveSummary({ columns, data }).highlights).toEqual([
      "ranking_receita: liderança na posição 2 para Alfa, Beta."
    ]);
    expect(JSON.stringify(data)).toBe(original);

    const noPositions = generateExecutiveSummary({ columns, data: data.slice(0, 2) });
    expect(noPositions.highlights.join(" ")).not.toContain("liderança na posição");
  });

  it("excludes values with financial units independently from cost center rankings", () => {
    const columns = ["centro_custo", "ranking_melhores", "ranking_menores"];
    const data = [
      { centro_custo: "Moeda", ranking_melhores: "R$ 1,00", ranking_menores: "1%" },
      { centro_custo: "Alfa", ranking_melhores: "2", ranking_menores: "R$ 1,00" },
      { centro_custo: "Beta", ranking_melhores: 3, ranking_menores: 2 }
    ];

    expect(generateExecutiveSummary({ columns, data }).highlights).toEqual([
      "Melhor centro de custo: Alfa.",
      "Pior centro de custo: Beta."
    ]);
    const unavailable = generateExecutiveSummary({ columns, data: data.slice(0, 1) });
    expect(unavailable.highlights).toEqual([]);
    expect(unavailable.paragraphs).toContain("Não há valores numéricos disponíveis para comparar os centros de custo.");
  });

  it("summarizes many brands in encounter order, retaining first ties and warnings", () => {
    const data = [
      { marca: "Sem dados", setor: "Inválido", perc_representatividade: "R$ 10" },
      ...Array.from({ length: 5000 }, (_, index) => ({
        marca: `Marca ${index}`,
        setor: "Primeiro",
        perc_representatividade: "7%"
      })),
      { marca: "Marca 0", setor: "Empate", perc_representatividade: 0.07 },
      { marca: "Marca 1", setor: "Maior", perc_representatividade: 0.5 },
      { marca: "", setor: "Ignorado", perc_representatividade: 1 }
    ];
    const original = JSON.stringify(data);
    const summary = generateExecutiveSummary({
      columns: ["marca", "setor", "perc_representatividade"],
      data
    });

    expect(summary.highlights).toEqual([
      `Principais setores por marca: ${Array.from({ length: 5000 }, (_, index) =>
        `Marca ${index}: ${index === 1 ? "Maior" : "Primeiro"}`
      ).join("; ")}.`
    ]);
    expect(summary.warnings).toEqual([
      "Não há percentuais numéricos disponíveis para comparar os setores de algumas marcas."
    ]);
    expect(JSON.stringify(data)).toBe(original);
  });

  it("compares sector percentages in the same unit and excludes unavailable values", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "setor", "perc_representatividade"],
      data: [
        { marca: "A", setor: "Vendas", perc_representatividade: "20%" },
        { marca: "A", setor: "Logística", perc_representatividade: 0.5 },
        { marca: "B", setor: "Sem dados", perc_representatividade: null },
        { marca: "B", setor: "Administrativo", perc_representatividade: -0.1 },
        { marca: "C", setor: "Inválido", perc_representatividade: "indisponível" },
        { marca: "D", setor: "Zero", perc_representatividade: 0 },
        { marca: "D", setor: "Negativo", perc_representatividade: "-1%" }
      ]
    });

    expect(summary.highlights).toEqual([
      "Principais setores por marca: A: Logística; B: Administrativo; D: Zero."
    ]);
    expect(summary.warnings).toEqual([
      "Não há percentuais numéricos disponíveis para comparar os setores de algumas marcas."
    ]);
  });

  it("excludes currency amounts from sector percentages and warns when a brand has no valid percentage", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "setor", "perc_representatividade"],
      data: [
        { marca: "A", setor: "Financeiro", perc_representatividade: "R$ 900,00" },
        { marca: "A", setor: "Vendas", perc_representatividade: "20%" },
        { marca: "B", setor: "Operações", perc_representatividade: "(R$ 100,00)" }
      ]
    });

    expect(summary.highlights).toEqual(["Principais setores por marca: A: Vendas."]);
    expect(summary.warnings).toEqual([
      "Não há percentuais numéricos disponíveis para comparar os setores de algumas marcas."
    ]);
  });

  it("includes scientific percentage strings when comparing sector leaders", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "setor", "perc_representatividade"],
      data: [
        { marca: "A", setor: "Vendas", perc_representatividade: "2e1%" },
        { marca: "A", setor: "Logística", perc_representatividade: "10%" }
      ]
    });

    expect(summary.highlights).toEqual(["Principais setores por marca: A: Vendas."]);
    expect(summary.warnings).toBeUndefined();
  });

  it("does not invent sector leaders when no percentages are available", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "setor", "perc_representatividade"],
      data: [
        { marca: "A", setor: "Vendas", perc_representatividade: null },
        { marca: "A", setor: "Logística", perc_representatividade: "" }
      ]
    });

    expect(summary.highlights).toEqual([]);
    expect(summary.warnings).toHaveLength(1);
  });

  it("retains input order for ties between equivalent percentage representations", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "setor", "perc_representatividade"],
      data: [
        { marca: "A", setor: "Primeiro", perc_representatividade: "50%" },
        { marca: "A", setor: "Segundo", perc_representatividade: 0.5 }
      ]
    });

    expect(summary.highlights).toEqual(["Principais setores por marca: A: Primeiro."]);
    expect(summary.warnings).toBeUndefined();
  });

  it("keeps the first sector when an explicit percentage ties a fractional value", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "setor", "perc_representatividade"],
      data: [
        { marca: "A", setor: "Primeiro", perc_representatividade: "7%" },
        { marca: "A", setor: "Segundo", perc_representatividade: 0.07 }
      ]
    });

    expect(summary.highlights).toEqual(["Principais setores por marca: A: Primeiro."]);
  });

  it("reports equivalent decimal and explicit percentages as tied brand leaders", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [
        { marca: "Alfa", rol_rs: 100, resultado_liquido_rs: 10, resultado_perc_rol: 0.29 },
        { marca: "Beta", rol_rs: 100, resultado_liquido_rs: 10, resultado_perc_rol: "29%" },
        { marca: "Gama", rol_rs: 100, resultado_liquido_rs: 10, resultado_perc_rol: "28,99%" }
      ]
    });

    expect(summary.paragraphs[1]).toBe("O melhor resultado sobre ROL é Alfa, Beta (empate), com 29,00%.");
    expect(summary.highlights[1]).toBe("Melhor resultado sobre ROL: Alfa, Beta (empate), com 29,00%.");
  });

  const varianceColumns = [
    "grupo_dre",
    "realizado_rs",
    "orcado_rs",
    "variancia_rs",
    "variancia_perc",
    "tipo_variacao"
  ];

  it.each([
    ["0,50%", "0,50%"],
    ["(0,50%)", "-0,50%"],
    [" -1% ", "-1,00%"],
    ["5e-1%", "0,50%"],
    ["(5e-1%)", "-0,50%"],
    [0.5, "50,00%"],
    [0, "0,00%"]
  ])("formats budget variance %s as %s in the summary", (value, expected) => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [{
        grupo_dre: "01 - RECEITA DE VENDAS",
        realizado_rs: 10050,
        orcado_rs: 10000,
        variancia_rs: 50,
        variancia_perc: value
      }]
    });

    expect(summary.paragraphs[0]).toContain(`equivalente a ${expected}.`);
  });

  it.each(["R$ 50,00", "-R$ 0,50", "(R$ 1.234,56)"])(
    "does not report a currency amount as a budget variance percentage (%s)",
    (percentage) => {
      const summary = generateExecutiveSummary({
        columns: varianceColumns,
        data: [{
          grupo_dre: "Receita",
          realizado_rs: 150,
          orcado_rs: 100,
          variancia_rs: 50,
          variancia_perc: percentage
        }]
      });

      expect(normalizeText(summary.paragraphs[0])).toContain("com variação de R$ 50,00.");
      expect(summary.paragraphs[0]).not.toContain("equivalente a");
    }
  );

  it.each([null, "", "indisponível"])(
    "omits an unavailable budget variance percentage (%j)",
    (percentage) => {
      const summary = generateExecutiveSummary({
        columns: varianceColumns,
        data: [{
          grupo_dre: "01 - RECEITA DE VENDAS",
          realizado_rs: 90,
          orcado_rs: 100,
          variancia_rs: -10,
          variancia_perc: percentage
        }]
      });
      const paragraph = normalizeText(summary.paragraphs[0]);

      expect(paragraph).toContain("com variação de -R$ 10,00.");
      expect(paragraph).not.toContain("equivalente a");
    }
  );

  it("summarizes DRE budget variance tables without treating dimensions as numbers", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [
        {
          grupo_dre: "01 - RECEITA DE VENDAS",
          realizado_rs: 34723028,
          orcado_rs: 40000000,
          variancia_rs: -5276972,
          variancia_perc: -13.21,
          tipo_variacao: "receita abaixo"
        },
        {
          grupo_dre: "02 - CUSTOS",
          realizado_rs: 100,
          orcado_rs: 200,
          variancia_rs: 100,
          variancia_perc: 50,
          tipo_variacao: "custo abaixo"
        }
      ]
    });
    const text = [...summary.paragraphs, ...summary.highlights].join(" ");

    expect(summary.paragraphs[0]).toContain("01 - RECEITA DE VENDAS");
    expect(text).toContain("Maior variação negativa");
    expect(text).not.toContain("grupo_dre: maior valor observado");
  });

  it("summarizes brand result tables before generic ranking logic", () => {
    const summary = generateExecutiveSummary({
      columns: [
        "marca",
        "rol_rs",
        "cmv_rs",
        "lucro_bruto_rs",
        "margem_contribuicao_rs",
        "opex_rs",
        "resultado_liquido_rs",
        "resultado_perc_rol",
        "ranking_por_valor",
        "ranking_por_perc_rol",
        "status_rol"
      ],
      data: [
        {
          marca: "A",
          rol_rs: 1000,
          cmv_rs: -300,
          lucro_bruto_rs: 700,
          margem_contribuicao_rs: 600,
          opex_rs: -200,
          resultado_liquido_rs: 400,
          resultado_perc_rol: 40,
          ranking_por_valor: 1,
          ranking_por_perc_rol: 2,
          status_rol: "ok"
        },
        {
          marca: "B",
          rol_rs: 1200,
          cmv_rs: -20,
          lucro_bruto_rs: 80,
          margem_contribuicao_rs: 70,
          opex_rs: -10,
          resultado_liquido_rs: 60,
          resultado_perc_rol: 60,
          ranking_por_valor: 2,
          ranking_por_perc_rol: 1,
          status_rol: "ok"
        }
      ]
    });
    const text = [...summary.paragraphs, ...summary.highlights].join(" ");

    expect(text).toContain("Maior resultado líquido: A");
    expect(text).toContain("Melhor resultado sobre ROL: B");
    expect(text).toContain("Maior ROL: B");
    expect(text).not.toContain("colunas de ranking válidas");
  });

  it.each([
    { otherPercent: "0,25%", leader: "Alfa, com 0,50%" },
    { otherPercent: 0.02, leader: "Beta, com 2,00%" }
  ])("compares brand results in percentage points and reports $leader", ({ otherPercent, leader }) => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [
        { marca: "Alfa", rol_rs: 1000, resultado_liquido_rs: 5, resultado_perc_rol: "0,50%" },
        { marca: "Beta", rol_rs: 2000, resultado_liquido_rs: 40, resultado_perc_rol: otherPercent }
      ]
    });

    expect(summary.paragraphs[1]).toContain(leader);
    expect(summary.highlights[1]).toContain(leader);
  });

  it("reports all tied brand leaders for each metric after normalizing percentages", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [
        { marca: "Alfa", rol_rs: 100, resultado_liquido_rs: -5, resultado_perc_rol: "50%" },
        { marca: "Beta", rol_rs: 100, resultado_liquido_rs: -5, resultado_perc_rol: 0.5 },
        { marca: "Gama", rol_rs: 50, resultado_liquido_rs: -10, resultado_perc_rol: "49%" },
        { marca: "Sem dados", rol_rs: null, resultado_liquido_rs: "inválido", resultado_perc_rol: null }
      ]
    });

    expect(normalizeText(summary.paragraphs[0])).toContain("Alfa, Beta (empate), com -R$ 5,00");
    expect(summary.paragraphs[1]).toContain("Alfa, Beta (empate), com 50,00%");
    expect(summary.highlights.map(normalizeText)).toEqual([
      "Maior resultado líquido: Alfa, Beta (empate), com -R$ 5,00.",
      "Melhor resultado sobre ROL: Alfa, Beta (empate), com 50,00%.",
      "Maior ROL: Alfa, Beta (empate), com R$ 100,00."
    ]);
  });

  it("keeps the leader for each brand metric independent when only some metrics tie", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [
        { marca: "Alfa", rol_rs: 10, resultado_liquido_rs: 0, resultado_perc_rol: 0 },
        { marca: "Beta", rol_rs: 20, resultado_liquido_rs: 0, resultado_perc_rol: "-1%" }
      ]
    });

    expect(summary.highlights.map(normalizeText)).toEqual([
      "Maior resultado líquido: Alfa, Beta (empate), com R$ 0,00.",
      "Melhor resultado sobre ROL: Alfa, com 0,00%.",
      "Maior ROL: Beta, com R$ 20,00."
    ]);
  });

  it("ignores unavailable brand metrics when selecting leaders, without discarding zero", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [
        { marca: "Sem dados", rol_rs: null, resultado_liquido_rs: "indisponível", resultado_perc_rol: "" },
        { marca: "Negativa", rol_rs: -10, resultado_liquido_rs: -20, resultado_perc_rol: "-2%" },
        { marca: "Zero", rol_rs: 0, resultado_liquido_rs: null, resultado_perc_rol: 0 }
      ]
    });
    const text = normalizeText([...summary.paragraphs, ...summary.highlights].join(" "));

    expect(text).toContain("Maior resultado líquido: Negativa, com -R$ 20,00");
    expect(text).toContain("Melhor resultado sobre ROL: Zero, com 0,00%");
    expect(text).toContain("Maior ROL: Zero, com R$ 0,00");
    expect(text).not.toContain("Sem dados");
  });

  it("does not invent brand leaders for entirely unavailable metrics", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [{ marca: "Alfa", rol_rs: "", resultado_liquido_rs: null, resultado_perc_rol: "inválido" }]
    });

    expect(summary.paragraphs).toEqual([
      "Não há resultado líquido numérico disponível para comparação.",
      "Não há resultado sobre ROL numérico disponível para comparação."
    ]);
    expect(summary.highlights).toEqual([]);
  });

  it("does not compare currency amounts as brand percentages", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [
        { marca: "Alfa", rol_rs: 100, resultado_liquido_rs: 10, resultado_perc_rol: "R$ 900,00" },
        { marca: "Beta", rol_rs: 50, resultado_liquido_rs: 5, resultado_perc_rol: "-2%" }
      ]
    });

    expect(summary.paragraphs[1]).toBe("O melhor resultado sobre ROL é Beta, com -2,00%.");
    expect(summary.highlights[1]).toBe("Melhor resultado sobre ROL: Beta, com -2,00%.");
    expect(normalizeText(summary.highlights[0])).toContain("Alfa, com R$ 10,00");
  });

  it("reports an unavailable brand percentage when every value is currency", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [{ marca: "Alfa", rol_rs: 100, resultado_liquido_rs: 10, resultado_perc_rol: "R$ 1,00" }]
    });

    expect(summary.paragraphs[1]).toBe("Não há resultado sobre ROL numérico disponível para comparação.");
    expect(summary.highlights.some((item) => item.startsWith("Melhor resultado sobre ROL"))).toBe(false);
  });

  it("selects a negative brand percentage rather than an unavailable one", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [
        { marca: "Sem dados", rol_rs: null, resultado_liquido_rs: null, resultado_perc_rol: null },
        { marca: "Válida", rol_rs: -10, resultado_liquido_rs: -20, resultado_perc_rol: "-2%" }
      ]
    });
    const text = normalizeText([...summary.paragraphs, ...summary.highlights].join(" "));

    expect(text).toContain("Melhor resultado sobre ROL: Válida, com -2,00%");
    expect(text).toContain("Maior ROL: Válida, com -R$ 10,00");
    expect(text).not.toContain("Sem dados");
  });

  it("falls back safely without numeric highlights for categorical columns", () => {
    const summary = generateExecutiveSummary({
      columns: ["nome", "categoria"],
      data: [{ nome: "Item A", categoria: "Grupo 1" }]
    });
    const text = [...summary.paragraphs, ...summary.highlights].join(" ");

    expect(summary.paragraphs[0]).toContain("1 linhas");
    expect(summary.warnings?.length).toBeGreaterThan(0);
    expect(text).not.toContain("maior valor observado");
  });

  it("normalizes budget overrun values before summarizing", () => {
    const summary = generateExecutiveSummary({
      columns: [
        "grupo_dre",
        "subgrupo",
        "conta_contabil",
        "realizado_rs",
        "orcado_rs",
        "variancia_rs",
        "variancia_perc",
        "tipo_variacao"
      ],
      data: [
        {
          grupo_dre: "14 - IMPOSTO SOBRE O LUCRO",
          subgrupo: "Imposto sobre o lucro",
          conta_contabil: "4.03.01.01.01",
          realizado_rs: "-R$ 999.476,60",
          orcado_rs: "-R$ 437.283,28",
          variancia_rs: -562193.32,
          variancia_perc: -128.57,
          tipo_variacao: ""
        }
      ]
    });
    const text = [...summary.paragraphs, ...summary.highlights].join(" ");

    expect(summary.paragraphs[0]).toContain("14 - IMPOSTO SOBRE O LUCRO");
    expect(normalizeText(summary.paragraphs[0])).toContain("-R$ 562.193,32");
    expect(summary.paragraphs[0]).toContain("-128,57%");
    expect(text).toContain("Maiores estouros de orçamento");
    expect(text).toContain("4.03.01.01.01");
  });

  it("compares accounting currency with the symbol outside parentheses as a negative variance", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [
        { grupo_dre: "Custos", realizado_rs: 50, orcado_rs: 150, variancia_rs: "R$ (100,00)" },
        { grupo_dre: "Receita", realizado_rs: 70, orcado_rs: 50, variancia_rs: "R$ 20,00" }
      ]
    });

    expect(summary.paragraphs[0]).toContain("Custos");
    expect(normalizeText(summary.paragraphs[0])).toContain("-R$ 100,00");
    expect(normalizeText(summary.highlights.join(" "))).toContain("Maior variação negativa: Custos, com -R$ 100,00");
  });

  it("does not treat percentage values as monetary variances", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [
        { grupo_dre: "Percentual", realizado_rs: 100, orcado_rs: 50, variancia_rs: "-500%" },
        { grupo_dre: "Monetário", realizado_rs: 60, orcado_rs: 50, variancia_rs: "R$ 10,00" }
      ]
    });

    expect(summary.paragraphs[0]).toContain("Monetário");
    expect(summary.paragraphs[0]).not.toContain("Percentual");
    expect(summary.highlights.join(" ")).not.toContain("Percentual");

    const unavailable = generateExecutiveSummary({
      columns: varianceColumns,
      data: [{ grupo_dre: "Percentual", realizado_rs: 100, orcado_rs: 50, variancia_rs: "(50%)" }]
    });
    expect(unavailable.paragraphs).toEqual(["Não há variações numéricas disponíveis para comparar o orçamento."]);
    expect(unavailable.highlights).toEqual([]);
  });

  it("excludes percentages from monetary brand leaders without discarding valid amounts", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "rol_rs", "resultado_liquido_rs", "resultado_perc_rol"],
      data: [
        { marca: "A", rol_rs: "900%", resultado_liquido_rs: "500%", resultado_perc_rol: "20%" },
        { marca: "B", rol_rs: "R$ 100,00", resultado_liquido_rs: 10, resultado_perc_rol: "10%" }
      ]
    });

    expect(normalizeText(summary.paragraphs[0])).toContain("B, com R$ 10,00");
    expect(normalizeText(summary.highlights.join(" "))).toContain("Maior ROL: B, com R$ 100,00");
    expect(summary.paragraphs[1]).toContain("A, com 20,00%");
  });

  it.each(["rol", "rol_rs"])("excludes percentages from the monetary %s brand leader", (rolColumn) => {
    const columns = ["marca", rolColumn, "resultado_liquido_rs", "resultado_perc_rol"];
    const data = [
      { marca: "Percentual", [rolColumn]: "900%", resultado_liquido_rs: 500, resultado_perc_rol: "20%" },
      { marca: "Alfa", [rolColumn]: "R$ 100,00", resultado_liquido_rs: 10, resultado_perc_rol: "10%" },
      { marca: "Beta", [rolColumn]: 100, resultado_liquido_rs: 5, resultado_perc_rol: "5%" }
    ];
    const original = JSON.stringify(data);
    const summary = generateExecutiveSummary({ columns, data });

    expect(normalizeText(summary.highlights.join(" "))).toContain("Maior ROL: Alfa, Beta (empate), com R$ 100,00.");
    expect(summary.paragraphs[0]).toContain("Percentual");
    expect(JSON.stringify(data)).toBe(original);

    const unavailable = generateExecutiveSummary({ columns, data: data.slice(0, 1) });
    expect(unavailable.highlights.join(" ")).not.toContain("Maior ROL:");
    expect(unavailable.paragraphs[0]).toContain("Percentual");
  });

  it("does not use a variance with contradictory currency and percent units", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [
        { grupo_dre: "Inválido", realizado_rs: 100, orcado_rs: 50, variancia_rs: "R$ 500%" },
        { grupo_dre: "Válido", realizado_rs: 60, orcado_rs: 50, variancia_rs: 10, variancia_perc: "R$ 20%" }
      ]
    });

    expect(summary.paragraphs[0]).toContain("Válido");
    expect(summary.paragraphs[0]).not.toContain("Inválido");
    expect(summary.paragraphs[0]).not.toContain("equivalente a");
    expect(summary.highlights.join(" ")).not.toContain("Inválido");
  });

  it("selects an explicit zero variance instead of missing or invalid values", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [
        { grupo_dre: "Ausente", realizado_rs: 10, orcado_rs: 10, variancia_rs: null, variancia_perc: 75 },
        { grupo_dre: "Inválido", realizado_rs: 10, orcado_rs: 10, variancia_rs: "indisponível" },
        { grupo_dre: "Válido", realizado_rs: 10, orcado_rs: 10, variancia_rs: 0, variancia_perc: 0 }
      ]
    });

    expect(summary.paragraphs[0]).toContain("Válido");
    expect(summary.paragraphs[0]).not.toContain("Ausente");
    expect(summary.paragraphs[0]).toContain("0,00%");
    expect(summary.highlights).toEqual([]);
  });

  it("does not invent a zero variance when all budget variances are unavailable", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [
        { grupo_dre: "Ausente", realizado_rs: 10, orcado_rs: 5, variancia_rs: null },
        { grupo_dre: "Inválido", realizado_rs: 20, orcado_rs: 10, variancia_rs: "indisponível" }
      ]
    });

    expect(summary.paragraphs).toEqual(["Não há variações numéricas disponíveis para comparar o orçamento."]);
    expect(summary.highlights).toEqual([]);
  });

  it("reports tied budget extremes without attributing one row's percentage to all leaders", () => {
    const data = [
      { grupo_dre: "A", realizado_rs: 0, orcado_rs: 100, variancia_rs: -100, variancia_perc: -100 },
      { grupo_dre: "B", realizado_rs: 100, orcado_rs: 200, variancia_rs: -100, variancia_perc: -50 },
      { grupo_dre: "C", realizado_rs: 60, orcado_rs: 10, variancia_rs: 50 },
      { grupo_dre: "D", realizado_rs: 70, orcado_rs: 20, variancia_rs: 50 }
    ];
    const original = JSON.stringify(data);
    const summary = generateExecutiveSummary({ columns: varianceColumns, data });
    const paragraph = normalizeText(summary.paragraphs[0]);
    const highlights = summary.highlights.map(normalizeText);

    expect(paragraph).toContain("A, B (empate), com variação de -R$ 100,00");
    expect(paragraph).not.toContain("equivalente a");
    expect(highlights).toContain("Maior variação negativa: A, B (empate), com -R$ 100,00.");
    expect(highlights).toContain("Maior variação positiva: C, D (empate), com R$ 50,00.");
    expect(JSON.stringify(data)).toBe(original);
  });

  it("reports tied positive budget leaders and preserves a single leader's percentage", () => {
    const first = { grupo_dre: "A", realizado_rs: 200, orcado_rs: 100, variancia_rs: 100, variancia_perc: 100 };
    const second = { grupo_dre: "B", realizado_rs: 300, orcado_rs: 200, variancia_rs: 100, variancia_perc: 50 };
    const tied = generateExecutiveSummary({ columns: varianceColumns, data: [first, second] });
    expect(normalizeText(tied.paragraphs[0])).toContain("A, B (empate), com variação de R$ 100,00");
    expect(tied.paragraphs[0]).not.toContain("equivalente a");
    expect(tied.highlights.map(normalizeText)).toContain("Maior variação positiva: A, B (empate), com R$ 100,00.");

    const single = generateExecutiveSummary({ columns: varianceColumns, data: [first] });
    expect(single.paragraphs[0]).toContain("equivalente a 100,00%");
    expect(single.highlights.map(normalizeText)).toContain("Maior variação positiva: A, com R$ 100,00.");
  });

  it("does not create a positive highlight when all variances are negative", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [
        { grupo_dre: "A", realizado_rs: 0, orcado_rs: 10, variancia_rs: -562193.32 },
        { grupo_dre: "B", realizado_rs: 0, orcado_rs: 10, variancia_rs: -16759.68 }
      ]
    });
    const highlights = summary.highlights.join(" ");

    expect(summary.paragraphs[0]).toContain("principal variação negativa");
    expect(highlights).toContain("Maior variação negativa");
    expect(highlights).not.toContain("Maior variação positiva");
    expect(highlights).toContain("A");
  });

  it("does not create a negative highlight when all variances are positive", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [
        { grupo_dre: "A", realizado_rs: 100, orcado_rs: 0, variancia_rs: 100 },
        { grupo_dre: "B", realizado_rs: 250, orcado_rs: 0, variancia_rs: 250 }
      ]
    });
    const highlights = summary.highlights.join(" ");

    expect(summary.paragraphs[0]).toContain("principal variação positiva");
    expect(highlights).toContain("Maior variação positiva");
    expect(highlights).not.toContain("Maior variação negativa");
    expect(highlights).toContain("B");
  });

  it("identifies budget variance rows by sector when preferred dimensions are absent", () => {
    const summary = generateExecutiveSummary({
      columns: ["setor", "realizado_rs", "orcado_rs", "variancia_rs"],
      data: [
        { setor: "Logística", realizado_rs: 70, orcado_rs: 100, variancia_rs: -30 },
        { setor: "Vendas", realizado_rs: 110, orcado_rs: 100, variancia_rs: 10 }
      ]
    });

    expect(summary.paragraphs[0]).toContain("em Logística,");
    expect(summary.highlights.join(" ")).toContain("Maior variação negativa: Logística,");
    expect(summary.highlights.join(" ")).toContain("Maior variação positiva: Vendas,");
    expect([...summary.paragraphs, ...summary.highlights].join(" ")).not.toContain("linha não identificada");
  });

  it("falls back to populated descriptive labels without replacing preferred dimensions", () => {
    const columns = ["grupo_dre", "setor", "descricao", "realizado_rs", "orcado_rs", "variancia_rs"];
    const summary = generateExecutiveSummary({
      columns,
      data: [
        { grupo_dre: "", setor: "", descricao: "Frete", realizado_rs: 80, orcado_rs: 100, variancia_rs: -20 },
        { grupo_dre: "Receita", setor: "Vendas", descricao: "Produtos", realizado_rs: 110, orcado_rs: 100, variancia_rs: 10 }
      ]
    });

    expect(summary.paragraphs[0]).toContain("em Frete,");
    expect(summary.highlights.join(" ")).toContain("Maior variação positiva: Receita,");
    expect(summary.highlights.join(" ")).not.toContain("Maior variação positiva: Vendas,");
  });

  it("keeps the unidentified label when no descriptive field is populated", () => {
    const summary = generateExecutiveSummary({
      columns: ["setor", "descricao", "realizado_rs", "orcado_rs", "variancia_rs"],
      data: [{ setor: null, descricao: "", realizado_rs: 80, orcado_rs: 100, variancia_rs: -20 }]
    });

    expect(summary.paragraphs[0]).toContain("em linha não identificada,");
  });

  it("uses the largest absolute variance as the main sentence", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [
        {
          grupo_dre: "01 - RECEITA DE VENDAS",
          realizado_rs: 100,
          orcado_rs: 0,
          variancia_rs: 2022762.81,
          variancia_perc: 5.32
        },
        {
          grupo_dre: "14 - IMPOSTO SOBRE O LUCRO",
          realizado_rs: 0,
          orcado_rs: 100,
          variancia_rs: -800322.4,
          variancia_perc: -134.41
        }
      ]
    });
    const highlights = summary.highlights.join(" ");

    expect(summary.paragraphs[0]).toContain("principal variação positiva");
    expect(summary.paragraphs[0]).toContain("01 - RECEITA DE VENDAS");
    expect(normalizeText(summary.paragraphs[0])).toContain("R$ 2.022.762,81");
    expect(highlights).toContain("Maior variação positiva");
    expect(highlights).toContain("Maior variação negativa");
  });

  it("never classifies a negative variance close to zero as positive", () => {
    const summary = generateExecutiveSummary({
      columns: varianceColumns,
      data: [{ grupo_dre: "A", realizado_rs: 0, orcado_rs: 1, variancia_rs: -0.01 }]
    });
    const summaryText = [...summary.paragraphs, ...summary.highlights].join(" ");

    expect(summaryText).toContain("variação negativa");
    expect(summaryText).toContain("Maior variação negativa");
    expect(summaryText).not.toContain("Maior variação positiva");
  });

  it("summarizes cost center best and worst performance from explicit variance", () => {
    const summary = generateExecutiveSummary({
      columns: ["centro_custo", "variancia_rs", "ranking_desempenho", "ranking_menores"],
      data: [
        { centro_custo: "Comercial", variancia_rs: 1200, ranking_desempenho: 1, ranking_menores: 2 },
        { centro_custo: "Administrativo", variancia_rs: -900, ranking_desempenho: 2, ranking_menores: 1 }
      ]
    });
    const text = [...summary.paragraphs, ...summary.highlights].join(" ");

    expect(text).toContain("Melhor centro de custo: Comercial");
    expect(text).toContain("Pior centro de custo: Administrativo");
    expect(text).not.toContain("ranking_desempenho: liderança");
  });

  it.each([
    [10, 20, "B", "A"],
    [-20, -10, "B", "A"],
    [0, -10, "A", "B"]
  ])("excludes unavailable cost center variances from comparisons", (a, b, best, worst) => {
    const summary = generateExecutiveSummary({
      columns: ["centro_custo", "variancia_rs"],
      data: [
        { centro_custo: "Ausente", variancia_rs: null },
        { centro_custo: "Inválido", variancia_rs: "indisponível" },
        { centro_custo: "A", variancia_rs: a },
        { centro_custo: "B", variancia_rs: b }
      ]
    });

    expect(summary.highlights).toEqual([
      expect.stringContaining(`Melhor centro de custo: ${best}`),
      expect.stringContaining(`Pior centro de custo: ${worst}`)
    ]);
  });

  it("reports all tied cost centers at both extremes of variance", () => {
    const data = [
      { centro_custo: "A", variancia_rs: 10 },
      { centro_custo: "B", variancia_rs: 10 },
      { centro_custo: "C", variancia_rs: -5 },
      { centro_custo: "D", variancia_rs: -5 },
      { centro_custo: "Ausente", variancia_rs: null }
    ];
    const original = JSON.stringify(data);
    const summary = generateExecutiveSummary({ columns: ["centro_custo", "variancia_rs"], data });

    expect(summary.highlights.map(normalizeText)).toEqual([
      "Melhores centros de custo (empate): A, B, com variação de R$ 10,00.",
      "Piores centros de custo (empate): C, D, com variação de -R$ 5,00."
    ]);
    expect(JSON.stringify(data)).toBe(original);
  });

  it("reports ties in each explicit ranking when variances are unavailable", () => {
    const summary = generateExecutiveSummary({
      columns: ["centro_custo", "variancia_rs", "ranking_melhores", "ranking_menores"],
      data: [
        { centro_custo: "A", variancia_rs: null, ranking_melhores: 1, ranking_menores: 3 },
        { centro_custo: "B", variancia_rs: null, ranking_melhores: 1, ranking_menores: 2 },
        { centro_custo: "C", variancia_rs: null, ranking_melhores: 3, ranking_menores: 1 },
        { centro_custo: "D", variancia_rs: null, ranking_melhores: 2, ranking_menores: 1 },
        { centro_custo: "Ausente", variancia_rs: null, ranking_melhores: null, ranking_menores: null }
      ]
    });

    expect(summary.highlights).toEqual([
      "Melhores centros de custo (empate): A, B.",
      "Piores centros de custo (empate): C, D."
    ]);
  });

  it("does not invent zero variances when no cost center value is available", () => {
    const summary = generateExecutiveSummary({
      columns: ["centro_custo", "variancia_rs", "realizado_rs", "orcado_rs"],
      data: [{ centro_custo: "A", variancia_rs: null, realizado_rs: 10, orcado_rs: 5 }]
    });

    expect(summary.paragraphs.join(" ")).toContain("Não há valores numéricos disponíveis");
    expect(summary.highlights).toEqual([]);
  });

  it("uses explicit cost center rankings when all variances are unavailable", () => {
    const summary = generateExecutiveSummary({
      columns: ["centro_custo", "variancia_rs", "ranking_melhores", "ranking_menores"],
      data: [
        { centro_custo: "A", variancia_rs: null, ranking_melhores: 1, ranking_menores: 2 },
        { centro_custo: "B", variancia_rs: "indisponível", ranking_melhores: 2, ranking_menores: 1 }
      ]
    });

    expect(summary.highlights).toEqual([
      "Melhor centro de custo: A.",
      "Pior centro de custo: B."
    ]);
  });

  it("reports only the available ranking when variances are unavailable", () => {
    const summary = generateExecutiveSummary({
      columns: ["centro_custo", "variancia_rs", "ranking_melhores", "ranking_menores"],
      data: [
        { centro_custo: "A", variancia_rs: "", ranking_melhores: 1, ranking_menores: null },
        { centro_custo: "B", variancia_rs: null, ranking_melhores: 2, ranking_menores: "indisponível" }
      ]
    });

    expect(summary.highlights).toEqual(["Melhor centro de custo: A."]);
  });

  it("continues to prefer valid variances, including zero, over conflicting rankings", () => {
    const summary = generateExecutiveSummary({
      columns: ["centro_custo", "variancia_rs", "ranking_melhores", "ranking_menores"],
      data: [
        { centro_custo: "A", variancia_rs: 0, ranking_melhores: 2, ranking_menores: 1 },
        { centro_custo: "B", variancia_rs: -10, ranking_melhores: 1, ranking_menores: 2 }
      ]
    });

    expect(summary.highlights).toEqual([
      expect.stringContaining("Melhor centro de custo: A, com variação de"),
      expect.stringContaining("Pior centro de custo: B, com variação de")
    ]);
  });

  it("ignores unavailable cost center rankings independently for best and worst", () => {
    const summary = generateExecutiveSummary({
      columns: ["centro_custo", "ranking_melhores", "ranking_menores"],
      data: [
        { centro_custo: "A", ranking_melhores: null, ranking_menores: 2 },
        { centro_custo: "B", ranking_melhores: 1, ranking_menores: "indisponível" },
        { centro_custo: "C", ranking_melhores: 2, ranking_menores: 1 }
      ]
    });

    expect(summary.highlights).toEqual([
      "Melhor centro de custo: B.",
      "Pior centro de custo: C."
    ]);
  });

  it("summarizes generic tabular rankings with related metrics", () => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_receita", "receita_valor", "classificacao_margem", "margem_valor"],
      data: [
        {
          entidade: "A",
          ranking_receita: 2,
          receita_valor: 100,
          classificacao_margem: 1,
          margem_valor: 40
        },
        {
          entidade: "B",
          ranking_receita: 1,
          receita_valor: 250,
          classificacao_margem: 2,
          margem_valor: 30
        }
      ]
    });
    const text = [...summary.paragraphs, ...summary.highlights].join(" ");

    expect(text).toContain("colunas de ranking válidas");
    expect(text).toContain("ranking_receita");
    expect(text).toContain("B");
    expect(text).toContain("receita_valor");
    expect(text).toContain("classificacao_margem");
    expect(text).toContain("A");
    expect(text).toContain("margem_valor");
  });

  it.each([
    ["0,50%", "0,50%"],
    ["(0,50%)", "-0,50%"],
    ["-1%", "-1,00%"],
    [0.5, "50,00%"],
    ["0,5", "50,00%"],
    [0, "0,00%"]
  ])("formats the ranking leader's percentage metric %j as %s", (metric, expected) => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_margem", "margem_perc"],
      data: [
        { entidade: "Alfa", ranking_margem: 1, margem_perc: metric },
        { entidade: "Beta", ranking_margem: 2, margem_perc: 10 }
      ]
    });

    expect(summary.highlights).toEqual([
      `ranking_margem: liderança na posição 1 para Alfa, com margem_perc de ${expected}.`
    ]);
  });

  it.each([
    ["margem_perc_rol", 0.5, "50,00%"],
    ["taxa_perc_rol", "0,50%", "0,50%"],
    ["taxa_perc_rol", -0.1, "-10,00%"]
  ] as const)("formats the embedded percentage column %s for a ranking leader", (column, metric, expected) => {
    const prefix = column.split("_")[0];
    const ranking = `ranking_${prefix}`;
    const summary = generateExecutiveSummary({
      columns: ["entidade", ranking, column],
      data: [
        { entidade: "Alfa", [ranking]: 1, [column]: metric },
        { entidade: "Beta", [ranking]: 2, [column]: 20 }
      ]
    });

    expect(summary.highlights).toEqual([
      `${ranking}: liderança na posição 1 para Alfa, com ${column} de ${expected}.`
    ]);
  });

  it.each([
    [0.5, "50,00%"],
    ["0,50%", "0,50%"]
  ] as const)("formats percentage-named ranking metrics consistently for %j", (metric, expected) => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_percentage", "percentage"],
      data: [{ entidade: "Alfa", ranking_percentage: 1, percentage: metric }]
    });

    expect(summary.highlights).toEqual([
      `ranking_percentage: liderança na posição 1 para Alfa, com percentage de ${expected}.`
    ]);
  });

  it("formats a percentage-named financial metric rather than a plain number", () => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_margem", "margem_percentage"],
      data: [{ entidade: "Alfa", ranking_margem: 1, margem_percentage: 0.5 }]
    });

    expect(summary.highlights).toEqual([
      "ranking_margem: liderança na posição 1 para Alfa, com margem_percentage de 50,00%."
    ]);
  });

  it("does not convert currency in a percentage-named ranking metric", () => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_margem", "margem_percentage"],
      data: [
        { entidade: "Alfa", ranking_margem: 1, margem_percentage: "R$ 50,00" },
        { entidade: "Beta", ranking_margem: 2, margem_percentage: 0.2 }
      ]
    });

    expect(summary.highlights).toEqual(["ranking_margem: liderança na posição 1 para Alfa."]);
  });

  it("does not format a ranking leader's currency amount as a percentage", () => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_margem", "margem_perc_rol"],
      data: [
        { entidade: "Alfa", ranking_margem: 1, margem_perc_rol: "R$ 50,00" },
        { entidade: "Beta", ranking_margem: 2, margem_perc_rol: "10%" }
      ]
    });

    expect(summary.highlights).toEqual(["ranking_margem: liderança na posição 1 para Alfa."]);
  });

  it("does not interpret a partial perc token as a percentage", () => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_margem", "margem_percurso"],
      data: [{ entidade: "Alfa", ranking_margem: 1, margem_percurso: 0.5 }]
    });

    expect(summary.highlights).toEqual([
      "ranking_margem: liderança na posição 1 para Alfa, com margem_percurso de 0,5."
    ]);
  });

  it("recognizes percent-symbol metric columns in ranking summaries", () => {
    const columns = ["entidade", "ranking_margem", "margem_%"];
    const summary = generateExecutiveSummary({
      columns,
      data: [
        { entidade: "Alfa", ranking_margem: 1, "margem_%": 0.5 },
        { entidade: "Beta", ranking_margem: 2, "margem_%": "20%" }
      ]
    });

    expect(summary.highlights).toEqual([
      "ranking_margem: liderança na posição 1 para Alfa, com margem_% de 50,00%."
    ]);

    const invalidLeader = generateExecutiveSummary({
      columns,
      data: [
        { entidade: "Alfa", ranking_margem: 1, "margem_%": "R$ 50,00" },
        { entidade: "Beta", ranking_margem: 2, "margem_%": "20%" }
      ]
    });
    expect(invalidLeader.highlights).toEqual(["ranking_margem: liderança na posição 1 para Alfa."]);
  });

  it("does not treat other ranking positions as financial metrics", () => {
    const data = [
      { entidade: "Alfa", ranking_receita: 1, ranking_receita_anual: 3, receita_rs: 250 },
      { entidade: "Beta", ranking_receita: 2, ranking_receita_anual: 1, receita_rs: 150 }
    ];
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_receita", "ranking_receita_anual", "receita_rs"],
      data
    });

    expect(summary.highlights.map(normalizeText)).toEqual([
      "ranking_receita: liderança na posição 1 para Alfa, com receita_rs de R$ 250,00.",
      "ranking_receita_anual: liderança na posição 1 para Beta, com receita_rs de R$ 150,00."
    ]);

    const ranksOnly = generateExecutiveSummary({
      columns: ["entidade", "ranking_receita", "ranking_receita_anual"],
      data
    });
    expect(ranksOnly.highlights).toEqual([
      "ranking_receita: liderança na posição 1 para Alfa.",
      "ranking_receita_anual: liderança na posição 1 para Beta."
    ]);
  });

  it("summarizes ranking without inventing unrelated metrics", () => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_global", "valor_total"],
      data: [
        { entidade: "A", ranking_global: 1, valor_total: 500 },
        { entidade: "B", ranking_global: 2, valor_total: 600 }
      ]
    });
    const highlight = summary.highlights.join(" ");

    expect(highlight).toContain("ranking_global");
    expect(highlight).toContain("A");
    expect(highlight).not.toContain("valor_total de");
  });

  it.each([null, "", "indisponível", 0])(
    "reports the ranking leader with metric %j only when it is numeric",
    (leaderMetric) => {
      const summary = generateExecutiveSummary({
        columns: ["entidade", "ranking_opex", "opex_rs"],
        data: [
          { entidade: "Alfa", ranking_opex: 1, opex_rs: leaderMetric },
          { entidade: "Beta", ranking_opex: 2, opex_rs: 2000 }
        ]
      });

      const metricText = leaderMetric === 0 ? ", com opex_rs de R$ 0,00" : "";
      expect(summary.highlights.map(normalizeText)).toEqual([
        `ranking_opex: liderança na posição 1 para Alfa${metricText}.`
      ]);
    }
  );

  it("uses the category rather than a ranking column with a category-like name", () => {
    const summary = generateExecutiveSummary({
      columns: ["ranking_categoria", "categoria"],
      data: [
        { ranking_categoria: 2, categoria: "Alimentos" },
        { ranking_categoria: 1, categoria: "Serviços" },
        { ranking_categoria: 1, categoria: "Produtos" }
      ]
    });

    expect(summary.highlights).toEqual([
      "ranking_categoria: liderança na posição 1 para Serviços, Produtos."
    ]);
  });

  it("uses another available category when a ranking leader lacks the preferred label", () => {
    const summary = generateExecutiveSummary({
      columns: ["marca", "entidade", "setor", "ranking_geral"],
      data: [
        { marca: null, entidade: "Alfa", setor: "Vendas", ranking_geral: 1 },
        { marca: "Beta", entidade: "B", setor: "Financeiro", ranking_geral: 1 },
        { marca: "", entidade: "", setor: "Compras", ranking_geral: 1 },
        { marca: null, entidade: null, setor: null, ranking_geral: 1 },
        { marca: "Outro", entidade: "C", setor: "TI", ranking_geral: 2 }
      ]
    });

    expect(summary.highlights).toEqual([
      "ranking_geral: liderança na posição 1 para Alfa, Beta, Compras, linha 4."
    ]);
  });

  it("uses row numbers when only a category-like ranking column is available", () => {
    const summary = generateExecutiveSummary({
      columns: ["ranking_categoria"],
      data: [{ ranking_categoria: 2 }, { ranking_categoria: 1 }]
    });

    expect(summary.highlights).toEqual([
      "ranking_categoria: liderança na posição 1 para linha 2."
    ]);
  });

  it("retains textual classification columns as ranking labels", () => {
    const summary = generateExecutiveSummary({
      columns: ["ranking_categoria", "classificacao_categoria"],
      data: [
        { ranking_categoria: 1, classificacao_categoria: "Serviços" },
        { ranking_categoria: 2, classificacao_categoria: "Produtos" }
      ]
    });

    expect(summary.highlights).toEqual([
      "ranking_categoria: liderança na posição 1 para Serviços."
    ]);
  });

  it("handles ties at the best ranking position", () => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_geral"],
      data: [
        { entidade: "A", ranking_geral: 1 },
        { entidade: "B", ranking_geral: 1 },
        { entidade: "C", ranking_geral: 2 }
      ]
    });

    expect(summary.highlights.join(" ")).toContain("A, B");
  });

  it("summarizes large manual ranking results without exceeding the argument limit", () => {
    const rows = Array.from({ length: 200_000 }, (_, index) => ({
      entidade: `Linha ${index}`,
      ranking_geral: index === 10 || index === 199_999 ? 1 : 2
    }));
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_geral"],
      data: rows
    });

    expect(summary.highlights).toEqual([
      "ranking_geral: liderança na posição 1 para Linha 10, Linha 199999."
    ]);
    expect(rows[10].ranking_geral).toBe(1);
  });

  it("ignores invalid ranking values", () => {
    const summary = generateExecutiveSummary({
      columns: ["entidade", "ranking_geral"],
      data: [
        { entidade: "A", ranking_geral: null },
        { entidade: "B", ranking_geral: "inválido" },
        { entidade: "C", ranking_geral: 1 }
      ]
    });
    const highlight = summary.highlights.join(" ");

    expect(highlight).toContain("C");
    expect(highlight).not.toContain("A");
    expect(highlight).not.toContain("B");
  });
});
