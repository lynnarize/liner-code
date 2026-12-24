/*
  The Telegram line under a random order of everything: customers who write, change and take back, an owner who presses, answers by phone
  and writes themselves, pauses, settings, faults of Telegram's, a disk that refuses, crashes and restarts. Single tests hold what somebody
  thought of; these found what nobody had. After each run all is well again, comes to rest, and is held against what must be so then.

  A run is told by its number, which also stands in what it says when it fails. The same number does the same things in the same order, and
  as they meet real waits, not always the same twice. For many more: RUNS=200 FROM=5000 node --test engine/test/telegram-line-random.test.ts
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { TelegramWay } from "../../contracts/src/index.ts";
import { TgApi, TgError } from "../src/telegram/tg-api.ts";
import type { Telegram } from "../src/telegram/telegram.ts";
import { NoDraft } from "../src/telegram/types.ts";
import { type AskItem, plain, rig, type Rig, tick } from "./telegram-line-rig.ts";

const RUNS = Number(process.env.RUNS ?? 16);
const FROM = Number(process.env.FROM ?? 1);
const AT_ONCE = 6;

/** Every message of a customer's holds words nobody else's does, so it can be followed wherever it goes. */
const marks = (s: string): string[] => s.match(/\bq\d+x\b/g) ?? [];
/** Told of each message to a customer in the moment it is asked of Telegram, by the stand-in's address. */
const watching = new Map<string, (params: Record<string, unknown>) => void>();
/** How many of the next messages to a customer never leave this computer, by the same. */
const cutOff = new Map<string, number>();
const call = TgApi.prototype.call;
TgApi.prototype.call = function (this: TgApi, method, params = {}, o) {
  const left = method === "sendMessage" && params.chat_id !== 500_100 ? (cutOff.get(this["base"]!) ?? 0) : 0;
  if (left > 0) return cutOff.set(this["base"]!, left - 1), Promise.reject(new TgError("away", "Telegram can't be reached now."));
  if (method === "sendMessage") watching.get(this["base"]!)?.(params);
  return call.call(this, method, params, o);
};

