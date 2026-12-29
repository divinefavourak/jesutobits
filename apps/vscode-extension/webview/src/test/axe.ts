import axe from "axe-core";
import { expect } from "vitest";

/**
 * Fails on any axe violation (NFR-011). jsdom draws nothing, so colour contrast is checked on
 * the themes instead (themes/themes.test.ts); a panel is not a page, so `region` is off.
 */
export async function expectAccessible(root: Element = document.body): Promise<void> {
  const { violations } = await axe.run(root, {
    rules: { "color-contrast": { enabled: false }, region: { enabled: false } },
  });
  expect(
    violations.map(({ id, help, nodes }) => ({ id, help, at: nodes.map((node) => node.html) })),
  ).toEqual([]);
}
