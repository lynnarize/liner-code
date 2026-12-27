/*
  Faults found in the Code face's own parts in the audit of 2026-11-29: an answer pressed from the keyboard as the next ask
  came, a session counted on screen under another face, Liner MCP's asks read once, ⌘K's Open beside on the wrong side, keys
  heard behind ⌘K, a Carry on card brought in twice, and an open popover measured on every scroll. The pure rules are
  imported as they are; Liner MCP's cards store is bundled with esbuild, its aliases stood in for; the rest is read from
  the source, as layout-rules.test.ts does. Run with `node --test engine/test/audit-1129-ui-code.test.ts`.
*/
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import * as askText from "../../ui/src/app/ask-text.ts";
import * as facePages from "../../ui/src/app/face-pages.ts";
import { emptyUsage, type EngineEvent, type Item, type PlanEntry, type Thread } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";

const ui = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
const source = (name: string) => readFileSync(`${ui}${name}`, "utf8");

test("A press on an answer within 600 ms of its ask coming into view, or the second of a double click, is ignored, and a later press goes through", () => {
  const tooSoon = (askText as Record<string, unknown>).pressTooSoon as ((detail: number, now: number, shownAt: number) => boolean) | undefined;
  assert.equal(typeof tooSoon, "function", "nothing says when a press came too soon after its ask");
  assert.equal(tooSoon!(0, 1000, 900), true, "a keyboard press 100 ms after the ask came answers it");
  assert.equal(tooSoon!(0, 1000, 996), true, "a held Enter answers the next ask 4 ms after it came");
  assert.equal(tooSoon!(0, 1700, 1000), false);
  // A pointer's too, since a double click on one card's yes landed its second press on the next card's.
  assert.equal(tooSoon!(1, 1000, 900), true, "a click made as the ask came answers it");
  assert.equal(tooSoon!(1, 1700, 1000), false);
  assert.equal(tooSoon!(2, 2400, 1000), true, "the second press of a double click answers what the first one brought");
  assert.equal(tooSoon!(2, 2600, 1000), false, "someone who double clicks everything can never answer");
  // Held back, the button says so.
  assert.match(source("fresh-press.ts"), /setAttribute\("aria-disabled", "true"\)/);
  for (const f of ["Ask.tsx", "VaultLogin.tsx", "VaultAsk.tsx", "SideCards.tsx", "InboxWaits.tsx", "bots/PlanCard.tsx"]) assert.match(source(f), /notYet\(e\.currentTarget\)/, `${f}: a press held back shows nothing`);
});

test("A sidebar card's answers and the dock's buttons hold back a keyboard press that came with the ask, and never answer on a held key", () => {
  const card = source("SideCards.tsx");
  assert.match(card, /pressTooSoon\(e\.detail, Date\.now\(\), shown\.current\.at\)/, "the card's buttons answer an ask the moment it swaps in under the keyboard");
  assert.match(card, /e\.repeat/, "a held Enter on the card's button answers ask after ask");
  const dock = source("Ask.tsx");
  assert.match(dock, /pressTooSoon\(e\.detail, Date\.now\(\), dock\.shownAt\)/, "the dock's own buttons answer an ask the moment it swaps in under the keyboard");
});

test("A session left open in Code is not on screen under Liner Security or on Design Home, so its notification still goes out", () => {
  const shown = (facePages as Record<string, unknown>).shownSessions as ((face: string, view: { kind: string; id?: string }, o: { besideId?: string; designThreadId?: string; secThreadId?: string }) => string[]) | undefined;
  assert.equal(typeof shown, "function", "App counts a session on screen whatever face draws the paper");
  assert.equal(shown!("security", { kind: "session", id: "S" }, {}).includes("S"), false);
  assert.equal(shown!("design", { kind: "session", id: "S" }, { designThreadId: undefined }).includes("S"), false);
  assert.deepEqual(shown!("code", { kind: "session", id: "S" }, { besideId: "B" }), ["S", "B"]);
  assert.deepEqual(shown!("code", { kind: "home" }, {}), []);
  assert.deepEqual(shown!("security", { kind: "home" }, { secThreadId: "X" }), ["X"], "a scan open in Liner Security is not counted as on screen");
  assert.deepEqual(shown!("design", { kind: "session", id: "S" }, { designThreadId: "D" }), ["D"]);
  assert.match(source("App.tsx"), /shownSessions\(face, view,/, "App's notifications don't go by the face");
});

/** Liner MCP's cards store (mcp-cards.ts), with React and the engine stood in for by `globalThis.__stub`. */
async function loadMcpCards() {
  const out = await build({
    entryPoints: [`${ui}mcp-cards.ts`],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    logLevel: "error",
    plugins: [
      {
        name: "stubs",
        setup(b) {
          const stub = (path: string, body: string) => b.onResolve({ filter: new RegExp(`^${path.replace(/[./@]/g, "\\$&")}$`) }, () => ({ path, namespace: "stub", pluginData: body }));
          stub("react", "export const useSyncExternalStore = (sub, get) => get();");
          stub("./engine", "export const onStream = (f) => globalThis.__stub.stream.push(f); export const rpc = (m, a) => globalThis.__stub.rpc(m, a); export const subscribe = (f) => (globalThis.__stub.subs.push(f), () => {}); export const getState = () => globalThis.__stub.state;");
          b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData as string, loader: "js" }));
        },
      },
    ],
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)) as { useMcpCards: () => { asks: { id: string }[]; signIns: unknown[] } };
}

