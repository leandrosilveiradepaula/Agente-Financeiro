import { describe, expect, it } from "vitest";
import { normalizeWatsonResult } from "@/lib/watson-result-normalization";

describe("normalizeWatsonResult", () => {
  it.each([
    { success: false, error_message: "Falha no segundo resultado" },
    { success: true, data: [{ valor: 20 }] },
    null
  ])("rejects multiple wrapped results without displaying or summarizing only the first", (second) => {
    const raw = [
      { success: true, query_id: "first", columns: ["valor"], data: [{ valor: 10 }], executive_summary: { paragraphs: ["Primeiro resultado"] } },
      second
    ];
    const result = normalizeWatsonResult(raw);

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("O retorno do Watson contém múltiplos resultados.");
    expect(result.error).toBe(result.error_message);
    expect(result.columns).toEqual([]);
    expect(result.data).toEqual([]);
    expect(result.row_count).toBe(0);
    expect(result.query_id).toBe("");
    expect(result.executive_summary).toBeUndefined();
    expect(result.raw).toBe(raw);
  });

  it.each([
    { payload: null }, { payload: "" }, { payload: "erro" }, { payload: 42 }, { payload: false },
    { payload: [] }, { payload: [null] }, { payload: ["erro"] },
    { payload: { result: "<html>erro</html>" } }, { payload: { result: [] } }
  ])(
    "rejects malformed payloads instead of reporting an empty successful result: $payload",
    ({ payload }) => {
      const result = normalizeWatsonResult(payload);

      expect(result.success).toBe(false);
      expect(result.error_message).toBe("Formato inesperado no retorno do Watson.");
      expect(result.error).toBe(result.error_message);
      expect(result.columns).toEqual([]);
      expect(result.data).toEqual([]);
      expect(result.raw).toBe(payload);
    }
  );

  it.each([
    { error: "Consulta falhou" },
    { error_message: "Consulta falhou" },
    { result: { errorMessage: "Consulta falhou" } },
    { message: "Solicitação recebida", result: { error: "Consulta falhou" } }
  ])("treats an error-only response without a success flag as a failure: %j", (payload) => {
    const result = normalizeWatsonResult(payload);

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Consulta falhou");
    expect(result.error).toBe("Consulta falhou");
    expect(result.data).toEqual([]);
    expect(result.raw).toBe(payload);
  });

  it("does not infer failure from a message, valid rows, or explicit success", () => {
    expect(normalizeWatsonResult({ message: "Concluído" }).success).toBe(true);
    expect(normalizeWatsonResult({ data: [], error: "Aviso" }).success).toBe(true);
    expect(normalizeWatsonResult({ success: true, error: "Aviso" }).success).toBe(true);
    expect(normalizeWatsonResult({ result: { success: true, error: "Aviso" } }).success).toBe(true);
  });

  it("preserves valid outer rows and explicit upstream errors with an unused malformed result", () => {
    const rows = [{ valor: 10 }];
    expect(normalizeWatsonResult({ data: rows, result: "unused" })).toMatchObject({ success: true, data: rows });
    expect(normalizeWatsonResult({ success: false, error_message: "Falha", result: "erro" }))
      .toMatchObject({ success: false, error_message: "Falha", data: [] });
  });

  it("continues to accept a single wrapped result", () => {
    const payload = { success: true, columns: ["valor"], data: [{ valor: 10 }], row_count: 1 };
    const result = normalizeWatsonResult([payload]);

    expect(result.success).toBe(true);
    expect(result.columns).toEqual(payload.columns);
    expect(result.data).toEqual(payload.data);
    expect(result.row_count).toBe(1);
  });

  it("normalizes the primary Watson JSON shape", () => {
    const result = normalizeWatsonResult({
      columns: ["marca", "setor", "opex_rs"],
      data: [{ marca: "Rivatti", setor: "Produção/CD", opex_rs: -578094.06 }],
      execution_time_ms: 503.66,
      query_id: "89780e1e",
      row_count: 33,
      success: true
    });

    expect(result.columns).toEqual(["marca", "setor", "opex_rs"]);
    expect(result.data).toHaveLength(1);
    expect(result.execution_time_ms).toBe(503.66);
    expect(result.query_id).toBe("89780e1e");
    expect(result.row_count).toBe(33);
    expect(result.success).toBe(true);
    expect(result.inferred_columns).toBe(false);
  });

  it("accepts rows and queryId aliases", () => {
    const result = normalizeWatsonResult({
      rows: [{ marca: "A", valor: 10 }],
      queryId: "abc",
      executionTimeMs: "12.5",
      rowCount: "1"
    });

    expect(result.columns).toEqual(["marca", "valor"]);
    expect(result.query_id).toBe("abc");
    expect(result.execution_time_ms).toBe(12.5);
    expect(result.row_count).toBe(1);
    expect(result.inferred_columns).toBe(true);
  });

  it("accepts result.data and calculates row count", () => {
    const result = normalizeWatsonResult({
      result: {
        data: [{ marca: "A" }, { marca: "B" }]
      }
    });

    expect(result.columns).toEqual(["marca"]);
    expect(result.row_count).toBe(2);
  });

  const metadataWithValidAliases = {
    row_count: "",
    rowCount: "33",
    execution_time_ms: "indisponível",
    executionTimeMs: "12.5",
    truncated: true,
    rows: [{ marca: "A" }]
  };

  it.each([metadataWithValidAliases, { result: metadataWithValidAliases }])(
    "uses valid numeric aliases when primary metadata is invalid (%j)",
    (payload) => {
      const result = normalizeWatsonResult(payload);

      expect(result.row_count).toBe(33);
      expect(result.execution_time_ms).toBe(12.5);
      expect(result.data).toHaveLength(1);
      expect(result.truncated).toBe(true);
    }
  );

  it.each([
    [{ truncated: false, result: { truncated: true } }, true],
    [{ truncated: true, result: { truncated: false } }, true],
    [{ truncated: false, result: { truncated: false } }, false],
    [{ result: { truncated: true } }, true],
    [{}, false]
  ])("preserves explicit truncation from either level: %j", (payload, expected) => {
    expect(normalizeWatsonResult(payload).truncated).toBe(expected);
  });

  it.each([
    [{ truncated: "false" }, false],
    [{ result: { truncated: " FALSE " } }, false],
    [{ truncated: " true " }, true],
    [{ truncated: false, result: { truncated: " TRUE " } }, true],
    [{ truncated: "false", result: { truncated: true } }, true],
    [{ truncated: "false", result: { truncated: "false" } }, false],
    [{ truncated: "unknown" }, true]
  ])("interprets serialized truncation flags without hiding nested truncation: %j", (payload, expected) => {
    expect(normalizeWatsonResult(payload).truncated).toBe(expected);
  });

  it.each([
    [false, 1, true],
    ["false", "unknown", true],
    [false, {}, true],
    [0, "false", false],
    ["false", 0, false],
    [null, "false", false],
    ["unknown", false, true]
  ])("combines conservative truncation flags from both envelopes (%j, %j)", (outer, nested, expected) => {
    const result = normalizeWatsonResult({
      truncated: outer,
      result: { truncated: nested, rows: [{ valor: 42 }], row_count: 1 }
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual([{ valor: 42 }]);
    expect(result.truncated).toBe(expected);
  });

  it("preserves valid primary numeric metadata, including zero", () => {
    const result = normalizeWatsonResult({
      ...metadataWithValidAliases,
      row_count: 0,
      execution_time_ms: 0
    });

    expect(result.row_count).toBe(0);
    expect(result.execution_time_ms).toBe(0);
  });

  it.each([-1, "-0.25", -Infinity, "1e999", "inválido"])(
    "ignores invalid elapsed time %s and uses the first valid alias",
    (invalid) => {
      expect(normalizeWatsonResult({
        execution_time_ms: invalid,
        executionTimeMs: invalid,
        result: { execution_time_ms: invalid, executionTimeMs: "12.5" }
      }).execution_time_ms).toBe(12.5);
      expect(normalizeWatsonResult({
        execution_time_ms: invalid,
        result: { executionTimeMs: invalid }
      }).execution_time_ms).toBeNull();
    }
  );

  it("keeps a zero or fractional elapsed time ahead of later aliases", () => {
    expect(normalizeWatsonResult({ execution_time_ms: 0, executionTimeMs: 10 }).execution_time_ms).toBe(0);
    expect(normalizeWatsonResult({ result: { execution_time_ms: "0.25", executionTimeMs: 10 } }).execution_time_ms).toBe(0.25);
    expect(normalizeWatsonResult({
      execution_time_ms: -10,
      executionTimeMs: 2.5,
      result: { execution_time_ms: 3, executionTimeMs: 4 }
    }).execution_time_ms).toBe(2.5);
  });

  it.each([-1, "-2", 1.5, "2.5", Number.MAX_SAFE_INTEGER + 1])(
    "skips invalid row count %j in favor of the next valid alias",
    (invalidCount) => {
      const rows = [{ marca: "A" }];
      const result = normalizeWatsonResult({
        row_count: invalidCount,
        rowCount: invalidCount,
        result: { row_count: invalidCount, rowCount: "33", rows, truncated: true }
      });

      expect(result.row_count).toBe(33);
      expect(result.data).toEqual(rows);
      expect(result.truncated).toBe(true);
    }
  );

  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    "falls back to the number of retained rows when all row counts are invalid (%j)",
    (invalidCount) => {
      const result = normalizeWatsonResult({
        row_count: invalidCount,
        rowCount: invalidCount,
        result: { row_count: invalidCount, rowCount: invalidCount },
        rows: [{ marca: "A" }, { marca: "B" }]
      });

      expect(result.row_count).toBe(2);
    }
  );

  it("skips non-array row fields and uses valid nested rows", () => {
    const rows = [{ marca: "A", valor: 10 }];
    const result = normalizeWatsonResult({
      data: {},
      rows: false,
      result: { data: "sem dados", rows }
    });

    expect(result.data).toEqual(rows);
    expect(result.columns).toEqual(["marca", "valor"]);
    expect(result.row_count).toBe(1);
  });

  it.each([
    { rows: [{ valor: 10 }, { valor: { amount: 20 } }] },
    { result: { data: [{ valor: 10 }, null] } },
    { rows: [{ valor: 10 }, { valor: Infinity }] },
    { rows: [42] }
  ])("rejects successful results if any selected rows cannot be retained: %j", (payload) => {
    const result = normalizeWatsonResult(payload);

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Formato inesperado no retorno do Watson.");
    expect(result.error).toBe(result.error_message);
    expect(result.data).toEqual([]);
  });

  it.each([
    { success: true, columns: ["valor"], data: { valor: 100 }, row_count: 1 },
    { rows: "sem dados" },
    { result: { data: false } },
    { data: null, result: { rows: 42 } }
  ])("rejects a malformed row container when no array alias exists: %j", (payload) => {
    const result = normalizeWatsonResult(payload);

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Formato inesperado no retorno do Watson.");
    expect(result.error).toBe(result.error_message);
    expect(result.data).toEqual([]);
  });

  it("accepts empty arrays and optional null aliases", () => {
    expect(normalizeWatsonResult({ data: null, result: { rows: [] } }).success).toBe(true);
    expect(normalizeWatsonResult({ data: null }).success).toBe(true);
    expect(normalizeWatsonResult({ data: {}, result: { rows: [] } }).success).toBe(true);
  });

  it("keeps upstream errors when a row container is malformed", () => {
    const result = normalizeWatsonResult({ success: false, error_message: "Consulta interrompida", rows: {} });

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Consulta interrompida");
    expect(result.data).toEqual([]);
  });

  it("preserves upstream failures even if their rows are malformed", () => {
    const result = normalizeWatsonResult({
      success: false, error_message: "Consulta interrompida", rows: [{ valor: 10 }, null]
    });

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Consulta interrompida");
    expect(result.data).toEqual([{ valor: 10 }]);
  });

  it("does not inspect rows from an unused fallback", () => {
    const rows = [{ valor: 10 }];
    const result = normalizeWatsonResult({ data: rows, result: { rows: [null] } });

    expect(result.success).toBe(true);
    expect(result.data).toEqual(rows);
  });

  it("preserves an explicit empty row array over a populated fallback", () => {
    const result = normalizeWatsonResult({
      data: [],
      result: { rows: [{ marca: "A" }] }
    });

    expect(result.data).toEqual([]);
    expect(result.row_count).toBe(0);
  });

  it.each([{ row_count: 33 }, { rowCount: "33" }])(
    "preserves the reported count of a truncated nested result (%j)",
    (count) => {
      const rows = [{ marca: "A" }];
      const result = normalizeWatsonResult({ result: { rows, truncated: true, ...count } });

      expect(result.row_count).toBe(33);
      expect(result.data).toEqual(rows);
      expect(result.truncated).toBe(true);
    }
  );

  it("gives the outer row count precedence, including zero", () => {
    const result = normalizeWatsonResult({ row_count: 0, result: { rowCount: 33 } });

    expect(result.row_count).toBe(0);
  });

  it.each([{ columns: undefined }, { columns: [] }])("keeps nested columns in order with outer columns $columns", ({ columns }) => {
    const rows = [{ marca: "A", opex_rs: 25 }];
    const result = normalizeWatsonResult({
      columns,
      result: { columns: ["setor", "marca"], rows }
    });

    expect(result.columns).toEqual(["setor", "marca"]);
    expect(result.data).toEqual(rows);
    expect(result.inferred_columns).toBe(false);
  });

  it("falls back to nested columns when outer column names are blank", () => {
    const rows = [{ marca: "A", valor: 25 }];
    const result = normalizeWatsonResult({
      columns: ["", " \t", null],
      result: { columns: ["valor", "marca"], rows }
    });

    expect(result.columns).toEqual(["valor", "marca"]);
    expect(result.data).toEqual(rows);
    expect(result.inferred_columns).toBe(false);
  });

  it("infers columns when both column lists contain only blank names", () => {
    const rows = [{ marca: "A", valor: 25 }];
    const result = normalizeWatsonResult({
      columns: ["  "],
      result: { columns: ["", "\t"], rows }
    });

    expect(result.columns).toEqual(["marca", "valor"]);
    expect(result.data).toEqual(rows);
    expect(result.inferred_columns).toBe(true);
  });

  it("discards blank names while preserving valid explicit column names and order", () => {
    const result = normalizeWatsonResult({
      columns: ["", " valor ", "\t", "marca"],
      rows: [{ " valor ": 25, marca: "A" }]
    });

    expect(result.columns).toEqual([" valor ", "marca"]);
    expect(result.inferred_columns).toBe(false);
  });

  it("gives explicit outer columns precedence over nested columns", () => {
    const result = normalizeWatsonResult({
      columns: ["marca"],
      result: { columns: ["setor"], rows: [{ marca: "A" }] }
    });

    expect(result.columns).toEqual(["marca"]);
    expect(result.inferred_columns).toBe(false);
  });

  it.each([undefined, true])("preserves an execution failure inside result when outer success is %s", (success) => {
    const result = normalizeWatsonResult({
      success,
      result: { success: false, error_message: "Execução falhou" }
    });

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Execução falhou");
  });

  it.each(["message", "error"])("preserves the nested %s diagnostic on failure", (key) => {
    const result = normalizeWatsonResult({
      result: { success: false, error_message: " ", [key]: " Tempo limite excedido " }
    });

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Tempo limite excedido");
    expect(result.error).toBe("Tempo limite excedido");
  });

  it("preserves an outer failure when result reports success", () => {
    const result = normalizeWatsonResult({ success: false, result: { success: true } });

    expect(result.success).toBe(false);
  });

  it("infers unique columns in first-seen order across sparse rows", () => {
    const rows = [{ marca: "A" }, { opex_rs: 25, marca: "B" }, { opex_rs: 0, setor: null }];
    const result = normalizeWatsonResult({ rows });

    expect(result.columns).toEqual(["marca", "opex_rs", "setor"]);
    expect(result.data).toEqual(rows);
    expect(result.inferred_columns).toBe(true);
  });

  it("keeps explicit columns when rows contain additional keys", () => {
    const result = normalizeWatsonResult({
      columns: ["marca"],
      rows: [{ marca: "A" }, { marca: "B", opex_rs: 25 }]
    });

    expect(result.columns).toEqual(["marca"]);
    expect(result.inferred_columns).toBe(false);
  });

  it("returns empty data for unexpected shapes", () => {
    const result = normalizeWatsonResult({ result: "sem dados" });

    expect(result.columns).toEqual([]);
    expect(result.data).toEqual([]);
    expect(result.row_count).toBe(0);
  });

  it("preserves backend keys without creating presentation aliases", () => {
    const result = normalizeWatsonResult({
      columns: [
        "grupo",
        "valor_realizado",
        "valor_orcado"
      ],
      data: [
        {
          grupo: "14 - IMPOSTO SOBRE O LUCRO",
          valor_realizado: "-R$ 999.476,60",
          valor_orcado: "-R$ 437.283,28"
        }
      ]
    });

    expect(result.columns).toEqual(["grupo", "valor_realizado", "valor_orcado"]);
    expect(result.data[0]).toEqual({
      grupo: "14 - IMPOSTO SOBRE O LUCRO",
      valor_realizado: "-R$ 999.476,60",
      valor_orcado: "-R$ 437.283,28"
    });
    expect("grupo_dre" in result.data[0]).toBe(false);
    expect("realizado_rs" in result.data[0]).toBe(false);
  });

  it.each([undefined, true])("prefers a nested failure diagnostic over an outer message when outer success is %s", (success) => {
    const rows = [{ marca: "A", valor: -12.5 }];
    const result = normalizeWatsonResult({
      success,
      message: "Solicitação recebida",
      result: { success: false, error_message: " Tempo limite excedido ", columns: ["valor", "marca"], rows }
    });

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Tempo limite excedido");
    expect(result.error).toBe("Tempo limite excedido");
    expect(result.columns).toEqual(["valor", "marca"]);
    expect(result.data).toEqual(rows);
  });

  it("keeps the outer diagnostic when both envelopes report failure", () => {
    const result = normalizeWatsonResult({
      success: false,
      error_message: "Falha externa",
      result: { success: false, error_message: "Falha interna" }
    });

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Falha externa");
    expect(result.error).toBe("Falha externa");
  });

  it("falls back to the outer diagnostic when a nested failure has none", () => {
    const result = normalizeWatsonResult({
      message: "Falha na execução",
      result: { success: false, error_message: " " }
    });

    expect(result.success).toBe(false);
    expect(result.error_message).toBe("Falha na execução");
    expect(result.error).toBe("Falha na execução");
  });
});

it("requires explicit success values in both envelopes to be boolean", () => {
  const rows = [{ marca: "A", valor: 10 }];
  const columns = ["valor", "marca"];
  const malformed = ["false", 0, 1, [], {}, [true], { success: true }];

  for (const success of malformed) {
    for (const outer of [true, false]) {
      const result = normalizeWatsonResult({
        ...(outer ? { success } : { success: true }),
        result: {
          ...(outer ? { success: true } : { success }),
          rows,
          columns,
          error_message: " Falha "
        }
      });

      expect(result.success).toBe(false);
      expect(result.data).toEqual(rows);
      expect(result.columns).toEqual(columns);
      expect(result.row_count).toBe(1);
      expect(result.error_message).toBe("Falha");
      expect(result.error).toBe("Falha");
    }
  }

  const states = [
    { fields: {}, succeeds: true },
    { fields: { success: null }, succeeds: true },
    { fields: { success: true }, succeeds: true },
    { fields: { success: false }, succeeds: false }
  ];

  for (const outer of states) {
    for (const nested of states) {
      const result = normalizeWatsonResult({
        ...outer.fields,
        result: { ...nested.fields, rows, columns, error_message: " Falha " }
      });

      expect(result.success).toBe(outer.succeeds && nested.succeeds);
      expect(result.data).toEqual(rows);
      expect(result.columns).toEqual(columns);
      expect(result.error_message).toBe("Falha");
      expect(result.error).toBe("Falha");
    }
  }
});
