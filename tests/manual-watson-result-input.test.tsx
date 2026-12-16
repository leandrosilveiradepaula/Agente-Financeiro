import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";
import { ManualWatsonResultInput } from "@/components/ManualWatsonResultInput";

vi.mock("@/components/SqlEditor", () => ({
  SqlEditor: ({ sql }: { sql: string }) => <div data-testid="sql">{sql}</div>
}));

let container: HTMLDivElement;
let root: Root;

function click(label: string) {
  const button = Array.from(container.querySelectorAll("button"))
    .find((item) => item.textContent?.trim() === label);
  expect(button, `button ${label}`).toBeTruthy();
  expect(button!.disabled).toBe(false);
  act(() => button!.click());
}

function enterJson(value: string) {
  const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="JSON retornado pelo Watson"]')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(async () => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
    let body: unknown;
    switch (String(input)) {
      case "/api/auth/session": body = { authenticated: true, user: { id: "user-1" } }; break;
      case "/api/account/policy": body = { success: true, policy: {
        can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
      } }; break;
      case "/api/history/runs": body = { items: [] }; break;
      default: throw new Error(`Unexpected fetch: ${String(input)}`);
    }
    return Promise.resolve({ ok: true, json: async () => body } as Response);
  }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(<Home />); });
  click("Colar retorno Watson");
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("manual Watson JSON input", () => {
  it("only allows loading nonblank input when SQL generation is not in progress", () => {
    const onLoadResult = vi.fn();
    function ControlledInput({ generationInProgress }: { generationInProgress: boolean }) {
      const [value, setValue] = React.useState("");
      return <ManualWatsonResultInput
        value={value}
        onValueChange={setValue}
        onLoadResult={onLoadResult}
        onClearJson={() => setValue("")}
        generationInProgress={generationInProgress}
      />;
    }
    function render(generationInProgress: boolean) {
      act(() => root.render(<ControlledInput generationInProgress={generationInProgress} />));
    }
    function loadButton() {
      return Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Carregar Resultado")!;
    }
    function expectDisabled() {
      expect(loadButton().disabled).toBe(true);
      act(() => loadButton().click());
    }

    render(false);
    expectDisabled();
    enterJson("  \n\t\u00a0 ");
    expectDisabled();
    expect(onLoadResult).not.toHaveBeenCalled();

    enterJson('  {"rows":[]}  ');
    expect(loadButton().disabled).toBe(false);
    click("Carregar Resultado");
    expect(onLoadResult).toHaveBeenCalledTimes(1);

    render(true);
    expectDisabled();
    expect(onLoadResult).toHaveBeenCalledTimes(1);
    render(false);
    expect(loadButton().disabled).toBe(false);
    click("Carregar Resultado");
    expect(onLoadResult).toHaveBeenCalledTimes(2);

    vi.spyOn(window, "confirm").mockReturnValue(true);
    click("Limpar JSON");
    expectDisabled();
    expect(onLoadResult).toHaveBeenCalledTimes(2);
  });

  it("confirms before clearing nonempty JSON and calls the clear callback once", () => {
    const onClearJson = vi.fn();
    function ControlledInput() {
      const [value, setValue] = React.useState('{"rows":[]}');
      return <ManualWatsonResultInput value={value} onValueChange={setValue}
        onLoadResult={() => {}} onClearJson={() => { onClearJson(); setValue(""); }} />;
    }
    act(() => root.render(<ControlledInput />));
    const confirm = vi.spyOn(window, "confirm").mockImplementation(() => {
      expect(onClearJson).not.toHaveBeenCalled();
      expect(container.querySelector("textarea")!.value).toBe('{"rows":[]}');
      return true;
    });

    click("Limpar JSON");
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onClearJson).toHaveBeenCalledTimes(1);
    expect(container.querySelector("textarea")!.value).toBe("");
  });

  it.each(['{"rows":[]}', '  \n\t'])(
    "preserves nonempty input when clearing is cancelled: %j", (value) => {
      const onClearJson = vi.fn();
      function ControlledInput() {
        const [input, setInput] = React.useState(value);
        return <ManualWatsonResultInput value={input} onValueChange={setInput}
          onLoadResult={() => {}} onClearJson={() => { onClearJson(); setInput(""); }} />;
      }
      act(() => root.render(<ControlledInput />));
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);

      click("Limpar JSON");
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(onClearJson).not.toHaveBeenCalled();
      expect(container.querySelector("textarea")!.value).toBe(value);
    });

  it("clears empty input without a confirmation", () => {
    const onClearJson = vi.fn();
    act(() => root.render(<ManualWatsonResultInput value="" onValueChange={() => {}}
      onLoadResult={() => {}} onClearJson={onClearJson} />));
    const confirm = vi.spyOn(window, "confirm");

    click("Limpar JSON");
    expect(confirm).not.toHaveBeenCalled();
    expect(onClearJson).toHaveBeenCalledTimes(1);
  });

  it("loads a leading BOM exactly like the same JSON without it, preserving BOMs in data", () => {
    const json = JSON.stringify({
      query_id: "bom-query", columns: ["marca", "valor"],
      data: [{ marca: "Alfa\uFEFFBeta", valor: 42 }], row_count: 1
    });
    enterJson(json);
    click("Carregar Resultado");
    const plainTable = container.querySelector("table")?.textContent;
    expect(plainTable).toContain("Alfa\uFEFFBeta");
    expect(plainTable).toContain("42");
    expect(container.textContent).toContain("bom-query");

    enterJson(`\uFEFF${json}`);
    click("Carregar Resultado");
    expect(container.querySelector("table")?.textContent).toBe(plainTable);
    expect(container.textContent).toContain("bom-query");
    expect(container.textContent).toContain("Resultado carregado com sucesso.");
    expect(container.textContent).not.toContain("JSON inválido");
  });

  it.each([
    '\uFEFF{"rows":[{"marca":"PARCIAL"}]} trailing',
    '\uFEFF{"rows":[{"marca":"PARCIAL"}',
    '{"rows":\uFEFF[{"marca":"PARCIAL"}]}'
  ])("rejects malformed input without displaying partial rows: %j", (malformed) => {
    enterJson('{"rows":[{"marca":"ANTERIOR"}]}');
    click("Carregar Resultado");
    expect(container.querySelector("table")?.textContent).toContain("ANTERIOR");

    enterJson(malformed);
    expect(container.querySelector("table")?.textContent).toContain("ANTERIOR");
    click("Carregar Resultado");
    expect(container.textContent).toContain("JSON inválido. Verifique o conteúdo colado.");
    expect(container.querySelector("table")?.textContent ?? "").not.toContain("PARCIAL");
    expect(container.textContent).not.toContain("Resultado carregado com sucesso.");
  });
});
