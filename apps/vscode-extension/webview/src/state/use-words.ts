import { plain, t } from "../i18n";
import { useUi } from "./workbench-context";

/** `t`, or its plain-words variant in the simple view (ADR-0016). */
export function useWords(): typeof t {
  return useUi((state) => state.simple) ? plain : t;
}
