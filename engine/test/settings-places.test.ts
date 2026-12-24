// Settings' twelve places (ui/src/app/settings/places.ts): every old place still opens the part its settings went to, every place sits
// in one of the four groups, a search finds a setting on its new page and opens its part, and a page's row of jumps marks where you are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { partShown } from "../../ui/src/app/settings/part-shown.ts";
import { ARCHIVE_PAGE, findHits, findPlaces, firstOf, isInside, KEYBOARD_PAGE, MOVED, PAGE_IDS, partsNow, PLACES, placeOf } from "../../ui/src/app/settings/places.ts";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");
/** Everything a place's page is written in, to look for an anchor in. */
const pages = ["About", "Addons", "Agents", "AgentTools", "AppUpdates", "Computers", "Connections", "General", "Maintenance", "Projects", "ProjectsAndGit", "Worktrees"].map((f) => ui(`settings/${f}.tsx`)).join("\n");

test("There are twelve places, in four groups, in the approved map's order.", () => {
  assert.deepEqual(PLACES.map((p) => p.label), ["General", "Appearance", "Agent tools", "Agents and modes", "Permissions", "Vault", "Bots", "Projects and git", "Computers and devices", "MCP and add-ons", "Liner plan", "About and upkeep"]);
  const order = ["", "Agents", "Where work happens", "foot"];
  const groups = PLACES.map((p) => order.indexOf(p.group));
  assert.ok(groups.every((g) => g >= 0));
  assert.deepEqual(groups, [...groups].sort((a, b) => a - b), "each group's places sit together, in the groups' order");
  assert.deepEqual(PLACES.filter((p) => p.group === "foot").map((p) => p.id), ["plan", "about"]);
  assert.equal(new Set(PAGE_IDS).size, PAGE_IDS.length);
  const st = ui("Settings.tsx");
  for (const id of PAGE_IDS) {
    assert.match(st, new RegExp(`\\{page === "${id}" && `), `Settings draws ${id}`);
    assert.match(st, new RegExp(`  ${id}: <I\\.\\w+ \\/>,`), `${id} has an icon in the column`);
    assert.match(st, new RegExp(`  ${id}: ["\`][^"\`]+["\`],`), `${id} has a line under its title`);
  }
});

test("Every one of the sixteen places Settings had, and the fifteen before them, opens the part its settings moved to.", () => {
  const went: Record<string, { page: string; at?: string }> = {
    general: { page: "general" }, appearance: { page: "appearance" }, keyboard: { page: "general", at: KEYBOARD_PAGE }, tools: { page: "tools" }, agents: { page: "agents" }, fusion: { page: "agents", at: "fusion" }, permissions: { page: "permissions" },
    projects: { page: "projects" }, source: { page: "projects", at: "source" }, worktrees: { page: "projects", at: "worktrees" }, mcp: { page: "connections", at: "apps" }, computers: { page: "computers" }, addons: { page: "connections" },
    maintenance: { page: "about", at: "tidy" }, archive: { page: "about", at: ARCHIVE_PAGE }, about: { page: "about" },
    notifications: { page: "general", at: "notifications" }, models: { page: "tools" }, agentic: { page: "agents", at: "fusion" }, modes: { page: "agents", at: "modes" }, team: { page: "agents", at: "agents" }, safety: { page: "permissions" }, git: { page: "projects", at: "worktrees" }, updates: { page: "about", at: "updates" }, data: { page: "about", at: "data" },
    outside: { page: "connections", at: "apps" }, "liner-mcp": { page: "connections", at: "apps" }, sourcecontrol: { page: "projects", at: "source" }, "source-control": { page: "projects", at: "source" }, pictures: { page: "tools", at: "@pictures" }, computer: { page: "computers" }, "add-tool": { page: "tools", at: "add" }, cleanup: { page: "about", at: "cleanup" }, running: { page: "about", at: "running" }, headless: { page: "computers" }, environments: { page: "computers" }, environment: { page: "computers" },
  };
  for (const [was, now] of Object.entries(went)) assert.deepEqual(placeOf(was), now, was);
});

