"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

type Kind = "financial" | "physical" | "identity";
type ReviewData = {
  status: string;
  revision: string;
  counts?: Record<string, number>;
  pending_indices?: Record<Kind, number[]>;
  identity?: Record<"tenant_id" | "semantic_agent_version" | "prepared_by" | "reviewer_id" | "context_fingerprint", string | null>;
  unsigned_exported?: boolean;
  kind?: Kind;
  index?: number;
  source?: unknown;
  mapping_proposal_unapproved?: Record<string, unknown> | null;
  decision?: {
    tenant_id?: string | null;
    semantic_agent_version?: string | null;
    prepared_by?: string | null;
    reviewer_id?: string | null;
    context_fingerprint?: string | null;
    classification?: string;
    destinations?: { collection: string; index: number }[];
    source_schema?: string | null;
    source_table?: string;
    source_column?: string | null;
    qualified_table?: string | null;
    target_column?: string | null;
    review_rationale?: string | null;
    physical_options_unapproved?: {
      qualified_table: string;
      columns: { name: string; type: string }[];
    }[];
  };
  audit_sequence?: number;
  accounting_approved: false;
};
type ApiResult = { success: boolean; review?: ReviewData; error?: string };

function parseDestinations(value: string) {
  if (!value.trim()) return [];
  return value.split(",").map((part) => {
    const match = /^([A-Za-z_][A-Za-z0-9_]{0,62}):([0-9]+)$/.exec(part.trim());
    if (!match) throw new Error("Use collection:index separados por vírgula.");
    return { collection: match[1], index: Number(match[2]) };
  });
}

