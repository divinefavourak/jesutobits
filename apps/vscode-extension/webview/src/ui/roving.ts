import type { KeyboardEvent } from "react";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Arrow keys, Home and End for a `tablist` or `radiogroup` (UX_AND_INTERFACE.md section 10):
 * moves focus to the next item and selects it. Items carry `tabIndex={selected ? 0 : -1}`, so
 * the whole group is one Tab stop.
 */
export function onRovingKeyDown(event: KeyboardEvent<HTMLElement>): void {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      '[role="tab"]:not(:disabled), [role="radio"]:not(:disabled)',
    ),
  ];
  const index = items.indexOf(event.target as HTMLElement);
  if (index === -1) return;
  const step = STEP[event.key];
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? items.length - 1
        : step === undefined
          ? -1
          : (index + step + items.length) % items.length;
  if (next === -1) return;
  event.preventDefault();
  items[next]!.focus();
  items[next]!.click();
}
