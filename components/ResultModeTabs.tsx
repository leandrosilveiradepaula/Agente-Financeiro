import { useRef, type KeyboardEvent } from "react";
import { ClipboardPaste, Database } from "lucide-react";

export type ResultMode = "auto" | "manual";

type ResultModeTabsProps = {
  mode: ResultMode;
  disabledModes?: ResultMode[];
  onModeChange: (mode: ResultMode) => void;
};

const modes = [
  { id: "auto", label: "Executar no Watson", icon: Database },
  { id: "manual", label: "Colar retorno Watson", icon: ClipboardPaste }
] as const;

export function ResultModeTabs({ mode, disabledModes = [], onModeChange }: ResultModeTabsProps) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabledModes = modes.filter((item) => !disabledModes.includes(item.id));
  const tabStop = enabledModes.find((item) => item.id === mode) ?? enabledModes[0];

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentMode: ResultMode) {
    const currentIndex = enabledModes.findIndex((item) => item.id === currentMode);
    if (currentIndex < 0) return;

    let nextIndex: number;
    switch (event.key) {
      case "ArrowRight":
        nextIndex = (currentIndex + 1) % enabledModes.length;
        break;
      case "ArrowLeft":
        nextIndex = (currentIndex - 1 + enabledModes.length) % enabledModes.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = enabledModes.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    const nextMode = enabledModes[nextIndex].id;
    if (nextMode !== mode) onModeChange(nextMode);
    tabRefs.current[modes.findIndex((item) => item.id === nextMode)]?.focus();
  }

  return (
    <div role="tablist" aria-label="Modo de resultado" className="inline-grid grid-cols-2 rounded-md border border-slate-200 bg-slate-100 p-1">
      {modes.map((item, index) => {
        const Icon = item.icon;
        const isActive = mode === item.id;
        const isDisabled = disabledModes.includes(item.id);

        return (
          <button
            key={item.id}
            ref={(element) => { tabRefs.current[index] = element; }}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={tabStop?.id === item.id ? 0 : -1}
            disabled={isDisabled}
            onKeyDown={(event) => handleKeyDown(event, item.id)}
            onClick={() => {
              if (!isDisabled) onModeChange(item.id);
            }}
            className={`inline-flex h-10 items-center justify-center gap-2 rounded px-3 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lake disabled:cursor-not-allowed disabled:text-slate-400 ${
              isActive
                ? "bg-white text-ink shadow-sm"
                : "text-steel hover:bg-white/70 hover:text-ink"
            } ${isDisabled ? "hover:bg-transparent hover:text-slate-400" : ""}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
