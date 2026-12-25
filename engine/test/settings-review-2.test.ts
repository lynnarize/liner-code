// What a look over the second half of Settings found on 2026-12-25 (Agent tools, Agents and modes, Projects and git,
// Computers and devices, MCP and add-ons), each read from the source as written, as the other ui tests do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CONFIRM_SETTLE, confirmPress } from "../../ui/src/app/confirm.ts";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
const part = (s: string, from: string, to: string) => {
  assert.ok(s.includes(from) && s.includes(to), `${from} … ${to}`);
  return s.slice(s.indexOf(from), s.indexOf(to, s.indexOf(from)));
};

test("A task default is said to be new only once it is saved, so a save that fails says that and nothing else", () => {
  assert.match(ui("Modes.tsx"), /const setDefault = \(m: SessionMode\) => void rpc\("settings\.save", \{ defaultMode: m \}\)\.then\(\(\) => toast\([^)]*\)[^)]*\)\)\.catch\(fail\);/);
});

test("Writers work in says that no two edit one file only while each has a copy", () => {
  const crew = ui("Agentic.tsx");
  assert.match(crew, /const apart = c\.settings\.swarmWorkspace !== "inherit";/);
  assert.match(crew, /note=\{apart \? "So no two edit one file\." : "Two may edit one file at once\."\}/);
});

test("Trusted says that it never asks first, and what Claude Code pays with says that Anthropic asks for a key", () => {
  assert.match(ui("settings/LinerMcp.tsx"), /const LEVEL_HINT[^\n]*trusted: "Never asks you first"/);
  assert.match(ui("settings/AgentTools.tsx"), /title="Claude Code pays with"[^\n]*Anthropic asks apps built on its Agent SDK to use an API key\./);
});

test("A double-click on a tool's Remove or a computer's Forget only asks: the second click never does it", () => {
  const tools = ui("settings/AgentTools.tsx");
  assert.match(tools, /const sure = useConfirm\(\);/);
  assert.match(tools, /onAct=\{\(\) => sure\.press\(remove\)\}/);
  const forget = part(ui("settings/Computers.tsx"), "function Forget(", "computers.forget");
  assert.match(forget, /confirmPress\(sure, performance\.now\(\), undefined, Infinity\) === "do" && forget\(\)/);
  assert.match(ui("settings/Computers.tsx"), /<SmallButton danger onClick=\{press\}>/);
  // Forget's question stays as long as the list takes to read, and still doesn't count a double-click.
  assert.equal(confirmPress(1000, 1000 + CONFIRM_SETTLE - 1, undefined, Infinity), "wait");
  assert.equal(confirmPress(1000, 1000 + 60_000, undefined, Infinity), "do");
});

test("The setup script's row names LINER_WORKTREE_PORT_OFFSET, which the script needs and the engine sets", () => {
  assert.match(ui("settings/Projects.tsx"), /title="Run \.liner\/worktree-setup\.sh"[^\n]*LINER_WORKTREE_PORT_OFFSET/);
  assert.match(readFileSync(fileURLToPath(new URL("../src/worktrees.ts", import.meta.url)), "utf8"), /LINER_WORKTREE_PORT_OFFSET/);
});

test("Turn it on in Add an app finds From the internet by its id, so it opens in Indonesian too", () => {
  const mcp = ui("settings/LinerMcp.tsx");
  assert.match(mcp, /<div id=\{REACH_ID\}>\s*<SettingChoice<McpReach> title="From the internet"/);
  assert.match(mcp, /document\.getElementById\(REACH_ID\)\?\.querySelector<HTMLElement>\("\.lc-sel"\)/);
  assert.doesNotMatch(mcp, /\[aria-label[\^*$]?=/, "never by words that are translated");
});

test("A look at the code hosts that fails says so, with why and a way to look again, on the list and on each host's page", () => {
  const scm = ui("settings/SourceControl.tsx");
  const use = part(scm, "function useScm(", "function LookRow(");
  assert.match(use, /\.catch\(\(e\) => setFailed\(/);
  assert.match(use, /\.then\(\(t\) => \(setTools\(t\), setFailed\(null\)\)\)/, "a look that worked takes the words away");
  assert.match(use, /const wait = failed && !looking \? "Couldn’t look\." : "Looking…";/);
  assert.equal(scm.split('"Looking…"').length - 1, 1, "no page says Looking by itself");
  assert.match(scm, /<LookRow \{\.\.\.scm\} \/>/);
  assert.equal(scm.split("<LookRow {...scm} only />").length - 1, 3, "GitHub's page, the other hosts' and the ones with a key");
  assert.match(part(scm, "function LookRow(", "export function"), /onAct=\{\(\) => look\(true\)\}/);
});

test("From five computers on the picture is small cards in rows, with no way drawn between them, and never higher than 330", () => {
  const page = ui("settings/Computers.tsx");
  assert.match(page, /export const MANY = 5;/);
  const map = part(page, "function Map(", "function ByHand(");
  assert.match(map, /const many = cards >= MANY;/);
  assert.match(map, /\{!many && \(\s*<span className="lc-map-w"/);
  const css = ui("settings/computers.css");
  assert.match(css, /\.lc-map\.lc-map-many \{[^}]*display: grid;[^}]*max-height: 330px;[^}]*overflow: hidden auto;/);
});

test("A tool that isn't on this Mac says that in one line, with Install, and its command is on its page", () => {
  const tools = ui("settings/AgentTools.tsx");
  assert.match(tools, /const isMissing = [^\n]*!p\.available \|\| row\?\.checks\.some\(\(c\) => c\.id === "found" && c\.state === "failed"\)/, "gone since the engine looked counts too");
  assert.match(part(tools, "function sayOf(", "\n}"), /if \(isMissing\(p, row\)\) return \{ line: `Not on \$\{os\.here\}\.` \};/);
  assert.match(tools, /missing\.map\(\(p\) => \(\s*<ToolRow [^\n]*install=\{p\.install\} onOpen=/);
  assert.match(part(tools, "function ToolPage(", 'id === "antigravity"'), /title="Install it"[^\n]*<Mono>\{p\.install\}<\/Mono>/);
  // What went wrong with one that is here is one line on its row too, and whole on its page.
  assert.match(part(tools, "function ToolRow(", "\n}"), /said\.bad \? <span className="lc-at-bad" title=\{said\.line\}>/);
});
