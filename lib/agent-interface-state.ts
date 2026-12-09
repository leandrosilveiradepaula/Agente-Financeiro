import { normalizeWatsonResult } from "@/lib/watson-result-normalization";
import type { ExecuteWatsonResponse, ExecutiveSummaryResult, GenerateSqlResponse } from "@/lib/types";

export type GenerationStateSnapshot = {
  response: GenerateSqlResponse | null;
  isLoading: boolean;
  error: string;
};

export type ExecutionStateSnapshot = {
  response: ExecuteWatsonResponse | null;
  isLoading: boolean;
  error: string;
  message: string;
  source: "automatico" | "manual" | null;
};

export type ExecutiveSummaryStateSnapshot = {
  resultKey: string;
  summary: ExecutiveSummaryResult;
} | null;

export function createNewSqlGenerationResetState() {
  return {
    sql: "",
    generation: {
      response: null,
      isLoading: true,
      error: ""
    } satisfies GenerationStateSnapshot,
    execution: {
      response: null,
      isLoading: false,
      error: "",
      message: "",
      source: null
    } satisfies ExecutionStateSnapshot,
    executiveSummaryState: null satisfies ExecutiveSummaryStateSnapshot
  };
}

export function isLatestInterfaceRequest(requestId: number, latestRequestId: number) {
  return requestId === latestRequestId;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasDiscardedManualRows(raw: unknown, retainedCount: number): boolean {
  const payload = Array.isArray(raw) ? raw[0] : raw;
  const record: Record<string, unknown> =
    isRecord(payload) ? payload : {};
  const nested = record.result;
  const result: Record<string, unknown> =
    isRecord(nested) ? nested : {};
  const rowSource = [record.data, record.rows, result.data, result.rows].find(Array.isArray);

  return Array.isArray(rowSource) && rowSource.length !== retainedCount;
}

export function resolveManualWatsonExecution(json: string): ExecutionStateSnapshot {
  const initialState = {
    response: null,
    isLoading: false,
    error: "",
    message: "",
    source: "manual"
  } as const;

  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ...initialState, error: "JSON inválido. Verifique o conteúdo colado." };
  }

  const normalized = normalizeWatsonResult(raw);

  if (!normalized.success) {
    return {
      ...initialState,
      error: normalized.error_message || "A execução no Watson falhou."
    };
  }

  if (
    hasDiscardedManualRows(raw, normalized.data.length) ||
    normalized.data.some((row) =>
      Object.values(row).some((value) => typeof value === "number" && !Number.isFinite(value))
    )
  ) {
    return { ...initialState, error: "Formato inesperado no retorno do Watson." };
  }

  if (!normalized.data.length) {
    return { ...initialState, error: "Nenhum dado encontrado no retorno." };
  }

  if (!normalized.columns.length) {
    return { ...initialState, error: "Formato inesperado no retorno do Watson." };
  }

  return {
    ...initialState,
    response: normalized,
    message: normalized.inferred_columns
      ? "Resultado carregado com sucesso. Colunas inferidas automaticamente a partir dos dados."
      : "Resultado carregado com sucesso."
  };
}
