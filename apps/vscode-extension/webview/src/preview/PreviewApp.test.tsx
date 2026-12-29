import {
  AppSettingsSchema,
  ErrorCodes,
  JesutobitsError,
  type PreviewStatus,
} from "@jesutobits/protocol";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { MockHostBridge } from "../host-bridge";
import { PreviewApp } from "./PreviewApp";
import { expectAccessible } from "../test/axe";

function setup(status: PreviewStatus) {
  const bridge = new MockHostBridge();
  const calls: string[] = [];
  bridge.handle("preview.get", () => status);
  bridge.handle("preview.start", () => {
    calls.push("start");
    return { ...status, state: "starting" as const };
  });
  render(<PreviewApp bridge={bridge} />);
  return { bridge, calls };
}

const STOPPED: PreviewStatus = {
  state: "stopped",
  strategy: null,
  url: null,
  detail: null,
  log: [],
};

describe("PreviewApp", () => {
  it("rests until the user starts it", async () => {
    const { calls } = setup(STOPPED);
    expect(await screen.findByRole("heading", { name: "Your preview is resting" })).toBeTruthy();
    expect(screen.getByText("Not running")).toBeTruthy();

    // One Start button, in the empty state; the toolbar has nothing to stop.
    const buttons = screen.getAllByRole("button", { name: /Start preview/ });
    expect(buttons).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Stop/ })).toBeNull();
    await userEvent.click(buttons[0]!);
    await waitFor(() => expect(calls).toEqual(["start"]));
  });

  it("shows the running app's real address and toggles Inspect", async () => {
    setup({
      state: "ready",
      strategy: "vite-react",
      url: "http://127.0.0.1:5173/",
      detail: null,
      log: [],
    });
    expect(await screen.findByText("127.0.0.1:5173")).toBeTruthy();
    expect(screen.getByTitle("Preview")).toBeTruthy();
    expect(screen.getByText("Your idea, in living colour")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Inspect" }));
    expect(screen.getByRole("button", { name: "Exit Inspect" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByText("Click something in your app to select it")).toBeTruthy();
  });

  it("explains a failed start in words", async () => {
    setup({ ...STOPPED, state: "failed", detail: "No dev script in package.json" });
    expect(
      await screen.findByRole("heading", { name: "The preview could not start" }),
    ).toBeTruthy();
    expect(screen.getByText(/No dev script in package.json/)).toBeTruthy();
  });

  it("says how far a start really is", async () => {
    setup({ ...STOPPED, state: "starting", stage: "waiting" });
    expect(await screen.findByText("Your app has started. Waiting for its page…")).toBeTruthy();
  });

  it("explains a known failure in plain words and hands it to the co-builder", async () => {
    const { bridge } = setup({
      ...STOPPED,
      state: "failed",
      problem: "not_installed",
      detail: "The dev server stopped (exit code 1).",
      log: ["sh: vite: not found"],
    });
    expect(await screen.findByText(/packages your app needs are not installed yet/)).toBeTruthy();
    expect(screen.getByText("The dev server stopped (exit code 1).")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Ask my co-builder to fix it" }));
    await waitFor(() => expect(bridge.composed).toHaveLength(1));
    expect(bridge.composed[0]).toContain("not installed yet");
    await expectAccessible();
  });

  it("names the program that is missing", async () => {
    setup({
      ...STOPPED,
      state: "failed",
      problem: "missing_program",
      program: "/opt/My Tools/run",
      command: "/opt/My Tools/run app.py",
    });
    expect(await screen.findByText(/Your app needs \/opt\/My Tools\/run, which/)).toBeTruthy();
  });

  it("offers help when nothing says how the project starts", async () => {
    const { bridge } = setup(STOPPED);
    bridge.handle("preview.start", () => {
      throw new JesutobitsError(ErrorCodes.previewUnavailable, "No start script");
    });
    await userEvent.click(await screen.findByRole("button", { name: /Start preview/ }));
    expect(await screen.findByText(/do not know how to start this project/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Ask my co-builder to fix it" })).toBeTruthy();
  });

  it("keeps the start command out of the simple view until a start fails", async () => {
    const { bridge } = setup(STOPPED);
    expect(await screen.findByText("Start it another way")).toBeTruthy();
    act(() => bridge.changeSettings(AppSettingsSchema.parse({ view: "simple" })));
    expect(screen.queryByText("Start it another way")).toBeNull();
  });

  it("starts a project with the command the user types, split into argv", async () => {
    const bridge = new MockHostBridge();
    const sent: unknown[] = [];
    bridge.handle("preview.get", () => STOPPED);
    bridge.handle("preview.start", (params) => {
      sent.push(params);
      return { ...STOPPED, state: "starting" as const, strategy: "command" as const };
    });
    render(<PreviewApp bridge={bridge} />);

    await userEvent.click(await screen.findByText("Start it another way"));
    await userEvent.type(screen.getByLabelText("Start command"), 'python "my app.py" --debug');
    await userEvent.click(screen.getByRole("button", { name: "Start with this command" }));

    await waitFor(() => expect(sent).toEqual([{ command: ["python", "my app.py", "--debug"] }]));
  });

  it("shows a page-less program's output and what it runs", async () => {
    setup({
      state: "running",
      strategy: "command",
      command: "go run .",
      url: null,
      detail: null,
      log: ["tick 1", "tick 2"],
    });
    expect(
      await screen.findByRole("heading", { name: "Running, with no page to show" }),
    ).toBeTruthy();
    expect(screen.getByRole("region", { name: "Output" }).textContent).toContain("tick 2");
    expect(screen.getByText("Runs go run .")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Stop/ })).toBeTruthy();
  });

  it("labels a static site", async () => {
    setup({
      state: "ready",
      strategy: "static",
      command: ".",
      url: "http://127.0.0.1:4000/",
      detail: null,
      log: [],
    });
    expect(await screen.findByText("Static site · live reload")).toBeTruthy();
  });

  it("has no accessibility violations at rest (NFR-011)", async () => {
    setup(STOPPED);
    await screen.findByRole("heading", { name: "Your preview is resting" });
    await expectAccessible();
  });
});
