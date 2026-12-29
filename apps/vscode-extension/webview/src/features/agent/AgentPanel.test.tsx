import {
  AppSettingsSchema,
  ErrorCodes,
  JesutobitsError,
  type MethodParams,
  type Project,
  type RuntimeEventBase,
  type Session,
} from "@jesutobits/protocol";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockHostBridge } from "../../host-bridge";
import { createWorkbench, WorkbenchProvider } from "../../state/workbench-context";
import { OPENROUTER_REF } from "./agent-store";
import { AgentPanel } from "./AgentPanel";
import {
  at,
  CALL_ID,
  fileChange,
  modelStepCompleted,
  SESSION_ID,
  summary,
  toolCompleted,
  toolStarted,
  TURN_ID,
  turnCompleted,
  turnStarted,
} from "./test-events";
import { expectAccessible } from "../../test/axe";

const PROJECT: Project = {
  id: "prj_01JABCDEFGHJKMNPQRSTVWXYZ0",
  path: "c:\\work\\habits",
  name: "habits",
  kind: "project",
  trust: "trusted",
  createdByJesutobits: false,
  lastOpenedAt: "2026-10-20T10:00:00.000Z",
  missing: false,
};

const SESSION: Session = {
  id: SESSION_ID,
  projectId: PROJECT.id,
  title: "First session",
  providerId: "openrouter",
  modelId: "openai/gpt-5",
  createdAt: at(0),
  updatedAt: at(10),
  archived: false,
  costUsd: 0,
  inputTokens: 0,
  outputTokens: 0,
};

interface PanelOptions {
  history?: RuntimeEventBase[];
  /** False leaves the credential store empty, for the no-key notice. */
  withKey?: boolean;
  /** The simple view (ADR-0016). */
  simple?: boolean;
}

async function setupPanel(options: PanelOptions = {}) {
  const bridge = new MockHostBridge();
  if (options.simple) bridge.changeSettings(AppSettingsSchema.parse({ view: "simple" }));
  bridge.handle("sessions.list", () => ({ sessions: [SESSION] }));
  bridge.handle("sessions.history", () => ({ events: options.history ?? [], next: null }));

  const sends: Array<MethodParams<"agent.sendMessage">> = [];
  bridge.handle("agent.sendMessage", (params) => {
    sends.push(params);
    return { turnId: TURN_ID };
  });
  const cancels: Array<MethodParams<"agent.cancelTurn">> = [];
  bridge.handle("agent.cancelTurn", (params) => {
    cancels.push(params);
    return {};
  });

  if (options.withKey !== false) {
    bridge.storeSecret(OPENROUTER_REF, "sk-or-test-not-real");
  }

  const workbench = createWorkbench(bridge);
  bridge.openProject(PROJECT);
  await vi.waitFor(() => {
    expect(workbench.agent.getState().activeSessionId).toBe(SESSION_ID);
    expect(workbench.agent.getState().loadingHistory).toBe(false);
  });

  render(
    <WorkbenchProvider value={workbench}>
      <AgentPanel />
    </WorkbenchProvider>,
  );
  return { bridge, workbench, sends, cancels };
}

const completedTurn = (): RuntimeEventBase[] => [
  turnStarted({ seq: 1, text: "Make the title bold" }),
  modelStepCompleted({ seq: 2, step: 0, text: "Here is **bold** text." }),
  turnCompleted({ seq: 3, summary: summary() }),
];

const turnWithTools = (): RuntimeEventBase[] => [
  turnStarted({ seq: 1, text: "Fix the tests" }),
  toolStarted({ seq: 2, callId: CALL_ID, category: "editing", summary: "Editing src/a.ts" }),
  toolCompleted({
    seq: 3,
    callId: CALL_ID,
    ok: true,
    durationMs: 1_200,
    summary: "Edited src/a.ts (+2 −1)",
    diff: [fileChange({ path: "src/a.ts" })],
  }),
  toolStarted({
    seq: 4,
    callId: "call_01JAB2C3D4E5F6G7H8J9K0M1N8",
    category: "testing",
    tool: "run_command",
    summary: "Running the tests",
  }),
  toolCompleted({
    seq: 5,
    callId: "call_01JAB2C3D4E5F6G7H8J9K0M1N8",
    tool: "run_command",
    ok: false,
    durationMs: 800,
    summary: "Tests failed",
    error: { code: "process_failed", message: "Exit code 1", retryable: false },
  }),
  turnCompleted({ seq: 6, summary: summary({ files: [fileChange({ path: "src/a.ts" })] }) }),
];

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