async function run(seed: number, way: TelegramWay): Promise<{ wrong: string[]; log: string[] }> {
  let state = seed * 7919 + 13;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0), (state ^ (state >>> 15)) >>> 0) / 2 ** 32;
  const chance = (p: number) => random() < p;
  const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(random() * list.length)];
  const log: string[] = [];
  const wrong: string[] = [];
  const say = (s: string) => void log.push(s);
  const bad = (what: string, more: unknown = "") => (wrong.push(`${what} ${JSON.stringify(more)}`), say(`!!! ${wrong.at(-1)}`));
  const attempt = async (what: string, work: () => unknown) => {
    try {
      await work();
      say(what);
    } catch (e) {
      say(`${what}: ${e instanceof Error ? e.message : e}`);
    }
  };

  const r: Rig = await rig();
  const names = ["Rina", "Dimas", "Ayu"].slice(0, 1 + Math.floor(random() * 3));
  const wrote: { who: string; mark: string; mid: number; at: number }[] = [];
  /** When the owner last took a chat into their own hands, by writing there or by leaving it to themselves. */
  const theirs = new Map<string, number>();
  const shown = new Set<string>();
  const written = new Map<string, string[]>();
  const presses = new Map<string, number>();
  let q = 0;
  let replies = 0;
  let own = 0;
  try {
    r.box.draft = async (a) => {
      const text = `R${++replies} for ${a.name}`;
      written.set(text, [...a.said, ...(a.alsoOpen ?? [])].flatMap((x) => marks(x.text)));
      const media = a.said.slice(-a.open).some((x) => x.media);
      const x = random();
      await tick(random() * 70);
      if (x < 0.09) throw new NoDraft(x < 0.06 ? "failed" : "limit", "No.", 5, x < 0.03);
      return x < 0.12 ? { topic: "plain", question: "A question?", why: "unknown", tokens: 5 } : plain(text, media ? { why: "media" } : {});
    };
    const b = await r.connected({ way });
    const chats = () => r.t["chatsOf"](b.id);
    const of = (who: string) => chats().get(`${way === "account" ? "a" : "b"}${r.tg.person(who).id}`);
    const dir = join(r.home, "bots", b.id, "telegram", "chats");
    /** An engine that starts: what its cards show is seen, and what it takes as a press is one. */
    const engine = () => {
      // What is tried again comes round while the run goes on.
      Object.assign(r.t, { againMs: [40, 90, 150], awayMs: [15, 30, 60] });
      r.store.on((e) => void (e.type === "item" && e.item.kind === "customerask" && marks(e.item.said).forEach((m) => shown.add(m))));
      const t = r.t as unknown as { send: (l: unknown, id: string, o: { text: string }) => void };
      const send = t.send.bind(r.t);
      t.send = (l, id, o) => {
        const text = o.text.trim();
        presses.set(text, (presses.get(text) ?? 0) + 1);
        try {
          send(l, id, o);
        } catch (e) {
          presses.set(text, presses.get(text)! - 1);
          throw e;
        }
      };
    };
    engine();
    const alone = new Map<string, number>();
    watching.set(r.tg.url, (p) => {
      if (p.chat_id === r.tg.owner.id) return;
      const text = String(p.text);
      const who = /^R\d+ for (\w+)/.exec(text)?.[1];
      if (who && r.tg.person(who).id !== p.chat_id) bad("it went to somebody else", { text, to: p.chat_id });
      if (!who || presses.get(text)) return;
      alone.set(text, 1);
      const now = r.store.bots.find((x) => x.id === b.id);
      const c = of(who);
      const why = now?.paused ? "paused" : now?.telegram?.mode !== "self" ? "shown first" : !now.telegram.answers ? "answers are off" : c?.mine ? "their chat is the owner's" : c?.doubt ? "one before may have arrived" : c?.yoursAt && Date.now() - c.yoursAt < 600_000 ? "the owner wrote there" : undefined;
      if (why) bad("it went by itself", { text, why });
    });

    const acts: [number, () => unknown][] = [
      [22, async () => {
        const who = pick(names)!;
        for (let n = chance(0.3) ? 3 : 1; n > 0; n--) {
          const mark = `q${++q}x`;
          const to = chance(0.15) ? wrote.findLast((x) => x.who === who) : undefined;
          const m = r.tg.say({ from: who, text: mark, way, ...(chance(0.12) ? { media: "photo" } : {}), ...(to ? { extra: { reply_to_message: { message_id: to.mid, text: to.mark } } } : {}) });
          wrote.push({ who, mark, mid: m.message_id, at: Date.now() });
          say(`${who} writes ${mark}`);
          await tick(random() * 20);
        }
      }],
      [9, () => {
        const x = chance(0.6) ? wrote.at(-1) : pick(wrote);
        if (!x) return;
        x.mark = `q${++q}x`;
        x.at = Date.now();
        r.tg.edit({ from: x.who, text: x.mark, way, message: x.mid });
        say(`${x.who} changes #${x.mid} to ${x.mark}`);
      }],
      [way === "account" ? 4 : 0, () => {
        const x = pick(wrote.slice(-4));
        if (!x) return;
        wrote.splice(wrote.indexOf(x), 1);
        r.tg.remove({ from: x.who, message: x.mid });
        say(`${x.who} takes back ${x.mark}`);
      }],
      [way === "account" ? 4 : 0, () => {
        const x = pick(wrote);
        if (!x) return;
        theirs.set(x.who, Date.now());
        r.tg.say({ from: "owner", to: x.who, text: `mine ${++own}` });
        say(`the owner writes to ${x.who}`);
      }],
      [24, () => {
        const cards = r.cards(b.id);
        const a = chance(0.85) ? cards.findLast((x) => x.state === "waiting" || x.state === "unsure") : pick(cards);
        const what = pick(["send", "send", "own", "mine", "again", "undo"] as const)!;
        if (!a || (what === "send" && !a.draft)) return;
        const text = what === "send" ? a.draft : what === "own" ? `own ${++own}` : undefined;
        return attempt(`${what} on ${a.name} v${a.v} ${a.state}`, () => r.call("telegram.answer", { botId: b.id, ask: a.ask, v: a.v, do: text ? "send" : what, ...(text ? { text } : {}) }));
      }],
      [14, () => {
        const m = r.phone().findLast((x) => x.reply_markup?.inline_keyboard);
        const button = pick(((m?.reply_markup?.inline_keyboard ?? []) as { text: string; callback_data: string }[][]).flat());
        if (!m || !button) return;
        if (chance(0.5)) r.tg.press({ message: m.message_id, data: button.callback_data });
        else r.tg.say({ from: "owner", text: `phone ${++own}`, reply: m.message_id });
        say(`on the phone, #${m.message_id}: ${button.text} or an answer`);
      }],
      [6, () => attempt("paused or not", () => r.call("bots.update", { id: b.id, paused: !r.bot(b.id).paused }))],
      [9, () => attempt("another mode", () => r.call("telegram.update", { botId: b.id, mode: chance(0.7) ? "self" : "show", answers: chance(0.8) }))],
      [3, () => (r.box.stamp = String(random()))],
      [way === "account" ? 2 : 0, () => {
        const c = pick(chats().rows());
        if (!c) return;
        theirs.set(c.name, Date.now());
        return attempt(`${c.name} is the owner's, or not`, () => r.call("telegram.mine", { botId: b.id, customer: c.id, mine: !c.mine }));
      }],
      [5, () => {
        const [t, store] = [r.t, r.store];
        r.again();
        // An engine that was killed writes nothing more, and what it had asked of Telegram was asked all the same.
        (t as unknown as { kept: Map<string, unknown> }).kept.clear();
        store.flush = () => {};
        store.putItem = (_t, i) => i;
        store.putBot = (x) => x;
        engine();
        say("killed, and started");
      }],
      [3, async () => (await r.t.stop(), r.again(), engine(), say("quit, and started"))],
      [9, () => {
        const status = pick([500, "cut", "lost", "lost", "hang", 429, 400] as const)!;
        const method = pick(["sendMessage", "sendMessage", "sendMessage", "getUpdates", "editMessageText", "forwardMessage"])!;
        r.tg.fault({ method, status: method === "getUpdates" ? 500 : status, after: 1, times: 1, ...(method === "sendMessage" ? { to: "customer" } : {}) });
        say(`${method} will end in ${status}`);
      }],
      [process.getuid?.() === 0 ? 0 : 3, () => {
        if (!existsSync(dir)) return;
        chmodSync(dir, 0o500);
        void tick(20 + random() * 200).then(() => chmodSync(dir, 0o700));
        say("the disk refuses for a while");
      }],
      [6, () => r.t["look30"]()],
      [4, () => (cutOff.set(r.tg.url, 1 + Math.floor(random() * 4)), say("no internet for a moment"))],
    ];
    const sum = acts.reduce((n, [x]) => n + x, 0);
    for (let steps = 25 + Math.floor(random() * 20); steps > 0; steps--) {
      let x = random() * sum;
      await acts.find(([n]) => (x -= n) < 0)![1]();
      await tick(random() * (chance(0.5) ? 12 : 70));
    }

    // All is well again, and nothing more comes.
    say("---- all is well again");
    r.tg.faults.length = 0;
    cutOff.delete(r.tg.url);
    await tick(230);
    if (existsSync(dir)) chmodSync(dir, 0o700);
    await r.call("bots.update", { id: b.id, paused: false });
    await r.call("telegram.update", { botId: b.id, answers: true });
    const line = () => (r.t as unknown as { lines: Map<string, ReturnType<Telegram["lines"]["get"]> & object> }).lines.get(b.id)!;
    for (let looks = 0; looks < 3; looks++) {
      if (looks) r.t["look30"]();
      let still = 0;
      for (const end = Date.now() + 17_000; still < 5; ) {
        await tick(30);
        const l = line();
        still = !l.timers.size && !l.jobs.size && !l.queue.length && !l.phoning && !l.want.size && !r.t["sends"].size && !r.tg.shops[0].updates.length ? still + 1 : 0;
        if (Date.now() > end) return bad("it never comes to rest"), { wrong, log };
      }
    }
    await tick(330);
    hold(r, b.id, { way, names, wrote, theirs, shown, written, presses, alone, of, bad });
  } finally {
    watching.delete(r.tg.url);
    await r.end();
  }
  return { wrong, log };
}

