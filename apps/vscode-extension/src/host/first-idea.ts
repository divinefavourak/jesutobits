// The first idea (UX_AND_INTERFACE.md section 3): from the words someone types to a project
// named after them, and across the window reload that opening its folder causes. Pure, so it
// is tested without VS Code.
import { projectFolderName, projectNameProblem } from "./new-project.js";

const FALLBACK_NAME = "My first project";
const MAX_WORDS = 5;
const MAX_NAME = 40;
/** Words people start an idea with that say nothing about it. */
const FILLER = new Set(
  "a an the my me us i i'd id we to please hi hello hey can could would you want like love need let's lets help make build create design write some new simple small little".split(
    " ",
  ),
);
/** Where the idea's name ends and its description begins. */
const DETAIL = new Set("that which who where with using for so and but because".split(" "));

/** A short project name from an idea: "Make me a quiz about space for kids" -> "Quiz about space". */
export function suggestProjectName(idea: string): string {
  const words = (idea.trim().split(/[\n.!?;:,]/)[0] ?? "")
    .replace(/[<>:"/\\|?*]/g, " ")
    .replaceAll("\u2019", "'")
    .split(/\s+/)
    .filter((word) => word !== "");
  while (words[0] !== undefined && FILLER.has(words[0].toLowerCase())) words.shift();
  const end = words.findIndex((word, index) => index > 0 && DETAIL.has(word.toLowerCase()));
  const kept = words.slice(0, end === -1 ? MAX_WORDS : Math.min(end, MAX_WORDS));
  let name = "";
  for (const word of kept) {
    const longer = name === "" ? [...word].slice(0, MAX_NAME).join("") : `${name} ${word}`;
    if (longer.length > MAX_NAME) break;
    name = longer;
  }
  name = projectFolderName(name.charAt(0).toUpperCase() + name.slice(1));
  return projectNameProblem(name) === null ? name : FALLBACK_NAME;
}

/** `name`, or `name 2`, `name 3`... when it is taken. */
export async function freeProjectName(
  name: string,
  taken: (name: string) => Promise<boolean>,
): Promise<string> {
  const base = projectFolderName(name);
  for (let number = 1; number < 1000; number++) {
    const candidate = number === 1 ? base : `${base} ${number}`;
    if (!(await taken(candidate))) return candidate;
  }
  throw new Error(`There are too many projects called "${base}".`);
}

/** The part of VS Code's `Memento` (globalState) this needs. */
export interface IdeaMemory {
  get(key: string): unknown;
  update(key: string, value: unknown): Thenable<void>;
}

const IDEAS_KEY = "jesutobits.firstIdeas";
const MAX_IDEA = 8000;
/** Ideas whose folder was never opened again do not pile up. */
const MAX_KEPT = 10;

/**
 * Ideas waiting for their project's window. Opening a folder reloads the window (or opens
 * another), so the idea is stored under that folder and taken once, there only.
 */
export class FirstIdeas {
  readonly #memory: IdeaMemory;

  constructor(memory: IdeaMemory) {
    this.#memory = memory;
  }

  async keep(folder: string, idea: string): Promise<void> {
    const others = this.#all().filter(([key]) => key !== folder);
    await this.#save([...others, [folder, idea.trim().slice(0, MAX_IDEA)]]);
  }

  /** The idea for `folder`, removed before it is returned so it can never be sent twice. */
  async take(folder: string): Promise<string | undefined> {
    const all = this.#all();
    const idea = all.find(([key]) => key === folder)?.[1];
    if (idea === undefined) return undefined;
    await this.#save(all.filter(([key]) => key !== folder));
    return idea;
  }

  #all(): [string, string][] {
    const stored = this.#memory.get(IDEAS_KEY);
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (entry): entry is [string, string] =>
        Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string",
    );
  }

  async #save(ideas: [string, string][]): Promise<void> {
    await this.#memory.update(IDEAS_KEY, ideas.slice(-MAX_KEPT));
  }
}
