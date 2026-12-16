"use client";

import { Check, ClipboardCopy, Eye, FileDown, FileText, Search, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import {
  createExecutiveReportMarkdownFilename,
  downloadMarkdownFile
} from "@/lib/executive-report-markdown";
import { reportHistoryRowCountLabel } from "@/lib/executive-report-history";
import type { ExecutiveReportHistoryItem } from "@/lib/types";

type ExecutiveReportHistoryPanelProps = {
  items: ExecutiveReportHistoryItem[];
  onRemoveItem: (id: string) => void;
  onClearHistory: () => void;
};

type ReportPeriod = "all" | "7" | "30" | "90";

function searchText(value: unknown) {
  return typeof value === "string"
    ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    : "";
}

function textItems(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Data indisponível";
  }

  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function formatComparisonDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Data indisponível";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export function ExecutiveReportHistoryPanel({
  items,
  onRemoveItem,
  onClearHistory
}: ExecutiveReportHistoryPanelProps) {
  const [copiedId, setCopiedId] = useState("");
  const [downloadedId, setDownloadedId] = useState("");
  const [actionError, setActionError] = useState("");
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState<ReportPeriod>("all");
  const [openedId, setOpenedId] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const searchId = useId();
  const periodId = useId();
  const terms = searchText(query).trim().split(/\s+/).filter(Boolean);
  const now = Date.now();
  const visibleItems = items.filter((item) => {
    const searchable = [item.question, item.summary.title, item.query_id]
      .map(searchText).join(" ");
    if (!terms.every((term) => searchable.includes(term))) return false;
    if (period === "all") return true;
    const date = Date.parse(item.generated_at);
    return Number.isFinite(date) && date <= now &&
      date >= now - Number(period) * 24 * 60 * 60 * 1000;
  });
  const filtered = terms.length > 0 || period !== "all";

  // Discard selections as soon as they leave the visible list, so resetting a
  // filter or receiving an updated history cannot restore a stale selection.
  const visibleSelectedIds = selectedIds.filter((id) => visibleItems.some((item) => item.id === id));
  if (visibleSelectedIds.length !== selectedIds.length) {
    setSelectedIds(visibleSelectedIds);
  }
  const comparisonItems = visibleSelectedIds
    .map((id) => visibleItems.find((item) => item.id === id))
    .filter((item): item is ExecutiveReportHistoryItem => item !== undefined);

  function toggleComparison(id: string) {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((selectedId) => selectedId !== id);
      return current.length < 2 ? [...current, id] : current;
    });
  }

  function resetFilters() {
    setQuery("");
    setPeriod("all");
  }

  async function copyMarkdown(item: ExecutiveReportHistoryItem) {
    try {
      setActionError("");
      await navigator.clipboard.writeText(item.markdown);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(""), 1800);
    } catch {
      setActionError("Não foi possível copiar o Markdown salvo.");
    }
  }

  function downloadMarkdown(item: ExecutiveReportHistoryItem) {
    try {
      setActionError("");
      downloadMarkdownFile(item.markdown, createExecutiveReportMarkdownFilename(item.query_id));
      setDownloadedId(item.id);
      window.setTimeout(() => setDownloadedId(""), 1800);
    } catch {
      setActionError("Não foi possível baixar o Markdown salvo.");
    }
  }

  function clearHistory() {
    if (!window.confirm("Tem certeza que deseja limpar o histórico de relatórios?")) {
      return;
    }

    onClearHistory();
  }

  return (
    <section className="rounded-md border border-slate-200 bg-white p-4 shadow-soft">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-lake" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-ink">Biblioteca de relatórios</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-steel">
            {items.length} salvos
          </span>
          {items.length ? (
            <button
              type="button"
              onClick={clearHistory}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-steel transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Limpar histórico
            </button>
          ) : null}
        </div>
      </div>

      <p className="mb-3 text-sm text-steel">Encontre, consulte e reutilize relatórios salvos sem executar novas consultas.</p>
      {items.length > 0 ? (
        <div className="mb-3 space-y-2">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <label htmlFor={searchId} className="mb-1 block text-sm font-medium text-ink">Pesquisar relatórios</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-steel" aria-hidden="true" />
                <input id={searchId} type="search" value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Pergunta, título ou ID"
                  className="h-10 w-full rounded-md border border-slate-200 bg-white pl-9 pr-3 text-sm text-ink" />
              </div>
            </div>
            <div>
              <label htmlFor={periodId} className="mb-1 block text-sm font-medium text-ink">Período</label>
              <select id={periodId} value={period}
                onChange={(event) => setPeriod(event.target.value as ReportPeriod)}
                className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-ink">
                <option value="all">Todos os períodos</option>
                <option value="7">Últimos 7 dias</option>
                <option value="30">Últimos 30 dias</option>
                <option value="90">Últimos 90 dias</option>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-steel">
            <span role="status">{visibleItems.length} de {items.length} relatórios</span>
            {filtered ? (
              <button type="button" onClick={resetFilters} className="rounded-md px-2 py-1 font-semibold text-lake underline">
                Limpar filtros
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {actionError ? (
        <div className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">
          {actionError}
        </div>
      ) : null}

      {items.length > 0 ? (
        <p className="mb-3 text-sm text-steel">
          Selecione dois relatórios visíveis para comparar. {visibleSelectedIds.length} de 2 selecionados.
        </p>
      ) : null}

      {comparisonItems.length === 2 ? (
        <section aria-label="Comparação de relatórios" className="mb-4 space-y-3">
          <h3 className="font-semibold text-ink">Comparação de relatórios</h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {comparisonItems.map((item) => (
              <article key={item.id} className="min-w-0 space-y-3 break-words rounded-md border border-slate-200 bg-white p-3 text-sm leading-6 text-slate-700">
                <h4 className="font-semibold text-ink">{item.summary.title || "Relatório executivo"}</h4>
                <p><span className="font-semibold">Pergunta: </span>{item.question || "Pergunta não informada."}</p>
                <p><span className="font-semibold">Data: </span>{formatComparisonDate(item.generated_at)}</p>
                <div>
                  <h5 className="font-semibold text-ink">Resumo executivo salvo</h5>
                  {textItems(item.summary.paragraphs).length ? (
                    textItems(item.summary.paragraphs).map((paragraph, index) => <p key={index}>{paragraph}</p>)
                  ) : <p className="text-steel">Resumo indisponível.</p>}
                </div>
                <div>
                  <h5 className="font-semibold text-ink">Destaques</h5>
                  {textItems(item.summary.highlights).length ? (
                    <ul className="list-disc space-y-1 pl-5">
                      {textItems(item.summary.highlights).map((highlight, index) => <li key={index}>{highlight}</li>)}
                    </ul>
                  ) : <p className="text-steel">Nenhum destaque salvo.</p>}
                </div>
                <div>
                  <h5 className="font-semibold text-ink">Observações</h5>
                  {textItems(item.summary.warnings).length ? (
                    <ul className="list-disc space-y-1 pl-5">
                      {textItems(item.summary.warnings).map((warning, index) => <li key={index}>{warning}</li>)}
                    </ul>
                  ) : <p className="text-steel">Nenhuma observação salva.</p>}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {visibleItems.length ? (
        <div className="flex max-h-[520px] flex-col gap-2 overflow-auto pr-1">
          {visibleItems.map((item) => (
            <div
              key={item.id}
              className="rounded-md border border-slate-200 bg-slate-50 p-3 transition hover:border-blue-300 hover:bg-blue-50"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase text-slate-500">
                  {formatDate(item.generated_at)}
                </span>
                <span className="rounded-md bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800">
                  {reportHistoryRowCountLabel(item.row_count)}
                </span>
              </div>
              <h3 className="break-words text-sm font-semibold text-ink">{item.summary.title || "Relatório executivo"}</h3>
              <p className="mt-1 line-clamp-3 text-sm leading-5 text-steel">
                {item.question || "Pergunta não informada."}
              </p>
              <label className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-ink">
                <input type="checkbox" checked={visibleSelectedIds.includes(item.id)}
                  disabled={!visibleSelectedIds.includes(item.id) && visibleSelectedIds.length >= 2}
                  onChange={() => toggleComparison(item.id)} />
                Selecionar para comparação
                <span className="sr-only">: {item.summary.title || "Relatório executivo"} — {item.question || "Pergunta não informada."}</span>
              </label>
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-steel">
                {item.query_id ? (
                  <span className="rounded-md bg-white px-2 py-1">ID {item.query_id}</span>
                ) : null}
                <span className="rounded-md bg-white px-2 py-1">
                  {item.detected_intent || item.summary.intent || "sem_intencao"}
                </span>
                <span className="rounded-md bg-white px-2 py-1">
                  {item.validation_status || "sem_status"}
                </span>
                {item.execution_time_ms !== null && item.execution_time_ms !== undefined ? (
                  <span className="rounded-md bg-white px-2 py-1">
                    {item.execution_time_ms} ms
                  </span>
                ) : null}
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  aria-expanded={openedId === item.id}
                  onClick={() => setOpenedId((current) => current === item.id ? "" : item.id)}
                  className="inline-flex min-h-9 items-center justify-center gap-1 rounded-md bg-ledger px-2 text-xs font-semibold text-white transition hover:bg-blue-700"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  {openedId === item.id ? "Fechar relatório" : "Abrir relatório"}
                </button>
                <button
                  type="button"
                  onClick={() => copyMarkdown(item)}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-ink transition hover:border-blue-300 hover:bg-blue-50"
                >
                  {copiedId === item.id ? (
                    <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {copiedId === item.id ? "Copiado" : "Copiar Markdown"}
                </button>
                <button
                  type="button"
                  onClick={() => downloadMarkdown(item)}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-ink transition hover:border-blue-300 hover:bg-blue-50"
                >
                  {downloadedId === item.id ? (
                    <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {downloadedId === item.id ? "Baixado" : "Baixar Markdown"}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveItem(item.id)}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-steel transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remover
                </button>
              </div>
              {openedId === item.id ? (
                <section aria-label="Relatório salvo" className="mt-3 space-y-3 break-words rounded-md border border-slate-200 bg-white p-3 text-sm leading-6 text-slate-700">
                  <h4 className="font-semibold text-ink">Resumo executivo salvo</h4>
                  {textItems(item.summary.paragraphs).length ? (
                    textItems(item.summary.paragraphs).map((paragraph, index) => <p key={index}>{paragraph}</p>)
                  ) : <p className="text-steel">Resumo indisponível.</p>}
                  {textItems(item.summary.highlights).length > 0 ? (
                    <div>
                      <h5 className="font-semibold text-ink">Destaques</h5>
                      <ul className="list-disc space-y-1 pl-5">
                        {textItems(item.summary.highlights).map((highlight, index) => <li key={index}>{highlight}</li>)}
                      </ul>
                    </div>
                  ) : null}
                  {textItems(item.summary.warnings).length > 0 ? (
                    <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
                      <h5 className="font-semibold">Observações</h5>
                      <ul className="list-disc space-y-1 pl-5">
                        {textItems(item.summary.warnings).map((warning, index) => <li key={index}>{warning}</li>)}
                      </ul>
                    </div>
                  ) : null}
                  <p className="text-xs text-steel">Conteúdo recuperado do relatório salvo. Nenhuma nova consulta foi executada.</p>
                </section>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-4 text-sm leading-6 text-steel">
          {items.length ? "Nenhum relatório corresponde aos filtros." : "Nenhum relatório salvo ainda."}
        </div>
      )}
    </section>
  );
}
