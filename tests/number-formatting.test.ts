import { describe, expect, it } from "vitest";
import { toPercentagePoints } from "@/lib/number-formatting";

describe("toPercentagePoints", () => {
  it("converts decimal ratios without introducing comparison errors", () => {
    expect(toPercentagePoints(0.29)).toBe(29);
    expect(toPercentagePoints(0.07)).toBe(7);
    expect(toPercentagePoints(-0.29)).toBe(-29);
    expect(toPercentagePoints(1e-7)).toBe(0.00001);
  });

  it("preserves explicit percentage points and values outside the ratio range", () => {
    expect(toPercentagePoints(0.29, "percent")).toBe(0.29);
    expect(toPercentagePoints(29)).toBe(29);
    expect(toPercentagePoints(0)).toBe(0);
    expect(toPercentagePoints(-0)).toBe(-0);
  });
});
