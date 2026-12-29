import type { PermissionAction, PermissionDecision, RiskClass } from "@jesutobits/protocol";
import { useEffect, useId, useRef, useState } from "react";
import { t } from "../../i18n";
import { useWorkbench } from "../../state/workbench-context";
import { Badge, type BadgeTone } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Glyph } from "../../ui/Studio";
import type { TimelineItem } from "./timeline-reducer";

type PermissionItem = Extract<TimelineItem, { kind: "permission" }>;

const RISK_TONE: Record<RiskClass, BadgeTone> = {
  read: "neutral",
  sensitive_read: "warning",
  write: "info",
  destructive: "danger",
  execute: "warning",
  network: "warning",
  vcs: "warning",
  external: "warning",
  outside_workspace: "danger",
};

/** The exact action in words (SECURITY.md principle 3): real paths, never the model's summary. */
export function describeAction(action: PermissionAction): string {
  switch (action.kind) {
    case "file": {
      if (action.op === "move") {
        return t("approval.action.move", {
          from: action.paths[0] ?? "",
          to: action.paths[1] ?? "",
        });
      }
      return t(`approval.action.${action.op}`, { paths: action.paths.join(", ") });
    }
    case "command":
      return t("approval.action.command", { command: action.argv.join(" ") });
    case "git":
      return t("approval.action.git", { paths: action.paths.join(", ") });
    case "preview":
      return action.argv
        ? t("approval.action.previewWith", { command: action.argv.join(" ") })
        : t("approval.action.preview");
  }
}

const INSTALLERS: Record<string, readonly string[]> = {
  npm: ["install", "i", "ci", "add"],
  pnpm: ["install", "i", "add"],
  yarn: ["install", "add"],
  bun: ["install", "i", "add"],
  pip: ["install"],
  pip3: ["install"],
};

/** Whether the command only installs packages for this project (never a guess: argv, no shell). */
function installs(action: PermissionAction): boolean {
  if (action.kind !== "command" || action.shell) return false;
  const [program = "", verb = "", ...rest] = action.argv;
  return (
    (Object.hasOwn(INSTALLERS, program) ? INSTALLERS[program]! : []).includes(verb) &&
    !rest.some((arg) => arg === "-g" || arg.startsWith("--global") || arg.startsWith("--location"))
  );
}

/**
 * The card's question and what a yes means. Both come from the action and the runtime's risk
 * classes, never from anything the model wrote.
 */
export function askAbout(item: Pick<PermissionItem, "action" | "risk">): {
  question: string;
  meaning: string;
} {
  const { action, risk } = item;
  if (action.kind === "git") {
    return { question: t("approval.ask.commit"), meaning: t("approval.means.commit") };
  }
  if (action.kind === "preview") {
    return { question: t("approval.ask.preview"), meaning: t("approval.means.preview") };
  }
  if (action.kind === "command") {
    const kind = installs(action) ? "install" : "command";
    return { question: t(`approval.ask.${kind}`), meaning: t(`approval.means.${kind}`) };
  }
  if (action.op === "read" && risk.includes("sensitive_read")) {
    return { question: t("approval.ask.secrets"), meaning: t("approval.means.secrets") };
  }
  return {
    // A move names two paths, but it is one file.
    question: t(`approval.ask.${action.op}`, {
      count: action.op === "move" ? 1 : action.paths.length,
    }),
    meaning: t(`approval.means.${action.op}`),
  };
}

/**
 * An approval card (FR-055, UX_AND_INTERFACE.md section 6.4). Focus lands on the card's
 * body, not on Allow, and no key approves by default: Enter does nothing until the user
 * focuses a button. Risks are named in words as well as colour.
 */
