/*
  The phone's page and its line to the door (ui/src/phone/store.ts, wire.ts), against a made-up door that answers in this process: what is
  asked in which order, what happens as the page is hidden, the computer sleeps, an answer is lost or the phone is removed, and that nothing
  is added, sent or answered by itself.
*/
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import type { PhoneBot, PhoneEvent, PhoneItem } from "../../contracts/src/phone.ts";
import { OUT_KEY } from "../../ui/src/phone/outbox.ts";
import { ADDED_KEY, Phone, SHORT_MS, WAKE_MS } from "../../ui/src/phone/store.ts";
import { listen, meaning } from "../../ui/src/phone/wire.ts";

const T = new Date(2026, 11, 28, 9, 0).getTime();
const face = { shape: "round" as const, tint: "navy" as const };
const nova: PhoneBot = { id: "nova", name: "Nova", face, now: "idle" };
const say = (id: string, n = 0): PhoneItem => ({ id, at: T + n, kind: "bot", text: id });
const ask = (open: boolean): PhoneItem => ({ id: "q", at: T + 5, kind: "ask", open, questions: [{ q: "Which day?", options: [{ label: "Tuesday" }] }], ...(open ? {} : { answers: ["Tuesday"] }) });
const settle = async (n = 12) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};
const kept = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const open: Phone[] = [];
afterEach(() => {
  for (const p of open.splice(0)) p.hide();
});

/** A door, its log of what was asked, and the page's store on it. `mode` says how it answers: as itself, as what stands before a computer that sleeps, or not at all; `do` alone can be lost before or after it was done. */
function rig(o: { code?: string; known?: boolean; kept?: ReturnType<typeof kept>; browser?: ReturnType<typeof kept>; now?: () => number; pause?: (n: number) => number } = {}) {
  const d = {
    known: o.known ?? true,
    mode: "ok" as "ok" | "asleep" | "dead" | "barred",
    does: "ok" as "ok" | "lost" | "lost after" | "over" | "no" | "often",
    /** Words sent with a question answer it, as the door does it. */
    words: false,
    pairs: "ok" as "ok" | "lost after" | "code" | "used",
    seq: 7,
    language: undefined as "id" | undefined,
    bots: [nova],
    chats: { nova: [say("a"), say("b", 1)] } as Record<string, PhoneItem[]>,
    log: [] as string[],
    streams: new Set<ReadableStreamDefaultController<Uint8Array>>(),
    push(e: Record<string, unknown>) {
      d.seq++;
      for (const c of d.streams) c.enqueue(new TextEncoder().encode(`${JSON.stringify({ seq: d.seq, ...e } as PhoneEvent)}\n`));
    },
    item(it: PhoneItem) {
      const all = d.chats.nova;
      const at = all.findIndex((x) => x.id === it.id);
      if (at < 0) all.push(it);
      else all[at] = it;
      d.push({ type: "item", bot: "nova", item: it });
    },
    cut() {
      for (const c of d.streams) c.error(new TypeError("cut"));
      d.streams.clear();
    },
    asked: (what: string) => d.log.filter((l) => l.startsWith(what)),
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const get = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, any>) : undefined;
    d.log.push(`${url}${body ? ` ${JSON.stringify(body)}` : ""}`);
    await new Promise((r) => setImmediate(r));
    if (init.signal?.aborted) throw new DOMException("", "AbortError");
    if (d.mode === "dead") throw new TypeError("Failed to fetch");
    if (d.mode === "barred") return new Response("<h1>Sign in</h1>", { status: 401, headers: { "content-type": "text/html" } });
    if (d.mode === "asleep") return new Response("<h1>Starting</h1>", { status: 503, headers: { "content-type": "text/html" } });
    if (url === "pair") {
      if (d.pairs === "code" || d.pairs === "used") return json(403, { ok: false, why: d.pairs, message: "This picture was used already." });
      d.known = true;
      if (d.pairs === "lost after") throw new TypeError("Failed to fetch");
      return json(200, { ok: true });
    }
    if (!d.known) return json(401, { ok: false, why: "out", message: "Not added here." });
    if (url === "state") return json(200, { v: 1, seq: d.seq, computer: "main", ...(d.language ? { language: d.language } : {}), bots: d.bots });
    if (url.startsWith("chat?bot=nova")) return json(200, { bot: nova, items: d.chats.nova, more: false });
    if (url.startsWith("events")) {
      let mine: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({ start: (c) => (d.streams.add((mine = c)), c.enqueue(new TextEncoder().encode(`${" ".repeat(1000)}\n`))) });
      init.signal?.addEventListener("abort", () => {
        d.streams.delete(mine);
        // One that was cut is over already.
        if (mine.desiredSize !== null) mine.error(new DOMException("", "AbortError"));
      });
      return new Response(stream, { status: 200, headers: { "content-type": "application/x-ndjson" } });
    }
    if (url === "do") {
      if (d.does === "lost") throw new TypeError("Failed to fetch");
      if (d.does === "often") return json(429, { ok: false, why: "wait", message: "Too much at once." });
      if (d.does === "over") return json(200, { ok: false, why: "over", message: "It was answered already." });
      if (d.does === "no") return json(200, { ok: false, why: "paused", message: "Nova is paused." });
      if (body!.do === "send" && d.words && body!.card) d.item({ ...ask(false), sent: body!.id } as PhoneItem);
      else if (body!.do === "send") d.item({ id: `m-${body!.id}`, at: T + 100, kind: "me", text: body!.text, sent: body!.id });
      if (d.does === "lost after") throw new TypeError("Failed to fetch");
      return json(200, { ok: true });
    }
    return new Response(null, { status: 404 });
  };
  const env = { shown: true, online: true };
  let n = 0;
  const tab = o.kept ?? kept();
  const browser = o.browser ?? kept();
  const languages: string[] = [];
  const p = new Phone({ get, now: o.now ?? (() => Date.now()), tab, browser, online: () => env.online, shown: () => env.shown, id: () => `id-${++n}-of-this-phone`, language: (l) => languages.push(l), pause: o.pause ?? (() => 5) }, o.code ? { code: { code: o.code, name: "main" } } : {});
  open.push(p);
  return { d, p, env, tab, browser, languages };
}
const texts = (p: Phone) => (p.view().chats.nova?.items ?? []).map((x) => x.id).join(" ");