export default function G5OwnerReviewPage() {
  const [status, setStatus] = useState<ReviewData | null>(null);
  const [item, setItem] = useState<ReviewData | null>(null);
  const [kind, setKind] = useState<Kind>("financial");
  const [indexText, setIndexText] = useState("1");
  const [classification, setClassification] = useState("UNRESOLVED");
  const [destinations, setDestinations] = useState("");
  const [table, setTable] = useState("");
  const [column, setColumn] = useState("");
  const [rationale, setRationale] = useState("");
  const [identity, setIdentity] = useState({
    tenant_id: "", semantic_agent_version: "", prepared_by: "",
    reviewer_id: "", context_fingerprint: ""
  });
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("Carregando status...");
  const [blocked, setBlocked] = useState(false);

  const reloadStatus = useCallback(async (successMessage?: string) => {
    try {
      const response = await fetch("/api/admin/g5-review", {
        cache: "no-store", credentials: "same-origin"
      });
      const body = (await response.json()) as ApiResult;
      if (!response.ok || !body.success || !body.review) {
        setBlocked(true);
        setStatus(null);
        setItem(null);
        setNotice(response.status === 401 || response.status === 403
          ? "Acesso reservado ao administrador autorizado."
          : "Revisão G5 indisponível. Nenhum dado financeiro foi carregado.");
        return;
      }
      setStatus(body.review);
      setBlocked(false);
      setNotice(successMessage ?? "Rascunho privado. Nenhuma aprovação contábil foi emitida.");
    } catch {
      setBlocked(true);
      setStatus(null);
      setItem(null);
      setNotice("Não foi possível consultar o serviço privado de revisão.");
    }
  }, []);

  useEffect(() => { void reloadStatus(); }, [reloadStatus]);

  const options = useMemo(
    () => item?.decision?.physical_options_unapproved ?? [],
    [item]
  );
  const selectedColumns = options.find((value) => value.qualified_table === table)?.columns ?? [];

  const totals = {
    financial: status?.counts?.financial_total ?? 0,
    physical: status?.counts?.physical_total ?? 0,
    identity: 1
  };
  const next = (["financial", "physical", "identity"] as const)
    .map((k) => ({ kind: k, index: status?.pending_indices?.[k]?.[0] }))
    .find((entry) => Number.isInteger(entry.index));
  async function openItem(targetKind: Kind = kind, n: number = Number(indexText)) {
    if (!Number.isInteger(n) || n < 1 || n > totals[targetKind]) {
      setNotice("Informe um número de referência válido.");
      return;
    }
    setKind(targetKind);
    setIndexText(String(n));
    setPending(true);
    setItem(null);
    try {
      const url = "/api/admin/g5-review?kind=" + encodeURIComponent(targetKind) +
        "&index=" + encodeURIComponent(String(n - 1));
      const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
      const body = (await response.json()) as ApiResult;
      if (!response.ok || !body.success || !body.review) {
        setNotice("Referência indisponível ou acesso não autorizado.");
        return;
      }
      const data = body.review;
      if (data.kind !== targetKind || data.index !== n - 1) {
        setNotice("Resposta incompatível com a referência solicitada.");
        return;
      }
      setItem(data);
      setClassification(data.decision?.classification ?? "UNRESOLVED");
      setDestinations((data.decision?.destinations ?? []).map(
        (d) => d.collection + ":" + d.index
      ).join(", "));
      // Restore only a previously saved HUMAN draft; never choose candidates.
      setTable(data.decision?.qualified_table ?? "");
      setColumn(data.decision?.target_column ?? "");
      setRationale(data.decision?.review_rationale ?? "");
      const source = data.source && typeof data.source === "object"
        ? data.source as Record<string, unknown> : {};
      setIdentity({
        tenant_id: typeof source.authenticated_tenant_id === "string" ? source.authenticated_tenant_id : "",
        semantic_agent_version: data.decision?.semantic_agent_version ?? "",
        prepared_by: data.decision?.prepared_by ?? "",
        reviewer_id: typeof source.authenticated_reviewer_id === "string" ? source.authenticated_reviewer_id : "",
        context_fingerprint: data.decision?.context_fingerprint ?? ""
      });
      setNotice("Verifique os dados originais antes de registrar qualquer decisão.");
    } catch {
      setNotice("Não foi possível ler a referência privada.");
    } finally {
      setPending(false);
    }
  }

  async function saveDraft() {
    if (!item || item.index === undefined || !item.revision || item.kind !== kind || blocked) return;
    setPending(true);
    try {
      let decision: Record<string, unknown>;
      if (kind === "financial") {
        decision = {
          classification,
          destinations: classification === "FORBIDDEN" ? parseDestinations(destinations) : []
        };
      } else if (kind === "identity") {
        if (!identity.tenant_id || !identity.reviewer_id) {
          throw new Error("Tenant e responsável revisor são obrigatórios.");
        }
        decision = Object.fromEntries(Object.entries(identity).map(
          ([key, value]) => [key, value.trim() || null]
        ));
      } else {
        if (!table) throw new Error("Selecione explicitamente uma tabela física.");
        if (item.decision?.source_column && !column) {
          throw new Error("Selecione explicitamente uma coluna física.");
        }
        decision = {
          qualified_table: table,
          target_column: item.decision?.source_column ? column : null,
          review_rationale: rationale.trim() || null
        };
      }
      const response = await fetch("/api/admin/g5-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          kind, index: item.index, expected_revision: item.revision, decision
        })
      });
      const body = (await response.json()) as ApiResult;
      if (!response.ok || !body.success) {
        setNotice(body.error === "review_conflict"
          ? "A revisão foi alterada. Reabra a referência antes de salvar."
          : "Decisão recusada. Confira a identidade física e a justificativa.");
        return;
      }
      setItem(null);
      await reloadStatus("Rascunho gravado em trilha auditável. Continue pela próxima pendência.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Decisão não aplicada.");
    } finally {
      setPending(false);
    }
  }

  async function exportUnsigned() {
    if (!status || status.unsigned_exported) return;
    const confirmed = window.confirm(
      "Exportar um rascunho NÃO ASSINADO? Este ato congela a versão revisada. " +
      "Não aprova o contexto financeiro e não executa SQL."
    );
    if (!confirmed) return;
    setPending(true);
    try {
      const response = await fetch("/api/admin/g5-review", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          action: "export_unsigned", expected_revision: status.revision
        })
      });
      const body = (await response.json()) as ApiResult;
      await reloadStatus(!response.ok || !body.success
        ? "Exportação bloqueada: verifique os registros, vínculos e identidade."
        : "Rascunho privado NÃO ASSINADO exportado. Aprovação financeira pendente.");
    } catch {
      setNotice("Falha na exportação. Nenhuma aprovação foi concedida.");
    } finally {
      setPending(false);
    }
  }

  const canExport = Boolean(
    !blocked && status && !status.unsigned_exported && status.counts &&
    status.counts.financial_total === status.counts.financial_classified &&
    status.counts.physical_total === status.counts.physical_selected &&
    status.counts.financial_destinations_needed === 0 &&
    status.identity && Object.values(status.identity).every(Boolean)
  );

  return (
    <main className="mx-auto max-w-5xl p-6 text-slate-900">
      <Link href="/admin/runs" className="text-sm text-blue-700 underline">
        Voltar à administração
      </Link>
      <h1 className="mt-5 text-2xl font-semibold">Revisão semântica G5 / P3</h1>
      <p className="mt-2 text-sm text-slate-700">
        Acesso administrativo. Cada registro requer uma decisão humana explícita.
        Este painel salva apenas rascunhos: não assina aprovações, não ativa
        contexto e não executa SQL financeira.
      </p>
      <p role="status" aria-live="polite"
         className="mt-4 rounded border border-slate-300 bg-slate-50 p-3 text-sm">
        {notice}
      </p>
      {status?.counts && (
        <section className="mt-4 rounded border p-4" aria-label="Progresso da revisão">
          <h2 className="font-semibold">Progresso do bloco financeiro</h2>
          <p className="mt-2 text-sm">
            Classificações: {status.counts.financial_classified ?? 0}/
            {status.counts.financial_total ?? 0}.
            Vínculos físicos: {status.counts.physical_selected ?? 0}/
            {status.counts.physical_total ?? 0}.
          </p>
          <p className="text-sm">
            Destinos canônicos pendentes: {status.counts.financial_destinations_needed ?? 0}.
            Decisões registradas: {status.counts.session_actions ?? 0}.
          </p>
        </section>
      )}
      {!blocked && status && !status.unsigned_exported && (
        <section className="mt-6 rounded border p-4">
          <h2 className="font-semibold">Examinar uma referência original</h2>
          <button className="mt-3 rounded bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            disabled={pending || next?.index === undefined}
            onClick={() => { if (next?.index !== undefined) void openItem(next.kind, next.index + 1); }}>
            Continuar próxima pendência
          </button>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm">
              Tipo
              <select className="mt-1 block rounded border p-2" value={kind}
                disabled={pending} onChange={(e) => { setKind(e.target.value as Kind); setIndexText("1"); setItem(null); }}>
                <option value="financial">Financeira ({totals.financial})</option>
                <option value="physical">Física ({totals.physical})</option>
                <option value="identity">Identidade e versão (1)</option>
              </select>
            </label>
            <label className="text-sm">
              Referência
              <input className="mt-1 block w-24 rounded border p-2" type="number" min="1" max={totals[kind]}
                value={indexText} disabled={pending}
                onChange={(e) => { setIndexText(e.target.value); setItem(null); }}/>
            </label>
            <button className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50"
              onClick={() => void openItem()} disabled={pending}>Examinar</button>
          </div>
        </section>
      )}
      {status?.unsigned_exported && (
        <p className="mt-4 text-sm font-semibold">
          Rascunho exportado na VPS e congelado — NÃO ASSINADO; aprovação pendente.
        </p>
      )}
      {status && (
        <button className="mt-4 rounded border border-slate-800 px-4 py-2 text-sm disabled:opacity-50"
          onClick={() => void exportUnsigned()} disabled={pending || !canExport}>
          Exportar rascunho completo NÃO ASSINADO
        </button>
      )}
      {item && !blocked && !status?.unsigned_exported && (
        <section className="mt-6 space-y-4 rounded border border-amber-300 p-4">
          <h2 className="font-semibold">Fonte original — somente leitura</h2>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-100 p-3 text-sm">
            {JSON.stringify(item.source, null, 2)}
          </pre>
          {item.mapping_proposal_unapproved && (
            <details open className="rounded border border-slate-300 p-3">
              <summary className="cursor-pointer text-sm font-semibold">
                Proposta técnica derivada da fonte — não homologada
              </summary>
              <p className="mt-2 text-sm text-slate-700">
                Compare as declarações originais, os destinos sugeridos e a cobertura física.
                Compatibilidade de nomes e tipos não comprova equivalência contábil.
                Nenhuma classificação ou vínculo é selecionado automaticamente.
              </p>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-3 text-sm">
                {JSON.stringify(item.mapping_proposal_unapproved, null, 2)}
              </pre>
            </details>
          )}
          {kind === "financial" ? (
            <>
              <label className="block text-sm">
                Classificação revista
                <select className="mt-1 block w-full rounded border p-2" value={classification}
                  onChange={(e) => setClassification(e.target.value)}>
                  <option value="UNRESOLVED">Não resolvido</option>
                  <option value="STRUCTURAL">Estrutura genérica</option>
                  <option value="FORBIDDEN">Conhecimento de negócio no catálogo versionado</option>
                </select>
              </label>
              <label className="block text-sm">
                Destinos no catálogo já aprovado (collection:index, separados por vírgulas)
                <input className="mt-1 block w-full rounded border p-2"
                  value={destinations} onChange={(e) => setDestinations(e.target.value)}
                  disabled={classification !== "FORBIDDEN"}
                  placeholder="Sem destino: permanece pendente"/>
              </label>
            </>
          ) : kind === "identity" ? (
            <>
              <p className="text-sm">
                Tenant e revisor são vinculados à sessão pelo servidor. Preencha a versão
                semântica e a impressão digital do contexto canônico aprovado.
                O preparador técnico deve ter identidade diferente do revisor.
              </p>
              {([
                ["tenant_id", "Tenant do contexto privado"],
                ["semantic_agent_version", "Versão semântica"],
                ["prepared_by", "Identificador de quem preparou o contexto"],
                ["reviewer_id", "Seu identificador de usuário autenticado"],
                ["context_fingerprint", "Fingerprint SHA-256 do contexto canônico"]
              ] as const).map(([field, label]) => (
                <label key={field} className="block text-sm">
                  {label}
                  <input className="mt-1 block w-full rounded border p-2"
                    maxLength={field === "context_fingerprint" ? 64 : 128}
                    readOnly={field === "tenant_id" || field === "reviewer_id"}
                    disabled={pending}
                    value={identity[field]}
                    onChange={(e) => setIdentity((old) => ({
                      ...old, [field]: e.target.value
                    }))}/>
                </label>
              ))}
            </>
          ) : (
            <>
              <p className="text-sm font-semibold">As opções abaixo NÃO são equivalências aprovadas.</p>
              <label className="block text-sm">
                Tabela de destino (seleção humana)
                <select className="mt-1 block w-full rounded border p-2" value={table}
                  onChange={(e) => { setTable(e.target.value); setColumn(""); }}>
                  <option value="">Selecione após conferir a origem</option>
                  {options.map((option) => (
                    <option key={option.qualified_table} value={option.qualified_table}>
                      {option.qualified_table}
                    </option>
                  ))}
                </select>
              </label>
              {item.decision?.source_column && (
                <label className="block text-sm">
                  Coluna de destino
                  <select className="mt-1 block w-full rounded border p-2"
                    value={column} onChange={(e) => setColumn(e.target.value)}>
                    <option value="">Selecione a coluna física</option>
                    {selectedColumns.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name} ({c.type})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="block text-sm">
                Fundamentação contábil da mudança de esquema, tabela ou coluna
                <textarea className="mt-1 block w-full rounded border p-2"
                  value={rationale} onChange={(e) => setRationale(e.target.value)}
                  rows={4} maxLength={4096} placeholder="Preencha quando houver remapeamento"/>
              </label>
            </>
          )}
          <button className="rounded bg-amber-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
            onClick={() => void saveDraft()} disabled={pending}>
            Salvar decisão no rascunho auditável
          </button>
        </section>
      )}
    </main>
  );
}
