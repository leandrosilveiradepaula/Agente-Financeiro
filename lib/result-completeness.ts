type ResultCompleteness = {
  loadedRows: number;
  rowCount: number;
  truncated?: boolean;
};

// A reported total can exceed the rows returned even without a truncation flag.
export function resultCompletenessWarning({ loadedRows, rowCount, truncated }: ResultCompleteness): string | null {
  if (Number.isSafeInteger(rowCount) && rowCount > loadedRows) {
    return `Resultado parcial: ${loadedRows} de ${rowCount} linhas informadas foram carregadas. A tabela e o resumo executivo consideram apenas as linhas carregadas.`;
  }

  if (truncated === true) {
    return `O retorno foi sinalizado como truncado. Total de linhas carregadas: ${loadedRows}. A tabela e o resumo executivo consideram apenas essas linhas.`;
  }

  return null;
}
