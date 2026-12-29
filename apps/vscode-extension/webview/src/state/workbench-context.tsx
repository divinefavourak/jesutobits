import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createAgentStore, type AgentState, type AgentStore } from "../features/agent/agent-store";
import type { HostBridge } from "../host-bridge";
import { createProjectStore, type ProjectState, type ProjectStore } from "./project-store";
import { createUiStore, type UiState, type UiStore } from "./ui-store";

/** What every panel view needs: the bridge to the extension and the stores built on it. */
export interface Workbench {
  bridge: HostBridge;
  projects: ProjectStore;
  ui: UiStore;
  agent: AgentStore;
}

/** Builds the stores once, outside React, so StrictMode's double render cannot subscribe twice. */
export function createWorkbench(bridge: HostBridge): Workbench {
  const projects = createProjectStore(bridge);
  const workbench = {
    bridge,
    projects,
    ui: createUiStore(bridge),
    agent: createAgentStore(bridge, projects),
  };
  bridge.onCompose(({ text, send }) => {
    if (send) sendWhenOpen(workbench, text);
  });
  return workbench;
}

/**
 * Sends a first idea once its project is open. Until then it waits in the message box, where
 * the UI store put it: visible, never lost, and the user's again as soon as they change it.
 */
function sendWhenOpen({ projects, ui, agent }: Workbench, text: string): void {
  let waiting = true;
  const attempt = () => {
    if (!waiting) return;
    const edited = ui.getState().draft !== text;
    const open = projects.getState().active !== null && agent.getState().sessions !== null;
    if (!edited && !open) return;
    waiting = false;
    for (const stop of stops) stop();
    if (edited) return;
    ui.getState().setDraft("");
    void agent
      .getState()
      .send(text)
      .then((sent) => sent || ui.getState().compose(text));
  };
  const stops = [ui.subscribe(attempt), projects.subscribe(attempt), agent.subscribe(attempt)];
  attempt();
}

const WorkbenchContext = createContext<Workbench | null>(null);

export const WorkbenchProvider = WorkbenchContext.Provider;

export function useWorkbench(): Workbench {
  const workbench = useContext(WorkbenchContext);
  if (!workbench) throw new Error("useWorkbench outside WorkbenchProvider");
  return workbench;
}

/** A slice of the project store; return primitives or stable references from `select`. */
export function useProjects<T>(select: (state: ProjectState) => T): T {
  return useStore(useWorkbench().projects, select);
}

export function useUi<T>(select: (state: UiState) => T): T {
  return useStore(useWorkbench().ui, select);
}

export function useAgent<T>(select: (state: AgentState) => T): T {
  return useStore(useWorkbench().agent, select);
}