test("Every name the app asks Settings for is one it knows, so no link lands on General by mistake.", () => {
  const files = ["App.tsx", "Projects.tsx", "Models.tsx", "Home.tsx", "Session.tsx", "worklists-parts.tsx", "Dots.tsx", "Modes.tsx", "LoadWatch.tsx", "Updates.tsx", "bots/NewBot.tsx", "settings/AddEnvironment.tsx", "settings/Computers.tsx", "settings/LinerMcp.tsx", "design/Pictures.tsx", "design/panel/Pictures.tsx", "security/StartScan.tsx"].filter((f) => existsSync(fileURLToPath(new URL(`../../ui/src/app/${f}`, import.meta.url))));
  let seen = 0;
  for (const f of files) {
    for (const m of ui(f).matchAll(/"lc:open-settings", \{ detail: "([^"]+)" \}|openPlace\("([^"]+)"\)/g)) {
      const name = m[1] ?? m[2];
      seen++;
      assert.ok((PAGE_IDS as string[]).includes(name) || Object.hasOwn(MOVED, name), `${f} asks for "${name}", which Settings doesn't know`);
    }
  }
  assert.ok(seen >= 12, "the links weren't found");
});

test("Every part a name, a jump or a search opens is on the page: its group wears the anchor, or it is a page inside the place.", () => {
  const inside = [KEYBOARD_PAGE, ARCHIVE_PAGE, "@pictures"];
  const parts = [...Object.values(MOVED).flatMap((m) => (m.at ? [m.at] : [])), ...PLACES.flatMap((p) => (p.parts ?? []).map((x) => x.at))];
  for (const at of new Set(parts)) {
    if (isInside(at)) assert.ok(inside.includes(at), `${at} is no page inside a place`);
    else assert.ok(pages.includes(`anchor="${at}"`), `no group wears the anchor "${at}"`);
  }
  // Archive is a page inside, and its row on About and upkeep wears the same name for the jump.
  assert.match(ui("settings/About.tsx"), /anchor=\{ARCHIVE_PAGE\}/);
});

test("A name no place has, or none at all, opens General.", () => {
  assert.equal(placeOf("nowhere").page, "general");
  assert.equal(placeOf(undefined).page, "general");
  assert.equal(placeOf(42).page, "general");
  assert.equal(placeOf("constructor").page, "general", "a word every object has is no place");
});

test("Every moved name leads to a place that exists, and no place's own id is also an old name.", () => {
  for (const [was, to] of Object.entries(MOVED)) {
    assert.ok(PAGE_IDS.includes(to.page), `${was} → ${to.page}`);
    assert.ok(!PAGE_IDS.includes(was as never), `${was} is a place of its own`);
  }
});

/** The part a search opens, as "page" or "page/part". */
const opens = (q: string) => {
  const f = firstOf(q);
  return f ? (f.at ? `${f.page}/${f.at}` : f.page) : undefined;
};

test("A search finds settings on the page they moved to, and says which part of it.", () => {
  const where = (q: string) => findHits(q).flatMap((h) => (h.parts.length ? h.parts.map((p) => `${h.place.id}/${p.at}`) : [h.place.id]));
  assert.ok(where("dock").includes("general/notifications"), "Notifications' Dock count is in General");
  assert.ok(where("sounds").includes("general/notifications"));
  assert.ok(where("branch prefix").includes("projects/source"));
  assert.ok(where("pulled").includes("projects/source"));
  assert.ok(where("snapshot").includes("projects/worktrees"));
  assert.ok(where("soul").includes("agents/agents"));
  assert.ok(where("workshop").includes("agents/modes"));
  assert.ok(where("outside").includes("connections/apps"));
  assert.ok(where("engine log").includes("about/data"));
  assert.ok(where("endpoint").includes("tools"));
  for (const q of ["environments", "computers", "headless", "bot's computer", "pairing code", "awake", "keep keys", "ssh"]) assert.ok(where(q).includes("computers/computers"), q);
  for (const q of ["maintenance", "clean up", "disk", "battery", "running", "stop", "memory", "undo points", "engine logs", "carry on after a restart", "lid"]) assert.ok(where(q).includes("about/tidy"), q);
  for (const q of ["update all", "new versions"]) assert.ok(where(q).includes("about/updates"), q);
  for (const q of ["awake", "carry on after a restart", "lid"]) assert.ok(!findPlaces(q).some((p) => p.id === "general"), `${q} finds General, which doesn't hold it`);
  assert.equal(findPlaces("").length, PLACES.length, "no search shows every place");
  assert.ok(findHits("").every((h) => !h.parts.length), "and no parts under them");
  assert.deepEqual(findPlaces("zzzz"), []);
});