/** What must be so once all has come to rest. */
function hold(r: Rig, id: string, o: { way: TelegramWay; names: string[]; wrote: { who: string; mark: string; mid: number; at: number }[]; theirs: Map<string, number>; shown: Set<string>; written: Map<string, string[]>; presses: Map<string, number>; alone: Map<string, number>; of: (who: string) => ReturnType<ReturnType<Telegram["chatsOf"]>["get"]>; bad: (what: string, more?: unknown) => void }) {
  const { bad } = o;
  const cards = r.cards(id);
  const waits = (x?: { state: string }) => x?.state === "waiting" || x?.state === "unsure";
  let waiting = 0;
  for (const who of o.names) {
    const c = o.of(who);
    if (!c) continue;
    const a = c.ask;
    const card = cards.find((x) => x.id === a?.item);
    if (a?.state === "sending") bad("one is on its way for ever", who);
    if (waits(a) && !a!.tookBack) waiting++;
    if (waits(a) && (card?.state !== a!.state || card.v !== a!.v || card.said !== a!.said)) bad("a card isn't as its ask", { ask: a, card });
    if (c.open.length && !c.mine && !waits(a)) bad("words wait with no card", { who, ask: a?.state });
    if (c.open.length && !c.mine) for (const m of c.lines.filter((x) => c.open.includes(x.id)).flatMap((x) => marks(x.text))) if (!marks(card?.said ?? "").includes(m)) bad("what waits isn't on its card", { m, said: card?.said });
    if (a?.state === "waiting" && a.held && !a.tookBack && !c.mine) bad("a card says that it is paused, and it isn't", a.said);
    if (a?.state === "waiting" && o.way === "bot") {
      const photos = c.lines.filter((x) => x.media && a.open?.includes(x.id));
      if (photos.length && photos.every((x) => x.passed) && a.passedOn !== true) bad("a photo is there, and its card doesn't say so", a.said);
    }
    if (a?.item && a.state === "waiting" && !a.tookBack && !r.phone().some((m) => String(m.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data).startsWith(`${a.key}:${a.v}:`))) bad("the phone wasn't told", a.said);
    const twice = new Map<string, number>();
    for (const m of r.tg.chat(who)) {
      if (!m.sender_business_bot && !m.from.is_bot) continue;
      twice.set(m.text!, (twice.get(m.text!) ?? 0) + 1);
      if (!c.lines.some((x) => x.mid === m.message_id) && o.way === "account") bad("it arrived and isn't in the chat", m.text);
    }
    for (const [text, n] of twice) if (/^(R\d|own|phone)/.test(text) && n > (o.presses.get(text) ?? 0) + (o.alone.get(text) ?? 0)) bad("it was sent more often than anybody said", { text, n });
  }
  for (const x of cards) if ((waits(x) || x.state === "sending") && !o.names.some((who) => o.of(who)?.ask?.item === x.id)) bad("a card waits that nothing stands behind", x.said);
  const row = r.bot(id);
  if ((row.customersWait?.count ?? 0) !== waiting) bad("the bot's row counts otherwise", { row: row.customersWait, waiting });
  if (row.customersWriting) bad("its row says it writes for ever");
  const used = new Set([...cards.map((x: AskItem) => x.draft), ...r.sent().map((x) => x.text)]);
  const read = new Set([...o.written].flatMap(([text, m]) => (used.has(text) ? m : [])));
  for (const x of o.wrote) {
    const c = o.of(x.who);
    const line = c?.lines.find((y) => y.mid === x.mid);
    if (!c || !line) bad("a message was lost", x);
    else if (marks(line.text)[0] !== x.mark) bad("the chat has older words", { x, has: line.text });
    // Nobody's newest words are over with nobody having seen them.
    else if (!c.open.includes(line.id) && !c.mine && Math.max(c.yoursAt ?? 0, o.theirs.get(x.who) ?? 0) < x.at - 1500 && !o.shown.has(x.mark) && !read.has(x.mark)) bad("words are over that nobody saw", { x, ask: c.ask?.state });
  }
}

test("In whatever order customers write, change and take back, the owner presses and answers, and Telegram, the disk and the engine fail, nothing goes twice, to somebody else or unseen, and nothing is left waiting unsaid", { timeout: 60_000 + RUNS * 10_000 }, async () => {
  const error = console.error;
  console.error = () => {};
  const wrong: string[] = [];
  let next = FROM;
  try {
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        while (next < FROM + RUNS) {
          const seed = next++;
          const way = seed % 2 ? "account" : "bot";
          const x = await run(seed, way);
          if (x.wrong.length) wrong.push(`run ${seed} (${way}):\n  ${x.wrong.join("\n  ")}\n  what happened:\n    ${x.log.join("\n    ")}`);
        }
      }),
    );
  } finally {
    console.error = error;
  }
  assert.equal(wrong.length, 0, wrong.join("\n\n"));
});
