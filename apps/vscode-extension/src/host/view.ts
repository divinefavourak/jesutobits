import type { AppSettings } from "@jesutobits/protocol";

export type View = AppSettings["view"];

/**
 * The view to show (ADR-0016). `jesutobits.view` decides when set to simple or full; `auto`
 * follows the welcome popup's answer. No answer means full, so nothing changes for people who
 * used Jesutobits before the simple view existed.
 */
export function resolveView(setting: unknown, experience: unknown): View {
  if (setting === "simple" || setting === "full") return setting;
  return experience === "new" || experience === "some" ? "simple" : "full";
}
