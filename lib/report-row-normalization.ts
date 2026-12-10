import type { ResultRow } from "@/lib/types";

const REPORT_FIELD_ALIASES = {
  grupo_dre: ["grupo_dre", "grupo", "nivel_1_bi"],
  subgrupo: ["subgrupo", "nivel_2_bi"],
  conta_contabil: ["conta_contabil", "nk_conta_contabil", "conta"],
  realizado_rs: ["realizado_rs", "realizado", "valor_realizado", "opex_realizado_rs"],
  orcado_rs: ["orcado_rs", "orcado", "valor_orcado", "opex_orcado_rs"],
  variancia_rs: ["variancia_rs", "variacao_rs", "variacao", "variância_rs"],
  variancia_perc: ["variancia_perc", "variacao_perc", "percentual_variacao", "variância_perc"],
  tipo_variacao: ["tipo_variacao", "tipo_impacto", "classificacao", "classificação"]
} as const;

const PRESENTATION_REPORT_COLUMNS = [
  "tipo_variacao",
  "grupo_dre",
  "subgrupo",
  "conta_contabil",
  "realizado_rs",
  "orcado_rs",
  "variancia_rs",
  "variancia_perc"
] as const;

type CanonicalReportColumn = keyof typeof REPORT_FIELD_ALIASES;

function normalizeKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

function valueIsPresent(value: unknown) {
  return value !== null && value !== undefined && value !== "";
}

function findRowValue(row: ResultRow, aliases: readonly string[]) {
  const directAlias = aliases.find(
    (alias) => Object.prototype.hasOwnProperty.call(row, alias) && valueIsPresent(row[alias])
  );

  if (directAlias) {
    return row[directAlias];
  }

  const keyByNormalizedName = new Map(
    Object.keys(row)
      .filter((key) => valueIsPresent(row[key]))
      .map((key) => [normalizeKey(key), key] as const)
  );
  const normalizedAlias = aliases
    .map((alias) => keyByNormalizedName.get(normalizeKey(alias)))
    .find((key): key is string => Boolean(key));

  return normalizedAlias ? row[normalizedAlias] : undefined;
}

export function hasExplicitReportPercent(value: unknown): boolean {
  return typeof value === "string" && /%\s*\)?$/.test(value.trim());
}

export function hasExplicitReportCurrency(value: unknown): boolean {
  return typeof value === "string" && /^\s*(?:\(\s*)?[+-]?\s*R\$/i.test(value);
}

export function parseReportNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return null;
  }

  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)[eE][+-]?\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  let normalized = trimmed.replace(/^R\$[ \t\u00a0\u202f]*([+-])/i, "$1R$");
  // Accounting amounts can place the currency symbol outside the parentheses.
  // Canonicalize them so the same sign and unit validation applies to both forms.
  normalized = normalized.replace(/^R\$[ \t\u00a0\u202f]*\((.*)\)$/i, "(R$ $1)");
  const parenthesized = /^\(.*\)$/.test(normalized);
  const negative = parenthesized || normalized.startsWith("-");
  if (parenthesized) {
    normalized = normalized.slice(1, -1).trim();
  } else {
    normalized = normalized.replace(/^[+-]/, "");
  }

  // A value cannot simultaneously denote currency and a percentage. Treat
  // contradictory units as invalid rather than deriving financial metrics from it.
  if (/^\s*R\$/i.test(normalized) && /%\s*$/.test(normalized)) {
    return null;
  }

  normalized = normalized.replace(/^\s*R\$/i, "").replace(/%$/, "").trim();
  // Scientific notation can also be wrapped in currency or percent affixes.
  // Signs and parentheses have already been handled above, so reject any
  // additional signs in the mantissa while allowing signed exponents.
  if (/^(?:\d+(?:\.\d*)?|\.\d+)[eE][+-]?\d+$/.test(normalized)) {
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? (negative ? -parsed : parsed) : null;
  }
  if (/^\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?$/.test(normalized)) {
    normalized = normalized.replace(/[ \u00a0\u202f]/g, "").replace(",", ".");
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? (negative ? -parsed : parsed) : null;
  }
  if (!/^[\d.,]+$/.test(normalized)) {
    return null;
  }

  if (
    /^\d{1,3}(?:,\d{3})+\.\d+$/.test(normalized) ||
    /^\d{1,3}(?:,\d{3}){2,}$/.test(normalized)
  ) {
    normalized = normalized.replace(/,/g, "");
  } else if (normalized.includes(",")) {
    if (!/^(?:\d*|\d{1,3}(?:\.\d{3})+),\d+$/.test(normalized)) {
      return null;
    }

    normalized = normalized.replace(/\./g, "").replace(",", ".");
  } else {
    const parts = normalized.split(".");

    if (parts.length === 2 && parts[1].length === 3 && /^[1-9]\d{0,2}$/.test(parts[0])) {
      normalized = parts.join("");
    } else if (parts.length > 2) {
      if (!/^\d{1,3}(?:\.\d{3})+$/.test(normalized)) {
        return null;
      }

      normalized = parts.join("");
    }
  }

  const parsed = Number(normalized);

  if (!Number.isFinite(parsed)) {
    return null;
  }

  return negative ? -parsed : parsed;
}