/* ---------- The line ---------- */

test("The list is read first, then the open chat, then the stream from where the list was", async () => {
  const { d, p } = rig();
  p.look("nova");
  p.show();
  await settle();
  assert.equal(p.view().at, "in");
  assert.equal(p.view().computer, "main");
  assert.equal(d.log[0], "state");
  assert.ok(d.log.includes("events?since=7"));
  assert.equal(texts(p), "a b");
  d.item(say("c", 2));
  d.item({ ...say("c", 2), text: "c, whole" } as PhoneItem);
  await settle();
  assert.equal(texts(p), "a b c");
  assert.equal((p.view().chats.nova.items[2] as { text: string }).text, "c, whole");
});

test("A hidden page closes its stream and asks for nothing, and one that is back asks only for what it missed", async () => {
  const { d, p, env } = rig();
  p.show();
  await settle();
  d.push({ type: "bots", bots: [{ ...nova, now: "working" }] });
  await settle();
  assert.equal(d.streams.size, 1);
  env.shown = false;
  p.hide();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(d.streams.size, 0);
  const asked = d.log.length;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(d.log.length, asked, "nothing is tried again while it is hidden");
  env.shown = true;
  p.show();
  await settle();
  assert.deepEqual(d.log.slice(asked), ["events?since=8"]);
});

test("A stream that is cut is opened again from the newest thing heard, and told that it missed something it reads the list and the open chat anew", async () => {
  const { d, p } = rig();
  p.look("nova");
  p.show();
  await settle();
  d.item(say("c", 2));
  await settle();
  d.cut();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(d.log.at(-1), "events?since=8");
  d.chats.nova = [say("a"), say("b", 1), say("c", 2), say("d", 3)];
  d.bots = [{ ...nova, name: "Nova two" }];
  const before = d.log.length;
  d.push({ type: "again" });
  await settle();
  assert.deepEqual(d.log.slice(before).sort(), ["chat?bot=nova", "state"]);
  assert.equal(texts(p), "a b c d");
  assert.equal(p.view().bots[0].name, "Nova two");
  assert.equal(d.streams.size, 1, "and the stream goes on");
});

test("The way is tried slower the longer it is down, and once it was there again, soon after it ends", async () => {
  const tries: number[] = [];
  const { d, p } = rig({ pause: (failed) => (tries.push(failed), 5) });
  p.show();
  await settle();
  d.mode = "asleep";
  d.cut();
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(tries.slice(0, 4), [1, 2, 3, 4]);
  d.mode = "ok";
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(p.view().way, "up");
  tries.length = 0;
  d.known = false;
  d.cut();
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(tries, [1]);
  assert.equal(p.view().at, "removed", "so a phone that is taken away says so at once");
});

