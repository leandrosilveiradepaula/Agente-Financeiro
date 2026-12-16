import { formatBRL, formatNumber, formatPercent, toPercentagePoints } from "@/lib/number-formatting";
import { hasExplicitReportCurrency, hasExplicitReportPercent, parseReportNumber } from "@/lib/report-row-normalization";
import type { ExecutiveSummaryResult, ResultRow } from "@/lib/types";

export type ExecutiveSummaryInput = {
  question?: string;
  columns: string[];
  data: ResultRow[];
  metadata?: {
    query_id?: string;
    execution_time_ms?: number | null;
    row_count?: number;
    success?: boolean;
    detected_intent?: string;
  };
};

const SUMMARY_TITLE = "Resumo executivo";

const DIMENSION_PRIORITY = [
  "centro_custo",
  "marca",
  "grupo_dre",
  "subgrupo",
  "conta_contabil",
  "gestor"
];

const CATEGORY_PATTERNS = [
  "marca",
  "grupo_dre",
  "subgrupo",
  "conta_contabil",
  "centro_custo",
  "gestor",
  "tipo_variacao",
  "tipo_ranking",
  "descricao",
  "nome",
  "entidade",
  "categoria",
  "setor",
  "status"
];

const METRIC_PATTERNS = [
  /_rs$/,
  /(^|_)perc(_|$)/,
  /percent/,
  /^ranking_/,
  /rank/,
  /valor/,
  /total/,
  /realizado/,
  /orcado/,
  /variancia/,
  /margem/,
  /resultado/,
  /rol/,
  /cmv/,
  /opex/
];

