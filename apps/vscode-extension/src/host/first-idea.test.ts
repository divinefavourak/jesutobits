import { describe, expect, it } from "vitest";
import { FirstIdeas, freeProjectName, suggestProjectName, type IdeaMemory } from "./first-idea.js";
import { projectNameProblem } from "./new-project.js";

/** globalState as it is after a reload: only what was written as JSON survives. */
function disk() {
  let saved = "{}";
  const open = (): IdeaMemory => ({
    get: (key) => (JSON.parse(saved) as Record<string, unknown>)[key],
    update: async (key, value) => {
      saved = JSON.stringify({ ...(JSON.parse(saved) as object), [key]: value });
    },
  });
  return { open };
}

const QUIZ = "file:///home/ada/Documents/Jesutobits%20Projects/Quiz";

describe("the first idea", () => {
  it("survives the reload that opening its folder causes, and is used once", async () => {
    const { open } = disk();
    await new FirstIdeas(open()).keep(QUIZ, "  Make a quiz about space ");
    // The window reloaded: a new extension host, a new FirstIdeas.
    expect(await new FirstIdeas(open()).take(QUIZ)).toBe("Make a quiz about space");
    expect(await new FirstIdeas(open()).take(QUIZ)).toBeUndefined();
  });

  it("goes to its own folder only", async () => {
    const ideas = new FirstIdeas(disk().open());
    await ideas.keep(QUIZ, "A quiz");
    await ideas.keep(`${QUIZ}%202`, "Another quiz");
    expect(await ideas.take("file:///home/ada/work")).toBeUndefined();
    expect(await ideas.take(QUIZ)).toBe("A quiz");
    expect(await ideas.take(`${QUIZ}%202`)).toBe("Another quiz");
  });

  it("keeps only the latest ideas, and ignores a damaged store", async () => {
    const memory = disk().open();
    const ideas = new FirstIdeas(memory);
    for (let i = 0; i < 12; i++) await ideas.keep(`f${i}`, `idea ${i}`);
    expect(await ideas.take("f0")).toBeUndefined();
    expect(await ideas.take("f11")).toBe("idea 11");
    await memory.update("jesutobits.firstIdeas", { not: "a list" });
    expect(await ideas.take("f10")).toBeUndefined();
  });
});

describe("a project's name from its idea", () => {
  it("keeps what the idea is about", () => {
    expect(suggestProjectName("Make me a quiz about space for my kids")).toBe("Quiz about space");
    expect(suggestProjectName("I want to build a habit tracker that emails me")).toBe(
      "Habit tracker",
    );
    expect(suggestProjectName("I\u2019d like a to-do list. It should be pink.")).toBe("To-do list");
    expect(suggestProjectName("snake")).toBe("Snake");
  });

  it("is always a name a folder can have", () => {
    for (const idea of [
      "",
      "   ",
      "???",
      "make a",
      "con",
      "a/b\\c: <d>",
      "../../etc",
      "x".repeat(500),
      "作一个关于太空的测验".repeat(20),
    ]) {
      expect(projectNameProblem(suggestProjectName(idea)), idea).toBeNull();
      expect(suggestProjectName(idea)).not.toMatch(/[/\\]/);
    }
  });

  it("adds a number when the name is taken", async () => {
    const taken = new Set(["Quiz", "Quiz 2"]);
    expect(await freeProjectName("Quiz", async (name) => taken.has(name))).toBe("Quiz 3");
    expect(await freeProjectName("Snake", async (name) => taken.has(name))).toBe("Snake");
  });
});