function inferTipoVariacao(variancia: number | null) {
  if (variancia === null) {
    return null;
  }

  if (variancia < 0) {
    return "Impacto negativo versus orçamento";
  }

  if (variancia > 0) {
    return "Impacto positivo versus orçamento";
  }

  return "Sem variação";
}

export function normalizeReportRow(row: ResultRow): ResultRow {
  const normalizedRow: ResultRow = { ...row };
  const rawValues = Object.fromEntries(
    Object.entries(REPORT_FIELD_ALIASES).map(([canonical, aliases]) => [
      canonical,
      findRowValue(row, aliases)
    ])
  ) as Record<CanonicalReportColumn, ResultRow[string] | undefined>;

  for (const [canonical, rawValue] of Object.entries(rawValues) as Array<
    [CanonicalReportColumn, ResultRow[string] | undefined]
  >) {
    if (valueIsPresent(rawValue)) {
      normalizedRow[canonical] = rawValue as ResultRow[string];
    }
  }

  const realizado = parseReportNumber(rawValues.realizado_rs);
  const orcado = parseReportNumber(rawValues.orcado_rs);
  const explicitVariancia = parseReportNumber(rawValues.variancia_rs);
  const variancia =
    explicitVariancia ?? (realizado !== null && orcado !== null ? realizado - orcado : null);
  const explicitVarianciaPerc = parseReportNumber(rawValues.variancia_perc);
  const varianciaPerc =
    explicitVarianciaPerc ??
    (variancia !== null && orcado !== null && Math.abs(orcado) > 0
      ? (variancia / Math.abs(orcado)) * 100
      : null);
  const tipoVariacao = valueIsPresent(rawValues.tipo_variacao)
    ? String(rawValues.tipo_variacao)
    : inferTipoVariacao(variancia);

  if (realizado !== null) {
    normalizedRow.realizado_rs = realizado;
  }

  if (orcado !== null) {
    normalizedRow.orcado_rs = orcado;
  }

  if (variancia !== null) {
    normalizedRow.variancia_rs = Number(variancia.toFixed(2));
  }

  if (varianciaPerc !== null) {
    normalizedRow.variancia_perc = Number(varianciaPerc.toFixed(2));
  }

  if (tipoVariacao) {
    normalizedRow.tipo_variacao = tipoVariacao;
  }

  return normalizedRow;
}

export function normalizeReportRows(rows: ResultRow[]) {
  return rows.map(normalizeReportRow);
}

export function normalizeReportColumns(columns: string[], rows: ResultRow[]) {
  const existingColumns = new Set(columns);
  const normalizedColumns = [...columns];

  for (const column of PRESENTATION_REPORT_COLUMNS) {
    if (
      !existingColumns.has(column) &&
      rows.some((row) => valueIsPresent(row[column]))
    ) {
      normalizedColumns.push(column);
      existingColumns.add(column);
    }
  }

  return normalizedColumns;
}
