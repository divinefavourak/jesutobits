# ADR-0016: A simple view for people new to coding

- **Status:** Accepted
- **Date:** 2026-12-29
- **Related:** ADR-0015, FR-001, FR-055, NFR-011, docs/UX_AND_INTERFACE.md sections 1, 3, 4 and 6, docs/AGENT_HARNESS.md section 9

## Context

Jesutobits is meant to welcome people who have never coded, but everyone saw the same screens: sessions, Agent and Ask modes, model ids, tokens, tool inputs and VS Code's whole window. The welcome popup asked "Where are you starting from?" and nothing read the answer. The maintainer reported that beginners did not understand most of it.

## Decision

1. **Two views of one app: simple and full.** `jesutobits.view` is `auto`, `simple` or `full`. `auto` follows the welcome popup's answer: "Just getting started" and "Finding my feet" get the simple view; "I know my way around", or no answer, gets the full one, so existing users see no change.
2. **The simple view changes what is shown, never what is allowed.** The permission broker, the default preset, limits and approval cards' exact action are the same in both.
3. **Folded, not removed.** In the agent panel, tool calls become one line built from real events, and **Details** on each reply shows every row. A button in the panel switches views at any time.
4. **Plain words are variants of the same messages.** `simple.<key>` in `messages.en.ts` replaces `<key>` in the simple view; a test keeps developer words out.
5. **The agent fits its words to the user.** The answer goes to the runtime (`experience`) and adds one paragraph to the system prompt. It is added after the rules and changes none of them.
6. **The window follows.** The extension sets the `jesutobits.simple` context key; the Jesutobits app's core (`jesutobits-ide`) uses it to show the agent and preview first. It writes no user settings to do so.

## Alternatives considered

| Option | Why not |
|---|---|
| One simpler app for everyone | Experienced users lose the model, cost and steps they rely on |
| Everyone starts simple | Changes the app under existing users |
| A separate beginner app | Two interfaces to keep working and accessible |

## Consequences

- Panels must be checked in both views, for accessibility too.
- New developer-facing text needs a plain variant when the simple view shows it.

## Revisit trigger

Watching people new to coding use it: if they often open Details or switch to the full view, the simple view hides something they need.
