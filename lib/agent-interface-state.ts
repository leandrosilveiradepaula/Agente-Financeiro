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

function manualRowSources(raw: unknown): unknown[][] {
  const payload = Array.isArray(raw) ? raw[0] : raw;
  const record: Record<string, unknown> =
    isRecord(payload) ? payload : {};
  const nested = record.result;
  const result: Record<string, unknown> =
    isRecord(nested) ? nested : {};

  return [record.data, record.rows, result.data, result.rows].filter(Array.isArray);
}

function isComparableRow(row: unknown): row is Record<string, string | number | boolean | null> {
  return isRecord(row) && Object.values(row).every((value) =>
    value === null || typeof value === "string" || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

// Compare row aliases without depending on JSON object key order. Row order,
// however, is significant for the displayed result and exported data.
function sameRows(first: unknown[], second: unknown[]): boolean {
  return first.length === second.length && first.every((row, index) => {
    const other = second[index];
    if (!isRecord(row) || !isRecord(other)) return false;
    const keys = Object.keys(row);
    return keys.length === Object.keys(other).length && keys.every((key) =>
      Object.prototype.hasOwnProperty.call(other, key) && row[key] === other[key]
    );
  });
}

// Normalization falls back to data.length when the count is missing or invalid.
// For an empty result, that fallback is not evidence of an explicit zero count.
function explicitRowCounts(raw: unknown): number[] {
  const payload = Array.isArray(raw) ? raw[0] : raw;
  const record = isRecord(payload) ? payload : {};
  const result = isRecord(record.result) ? record.result : {};

  return [record.row_count, record.rowCount, result.row_count, result.rowCount].flatMap((value) => {
    const count = typeof value === "number" ? value :
      typeof value === "string" && value.trim() ? Number(value) : NaN;
    return Number.isSafeInteger(count) && count >= 0 ? [count] : [];
  });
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

  // The normalizer accepts a single wrapped result and reads only its first
  // item. Reject larger arrays here so manual input cannot silently lose data.
  if (Array.isArray(raw) && raw.length > 1) {
    return { ...initialState, error: "O JSON contém múltiplos retornos. Carregue um resultado por vez." };
  }

  const normalized = normalizeWatsonResult(raw);

  if (!normalized.success) {
    return {
      ...initialState,
      error: normalized.error_message || "A execução no Watson falhou."
    };
  }

  const rowSources = manualRowSources(raw);
  const rowSource = rowSources[0];

  if (
    (rowSource && rowSource.length !== normalized.data.length) ||
    normalized.data.some((row) =>
      Object.values(row).some((value) => typeof value === "number" && !Number.isFinite(value))
    )
  ) {
    return { ...initialState, error: "Formato inesperado no retorno do Watson." };
  }

  // A total count cannot be smaller than the rows actually supplied, even
  // when the result is truncated. Do not present contradictory metadata.
  if (normalized.data.length && normalized.row_count < normalized.data.length) {
    return { ...initialState, error: "A quantidade de linhas informada é menor que os dados recebidos." };
  }

  // An explicit, complete zero-row result with a schema is a valid query result.
  // Missing rows or contradictory metadata must not be presented as an empty result.
  const rowCounts = explicitRowCounts(raw);
  if (!normalized.data.length && !(
    rowSource && normalized.columns.length && normalized.row_count === 0 &&
    rowCounts.includes(0) && !normalized.truncated
  )) {
    return { ...initialState, error: "Nenhum dado encontrado no retorno." };
  }

  // A preferred count must not hide a different valid total in another alias,
  // including for populated results where it could conceal a partial result.
  if (new Set(rowCounts).size > 1) {
    return { ...initialState, error: "O JSON contém quantidades de linhas conflitantes. Corrija o retorno antes de carregar." };
  }

  // An empty preferred alias can hide populated fallback aliases. Do not
  // present such a payload as a complete zero-row result.
  if (!normalized.data.length && rowSources.some((rows) => rows.length > 0)) {
    return { ...initialState, error: "O JSON contém listas de dados conflitantes. Corrija o retorno antes de carregar." };
  }

  // Multiple valid, populated aliases must describe the same rows. Otherwise
  // choosing the first silently hides values. Empty or malformed fallback
  // aliases remain optional for compatibility with existing payloads.
  if (rowSource?.length && rowSources.some((rows) =>
    rows !== rowSource && rows.length > 0 && rows.every(isComparableRow) && !sameRows(rowSource, rows)
  )) {
    return { ...initialState, error: "O JSON contém listas de dados conflitantes. Corrija o retorno antes de carregar." };
  }

  if (!normalized.columns.length) {
    return { ...initialState, error: "Formato inesperado no retorno do Watson." };
  }

  // The table and CSV use the declared columns, not the keys in each row.
  // Reject an incomplete schema rather than silently hiding financial data.
  const columns = new Set(normalized.columns);
  // Object rows cannot distinguish values for repeated column names. Accepting
  // them would display and export the same value multiple times as separate fields.
  if (columns.size !== normalized.columns.length) {
    return {
      ...initialState,
      error: "As colunas informadas contêm nomes duplicados. Corrija o JSON antes de carregar."
    };
  }
  if (normalized.data.some((row) => Object.keys(row).some((key) => !columns.has(key)))) {
    return {
      ...initialState,
      error: "As colunas informadas não incluem todos os campos dos dados. Corrija o JSON antes de carregar."
    };
  }

  return {
    ...initialState,
    response: normalized,
    message: normalized.inferred_columns
      ? "Resultado carregado com sucesso. Colunas inferidas automaticamente a partir dos dados."
      : "Resultado carregado com sucesso."
  };
}
