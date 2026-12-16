import { resultCompletenessWarning } from "@/lib/result-completeness";
import type { ExecuteWatsonResponse } from "@/lib/types";

type Props = {
  result: ExecuteWatsonResponse | null;
};

export function ResultCompletenessWarning({ result }: Props) {
  if (!result?.success) return null;

  const warning = resultCompletenessWarning({
    loadedRows: result.data.length,
    rowCount: result.row_count,
    truncated: result.truncated
  });

  return warning ? (
    <p role="status" className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-900">
      {warning}
    </p>
  ) : null;
}
