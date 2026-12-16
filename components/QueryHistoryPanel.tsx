"use client";

import { CheckCircle2, Clock3, Copy, FileDown, History, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { filterQueryHistory, type QueryHistoryPeriod } from "@/lib/history";
import type { QueryHistoryItem } from "@/lib/types";

type QueryHistoryPanelProps = {
  items: QueryHistoryItem[];
  onSelectItem: (item: QueryHistoryItem) => void;
  onRemoveItem: (id: string) => void;
  onClearHistory: () => void;
};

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

function historyStatusLabel(item: QueryHistoryItem) {
  if (item.result_source === "manual") {
    return "Resultado manual";
  }

  if (item.executed_watson) {
    return "Executada";
  }

  return "Gerada";
}

function cacheStatusLabel(item: QueryHistoryItem) {
  if (item.cache_enabled === undefined) {
    return "";
  }

  if (!item.cache_enabled) {
    return "cache off";
  }

  return item.cache_hit ? "cache hit" : "cache miss";
}

function CopySqlButton({ sql }: { sql: string }) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function copySql() {
    if (timer.current) clearTimeout(timer.current);
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(sql);
      if (!mounted.current) return;
      setStatus("copied");
      timer.current = setTimeout(() => setStatus("idle"), 2500);
    } catch {
      if (mounted.current) setStatus("error");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={status === "copying"}
        onClick={(event) => { event.stopPropagation(); void copySql(); }}
        className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-ink transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
      >
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        Copiar SQL
      </button>
      {status === "copied" ? <span role="status" className="text-xs text-emerald-700">SQL copiada</span> : null}
      {status === "error" ? <span role="alert" className="text-xs text-rose-700">Não foi possível copiar a SQL. Tente novamente.</span> : null}
    </div>
  );
}

export function QueryHistoryPanel({
  items = [],
  onSelectItem = () => undefined,
  onRemoveItem = () => undefined,
  onClearHistory = () => undefined
}: Partial<QueryHistoryPanelProps>) {
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState<QueryHistoryPeriod>("all");
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [exportError, setExportError] = useState("");
  const searchId = useId();
  const periodId = useId();
  const exportDescriptionId = useId();
  const visibleItems = filterQueryHistory(items, query, period);
  const filtered = query.trim() !== "" || period !== "all";

  useEffect(() => {
    if (items.length === 0) {
      setConfirmingClear(false);
      setExportError("");
    }
  }, [items.length]);

  function exportHistory() {
    if (items.length === 0) return;
    setExportError("");
    try {
      const blob = new Blob([JSON.stringify(items, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      let link: HTMLAnchorElement | undefined;
      try {
        link = document.createElement("a");
        link.href = url;
        link.download = "historico-consultas.json";
        document.body.appendChild(link);
        link.click();
      } finally {
        link?.remove();
        URL.revokeObjectURL(url);
      }
    } catch {
      setExportError("Não foi possível baixar o histórico. Tente novamente.");
    }
  }

  return (
    <section className="rounded-md border border-slate-200 bg-white p-4 shadow-soft">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-lake" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-ink">Histórico</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-steel">
            {items.length}
          </span>
          {items.length && !confirmingClear ? (
            <button
              type="button"
              onClick={() => setConfirmingClear(true)}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-steel transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Limpar
            </button>
          ) : null}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={exportHistory} disabled={items.length === 0}
          aria-describedby={exportDescriptionId}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-ink transition hover:border-blue-300 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50">
          <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
          Baixar histórico em JSON
        </button>
        <p id={exportDescriptionId} className="text-xs text-steel">
          O arquivo contém todas as consultas carregadas, inclusive as ocultas pelos filtros, e pode conter perguntas e SQL.
        </p>
      </div>

      {exportError ? <p role="alert" className="mb-3 text-sm text-rose-700">{exportError}</p> : null}

      {items.length > 0 && confirmingClear ? (
        <div role="group" aria-label="Confirmação de limpeza do histórico" className="mb-3 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-ink">
          <p>Limpar todo o histórico local, incluindo consultas ocultas pelos filtros?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => { setConfirmingClear(false); onClearHistory(); }}
              className="rounded-md bg-rose-700 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800">
              Confirmar
            </button>
            <button type="button" onClick={() => setConfirmingClear(false)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-slate-50">
              Cancelar
            </button>
          </div>
        </div>
      ) : null}

      {items.length ? (
        <div className="mb-3 space-y-2">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <label htmlFor={searchId} className="mb-1 block text-sm font-medium text-ink">Pesquisar histórico</label>
              <input id={searchId} type="search" value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Pergunta ou SQL"
                className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-ink" />
            </div>
            <div>
              <label htmlFor={periodId} className="mb-1 block text-sm font-medium text-ink">Período</label>
              <select id={periodId} value={period}
                onChange={(event) => setPeriod(event.target.value as QueryHistoryPeriod)}
                className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-ink">
                <option value="all">Todos os períodos</option>
                <option value="today">Hoje</option>
                <option value="7">Últimos 7 dias</option>
                <option value="30">Últimos 30 dias</option>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-steel">
            <span role="status">{visibleItems.length} de {items.length} consultas</span>
            {filtered ? (
              <button type="button" onClick={() => { setQuery(""); setPeriod("all"); }}
                className="rounded-md px-2 py-1 font-semibold text-lake underline">
                Limpar filtros
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {visibleItems.length ? (
        <div className="flex max-h-[360px] flex-col gap-2 overflow-auto pr-1">
          {visibleItems.map((item) => (
            <div
              key={item.id}
              className="rounded-md border border-slate-200 bg-slate-50 p-3 transition hover:border-blue-300 hover:bg-blue-50"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase text-slate-500">
                  {formatDate(item.created_at)}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${
                    item.executed_watson
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {item.executed_watson ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {historyStatusLabel(item)}
                </span>
              </div>
              <p className="line-clamp-3 text-sm font-semibold leading-5 text-ink">
                {item.pergunta}
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-steel">
                <span className="rounded-md bg-white px-2 py-1">
                  {item.detected_intent || "sem_intencao"}
                </span>
                <span className="rounded-md bg-white px-2 py-1">
                  {item.validation_status || "sem_status"}
                </span>
                {item.query_id ? (
                  <span className="rounded-md bg-white px-2 py-1">ID {item.query_id}</span>
                ) : null}
                {cacheStatusLabel(item) ? (
                  <span className="rounded-md bg-white px-2 py-1">
                    {cacheStatusLabel(item)}
                  </span>
                ) : null}
                {item.pdfExported ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-blue-700">
                    <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                    PDF exportado
                  </span>
                ) : null}
              </div>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => onSelectItem(item)}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-ink transition hover:border-blue-300 hover:bg-blue-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Recarregar
                </button>
                {item.sql?.trim() ? <CopySqlButton key={item.sql} sql={item.sql} /> : null}
                <button
                  type="button"
                  onClick={() => onRemoveItem(item.id)}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-steel transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remover item
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-4 text-sm leading-6 text-steel">
          {items.length ? "Nenhuma consulta corresponde aos filtros." : "Nenhuma pergunta no histórico ainda."}
        </div>
      )}
    </section>
  );
}
