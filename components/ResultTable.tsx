"use client";

import { Download, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatCellValue, isNumericDisplayColumn, isPercentageDisplayColumn, isRankingDisplayColumn, toPercentagePoints } from "@/lib/number-formatting";
import { csvFilename } from "@/lib/csv-filename";
import { hasExplicitReportCurrency, hasExplicitReportPercent, parseReportNumber } from "@/lib/report-row-normalization";
import type { ResultRow } from "@/lib/types";

type ResultTableProps = {
  columns: string[];
  data: ResultRow[];
};

type SortState = { column: string; direction: "ascending" | "descending" } | null;

// Use Portuguese alphabetical order without treating text codes as numbers.
const textCollator = new Intl.Collator("pt-BR", { numeric: false });

// Sparse result rows must not pick up Object.prototype members as cell values.
function rowValue(row: ResultRow, column: string): ResultRow[string] | undefined {
  return Object.prototype.hasOwnProperty.call(row, column) ? row[column] : undefined;
}

function formatCell(value: ResultRow[string] | undefined) {
  if (value === null || value === undefined) {
    return "";
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  return String(value);
}

function isNegativeValue(value: ResultRow[string] | undefined) {
  return typeof value === "number" && value < 0;
}

function isRankingOne(column: string, value: ResultRow[string] | undefined) {
  return isRankingDisplayColumn(column) &&
    !hasExplicitReportCurrency(value) && !hasExplicitReportPercent(value) &&
    parseReportNumber(value) === 1;
}

function escapeCsvValue(value: string) {
  if (/[",\n\r;]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }

  return value;
}

// Only the filtered export changes text cells; the original export stays intact.
function safeCsvText(value: string) {
  if (/^[\s\u0000-\u001f\u007f\uFEFF]*[=+\-@]/u.test(value) ||
      /^[\s\u0000-\u001f\u007f\uFEFF]*[\t\r\n]/u.test(value)) {
    return `'${value}`;
  }
  return value;
}

function exportCsv(columns: string[], data: ResultRow[], visibleOnly = false) {
  const csvRows = [
    columns.map((column) => escapeCsvValue(visibleOnly ? safeCsvText(column) : column)).join(";"),
    ...data.map((row) =>
      columns
        .map((column) => {
          const value = rowValue(row, column);
          const text = formatCell(value);
          return escapeCsvValue(visibleOnly && typeof value === "string" ? safeCsvText(text) : text);
        })
        .join(";")
    )
  ];
  const blob = new Blob([csvRows.join("\n")], {
    type: "text/csv;charset=utf-8"
  });
  const url = URL.createObjectURL(blob);
  let link: HTMLAnchorElement | undefined;

  try {
    link = document.createElement("a");
    link.href = url;
    link.download = csvFilename(new Date(), visibleOnly);
    document.body.appendChild(link);
    link.click();
  } finally {
    link?.remove();
    URL.revokeObjectURL(url);
  }
}

function compareValues(a: ResultRow[string] | undefined, b: ResultRow[string] | undefined, direction: "ascending" | "descending", column: string) {
  // Missing values remain last regardless of direction.
  if (a == null || b == null) {
    return a == null ? (b == null ? 0 : 1) : -1;
  }

  const aIsNumber = typeof a === "number" && Number.isFinite(a);
  const bIsNumber = typeof b === "number" && Number.isFinite(b);
  let comparison: number;

  if (aIsNumber && bIsNumber) {
    // Sort percentages in the same units used to render them. For example,
    // 0.9 is displayed as 90%, while 2 is displayed as 2%.
    const aValue = isPercentageDisplayColumn(column) ? toPercentagePoints(a) : a;
    const bValue = isPercentageDisplayColumn(column) ? toPercentagePoints(b) : b;
    comparison = aValue < bValue ? -1 : aValue > bValue ? 1 : 0;
  } else if (aIsNumber !== bIsNumber) {
    // Keep numeric and text values in separate groups rather than coercing text.
    comparison = aIsNumber ? -1 : 1;
  } else {
    const aText = formatCell(a);
    const bText = formatCell(b);
    comparison = textCollator.compare(aText, bText);
  }

  return direction === "ascending" ? comparison : -comparison;
}

export function ResultTable({ columns, data }: ResultTableProps) {
  const [filter, setFilter] = useState("");
  const [exportError, setExportError] = useState("");
  const [sort, setSort] = useState<SortState>(null);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [pageSize, setPageSize] = useState(0);
  const [page, setPage] = useState(0);
  const normalizedFilter = filter.trim().toLowerCase();
  const filteredData = useMemo(() => {
    if (!normalizedFilter) {
      return data;
    }

    return data.filter((row) =>
      columns.some((column) => {
        const value = rowValue(row, column);

        return (
          formatCell(value).toLowerCase().includes(normalizedFilter) ||
          formatCellValue(column, value).toLowerCase().includes(normalizedFilter)
        );
      })
    );
  }, [columns, data, normalizedFilter]);
  const activeSort = sort && columns.includes(sort.column) ? sort : null;
  const visibleData = useMemo(() => {
    if (!activeSort) return filteredData;

    return filteredData
      .map((row, index) => ({ row, index }))
      .sort((a, b) =>
        compareValues(rowValue(a.row, activeSort.column), rowValue(b.row, activeSort.column), activeSort.direction, activeSort.column) ||
        a.index - b.index
      )
      .map(({ row }) => row);
  }, [filteredData, activeSort]);
  const selectedColumns = columns.filter((column) => !hiddenColumns.includes(column));
  // A changed set of columns must still display at least one column.
  const displayedColumns = selectedColumns.length ? selectedColumns : columns.slice(0, 1);
  const pageCount = pageSize ? Math.max(1, Math.ceil(visibleData.length / pageSize)) : 1;
  const currentPage = Math.min(page, pageCount - 1);
  const pageData = pageSize
    ? visibleData.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
    : visibleData;
  const firstRow = pageData.length ? (pageSize ? currentPage * pageSize + 1 : 1) : 0;
  const lastRow = firstRow ? firstRow + pageData.length - 1 : 0;

  useEffect(() => {
    setPage((current) => Math.min(current, pageCount - 1));
  }, [pageCount]);

  if (!columns.length) {
    return (
      <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-4 text-sm leading-6 text-steel">
        Nenhum resultado carregado. Execute a SQL manualmente no Watson e cole o JSON de retorno para visualizar a tabela.
      </div>
    );
  }

  function handleExportCsv(visibleOnly = false) {
    try {
      setExportError("");
      exportCsv(columns, visibleOnly ? visibleData : data, visibleOnly);
    } catch {
      setExportError("Não foi possível exportar o CSV. Tente novamente em instantes.");
    }
  }

  function toggleSort(column: string) {
    setPage(0);
    setSort((current) => ({
      column,
      direction: current?.column === column && current.direction === "ascending"
        ? "descending"
        : "ascending"
    }));
  }

  function toggleColumn(column: string) {
    if (displayedColumns.includes(column) && displayedColumns.length === 1) return;
    setHiddenColumns((current) => {
      // Include the fallback column when the incoming column set changed.
      const hidden = selectedColumns.length ? current : current.filter((name) => name !== displayedColumns[0]);
      return displayedColumns.includes(column)
        ? [...hidden, column]
        : hidden.filter((name) => name !== column);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <label className="relative block md:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={filter}
            onChange={(event) => { setFilter(event.target.value); setPage(0); }}
            placeholder="Filtrar resultados"
            aria-label="Filtrar resultados"
            className="h-10 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-ink placeholder:text-slate-400"
          />
        </label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <span className="text-sm font-medium text-steel" aria-live="polite">
            Total retornado: {data.length} {data.length === 1 ? "linha" : "linhas"}
          </span>
          <span className="text-sm font-medium text-steel">
            {filteredData.length} de {data.length} {data.length === 1 ? "linha" : "linhas"}
          </span>
          <button
            type="button"
            disabled={!data.length}
            onClick={() => handleExportCsv()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-sm font-semibold text-ink shadow-sm transition hover:border-blue-300 hover:bg-blue-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Exportar CSV
          </button>
          <button
            type="button"
            disabled={!visibleData.length}
            onClick={() => handleExportCsv(true)}
            aria-describedby="csv-export-description"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-sm font-semibold text-ink shadow-sm transition hover:border-blue-300 hover:bg-blue-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Exportar linhas visíveis (CSV)
          </button>
          <button
            type="button"
            disabled={!activeSort}
            onClick={() => { setSort(null); setPage(0); }}
            className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 bg-white px-3 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
          >
            Restaurar ordem original
          </button>
        </div>
      </div>

      <p id="csv-export-description" className="text-sm text-steel">
        Exportar CSV inclui todos os dados originais. Exportar linhas visíveis inclui todas as linhas filtradas, em todas as páginas, e todas as colunas.
      </p>

      <details className="text-sm text-steel">
        <summary className="cursor-pointer font-semibold">Selecionar colunas</summary>
        <fieldset className="flex flex-wrap gap-3 py-2">
          <legend>Colunas exibidas</legend>
          {columns.map((column) => (
            <label key={column} className="inline-flex items-center gap-1">
              <input
                type="checkbox"
                checked={displayedColumns.includes(column)}
                disabled={displayedColumns.length === 1 && displayedColumns.includes(column)}
                onChange={() => toggleColumn(column)}
              />
              {column}
            </label>
          ))}
        </fieldset>
        <button type="button" onClick={() => setHiddenColumns([])} className="font-semibold underline">
          Restaurar colunas padrão
        </button>
      </details>

      <div className="flex flex-wrap items-center gap-3 text-sm text-steel" aria-label="Paginação">
        <label>
          Linhas por página{" "}
          <select
            value={pageSize}
            onChange={(event) => { setPageSize(Number(event.target.value)); setPage(0); }}
            className="rounded border border-slate-300 bg-white p-1"
          >
            <option value={0}>Todas</option>
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
        <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} className="font-semibold disabled:text-slate-400">
          Página anterior
        </button>
        <button type="button" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)} className="font-semibold disabled:text-slate-400">
          Próxima página
        </button>
        <span aria-live="polite">Página {currentPage + 1} de {pageCount}; linhas {firstRow}–{lastRow} de {visibleData.length} filtradas</span>
      </div>

      <p className="text-sm text-steel" aria-live="polite">
        {activeSort
          ? `Ordenado por ${activeSort.column}: ${activeSort.direction === "ascending" ? "crescente" : "decrescente"}.`
          : "Ordem original."}
      </p>

      {exportError ? (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">
          {exportError}
        </div>
      ) : null}

      <div className="max-w-full overflow-auto rounded-md border border-slate-200">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 bg-slate-100 text-xs font-semibold uppercase tracking-normal text-slate-600">
            <tr>
              {displayedColumns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  aria-sort={activeSort?.column === column ? activeSort.direction : undefined}
                  className={`whitespace-nowrap border-b border-slate-200 px-3 py-3 ${
                    isNumericDisplayColumn(column) ? "text-right" : "text-left"
                  }`}
                >
                  <button type="button" onClick={() => toggleSort(column)} aria-label={`Ordenar por ${column}`}>
                    {column}
                    {activeSort?.column === column ? (
                      <span aria-hidden="true"> {activeSort.direction === "ascending" ? "↑" : "↓"}</span>
                    ) : null}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white text-slate-600">
            {pageData.length ? (
              pageData.map((row, rowIndex) => (
                <tr key={`${rowIndex}-${columns.join("-")}`} className="hover:bg-slate-50">
                  {displayedColumns.map((column) => {
                    const cellValue = rowValue(row, column);
                    const numericColumn = isNumericDisplayColumn(column);

                    return (
                      <td
                        key={column}
                        className={`max-w-80 px-3 py-3 align-top ${
                          numericColumn ? "text-right tabular-nums" : "text-left"
                        }`}
                      >
                        <span
                          className={`line-clamp-3 break-words ${
                            isNegativeValue(cellValue) && column.toLowerCase().includes("variancia")
                              ? "font-semibold text-rose-700"
                              : ""
                          } ${
                            isRankingOne(column, cellValue)
                              ? "rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-800"
                              : ""
                          }`}
                        >
                          {formatCellValue(column, cellValue)}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))
            ) : data.length ? (
              <tr>
                <td className="px-3 py-4 text-steel" colSpan={displayedColumns.length}>
                  Nenhuma linha encontrada para o filtro aplicado.
                </td>
              </tr>
            ) : (
              <tr>
                <td className="px-3 py-4 text-steel" colSpan={displayedColumns.length}>
                  A execucao retornou colunas, mas nenhuma linha.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
