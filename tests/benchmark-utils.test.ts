import { describe, expect, it } from "vitest";
import { BENCHMARK_CASES } from "@/lib/benchmark-cases";
import {
  buildBenchmarkMarkdown,
  normalizeBenchmarkText,
  summarizeBenchmarkResults,
  validateBenchmarkResponse
} from "@/lib/benchmark-utils";

describe("benchmark utilities", () => {
  it("normalizes accents and casing for contains checks", () => {
    expect(normalizeBenchmarkText("Variação ORÇADO  x   Realizado")).toBe(
      "variacao orcado x realizado"
    );
  });

  it("approves a valid backend response for the budget overrun case", () => {
    const benchmarkCase = BENCHMARK_CASES[0];
    const result = validateBenchmarkResponse({
      benchmarkCase,
      generateResponse: {
        success: true,
        agent_version: "v",
        detected_intent: "estouro_orcamento",
        validation_status: "aprovado",
        sql: "SELECT 1",
        raw: null
      },
      executeResponse: {
        success: true,
        query_id: "abc123",
        execution_time_ms: 100,
        row_count: 30,
        columns: ["conta_contabil"],
        data: [{ conta_contabil: "5.03.01.01.01" }],
        raw: null,
        relatorio_executivo: {
          title: "Resumo executivo",
          paragraphs: [
            "A análise identifica os maiores estouros de orçamento do mês, excluindo Receita de Vendas"
          ],
          highlights: ["Ranking utilizado: ranking_geral."],
          warnings: [
            "Receita de Vendas não deve entrar nesta leitura de estouro de orçamento"
          ],
          intent: "estouro_orcamento"
        },
        relatorio_executivo_markdown: "# Relatório"
      },
      generationTimeMs: 10,
      executionTimeMs: 20,
      totalTimeMs: 30
    });

    expect(result.status).toBe("aprovado");
    expect(result.queryId).toBe("abc123");
  });

  it("flags attention when expected text or markdown is missing", () => {
    const benchmarkCase = BENCHMARK_CASES[2];
    const result = validateBenchmarkResponse({
      benchmarkCase,
      generateResponse: {
        success: true,
        agent_version: "v",
        detected_intent: "comparativo_marcas",
        validation_status: "aprovado",
        sql: "SELECT 1",
        raw: null
      },
      executeResponse: {
        success: true,
        query_id: "abc123",
        execution_time_ms: 100,
        row_count: 1,
        columns: ["marca"],
        data: [{ marca: "Rivatti" }],
        raw: null,
        relatorio_executivo: {
          title: "Resumo executivo",
          paragraphs: ["Texto genérico"],
          highlights: [],
          intent: "comparativo_marcas"
        }
      },
      generationTimeMs: 10,
      executionTimeMs: 20,
      totalTimeMs: 30
    });

    expect(result.status).toBe("atencao");
    expect(result.validationMessages.join(" ")).toContain("Markdown executivo ausente");
    expect(result.validationMessages.join(" ")).toContain("Texto esperado ausente");
  });

  it("summarizes and builds markdown results", () => {
    const results = [
      {
        caseId: "a",
        status: "aprovado" as const,
        question: "Pergunta A",
        expectedIntent: "a",
        actualIntent: "a",
        totalTimeMs: 100,
        generationTimeMs: 40,
        executionTimeMs: 60,
        validationMessages: ["ok"]
      },
      {
        caseId: "b",
        status: "erro" as const,
        question: "Pergunta B",
        expectedIntent: "b",
        validationMessages: ["erro"]
      }
    ];

    expect(summarizeBenchmarkResults(results)).toMatchObject({
      total: 2,
      approved: 1,
      errors: 1,
      averageTotalMs: 100
    });
    expect(buildBenchmarkMarkdown({ baseline: "baseline", results })).toContain(
      "# Benchmark e Homologação"
    );
  });

  const validInput = () => ({
    benchmarkCase: BENCHMARK_CASES[1],
    generateResponse: {
      success: true,
      agent_version: "v",
      detected_intent: "orcado_vs_realizado",
      validation_status: "aprovado",
      sql: "SELECT 1",
      raw: null
    },
    executeResponse: {
      success: true,
      query_id: "id",
      execution_time_ms: 1,
      row_count: 30,
      columns: ["valor"],
      data: [{ valor: -123.45 }],
      raw: null,
      truncated: true,
      executive_summary: {
        title: "Resumo",
        paragraphs: ["principal variação observada"],
        highlights: [],
        intent: "orcado_vs_realizado"
      },
      relatorio_executivo_markdown: "# Relatório"
    },
    generationTimeMs: 0,
    executionTimeMs: 10,
    totalTimeMs: 10
  });

  it("accepts partial data and zero duration without changing financial values", () => {
    const input = validInput();
    const result = validateBenchmarkResponse(input);
    expect(result.status).toBe("aprovado");
    expect(result.rowCount).toBe(30);
    expect(result.generationTimeMs).toBe(0);
    expect(input.executeResponse.data[0].valor).toBe(-123.45);
  });

  it("flags a reported total smaller than the returned rows without rejecting partial results", () => {
    const input = validInput();
    const data = [{ valor: -123.45 }, { valor: 50 }];
    const original = JSON.stringify(data);
    for (const truncated of [false, true]) {
      const executeResponse = { ...input.executeResponse, data, truncated };
      const contradictory = validateBenchmarkResponse({
        ...input, executeResponse: { ...executeResponse, row_count: 1 }
      });
      expect(contradictory.status).toBe("atencao");
      expect(contradictory.validationMessages).toContain("row_count é menor que a quantidade de linhas retornadas.");
      expect(contradictory.rowCount).toBe(1);

      for (const count of [2, 30]) {
        const valid = validateBenchmarkResponse({
          ...input, executeResponse: { ...executeResponse, row_count: count }
        });
        expect(valid.status).toBe("aprovado");
      }
    }
    expect(JSON.stringify(data)).toBe(original);
  });

  it("flags invalid timings and omits them from the result", () => {
    for (const invalid of [NaN, Infinity, -Infinity, -1, "10"] as unknown[]) {
      const input = validInput();
      const result = validateBenchmarkResponse({
        ...input,
        generationTimeMs: invalid as number,
        executionTimeMs: invalid as number,
        totalTimeMs: invalid as number
      });
      expect(result.status).toBe("atencao");
      expect(result.generationTimeMs).toBeUndefined();
      expect(result.executionTimeMs).toBeUndefined();
      expect(result.totalTimeMs).toBeUndefined();
      expect(result.validationMessages).toEqual(expect.arrayContaining([
        "generationTimeMs inválido.", "executionTimeMs inválido.", "totalTimeMs inválido."
      ]));
    }
  });

  it("excludes invalid timings independently from averages and marks them in markdown", () => {
    const base = { caseId: "a", status: "aprovado" as const, question: "q", expectedIntent: "i", validationMessages: ["ok"] };
    const results = [
      { ...base, totalTimeMs: 0, generationTimeMs: 10, executionTimeMs: NaN },
      { ...base, totalTimeMs: 20, generationTimeMs: -1, executionTimeMs: Infinity },
      { ...base, totalTimeMs: NaN, generationTimeMs: 30, executionTimeMs: -2 },
      { ...base }
    ];
    expect(summarizeBenchmarkResults(results)).toMatchObject({
      averageTotalMs: 10,
      averageGenerationMs: 20,
      averageExecutionMs: null
    });
    const markdown = buildBenchmarkMarkdown({ baseline: "b", results });
    expect(markdown).toContain("Tempo médio execução Watson: Não informado");
    expect(markdown).toContain("Tempo execução Watson: Inválido");
    expect(markdown).toContain("Tempo total: Não informado");
    expect(summarizeBenchmarkResults([
      { ...base, totalTimeMs: Number.MAX_VALUE },
      { ...base, totalTimeMs: Number.MAX_VALUE }
    ]).averageTotalMs).toBe(Number.MAX_VALUE);
  });

  it("distinguishes malformed response evidence without throwing", () => {
    const input = validInput();
    const malformed = {
      ...input.executeResponse,
      success: "true",
      row_count: NaN,
      columns: "valor",
      data: [null],
      executive_summary: { paragraphs: "principal variação observada", highlights: [], intent: "orcado_vs_realizado" },
      relatorio_executivo_markdown: 42
    } as unknown as typeof input.executeResponse;
    const result = validateBenchmarkResponse({ ...input, executeResponse: malformed });
    expect(result.status).toBe("atencao");
    expect(result.rowCount).toBeUndefined();
    expect(result.validationMessages).toEqual(expect.arrayContaining([
      "Execução Watson não retornou success true.",
      "Resposta com columns inválidas.",
      "Resposta com data inválida.",
      "row_count inválido.",
      "Relatório executivo com paragraphs inválido.",
      "Markdown executivo inválido."
    ]));
  });

  it("rejects malformed row counts while retaining the zero-row approval rule", () => {
    for (const count of [undefined, null, "30", NaN, Infinity, -1, 1.5]) {
      const input = validInput();
      const result = validateBenchmarkResponse({
        ...input,
        executeResponse: { ...input.executeResponse, row_count: count as number }
      });
      expect(result.status).toBe("atencao");
      expect(result.validationMessages).toContain("row_count inválido.");
    }
    const input = validInput();
    const empty = validateBenchmarkResponse({
      ...input,
      executeResponse: { ...input.executeResponse, row_count: 0, data: [] }
    });
    expect(empty.validationMessages).toContain("row_count não é maior que zero.");
    expect(empty.validationMessages).toContain("Resposta sem data.");
  });
});