describe("AgentPanel (UX_AND_INTERFACE.md section 6)", () => {
  it("shows the user's message, the assistant's Markdown and the turn summary", async () => {
    await setupPanel({ history: completedTurn() });

    expect(screen.getByText("Make the title bold")).toBeTruthy();
    const strong = screen.getByText("bold");
    expect(strong.tagName).toBe("STRONG");
    expect(screen.getByText("No files changed")).toBeTruthy();
  });

  it("lists tool rows in the Timeline tab and filters them by changes and errors", async () => {
    await setupPanel({ history: turnWithTools() });

    await userEvent.click(screen.getByRole("tab", { name: /^Activity/ }));

    expect(screen.getByText("Edited src/a.ts (+2 −1)")).toBeTruthy();
    expect(screen.getByText("Tests failed")).toBeTruthy();

    await userEvent.click(screen.getByRole("radio", { name: "Changes" }));
    expect(screen.getByText("Edited src/a.ts (+2 −1)")).toBeTruthy();
    expect(screen.queryByText("Tests failed")).toBeNull();

    await userEvent.click(screen.getByRole("radio", { name: "Errors" }));
    expect(screen.getByText("Tests failed")).toBeTruthy();
    expect(screen.queryByText("Edited src/a.ts (+2 −1)")).toBeNull();

    await userEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(screen.getByText("Edited src/a.ts (+2 −1)")).toBeTruthy();
    expect(screen.getByText("Tests failed")).toBeTruthy();
  });

  it("sends on Ctrl+Enter, not on plain Enter", async () => {
    const { sends } = await setupPanel({ history: completedTurn() });
    const composer = screen.getByLabelText("Message to the agent");

    await userEvent.type(composer, "Change the title");
    await userEvent.keyboard("{Enter}");
    expect(sends).toHaveLength(0);

    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(sends).toHaveLength(1));
    expect(sends[0]).toEqual({
      sessionId: SESSION_ID,
      text: "Change the title",
      mode: "agent",
    });
  });

  it("replaces Send with Stop while a turn is live, and Stop cancels that turn", async () => {
    const { cancels } = await setupPanel({
      history: [turnStarted({ seq: 1, text: "Hello" })],
    });

    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));

    await waitFor(() => expect(cancels).toHaveLength(1));
    expect(cancels[0]).toEqual({ turnId: TURN_ID });
  });

  it("offers Sign in with OpenRouter when no key is stored, and hides the banner after", async () => {
    const { bridge } = await setupPanel({ withKey: false });
    bridge.nextPromptedKey = "sk-or-test-not-real";

    expect(await screen.findByText(/No OpenRouter API key is stored/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Sign in with OpenRouter" }));

    await waitFor(async () => expect(await bridge.secrets.exists(OPENROUTER_REF)).toBe(true));
    await waitFor(() => expect(screen.queryByText(/No OpenRouter API key is stored/)).toBeNull());
    expect(document.body.textContent).not.toContain("sk-or-test-not-real");
  });

  it("switches the store's mode from the Agent/Ask radio group", async () => {
    const { workbench } = await setupPanel({ history: completedTurn() });

    const group = screen.getByRole("radiogroup", { name: "Mode" });
    await userEvent.click(within(group).getByRole("radio", { name: "Ask" }));
    expect(workbench.agent.getState().mode).toBe("ask");

    await userEvent.click(within(group).getByRole("radio", { name: "Agent" }));
    expect(workbench.agent.getState().mode).toBe("agent");
  });

  it("sends the user to the default-model setting when no model is chosen", async () => {
    const { bridge } = await setupPanel({ history: completedTurn() });
    bridge.handle("agent.sendMessage", () => {
      throw new JesutobitsError(
        ErrorCodes.providerNoModel,
        "Choose a default model for the agent first.",
        {
          userAction: "open_settings",
        },
      );
    });

    await userEvent.type(screen.getByLabelText("Message to the agent"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Choose a default model");

    await userEvent.click(within(alert).getByRole("button", { name: "Open settings" }));
    expect(bridge.openedSettings).toEqual(["jesutobits.providers.openrouter.defaultModel"]);
  });

  it("offers the key prompt when OpenRouter rejects the key", async () => {
    const { bridge } = await setupPanel({ history: completedTurn() });
    bridge.handle("agent.sendMessage", () => {
      throw new JesutobitsError(ErrorCodes.providerAuth, "OpenRouter did not accept the API key.", {
        userAction: "open_settings",
      });
    });
    bridge.nextPromptedKey = "sk-or-new-not-real";

    await userEvent.type(screen.getByLabelText("Message to the agent"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Paste a key instead" }));

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(document.body.textContent).not.toContain("sk-or-new-not-real");
  });

  it("offers Sign in with OpenRouter when the key is missing", async () => {
    const { bridge } = await setupPanel({ history: completedTurn() });
    bridge.handle("agent.sendMessage", () => {
      throw new JesutobitsError(ErrorCodes.providerNoCredentials, "No OpenRouter API key.", {
        userAction: "open_settings",
      });
    });
    const signIns = vi.spyOn(bridge.secrets, "signIn");
    bridge.nextPromptedKey = "sk-or-minted-not-real";

    await userEvent.type(screen.getByLabelText("Message to the agent"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Sign in with OpenRouter" }));

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(signIns).toHaveBeenCalledWith("provider:openrouter:default");
    expect(document.body.textContent).not.toContain("sk-or-minted-not-real");
  });

  it("offers Open Folder and New Project when no project is open", async () => {
    const { bridge } = await setupPanel({ history: completedTurn() });
    bridge.handle("agent.sendMessage", () => {
      throw new JesutobitsError(
        ErrorCodes.fsNoProject,
        "Open a folder or start a new project first.",
      );
    });

    await userEvent.type(screen.getByLabelText("Message to the agent"), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Open Folder" }));
    await userEvent.click(within(alert).getByRole("button", { name: "New Project" }));
    expect(bridge.projectStarts).toEqual(["open", "new"]);
  });

  it("has no accessibility violations on either tab (NFR-011)", async () => {
    await setupPanel({
      history: [turnStarted({ seq: 1 }), toolStarted({ seq: 2 }), toolCompleted({ seq: 3 })],
    });
    await expectAccessible();
    await userEvent.click(screen.getByRole("tab", { name: /^Activity/ }));
    await expectAccessible();
  });

  it("moves between tabs with the arrow keys, as one Tab stop (UX 10)", async () => {
    await setupPanel();
    const build = screen.getByRole("tab", { name: /^Build/ });
    const activity = screen.getByRole("tab", { name: /^Activity/ });
    expect([build.tabIndex, activity.tabIndex]).toEqual([0, -1]);
    build.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(activity);
    expect(activity.getAttribute("aria-selected")).toBe("true");
    await userEvent.keyboard("{Home}");
    expect(build.getAttribute("aria-selected")).toBe("true");
  });
});

describe("AgentPanel chat flow", () => {
  it("shows a sent message at once, and only once when its turn starts", async () => {
    const { bridge } = await setupPanel();
    let accept: (value: { turnId: string }) => void = () => undefined;
    bridge.handle("agent.sendMessage", () => new Promise((resolve) => (accept = resolve)));

    const composer = screen.getByLabelText<HTMLTextAreaElement>("Message to the agent");
    await userEvent.type(composer, "Make a quiz{Control>}{Enter}{/Control}");
    expect(composer.value).toBe("");
    expect(screen.getByText("Make a quiz")).toBeTruthy();
    expect(screen.getByText("Sending…")).toBeTruthy();

    await act(async () => {
      bridge.emitEvent(turnStarted({ seq: 1, text: "Make a quiz" }));
      accept({ turnId: TURN_ID });
    });
    expect(screen.getAllByText("Make a quiz")).toHaveLength(1);
    expect(screen.queryByText("Sending…")).toBeNull();
  });

  it("puts the words back in the box when sending fails, before anything typed since", async () => {
    const { bridge } = await setupPanel();
    let refuse: (error: Error) => void = () => undefined;
    bridge.handle("agent.sendMessage", () => new Promise((_, reject) => (refuse = reject)));

    const composer = screen.getByLabelText<HTMLTextAreaElement>("Message to the agent");
    await userEvent.type(composer, "Make a quiz{Control>}{Enter}{/Control}");
    await userEvent.type(composer, "and a timer");
    await act(async () => refuse(new Error("Offline")));

    expect((await screen.findByRole("alert")).textContent).toContain("Offline");
    expect(composer.value).toBe("Make a quiz\n\nand a timer");
    expect(screen.queryByText("Sending…")).toBeNull();
  });

  it("follows new text at the end, and leaves someone reading further up alone", async () => {
    const { bridge } = await setupPanel({ history: completedTurn() });
    const chat = screen.getByRole("tabpanel");
    let height = 1000;
    Object.defineProperty(chat, "scrollHeight", { get: () => height });
    Object.defineProperty(chat, "clientHeight", { get: () => 300 });
    const grow = (seq: number) => {
      height += 500;
      act(() => bridge.emitEvent(modelStepCompleted({ seq, step: seq, text: `Part ${seq}` })));
    };

    grow(4);
    expect(chat.scrollTop).toBe(1500);
    expect(screen.queryByRole("button", { name: "Jump to latest" })).toBeNull();

    chat.scrollTop = 200;
    act(() => void chat.dispatchEvent(new Event("scroll")));
    grow(5);
    expect(chat.scrollTop).toBe(200);

    await userEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
    expect(chat.scrollTop).toBe(2000);
    expect(screen.queryByRole("button", { name: "Jump to latest" })).toBeNull();
    expect(document.activeElement).toBe(chat);
  });
});

describe("AgentPanel in the simple view (ADR-0016)", () => {
  it("leaves out the mode switch, model, cost and Activity tab", async () => {
    await setupPanel({ history: turnWithTools(), simple: true });
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
    expect(screen.queryByRole("radiogroup", { name: "Mode" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/openai\/gpt-5|USD|tokens|tool calls/);
  });

  it("folds the steps into one line of what really happened, with the rows under Details", async () => {
    await setupPanel({ history: turnWithTools(), simple: true });
    expect(await screen.findByText("Changed 1 file · 1 step did not work")).toBeTruthy();
    expect(screen.queryByText("Edited src/a.ts (+2 −1)")).toBeNull();

    const details = screen.getByRole("button", { name: "Details" });
    expect(details.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(details);
    expect(details.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Edited src/a.ts (+2 −1)")).toBeTruthy();
    expect(screen.getByText("Tests failed")).toBeTruthy();
  });

  it("does not call a step the user refused a failure", async () => {
    await setupPanel({
      history: [
        turnStarted({ seq: 1 }),
        toolStarted({ seq: 2, callId: CALL_ID, tool: "run_command", category: "running" }),
        toolCompleted({
          seq: 3,
          callId: CALL_ID,
          tool: "run_command",
          ok: false,
          summary: "Denied",
          error: { code: "permission_denied", message: "The user said no", retryable: false },
        }),
        turnCompleted({ seq: 4, summary: summary() }),
      ],
      simple: true,
    });
    await screen.findByRole("button", { name: "Details" });
    expect(screen.queryByText(/did not work/)).toBeNull();
  });

  it("ends with what changed, never as tested without evidence, and offers See it and Undo", async () => {
    const { bridge } = await setupPanel({
      history: [
        turnStarted({ seq: 1 }),
        turnCompleted({
          seq: 2,
          summary: summary({ files: [fileChange()], verification: "unverified" }),
        }),
      ],
      simple: true,
    });
    expect(await screen.findByText("I changed 1 file")).toBeTruthy();
    expect(screen.getByText("Not tested yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "See it" }));
    expect(bridge.navigations).toEqual(["preview"]);
  });

  it("never leaves someone in Ask mode, which it has no switch for", async () => {
    const { bridge, workbench } = await setupPanel();
    act(() => workbench.agent.getState().setMode("ask"));
    act(() => bridge.changeSettings(AppSettingsSchema.parse({ view: "simple" })));
    await waitFor(() => expect(workbench.agent.getState().mode).toBe("agent"));
  });

  it("says when the agent stopped, and offers a restart", async () => {
    const { bridge } = await setupPanel({ simple: true });
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => bridge.setStatus({ status: "failed", detail: "exited" }));
    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("button", { name: "Restart" })).toBeTruthy();
  });

  it("sends on Enter; Shift+Enter adds a line", async () => {
    const { sends } = await setupPanel({ history: completedTurn(), simple: true });
    const composer = screen.getByLabelText("Message to the agent");
    await userEvent.type(composer, "One{Shift>}{Enter}{/Shift}two");
    expect(sends).toHaveLength(0);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sends).toHaveLength(1));
    expect(sends[0]).toMatchObject({ text: "One\ntwo" });
  });

  it("switches views from the panel, and is accessible", async () => {
    const { bridge } = await setupPanel({ history: turnWithTools(), simple: true });
    await expectAccessible();
    await userEvent.click(await screen.findByRole("button", { name: "Show more detail" }));
    expect(bridge.navigations).toEqual(["view"]);
  });
});