test("Half a line of a door that stopped is never taken for something it said", async () => {
  const heard: unknown[] = [];
  const body = (...parts: string[]) => new ReadableStream<Uint8Array>({ start: (c) => (parts.forEach((x) => c.enqueue(new TextEncoder().encode(x))), c.close()) });
  const run = (...parts: string[]) => listen(async () => new Response(body(...parts), { headers: { "content-type": "application/x-ndjson" } }), "events", { signal: new AbortController().signal, open: () => {}, line: (x) => heard.push(x) });
  await run("   \n", '{"seq":1}\n{"se', 'q":2}\n\n{"seq":3}');
  assert.deepEqual(heard, [{ seq: 1 }, { seq: 2 }]);
  heard.length = 0;
  await run('{"seq":1}\n<html>\n{"seq":2}\n');
  assert.deepEqual(heard, [{ seq: 1 }]);
});

test("A stream that says nothing at all for a while is let go, as a line that went says nothing either", async () => {
  let aborted = false;
  const quiet = await listen(
    async (_u, init) => {
      const s = new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(new Uint8Array([10])), init!.signal!.addEventListener("abort", () => ((aborted = true), c.error(new Error("gone"))))) });
      return new Response(s, { headers: { "content-type": "application/x-ndjson" } });
    },
    "events",
    { signal: new AbortController().signal, open: () => {}, line: () => {}, quiet: 30 },
  );
  assert.equal(quiet, undefined);
  assert.ok(aborted);
});

test("What an answer means goes by who gave it: the door's own no, a computer that sleeps, or nobody", () => {
  assert.equal(meaning(200, true), undefined);
  assert.deepEqual(meaning(401, true), { is: "stranger" });
  assert.deepEqual([meaning(401, false), meaning(403, false)], [{ is: "barred" }, { is: "barred" }], "somebody else's sign-in isn't the door saying this phone was removed");
  assert.deepEqual(meaning(429, true, "Wait."), { is: "refused", why: "Wait.", soon: "often" });
  assert.deepEqual([meaning(503, false), meaning(404, false), meaning(200, false)], [{ is: "asleep" }, { is: "asleep" }, { is: "asleep" }]);
  assert.deepEqual([meaning(502, false), meaning(504, false)], [{ is: "gone" }, { is: "gone" }], "these may have passed it on first");
});

/* ---------- No way in ---------- */

test("A gap of a moment shows nothing, then the computer is waking, after a minute it doesn't answer, and it comes back by itself", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: T });
  const { d, p } = rig({ now: () => Date.now(), pause: () => 1_000 });
  const pass = async (ms: number) => {
    for (let i = 0; i < ms; i += 500) (t.mock.timers.tick(500), await settle(4));
  };
  p.show();
  await settle();
  assert.equal(p.view().way, "up");
  d.mode = "asleep";
  d.cut();
  await pass(SHORT_MS - 1_000);
  assert.equal(p.view().way, "up");
  await pass(2_000);
  assert.equal(p.view().way, "waking");
  await pass(WAKE_MS);
  assert.equal(p.view().way, "away");
  assert.equal(p.view().at, "in", "the list stays to read");
  d.mode = "ok";
  await pass(2_000);
  assert.equal(p.view().way, "up");
});

test("With no internet on the phone it says that, and not that the computer is away", async () => {
  const { d, p, env } = rig();
  p.show();
  await settle();
  env.online = false;
  d.mode = "dead";
  d.cut();
  p.net();
  assert.equal(p.view().way, "offline");
  env.online = true;
  d.mode = "ok";
  p.net();
  await settle();
  assert.equal(p.view().way, "up");
});

/* ---------- Adding this phone ---------- */

test("A phone with a code is added by one press and never by itself, and one that is added already goes straight in", async () => {
  const { d, p, browser } = rig({ code: "a-code-of-the-door", known: false });
  p.show();
  await settle();
  assert.equal(p.view().at, "pair");
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(d.asked("pair"), []);
  void p.pair("iPhone");
  void p.pair("iPhone");
  await settle();
  assert.deepEqual(d.asked("pair"), ['pair {"code":"a-code-of-the-door","name":"iPhone"}'], "two quick presses are one");
  assert.equal(p.view().at, "in");
  assert.equal(browser.getItem(ADDED_KEY), "1");

  const known = rig({ code: "another-code-of-the-door" });
  known.p.show();
  await settle();
  assert.equal(known.p.view().at, "in");
  assert.deepEqual(known.d.asked("pair"), [], "its code stays unused");
});

