import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResultTable } from "@/components/ResultTable";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root?.render(element);
  });

  return container;
}

beforeEach(() => {
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:csv");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
  }

  container?.remove();
  root = null;
  container = null;
  vi.restoreAllMocks();
});

describe("ResultTable", () => {
  it.each(["1.234,56", "1234.56", "Sim", "true"])(
    "finds the matching row when filtering by %s",
    (filter) => {
      const view = render(
        <ResultTable
          columns={["entidade", "realizado_rs", "ativo"]}
          data={[
            { entidade: "Alfa", realizado_rs: 1234.56, ativo: true },
            { entidade: "Beta", realizado_rs: 2000, ativo: false }
          ]}
        />
      );
      const input = view.querySelector("input")!;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;

      act(() => {
        setValue.call(input, filter);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });

      expect(view.textContent).toContain("1 de 2 linhas");
      expect(view.querySelector("tbody")?.textContent).toContain("Alfa");
      expect(view.querySelector("tbody")?.textContent).not.toContain("Beta");
    }
  );

  it("renders all result rows and exports the complete dataset to CSV", async () => {
    const view = render(
      <ResultTable
        columns={["entidade", "ranking_geral"]}
        data={[
          { entidade: "A", ranking_geral: 1 },
          { entidade: "B", ranking_geral: 2 },
          { entidade: "C", ranking_geral: 3 }
        ]}
      />
    );

    expect(view.textContent).toContain("3 de 3 linhas");
    expect(view.textContent).toContain("A");
    expect(view.textContent).toContain("B");
    expect(view.textContent).toContain("C");

    const input = view.querySelector("input");
    expect(input).toBeTruthy();

    act(() => {
      input!.value = "A";
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const exportButton = Array.from(view.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Exportar CSV")
    );
    expect(exportButton).toBeTruthy();

    act(() => {
      exportButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    const csv = await blob.text();

    expect(csv).toContain("entidade;ranking_geral");
    expect(csv).toContain("A;1");
    expect(csv).toContain("B;2");
    expect(csv).toContain("C;3");
  });
});

describe("interactive result analysis", () => {
  function click(button: HTMLButtonElement) {
    act(() => {
      button.click();
    });
  }

  function buttonNamed(view: HTMLElement, name: string) {
    return Array.from(view.querySelectorAll("button")).find(
      (button) => button.getAttribute("aria-label") === name || button.textContent?.trim() === name
    )!;
  }

  function setFilter(view: HTMLElement, value: string) {
    const input = view.querySelector("input")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function rowNames(view: HTMLElement) {
    return Array.from(view.querySelectorAll("tbody tr"), (row) => row.querySelector("td")?.textContent);
  }

  it("filters, sorts numbers stably with nulls last, exports visible rows and restores input order", async () => {
    const view = render(
      <ResultTable
        columns={["nome", "valor_rs", "nota"]}
        data={[
          { nome: "grupo B", valor_rs: 10, nota: "=1+1" },
          { nome: "grupo A", valor_rs: -2, nota: " normal" },
          { nome: "outro", valor_rs: 0, nota: "ignorado" },
          { nome: "grupo C", valor_rs: -2, nota: " +SUM(1;2)" },
          { nome: "grupo D", valor_rs: null, nota: "\t@cmd" }
        ]}
      />
    );
    setFilter(view, "grupo");
    const sort = buttonNamed(view, "Ordenar por valor_rs");
    const header = sort.closest("th")!;
    click(sort);
    expect(header.getAttribute("aria-sort")).toBe("ascending");
    expect(rowNames(view)).toEqual(["grupo A", "grupo C", "grupo B", "grupo D"]);
    click(sort);
    expect(header.getAttribute("aria-sort")).toBe("descending");
    expect(rowNames(view)).toEqual(["grupo B", "grupo A", "grupo C", "grupo D"]);
    expect(view.textContent).toContain("Ordenado por valor_rs: decrescente.");

    click(buttonNamed(view, "Exportar linhas visíveis (CSV)"));
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    const csv = await blob.text();
    expect(csv).toBe("nome;valor_rs;nota\ngrupo B;10;'=1+1\ngrupo A;-2; normal\ngrupo C;-2;\"' +SUM(1;2)\"\ngrupo D;;'\t@cmd");
    expect(csv).not.toContain("outro");

    click(buttonNamed(view, "Restaurar ordem original"));
    expect(header.hasAttribute("aria-sort")).toBe(false);
    expect(rowNames(view)).toEqual(["grupo B", "grupo A", "grupo C", "grupo D"]);
    expect(view.textContent).toContain("Ordem original.");
    setFilter(view, "sem correspondência");
    expect(view.textContent).toContain("Nenhuma linha encontrada para o filtro aplicado.");
    expect(buttonNamed(view, "Exportar linhas visíveis (CSV)").disabled).toBe(true);
    expect(buttonNamed(view, "Exportar CSV").disabled).toBe(false);
  });

  it("sorts text lexically without coercing numeric-looking strings", () => {
    const view = render(
      <ResultTable
        columns={["nome", "codigo"]}
        data={[
          { nome: "dois", codigo: "2" },
          { nome: "dez", codigo: "10" },
          { nome: "nulo", codigo: null },
          { nome: "igual", codigo: "10" }
        ]}
      />
    );
    const sort = buttonNamed(view, "Ordenar por codigo");
    click(sort);
    expect(rowNames(view)).toEqual(["dez", "igual", "dois", "nulo"]);
    click(sort);
    expect(rowNames(view)).toEqual(["dois", "dez", "igual", "nulo"]);
    click(buttonNamed(view, "Restaurar ordem original"));
    expect(rowNames(view)).toEqual(["dois", "dez", "nulo", "igual"]);
  });

  it("protects dangerous headers and text while preserving numeric values in visible CSV", async () => {
    const view = render(
      <ResultTable
        columns={["=cabecalho", "texto", "numero"]}
        data={[
          { "=cabecalho": "-formula", texto: "linha\ncom aspas \" e ;", numero: -12.5 },
          { "=cabecalho": "\rtexto", texto: "@cmd", numero: 3 }
        ]}
      />
    );
    click(buttonNamed(view, "Exportar linhas visíveis (CSV)"));
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(await blob.text()).toBe("'=cabecalho;texto;numero\n'-formula;\"linha\ncom aspas \"\" e ;\";-12.5\n\"'\rtexto\";'@cmd;3");
  });
});
