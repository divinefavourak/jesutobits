import { isFinalTurnState, type TurnMode } from "@jesutobits/protocol";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { t } from "../../i18n";
import { useWords } from "../../state/use-words";
import { useAgent, useUi, useWorkbench } from "../../state/workbench-context";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Markdown } from "../../ui/markdown/Markdown";
import { onRovingKeyDown } from "../../ui/roving";
import { Buddy, Glyph, JMark } from "../../ui/Studio";
import { Companion } from "../companion/Companion";
import { ThemePicker } from "../look/ThemePicker";
import { ApprovalCard, describeAction, ResolvedApproval } from "./ApprovalCard";
import { ConnectButtons } from "./ProviderSetup";
import { PlanChecklist, QuestionCard, StepsLine, ToolRow, TurnSummaryCard } from "./TurnParts";
import { liveTurn, type TimelineItem, type TurnView } from "./timeline-reducer";

type Tab = "chat" | "timeline";
type ToolItem = Extract<TimelineItem, { kind: "tool" }>;

/**
 * The agent panel (UX_AND_INTERFACE.md section 6): sessions, Agent/Ask mode, the chat with
 * approvals and questions inline, the timeline, and the composer with Stop. Everything it
 * shows comes from runtime events through the agent store (invariant 6).
 */
