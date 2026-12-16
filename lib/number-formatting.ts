export function formatBRL(value: number): string {
  const formatted = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Math.abs(value));

  return value < 0 ? `-${formatted}` : formatted;
}

export function toPercentagePoints(value: number, unit: "auto" | "percent" = "auto"): number {
  if (unit !== "auto" || value === 0 || Math.abs(value) > 1 || !Number.isFinite(value)) {
    return value;
  }

  // Shift the decimal exponent rather than multiplying binary floats: for example,
  // 0.29 * 100 is slightly less than 29 and would break ties with "29%".
  const [mantissa, exponent = "0"] = value.toString().split("e");
  return Number(`${mantissa}e${Number(exponent) + 2}`);
}

export function formatPercent(value: number, unit: "auto" | "percent" = "auto"): string {
  return `${new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(toPercentagePoints(value, unit))}%`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 2
  }).format(value);
}

export function isRankingDisplayColumn(column: string): boolean {
  const normalized = column.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  // Preserve the existing broad "ranking" match while recognizing the other
  // position names used by executive summaries as whole tokens.
  return normalized.includes("ranking") || /(^|[^a-z0-9])(rank|posicao|classificacao)(?=$|[^a-z0-9])/.test(normalized);
}

export function isPercentageDisplayColumn(column: string): boolean {
  const normalizedColumn = column.toLowerCase();
  // Recognize perc as a token, including camelCase, without treating words
  // such as "percurso" as percentages. Keep the percentual alias and %.
  const tokens = column.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  // Rankings are positions even when named after a percentage or currency metric.
  // Currency formatting takes precedence over percentages for other columns.
  return !isRankingDisplayColumn(column) && !normalizedColumn.endsWith("_rs") &&
    (/(^|[^a-z0-9])perc($|[^a-z0-9])/.test(tokens) ||
      normalizedColumn.includes("percentual") || normalizedColumn.includes("%"));
}

export function formatCellValue(column: string, value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "-";
  }

  if (typeof value === "boolean") {
    return value ? "Sim" : "Não";
  }

  if (typeof value !== "number" || !Number.isFinite(value)) {
    return String(value);
  }

  const normalizedColumn = column.toLowerCase();

  if (isRankingDisplayColumn(column)) {
    // Do not turn an invalid fractional position into a different rank.
    return Number.isSafeInteger(value) && value > 0 ? formatNumber(value) : String(value);
  }

  if (normalizedColumn.endsWith("_rs")) {
    return formatBRL(value);
  }

  if (isPercentageDisplayColumn(column)) {
    return formatPercent(value);
  }

  return formatNumber(value);
}

export function isNumericDisplayColumn(column: string): boolean {
  const normalizedColumn = column.toLowerCase();
  return (
    normalizedColumn.endsWith("_rs") ||
    isPercentageDisplayColumn(column) ||
    isRankingDisplayColumn(column)
  );
}