function normalizeColumn(column: string) {
  return column
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

function columnKey(column: string) {
  return normalizeColumn(column).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function columnLookup(columns: string[]) {
  const lookup = new Map<string, string>();

  for (const column of columns) {
    lookup.set(columnKey(column), column);
  }

  return lookup;
}

function findColumn(columns: string[], aliases: string[]) {
  const lookup = columnLookup(columns);

  for (const alias of aliases) {
    const column = lookup.get(columnKey(alias));
    if (column) {
      return column;
    }
  }

  return undefined;
}

function hasColumn(columns: string[], aliases: string[]) {
  return Boolean(findColumn(columns, aliases));
}

function value(row: ResultRow | undefined, column?: string): ResultRow[string] {
  if (!row || !column) {
    return null;
  }

  // Column names identify distinct result fields, even when they differ only
  // by case. Match the table's exact, own-property lookup for sparse rows.
  return Object.prototype.hasOwnProperty.call(row, column) ? row[column] ?? null : null;
}

function text(row: ResultRow | undefined, column?: string, fallback = "não informado") {
  const raw = value(row, column);
  // Padded empty dimensions are missing just like empty strings. Otherwise they
  // hide useful fallback labels and can leave executive highlights blank.
  return raw === null || raw === undefined || (typeof raw === "string" && !raw.trim())
    ? fallback
    : String(raw);
}

function isPercentageColumn(column: string) {
  const normalized = columnKey(column);
  return column.includes("%") || /(^|_)perc(_|$)/.test(normalized) || normalized.includes("percent");
}

function optionalNumberValue(row: ResultRow | undefined, column?: string): number | null {
  const rawValue = value(row, column);
  // Currency columns take precedence over percentage words in their names,
  // matching metric formatting and the result table.
  const currencyColumn = column ? columnKey(column).endsWith("_rs") : false;
  if (column && (
    (currencyColumn && hasExplicitReportPercent(rawValue)) ||
    (!currencyColumn && isPercentageColumn(column) && hasExplicitReportCurrency(rawValue))
  )) {
    return null;
  }
  return parseReportNumber(rawValue);
}

function numberValue(row: ResultRow | undefined, column?: string): number {
  return optionalNumberValue(row, column) ?? 0;
}

function validNumericRows(data: ResultRow[], column: string) {
  return data
    .map((row, index) => ({ row, index, value: optionalNumberValue(row, column) }))
    .filter((item): item is { row: ResultRow; index: number; value: number } => item.value !== null);
}

function validRankingRows(data: ResultRow[], column: string) {
  // Ranking positions are positive integers, not financial values or arbitrary numbers.
  return validNumericRows(data, column).filter(({ row, value: position }) => {
    const rawValue = value(row, column);
    return Number.isSafeInteger(position) && position > 0 &&
      !hasExplicitReportCurrency(rawValue) && !hasExplicitReportPercent(rawValue);
  });
}

function byNumber(data: ResultRow[], column: string, direction: "asc" | "desc") {
  return [...data].sort((a, b) => {
    const diff = numberValue(a, column) - numberValue(b, column);
    return direction === "asc" ? diff : -diff;
  });
}

function formatMetricValue(column: string, metricValue: number, rawValue: unknown) {
  const normalized = columnKey(column);

  if (normalized.endsWith("_rs")) {
    return formatBRL(metricValue);
  }

  if (isPercentageColumn(column)) {
    return formatPercent(metricValue, hasExplicitReportPercent(rawValue) ? "percent" : "auto");
  }

  return formatNumber(metricValue);
}

function isCategoryColumn(column: string) {
  const normalized = columnKey(column);
  return CATEGORY_PATTERNS.some((pattern) => normalized === pattern || normalized.includes(pattern));
}

function isMetricColumn(column: string, data: ResultRow[]) {
  const normalized = columnKey(column);

  if (isCategoryColumn(column)) {
    return false;
  }

  // columnKey strips the percent symbol, so names such as "taxa%" do not
  // match the normalized metric patterns even though they are percentages.
  return (isPercentageColumn(column) || METRIC_PATTERNS.some((pattern) => pattern.test(normalized))) &&
    validNumericRows(data, column).length > 0;
}

function metricColumns(columns: string[], data: ResultRow[]) {
  return columns.filter((column) => isMetricColumn(column, data));
}

function bestDimensionColumn(columns: string[]) {
  for (const preferred of DIMENSION_PRIORITY) {
    const column = findColumn(columns, [preferred]);
    if (column) {
      return column;
    }
  }

  return columns.find(isCategoryColumn);
}

function rowLabel(row: ResultRow | undefined, columns: string[], maxLabels = 2) {
  const labels = DIMENSION_PRIORITY
    .map((dimension) => findColumn(columns, [dimension]))
    .filter((column): column is string => Boolean(column))
    .map((column) => text(row, column, ""))
    .filter(Boolean);

  if (labels.length) {
    return labels.slice(0, maxLabels).join(" / ");
  }

  // Some budget results identify rows by sector or another descriptive field
  // rather than by one of the preferred financial dimensions.
  for (const dimension of ["setor", "descricao", "nome", "categoria", "entidade"]) {
    const label = text(row, findColumn(columns, [dimension]), "");
    if (label) return label;
  }

  return "linha não identificada";
}

function splitVarianceRows(data: ResultRow[], varianceColumn: string) {
  const negativeRows = byNumber(
    data.filter((row) => numberValue(row, varianceColumn) < 0),
    varianceColumn,
    "asc"
  );
  const positiveRows = byNumber(
    data.filter((row) => numberValue(row, varianceColumn) > 0),
    varianceColumn,
    "desc"
  );
  const zeroRows = data.filter((row) => optionalNumberValue(row, varianceColumn) === 0);

  return { negativeRows, positiveRows, zeroRows };
}

function mainVarianceRow(data: ResultRow[], varianceColumn: string) {
  return validNumericRows(data, varianceColumn)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0]?.row;
}

function varianceSignText(row: ResultRow | undefined, varianceColumn: string) {
  const variance = numberValue(row, varianceColumn);

  if (variance < 0) {
    return "principal variação negativa observada";
  }

  if (variance > 0) {
    return "principal variação positiva observada";
  }

  return "sem variação relevante observada";
}

function varianceHighlights(data: ResultRow[], columns: string[], varianceColumn: string) {
  const { negativeRows, positiveRows } = splitVarianceRows(data, varianceColumn);
  const main = mainVarianceRow(data, varianceColumn);
  const mainVariance = numberValue(main, varianceColumn);
  function extremeHighlight(rows: ResultRow[], label: string) {
    if (!rows.length) return null;
    const extreme = numberValue(rows[0], varianceColumn);
    const tied = rows.filter((row) => numberValue(row, varianceColumn) === extreme);
    const names = tied.map((row) => rowLabel(row, columns)).join(", ");
    return `${label}: ${names}${tied.length > 1 ? " (empate)" : ""}, com ${formatBRL(extreme)}.`;
  }
  const negativeHighlight = extremeHighlight(negativeRows, "Maior variação negativa");
  const positiveHighlight = extremeHighlight(positiveRows, "Maior variação positiva");

  if (mainVariance > 0) {
    return [positiveHighlight, negativeHighlight].filter(
      (highlight): highlight is string => Boolean(highlight)
    );
  }

  return [negativeHighlight, positiveHighlight].filter(
    (highlight): highlight is string => Boolean(highlight)
  );
}

function budgetVarianceSummary(input: ExecutiveSummaryInput): ExecutiveSummaryResult | null {
  const { columns, data } = input;
  const varianceColumn = findColumn(columns, ["variancia_rs", "variacao_rs", "variância_rs"]);
  const variancePercentColumn = findColumn(columns, [
    "variancia_perc",
    "variacao_perc",
    "variância_perc",
    "percentual_variacao"
  ]);
  const realizedColumn = findColumn(columns, [
    "realizado_rs",
    "opex_realizado_rs",
    "rol_realizado_rs",
    "valor_realizado"
  ]);
  const budgetColumn = findColumn(columns, [
    "orcado_rs",
    "opex_orcado_rs",
    "rol_orcado_rs",
    "valor_orcado"
  ]);

  if (!varianceColumn || !realizedColumn || !budgetColumn) {
    return null;
  }

  const main = mainVarianceRow(data, varianceColumn);
  if (!main) {
    return {
      title: SUMMARY_TITLE,
      paragraphs: ["Não há variações numéricas disponíveis para comparar o orçamento."],
      highlights: []
    };
  }

  const mainValue = numberValue(main, varianceColumn);
  const tiedMainRows = validNumericRows(data, varianceColumn)
    .filter((item) => item.value === mainValue);
  const mainLabel = tiedMainRows.map((item) => rowLabel(item.row, columns)).join(", ") +
    (tiedMainRows.length > 1 ? " (empate)" : "");
  const rawVariancePercent = value(main, variancePercentColumn);
  // A monetary amount is not a percentage. For ties, percentages may differ
  // by row, so do not attribute the first row's percentage to every leader.
  const parsedVariancePercent = tiedMainRows.length > 1 || hasExplicitReportCurrency(rawVariancePercent)
    ? null
    : parseReportNumber(rawVariancePercent);
  const variancePercentUnit =
    hasExplicitReportPercent(rawVariancePercent) ? "percent" : "auto";
  const variancePercent =
    parsedVariancePercent === null
      ? ""
      : `, equivalente a ${formatPercent(parsedVariancePercent, variancePercentUnit)}`;
  const highlights = varianceHighlights(data, columns, varianceColumn);
  const { negativeRows } = splitVarianceRows(data, varianceColumn);
  const hasAccountContext =
    hasColumn(columns, ["conta_contabil"]) ||
    hasColumn(columns, ["subgrupo"]) ||
    hasColumn(columns, ["grupo_dre"]);

  if (negativeRows.length && hasAccountContext) {
    highlights.push(
      "Maiores estouros de orçamento:",
      ...negativeRows
        .slice(0, 3)
        .map(
          (row, index) =>
            `${index + 1}. ${rowLabel(row, columns, 3)}: variação de ${formatBRL(
              numberValue(row, varianceColumn)
            )}.`
        )
    );
  }

  return {
    title: SUMMARY_TITLE,
    paragraphs: [
      `Com base no resultado carregado, a ${varianceSignText(main, varianceColumn)} foi em ${mainLabel}, com variação de ${formatBRL(numberValue(main, varianceColumn))}${variancePercent}.`,
      "A leitura executiva separa efeitos positivos e negativos do orçamento sem interpretar causalidade."
    ],
    highlights
  };
}

function brandResultSummary(input: ExecutiveSummaryInput): ExecutiveSummaryResult | null {
  const { columns, data } = input;
  const brandColumn = findColumn(columns, ["marca"]);
  const rolColumn = findColumn(columns, ["rol_rs", "rol"]);
  const resultColumn = findColumn(columns, ["resultado_liquido_rs", "resultado_rs"]);
  const resultPercentColumn = findColumn(columns, ["resultado_perc_rol", "perc_resultado_rol"]);

  if (!brandColumn || !rolColumn || !resultColumn || !resultPercentColumn) {
    return null;
  }

  // Report every tied leader, keeping the input order for deterministic output.
  function leaders(items: Array<{ row: ResultRow; value: number }>) {
    if (!items.length) return [];
    const maximum = items.reduce((best, item) => Math.max(best, item.value), -Infinity);
    return items.filter((item) => item.value === maximum);
  }

  const bestByResult = leaders(validNumericRows(data, resultColumn));
  const bestByPercent = leaders(validNumericRows(data, resultPercentColumn).map((item) => ({
    ...item,
    value: toPercentagePoints(
      item.value,
      hasExplicitReportPercent(value(item.row, resultPercentColumn)) ? "percent" : "auto"
    )
  })));
  // Both `rol` and `rol_rs` represent monetary revenue here. The generic
  // numeric reader only rejects percentages for names ending in `_rs`.
  const bestByRol = leaders(validNumericRows(data, rolColumn).filter(
    (item) => !hasExplicitReportPercent(value(item.row, rolColumn))
  ));

  function leaderText(items: Array<{ row: ResultRow; value: number }>, format: (value: number) => string) {
    if (!items.length) return null;
    const names = items.map((item) => text(item.row, brandColumn)).join(", ");
    return `${names}${items.length > 1 ? " (empate)" : ""}, com ${format(items[0].value)}`;
  }

  const resultLeader = leaderText(bestByResult, formatBRL);
  const percentLeader = leaderText(bestByPercent, (percent) => formatPercent(percent, "percent"));
  const rolLeader = leaderText(bestByRol, formatBRL);

  return {
    title: SUMMARY_TITLE,
    paragraphs: [
      resultLeader ? `O maior resultado líquido aparece em ${resultLeader}.` : "Não há resultado líquido numérico disponível para comparação.",
      percentLeader ? `O melhor resultado sobre ROL é ${percentLeader}.` : "Não há resultado sobre ROL numérico disponível para comparação."
    ],
    highlights: [
      resultLeader ? `Maior resultado líquido: ${resultLeader}.` : null,
      percentLeader ? `Melhor resultado sobre ROL: ${percentLeader}.` : null,
      rolLeader ? `Maior ROL: ${rolLeader}.` : null
    ].filter((highlight): highlight is string => Boolean(highlight))
  };
}

function costCenterSummary(input: ExecutiveSummaryInput): ExecutiveSummaryResult | null {
  const { columns, data } = input;
  const costCenterColumn = findColumn(columns, ["centro_custo"]);
  const varianceColumn = findColumn(columns, ["variancia_rs", "variacao_rs", "variância_rs"]);
  const bestRankingColumn = findColumn(columns, ["ranking_maiores", "ranking_melhores"]);
  const worstRankingColumn = findColumn(columns, ["ranking_menores"]);

  if (!costCenterColumn) {
    return null;
  }

  if (!varianceColumn && !bestRankingColumn && !worstRankingColumn) {
    return null;
  }

  // Missing or invalid values must not compete as zero in the rankings.
  const varianceRows = varianceColumn ? validNumericRows(data, varianceColumn) : [];
  // A present but empty variance column must not hide usable explicit rankings.
  const useVariance = varianceRows.length > 0;
  // Preserve all tied leaders instead of selecting an arbitrary first row.
  function leaders(rows: ReturnType<typeof validNumericRows>, direction: "min" | "max") {
    if (!rows.length) return [];
    const extreme = rows.reduce(
      (current, item) => direction === "min" ? Math.min(current, item.value) : Math.max(current, item.value),
      rows[0].value
    );
    return rows.filter((item) => item.value === extreme);
  }

  const best = useVariance
    ? leaders(varianceRows, "max")
    : bestRankingColumn ? leaders(validRankingRows(data, bestRankingColumn), "min") : [];
  const worst = useVariance
    ? leaders(varianceRows, "min")
    : worstRankingColumn ? leaders(validRankingRows(data, worstRankingColumn), "min") : [];

  if (!best.length && !worst.length) {
    return {
      title: SUMMARY_TITLE,
      paragraphs: ["Não há valores numéricos disponíveis para comparar os centros de custo."],
      highlights: []
    };
  }

  function highlight(items: ReturnType<typeof validNumericRows>, kind: "Melhor" | "Pior") {
    if (!items.length) return null;
    const label = items.length === 1 ? `${kind} centro de custo` : `${kind === "Melhor" ? "Melhores" : "Piores"} centros de custo (empate)`;
    const names = items.map((item) => text(item.row, costCenterColumn)).join(", ");
    const variance = useVariance ? `, com variação de ${formatBRL(items[0].value)}` : "";
    return `${label}: ${names}${variance}.`;
  }

  return {
    title: SUMMARY_TITLE,
    paragraphs: [
      "A leitura de centros de custo compara os desempenhos disponíveis no resultado carregado.",
      "Os destaques abaixo usam métricas e rankings explícitos da tabela, sem inferir causa de negócio."
    ],
    highlights: [highlight(best, "Melhor"), highlight(worst, "Pior")]
      .filter((item): item is string => Boolean(item))
  };
}

function opexByBrandSectorSummary(input: ExecutiveSummaryInput): ExecutiveSummaryResult | null {
  const { columns, data } = input;
  const brandColumn = findColumn(columns, ["marca"]);
  const sectorColumn = findColumn(columns, ["setor"]);
  const percentColumn = findColumn(columns, ["perc_representatividade"]);

  if (!brandColumn || !sectorColumn || !percentColumn) {
    return null;
  }

  // Group in one pass: repeatedly filtering the complete result for every
  // brand makes manual results with many brands quadratic in the row count.
  const brands = new Map<string, { row: ResultRow; percent: number } | null>();
  for (const row of data) {
    const brand = text(row, brandColumn, "");
    if (!brand) continue;
    if (!brands.has(brand)) brands.set(brand, null);

    const numericValue = optionalNumberValue(row, percentColumn);
    if (numericValue === null) continue;

    const percent = toPercentagePoints(
      numericValue,
      hasExplicitReportPercent(value(row, percentColumn)) ? "percent" : "auto"
    );
    const current = brands.get(brand);
    // Keep the first row for equal percentages, as in the stable sort.
    if (!current || percent > current.percent) brands.set(brand, { row, percent });
  }
  const topByBrand = Array.from(brands.values())
    .filter((item): item is { row: ResultRow; percent: number } => item !== null)
    .map((item) => item.row);

  return {
    title: SUMMARY_TITLE,
    paragraphs: [
      "A análise mostra o peso de cada setor no OPEX de sua respectiva marca.",
      "Maior representatividade significa maior concentração do gasto de OPEX dentro da marca."
    ],
    highlights: topByBrand.length
      ? [`Principais setores por marca: ${topByBrand
          .map((row) => `${text(row, brandColumn)}: ${text(row, sectorColumn)}`)
          .join("; ")}.`]
      : [],
    ...(topByBrand.length < brands.size
      ? { warnings: ["Não há percentuais numéricos disponíveis para comparar os setores de algumas marcas."] }
      : {})
  };
}

function isRankingColumn(column: string) {
  const normalized = columnKey(column);
  return /(^|_)(ranking|rank|posicao|classificacao)(_|$)/.test(normalized);
}

const RANKING_TOKENS = new Set(["ranking", "rank", "posicao", "classificacao"]);

function columnTokens(column: string) {
  return columnKey(column)
    .split("_")
    .filter((token) => token && !RANKING_TOKENS.has(token));
}

function relatedMetricColumn(rankingColumn: string, columns: string[], data: ResultRow[]) {
  const rankingTokens = new Set(columnTokens(rankingColumn));
  const candidates = metricColumns(columns, data)
    .filter((column) => !isRankingColumn(column))
    .map((column) => {
      const tokens = columnTokens(column);
      const score = tokens.filter((token) => rankingTokens.has(token)).length;
      return { column, score };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((a, b) => b.score - a.score);

  return candidates.length === 1 || candidates[0]?.score > (candidates[1]?.score ?? 0)
    ? candidates[0]?.column
    : undefined;
}

function rankingSummary(input: ExecutiveSummaryInput): ExecutiveSummaryResult | null {
  const { columns, data } = input;
  const hasWorstRanking = Boolean(findColumn(columns, ["ranking_menores"]));
  const rankingColumns = columns.filter((column) => {
    const normalized = columnKey(column);
    const isAmbiguousPerformance = hasWorstRanking && normalized.includes("ranking_desempenho");
    return !isAmbiguousPerformance && isRankingColumn(column) && validRankingRows(data, column).length > 0;
  });

  if (!rankingColumns.length) {
    return null;
  }

  // Ranking columns can also contain category keywords (e.g. ranking_categoria),
  // but their numeric positions are not labels for the leaders.
  const dimensionColumns = columns.filter(
    (column) => !isRankingColumn(column) || validNumericRows(data, column).length === 0
  );
  const dimensionColumn = bestDimensionColumn(dimensionColumns);
  const highlights = rankingColumns.map((rankingColumn) => {
    const numericRows = validRankingRows(data, rankingColumn);
    // Avoid spreading an unbounded manual result into function arguments.
    const bestRank = numericRows.reduce((best, item) => Math.min(best, item.value), Infinity);
    const leaders = numericRows.filter((item) => item.value === bestRank);
    const labels = leaders.map((item) => {
      const preferred = text(item.row, dimensionColumn, "");
      if (preferred) return preferred;

      const fallbackColumn = bestDimensionColumn(
        dimensionColumns.filter((column) => text(item.row, column, "") !== "")
      );
      return text(item.row, fallbackColumn, `linha ${item.index + 1}`);
    });
    const metricColumn = relatedMetricColumn(rankingColumn, columns, data);
    const leaderMetric = leaders.length === 1 ? optionalNumberValue(leaders[0].row, metricColumn) : null;
    const metricText =
      metricColumn && leaderMetric !== null
        ? `, com ${metricColumn} de ${formatMetricValue(metricColumn, leaderMetric, value(leaders[0].row, metricColumn))}`
        : "";

    return `${rankingColumn}: liderança na posição ${formatNumber(bestRank)} para ${labels.join(
      ", "
    )}${metricText}.`;
  });

  return {
    title: SUMMARY_TITLE,
    paragraphs: [
      `Com base nos dados carregados, foram identificadas ${rankingColumns.length} colunas de ranking válidas em ${data.length} linhas.`,
      "A leitura abaixo destaca líderes objetivos dos rankings disponíveis, sem inferir causa de negócio."
    ],
    highlights
  };
}

function genericSummary(input: ExecutiveSummaryInput): ExecutiveSummaryResult {
  const { columns, data } = input;
  const metrics = metricColumns(columns, data).slice(0, 3);

  return {
    title: SUMMARY_TITLE,
    paragraphs: [
      `A tabela possui ${data.length} linhas e ${columns.length} colunas.`,
      metrics.length
        ? `Foram identificadas métricas financeiras como ${metrics.join(", ")}.`
        : "Não foram identificadas métricas numéricas financeiras suficientes para destaque executivo."
    ],
    highlights: [
      metrics.length
        ? "Não foi identificado um padrão executivo específico suficiente para inferir ranking ou variação."
        : "O resultado parece ser predominantemente categórico; mantenha a leitura no nível de tabela."
    ],
    warnings: ["Evite interpretar causalidade sem validar o contexto de negócio e os filtros da consulta."]
  };
}

export function generateExecutiveSummary(input: ExecutiveSummaryInput): ExecutiveSummaryResult {
  const normalizedInput = { ...input, columns: input.columns, data: input.data };

  if (!input.data.length || !input.columns.length) {
    return {
      title: SUMMARY_TITLE,
      paragraphs: ["Nenhum dado foi carregado para gerar uma interpretação executiva."],
      highlights: [],
      warnings: ["Carregue um resultado do Watson antes de gerar o resumo."]
    };
  }

  return (
    brandResultSummary(normalizedInput) ??
    costCenterSummary(normalizedInput) ??
    budgetVarianceSummary(normalizedInput) ??
    opexByBrandSectorSummary(normalizedInput) ??
    rankingSummary(normalizedInput) ??
    genericSummary(normalizedInput)
  );
}
