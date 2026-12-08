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
});

describe("manual Watson execution", () => {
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
});
