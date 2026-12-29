import { describe, expect, it } from "vitest";
import { resolveView } from "./view.js";

describe("resolveView (ADR-0016)", () => {
  it.each([
    ["new", "simple"],
    ["some", "simple"],
    ["pro", "full"],
    [null, "full"],
    [undefined, "full"],
    ["nonsense", "full"],
  ])("follows the experience answer %s: %s", (experience, view) => {
    expect(resolveView("auto", experience)).toBe(view);
    expect(resolveView(undefined, experience)).toBe(view);
  });

  it("lets the setting win over the answer", () => {
    expect(resolveView("full", "new")).toBe("full");
    expect(resolveView("simple", "pro")).toBe("simple");
  });
});
