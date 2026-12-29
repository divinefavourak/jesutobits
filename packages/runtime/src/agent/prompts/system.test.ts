import { describe, expect, it } from "vitest";
import { systemPrompt } from "./system.js";

const base = {
  mode: "agent",
  workspaceKind: "project",
  restricted: false,
  environment: "ENV",
} as const;

describe("systemPrompt (AGENT_HARNESS.md section 9)", () => {
  it("fits its words to where the user is starting from", () => {
    expect(systemPrompt({ ...base, experience: "new" })).toContain("new to programming");
    expect(systemPrompt({ ...base, experience: "some" })).toContain("still learning");
    expect(systemPrompt({ ...base, experience: "pro" })).toContain("be concise");
    expect(systemPrompt({ ...base, experience: null })).toBe(systemPrompt(base));
  });

  it("changes only the words: every rule stays, for every level", () => {
    const rules = systemPrompt(base).replace("ENV", "").trim();
    for (const experience of ["new", "some", "pro"] as const) {
      expect(systemPrompt({ ...base, experience }).startsWith(rules)).toBe(true);
    }
  });

  it("asks for checks with run_command and never claims unchecked work is verified", () => {
    const prompt = systemPrompt(base);
    expect(prompt).toContain("run_command");
    expect(prompt).not.toContain("cannot run commands or tests");
    expect(prompt).toContain("not verified");
  });
});