test("Every old place's own name, typed in Find a setting, opens the part it became.", () => {
  const typed: Record<string, string> = { "General": "general", "Appearance": "appearance", "Keyboard": "general/@keyboard", "Agent tools": "tools", "Agents and modes": "agents", "Fusion and review": "agents/fusion", "Permissions": "permissions", "Projects": "projects", "Source control & issues": "projects/source", "Worktrees": "projects/worktrees", "Liner MCP": "connections/apps", "Environments": "computers/computers", "Add-ons": "connections", "Maintenance": "about/tidy", "Archive": "about/@archive", "About and up": "about", "notifications": "general/notifications" };
  for (const [name, to] of Object.entries(typed)) assert.equal(opens(name), to, name);
  assert.equal(opens(""), undefined);
  assert.equal(opens("zzzz"), undefined);
});

test("The row of jumps marks the part you're at: the last one under it, the one you pressed while it can be seen, and the last at the page's end.", () => {
  const at = (...tops: number[]) => tops.map((top, i) => ({ at: "abc"[i], top }));
  const o = { line: 90, height: 600, end: false };
  assert.equal(partShown(at(130, 500, 900), o), "a", "before any reached the line, the first");
  assert.equal(partShown(at(-400, 60, 460), o), "b");
  assert.equal(partShown(at(-900, -300, 300), { ...o, end: true }), "c", "a short last part never reaches the line");
  assert.equal(partShown(at(-900, 200, 400), { ...o, end: true, pressed: "b" }), "b", "the one you pressed, not its neighbour");
  assert.equal(partShown(at(-900, 200, 400), { ...o, end: true, pressed: "a" }), "c", "one scrolled out of sight is let go");
  assert.equal(partShown([], o), undefined);
});

