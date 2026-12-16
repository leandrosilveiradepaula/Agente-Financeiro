import { describe, expect, it } from "vitest";
import {
  createNewSqlGenerationResetState,
  isLatestInterfaceRequest,
  resolveManualWatsonExecution
} from "@/lib/agent-interface-state";

describe("agent interface state helpers", () => {
  it("clears previous execution-derived state when a new SQL generation starts", () => {
    const resetState = createNewSqlGenerationResetState();

    expect(resetState.sql).toBe("");
    expect(resetState.generation).toEqual({
      response: null,
      isLoading: true,
      error: ""
    });
    expect(resetState.execution).toEqual({
      response: null,
      isLoading: false,
      error: "",
      message: "",
      source: null
    });
    expect(resetState.executiveSummaryState).toBeNull();
  });

  it("identifies stale async generation responses", () => {
    expect(isLatestInterfaceRequest(2, 2)).toBe(true);
    expect(isLatestInterfaceRequest(1, 2)).toBe(false);
  });

  it("creates independent deterministic reset snapshots", () => {
    const first = createNewSqlGenerationResetState();
    const second = createNewSqlGenerationResetState();

    expect(first).toEqual(second);
    first.generation.error = "previous error";
    first.execution.message = "previous message";
    expect(second.generation.error).toBe("");
    expect(second.execution.message).toBe("");
    expect(createNewSqlGenerationResetState()).toEqual(second);
  });

  it("compares request identifiers without accepting older or future responses", () => {
    expect(isLatestInterfaceRequest(0, 0)).toBe(true);
    expect(isLatestInterfaceRequest(0, 1)).toBe(false);
    expect(isLatestInterfaceRequest(2, 1)).toBe(false);
  });
});