test("A code that was turned down says why and offers no other press of it, and an answer that was lost is looked for", async () => {
  const no = rig({ code: "a-code-of-the-door", known: false });
  no.d.pairs = "code";
  no.p.show();
  await settle();
  await no.p.pair("iPhone");
  assert.deepEqual(no.p.view().pairing, { is: "no", why: "This picture was used already.", over: true });

  // One that somebody used before says that too: it may not have been this person.
  const used = rig({ code: "a-code-of-the-door", known: false });
  used.d.pairs = "used";
  used.p.show();
  await settle();
  await used.p.pair("iPhone");
  assert.deepEqual(used.p.view().pairing, { is: "no", why: "This picture was used already.", over: true, used: true });

  const lost = rig({ code: "a-code-of-the-door", known: false });
  lost.d.pairs = "lost after";
  lost.p.show();
  await settle();
  await lost.p.pair("iPhone");
  await settle();
  assert.equal(lost.p.view().at, "in");
  assert.equal(lost.d.asked("pair").length, 1);
});

test("A browser that keeps no cookie is told so, rather than sent round in a circle", async () => {
  const { d, p } = rig({ code: "a-code-of-the-door", known: false });
  p.show();
  await settle();
  const pairing = p.pair("iPhone");
  await new Promise((r) => setImmediate(r));
  Object.defineProperty(d, "known", { get: () => false, set: () => {} });
  await pairing;
  await settle();
  assert.equal(p.view().at, "shut");
});

test("A phone that was removed keeps nothing of the person's: no list, no chat, nothing written", async () => {
  const { d, p, tab } = rig();
  p.look("nova");
  p.show();
  await settle();
  p.keepDraft("nova", "half a thought");
  d.does = "lost";
  p.send("nova", "One that is lost");
  await settle();
  assert.ok(tab.getItem(OUT_KEY));
  d.known = false;
  d.cut();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(p.view().at, "removed");
  assert.deepEqual([p.view().bots, p.view().chats, p.view().out], [[], {}, []]);
  assert.equal(tab.m.size, 0);
  const asked = d.log.length;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(d.log.length, asked, "and it asks no more");
  // Told by its own stream, as the door shuts with the last phone and nobody is left to say it.
  const last = rig();
  last.p.show();
  await settle();
  last.d.push({ type: "out" });
  last.d.mode = "dead";
  await settle();
  assert.equal(last.p.view().at, "removed");
  // Never added: said in other words.
  const never = rig({ known: false });
  never.p.show();
  await settle();
  assert.equal(never.p.view().at, "stranger");
});

test("The page hears which language the Mac's app is in, and one that says none changes nothing", async () => {
  for (const language of ["id", undefined] as const) {
    const { d, p, languages } = rig();
    d.language = language;
    p.show();
    await settle();
    assert.deepEqual(languages, language ? [language] : []);
  }
});

/* ---------- Writing ---------- */

test("What the person sends shows at once, goes once, and gives way to the chat's own", async () => {
  const { d, p } = rig();
  p.look("nova");
  p.show();
  await settle();
  p.send("nova", "Hello");
  assert.deepEqual(p.view().out.map((o) => `${o.text} ${o.is}`), ["Hello going"]);
  await settle();
  assert.deepEqual(p.view().out, []);
  assert.equal(texts(p), "a b m-id-1-of-this-phone");
  assert.equal(d.asked("do").length, 1);
});

test("A message whose answer was lost is looked for in the chat: there, it is done; not there, it says it didn't go and waits for a press", async () => {
  const there = rig();
  there.p.look("nova");
  there.p.show();
  await settle();
  there.d.does = "lost after";
  // The stream tells of it a moment later than the page could think it lost.
  there.d.streams.clear();
  there.p.send("nova", "It arrived");
  await settle();
  assert.deepEqual(there.p.view().out, []);

  const { d, p } = rig();
  p.look("nova");
  p.show();
  await settle();
  d.does = "lost";
  p.send("nova", "It didn’t");
  await settle();
  assert.deepEqual(p.view().out.map((o) => o.is), ["no"]);
  d.does = "ok";
  d.cut();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(d.asked('do {"do":"send"').length, 1, "never by itself, also as the way comes back");
  p.sendAgain(p.view().out[0].id);
  await settle();
  assert.equal(new Set(d.asked('do {"do":"send"')).size, 1, "a press sends the very same, id and all");
  assert.deepEqual(p.view().out, []);
});

