import { isPercentageDisplayColumn, isRankingDisplayColumn, toPercentagePoints } from "@/lib/number-formatting";
import { hasExplicitReportCurrency, hasExplicitReportPercent, parseReportNumber } from "@/lib/report-row-normalization";
import type { ResultRow } from "@/lib/types";

// Text codes must remain lexical rather than being interpreted as numbers.
const textCollator = new Intl.Collator("pt-BR", { numeric: false });

function comparableNumber(value: ResultRow[string], column: string): number | null {
  // Ranking positions can arrive as strings from Watson. Treat valid positions
  // like numeric ranks, while leaving identifiers and invalid positions alone.
  if (isRankingDisplayColumn(column) && typeof value === "string" &&
      !hasExplicitReportCurrency(value) && !hasExplicitReportPercent(value)) {
    const position = parseReportNumber(value);
    return position !== null && Number.isSafeInteger(position) && position > 0 ? position : null;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return isPercentageDisplayColumn(column) ? toPercentagePoints(value) : value;
  }

  // Explicit percentages already denote percentage points, unlike numeric
  // fractions. Do not coerce unmarked strings (which may be identifiers).
  if (isPercentageDisplayColumn(column) && hasExplicitReportPercent(value) && !hasExplicitReportCurrency(value)) {
    return parseReportNumber(value);
  }

  // Currency-formatted strings in monetary columns must sort by amount, not
  // alphabetically, including when mixed with numeric values. Rankings remain
  // positions, and ambiguous or contradictory strings remain text.
  if (column.toLowerCase().endsWith("_rs") && !isRankingDisplayColumn(column) &&
      hasExplicitReportCurrency(value) && !hasExplicitReportPercent(value)) {
    return parseReportNumber(value);
  }
  return null;
}

export function compareResultValues(a: ResultRow[string] | undefined, b: ResultRow[string] | undefined, direction: "ascending" | "descending", column: string) {
  // Missing values remain last regardless of direction.
  if (a == null || b == null) {
    return a == null ? (b == null ? 0 : 1) : -1;
  }

  const aNumber = comparableNumber(a, column);
  const bNumber = comparableNumber(b, column);
  let comparison: number;

  if (aNumber !== null && bNumber !== null) {
    comparison = aNumber < bNumber ? -1 : aNumber > bNumber ? 1 : 0;
  } else if ((aNumber !== null) !== (bNumber !== null)) {
    comparison = aNumber !== null ? -1 : 1;
  } else {
    comparison = textCollator.compare(String(a), String(b));
  }

  return direction === "ascending" ? comparison : -comparison;
}
