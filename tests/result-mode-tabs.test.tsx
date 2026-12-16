import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultModeTabs, type ResultMode } from "@/components/ResultModeTabs";

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  if (root) act(() => root.unmount());
  container?.remove();
});

function renderTabs(initialMode: ResultMode = "auto", disabledModes: ResultMode[] = []) {
  const onChange = vi.fn();
  function ControlledTabs() {
    const [mode, setMode] = useState(initialMode);
    return <ResultModeTabs mode={mode} disabledModes={disabledModes} onModeChange={(nextMode) => {
      onChange(nextMode);
      setMode(nextMode);
    }} />;
  }

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<ControlledTabs />));
  const list = container.querySelector<HTMLElement>('[role="tablist"]')!;
  const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  return { list, tabs, onChange };
}

function key(tab: HTMLButtonElement, keyName: string) {
  const event = new KeyboardEvent("keydown", { key: keyName, bubbles: true, cancelable: true });
  act(() => tab.dispatchEvent(event));
  return event;
}

function expectSelected(tabs: HTMLButtonElement[], index: number) {
  expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(
    tabs.map((_, i) => String(i === index))
  );
  expect(tabs.map((tab) => tab.tabIndex)).toEqual(tabs.map((_, i) => i === index ? 0 : -1));
}

describe("ResultModeTabs", () => {
  it("exposes a named tablist and updates selection and the tab stop on click", () => {
    const { list, tabs, onChange } = renderTabs();
    expect(list.getAttribute("aria-label")).toBe("Modo de resultado");
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(["Executar no Watson", "Colar retorno Watson"]);
    expectSelected(tabs, 0);

    act(() => tabs[1].click());
    expect(onChange).toHaveBeenLastCalledWith("manual");
    expectSelected(tabs, 1);
    act(() => tabs[0].click());
    expect(onChange).toHaveBeenLastCalledWith("auto");
    expectSelected(tabs, 0);
  });

  it("moves focus and selection with arrows, wrapping in both directions", () => {
    const { tabs, onChange } = renderTabs();
    tabs[0].focus();
    for (const [keyName, expected] of [["ArrowRight", 1], ["ArrowRight", 0], ["ArrowLeft", 1], ["ArrowLeft", 0]] as const) {
      expect(key(document.activeElement as HTMLButtonElement, keyName).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(tabs[expected]);
      expectSelected(tabs, expected);
    }
    expect(onChange.mock.calls).toEqual([["manual"], ["auto"], ["manual"], ["auto"]]);
  });

  it("selects first and last with Home and End without intercepting unrelated keys", () => {
    const { tabs, onChange } = renderTabs();
    tabs[0].focus();
    expect(key(tabs[0], "End").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tabs[1]);
    expectSelected(tabs, 1);
    expect(key(tabs[1], "Home").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tabs[0]);
    expectSelected(tabs, 0);
    expect(key(tabs[0], "ArrowDown").defaultPrevented).toBe(false);
    expect(onChange.mock.calls).toEqual([["manual"], ["auto"]]);
  });

  it.each(["ArrowLeft", "ArrowRight", "Home", "End"])("skips disabled tabs for %s", (keyName) => {
    const { tabs, onChange } = renderTabs("auto", ["manual"]);
    tabs[0].focus();
    expect(tabs[1].disabled).toBe(true);
    expect(key(tabs[0], keyName).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tabs[0]);
    expectSelected(tabs, 0);
    act(() => tabs[1].click());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps an enabled tab reachable if the controlled selection becomes disabled", () => {
    const { tabs, onChange } = renderTabs("manual", ["manual"]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1]);
    tabs[0].focus();
    key(tabs[0], "Home");
    expect(onChange).toHaveBeenCalledWith("auto");
    expectSelected(tabs, 0);
  });

  it("does not expose a tab stop when all modes are disabled", () => {
    const { tabs, onChange } = renderTabs("auto", ["auto", "manual"]);
    expect(tabs.every((tab) => tab.disabled && tab.tabIndex === -1)).toBe(true);
    act(() => tabs.forEach((tab) => tab.click()));
    expect(onChange).not.toHaveBeenCalled();
  });
});
