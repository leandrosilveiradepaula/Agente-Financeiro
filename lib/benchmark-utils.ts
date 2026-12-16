import type { BenchmarkCase } from "@/lib/benchmark-cases";
import type { ExecuteWatsonResponse, GenerateSqlResponse } from "@/lib/types";

export type BenchmarkStatus = "pendente" | "executando" | "aprovado" | "atencao" | "erro";

export type BenchmarkCaseResult = {
  caseId: string;
  status: BenchmarkStatus;
  question: string;
  expectedIntent: string;
  actualIntent?: string;
  queryId?: string;
  rowCount?: number;
  generationTimeMs?: number;
  executionTimeMs?: number;
  totalTimeMs?: number;
  validationMessages: string[];
  errorMessage?: string;
  executedAt?: string;
};

export type BenchmarkSummary = {
  total: number;
  approved: number;
  attention: number;
  errors: number;
  averageTotalMs: number | null;
  averageGenerationMs: number | null;
  averageExecutionMs: number | null;
};

export function normalizeBenchmarkText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function includesNormalized(haystack: string, needle: string) {
  return normalizeBenchmarkText(haystack).includes(normalizeBenchmarkText(needle));
}

function isValidTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function validateBenchmarkResponse({
  benchmarkCase,
  generateResponse,
  executeResponse,
  generationTimeMs,
  executionTimeMs,
  totalTimeMs
}: {
  benchmarkCase: BenchmarkCase;
  generateResponse: GenerateSqlResponse;
  executeResponse: ExecuteWatsonResponse;
  generationTimeMs: number;
  executionTimeMs: number;
  totalTimeMs: number;
}): BenchmarkCaseResult {
  const summary = executeResponse?.relatorio_executivo ?? executeResponse?.executive_summary;
  const summaryRecord = isRecord(summary) ? summary : undefined;
  const summaryIntent = summaryRecord?.intent;
  const generatedIntent = generateResponse?.detected_intent;
  const actualIntent =
    (typeof summaryIntent === "string" ? summaryIntent : undefined) ??
    (typeof generatedIntent === "string" ? generatedIntent : undefined) ??
    "nao_informado";
  const validationMessages: string[] = [];

  if (generateResponse?.success !== true) {
    validationMessages.push("Geração SQL não retornou success true.");
  }

  if (executeResponse?.success !== true) {
    validationMessages.push("Execução Watson não retornou success true.");
  }

  if (!isStringArray(executeResponse?.columns)) {
    validationMessages.push("Resposta com columns inválidas.");
  } else if (!executeResponse.columns.length) {
    validationMessages.push("Resposta sem columns.");
  }

  if (!Array.isArray(executeResponse?.data) || !executeResponse.data.every(isRecord)) {
    validationMessages.push("Resposta com data inválida.");
  } else if (!executeResponse.data.length) {
    validationMessages.push("Resposta sem data.");
  }

  const rowCount = executeResponse?.row_count;
  if (typeof rowCount !== "number" || !Number.isSafeInteger(rowCount) || rowCount < 0) {
    validationMessages.push("row_count inválido.");
  } else {
    if (rowCount === 0) {
      validationMessages.push("row_count não é maior que zero.");
    }
    // A total may exceed the loaded rows for a partial result, but it cannot
    // be smaller than the number of rows actually returned.
    if (Array.isArray(executeResponse?.data) && rowCount < executeResponse.data.length) {
      validationMessages.push("row_count é menor que a quantidade de linhas retornadas.");
    }
  }

  if (!summary) {
    validationMessages.push("Relatório executivo ausente.");
  } else if (!summaryRecord) {
    validationMessages.push("Relatório executivo inválido.");
  }

  if (summaryRecord) {
    for (const field of ["paragraphs", "highlights", "warnings"] as const) {
      if ((field !== "warnings" || summaryRecord[field] !== undefined) && !isStringArray(summaryRecord[field])) {
        validationMessages.push(`Relatório executivo com ${field} inválido.`);
      }
    }
    if (summaryIntent !== undefined && typeof summaryIntent !== "string") {
      validationMessages.push("Intenção do relatório executivo inválida.");
    }
  }
  if (generatedIntent !== undefined && typeof generatedIntent !== "string") {
    validationMessages.push("Intenção da geração SQL inválida.");
  }

  if (!executeResponse?.relatorio_executivo_markdown) {
    validationMessages.push("Markdown executivo ausente.");
  } else if (typeof executeResponse.relatorio_executivo_markdown !== "string") {
    validationMessages.push("Markdown executivo inválido.");
  }

  if (executeResponse?.query_id !== undefined && typeof executeResponse.query_id !== "string") {
    validationMessages.push("query_id inválido.");
  }

  for (const [name, value] of [
    ["generationTimeMs", generationTimeMs],
    ["executionTimeMs", executionTimeMs],
    ["totalTimeMs", totalTimeMs]
  ] as const) {
    if (!isValidTime(value)) {
      validationMessages.push(`${name} inválido.`);
    }
  }

  if (actualIntent !== benchmarkCase.expectedIntent) {
    validationMessages.push(
      `Intenção divergente: esperada ${benchmarkCase.expectedIntent}, retornada ${actualIntent}.`
    );
  }

  const paragraphs = isStringArray(summaryRecord?.paragraphs) ? summaryRecord.paragraphs : [];
  const highlights = isStringArray(summaryRecord?.highlights) ? summaryRecord.highlights : [];
  const warnings = isStringArray(summaryRecord?.warnings) ? summaryRecord.warnings : [];
  const summaryText = [...paragraphs, ...highlights, ...warnings].join(" ");
  const warningText = warnings.join(" ");

  for (const expectedText of benchmarkCase.expectedTexts) {
    if (!includesNormalized(summaryText, expectedText)) {
      validationMessages.push(`Texto esperado ausente: "${expectedText}".`);
    }
  }

  for (const expectedWarning of benchmarkCase.expectedWarnings ?? []) {
    if (!includesNormalized(warningText, expectedWarning)) {
      validationMessages.push(`Warning esperado ausente: "${expectedWarning}".`);
    }
  }

  return {
    caseId: benchmarkCase.id,
    status: validationMessages.length ? "atencao" : "aprovado",
    question: benchmarkCase.question,
    expectedIntent: benchmarkCase.expectedIntent,
    actualIntent,
    queryId: typeof executeResponse?.query_id === "string" ? executeResponse.query_id || undefined : undefined,
    rowCount: typeof rowCount === "number" && Number.isSafeInteger(rowCount) && rowCount >= 0 ? rowCount : undefined,
    generationTimeMs: isValidTime(generationTimeMs) ? generationTimeMs : undefined,
    executionTimeMs: isValidTime(executionTimeMs) ? executionTimeMs : undefined,
    totalTimeMs: isValidTime(totalTimeMs) ? totalTimeMs : undefined,
    validationMessages: validationMessages.length ? validationMessages : ["Critérios aprovados."],
    executedAt: new Date().toISOString()
  };
}

