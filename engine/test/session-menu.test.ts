/*
  The page's ··· menu (SessionTop.tsx), the session's only one since 2026-12-26: its rows in the drawing's order, what each reuses, what Copy
  takes, and that nothing of it reaches a session of another computer. The words it copies are worked out and the engine's part is run; the
  wiring is read as text. Run with `node --test engine/test/session-menu.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";
import { lastAnswer } from "../../ui/src/app/session-copy.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
const top = read("SessionTop.tsx");
const menu = span(top, "export function SessionMore(", "\n}\n");

test("··· holds the session's own actions in the drawing's order: split, pin, rename, regenerate title, icon, awake, fork, continue on, move, copy, open in, archive", () => {
  const order = ['title="Split down"', 'title="Split right"', '"Unpin" : "Pin"', 'title="Rename"', "<RetitleRow t={t}", 'title="Edit icon"', "Keep ${os.here} awake", 'title="Fork"', "<ContinueOn ", "<MoveTo ", 'title="Copy"', 'title="Open in"', 'title="Archive"'];
  const at = order.map((x) => menu.indexOf(x));
  assert.deepEqual(at.map((n, i) => (n < 0 ? order[i] : "")).filter(Boolean), [], "the menu lost a row");
  assert.deepEqual([...at].sort((a, b) => a - b), at, "the rows stand in another order");
  assert.doesNotMatch(menu, /Terminal"|Session details/, "what the session holds is on its list, not here a second time");
});

test("The Reviewer and what is allowed here stand in ··· while the list and the rail are off the page, after the split, and only then", () => {
  // The panel open, an app's own view, a page too narrow for the rail: nothing else on the page reaches these two.
  assert.match(read("Session.tsx"), /reviewer=\{shape === "none" && !there \? reviewer : undefined\}/, "they are shown twice, or can't be reached");
  const held = span(menu, "{reviewer && (", "\n          )}");
  assert.match(held, /<SubMenu title="Reviewer"[^\n]*<ReviewerWord [^\n]*reviewer=\{reviewer\} \/>[^\n]*>\s*\{\(\) => reviewer\.menu\(close\)\}/);
  assert.match(held, /<AllowedHere thread=\{t\} close=\{close\} \/>\s*<Sep \/>/);
  assert.ok(menu.indexOf('title="Split right"') < menu.indexOf("{reviewer && (") && menu.indexOf("{reviewer && (") < menu.indexOf('"Unpin" : "Pin"'));
});

test("An archived session's ··· has no split, pin or move, and Bring it back in Archive's place, as its row's menu in the sidebar", () => {
  assert.match(menu, /\{splits && !t\.archived && \(/);
  assert.match(menu, /\{!t\.archived && inYourList\(t\) && <Row title=\{t\.pinned \? "Unpin" : "Pin"\}/);
  assert.match(menu, /\{!t\.archived && !away && inYourList\(t\) && <MoveTo /);
  assert.match(menu, /\{t\.archived \? <Row title="Bring it back"[^\n]*void unarchive\(t\)\)\} \/> : <Row title="Archive"/);
  const back = span(top, "async function unarchive(", "\n}\n");
  assert.match(back, /rpc\("thread\.update", \{ id: t\.id, archived: false \}\)/);
  assert.doesNotMatch(back, /lc:put-away/, "bringing it back leaves its page");
});

test("The page splits only where it has halves, by the way each row says, and Split right shows the key that does it", () => {
  assert.match(menu, /\{splits && !t\.archived && \(\s*<>\s*<Row title="Split down"[^\n]*splitSession\(t\.id, "down"\)\)\} \/>\s*<Row title="Split right"[^\n]*end=\{keys\("split"\)\} onPick=\{\(\) => \(close\(\), splitSession\(t\.id, "right"\)\)\} \/>/);
  assert.match(read("keymap.ts"), /\{ id: "split", [^\n]*keys: \["mod\+d"\]/);
});

test("Keep this Mac awake is the setting Settings has, for every session, and stays out of a window that shows a server", () => {
  assert.match(menu, /const keepAwake = useEngine\(\(s\) => s\.settings\.keepAwake !== false\);/);
  assert.match(menu, /\{!there && !away && <Row title=\{`Keep \$\{os\.here\} awake`\}[^\n]*sw=\{keepAwake\} onPick=\{\(\) => void rpc\("settings\.save", \{ keepAwake: !keepAwake \}\)/);
  assert.match(read("settings/Maintenance.tsx"), /keys="keepAwake" read=\{\(s\) => s\.keepAwake !== false\}/);
});

test("Continue on… is there only while sessions can go somewhere, or to bring back one that is away", () => {
  assert.match(span(top, "function ContinueOn(", "\n}\n"), /const on = useEngine\(\(s\) => s\.tripsOn\);\s*if \(!on && !t\.lives\) return null;/);
});

test("Archive leaves the page and can be taken back; Liner Security's sessions are put away there", () => {
  const archive = span(top, "async function archive(", "\n}\n");
  assert.ok(archive.indexOf('rpc("thread.update", { id: t.id, archived: true })') < archive.indexOf('"lc:put-away"'), "the page is left before the engine has archived it");
  assert.match(archive, /action: \{ label: "Undo", onClick: \(\) => void rpc\("thread\.update", \{ id: t\.id, archived: false \}\)/);
  assert.match(read("App.tsx"), /addEventListener\("lc:put-away"/);
  assert.match(menu, /const own = !t\.security;/);
});

test("The title has no menu: a double-click or F2 renames it, its own icon stands before it only when picked, and a mirror's does nothing where its computer can't be asked", () => {
  const session = read("Session.tsx");
  assert.doesNotMatch(session, /EnvMenu|className="lc-tt"/);
  assert.match(session, /<h1 className="lc-title" key=\{thread\.title\} onDoubleClick=\{named \? \(\) => setRenaming\(true\) : undefined\}/);
  assert.match(session, /\{!slot && <SessionIcon thread=\{thread\} size=\{17\} \/>\}/);
  assert.match(span(session, 'className="lc-title-edit"', "/>"), /onFocus=\{\(e\) => e\.target\.select\(\)\}/, "a new name is typed after the old one");
  const f2 = span(session, 'if (e.key !== "F2"', "setRenaming(true);");
  assert.match(f2, /!keysOn\.current/, "F2 renames both halves");
  assert.match(f2, /e\.target\.closest\("\.lc-panel, \.lc-below, \.lc-apptab"\)/, "F2 in the terminal is taken from the shell");
  // Another computer's session is renamed there, where its Liner Code takes it, and what would act here is out of its menu (computers-ui.test.ts).
  assert.match(session, /<TopToggles\s*more=\{<SessionMore [^\n]*onRename=\{named \? /);
  assert.match(session, /if \(!named\) return;\s*const onKey = \(e: KeyboardEvent\) => \{\s*if \(e\.key !== "F2"/);
});

test("The header has no team chip and the live line no Stop of its own: the team is on the list", () => {
  assert.doesNotMatch(read("Session.tsx"), /CrewChip|LoneStop/);
});

test("Open in lists your editors with their own marks, the last one used ticked, then the terminals and the file manager", () => {
  const env = read("Env.tsx");
  const rows = span(env, "export function OpenInRows(", "\n}\n");
  assert.match(rows, /icon=\{<EditorIcon id=\{a\.id\} kind=\{a\.kind\} size=\{16\} \/>\} on=\{a\.id === last\?\.id\}/);
  assert.match(rows, /title=\{os\.fileManager\}/);
  const marks = read("editor-icons.tsx");
  const engine = readFileSync(new URL("../src/apps.ts", import.meta.url), "utf8");
  const ids = [...span(marks, "const MARKS", "};").matchAll(/^\s+"([^"]+)": \{/gm)].map((m) => m[1]);
  assert.ok(ids.length >= 3, "fewer editors have a mark than Zed, VS Code and Cursor");
  for (const id of ids) assert.ok(engine.includes(`{ id: "${id}"`), `${id} has a mark but the engine never lists it`);
});

test("Move to… keeps a session where the engine would, and a new folder takes it", () => {
  const move = span(read("MoveProject.tsx"), "export function MoveTo(", "\n}\n");
  assert.match(move, /const why = cantMove\(t, t\.status === "running"\);/);
  // Liner Security's stay with their project and are in no list of groups: the row would hold nothing for them.
  assert.match(move, /if \(t\.security\) return null;\s*return \(\s*<SubMenu title="Move to…"/);
  assert.match(move, /\{!stays && moveTargets\(t, projects, threads\)\.map\(/);
  assert.match(move, /const p = await rpc\("project\.add", \{ path \}\);\s*if \(p\.id !== t\.projectId\) await moveSession\(t, p\);/);
});

const text = (id: string, turn: number, words: string, streaming = false) => ({ kind: "text", id, turn, at: turn, text: words, streaming }) as unknown as Item;
const tool = (id: string, turn: number) => ({ kind: "tool", id, turn, at: turn, tool: "Read", title: "Read", toolKind: "read", status: "done" }) as unknown as Item;
const user = (id: string, turn: number) => ({ kind: "user", id, turn, at: turn, text: "next" }) as unknown as Item;

test("Last answer is what was said after the last thing done, not the words between the steps, nor one still being written", () => {
  assert.equal(lastAnswer([user("u", 1), text("a", 1, "I'll look."), tool("t", 1), text("b", 1, "Found it."), text("c", 1, "It passes now.")]), "Found it.\n\nIt passes now.");
  // The turn ended on a tool: the last words it did say.
  assert.equal(lastAnswer([user("u", 1), text("a", 1, "Running the tests."), tool("t", 1)]), "Running the tests.");
  // A turn that has said nothing yet leaves the one before it.
  assert.equal(lastAnswer([user("u", 1), text("a", 1, "Done."), user("v", 2), tool("t", 2)]), "Done.");
  assert.equal(lastAnswer([user("u", 1), text("a", 1, "Half a sen", true)]), undefined);
  assert.equal(lastAnswer([user("u", 1), tool("t", 1)]), undefined);
  assert.equal(lastAnswer([user("u", 1), text("a", 1, "<plan>One step.</plan>")]), "One step.");
});

test("Everything as Markdown comes back as text with the Vault's values out of it, and leaves no file in Downloads", async () => {
  const { createApi } = await import("../src/api.ts");
  const { Runtime } = await import("../src/runtime.ts");
  const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-menu-${name}-`)));
  const store = new Store(temp("home"));
  store.putProject({ id: "p", name: "Foreshore", path: temp("dir"), git: false, createdAt: 1 });
  store.putThread({ id: "t", projectId: "p", title: "Tide times", agent: "@claude:x", status: "idle", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 } as Thread);
  store.putItem("t", { kind: "user", id: "u1", turn: 1, at: 1, text: "Fix it, the key is sk-secret-1" } as Item);
  const home = temp("mac");
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    const env = { PATH: "/usr/bin:/bin", HOME: store.home };
    const api = createApi(store, new Runtime(store, env), env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, vault: { hide: (s: string) => s.replaceAll("sk-secret-1", "[hidden]") } } as never);
    const r = (await api.call("thread.export", { id: "t", copy: true })) as { path: string; text?: string };
    assert.match(r.text ?? "", /^# Tide times\n[\s\S]*Fix it, the key is \[hidden\]/);
    assert.equal(r.path, "");
    assert.equal(existsSync(join(home, "Downloads")), false, "a copy left a file behind");
  } finally {
    process.env.HOME = was;
  }
});

test("A short title has the project's name right after it: the title keeps no width that its words don't fill", () => {
  const css = readFileSync(new URL("../../ui/src/app/app.css", import.meta.url), "utf8");
  const rule = css.slice(css.indexOf("\n.lc-title {"), css.indexOf("}", css.indexOf("\n.lc-title {")));
  assert.match(rule, /\n  min-width: 5ch;/);
  assert.doesNotMatch(rule, /min-width: \d+px/);
});
