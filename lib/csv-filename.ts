export function csvFilename(date: Date, visibleOnly: boolean): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const prefix = visibleOnly ? "resultado-watson-visivel" : "resultado-watson";

  return `${prefix}-${date.getFullYear()}-${month}-${day}.csv`;
}