export function AgentPanel() {
  const [chosenTab, setTab] = useState<Tab>("chat");
  const simple = useUi((state) => state.simple);
  const t = useWords();
  const tab = simple ? "chat" : chosenTab;
  const [lookOpen, setLookOpen] = useState(false);
  const hasKey = useAgent((state) => state.hasKey);
  // The Activity tab counts the session's real steps (tool calls), as its timeline lists them.
  const steps = useAgent((state) =>
    state.timeline.turns.reduce(
      (sum, turn) => sum + turn.items.filter((item) => item.kind === "tool").length,
      0,
    ),
  );
  const { agent, bridge } = useWorkbench();
  const tabIds = { chat: useId(), timeline: useId() };
  const panelId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const closeLook = useCallback(() => setLookOpen(false), []);
  useEffect(() => bridge.onOpenLook(() => setLookOpen(true)), [bridge]);

  useEffect(() => {
    void agent.getState().checkKey();
  }, [agent]);
  // The simple view has no Agent/Ask switch, so it must never leave someone stuck in Ask.
  useEffect(() => {
    if (simple) agent.getState().setMode("agent");
  }, [agent, simple]);

  return (
    <div className="relative flex h-screen min-h-0 flex-col overflow-hidden bg-canvas font-ui">
      <header className="flex items-center gap-1 px-4 pt-3.5 pb-2">
        <div className="flex-1">
          <Companion />
        </div>
        <button
          type="button"
          title={t("look.open")}
          aria-label={t("look.open")}
          aria-haspopup="dialog"
          onClick={() => setLookOpen(true)}
          className="rounded-md p-1.5 text-text-muted hover:bg-item-hover hover:text-text"
        >
          <Glyph name="palette" size={17} />
        </button>
        <button
          type="button"
          title={t("agent.session.new")}
          aria-label={t("agent.session.new")}
          onClick={() => void agent.getState().newSession()}
          className="rounded-md p-1.5 text-text-muted hover:bg-item-hover hover:text-text"
        >
          <Glyph name="plus" size={17} />
        </button>
      </header>
      <StoppedNotice />
      <AgentHeader />
      {hasKey === false && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-warning-subtle px-3 py-2">
          <span className="min-w-44 flex-1">{t("agent.key.missing")}</span>
          <ConnectButtons />
        </div>
      )}
      {!simple && (
        <div
          role="tablist"
          aria-label={t("panel.agent")}
          onKeyDown={onRovingKeyDown}
          className="flex gap-6 border-b border-border px-4"
        >
          {(["chat", "timeline"] as const).map((id) => (
            <button
              key={id}
              id={tabIds[id]}
              role="tab"
              type="button"
              aria-selected={tab === id}
              aria-controls={panelId}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 border-b-2 pt-1 pb-2.5 ${tab === id ? "border-accent text-accent" : "border-transparent text-text-muted hover:text-text"}`}
            >
              {id === "chat" && <Glyph name="chat" size={13} />}
              {t(`agent.tab.${id}`)}
              {id === "timeline" && steps > 0 && (
                <>
                  <span
                    aria-hidden="true"
                    className="rounded-full bg-accent-subtle px-1.5 text-xs text-accent"
                  >
                    {steps}
                  </span>
                  <span className="sr-only">{t("agent.tab.steps", { count: steps })}</span>
                </>
              )}
            </button>
          ))}
        </div>
      )}
      <div
        id={panelId}
        ref={scrollRef}
        tabIndex={0}
        {...(simple
          ? { role: "region", "aria-label": t("agent.tab.chat") }
          : { role: "tabpanel", "aria-labelledby": tabIds[tab] })}
        // `relative`: screen-reader-only text is placed inside, so it scrolls with the chat
        // instead of making the whole panel taller.
        className="relative min-h-0 flex-1 overflow-y-auto"
      >
        {tab === "chat" && <ChatView scrollRef={scrollRef} />}
        {tab === "timeline" && <TimelineView />}
      </div>
      <Composer />
      {lookOpen && <ThemePicker onClose={closeLook} />}
    </div>
  );
}

/** The runtime stopped for good: said here too, since the simple layout has no status bar. */
function StoppedNotice() {
  const { bridge } = useWorkbench();
  const [stopped, setStopped] = useState(false);
  useEffect(
    () => bridge.onRuntimeStatus((update) => setStopped(update.status === "failed")),
    [bridge],
  );
  if (!stopped) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 border-b border-border bg-danger-subtle px-4 py-2"
    >
      <span className="flex-1">{t("studio.side.status.failed")}</span>
      <Button onClick={() => void bridge.restartRuntime()}>{t("studio.side.restart")}</Button>
    </div>
  );
}

function AgentHeader() {
  const { agent } = useWorkbench();
  const sessions = useAgent((state) => state.sessions);
  const activeId = useAgent((state) => state.activeSessionId);
  const mode = useAgent((state) => state.mode);
  const selectId = useId();
  const simple = useUi((state) => state.simple);
  const t = useWords();
  const active = sessions?.find((session) => session.id === activeId);

  // One chat needs no list; the plus button starts another.
  if (simple && (sessions?.length ?? 0) < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-2.5">
      <label htmlFor={selectId} className="sr-only">
        {t("agent.session.label")}
      </label>
      <select
        id={selectId}
        value={activeId ?? ""}
        onChange={(event) => void agent.getState().selectSession(event.target.value || null)}
        className="w-40 min-w-32 max-w-56 flex-1 truncate rounded-md border border-border bg-surface-raised px-2 py-1"
      >
        {!activeId && <option value="">{t("agent.session.none")}</option>}
        {(sessions ?? []).map((session) => (
          <option key={session.id} value={session.id}>
            {session.title}
          </option>
        ))}
      </select>
      {!simple && <ModeToggle mode={mode} onChange={(next) => agent.getState().setMode(next)} />}
      {!simple && active && (
        <span className="text-xs text-text-muted" title={active.modelId}>
          {active.modelId} · {t("agent.session.cost", { cost: active.costUsd.toFixed(2) })}
        </span>
      )}
    </div>
  );
}

function ModeToggle({ mode, onChange }: { mode: TurnMode; onChange: (mode: TurnMode) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label={t("agent.mode.label")}
      onKeyDown={onRovingKeyDown}
      className="flex rounded-md border border-border"
    >
      {(["agent", "ask"] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          tabIndex={mode === value ? 0 : -1}
          title={t(`agent.mode.${value}Hint`)}
          onClick={() => onChange(value)}
          className={`px-2 py-0.5 ${mode === value ? "bg-item-active font-medium" : "text-text-muted"}`}
        >
          {t(`agent.mode.${value}`)}
        </button>
      ))}
    </div>
  );
}

/** Within this many pixels of the end, someone is reading the newest text. */
const NEAR_END = 40;

function scrollToEnd(element: HTMLElement | null): void {
  if (element) element.scrollTop = element.scrollHeight;
}

/**
 * Keeps the newest text in sight while the reader is at the end, and leaves them alone once
 * they scroll up. `away` is true while they are reading further up.
 */
function useFollow(scrollRef: RefObject<HTMLDivElement | null>) {
  const following = useRef(true);
  const [away, setAway] = useState(false);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const onScroll = () => {
      following.current =
        element.scrollHeight - element.scrollTop - element.clientHeight <= NEAR_END;
      setAway(!following.current);
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, [scrollRef]);

  const toEnd = useCallback(() => {
    following.current = true;
    setAway(false);
    scrollToEnd(scrollRef.current);
  }, [scrollRef]);

  /** The content changed: stay with it, if the reader was at the end. */
  const follow = useCallback(() => {
    if (following.current) scrollToEnd(scrollRef.current);
  }, [scrollRef]);

  return { away, toEnd, follow };
}

function ChatView({ scrollRef }: { scrollRef: RefObject<HTMLDivElement | null> }) {
  const timeline = useAgent((state) => state.timeline);
  const loading = useAgent((state) => state.loadingHistory);
  const sessionId = useAgent((state) => state.activeSessionId);
  const onItsWay = useAgent((state) => state.outgoing);
  const outgoing =
    onItsWay && (onItsWay.sessionId === null || onItsWay.sessionId === sessionId)
      ? onItsWay.text
      : null;
  const { away, toEnd, follow } = useFollow(scrollRef);
  useLayoutEffect(() => follow(), [follow, timeline, loading]);

  // Your own message, or another chat, always starts at its end.
  useLayoutEffect(() => toEnd(), [toEnd, sessionId, outgoing]);

  if (loading && outgoing === null)
    return <p className="m-0 p-4 text-text-muted">{t("agent.loading")}</p>;
  if (timeline.turns.length === 0 && outgoing === null)
    return (
      <div className="studio-in px-5 pt-7 pb-6 text-center">
        <Buddy />
        <h2 className="m-0 font-display text-[21px] leading-tight font-medium tracking-tight">
          {t("studio.emptyTitle")}
        </h2>
        <p className="mx-auto mt-2.5 mb-0 max-w-60 leading-relaxed text-text-muted">
          {t("studio.emptyBody")}
        </p>
        <p className="mx-auto mt-4 mb-0 max-w-64 text-xs text-text-subtle">{t("agent.empty")}</p>
      </div>
    );
  return (
    <div className="flex flex-col gap-4 px-4 py-3">
      {timeline.turns.map((turn) => (
        <TurnChat key={turn.turnId} turn={turn} />
      ))}
      {outgoing !== null && (
        <div className="studio-in flex flex-col gap-2.5">
          <UserMessage text={outgoing} />
          <p role="status" className="m-0 text-text-muted">
            {t("agent.sending")}
          </p>
        </div>
      )}
      {away && (
        <button
          type="button"
          onClick={() => {
            toEnd();
            // The button goes away: keep the keyboard in the chat.
            scrollRef.current?.focus({ preventScroll: true });
          }}
          className="studio-in press sticky bottom-1 flex min-h-7 items-center gap-1.5 self-center rounded-full border border-border-strong bg-surface-raised px-3 py-1 text-xs shadow-md hover:bg-item-hover"
        >
          {t("agent.jumpToLatest")}
        </button>
      )}
    </div>
  );
}

function UserMessage({ text }: { text: string }) {
  return (
    <div className="self-end max-w-[90%] rounded-[13px_13px_3px_13px] border border-accent-subtle bg-accent-subtle px-3.5 py-2.5 leading-relaxed">
      <p className="sr-only">{t("agent.you")}</p>
      <p className="m-0 whitespace-pre-wrap">{text}</p>
    </div>
  );
}

/** Runs of tool calls, which the simple view folds into one line each. */
function folded(items: TimelineItem[]): (TimelineItem | ToolItem[])[] {
  const groups: (TimelineItem | ToolItem[])[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (item.kind !== "tool") groups.push(item);
    else if (Array.isArray(last)) last.push(item);
    else groups.push([item]);
  }
  return groups;
}

/** What only Details shows: the model's reasoning and notes about its context. */
const isDetail = (item: TimelineItem) => item.kind === "compaction";

function TurnChat({ turn }: { turn: TurnView }) {
  const simple = useUi((state) => state.simple);
  const [details, setDetails] = useState(false);
  const t = useWords();
  const brief = simple && !details;
  return (
    <article className="studio-in flex flex-col gap-2.5">
      {turn.userText !== undefined ? (
        <UserMessage text={turn.userText} />
      ) : turn.retryOf ? (
        <p className="m-0 text-xs text-text-muted">{t("agent.retryOf")}</p>
      ) : null}
      <p className="m-0 flex items-center gap-1.5 text-xs">
        <JMark size={17} />
        <strong className="font-medium">Jesutobits</strong>
        <span className="flex-1 text-text-muted">· {t("studio.speakerRole")}</span>
        {simple && turn.items.length > 0 && (
          <button
            type="button"
            aria-expanded={details}
            onClick={() => setDetails((open) => !open)}
            className="min-h-6 rounded-sm px-1 text-text-muted underline-offset-2 hover:text-text hover:underline"
          >
            {t("steps.details")}
          </button>
        )}
      </p>
      {turn.plan && <PlanChecklist items={turn.plan} />}
      {brief
        ? folded(turn.items).map((entry, index) =>
            Array.isArray(entry) ? (
              <StepsLine key={entry[0]!.callId} items={entry} />
            ) : isDetail(entry) ? null : (
              <ChatItem key={itemKey(entry, index)} item={entry} brief />
            ),
          )
        : turn.items.map((item, index) => <ChatItem key={itemKey(item, index)} item={item} />)}
      {!isFinalTurnState(turn.state) && <TurnStatus turn={turn} />}
      {isFinalTurnState(turn.state) && <TurnSummaryCard turn={turn} brief={brief} />}
    </article>
  );
}

function ChatItem({ item, brief = false }: { item: TimelineItem; brief?: boolean }) {
  const t = useWords();
  switch (item.kind) {
    case "message":
      if (item.text === "" && item.reasoning === "") return null;
      return (
        <div className="max-w-full">
          {!brief && item.reasoning !== "" && (
            <details className="mb-1 text-text-muted">
              <summary className="cursor-pointer">{t("agent.reasoning")}</summary>
              <p className="m-0 whitespace-pre-wrap text-xs">{item.reasoning}</p>
            </details>
          )}
          {item.text !== "" && <Markdown text={item.text} />}
        </div>
      );
    case "tool":
      return <ToolRow item={item} />;
    case "permission":
      return item.decision === null ? (
        <ApprovalCard item={item} />
      ) : (
        <ResolvedApproval item={item} />
      );
    case "question":
      return <QuestionCard item={item} />;
    case "model_error":
      return (
        <p className="m-0 text-danger">
          {t("timeline.modelError", { message: item.error.message })}
          {item.retryInMs !== undefined &&
            ` · ${t("timeline.retrying", { seconds: Math.ceil(item.retryInMs / 1000) })}`}
        </p>
      );
    case "compaction":
      return <p className="m-0 text-text-muted">{t("timeline.compaction")}</p>;
    case "warning":
      return <p className="m-0 text-text-muted">{item.message}</p>;
  }
}

/** The live turn's state in words, with Pause/Resume. Text only for real states. */
function TurnStatus({ turn }: { turn: TurnView }) {
  const t = useWords();
  const { agent } = useWorkbench();
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2 text-text-muted">
      <span className="flex-1">{t(`agent.state.${turn.state}`)}</span>
      {turn.state === "paused" ? (
        <Button variant="ghost" onClick={() => void agent.getState().resume()}>
          {t("agent.resume")}
        </Button>
      ) : (
        <Button variant="ghost" onClick={() => void agent.getState().pause()}>
          {t("agent.pause")}
        </Button>
      )}
    </div>
  );
}

type Filter = "all" | "changes" | "errors";

/** Every activity, one row each (UX_AND_INTERFACE.md section 6.3). */
function TimelineView() {
  const timeline = useAgent((state) => state.timeline);
  const [filter, setFilter] = useState<Filter>("all");
  const rows = timeline.turns.flatMap((turn) =>
    turn.items
      .filter((item) => {
        if (filter === "changes") return item.kind === "tool" && (item.diff?.length ?? 0) > 0;
        if (filter === "errors") {
          return (item.kind === "tool" && item.status === "failed") || item.kind === "model_error";
        }
        return item.kind !== "message";
      })
      .map((item, index) => ({ turn, item, key: `${turn.turnId}:${itemKey(item, index)}` })),
  );

  return (
    <div className="studio-in flex flex-col gap-2 p-4">
      <div>
        <h2 className="m-0 font-display text-lg font-medium">{t("timeline.heading")}</h2>
        <p className="m-0 text-text-muted">{t("timeline.subheading")}</p>
      </div>
      <div
        role="radiogroup"
        aria-label={t("timeline.filter")}
        onKeyDown={onRovingKeyDown}
        className="flex gap-1.5"
      >
        {(["all", "changes", "errors"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={filter === value}
            tabIndex={filter === value ? 0 : -1}
            onClick={() => setFilter(value)}
            className={`rounded-full border px-2.5 py-0.5 text-xs ${filter === value ? "border-accent bg-accent-subtle text-text" : "border-border text-text-muted hover:text-text"}`}
          >
            {t(`timeline.filter.${value}`)}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="m-0 p-2 text-text-muted">{t("timeline.empty")}</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {rows.map(({ item, key }) => (
            <li key={key} className="border-b border-border py-1">
              <TimelineRow item={item} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TimelineRow({ item }: { item: TimelineItem }) {
  switch (item.kind) {
    case "tool":
      return <ToolRow item={item} />;
    case "permission":
      return (
        <p className="m-0">
          {describeAction(item.action)} ·{" "}
          {item.decision === null
            ? t("agent.state.awaiting_approval")
            : t(`approval.resolved.${item.decision}`)}
        </p>
      );
    case "question":
      return <p className="m-0">{item.question}</p>;
    default:
      return <ChatItem item={item} />;
  }
}

function itemKey(item: TimelineItem, index: number): string {
  switch (item.kind) {
    case "message":
      return `m${item.step}`;
    case "tool":
      return item.callId;
    case "permission":
      return item.permissionId;
    case "question":
      return item.questionId;
    default:
      return `${item.kind}${index}`;
  }
}

/** VS Code setting the "Open settings" fix opens on (apps/vscode-extension/package.json). */
const MODEL_SETTING = "jesutobits.providers.openrouter.defaultModel";

/**
 * Ctrl+Enter sends (UX 9), and in the simple view plain Enter too, as in any chat app;
 * Shift+Enter adds a line. While a turn runs, Send becomes Stop.
 */
function Composer() {
  const simple = useUi((state) => state.simple);
  const t = useWords();
  const { agent, ui, bridge } = useWorkbench();
  const live = useAgent((state) => liveTurn(state.timeline));
  const busy = useAgent((state) => state.busy);
  const error = useAgent((state) => state.error);
  const errorFix = useAgent((state) => state.errorFix);
  const composerRequest = useUi((state) => state.focusComposerRequest);
  const text = useUi((state) => state.draft);
  const setText = (value: string) => ui.getState().setDraft(value);
  const input = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();

  useEffect(() => {
    if (composerRequest) input.current?.focus();
  }, [composerRequest]);

  const send = async () => {
    if (live || busy || text.trim() === "") return;
    setText("");
    // Not sent: the words go back in the box, before anything typed since.
    if (!(await agent.getState().send(text))) ui.getState().compose(text);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // An Enter that picks a word in an input method (Japanese, Chinese...) is not a send.
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (event.ctrlKey || event.metaKey || (simple && !event.shiftKey)) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      {error && (
        <div role="alert" className="flex flex-col gap-2">
          <p className="m-0 text-danger">{error}</p>
          <div className="flex flex-wrap items-center gap-2">
            {errorFix === "model" && (
              <Button variant="secondary" onClick={() => void bridge.openSettings(MODEL_SETTING)}>
                {t("agent.error.openSettings")}
              </Button>
            )}
            {errorFix === "project" && (
              <>
                <Button variant="secondary" onClick={() => void bridge.startProject("open")}>
                  {t("agent.error.openFolder")}
                </Button>
                <Button variant="secondary" onClick={() => void bridge.startProject("new")}>
                  {t("agent.error.newProject")}
                </Button>
              </>
            )}
            {errorFix === "key" && (
              <ConnectButtons onStored={() => agent.getState().dismissError()} />
            )}
            <Button variant="ghost" onClick={() => agent.getState().dismissError()}>
              {t("errors.dismiss")}
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {(["explain", "look"] as const).map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => ui.getState().compose(t(`studio.chip.${chip}Prompt`))}
            className="flex items-center gap-1 rounded-full border border-accent-subtle px-2.5 py-1 text-xs text-text-muted lift hover:bg-accent-subtle hover:text-text"
          >
            <Glyph name={chip === "explain" ? "book" : "sun"} size={12} />
            {t(`studio.chip.${chip}`)}
          </button>
        ))}
      </div>
      <div className="rounded-lg border border-border-strong bg-surface-raised p-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-subtle">
        <label htmlFor={inputId} className="sr-only">
          {t("agent.composer.label")}
        </label>
        <textarea
          id={inputId}
          ref={input}
          rows={3}
          value={text}
          placeholder={t("agent.composer.placeholder")}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          className="w-full resize-none border-0 bg-transparent p-0 leading-relaxed outline-none placeholder:text-text-subtle"
        />
        <div className="mt-1.5 flex items-center gap-2">
          {live ? (
            <Badge tone="info">{t(`agent.state.${live.state}`)}</Badge>
          ) : (
            <span className="text-xs text-text-subtle">{t("studio.sendHint")}</span>
          )}
          <span className="flex-1" />
          {live ? (
            <Button variant="danger" onClick={() => void agent.getState().stop()}>
              {t("agent.stop")}
            </Button>
          ) : (
            <button
              type="button"
              aria-label={t("agent.send")}
              title={t("agent.send")}
              disabled={busy || text.trim() === ""}
              onClick={() => void send()}
              className="press flex h-7 w-7 items-center justify-center rounded-md bg-accent text-text-on-accent hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Glyph name="arrow" size={16} />
            </button>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => void bridge.navigate("view")}
        className="mb-1.5 min-h-6 self-center rounded-sm px-2 text-xs text-text-muted underline-offset-2 hover:text-text hover:underline"
      >
        {t(simple ? "view.showMore" : "view.showLess")}
      </button>
    </div>
  );
}
