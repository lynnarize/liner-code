/*
  The page of the server your bots live on, kept loaded out of sight (ui/src/app/bots/server-frames.ts), run against a stand-in for the
  document: a frame put anywhere but by `moveBefore` loads anew, as in a browser.
*/
import { test } from "node:test";
import assert from "node:assert/strict";

type Frame = { id: string; el: unknown; now: { up: number; ready: boolean }; hear?: (m: unknown) => void };
/** Loaded by its address, as the engine's types know no document. */
const { keepPage, leaveFrame, pageRests, sayTo, takeFrame } = (await import(new URL("../../ui/src/app/bots/server-frames.ts", import.meta.url).href)) as {
  keepPage: (id: string | undefined) => void;
  leaveFrame: (f: Frame) => void;
  pageRests: (id: string) => boolean;
  sayTo: (f: Frame | undefined, m: unknown) => void;
  takeFrame: (id: string, into: unknown) => Frame;
};

const ORIGIN = "http://127.0.0.1:7317";
/** An element with only what a frame's keeper uses. `loads` counts how often a frame's page came in. */
class Fake {
  className = "";
  src = "";
  style: Record<string, string> = {};
  inert = false;
  loads = 0;
  blurred = 0;
  told: unknown[] = [];
  children: Fake[] = [];
  parent?: Fake;
  attached = false;
  contentWindow = { dispatchEvent: (e: { type: string; detail: unknown }) => void (assert.equal(e.type, "lc:to-page"), this.told.push(e.detail)) };
  get isConnected(): boolean {
    return this.attached || Boolean(this.parent?.isConnected);
  }
  setAttribute() {}
  getBoundingClientRect() {
    return { width: 600, height: 500 };
  }
  blur() {
    this.blurred++;
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = undefined;
  }
  append(c: Fake) {
    (c.remove(), (c.parent = this), this.children.push(c));
    if (c.isConnected && c.src) c.loads++;
  }
  moveBefore(c: Fake) {
    if (!c.isConnected || !this.isConnected) throw new Error("moveBefore wants both in the document");
    (c.remove(), (c.parent = this), this.children.push(c));
  }
}
const body = Object.assign(new Fake(), { attached: true });
const paper = Object.assign(new Fake(), { className: "lc-paper" });
body.append(paper);
const all = (f: Fake): Fake[] => [f, ...f.children.flatMap(all)];
const listeners = new Set<(e: unknown) => void>();
const doc = { body, activeElement: undefined as Fake | undefined, createElement: () => new Fake(), querySelector: (q: string) => all(body).find((x) => `.${x.className}` === q) ?? null };
Object.assign(globalThis, { document: doc, location: { origin: ORIGIN }, Element: Fake, window: { addEventListener: (_: string, f: (e: unknown) => void) => listeners.add(f), removeEventListener: (_: string, f: (e: unknown) => void) => listeners.delete(f) } });

const slot = () => ((s) => (paper.append(s), s))(new Fake());
const frames = () => all(body).filter((x) => x.src);
const from = (el: unknown, data: unknown) => listeners.forEach((f) => f({ source: (el as Fake).contentWindow, origin: ORIGIN, data }));
const elOf = (f: { el: unknown }) => f.el as Fake;

test("The page kept loaded is the one that opens, without loading again, and rests again as you leave it", () => {
  keepPage("srv_1");
  assert.equal(frames().length, 1);
  const kept = frames()[0];
  assert.equal(kept.parent?.className, "lc-srvp-rest");
  assert.deepEqual([kept.parent?.inert, kept.parent?.style.width], [true, "600px"], "out of reach, and as large as the sheet it goes to");
  assert.equal(pageRests("srv_1"), false, "its code hasn't come in yet, so the chat stands in for it at once");
  from(kept, { liner: "up" });
  assert.equal(pageRests("srv_1"), true);
  const at = slot();
  const f = takeFrame("srv_1", at);
  assert.deepEqual([elOf(f), kept.parent, kept.loads, f.now.up], [kept, at, 1, 1]);
  assert.equal(pageRests("srv_1"), false);
  const heard: unknown[] = [];
  f.hear = (m) => void heard.push(m);
  from(kept, { liner: "state", ready: true, gone: false });
  from(new Fake(), { liner: "state", ready: false, gone: false });
  assert.deepEqual([heard.length, f.now.ready], [1, true], "only what its own page says");
  doc.activeElement = kept;
  leaveFrame(f);
  assert.deepEqual([kept.parent?.className, kept.loads, kept.blurred], ["lc-srvp-rest", 1, 1], "and the keyboard isn't left in it");
  assert.deepEqual(kept.told.at(-1), { liner: "rest" }, "it shows no bot from then on, so nothing in it counts as read");
  from(kept, { liner: "open", show: { bot: "bot_1" } });
  assert.equal(heard.length, 1, "nobody hears one that rests");
  sayTo(undefined, { liner: "rest" });
});

test("There is one at most: another server's page is never kept, and none is once the list is away or that computer went quiet", () => {
  const other = takeFrame("srv_2", slot());
  assert.equal(frames().length, 2, "the one that shows, and the one that rests");
  leaveFrame(other);
  assert.deepEqual(frames().map((f) => f.parent?.className), ["lc-srvp-rest"]);
  const shown = takeFrame("srv_1", slot());
  keepPage(undefined);
  assert.equal(elOf(shown).isConnected, true, "the one you look at isn't taken from you");
  leaveFrame(shown);
  assert.equal(frames().length, 0);
  assert.equal(listeners.size, 0);
  keepPage("srv_1");
  keepPage("srv_1");
  assert.equal(frames().length, 1);
  // Two of the same shown at once, as one takes the other's place: one of them rests, and the other is over.
  const two = [takeFrame("srv_1", slot()), takeFrame("srv_1", slot())];
  two.forEach(leaveFrame);
  assert.deepEqual(frames(), [elOf(two[0])]);
  keepPage("srv_3");
  assert.deepEqual(frames().map((f) => new URL(f.src, ORIGIN).searchParams.get("at")), ["srv_3"], "your bots live on another now");
  keepPage(undefined);
  assert.equal(frames().length, 0);
});

test("A page whose place was taken out of the document already is let go of, and a window that can't move a frame whole keeps none", () => {
  keepPage("srv_1");
  const at = slot();
  const f = takeFrame("srv_1", at);
  at.remove();
  leaveFrame(f);
  assert.equal(frames().length, 0);
  keepPage(undefined);
  const move = Fake.prototype.moveBefore;
  delete (Fake.prototype as { moveBefore?: unknown }).moveBefore;
  try {
    keepPage("srv_1");
    assert.equal(frames().length, 0);
    const alone = takeFrame("srv_1", slot());
    assert.equal(elOf(alone).loads, 1);
    leaveFrame(alone);
    assert.equal(frames().length, 0);
  } finally {
    Fake.prototype.moveBefore = move;
  }
});
