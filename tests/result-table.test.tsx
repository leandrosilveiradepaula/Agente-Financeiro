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
  it("formats and sorts padded currency column names while preserving the original CSV fields", async () => {
    const column = " variancia_perc_RS ";
    const rows = [{ [column]: 0.5 }, { [column]: "R$ 2,00" }, { [column]: "R$ 10,00" }];
    const view = render(<ResultTable columns={[column]} data={rows} />);
    expect(view.querySelector("tbody tr td")?.textContent).toContain("R$");
    expect(view.querySelector("tbody tr td")?.textContent).not.toContain("%");

    const sortButton = view.querySelector<HTMLButtonElement>("th button")!;
    act(() => sortButton.click());
    expect(Array.from(view.querySelectorAll("tbody tr"), (row) => row.textContent)).toEqual([
      expect.stringContaining("0,50"), "R$ 2,00", "R$ 10,00"
    ]);
    const exportButton = Array.from(view.querySelectorAll("button")).find((item) => item.textContent?.trim() === "Exportar CSV")!;
    act(() => exportButton.click());
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(await blob.text()).toBe(`${column}\n0.5\n"R$ 2,00"\n"R$ 10,00"`);
  });

  it.each([
    [0, "Total retornado: 0 linhas"],
    [1, "Total retornado: 1 linha"],
    [3, "Total retornado: 3 linhas"]
  ])("shows the total for %i returned rows above the table", (count, expected) => {
    const data = Array.from({ length: count }, (_, index) => ({ nome: `Item ${index}` }));
    const view = render(<ResultTable columns={["nome"]} data={data} />);
    const counter = Array.from(view.querySelectorAll("span")).find((span) => span.textContent?.trim() === expected);
    const table = view.querySelector("table")!;

    expect(counter).toBeDefined();
    expect(counter!.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(table.querySelectorAll("thead th")).toHaveLength(1);
    expect(table.querySelectorAll("tbody tr")).toHaveLength(count || 1);
    if (count === 0) expect(table.textContent).toContain("A execucao retornou colunas, mas nenhuma linha.");
  });

  it("treats inherited property names as missing in sparse rows across display, filter, sorting and CSV", async () => {
    const columns = ["nome", "constructor", "toString", "__proto__"];
    const data = JSON.parse('[{"nome":"Ausente"},{"nome":"Presente","constructor":"Z","toString":"texto","__proto__":42}]');
    const view = render(<ResultTable columns={columns} data={data} />);
    const rowTexts = () => Array.from(view.querySelectorAll("tbody tr"), (row) =>
      Array.from(row.querySelectorAll("td"), (cell) => cell.textContent)
    );
    expect(rowTexts()).toEqual([
      ["Ausente", "-", "-", "-"],
      ["Presente", "Z", "texto", "42"]
    ]);

    const findButton = (label: string) => Array.from(view.querySelectorAll("button")).find(
      (item) => item.getAttribute("aria-label") === label || item.textContent?.trim() === label
    )!;
    act(() => findButton("Ordenar por constructor").click());
    expect(rowTexts().map((row) => row[0])).toEqual(["Presente", "Ausente"]);

    const input = view.querySelector<HTMLInputElement>('input[aria-label="Filtrar resultados"]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(input, "native code");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(view.textContent).toContain("0 de 2 linhas");
    act(() => {
      setValue.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    act(() => findButton("Exportar CSV").click());
    act(() => findButton("Exportar linhas visíveis (CSV)").click());
    const blobs = vi.mocked(URL.createObjectURL).mock.calls.map(([blob]) => blob as Blob);
    expect(await blobs[0].text()).toBe("nome;constructor;toString;__proto__\nAusente;;;\nPresente;Z;texto;42");
    expect(await blobs[1].text()).toBe("nome;constructor;toString;__proto__\nPresente;Z;texto;42\nAusente;;;");
  });

  it("uses the local calendar date in both CSV filenames at a UTC date boundary", () => {
    const view = render(<ResultTable columns={["nome"]} data={[{ nome: "A" }]} />);
    vi.spyOn(Date.prototype, "getFullYear").mockReturnValue(2024);
    vi.spyOn(Date.prototype, "getMonth").mockReturnValue(11);
    vi.spyOn(Date.prototype, "getDate").mockReturnValue(31);
    vi.spyOn(Date.prototype, "toISOString").mockReturnValue("2025-01-01T01:30:00.000Z");

    const filenames: string[] = [];
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (this: HTMLAnchorElement) {
      filenames.push(this.download);
    });
    for (const label of ["Exportar CSV", "Exportar linhas visíveis (CSV)"]) {
      const button = Array.from(view.querySelectorAll("button")).find((item) => item.textContent?.trim() === label)!;
      act(() => button.click());
    }

    expect(filenames).toEqual([
      "resultado-watson-2024-12-31.csv",
      "resultado-watson-visivel-2024-12-31.csv"
    ]);
  });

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

  it.each(["Exportar CSV", "Exportar linhas visíveis (CSV)"])(
    "cleans up a failed %s download and allows retrying",
    (label) => {
      const view = render(<ResultTable columns={["nome"]} data={[{ nome: "A" }]} />);
      const button = Array.from(view.querySelectorAll("button")).find(
        (item) => item.textContent?.trim() === label
      )!;
      vi.mocked(HTMLAnchorElement.prototype.click).mockImplementationOnce(() => {
        throw new Error("Download indisponível");
      });

      act(() => button.click());

      expect(view.textContent).toContain("Não foi possível exportar o CSV.");
      expect(document.querySelector('a[href="blob:csv"]')).toBeNull();
      expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:csv");

      act(() => button.click());

      expect(view.textContent).not.toContain("Não foi possível exportar o CSV.");
      expect(document.querySelector('a[href="blob:csv"]')).toBeNull();
      expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    }
  );

  it("does not round fractional ranking values into valid positions", () => {
    const view = render(
      <ResultTable
        columns={["ranking_geral"]}
        data={[
          { ranking_geral: 0.6 },
          { ranking_geral: 1.234 },
          { ranking_geral: 1 },
          { ranking_geral: "0,60" }
        ]}
      />
    );

    const cells = Array.from(view.querySelectorAll("tbody td"));
    expect(cells.map((cell) => cell.textContent)).toEqual(["0.6", "1.234", "1", "0,60"]);
    expect(cells[0].querySelector("span")?.className).not.toContain("bg-emerald-50");
    expect(cells[2].querySelector("span")?.className).toContain("bg-emerald-50");
  });

  it("highlights only valid first-place rankings without coercing other values", () => {
    const view = render(
      <ResultTable
        columns={["ranking_geral"]}
        data={[
          { ranking_geral: 1 },
          { ranking_geral: "1" },
          { ranking_geral: "1,0" },
          { ranking_geral: "1.000" },
          { ranking_geral: true },
          { ranking_geral: "0x1" },
          { ranking_geral: "1%" },
          { ranking_geral: "R$ 1" }
        ]}
      />
    );

    const cells = Array.from(view.querySelectorAll("tbody td"));
    expect(cells.map((cell) => cell.querySelector("span")?.className.includes("bg-emerald-50")))
      .toEqual([true, true, true, false, false, false, false, false]);
  });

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

  it("keeps empty displayed cells together at the end when sorting and exporting", async () => {
    const view = render(<ResultTable columns={["nome", "valor_rs"]} data={[
      { nome: "vazio", valor_rs: "" },
      { nome: "dez", valor_rs: 10 },
      { nome: "nulo", valor_rs: null },
      { nome: "zero", valor_rs: 0 },
      { nome: "ausente" }
    ]} />);
    const sort = buttonNamed(view, "Ordenar por valor_rs");
    click(sort);
    expect(rowNames(view)).toEqual(["zero", "dez", "vazio", "nulo", "ausente"]);
    click(sort);
    expect(rowNames(view)).toEqual(["dez", "zero", "vazio", "nulo", "ausente"]);
    click(buttonNamed(view, "Exportar linhas visíveis (CSV)"));
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(await blob.text()).toBe("nome;valor_rs\ndez;10\nzero;0\nvazio;\nnulo;\nausente;");
  });

  it("displays and sorts percurso values as numbers rather than percentages", () => {
    const view = render(<ResultTable columns={["nome", "margem_percurso"]} data={[
      { nome: "Fração", margem_percurso: 0.5 },
      { nome: "Inteiro", margem_percurso: 2 }
    ]} />);

    expect(view.querySelector("tbody tr")?.textContent).toContain("0,5");
    expect(view.querySelector("tbody tr")?.textContent).not.toContain("50,00%");
    click(buttonNamed(view, "Ordenar por margem_percurso"));
    expect(rowNames(view)).toEqual(["Fração", "Inteiro"]);
  });

  it.each(["variacao_perc", "margem%"])(
    "sorts %s in displayed percentage units while preserving raw CSV values",
    async (column) => {
      const data = [
        { nome: "noventa", [column]: 0.9 },
        { nome: "dois", [column]: 2 },
        { nome: "menos cinquenta", [column]: -0.5 },
        { nome: "vinte e nove", [column]: 29 },
        { nome: "razao equivalente", [column]: 0.29 },
        { nome: "ausente", [column]: null }
      ];
      const view = render(<ResultTable columns={["nome", column]} data={data} />);
      const sort = buttonNamed(view, `Ordenar por ${column}`);

      click(sort);
      expect(rowNames(view)).toEqual(["menos cinquenta", "dois", "vinte e nove", "razao equivalente", "noventa", "ausente"]);
      click(sort);
      expect(rowNames(view)).toEqual(["noventa", "vinte e nove", "razao equivalente", "dois", "menos cinquenta", "ausente"]);
      click(buttonNamed(view, "Exportar linhas visíveis (CSV)"));
      const csv = await (vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).text();
      expect(csv.split("\n")).toEqual([
        `nome;${column}`,
        "noventa;0.9",
        "vinte e nove;29",
        "razao equivalente;0.29",
        "dois;2",
        "menos cinquenta;-0.5",
        "ausente;"
      ]);
    }
  );

  it("sorts explicit percentages alongside numeric fractions in displayed units", async () => {
    const column = "variacao_perc";
    const view = render(<ResultTable columns={["nome", column]} data={[
      { nome: "noventa", [column]: 0.9 },
      { nome: "dois texto", [column]: "2%" },
      { nome: "menos meio", [column]: "(0,50%)" },
      { nome: "dois número", [column]: 2 },
      { nome: "inválido", [column]: "não informado" },
      { nome: "ausente", [column]: null }
    ]} />);
    const sort = buttonNamed(view, `Ordenar por ${column}`);
    click(sort);
    expect(rowNames(view)).toEqual(["menos meio", "dois texto", "dois número", "noventa", "inválido", "ausente"]);
    click(sort);
    expect(rowNames(view)).toEqual(["inválido", "noventa", "dois texto", "dois número", "menos meio", "ausente"]);
    click(buttonNamed(view, "Exportar linhas visíveis (CSV)"));
    const csv = await (vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).text();
    expect(csv).toBe("nome;variacao_perc\ninválido;não informado\nnoventa;0.9\ndois texto;2%\ndois número;2\nmenos meio;\"(0,50%)\"\nausente;");
  });

  it("sorts textual ranking positions with numeric ranks and exports their original values", async () => {
    const view = render(
      <ResultTable
        columns={["nome", "ranking_geral"]}
        data={[
          { nome: "dez", ranking_geral: "10" },
          { nome: "dois texto", ranking_geral: "2" },
          { nome: "dois número", ranking_geral: 2 },
          { nome: "primeiro", ranking_geral: "1,0" },
          { nome: "ausente", ranking_geral: null }
        ]}
      />
    );

    click(buttonNamed(view, "Ordenar por ranking_geral"));
    expect(rowNames(view)).toEqual(["primeiro", "dois texto", "dois número", "dez", "ausente"]);
    click(buttonNamed(view, "Exportar linhas visíveis (CSV)"));
    const csv = await (vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).text();
    expect(csv).toBe('nome;ranking_geral\nprimeiro;"1,0"\ndois texto;2\ndois número;2\ndez;10\nausente;');
    click(buttonNamed(view, "Ordenar por ranking_geral"));
    expect(rowNames(view)).toEqual(["dez", "dois texto", "dois número", "primeiro", "ausente"]);
  });

  it("sorts formatted currency with numeric amounts and exports the original values", async () => {
    const column = "valor_rs";
    const data = [
      { nome: "dez", [column]: "R$ 10,00" },
      { nome: "dois texto", [column]: "R$ 2,00" },
      { nome: "negativo", [column]: "(R$ 3,00)" },
      { nome: "dois número", [column]: 2 },
      { nome: "ausente", [column]: null }
    ];
    const view = render(<ResultTable columns={["nome", column]} data={data} />);
    const sort = buttonNamed(view, `Ordenar por ${column}`);
    click(sort);
    expect(rowNames(view)).toEqual(["negativo", "dois texto", "dois número", "dez", "ausente"]);
    click(sort);
    expect(rowNames(view)).toEqual(["dez", "dois texto", "dois número", "negativo", "ausente"]);
    click(buttonNamed(view, "Exportar linhas visíveis (CSV)"));
    const csv = await (vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).text();
    expect(csv).toBe('nome;valor_rs\ndez;"R$ 10,00"\ndois texto;"R$ 2,00"\ndois número;2\nnegativo;"(R$ 3,00)"\nausente;');
    click(buttonNamed(view, "Exportar CSV"));
    const original = await (vi.mocked(URL.createObjectURL).mock.calls[1][0] as Blob).text();
    expect(original).toBe('nome;valor_rs\ndez;"R$ 10,00"\ndois texto;"R$ 2,00"\nnegativo;"(R$ 3,00)"\ndois número;2\nausente;');
  });

  it("displays and sorts percentage rankings as positions, without changing exports", async () => {
    const column = "ranking_por_perc_rol";
    const view = render(<ResultTable columns={["nome", column]} data={[
      { nome: "segundo", [column]: 2 },
      { nome: "primeiro", [column]: 1 }
    ]} />);

    expect(Array.from(view.querySelectorAll("tbody tr"), (row) => row.lastElementChild?.textContent))
      .toEqual(["2", "1"]);
    click(buttonNamed(view, `Ordenar por ${column}`));
    expect(rowNames(view)).toEqual(["primeiro", "segundo"]);
    click(buttonNamed(view, `Ordenar por ${column}`));
    expect(rowNames(view)).toEqual(["segundo", "primeiro"]);
    click(buttonNamed(view, "Exportar linhas visíveis (CSV)"));
    const csv = await (vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).text();
    expect(csv).toBe(`nome;${column}\nsegundo;2\nprimeiro;1`);
  });

  it.each(["rank_perc_rol", "posição_por_perc_rol", "classificação_valor_rs"])(
    "displays, highlights and sorts %s as positions",
    (column) => {
      const view = render(<ResultTable columns={["nome", column]} data={[
        { nome: "segundo", [column]: 2 },
        { nome: "primeiro", [column]: 1 }
      ]} />);
      const cells = Array.from(view.querySelectorAll("tbody tr"), (row) => row.lastElementChild!);
      expect(cells.map((cell) => cell.textContent)).toEqual(["2", "1"]);
      expect(cells.map((cell) => cell.querySelector("span")?.className.includes("bg-emerald-50")))
        .toEqual([false, true]);
      click(buttonNamed(view, `Ordenar por ${column}`));
      expect(rowNames(view)).toEqual(["primeiro", "segundo"]);
      click(buttonNamed(view, `Ordenar por ${column}`));
      expect(rowNames(view)).toEqual(["segundo", "primeiro"]);
    }
  );

  it("keeps ordinary and currency columns in raw numeric order", () => {
    const view = render(
      <ResultTable columns={["nome", "valor", "perc_rs"]} data={[
        { nome: "fracao", valor: 0.9, perc_rs: 0.9 },
        { nome: "inteiro", valor: 2, perc_rs: 2 }
      ]} />
    );
    click(buttonNamed(view, "Ordenar por valor"));
    expect(rowNames(view)).toEqual(["fracao", "inteiro"]);
    click(buttonNamed(view, "Ordenar por perc_rs"));
    expect(rowNames(view)).toEqual(["fracao", "inteiro"]);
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

  it("sorts Portuguese text alphabetically in both directions, keeping ties stable and nulls last", () => {
    const view = render(
      <ResultTable
        columns={["nome", "id"]}
        data={[
          { nome: "Zulu", id: "z" },
          { nome: "Ágata", id: "a1" },
          { nome: "ana", id: "ana" },
          { nome: "Bruna", id: "b" },
          { nome: "Ágata", id: "a2" },
          { nome: null, id: "nulo" }
        ]}
      />
    );
    const ids = () => Array.from(view.querySelectorAll<HTMLTableRowElement>("tbody tr"), (row) => row.cells[1].textContent);
    const sort = buttonNamed(view, "Ordenar por nome");

    click(sort);
    expect(ids()).toEqual(["a1", "a2", "ana", "b", "z", "nulo"]);
    click(sort);
    expect(ids()).toEqual(["z", "b", "ana", "a1", "a2", "nulo"]);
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

describe("pagination and column selection", () => {
  function button(view: HTMLElement, name: string) {
    return Array.from(view.querySelectorAll("button")).find(
      (item) => item.getAttribute("aria-label") === name || item.textContent?.trim() === name
    )!;
  }

  function click(element: HTMLElement) {
    act(() => element.click());
  }

  function filter(view: HTMLElement, value: string) {
    const input = view.querySelector<HTMLInputElement>('input[aria-label="Filtrar resultados"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function pageSize(view: HTMLElement, value: string) {
    const select = view.querySelector("select")!;
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  it("clears a filter with no matches, restoring loaded rows and preserving full CSV exports", async () => {
    const rows = [{ nome: "Alfa", valor: 10 }, { nome: "Beta", valor: 20 }];
    const view = render(<ResultTable columns={["nome", "valor"]} data={rows} />);
    const input = view.querySelector<HTMLInputElement>('input[aria-label="Filtrar resultados"]')!;
    const clearButton = () => Array.from(view.querySelectorAll("button")).find(
      (item) => item.textContent?.trim() === "Limpar filtro"
    );
    const csv = "nome;valor\nAlfa;10\nBeta;20";

    expect(clearButton()).toBeUndefined();
    filter(view, "inexistente");
    expect(clearButton()).toBeDefined();
    expect(view.querySelector("tbody")?.textContent).toContain("Nenhuma linha encontrada para o filtro aplicado.");
    expect(view.textContent).toContain("0 de 2 linhas");
    expect(button(view, "Exportar linhas visíveis (CSV)").disabled).toBe(true);
    click(button(view, "Exportar CSV"));
    expect(await (vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).text()).toBe(csv);

    click(clearButton()!);
    expect(input.value).toBe("");
    expect(clearButton()).toBeUndefined();
    expect(view.textContent).toContain("2 de 2 linhas");
    expect(Array.from(view.querySelectorAll("tbody tr"), (row) => row.querySelector("td")?.textContent)).toEqual(["Alfa", "Beta"]);
    expect(button(view, "Exportar linhas visíveis (CSV)").disabled).toBe(false);
    click(button(view, "Exportar CSV"));
    expect(await (vi.mocked(URL.createObjectURL).mock.calls[1][0] as Blob).text()).toBe(csv);
    expect(rows).toEqual([{ nome: "Alfa", valor: 10 }, { nome: "Beta", valor: 20 }]);
  });

  it("clears a matching filter from a later page without changing sorting", () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({ nome: `Item ${String(index).padStart(2, "0")}` }));
    const view = render(<ResultTable columns={["nome"]} data={rows} />);
    pageSize(view, "10");
    click(button(view, "Ordenar por nome"));
    click(button(view, "Ordenar por nome"));
    filter(view, "Item");
    click(button(view, "Próxima página"));
    expect(view.textContent).toContain("Página 2 de 2");
    click(button(view, "Limpar filtro"));
    expect(view.textContent).toContain("Página 1 de 2; linhas 1–10 de 12 filtradas");
    expect(view.querySelector("tbody tr td")?.textContent).toBe("Item 11");
    expect(view.textContent).toContain("Ordenado por nome: decrescente.");
  });

  it("allows clearing whitespace and preserves the empty loaded-result message", () => {
    const view = render(<ResultTable columns={["nome"]} data={[]} />);
    filter(view, "  ");
    expect(view.textContent).toContain("A execucao retornou colunas, mas nenhuma linha.");
    click(button(view, "Limpar filtro"));
    expect(view.querySelector<HTMLInputElement>('input[aria-label="Filtrar resultados"]')!.value).toBe("");
    expect(view.textContent).toContain("A execucao retornou colunas, mas nenhuma linha.");
  });

  it("keeps the returned total independent of filtering and pagination, and updates it for new data", () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({ nome: `Item ${index}` }));
    const view = render(<ResultTable columns={["nome"]} data={rows} />);
    const total = () => Array.from(view.querySelectorAll("span")).find(
      (span) => span.textContent?.startsWith("Total retornado:")
    )?.textContent?.trim();

    expect(total()).toBe("Total retornado: 12 linhas");
    pageSize(view, "10");
    click(button(view, "Próxima página"));
    expect(view.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(total()).toBe("Total retornado: 12 linhas");
    filter(view, "Item 11");
    expect(view.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(view.textContent).toContain("1 de 12 linhas");
    expect(total()).toBe("Total retornado: 12 linhas");
    filter(view, "inexistente");
    expect(total()).toBe("Total retornado: 12 linhas");
    filter(view, "");
    act(() => root!.render(<ResultTable columns={["nome"]} data={rows.slice(0, 1)} />));
    expect(total()).toBe("Total retornado: 1 linha");
    expect(view.textContent).toContain("1 de 1 linha");
    act(() => root!.render(<ResultTable columns={["nome"]} data={[]} />));
    expect(total()).toBe("Total retornado: 0 linhas");
  });

  it("sorts and filters before paging, resets and clamps the page, and exports all matches", async () => {
    const columns = ["nome", "numero", "nota"];
    const rows = Array.from({ length: 24 }, (_, index) => ({
      nome: index < 22 ? `grupo ${index}` : `outro ${index}`,
      numero: 23 - index - 12.5,
      nota: index === 0 ? "=formula" : "normal"
    }));
    const snapshot = JSON.stringify(rows);
    const view = render(<ResultTable columns={columns} data={rows} />);
    expect(view.querySelectorAll("tbody tr")).toHaveLength(24);
    pageSize(view, "10");
    click(button(view, "Ordenar por numero"));
    expect(view.querySelector("tbody tr td")?.textContent).toBe("outro 23");
    click(button(view, "Próxima página"));
    expect(view.textContent).toContain("Página 2 de 3; linhas 11–20 de 24 filtradas");
    filter(view, "grupo");
    expect(view.textContent).toContain("Página 1 de 3; linhas 1–10 de 22 filtradas");
    expect(view.querySelector("tbody tr td")?.textContent).toBe("grupo 21");
    click(button(view, "Próxima página"));
    click(button(view, "Exportar linhas visíveis (CSV)"));
    const filtered = await (vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).text();
    expect(filtered.split("\n")).toHaveLength(23);
    expect(filtered).toContain("grupo 0;10.5;'=formula");
    expect(filtered).not.toContain("outro 23");
    click(button(view, "Exportar CSV"));
    const full = await (vi.mocked(URL.createObjectURL).mock.calls[1][0] as Blob).text();
    expect(full).toBe([columns.join(";"), ...rows.map((row) => `${row.nome};${row.numero};${row.nota}`)].join("\n"));
    expect(JSON.stringify(rows)).toBe(snapshot);
    click(button(view, "Próxima página"));
    act(() => root!.render(<ResultTable columns={columns} data={rows.slice(0, 11)} />));
    expect(view.textContent).toContain("Página 2 de 2; linhas 11–11 de 11 filtradas");
    expect(button(view, "Próxima página").disabled).toBe(true);
    filter(view, "inexistente");
    expect(view.textContent).toContain("Página 1 de 1; linhas 0–0 de 0 filtradas");
    expect(button(view, "Exportar linhas visíveis (CSV)").disabled).toBe(true);
  });

  it("keeps one column, restores original order, and filters hidden columns", () => {
    const view = render(<ResultTable columns={["nome", "valor", "nota"]} data={[{ nome: "A", valor: 1, nota: "segredo" }]} />);
    const boxes = Array.from(view.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    click(boxes[0]);
    click(boxes[1]);
    expect(boxes[2].disabled).toBe(true);
    expect(Array.from(view.querySelectorAll("th"), (header) => header.textContent)).toEqual(["nota"]);
    filter(view, "A");
    expect(view.querySelector("tbody")?.textContent).toContain("segredo");
    click(button(view, "Restaurar colunas padrão"));
    expect(Array.from(view.querySelectorAll("th"), (header) => header.textContent)).toEqual(["nome", "valor", "nota"]);
    expect(boxes.every((box) => box.checked)).toBe(true);
  });
});
