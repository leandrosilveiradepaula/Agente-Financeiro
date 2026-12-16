import type { ExecuteWatsonResponse, ExecutiveSummaryResult, ResultRow } from "@/lib/types";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function asRowCount(value: unknown): number | null {
  const parsed = asNumber(value);
  return parsed !== null && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function asElapsedTime(value: unknown): number | null {
  const parsed = asNumber(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
}

function truncationFlag(value: unknown): boolean {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  // Preserve the previous conservative handling of other non-boolean values.
  return Boolean(value);
}

function isResultRow(value: unknown): value is ResultRow {
  if (!isRecord(value)) {
    return false;
  }

  return Object.values(value).every(
    (item) =>
      typeof item === "string" ||
      (typeof item === "number" && Number.isFinite(item)) ||
      typeof item === "boolean" ||
      item === null
  );
}

function normalizeRows(value: unknown): ResultRow[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(isResultRow);
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function readColumns(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((column): column is string => typeof column === "string" && column.trim().length > 0)
    : [];
}

function readExplicitError(record: UnknownRecord): string {
  return asString(record.error_message).trim() || asString(record.errorMessage).trim() || asString(record.error).trim();
}

function readErrorMessage(record: UnknownRecord): string {
  return (
    asString(record.error_message).trim() ||
    asString(record.errorMessage).trim() ||
    asString(record.message).trim() ||
    asString(record.error).trim()
  );
}

function normalizeExecutiveSummary(value: unknown): ExecutiveSummaryResult | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const paragraphs = normalizeStringArray(value.paragraphs);
  const highlights = normalizeStringArray(value.highlights);

  if (!paragraphs.length && !highlights.length) {
    return undefined;
  }

  return {
    title: asString(value.title).trim() || "Resumo executivo",
    paragraphs,
    highlights,
    warnings: normalizeStringArray(value.warnings),
    intent: asString(value.intent).trim() || undefined,
    generated_by: asString(value.generated_by).trim() || undefined,
    version: asString(value.version).trim() || undefined
  };
}

function inferColumns(rows: ResultRow[]): string[] {
  const columns = new Set<string>();

  for (const row of rows) {
    for (const column of Object.keys(row)) {
      columns.add(column);
    }
  }

  return [...columns];
}

export type NormalizedWatsonResult = ExecuteWatsonResponse & {
  inferred_columns: boolean;
};

export function normalizeWatsonResult(raw: unknown): NormalizedWatsonResult {
  // A wrapper may contain one result, but taking only the first of several
  // would silently discard data or a subsequent execution failure.
  if (Array.isArray(raw) && raw.length > 1) {
    const errorMessage = "O retorno do Watson contém múltiplos resultados.";
    return {
      success: false,
      query_id: "",
      execution_time_ms: null,
      row_count: 0,
      columns: [],
      data: [],
      raw,
      truncated: false,
      error_message: errorMessage,
      error: errorMessage,
      inferred_columns: false
    };
  }

  const payload = Array.isArray(raw) ? raw[0] : raw;
  const record = isRecord(payload) ? payload : {};
  const result = isRecord(record.result) ? record.result : {};
  const rowSources = [record.data, record.rows, result.data, result.rows];
  const rowSource = rowSources.find(Array.isArray);
  const data = normalizeRows(rowSource);
  // Reject malformed row containers as well as invalid rows instead of
  // presenting discarded financial data as a successful empty result. Null
  // aliases remain optional, and a valid array takes precedence over them.
  const invalidRows = rowSource
    ? data.length !== rowSource.length
    : rowSources.some((value) => value != null);
  // Non-JSON HTTP bodies are wrapped as { result: text } by the caller.
  // Neither they nor non-object payloads are valid empty query results. A
  // valid outer row array still takes precedence over an unused result field.
  const invalidPayload = !isRecord(payload) ||
    (!rowSource && record.result != null && !isRecord(record.result));
  // An error-only response is not an empty successful query. Some upstream
  // failures omit `success`; keep accepting diagnostics alongside actual rows
  // or an explicit success flag, and do not treat generic messages as errors.
  const implicitErrorMessage = readExplicitError(record) || readExplicitError(result);
  const implicitError = !rowSource && record.success == null && result.success == null &&
    Boolean(implicitErrorMessage);
  const upstreamSuccess = !implicitError && (record.success == null || record.success === true) &&
    (result.success == null || result.success === true);
  const outerColumns = readColumns(record.columns);
  const columnsFromPayload = outerColumns.length ? outerColumns : readColumns(result.columns);
  const inferredColumns = columnsFromPayload.length ? [] : inferColumns(data);
  const columns = columnsFromPayload.length ? columnsFromPayload : inferredColumns;
  const rowCount =
    asRowCount(record.row_count) ??
    asRowCount(record.rowCount) ??
    asRowCount(result.row_count) ??
    asRowCount(result.rowCount) ??
    data.length;
  const outerErrorMessage = readErrorMessage(record);
  const nestedErrorMessage = readErrorMessage(result);
  const upstreamErrorMessage = implicitError
    ? implicitErrorMessage
    : result.success === false && record.success !== false
      ? nestedErrorMessage || outerErrorMessage
      : outerErrorMessage || nestedErrorMessage;
  const errorMessage = upstreamSuccess && (invalidRows || invalidPayload)
    ? "Formato inesperado no retorno do Watson."
    : upstreamErrorMessage;
  const relatorioExecutivo =
    normalizeExecutiveSummary(record.relatorio_executivo) ??
    normalizeExecutiveSummary(result.relatorio_executivo);
  const executiveSummary =
    normalizeExecutiveSummary(record.executive_summary) ??
    normalizeExecutiveSummary(result.executive_summary);
  const relatorioExecutivoMarkdown =
    asString(record.relatorio_executivo_markdown).trim() ||
    asString(result.relatorio_executivo_markdown).trim();

  return {
    success: upstreamSuccess && !invalidRows && !invalidPayload,
    query_id:
      asString(record.query_id).trim() ||
      asString(record.queryId).trim() ||
      asString(result.query_id).trim() ||
      asString(result.queryId).trim(),
    execution_time_ms:
      asElapsedTime(record.execution_time_ms) ??
      asElapsedTime(record.executionTimeMs) ??
      asElapsedTime(result.execution_time_ms) ??
      asElapsedTime(result.executionTimeMs),
    row_count: rowCount,
    columns,
    // Failed upstream responses retain their diagnostics and data as before;
    // locally rejected results must not feed the table or executive summary.
    data: upstreamSuccess && (invalidRows || invalidPayload) ? [] : data,
    raw,
    // Interpret each envelope independently: a wrapper's false flag must not
    // hide a nested flag that is conservatively treated as truncation.
    truncated: truncationFlag(record.truncated) || truncationFlag(result.truncated),
    error_message: errorMessage,
    relatorio_executivo: relatorioExecutivo,
    executive_summary: executiveSummary,
    relatorio_executivo_markdown: relatorioExecutivoMarkdown || undefined,
    error: errorMessage || undefined,
    inferred_columns: Boolean(!columnsFromPayload.length && inferredColumns.length)
  };
}
