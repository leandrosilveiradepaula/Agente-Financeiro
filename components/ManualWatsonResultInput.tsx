import { Eraser, Upload } from "lucide-react";

type ManualWatsonResultInputProps = {
  value: string;
  onValueChange: (value: string) => void;
  onLoadResult: () => void;
  onClearJson: () => void;
  generationInProgress?: boolean;
};

export function ManualWatsonResultInput({
  value,
  onValueChange,
  onLoadResult,
  onClearJson,
  generationInProgress = false
}: ManualWatsonResultInputProps) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
      <textarea
        aria-label="JSON retornado pelo Watson"
        value={value}
        onChange={(event) => {
          const input = event.target.value;
          // JSON.parse rejects a leading BOM; leave all other characters untouched.
          onValueChange(input.startsWith("\uFEFF") ? input.slice(1) : input);
        }}
        placeholder="Cole aqui o JSON retornado pelo Watson..."
        className="min-h-52 w-full resize-y rounded-md border border-slate-300 bg-white p-3 font-mono text-sm leading-6 text-ink placeholder:font-sans placeholder:text-slate-400"
      />
      {generationInProgress ? (
        <p className="mt-2 text-sm text-steel" role="status">
          Aguarde a geração da SQL terminar antes de carregar o resultado manual.
        </p>
      ) : null}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
        <button
          type="button"
          onClick={() => {
            if (value.length > 0 && !window.confirm("Deseja apagar o JSON colado?")) return;
            onClearJson();
          }}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-sm font-semibold text-ink shadow-sm transition hover:border-blue-300 hover:bg-blue-50"
        >
          <Eraser className="h-4 w-4" aria-hidden="true" />
          Limpar JSON
        </button>
        <button
          type="button"
          onClick={onLoadResult}
          disabled={generationInProgress || !value.trim()}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-lake px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          Carregar Resultado
        </button>
      </div>
    </div>
  );
}