test("What is written while there is no way in waits, untried, and goes in its order once there is one", async () => {
  const { d, p } = rig();
  p.look("nova");
  p.show();
  await settle();
  d.mode = "asleep";
  d.cut();
  await settle();
  p.send("nova", "One");
  p.send("nova", "Two");
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(d.asked("do"), []);
  assert.deepEqual(p.view().out.map((o) => o.is), ["waits", "waits"]);
  d.mode = "ok";
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(d.asked("do").map((l) => JSON.parse(l.slice(3)).text), ["One", "Two"]);
  assert.deepEqual(p.view().out, []);
});

test("A message the door turned away unread is tried again a little later, and one it said no to says its words", async () => {
  const { d, p } = rig();
  p.show();
  await settle();
  d.does = "often";
  p.send("nova", "One");
  await settle();
  d.does = "ok";
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(p.view().out.filter((o) => o.is !== "there"), []);
  d.does = "no";
  p.send("nova", "Two");
  await settle();
  assert.deepEqual(p.view().out.filter((o) => o.is === "no").map((o) => o.why), ["Nova is paused."]);
});

test("A page that loads again has what was written and hadn't gone, and looks for what was on its way", async () => {
  const tab = kept();
  tab.setItem(OUT_KEY, JSON.stringify([{ id: "id-of-one-before", bot: "nova", text: "On its way", at: T + 50, is: "going" }]));
  const { d, p } = rig({ kept: tab });
  assert.deepEqual(p.view().out.map((o) => o.is), ["lost"]);
  p.look("nova");
  p.show();
  await settle();
  assert.deepEqual(p.view().out.map((o) => o.is), ["no"]);
  assert.deepEqual(d.asked("do"), []);
});

/* ---------- Answering ---------- */

test("A card that was answered on another screen closes here and says so, and one answered here doesn't", async () => {
  const there = rig();
  there.d.chats.nova.push(ask(true));
  there.p.look("nova");
  there.p.show();
  await settle();
  there.d.item(ask(false));
  await settle();
  assert.deepEqual(there.p.view().elsewhere, { q: true });

  const here = rig();
  here.d.chats.nova.push(ask(true));
  here.p.look("nova");
  here.p.show();
  await settle();
  void here.p.press("q", { do: "answer", bot: "nova", item: "q", answers: [["Tuesday"]] });
  void here.p.press("q", { do: "answer", bot: "nova", item: "q", answers: [["Tuesday"]] });
  await settle();
  assert.equal(here.d.asked("do").length, 1, "two quick presses are one answer");
  here.d.item(ask(false));
  await settle();
  assert.deepEqual([here.p.view().elsewhere, here.p.view().presses], [{}, {}]);
});

test("A question that words from the box answered isn't said to be answered on another screen", async () => {
  const { d, p } = rig();
  d.chats.nova.push(ask(true));
  p.look("nova");
  p.show();
  await settle();
  d.words = true;
  p.send("nova", "Tuesday", "q");
  await settle();
  assert.deepEqual([p.view().elsewhere, p.view().out], [{}, []]);
  assert.equal((p.view().chats.nova.items[2] as { open: boolean }).open, false);
});

test("An answer that came too late reads the chat again and says it was answered elsewhere; one that was lost is never given again by itself", async () => {
  const { d, p } = rig();
  d.chats.nova.push(ask(true));
  p.look("nova");
  p.show();
  await settle();
  // It closed there and the stream hasn't said so yet.
  d.chats.nova[2] = ask(false);
  d.does = "over";
  await p.press("q", { do: "answer", bot: "nova", item: "q", answers: [["Tuesday"]] });
  await settle();
  assert.deepEqual(p.view().elsewhere, { q: true });
  assert.equal((p.view().chats.nova.items[2] as { open: boolean }).open, false);

  const lost = rig();
  lost.d.chats.nova.push(ask(true));
  lost.p.look("nova");
  lost.p.show();
  await settle();
  lost.d.does = "lost";
  await lost.p.press("q", { do: "answer", bot: "nova", item: "q", answers: [["Tuesday"]] });
  assert.deepEqual(lost.p.view().presses, { q: { is: "lost" } });
  lost.d.does = "ok";
  lost.d.cut();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(lost.d.asked("do").length, 1);
});