test("An app's ask that died with the engine leaves the sidebar's row once the window reconnects", async () => {
  let answer: { asks: { id: string; threadId?: string }[]; signIns: unknown[] } = { asks: [{ id: "a1", threadId: "S" }], signIns: [] };
  const asked: string[] = [];
  const g = globalThis as Record<string, unknown>;
  const stub = { stream: [] as ((e: unknown) => void)[], subs: [] as (() => void)[], state: { connected: true }, rpc: async (m: string) => (asked.push(m), answer) };
  g.__stub = stub;
  const settle = () => new Promise((r) => setTimeout(r, 20));
  const flush = () => stub.subs.forEach((f) => f());
  const cards = await loadMcpCards();
  cards.useMcpCards();
  await settle();
  assert.deepEqual(cards.useMcpCards().asks.map((a) => a.id), ["a1"]);
  // The engine crashes and the shell starts it again: the ask died with it.
  stub.state = { connected: false };
  flush();
  answer = { asks: [], signIns: [] };
  stub.state = { connected: true };
  flush();
  await settle();
  assert.deepEqual(cards.useMcpCards().asks, [], "the ask that died with the old engine still shows");
  assert.equal(asked.filter((m) => m === "mcp.cards").length, 2, "read once on start and once on the reconnect, by every reader together");
  // Its events keep it from then on.
  for (const f of stub.stream) f({ type: "mcp", asks: [{ id: "a2" }], signIns: [] });
  assert.deepEqual(cards.useMcpCards().asks.map((a) => a.id), ["a2"]);
  // Both readers go by the one store.
  assert.match(source("Sidebar.tsx"), /useMcpCards\(\)/);
  assert.match(source("AppAsk.tsx"), /useMcpCards\(\)/);
  assert.doesNotMatch(source("Sidebar.tsx"), /rpc\("mcp\.cards"/);
});

test("Open beside from ⌘K places the picked session as the title menu does: on the right from a lone session, and on the side you aren't in", async () => {
  const beside = (await import("../../ui/src/app/beside.ts").catch(() => ({}))) as Record<string, unknown>;
  const view = beside.besideView as ((viewId: string, besideId: string | undefined, picked: string, side: number) => { id: string; beside: string; focus: number } | null) | undefined;
  const sideOf = beside.besideSideOf as ((besideId: string | undefined, sideFocus: number) => number) | undefined;
  assert.equal(typeof view, "function");
  assert.equal(typeof sideOf, "function");
  // A lone session L: X goes on the right with the keys.
  assert.deepEqual(view!("L", undefined, "X", sideOf!(undefined, 0)), { id: "L", beside: "X", focus: 1 });
  // L and R side by side, typing in L: L stays, X takes R's place.
  assert.deepEqual(view!("L", "R", "X", sideOf!("R", 0)), { id: "L", beside: "X", focus: 1 });
  // Typing in R: R stays, X takes L's place.
  assert.deepEqual(view!("L", "R", "X", sideOf!("R", 1)), { id: "X", beside: "R", focus: 0 });
  // The one you are in is never put beside itself.
  assert.equal(view!("L", undefined, "L", 0), null);
  const app = source("App.tsx");
  assert.doesNotMatch(app, /onSelect: \(\) => setBesideOf\(1\)/, "⌘K's Open beside always passes the right side");
  assert.match(app, /setBesideOf\(besideSideOf\(besideThread\?\.id, sideFocus\)\)/);
});

test("⌘⇧Enter sends a queued message only when nothing else took the key and no dialog such as ⌘K holds the keys", () => {
  const composer = source("Composer.tsx");
  const at = composer.indexOf("const onKey = (e: KeyboardEvent) => {");
  assert.ok(at > 0);
  const body = composer.slice(at, composer.indexOf('window.addEventListener("keydown", onKey)', at));
  assert.match(body, /e\.defaultPrevented/, "a ⌘⇧Enter that ⌘K handled also steers the session behind it");
  assert.match(body, /anyModal\(document\.querySelectorAll\(MODAL\)\)/, "a ⌘⇧Enter pressed in a dialog steers the session behind it");
});

test("Typing in the box does not walk the page for dialogs: only an actual ⌘⇧Enter looks for one", () => {
  const composer = source("Composer.tsx");
  const at = composer.indexOf("const onKey = (e: KeyboardEvent) => {");
  const body = composer.slice(at, composer.indexOf('window.addEventListener("keydown", onKey)', at));
  const keyTest = body.indexOf('if (e.key !== "Enter"');
  const modal = body.indexOf("anyModal(document.querySelectorAll(MODAL))");
  assert.ok(keyTest > 0 && modal > 0);
  assert.ok(keyTest < modal, "every keydown in the window queries the whole page for a dialog");
});

test("A second press on a Carry on card while its session is still being brought in sends nothing", () => {
  const carry = source("CarryOn.tsx");
  const at = carry.indexOf("const bring = (x: RecentSession) =>");
  assert.ok(at > 0);
  const body = carry.slice(at, carry.indexOf("const carry = ", at));
  assert.match(body, /bringing\.has\(key\)/, "a double click brings the same session in twice");
  assert.match(body, /bringing\.delete\(key\)/, "a session that failed to come in can never be tried again");
});

test("An open popover is placed again only for a scroll that moves its trigger, and an unchanged place doesn't draw it again", () => {
  const src = source("ui.tsx");
  const at = src.indexOf("function usePlace(");
  const body = src.slice(at, src.indexOf("\n}\n", at));
  const moved = body.slice(body.indexOf("const moved = "), body.indexOf('window.addEventListener("scroll", moved, true)'));
  assert.match(moved, /contains\(anchor\.current\)|contains\(a\)/, "a scroll anywhere in the window measures the popover again");
  assert.match(body, /samePlace\(was, next\)/, "every measure draws the panel again, even when nothing moved");
});

test("A running session's thread says how far its plan has got, so a sidebar card never has to load its timeline", () => {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-a1129-steps-")));
  const sent: Thread[] = [];
  store.on((e: EngineEvent) => void (e.type === "thread" && sent.push(e.thread)));
  store.putThread({ id: "s1", projectId: "p", title: "s1", agent: "forge", status: "running", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 } as Thread);
  const updatedAt = store.thread("s1").updatedAt;
  const mark = (status: string): Item => ({ kind: "turn", id: "m1", turn: 1, at: 1, agent: "forge", model: "demo:demo", status }) as unknown as Item;
  const step = (title: string, status: PlanEntry["status"]): PlanEntry => ({ title, status });
  store.putItem("s1", mark("running"));
  assert.equal(store.thread("s1").steps, undefined, "a session with no plan counts steps");
  store.putItem("s1", { kind: "plan", id: "p1", turn: 1, at: 2, entries: [step("One", "completed"), step("Two", "in_progress"), step("Three", "pending")] } as Item);
  assert.deepEqual(store.thread("s1").steps, { done: 1, current: 1, total: 3 }, "the thread doesn't say how far its plan has got");
  assert.deepEqual(sent.at(-1)?.steps, { done: 1, current: 1, total: 3 }, "the app isn't told");
  assert.equal(store.thread("s1").updatedAt, updatedAt, "a plan's step moves the session in the sidebar");
  // A streamed word changes nothing of it, and tells the app nothing.
  const before = sent.length;
  store.putItem("s1", { kind: "text", id: "x1", turn: 1, at: 3, text: "Working", streaming: true } as Item);
  assert.equal(sent.length, before);
  store.putItem("s1", { kind: "plan", id: "p1", turn: 1, at: 2, entries: [step("One", "completed"), step("Two", "completed"), step("Three", "in_progress")] } as Item);
  assert.deepEqual(store.thread("s1").steps, { done: 2, current: 2, total: 3 });
  // A newer turn after a finished plan counts nothing, as the chat's Plan card shows none.
  store.putItem("s1", { kind: "plan", id: "p1", turn: 1, at: 2, entries: [step("One", "completed")] } as Item);
  store.putItem("s1", { ...mark("running"), id: "m2", turn: 2 } as Item);
  assert.equal(store.thread("s1").steps, undefined);
});

test("A working session's card shows its steps from the thread and holds no timeline for them", () => {
  // The steps are on the hover card since the rail (2026-12-22): a row has only its title and what is happening. They still come from the thread.
  assert.doesNotMatch(source("SideCards.tsx") + source("Sidebar.tsx"), /useCardSteps/, "a working session loads and holds its whole timeline for a count of steps");
  assert.match(source("Sidebar.tsx"), /<StepSquares steps=\{t\.steps\} \/>/);
  assert.doesNotMatch(source("card-live.ts"), /isPlanItem/);
});

test("A session's own keys wait while a dialog such as ⌘K holds the keys, as the app's own keys do", () => {
  const keymap = source("keymap.ts");
  const ctx = keymap.slice(keymap.indexOf("function context(e: KeyboardEvent) {"), keymap.indexOf("export function holds("));
  assert.match(ctx, /const modal = anyModal\(document\.querySelectorAll\(MODAL\)\);/);
  assert.match(ctx, /session: !over && !modal && /);
  assert.match(ctx, /review: !over && !modal && /);
});
