// The Studio design's top-bar pieces as VS Code's own surfaces (ADR-0015): the permission
// level in the status bar, and New project in File > New File… and the Welcome page.
import { homedir } from "node:os";
import { join } from "node:path";
import type { PolicyPreset } from "@jesutobits/protocol";
import * as vscode from "vscode";
import { freeProjectName, suggestProjectName, type FirstIdeas } from "../host/first-idea.js";
import { projectFolderName, projectNameProblem } from "../host/new-project.js";

const PRESETS: readonly { id: PolicyPreset; label: string; detail: string }[] = [
  { id: "cautious", label: "Cautious", detail: "Asks before every edit and command." },
  { id: "balanced", label: "Balanced", detail: "Makes small edits, asks before commands." },
  {
    id: "autonomous",
    label: "Autonomous",
    detail: "Works within your limits, still asks before risky steps.",
  },
];

const PRESET_KEY = "agent.defaultPolicyPreset";

/** The default permission level in the status bar; a click changes it. */
export function registerPresetStatus(context: vscode.ExtensionContext): void {
  const item = vscode.window.createStatusBarItem(
    "jesutobits.preset",
    vscode.StatusBarAlignment.Left,
    -1,
  );
  item.name = "Jesutobits Permission Level";
  item.command = "jesutobits.choosePolicyPreset";
  const show = () => {
    const current = vscode.workspace.getConfiguration("jesutobits").get<string>(PRESET_KEY);
    const preset = PRESETS.find((entry) => entry.id === current) ?? PRESETS[1]!;
    item.text = `$(shield) ${preset.label}`;
    item.tooltip = `How often the agent checks with you, for projects without a level of their own: ${preset.detail} Click to change.`;
    item.show();
  };
  show();
  context.subscriptions.push(
    item,
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(`jesutobits.${PRESET_KEY}`)) show();
    }),
    vscode.commands.registerCommand("jesutobits.choosePolicyPreset", choosePreset),
  );
}

async function choosePreset(): Promise<void> {
  const settings = vscode.workspace.getConfiguration("jesutobits");
  const current = settings.get<string>(PRESET_KEY);
  const picked = await vscode.window.showQuickPick(
    PRESETS.map((preset) => ({
      label: preset.label,
      ...(preset.id === current && { description: "current" }),
      detail: preset.detail,
      id: preset.id,
    })),
    { title: "How much should I check with you?", placeHolder: "Choose a permission level" },
  );
  if (picked) await settings.update(PRESET_KEY, picked.id, vscode.ConfigurationTarget.Global);
}

/** Where new projects go unless the user picks another folder (FR-002). */
const projectsFolder = () => vscode.Uri.file(join(homedir(), "Documents", "Jesutobits Projects"));

/** New Project, and the welcome popup's way from an idea to a project. */
export function registerNewProject(ideas: FirstIdeas): vscode.Disposable[] {
  const suggest = async (idea: string, name?: string) => {
    const parent = projectsFolder();
    const wanted =
      name !== undefined && projectNameProblem(name) === null ? name : suggestProjectName(idea);
    const free = await freeProjectName(wanted, (candidate) =>
      exists(vscode.Uri.joinPath(parent, candidate)),
    );
    return { name: free, folder: vscode.Uri.joinPath(parent, free) };
  };
  return [
    vscode.commands.registerCommand("jesutobits.newProject", newProject),
    // For the welcome popup's last step: what the project would be called and where it goes.
    vscode.commands.registerCommand("jesutobits.suggestProject", async (idea: unknown) => {
      const { name, folder } = await suggest(typeof idea === "string" ? idea : "");
      return { name, path: folder.fsPath };
    }),
    /**
     * Creates the idea's project and keeps the idea for its window. `open: false` leaves
     * opening the returned folder to the caller (the app's core, which trusts it first).
     */
    vscode.commands.registerCommand(
      "jesutobits.startFromIdea",
      async (idea: unknown, options?: { name?: unknown; open?: unknown }) => {
        if (typeof idea !== "string" || idea.trim() === "") return undefined;
        const { folder } = await suggest(
          idea,
          typeof options?.name === "string" ? options.name : undefined,
        );
        await vscode.workspace.fs.createDirectory(folder);
        await ideas.keep(folder.toString(), idea);
        if (options?.open !== false) await openProjectFolder(folder);
        return folder.toString();
      },
    ),
  ];
}

/** Asks for a name, creates the project's folder and opens it (a user action, invariant 10). */
async function newProject(): Promise<void> {
  const folder = await askForProject();
  if (!folder) return;
  await vscode.workspace.fs.createDirectory(folder);
  await openProjectFolder(folder);
}

/** One question, the name. Where it goes is shown, with a button to choose another folder. */
function askForProject(): Promise<vscode.Uri | undefined> {
  const box = vscode.window.createInputBox();
  const elsewhere: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon("folder-opened"),
    tooltip: "Save it in another folder",
  };
  let parent = projectsFolder();
  const showPlace = () => (box.prompt = `It will be saved in ${parent.fsPath}`);
  box.title = "What is your project called?";
  box.placeholder = "My next big little idea";
  box.buttons = [elsewhere];
  box.ignoreFocusOut = true;
  showPlace();

  return new Promise((resolve) => {
    box.onDidChangeValue((value) => {
      // An empty box is where everyone starts, not a mistake.
      box.validationMessage = value === "" ? "" : (projectNameProblem(value) ?? "");
    });
    box.onDidTriggerButton(async () => {
      const chosen = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        openLabel: "Save it here",
      });
      if (chosen?.[0]) parent = chosen[0];
      showPlace();
      box.show();
    });
    box.onDidAccept(async () => {
      const problem = projectNameProblem(box.value);
      if (problem) {
        box.validationMessage = problem;
        return;
      }
      const name = projectFolderName(box.value);
      const folder = vscode.Uri.joinPath(parent, name);
      if (await exists(folder)) {
        box.validationMessage = `There is already a "${name}" there. Try another name.`;
        return;
      }
      resolve(folder);
      box.hide();
    });
    box.onDidHide(() => {
      resolve(undefined);
      box.dispose();
    });
    box.show();
  });
}

async function openProjectFolder(folder: vscode.Uri): Promise<void> {
  await vscode.commands.executeCommand("vscode.openFolder", folder, {
    forceNewWindow: (vscode.workspace.workspaceFolders?.length ?? 0) > 0,
  });
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}
