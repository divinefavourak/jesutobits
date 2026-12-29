import type { MethodParams, Project, Session } from "@jesutobits/protocol";
import { describe, expect, it, vi } from "vitest";
import { MockHostBridge } from "../host-bridge";
import { createWorkbench } from "./workbench-context";

const PROJECT: Project = {
  id: "prj_01JABCDEFGHJKMNPQRSTVWXYZ0",
  path: "/home/ada/Documents/Jesutobits Projects/Quiz",
  name: "Quiz",
  kind: "project",
  trust: "trusted",
  createdByJesutobits: true,
  lastOpenedAt: "2026-12-29T10:00:00.000Z",
  missing: false,
};
const SESSION: Session = {
  id: "ses_01JABCDEFGHJKMNPQRSTVWXYZ0",
  projectId: PROJECT.id,
  title: "New session",
  providerId: "openrouter",
  modelId: "test/model",
  createdAt: "2026-12-29T10:00:00.000Z",
  updatedAt: "2026-12-29T10:00:00.000Z",
  archived: false,
  costUsd: 0,
  inputTokens: 0,
  outputTokens: 0,
};
const IDEA = "Make a quiz about space";

function setup() {
  const bridge = new MockHostBridge();
  const sends: MethodParams<"agent.sendMessage">[] = [];
  bridge.handle("sessions.list", () => ({ sessions: [] }));
  bridge.handle("sessions.create", () => ({ session: SESSION }));
  bridge.handle("sessions.history", () => ({ events: [], next: null }));
  bridge.handle("agent.sendMessage", (params) => {
    sends.push(params);
    return { turnId: "turn_01JABCDEFGHJKMNPQRSTVWXYZ0" };
  });
  return { bridge, sends, workbench: createWorkbench(bridge) };
}

describe("the first idea in its project's window", () => {
  it("waits in the message box until the project is open, then is sent once", async () => {
    const { bridge, sends, workbench } = setup();
    bridge.requestCompose(IDEA, true);
    expect(workbench.ui.getState().draft).toBe(IDEA);
    expect(sends).toHaveLength(0);

    bridge.openProject(PROJECT);
    await vi.waitFor(() => expect(sends).toHaveLength(1));
    expect(sends[0]).toMatchObject({ sessionId: SESSION.id, text: IDEA });
    expect(workbench.ui.getState().draft).toBe("");

    // A runtime restart opens the project again: nothing is sent twice.
    bridge.openProject(PROJECT);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sends).toHaveLength(1);
  });

  it("is the user's again once they change it", async () => {
    const { bridge, sends, workbench } = setup();
    bridge.requestCompose(IDEA, true);
    workbench.ui.getState().setDraft(`${IDEA}, with a timer`);
    bridge.openProject(PROJECT);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sends).toHaveLength(0);
    expect(workbench.ui.getState().draft).toBe(`${IDEA}, with a timer`);
  });

  it("comes back to the message box when it cannot be sent", async () => {
    const { bridge, workbench } = setup();
    bridge.handle("agent.sendMessage", () => {
      throw new Error("Offline");
    });
    bridge.requestCompose(IDEA, true);
    bridge.openProject(PROJECT);
    await vi.waitFor(() => expect(workbench.agent.getState().error).toBe("Offline"));
    await vi.waitFor(() => expect(workbench.ui.getState().draft).toBe(IDEA));
  });

  it("never sends text that only fills the message box", async () => {
    const { bridge, sends } = setup();
    bridge.openProject(PROJECT);
    bridge.requestCompose("About the <button>: ");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sends).toHaveLength(0);
  });
});