test("Settings opens over the app as a dialog that keeps the app's keys working, and the app under it takes none.", () => {
  const app = ui("App.tsx");
  assert.match(app, /className="lc-side" inert=\{settings \|\| undefined\}/, "the rail and the list under Settings take no focus");
  assert.match(app, /className="lc-paper"[^>]*inert=\{settings \|\| undefined\}/, "the page under Settings takes no focus");
  // Drawn while it shows and while it fades out (usePresence, the motion study of 2026-11-27).
  assert.match(app, /\{settingsLife\.mounted && \((?:\s*\/\/[^\n]*\n)+\s*<Boundary label="Settings"/, "Settings is drawn over the app, not in place of it");
  assert.match(app, /const settingsLife = usePresence\(settings, MOTION\.sheetOut\);/);
  const keys = ui("menu-keys.ts");
  assert.match(keys, /\[role='dialog'\]:not\(\.lc-st-sheet\)/, "⌘, ⌘K and ⌘N still work over Settings");
  const st = ui("Settings.tsx");
  assert.match(st, /className="lc-st-sheet" role="dialog" aria-modal="true"/);
  assert.match(st, /className="lc-st-side"/, "keymap.ts's settings context looks for .lc-st-side");
});

test("Settings opened at a group lands on it however often the jump runs, since it measures from the page's own scroll and not from where the view stands now.", () => {
  const src = ui("Settings.tsx");
  const at = src.indexOf('querySelector<HTMLElement>(`[data-anchor="${at.part}"]`)');
  assert.ok(at >= 0, "the jump to a group is not where it was");
  const jump = src.slice(at, src.indexOf("\n", src.indexOf("sc.scrollTop =", at)));
  // A second run (React runs a layout effect twice while developing) used to measure from the spot the first had scrolled to, find the group 16px down, and go back to the top.
  assert.match(jump, /sc\.scrollTop = el \? Math\.max\(0, sc\.scrollTop \+ el\.getBoundingClientRect\(\)\.top - sc\.getBoundingClientRect\(\)\.top - 16 - jumpsHeight\(sc\)\) : 0;/, "the jump measures from where the view stands, so running it again sends the page back to its top");
});

test("Carry on after a restart and Keep the Mac awake are with the upkeep, with their settings and defaults, and not in General.", () => {
  const general = ui("settings/General.tsx");
  assert.doesNotMatch(general, /continueAfterRestart|keepAwake/, "General still has a row that moved");
  const m = ui("settings/Maintenance.tsx");
  assert.match(m, /checked=\{s\.continueAfterRestart \?\? true\} onCheckedChange=\{\(continueAfterRestart\) => save\(\{ continueAfterRestart \}\)\}/, "Carry on after a restart keeps its setting and its default");
  assert.match(m, /checked=\{s\.keepAwake !== false\} onCheckedChange=\{\(keepAwake\) => save\(\{ keepAwake \}\)\}/, "Keep the Mac awake keeps its setting and its default");
});

test("Restore defaults on General says what it puts back, touches no other page's setting, and leaves a budget, a spending limit and the usage counts as you set them.", () => {
  const st = ui("Settings.tsx");
  const general = st.slice(st.indexOf("    general: () => {"), st.indexOf("    appearance: () =>"));
  const saved = [...(general.match(/save\(\{([^}]*)\}\)/)?.[1] ?? "").matchAll(/(\w+):/g)].map((m) => m[1]);
  assert.deepEqual(saved, ["notify", "badge", "menuBar"]);
  const page = ui("settings/General.tsx");
  for (const key of saved) assert.match(page, new RegExp(`save\\(\\{ ${key} \\}\\)`), `${key} is changed on another page`);
  assert.match(general, /feedback\.setEnabled\(false\);\s*setEnterMode\("queue"\);/);
  assert.match(st, /page === "general" \? "Restore the defaults for notifications, sounds and Enter"/);
});

test("The model picker's Add a tool opens Agent tools at its Add more group.", () => {
  assert.deepEqual(placeOf("add-tool"), { page: "tools", at: "add" });
  assert.match(ui("settings/AgentTools.tsx"), /<Section title="Add more" aside="All optional" anchor="add">/);
});

test("A project's page opens inside Projects and git, over its other parts, with its name in the crumbs, its own heading, and Escape back to the list.", () => {
  const st = ui("Settings.tsx");
  assert.match(st, /\{page === "projects" && <ProjectsAndGit open=\{tool\} onOpen=\{openTool\} heading=\{heading\} \/>\}/);
  assert.match(ui("settings/ProjectsAndGit.tsx"), /\{!inside && \(/, "source control and worktrees show under an open project");
  assert.match(st, /page === "projects" \? \(s\.projects\.find\(\(p\) => p\.id === tool\)\?\.name \?\? ""\)/, "the crumbs name the open project");
  // Archive draws its own head too, as its find field sits beside its title (settings/Archive.tsx).
  assert.match(st, /const ownHead = Boolean\(tool\) && !\(inside && inside\.line\);/, "a tool's, a project's and Archive's page draw their own head");
  assert.match(st, /\{!ownHead && \(/);
  assert.match(st, /if \(toolNow\.current\) return \(e\.preventDefault\(\), openTool\(null\)\);/, "Escape goes back to the list first");
  const pj = ui("settings/Projects.tsx");
  assert.match(pj, /if \(gone\) onOpen\(null\);/, "a project removed while its page is open goes back to the list");
  assert.match(pj, /rpc\("project\.relocate", \{ id: p\.id, path \}\)/, "a project whose folder is gone can be pointed at it again");
});

test("A part the page doesn't show yet has no jump and is not found: the map of where sessions run, before another computer is added.", () => {
  const computers = PLACES.find((p) => p.id === "computers")!;
  assert.deepEqual(partsNow(computers, { computers: 0 }).map((p) => p.at), ["computers", "new-on", "app-sessions"]);
  assert.deepEqual(partsNow(computers, { computers: 2 }).map((p) => p.at), ["computers", "new-on", "map", "app-sessions"]);
  assert.equal(firstOf("where sessions run", { computers: 0 })?.at === "map", false);
  assert.deepEqual(firstOf("where sessions run", { computers: 1 }), { page: "computers", at: "map" });
  // The row is drawn with the page, not a moment after, so a link to a part lands under it and not behind it.
  assert.match(ui("Settings.tsx"), /<Jumps parts=\{partsNow\(place, \{ computers \}\)\}/);
  assert.doesNotMatch(ui("settings/Jumps.tsx"), /MutationObserver|setThere/);
});
