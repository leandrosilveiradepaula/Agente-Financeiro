"use client";

import Editor from "@monaco-editor/react";
import { Check, Clipboard, FileCode2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { SqlGenerationCacheMetadata } from "@/lib/types";

type SqlEditorProps = {
  sql: string;
  canCopy?: boolean;
  onSqlChange: (value: string) => void;
  cache?: SqlGenerationCacheMetadata;
};

function cacheBadge(cache?: SqlGenerationCacheMetadata) {
  if (!cache) {
    return null;
  }

  if (cache.hit) {
    return {
      label: "SQL reaproveitada do cache",
      className: "border-emerald-200 bg-emerald-50 text-emerald-800"
    };
  }

  if (cache.enabled) {
    return {
      label: "Cache consultado — nova SQL gerada",
      className: "border-blue-200 bg-blue-50 text-blue-800"
    };
  }

  return {
    label: "Cache desativado — SQL gerada por IA",
    className: "border-slate-200 bg-slate-50 text-slate-700"
  };
}

export function SqlEditor({ sql, canCopy = true, onSqlChange, cache }: SqlEditorProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [copying, setCopying] = useState(false);
  const copyingRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(false);
  const badge = cacheBadge(cache);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function copySql() {
    if (!canCopy || !sql.trim() || copyingRef.current) {
      return;
    }

    copyingRef.current = true;
    setCopying(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopied(false);
    setCopyError("");

    try {
      await navigator.clipboard.writeText(sql);
      if (mountedRef.current) {
        setCopied(true);
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null;
          setCopied(false);
        }, 1800);
      }
    } catch {
      if (mountedRef.current) {
        setCopyError("Não foi possível copiar a SQL. Selecione o texto e copie manualmente.");
      }
    } finally {
      copyingRef.current = false;
      if (mountedRef.current) {
        setCopying(false);
      }
    }
  }

  return (
    <section className="rounded-md border border-slate-200 bg-white p-4 shadow-soft">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <FileCode2 className="h-5 w-5 text-lake" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-ink">SQL gerada</h2>
          {badge ? (
            <span className={`rounded-md border px-2 py-1 text-xs font-semibold ${badge.className}`}>
              {badge.label}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          disabled={!canCopy || !sql.trim() || copying}
          onClick={copySql}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-sm font-semibold text-ink shadow-sm transition hover:border-blue-300 hover:bg-blue-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
        >
          {copied ? (
            <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          ) : (
            <Clipboard className="h-4 w-4" aria-hidden="true" />
          )}
          {copied ? "Copiado" : "Copiar SQL"}
        </button>
      </div>

      <div
        className={`overflow-hidden rounded-md border ${
          sql
            ? "min-h-72 border-slate-800 bg-slate-950"
            : "min-h-40 border-dashed border-slate-300 bg-slate-50"
        }`}
      >
        {sql ? (
          <Editor
            height="320px"
            language="sql"
            theme="vs-dark"
            value={sql}
            onChange={(value) => onSqlChange(value ?? "")}
            options={{
              minimap: { enabled: false },
              fontSize: 14,
              lineNumbersMinChars: 3,
              scrollBeyondLastLine: false,
              wordWrap: "on",
              automaticLayout: true,
              tabSize: 2
            }}
          />
        ) : (
          <div className="flex min-h-40 items-center justify-center px-4 text-center text-sm font-medium text-steel">
            Digite uma pergunta ou escolha uma pergunta padrão para gerar a SQL.
          </div>
        )}
      </div>
      {copyError ? (
        <div className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">
          {copyError}
        </div>
      ) : null}
    </section>
  );
}
