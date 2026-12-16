const PRESENTATION_COLUMN_PRIORITY = [
  "tipo_ranking",
  "tipo_variacao",
  "tipo_impacto",
  "grupo_dre",
  "subgrupo",
  "conta_contabil",
  "nk_conta_contabil",
  "marca",
  "centro_custo",
  "setor",
  "realizado_rs",
  "orcado_rs",
  "variancia_rs",
  "variancia_perc",
  "realizado_anterior_rs",
  "variancia_vs_anterior_rs",
  "variancia_vs_anterior_perc",
  "ranking_geral",
  "ranking_maiores",
  "ranking_menores"
];

function normalizeColumnName(column: string) {
  return column.trim().toLowerCase();
}

export function prioritizePresentationColumns(columns: string[], maxColumns: number) {
  const limit = Math.max(0, Math.trunc(maxColumns));
  if (limit === 0) return [];

  // Distinct result fields can differ only in case or surrounding whitespace.
  // Keep every matching field in input order within its priority group rather
  // than allowing a normalized-name map to overwrite earlier fields.
  const priorityNames = new Set(PRESENTATION_COLUMN_PRIORITY);
  const prioritized = PRESENTATION_COLUMN_PRIORITY.flatMap((name) =>
    columns.filter((column) => normalizeColumnName(column) === name)
  );
  const remaining = columns.filter((column) => !priorityNames.has(normalizeColumnName(column)));

  return [...prioritized, ...remaining].slice(0, limit);
}
