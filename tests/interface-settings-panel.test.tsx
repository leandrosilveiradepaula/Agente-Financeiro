import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InterfaceSettingsPanel } from "@/components/InterfaceSettingsPanel";
import { getDefaultInterfaceSettings, type InterfaceSettings } from "@/lib/interface-settings";

let container: HTMLDivElement;
let root: Root;
const onSave = vi.fn<(settings: InterfaceSettings) => void>();
const onReset = vi.fn<() => void>();
const defaults = getDefaultInterfaceSettings();

function input(label: string) {
  const matchingLabel = Array.from(container.querySelectorAll("label"))
    .find((item) => item.querySelector("span")?.textContent?.trim() === label);
  expect(matchingLabel, label).toBeTruthy();
  return matchingLabel!.querySelector("input")!;
}

function change(label: string, value: string) {
  const element = input(label);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function click(label: string) {
  const button = Array.from(container.querySelectorAll("button"))
    .find((item) => item.textContent?.trim() === label);
  expect(button, label).toBeTruthy();
  act(() => button!.click());
}

const rows = "PDF — máximo de linhas";
const columns = "PDF — máximo de colunas";
const sqlLines = "PDF — máximo de linhas da SQL";

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  onSave.mockClear();
  onReset.mockClear();
  act(() => root.render(
    <InterfaceSettingsPanel settings={defaults} onSaveSettings={onSave} onResetSettings={onReset} />
  ));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("InterfaceSettingsPanel numeric PDF settings", () => {
  it.each([
    [rows, "pdfMaxRows", 22],
    [columns, "pdfMaxColumns", 12],
    [sqlLines, "pdfMaxSqlLines", 200]
  ] as const)("blocks saving an empty %s and allows correction", (label, key, value) => {
    change(label, "");
    expect(input(label).value).toBe("");
    click("Salvar configurações");
    expect(onSave).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent)
      .toContain("Preencha todos os campos numéricos de PDF");
    expect(input(label).getAttribute("aria-invalid")).toBe("true");
    expect(input(label).getAttribute("aria-describedby")).toBe("pdf-numeric-error");

    change(label, String(value));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    click("Salvar configurações");
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({ ...defaults, [key]: value });
    expect(container.textContent).toContain("Configurações salvas.");
  });

  it("keeps validation visible until all empty fields are corrected and allows restoring defaults", () => {
    change(rows, "");
    change(columns, "");
    click("Salvar configurações");
    change(rows, "10");
    expect(input(rows).getAttribute("aria-invalid")).toBe("false");
    expect(input(columns).getAttribute("aria-invalid")).toBe("true");
    click("Salvar configurações");
    expect(onSave).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    click("Restaurar padrão");
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    click("Salvar configurações");
    expect(onSave).toHaveBeenCalledWith(defaults);
  });

  it("clears a previous success message and blocks a subsequent save with an empty field", () => {
    click("Salvar configurações");
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Configurações salvas.");

    change(sqlLines, "");
    click("Salvar configurações");
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain("Configurações salvas.");
    expect(container.querySelector('[role="alert"]')?.textContent)
      .toContain("Preencha todos os campos numéricos de PDF");

    change(sqlLines, "301");
    click("Salvar configurações");
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave).toHaveBeenLastCalledWith({ ...defaults, pdfMaxSqlLines: 300 });
  });

  it.each([
    ["0", "-1", "1", 5, 4, 30],
    ["100", "20", "999", 50, 15, 300],
    ["9.6", "7.4", "120.5", 10, 7, 121]
  ])("normalizes numeric values %s, %s, %s", (r, c, s, expectedRows, expectedColumns, expectedSqlLines) => {
    change(rows, r);
    change(columns, c);
    change(sqlLines, s);
    click("Salvar configurações");
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      ...defaults,
      pdfMaxRows: expectedRows,
      pdfMaxColumns: expectedColumns,
      pdfMaxSqlLines: expectedSqlLines
    });
    expect(input(rows).value).toBe(String(expectedRows));
    expect(input(columns).value).toBe(String(expectedColumns));
    expect(input(sqlLines).value).toBe(String(expectedSqlLines));
  });
});
