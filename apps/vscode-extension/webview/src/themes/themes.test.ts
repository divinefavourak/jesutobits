/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { contrast, STUDIO_PALETTES } from "./studio-palettes";

interface Theme {
  name: string;
  colors: Record<string, string>;
  tokenColors: { scope: string[]; settings: { foreground: string } }[];
}

const themes = Object.values(
  import.meta.glob<Theme>("../../../themes/*.json", { eager: true, import: "default" }),
);

/** `#rrggbbaa` drawn over an opaque colour. */
function over(color: string, base: string): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  const alpha = color.length === 9 ? channel(color, 7) / 255 : 1;
  return `#${[1, 3, 5]
    .map((i) => Math.round(channel(color, i) * alpha + channel(base, i) * (1 - alpha)))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Text colour -> the backgrounds Jesutobits' panels put it on. */
const PLAIN = ["sideBar.background", "editor.background", "input.background"];
const TEXT: Record<string, string[]> = {
  foreground: [
    ...PLAIN,
    "list.inactiveSelectionBackground",
    "list.activeSelectionBackground",
    "inputValidation.warningBackground",
    "inputValidation.errorBackground",
    "inputValidation.infoBackground",
    "diffEditor.insertedLineBackground",
    "diffEditor.removedLineBackground",
  ],
  descriptionForeground: [
    ...PLAIN,
    "inputValidation.warningBackground",
    "list.inactiveSelectionBackground",
  ],
  "input.placeholderForeground": ["input.background"],
  // The accent is also text: links, tabs, chips on its own soft tint.
  "button.background": [...PLAIN, "list.inactiveSelectionBackground"],
  "textLink.foreground": PLAIN,
  errorForeground: [...PLAIN, "inputValidation.errorBackground"],
  "editorWarning.foreground": [...PLAIN, "inputValidation.warningBackground"],
  "testing.iconPassed": [...PLAIN, "diffEditor.insertedLineBackground"],
};

it("covers every built-in theme", () => {
  expect(themes.map((theme) => theme.name).sort()).toEqual(
    STUDIO_PALETTES.map((palette) => palette.name).sort(),
  );
});

describe.each(themes.map((theme) => [theme.name, theme] as const))("%s", (_name, theme) => {
  const color = (key: string) => {
    const value = theme.colors[key];
    if (!value) throw new Error(`${theme.name} has no ${key}`);
    return value;
  };

  it("keeps text readable: at least 4.5:1 (WCAG AA)", () => {
    const low: string[] = [];
    const check = (label: string, text: string, background: string) => {
      const ratio = contrast(text, background);
      if (ratio < 4.5) low.push(`${label}: ${ratio.toFixed(2)}`);
    };
    for (const [text, backgrounds] of Object.entries(TEXT)) {
      for (const background of backgrounds) {
        for (const base of ["sideBar.background", "editor.background"]) {
          check(
            `${text} on ${background} over ${base}`,
            color(text),
            over(color(background), color(base)),
          );
        }
      }
    }
    for (const background of ["button.background", "button.hoverBackground"]) {
      check(`button text on ${background}`, color("button.foreground"), color(background));
    }
    for (const token of theme.tokenColors) {
      check(`code ${token.scope[0]}`, token.settings.foreground, color("editor.background"));
    }
    expect(low).toEqual([]);
  });

  it("keeps the focus ring visible: at least 3:1", () => {
    for (const background of PLAIN) {
      expect(contrast(color("focusBorder"), color(background))).toBeGreaterThanOrEqual(3);
    }
  });

  it("has the colours the theme picker shows", () => {
    const palette = STUDIO_PALETTES.find((entry) => entry.name === theme.name);
    expect(palette).toMatchObject({
      bg: color("sideBar.background"),
      panel: color("editor.background"),
      text: color("foreground"),
      accent: color("button.background"),
    });
  });
});