test("A chat is marked as read only while it is open and the page shows, as far as the newest thing on the screen", async () => {
  const { d, p, env } = rig();
  const seen = () => d.asked("do").map((l) => JSON.parse(l.slice(3)).last);
  d.bots = [{ ...nova, unread: true }];
  p.show();
  await settle();
  assert.deepEqual(seen(), []);
  p.look("nova");
  await settle();
  assert.deepEqual(seen(), ["b"], "once its chat is there, by its last item");
  d.push({ type: "bots", bots: [{ ...nova, unread: true }] });
  await settle();
  assert.deepEqual(seen(), ["b"], "the same isn't said twice");
  // Read higher up: what comes at the foot isn't on the screen.
  p.atFoot(false);
  d.item(say("c", 2));
  d.push({ type: "bots", bots: [{ ...nova, unread: true }] });
  await settle();
  assert.deepEqual(seen(), ["b"]);
  p.atFoot(true);
  await settle();
  assert.deepEqual(seen(), ["b", "c"]);
  p.look(undefined);
  d.item(say("d", 3));
  d.push({ type: "bots", bots: [{ ...nova, unread: true }] });
  await settle();
  assert.equal(seen().length, 2);
  env.shown = false;
  p.look("nova");
  await settle();
  assert.equal(seen().length, 2);
});

/* ---------- What a message is about, and a way that was made anew ---------- */

test("A message goes with the question it was written to, also after the page loaded again, and with none where there was none", async () => {
  const { d, p, tab } = rig();
  d.chats.nova.push(ask(true));
  p.look("nova");
  p.show();
  await settle();
  p.send("nova", "Tuesday", "q");
  p.send("nova", "And hello");
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(d.asked('do {"do":"send"').map((l) => JSON.parse(l.slice(3)).card), ["q", undefined]);

  // Written while there was no way in, with no question there; one came since.
  d.mode = "asleep";
  d.cut();
  await settle();
  p.send("nova", "Yes");
  p.hide();
  d.mode = "ok";
  d.chats.nova.push({ ...ask(true), id: "q2" } as PhoneItem);
  const next = rig({ kept: tab });
  next.d.chats.nova = d.chats.nova;
  next.p.look("nova");
  next.p.show();
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(next.d.asked('do {"do":"send"').map((l) => ((x) => [x.text, "card" in x])(JSON.parse(l.slice(3)))), [["Yes", false]]);

  // One whose answer was lost goes again with the question it had.
  const lost = rig();
  lost.d.chats.nova.push(ask(true));
  lost.p.look("nova");
  lost.p.show();
  await settle();
  lost.d.does = "lost";
  lost.p.send("nova", "Tuesday", "q");
  await settle();
  lost.d.does = "ok";
  lost.p.sendAgain(lost.p.view().out[0].id);
  await settle();
  assert.equal(new Set(lost.d.asked('do {"do":"send"')).size, 1);
  assert.match(lost.d.asked('do {"do":"send"')[0], /"card":"q"/);
});

test("What is typed keeps the question it is about when the chat is left, and gives it up with its last letter", () => {
  const { p } = rig();
  p.keepDraft("nova", "Tues", "q");
  assert.deepEqual([p.draft("nova"), p.draftCard("nova")], ["Tues", "q"]);
  p.keepDraft("nova", "", "q");
  assert.deepEqual([p.draft("nova"), p.draftCard("nova")], ["", undefined]);
});

test("Stop names the turn that was going as it was pressed", async () => {
  const { d, p } = rig();
  p.show();
  await settle();
  p.stop("nova", 4);
  await settle();
  assert.deepEqual(d.asked("do"), ['do {"do":"stop","bot":"nova","turn":4}']);
});

test("A phone that is stopped before it reaches the computer says at once that it needs a new picture, keeps what it has, and comes back by itself", async () => {
  const { d, p } = rig();
  p.look("nova");
  p.show();
  await settle();
  d.mode = "barred";
  d.cut();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(p.view().way, "barred");
  assert.equal(p.view().at, "in");
  assert.equal(texts(p), "a b");
  p.send("nova", "Later");
  await settle();
  assert.deepEqual(d.asked("do"), [], "and nothing is tried");
  d.mode = "ok";
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(p.view().way, "up");
  // Opened with a picture whose own way in is over.
  const old = rig({ code: "a-code-of-the-door", known: false });
  old.p.show();
  await settle();
  old.d.mode = "barred";
  await old.p.pair("iPhone");
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([old.p.view().at, old.p.view().way, old.p.view().pairing], ["opening", "barred", undefined]);
});