function average(values: Array<number | undefined>) {
  const numbers = values.filter(isValidTime);

  if (!numbers.length) {
    return null;
  }

  // Incremental averaging avoids overflowing the sum of finite durations.
  return numbers.reduce((mean, value, index) => mean + (value - mean) / (index + 1), 0);
}

export function summarizeBenchmarkResults(results: BenchmarkCaseResult[]): BenchmarkSummary {
  return {
    total: results.length,
    approved: results.filter((result) => result.status === "aprovado").length,
    attention: results.filter((result) => result.status === "atencao").length,
    errors: results.filter((result) => result.status === "erro").length,
    averageTotalMs: average(results.map((result) => result.totalTimeMs)),
    averageGenerationMs: average(results.map((result) => result.generationTimeMs)),
    averageExecutionMs: average(results.map((result) => result.executionTimeMs))
  };
}

function formatMs(value?: number | null) {
  if (value === null || value === undefined) {
    return "Não informado";
  }
  if (!isValidTime(value)) {
    return "Inválido";
  }

  return `${Math.round(value)} ms`;
}

export function buildBenchmarkMarkdown({
  baseline,
  results
}: {
  baseline: string;
  results: BenchmarkCaseResult[];
}) {
  const summary = summarizeBenchmarkResults(results);

  return `# Benchmark e Homologação — Agente SQL Financeiro DuckLake

Data/hora: ${new Date().toLocaleString("pt-BR")}
Baseline: ${baseline}
Total de casos: ${summary.total}
Aprovados: ${summary.approved}
Atenção: ${summary.attention}
Erros: ${summary.errors}
Tempo médio total: ${formatMs(summary.averageTotalMs)}
Tempo médio geração SQL: ${formatMs(summary.averageGenerationMs)}
Tempo médio execução Watson: ${formatMs(summary.averageExecutionMs)}

## Casos

${results
  .map(
    (result, index) => `### ${index + 1}. ${result.caseId}

Status: ${result.status}
Pergunta: ${result.question}
Intenção esperada: ${result.expectedIntent}
Intenção retornada: ${result.actualIntent ?? "Não informada"}
Query ID: ${result.queryId ?? "Não informado"}
Linhas: ${result.rowCount ?? "Não informado"}
Tempo geração SQL: ${formatMs(result.generationTimeMs)}
Tempo execução Watson: ${formatMs(result.executionTimeMs)}
Tempo total: ${formatMs(result.totalTimeMs)}
Mensagens:
${result.validationMessages.map((message) => `- ${message}`).join("\n")}
${result.errorMessage ? `Erro: ${result.errorMessage}` : ""}`
  )
  .join("\n\n")}
`;
}