describe("manual Watson execution", () => {
  it("rejects multiple result envelopes instead of silently loading only the first", () => {
    const payload = [
      { columns: ["valor"], rows: [{ valor: 10 }], row_count: 1 },
      { columns: ["valor"], rows: [{ valor: 20 }], row_count: 1 }
    ];

    const result = resolveManualWatsonExecution(JSON.stringify(payload));
    expect(result.response).toBeNull();
    expect(result.error).toBe("O JSON contém múltiplos retornos. Carregue um resultado por vez.");
  });

  it("continues to load a single result wrapped in an array", () => {
    const payload = [{ columns: ["valor"], rows: [{ valor: 10 }], row_count: 1 }];
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.error).toBe("");
    expect(result.response?.data).toEqual([{ valor: 10 }]);
  });

  it("does not discard a later failure or a second bare row", () => {
    for (const payload of [
      [{ rows: [{ valor: 10 }] }, { success: false, error_message: "Falha" }],
      [{ valor: 10 }, { valor: 20 }]
    ]) {
      const result = resolveManualWatsonExecution(JSON.stringify(payload));
      expect(result.response).toBeNull();
      expect(result.error).toBe("O JSON contém múltiplos retornos. Carregue um resultado por vez.");
    }
  });

  it.each([
    [{ success: false, rows: [{ marca: "A" }] }, "A execução no Watson falhou."],
    [
      { success: true, result: { success: false, rows: [{ marca: "A" }], message: "Tempo limite excedido" } },
      "Tempo limite excedido"
    ],
    [{ success: false, error_message: "Consulta interrompida" }, "Consulta interrompida"]
  ])("shows the failure reported by %j", (payload, error) => {
    expect(resolveManualWatsonExecution(JSON.stringify(payload))).toEqual({
      response: null,
      isLoading: false,
      error,
      message: "",
      source: "manual"
    });
  });

  it("loads a successful manual result with inferred columns", () => {
    const result = resolveManualWatsonExecution('{"rows":[{"marca":"A"}]}');

    expect(result.error).toBe("");
    expect(result.response?.columns).toEqual(["marca"]);
    expect(result.response?.data).toEqual([{ marca: "A" }]);
    expect(result.message).toContain("Colunas inferidas");
  });

  it("shows inferred columns when manual input provides only blank column names", () => {
    const result = resolveManualWatsonExecution(JSON.stringify({
      columns: ["", "  "],
      rows: [{ marca: "A", valor: 25 }]
    }));

    expect(result.error).toBe("");
    expect(result.response?.columns).toEqual(["marca", "valor"]);
    expect(result.response?.data).toEqual([{ marca: "A", valor: 25 }]);
    expect(result.message).toContain("Colunas inferidas");
  });

  it.each([
    ["not json", "JSON inválido. Verifique o conteúdo colado."],
    ["null", "Nenhum dado encontrado no retorno."],
    ['{"rows":[]}', "Nenhum dado encontrado no retorno."],
    ['{"rows":[{}]}', "Formato inesperado no retorno do Watson."]
  ])("rejects invalid or empty input %s", (json, error) => {
    expect(resolveManualWatsonExecution(json)).toEqual({
      response: null,
      isLoading: false,
      error,
      message: "",
      source: "manual"
    });
  });

  it.each([
    { success: true, columns: ["marca", "valor"], data: [], row_count: 0, query_id: "q1" },
    { result: { columns: ["marca", "valor"], rows: [], rowCount: 0, queryId: "q1" } },
    { columns: ["marca", "valor"], rows: [], rowCount: "0", query_id: "q1" }
  ])("loads a complete zero-row result with columns: %j", (payload) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.error).toBe("");
    expect(result.message).toBe("Resultado carregado com sucesso.");
    expect(result.response).toMatchObject({
      success: true,
      columns: ["marca", "valor"],
      data: [],
      row_count: 0,
      query_id: "q1"
    });
  });

  it.each([
    { columns: ["valor"], data: [], rows: [{ valor: 100 }], row_count: 0 },
    { columns: ["valor"], data: [], row_count: 0, result: { rows: [{ valor: 100 }] } },
    { result: { columns: ["valor"], data: [], rows: [{ valor: 100 }], row_count: 0 } }
  ])("rejects a seemingly complete empty result that masks populated rows: %j", (payload) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));
    expect(result.response).toBeNull();
    expect(result.error).toBe("O JSON contém listas de dados conflitantes. Corrija o retorno antes de carregar.");
  });

  it("accepts redundant empty aliases and preserves a populated preferred alias", () => {
    const empty = resolveManualWatsonExecution(JSON.stringify({
      columns: ["valor"], data: [], rows: [], row_count: 0, result: { rows: [] }
    }));
    expect(empty.error).toBe("");
    expect(empty.response?.data).toEqual([]);

    const populated = resolveManualWatsonExecution(JSON.stringify({
      columns: ["valor"], data: [{ valor: 100 }], row_count: 1, result: { rows: [] }
    }));
    expect(populated.error).toBe("");
    expect(populated.response?.data).toEqual([{ valor: 100 }]);
  });

  it.each([
    { payload: { columns: ["valor"], data: [{ valor: 100 }], rows: [{ valor: 200 }] } },
    { payload: { columns: ["valor"], rows: [{ valor: 100 }], result: { data: [{ valor: 100 }, { valor: 200 }] } } },
    { payload: { result: { columns: ["valor"], data: [{ valor: 100 }, { valor: 200 }], rows: [{ valor: 200 }, { valor: 100 }] } } },
    { payload: [{ columns: ["valor"], data: [{ valor: 100 }], result: { rows: [{ valor: null }] } }] }
  ])("rejects conflicting populated row aliases rather than discarding data: %j", ({ payload }) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));
    expect(result.response).toBeNull();
    expect(result.error).toBe("O JSON contém listas de dados conflitantes. Corrija o retorno antes de carregar.");
  });

  it("accepts equivalent populated aliases even when object key order differs", () => {
    const result = resolveManualWatsonExecution(JSON.stringify({
      columns: ["nome", "valor"],
      data: [{ nome: "A", valor: 100 }, { nome: "B", valor: null }],
      rows: [{ valor: 100, nome: "A" }, { valor: null, nome: "B" }],
      result: { data: [{ nome: "A", valor: 100 }, { nome: "B", valor: null }] }
    }));
    expect(result.error).toBe("");
    expect(result.response?.data).toEqual([{ nome: "A", valor: 100 }, { nome: "B", valor: null }]);
  });

  it("accepts a complete empty result with serialized false but rejects nested serialized true", () => {
    const payload = { columns: ["marca"], rows: [], row_count: 0, truncated: "false" };
    expect(resolveManualWatsonExecution(JSON.stringify(payload)).response?.truncated).toBe(false);
    const incomplete = resolveManualWatsonExecution(JSON.stringify({
      ...payload, result: { truncated: "true" }
    }));
    expect(incomplete.response).toBeNull();
    expect(incomplete.error).toBe("Nenhum dado encontrado no retorno.");
  });

  it.each([
    { columns: ["marca"] },
    { columns: ["marca"], rows: [] },
    { columns: ["marca"], rows: [], row_count: "inválido" },
    { columns: ["marca"], rows: [], row_count: -1 },
    { result: { columns: ["marca"], data: [], rowCount: null } },
    { columns: ["marca"], rows: [], row_count: 3 },
    { columns: ["marca"], rows: [], truncated: true },
    { truncated: false, result: { columns: ["marca"], rows: [], row_count: 0, truncated: true } }
  ])("does not mistake missing or incomplete rows for a zero-row result: %j", (payload) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.response).toBeNull();
    expect(result.error).toBe("Nenhum dado encontrado no retorno.");
  });

  it.each([
    { columns: ["valor"], rows: [], row_count: 0, rowCount: 3 },
    { columns: ["valor"], rows: [], row_count: "0", result: { row_count: "2" } },
    [{ result: { columns: ["valor"], data: [], row_count: 0, rowCount: 1 } }]
  ])("rejects an empty result when another valid count reports rows: %j", (payload) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.response).toBeNull();
    expect(result.error).toBe("O JSON contém quantidades de linhas conflitantes. Corrija o retorno antes de carregar.");
  });

  it.each([
    { rows: [{ valor: 10 }], row_count: 1, rowCount: 33 },
    { rows: [{ valor: 10 }], row_count: 1, result: { rowCount: "33" } },
    [{ result: { rows: [{ valor: 10 }], row_count: 33, rowCount: 1 } }],
    { rows: [{ valor: 10 }], row_count: 2, result: { row_count: 3 } }
  ])("rejects conflicting valid counts for populated results: %j", (payload) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.response).toBeNull();
    expect(result.error).toBe("O JSON contém quantidades de linhas conflitantes. Corrija o retorno antes de carregar.");
  });

  it("accepts agreeing populated counts and ignores invalid count aliases", () => {
    const result = resolveManualWatsonExecution(JSON.stringify({
      rows: [{ valor: 10 }], row_count: 3, rowCount: "3",
      result: { row_count: -1, rowCount: "inválido" }
    }));

    expect(result.error).toBe("");
    expect(result.response?.data).toEqual([{ valor: 10 }]);
    expect(result.response?.row_count).toBe(3);
  });

  it("accepts agreeing zero counts and ignores invalid count aliases", () => {
    const payload = {
      columns: ["valor"], rows: [], row_count: 0, rowCount: "0",
      result: { row_count: -1, rowCount: "inválido" }
    };
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.error).toBe("");
    expect(result.response?.data).toEqual([]);
    expect(result.response?.row_count).toBe(0);
  });

  it.each([
    { rows: [{ marca: "A" }], row_count: 0 },
    { result: { data: [{ marca: "A" }, { marca: "B" }], rowCount: "1", truncated: true } }
  ])("rejects a reported count smaller than the supplied rows: %j", (payload) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.response).toBeNull();
    expect(result.error).toBe("A quantidade de linhas informada é menor que os dados recebidos.");
  });

  it.each([
    { payload: { rows: [{ marca: "A" }, { marca: "B" }] }, rows: [{ marca: "A" }, { marca: "B" }], count: 2 },
    { payload: { rows: [{ marca: "A" }, { marca: "B" }], row_count: 2 }, rows: [{ marca: "A" }, { marca: "B" }], count: 2 },
    { payload: { result: { rows: [{ marca: "A" }], rowCount: 3, truncated: true } }, rows: [{ marca: "A" }], count: 3 }
  ])("accepts consistent or larger counts without changing the rows: $payload", ({ payload, rows, count }) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.error).toBe("");
    expect(result.response?.data).toEqual(rows);
    expect(result.response?.row_count).toBe(count);
  });

  it("does not load an empty result reported as a failure", () => {
    const result = resolveManualWatsonExecution(JSON.stringify({
      success: false, columns: ["marca"], rows: [], error_message: "Falha na consulta"
    }));

    expect(result.response).toBeNull();
    expect(result.error).toBe("Falha na consulta");
  });

  it.each([
    { rows: [{ marca: "A" }, { marca: { nome: "B" } }] },
    { result: { data: [{ marca: "A" }, null] } },
    [{ data: [42] }]
  ])("rejects results when normalization would discard rows: %j", (payload) => {
    expect(resolveManualWatsonExecution(JSON.stringify(payload))).toEqual({
      response: null,
      isLoading: false,
      error: "Formato inesperado no retorno do Watson.",
      message: "",
      source: "manual"
    });
  });

  it("preserves a reported failure even when its rows are invalid", () => {
    const result = resolveManualWatsonExecution(JSON.stringify({
      success: false,
      error_message: "Consulta interrompida",
      rows: [null]
    }));

    expect(result.error).toBe("Consulta interrompida");
    expect(result.response).toBeNull();
  });

  it("retains valid explicit columns and rows without inspecting unused fallback rows", () => {
    const rows = [{ marca: "A", valor: 0 }, { marca: "B", valor: null }];
    const result = resolveManualWatsonExecution(JSON.stringify({
      columns: ["marca", "valor"],
      data: rows,
      result: { rows: [null] }
    }));

    expect(result.error).toBe("");
    expect(result.response?.columns).toEqual(["marca", "valor"]);
    expect(result.response?.data).toEqual(rows);
    expect(result.message).toBe("Resultado carregado com sucesso.");
  });

  it.each([
    { columns: ["marca"], rows: [{ marca: "A", valor: 100 }] },
    { result: { columns: ["marca"], data: [{ marca: "A" }, { marca: "B", valor: 0 }] } }
  ])("rejects a declared schema that would hide row fields: %j", (payload) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.response).toBeNull();
    expect(result.error).toBe("As colunas informadas não incluem todos os campos dos dados. Corrija o JSON antes de carregar.");
  });

  it.each([
    { columns: ["marca", "valor", "valor"], rows: [{ marca: "A", valor: 100 }] },
    { result: { columns: ["valor", "valor"], data: [{ valor: 0 }] } },
    { columns: ["valor", "valor"], data: [], row_count: 0 }
  ])("rejects duplicate declared columns rather than displaying repeated values: %j", (payload) => {
    const result = resolveManualWatsonExecution(JSON.stringify(payload));

    expect(result.response).toBeNull();
    expect(result.error).toBe("As colunas informadas contêm nomes duplicados. Corrija o JSON antes de carregar.");
  });

  it("validates the selected column list without inspecting unused fallback columns", () => {
    const rows = [{ valor: 1, VALOR: 2 }];
    const result = resolveManualWatsonExecution(JSON.stringify({
      columns: ["valor", "VALOR"], rows,
      result: { columns: ["valor", "valor"] }
    }));

    expect(result.error).toBe("");
    expect(result.response?.columns).toEqual(["valor", "VALOR"]);
    expect(result.response?.data).toEqual(rows);
  });

  it("accepts sparse rows and unused declared columns without changing their order", () => {
    const rows = [{ marca: "A", valor: 0 }, { marca: "B" }];
    const result = resolveManualWatsonExecution(JSON.stringify({
      columns: ["valor", "marca", "setor"], rows
    }));

    expect(result.error).toBe("");
    expect(result.response?.columns).toEqual(["valor", "marca", "setor"]);
    expect(result.response?.data).toEqual(rows);
  });

  it("honors an explicit empty row array over a populated fallback", () => {
    const result = resolveManualWatsonExecution(JSON.stringify({
      data: [],
      result: { rows: [{ marca: "A" }] }
    }));

    expect(result.response).toBeNull();
    expect(result.error).toBe("Nenhum dado encontrado no retorno.");
  });

  it.each([
    '{"rows":[{"valor":1e400}]}',
    '[{"result":{"data":[{"valor":-1e400}]}}]'
  ])("rejects numeric row values that overflow during JSON parsing: %s", (json) => {
    expect(resolveManualWatsonExecution(json)).toEqual({
      response: null,
      isLoading: false,
      error: "Formato inesperado no retorno do Watson.",
      message: "",
      source: "manual"
    });
  });

  it("preserves finite numeric row values", () => {
    const result = resolveManualWatsonExecution('{"rows":[{"valor":1e308,"zero":0}]}');

    expect(result.error).toBe("");
    expect(result.response?.data).toEqual([{ valor: 1e308, zero: 0 }]);
    expect(result.response?.columns).toEqual(["valor", "zero"]);
  });
});
