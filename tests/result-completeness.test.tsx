import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultCompletenessWarning } from "@/components/ResultCompletenessWarning";
import { resolveManualWatsonExecution } from "@/lib/agent-interface-state";
import { resultCompletenessWarning } from "@/lib/result-completeness";
import type { ExecuteWatsonResponse } from "@/lib/types";

const complete: ExecuteWatsonResponse = {
  success: true,
  query_id: "q1",
  execution_time_ms: 10,
  row_count: 1,
  columns: ["valor"],
  data: [{ valor: 100 }],
  raw: null
};

describe("result completeness warning", () => {
  it("warns when the reported total exceeds loaded rows, including manual results", () => {
    const result = resolveManualWatsonExecution(JSON.stringify({
      columns: ["valor"], rows: [{ valor: 100 }], row_count: 33
    })).response;
    expect(result).not.toBeNull();
    const markup = renderToStaticMarkup(<ResultCompletenessWarning result={result} />);
    expect(markup).toContain('role="status"');
    expect(markup).toContain("1 de 33 linhas informadas foram carregadas");
    expect(markup).toContain("A tabela e o resumo executivo");
  });

  it("warns for an explicit truncation even when no larger total is available", () => {
    const markup = renderToStaticMarkup(<ResultCompletenessWarning result={{ ...complete, truncated: true }} />);
    expect(markup).toContain("sinalizado como truncado");
    expect(markup).toContain("Total de linhas carregadas: 1");
  });

  it("warns when a nested result is truncated despite a complete wrapper", () => {
    const result = resolveManualWatsonExecution(JSON.stringify({
      truncated: false,
      result: { columns: ["valor"], rows: [{ valor: 100 }], row_count: 1, truncated: true }
    })).response;

    expect(result?.truncated).toBe(true);
    const markup = renderToStaticMarkup(<ResultCompletenessWarning result={result ?? null} />);
    expect(markup).toContain("sinalizado como truncado");
    expect(markup).toContain("Total de linhas carregadas: 1");
  });

  it("shows a warning only for serialized true truncation flags", () => {
    for (const [outer, nested, expected] of [
      ["false", undefined, false],
      [false, "true", true],
      ["false", true, true]
    ] as const) {
      const result = resolveManualWatsonExecution(JSON.stringify({
        columns: ["valor"], rows: [{ valor: 100 }], row_count: 1,
        truncated: outer, result: { truncated: nested }
      })).response;

      expect(result?.truncated).toBe(expected);
      const markup = renderToStaticMarkup(<ResultCompletenessWarning result={result ?? null} />);
      expect(markup.includes("sinalizado como truncado")).toBe(expected);
    }
  });

  it("warns when a wrapper's false flag would hide a conservatively truncated nested result", () => {
    for (const truncated of [1, "unknown"]) {
      const result = resolveManualWatsonExecution(JSON.stringify({
        truncated: false,
        result: { columns: ["valor"], rows: [{ valor: 100 }], row_count: 1, truncated }
      })).response;

      expect(result?.truncated).toBe(true);
      expect(renderToStaticMarkup(<ResultCompletenessWarning result={result ?? null} />))
        .toContain("sinalizado como truncado");
    }
  });

  it("does not warn for complete, empty, absent, or failed results", () => {
    for (const result of [complete, { ...complete, data: [], row_count: 0 }, null, { ...complete, success: false, truncated: true }]) {
      expect(renderToStaticMarkup(<ResultCompletenessWarning result={result} />)).toBe("");
    }
  });

  it("does not infer missing rows from invalid counts", () => {
    expect(resultCompletenessWarning({ loadedRows: 1, rowCount: NaN })).toBeNull();
    expect(resultCompletenessWarning({ loadedRows: 1, rowCount: 1.5 })).toBeNull();
    expect(resultCompletenessWarning({ loadedRows: 1, rowCount: 0 })).toBeNull();
  });
});
