import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { LoadingState } from "@/components/LoadingState";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("LoadingState", () => {
  it("exposes the loading message in a polite status region and updates it", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(<LoadingState message="Gerando SQL via Watson Orchestration..." />));
    const status = container.querySelector('[role="status"]');
    expect(status).not.toBeNull();
    expect(status?.getAttribute("aria-live")).toBe("polite");
    expect(status?.textContent).toBe("Gerando SQL via Watson Orchestration...");
    expect(status?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");

    act(() => root?.render(<LoadingState message="Executando no Watson..." />));
    expect(container.querySelector('[role="status"]')).toBe(status);
    expect(status?.textContent).toBe("Executando no Watson...");
  });
});