export function ApprovalCard({ item }: { item: PermissionItem }) {
  const { agent } = useWorkbench();
  const body = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const messageId = useId();
  const [denying, setDenying] = useState(false);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    // Focus the body (never a button), but do not take it from someone typing (UX 10).
    const active = document.activeElement;
    const typing =
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      (active instanceof HTMLElement && active.isContentEditable);
    if (typing) body.current?.scrollIntoView({ block: "nearest" });
    else body.current?.focus();
  }, []);

  const respond = (decision: PermissionDecision, text?: string) => {
    setSent(true);
    void agent
      .getState()
      .respond(item.permissionId, decision, text)
      .finally(() => setSent(false));
  };
  const offers = (decision: PermissionDecision) => item.options.includes(decision);
  const { question, meaning } = askAbout(item);

  return (
    <div
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={`${titleId}-means ${titleId}-action`}
      className="studio-in rounded-lg border border-warning-subtle bg-warning-subtle p-3.5"
    >
      <div
        ref={body}
        tabIndex={-1}
        className="flex flex-col gap-2 outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <h3
            id={titleId}
            className="m-0 flex items-center gap-1.5 text-sm font-medium text-warning"
          >
            <Glyph name="shield" size={16} />
            {question}
          </h3>
          {[...new Set(item.risk)].map((risk) => (
            <Badge key={risk} tone={RISK_TONE[risk]}>
              {t(`approval.risk.${risk}`)}
            </Badge>
          ))}
        </div>
        <p id={`${titleId}-means`} className="m-0">
          {meaning}
        </p>
        <p
          id={`${titleId}-action`}
          className="m-0 flex items-center gap-2 rounded-md bg-surface-sunken p-2.5 break-all font-mono text-xs"
        >
          <Glyph
            name={
              item.action.kind === "command" || item.action.kind === "preview" ? "terminal" : "code"
            }
            size={14}
          />
          {describeAction(item.action)}
        </p>
        {item.reasons.length > 0 && (
          <ul className="m-0 list-disc pl-5 text-text-muted">
            {item.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
        {item.diff && (
          <details open>
            <summary className="cursor-pointer">{t("approval.changes")}</summary>
            <DiffView diff={item.diff} />
          </details>
        )}
        {item.agentExplanation && (
          <figure className="m-0">
            <figcaption className="text-text-muted">{t("approval.explanation")}</figcaption>
            <blockquote className="m-0 border-l-2 border-border pl-2 whitespace-pre-wrap">
              {item.agentExplanation}
            </blockquote>
          </figure>
        )}
        {item.sessionRule && offers("allow_session") && (
          <p className="m-0 text-text-muted">{t("approval.rule", { rule: item.sessionRule })}</p>
        )}
      </div>

      {denying ? (
        <div className="mt-3 flex flex-col gap-2">
          <label htmlFor={messageId}>{t("approval.message")}</label>
          <textarea
            id={messageId}
            rows={2}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            className="rounded-md border border-border-strong bg-surface p-2"
          />
          <div className="flex gap-2">
            <Button variant="danger" disabled={sent} onClick={() => respond("deny", message)}>
              {t("approval.sendDenial")}
            </Button>
            <Button variant="ghost" onClick={() => setDenying(false)}>
              {t("approval.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {offers("allow_once") && (
            <Button
              variant="primary"
              disabled={sent}
              onClick={() => respond("allow_once")}
              className="w-full justify-between"
            >
              {t("approval.allowOnce")}
              <Glyph name="arrow" size={14} />
            </Button>
          )}
          {offers("allow_session") && (
            <Button disabled={sent} onClick={() => respond("allow_session")} className="w-full">
              {t("approval.allowSession")}
            </Button>
          )}
          {offers("allow_redacted") && (
            <Button disabled={sent} onClick={() => respond("allow_redacted")} className="w-full">
              {t("approval.allowRedacted")}
            </Button>
          )}
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="ghost" disabled={sent} onClick={() => respond("deny")}>
              {t("approval.deny")}
            </Button>
            <Button variant="ghost" disabled={sent} onClick={() => setDenying(true)}>
              {t("approval.denyWithMessage")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A unified diff, shown as text with added and removed lines marked (never as HTML). */
export function DiffView({ diff }: { diff: string }) {
  return (
    <pre className="m-0 mt-1 max-h-72 overflow-auto rounded-md bg-surface-sunken p-2 font-mono text-xs">
      {diff.split("\n").map((line, index) => {
        const tone =
          line.startsWith("+") && !line.startsWith("+++")
            ? "bg-diff-added"
            : line.startsWith("-") && !line.startsWith("---")
              ? "bg-diff-removed"
              : line.startsWith("@@")
                ? "text-text-muted"
                : "";
        return (
          <span key={index} className={`block ${tone}`}>
            {line === "" ? " " : line}
          </span>
        );
      })}
    </pre>
  );
}

/** A decided or withdrawn approval, as one line in the transcript. */
export function ResolvedApproval({ item }: { item: PermissionItem }) {
  if (item.decision === null) return null;
  const allowed = item.decision.startsWith("allow");
  const headline =
    item.decision === "withdrawn"
      ? t("approval.resolved.withdrawn")
      : allowed
        ? t("studio.decision.allowed")
        : t("studio.decision.denied");
  return (
    <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-raised p-2.5">
      <span className={allowed ? "text-success" : "text-text-muted"}>
        <Glyph name="shield" size={15} />
      </span>
      <div className="min-w-0">
        <p className="m-0 font-medium">{headline}</p>
        <p className="m-0 text-text-muted">
          {describeAction(item.action)} · {t(`approval.resolved.${item.decision}`)}
          {item.decision === "deny" && ` · ${t("studio.decision.nothingRan")}`}
        </p>
      </div>
    </div>
  );
}
