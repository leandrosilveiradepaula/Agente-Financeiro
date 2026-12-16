import { isPercentageDisplayColumn, isRankingDisplayColumn, toPercentagePoints } from "@/lib/number-formatting";
import { hasExplicitReportCurrency, hasExplicitReportPercent, parseReportNumber } from "@/lib/report-row-normalization";
import type { ResultRow } from "@/lib/types";

// Text codes must remain lexical rather than being interpreted as numbers.
const textCollator = new Intl.Collator("pt-BR", { numeric: false });

function comparableNumber(value: ResultRow[string], column: string): number | null {
  // Validate numeric and textual positions alike: an invalid numeric rank must
  // not sort ahead of valid positions when the same text value would not.
  if (isRankingDisplayColumn(column)) {
    if (hasExplicitReportCurrency(value) || hasExplicitReportPercent(value)) return null;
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
  if (column.trim().toLowerCase().endsWith("_rs") && !isRankingDisplayColumn(column) &&
      hasExplicitReportCurrency(value) && !hasExplicitReportPercent(value)) {
    return parseReportNumber(value);
  }
  return null;
}

export function compareResultValues(a: ResultRow[string] | undefined, b: ResultRow[string] | undefined, direction: "ascending" | "descending", column: string) {
  // Empty strings use the same placeholder as null and undefined in the table.
  // Keep all of them last, preserving their input order in either direction.
  const aMissing = a == null || a === "";
  const bMissing = b == null || b === "";
  if (aMissing || bMissing) {
    return aMissing ? (bMissing ? 0 : 1) : -1;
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
