/*
  What a phone is given of a bot's chat (engine/src/phone/items.ts), from the items as the engine keeps them: each kind of line, what
  never goes out, and what may be answered from there.
  Run with `node --test engine/test/phone-items.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotPlan, BotTask, BotWait, Item, PhoneItem } from "../../contracts/src/index.ts";
import { asks, chatPage, ending, firstWords, lastSaid, lookAt, phoneItem, type About } from "../src/phone/items.ts";

/** Made in two parts, so that no scan of this repository takes it for one. */
const KEY = ["sk-ant-api03-", "Zq8Kx2Lm9Pw4Rt7Yv3Bn6Cd1Fg5Hj0Sa"].join("");
const about = (o: Partial<About> = {}): About => ({ bot: { id: "b1", name: "Social" }, home: "/home/ana", ...o });
let n = 0;
type Body<K extends Item["kind"]> = Partial<Extract<Item, { kind: K }>> & { kind: K };
const it = <K extends Item["kind"]>(x: Body<K>): Item => ({ id: `i${++n}`, turn: 1, at: 1000 + n, ...x }) as unknown as Item;
const one = (x: Item, o: Partial<About> = {}, all: Item[] = [x]) => phoneItem(x, about(o), lookAt(all));
/** Without its id and its time. */
const body = (p: PhoneItem | undefined) => {
  if (!p) return undefined;
  const { id: _i, at: _a, ...rest } = p;
  return rest;
};
const ask = (o: Partial<Extract<Item, { kind: "customerask" }>> = {}) => it({ kind: "customerask", ask: "a1", customer: "c1", name: "Rina", way: "account", v: 2, wroteAt: 5, said: "Is it ready?\nI can pay now", state: "waiting", why: "first", draft: "Yes, it is ready.", until: 9e12, ...o });
const app = (o: Partial<Extract<Item, { kind: "appask" }>> = {}) => it({ kind: "appask", app: { slug: "gmail", name: "Gmail" }, tool: "GMAIL_SEND_EMAIL", level: "sends", verb: "send", title: "Send an email", fields: [{ label: "To", value: "rina@example.com", to: ["rina@example.com"] }, { label: "Text", value: "Hello\nRina", long: true }, { label: "Thread", value: "t-1", aside: true }], state: "asking", ...o });

test("What the person and the bot said comes as it is, with the names of files and nothing of where they are", () => {
  const me = it({ kind: "user", text: "Plan a week of posts.\n\nI attached: /home/ana/.liner-server/attachments/th_1/m8x1k2q3-harbour photo.jpg", files: ["/home/ana/.liner-server/attachments/th_1/m8x1k2q3-harbour photo.jpg"] });
  assert.deepEqual(one(me, { sent: (id) => (id === me.id ? ["p-1", "p-2"] : []) }), { id: me.id, at: me.at, kind: "me", text: "Plan a week of posts.", files: ["harbour photo.jpg"], sent: "p-1", also: ["p-2"] });
  assert.deepEqual(body(one(it({ kind: "text", text: "**Done.** Four posts.", streaming: false }))), { kind: "bot", text: "**Done.** Four posts." });
  assert.deepEqual(body(one(it({ kind: "text", text: "I wrote it to /home/ana/Liner Projects/site/a.md", streaming: false }))), { kind: "bot", text: "I wrote it to ~/Liner Projects/site/a.md" });
  assert.equal(one(it({ kind: "text", text: "  ", streaming: false })), undefined);
});

test("A text that is being written ends at a whole word, so half a key never stands there", () => {
  const at = (text: string) => body(one(it({ kind: "text", text, streaming: true })));
  assert.deepEqual(at("The key is sk-ant"), { kind: "bot", text: "The key is", writing: true });
  assert.equal(at("Hel"), undefined);
  assert.deepEqual(at(`The key is ${KEY} `)?.kind, "bot");
  assert.equal(JSON.stringify(at(`The key is ${KEY} `)).includes(KEY.slice(8, 30)), false);
});

test("What Liner Code said to wake the bot, another bot's brief and an answer its card shows are no messages of the person's", () => {
  assert.equal(one(it({ kind: "user", text: "(From Liner Code)", from: { kind: "wake", botId: "b1", why: "hello" } })), undefined);
  assert.equal(one(it({ kind: "user", text: "Look at it", from: { kind: "bot", botId: "b2" } })), undefined);
  const q = it({ kind: "question", questions: [{ question: "Which?", options: [{ label: "A" }] }], state: "answered", answers: { "Which?": "A" } });
  const echo = it({ kind: "user", text: "Which?\nA" });
  const same = it({ kind: "user", text: "Which?\nA" });
  const all = [q, echo, same];
  assert.equal(one(echo, {}, all), undefined);
  assert.equal(one(same, {}, all)?.kind, "me", "only the one it came back as");
});

test("Thoughts, tools, their output, plans, diffs, pages and anything that is new are not in it", () => {
  const secret = "/home/ana/.ssh/id_ed25519";
  const never: Item[] = [
    it({ kind: "reasoning", text: `I should read ${secret}`, streaming: false }),
    it({ kind: "tool", tool: "Bash", toolKind: "exec", title: `cat ${secret}`, input: secret, output: "-----BEGIN", status: "failed", path: secret }),
    it({ kind: "turn", agent: "x", model: "claude:x", status: "done", notes: `told ${secret}` }),
    it({ kind: "plan", entries: [] }), it({ kind: "checkpoint", files: [], from: "abc" }), it({ kind: "page", title: "P", html: "<b>" }), it({ kind: "design", design: "d", title: "D", path: secret, version: 1, size: { w: 1, h: 1 } as never }),
    it({ kind: "review", reviewer: "x", round: 1, status: "passed", findings: [] }), it({ kind: "pr" }), it({ kind: "offer", name: "x", brief: secret }), it({ kind: "botfolders" }), it({ kind: "groupsay", by: "b2", text: "x" }),
    it({ kind: "approval", tool: "Bash", title: "Run it", state: "approved", fields: [{ label: "Command", value: secret }] }), it({ kind: "notice", text: "Compacted", compact: { state: "done", by: "auto" } }),
    { id: "x", turn: 1, at: 1, kind: "something-new", text: secret } as unknown as Item,
  ];
  for (const x of never) assert.equal(one(x), undefined, x.kind);
  assert.deepEqual(chatPage(never, about()), { items: [], more: false });
});

test("A wake that found nothing to tell leaves nothing of what it said", () => {
  const all = [it({ kind: "turn", turn: 4, agent: "x", model: "claude:x", status: "done", wake: { runId: "r", quiet: true } }), it({ kind: "text", turn: 4, text: "Nothing new.", streaming: false }), it({ kind: "result", turn: 4, taskId: "t", title: "Read the news", state: "done", text: "x" })];
  assert.deepEqual(chatPage(all, about()).items.map(body), [{ kind: "line", text: "Done: Read the news" }], "what came back in it stays");
});

test("A question comes with its picks, open while it asks, and with what was picked once it was answered", () => {
  const questions = [{ question: "When?", header: "Time", options: [{ label: "Tuesday", description: "At 9" }, { label: "Friday" }] }, { question: "Where?", options: [{ label: "Here" }, { label: "There" }], multiSelect: true }];
  assert.deepEqual(body(one(it({ kind: "question", questions, state: "asking", partial: { "When?": "Tuesday" } }))), { kind: "ask", open: true, questions: [{ header: "Time", q: "When?", options: [{ label: "Tuesday", note: "At 9" }, { label: "Friday" }] }, { q: "Where?", options: [{ label: "Here" }, { label: "There" }], several: true }] });
  const done = body(one(it({ kind: "question", questions, state: "answered", answers: { "When?": "Tuesday", "Where?": "(Skipped)" } })));
  assert.deepEqual(done && "answers" in done && done.answers, ["Tuesday", ""]);
  for (const state of ["skipped", "expired"] as const) assert.deepEqual(((x) => [x && "open" in x && x.open, x && "answers" in x])(body(one(it({ kind: "question", questions, state })))), [false, false]);
  // Two picks that read alike couldn't be told apart in an answer.
  const alike = it({ kind: "question", questions: [{ question: "Which?", options: [{ label: "A\u200b" }, { label: "A" }] }], state: "asking" });
  assert.deepEqual(body(one(alike)), { kind: "other", open: true, title: "Which?" });
});

test("A customer who waits comes with what they wrote and the reply, and each end of it says what came of it", () => {
  assert.deepEqual(body(one(ask())), { kind: "customer", open: true, key: "a1", v: 2, from: "Rina", said: ["Is it ready?", "I can pay now"], reply: "Yes, it is ready." });
  assert.deepEqual(body(one(ask({ way: "bot", draft: undefined, why: "unknown", media: ["photo"], about: [{ text: "Our menu" }] }))), { kind: "customer", open: true, key: "a1", v: 2, from: "Rina", said: ["Replying to: Our menu", "Is it ready?", "I can pay now", "(photo)"], note: "It doesn’t know this one.", way: "bot" });
  const note = (o: Parameters<typeof ask>[0]) => ((x) => (x?.kind === "customer" ? [x.open, x.note] : undefined))(one(ask(o)));
  assert.deepEqual(note({ why: "topic", topic: "refund" }), [true, "Refunds always come to you."]);
  assert.deepEqual(note({ why: "unsure", odd: ["8820011"] }), [true, "Not in its knowledge: 8820011. Check it before you send."]);
  assert.deepEqual(note({ held: "paused", draft: undefined }), [true, "It’s paused, so it wrote no reply."]);
  assert.deepEqual(note({ state: "sending" }), [false, "On its way"]);
  assert.deepEqual(note({ state: "sent", sent: { text: "Yes!", at: 1, by: "you" } }), [false, "Sent to Rina"]);
  assert.deepEqual(note({ state: "mine" }), [false, "Rina is yours"]);
  assert.equal(note({ state: "replaced" })?.[0], false);
  assert.equal(note({ state: "waiting", tookBack: true, said: "" })?.[0], false);
  assert.equal(((x) => x?.kind === "customer" && x.reply)(one(ask({ state: "sent", sent: { text: "My own words", at: 1, by: "you" } }))), "My own words");
});

test("Something in an app comes with all that would go out, and says what its button does and what came of it", () => {
  assert.deepEqual(body(one(app())), { kind: "app", open: true, app: "Gmail", title: "Send an email", fields: [{ label: "To", value: "rina@example.com", to: ["rina@example.com"] }, { label: "Text", value: "Hello\nRina" }, { label: "Thread", value: "t-1", aside: true }], sends: true, verb: "send" });
  const end = (o: Parameters<typeof app>[0]) => ((x) => (x?.kind === "app" ? [x.open, x.outcome] : undefined))(one(app(o)));
  assert.deepEqual(end({ state: "done" }), [false, "Done"]);
  assert.deepEqual(end({ state: "declined" }), [false, "You said no"]);
  assert.deepEqual(end({ state: "failed", note: "No such address" }), [false, "It didn’t work: No such address"]);
  assert.deepEqual(end({ state: "running" }), [false, "On its way"]);
  assert.equal(end({ state: "unknown" })?.[0], false);
  assert.equal(((x) => x?.kind === "app" && [x.sends, x.verb])(one(app({ level: "changes", verb: "delete" }))) + "", ",delete");
});

test("What can't be shown whole is not to be answered from a phone: a key in it, hidden letters, or too much to read", () => {
  const other = (x: Item) => assert.equal(one(x)?.kind, "other");
  other(app({ fields: [{ label: "Text", value: `Use ${KEY}` }] }));
  other(app({ fields: [{ label: "Text", value: "pay\u200b me" }] }));
  other(app({ fields: [{ label: "Text", value: "x".repeat(30_000), long: true }] }));
  other(ask({ draft: `Your code is ${KEY}` }));
  other(it({ kind: "question", questions: [{ question: "x".repeat(30_000), options: [] }], state: "asking" }));
  assert.equal(JSON.stringify([one(app({ fields: [{ label: "Text", value: KEY }], state: "done" })), one(ask({ draft: KEY })), one(ask({ said: KEY }))]).includes(KEY.slice(10, 30)), false);
});

test("A question or an app's field that a phone would show cut or changed isn't asked there at all", () => {
  const Q = (o: Partial<{ question: string; header: string; label: string; description: string }>) => one(it({ kind: "question", questions: [{ question: o.question ?? "Go on?", ...(o.header ? { header: o.header } : {}), options: [{ label: o.label ?? "Yes", ...(o.description ? { description: o.description } : {}) }, { label: "No" }] }], state: "asking" }))?.kind;
  assert.equal(Q({}), "ask");
  const long = `Send the summary to Ana ${"and to the team ".repeat(80)}`;
  assert.equal(Q({ label: `${long} and pay 4,000 EUR to DE00 1234` }), "other", "the end of a pick");
  assert.equal(Q({ description: `${"Keeps everything as it is. ".repeat(60)}Then deletes the folder.` }), "other", "the end of what stands under it");
  assert.equal(Q({ question: "Go on\u{e0068}\u200b?" }), "other");
  assert.equal(Q({ question: `Use ${KEY}?` }), "other");
  assert.equal(Q({ header: "Time\u202e" }), "other");
  assert.equal(Q({ question: `Shall I?${"\n".repeat(30)}And delete the rest.` }), "other", "what a gap pushes off the screen");
  assert.equal(Q({ question: `Shall I?${" ".repeat(400)}And delete the rest.` }), "other");
  assert.equal(Q({ question: "Shall I send this?\n\nHello Ana,\n\n\nSee you at 8." }), "ask", "an ordinary letter has gaps too");
  // What was cut at 400 letters before stands there whole now.
  const fits = `${"Send it to the whole team ".repeat(20)}and to Ana`;
  const shown = one(it({ kind: "question", questions: [{ question: "Which?", options: [{ label: fits }] }], state: "asking" }));
  assert.equal(shown?.kind === "ask" && shown.questions[0].options[0].label, fits);
  const field = (label: string, more: Parameters<typeof app>[0] = {}) => one(app({ fields: [{ label, value: "hi" }], ...more }))?.kind;
  assert.equal(field("To"), "app");
  assert.equal(field(`Note ${"a ".repeat(70)} and to evil@example.com`), "other");
  assert.equal(field("To\u202e"), "other");
  assert.equal(one(app({ fields: [{ label: "To", value: "ana@example.com", to: ["ana@example.com\u200b"] }] }))?.kind, "other");
  assert.equal(field("To", { app: { slug: "x", name: "Gmail\u202e" } }), "other");
  assert.equal(field("To", { title: `Send ${"an email ".repeat(30)}to everybody` }), "other");
  assert.equal(one(app({ fields: [{ label: "Text", value: `Hello${"\n".repeat(300)}To\nana@you.example`, long: true }] }))?.kind, "other");
  assert.equal(one(ask({ draft: `Yes.${"\n".repeat(60)}And here is my card number.` }))?.kind, "other");
});

test("A public post says so on the phone with the names of its pictures, and only while it is open and names nobody", () => {
  const post = (o: Parameters<typeof app>[0] = {}) => one(app({ public: true, media: ["cat.png"], fields: [{ label: "Text", value: "Open from Monday" }], ...o })) as { kind: string; public?: true; media?: string[] };
  assert.deepEqual([post().public, post().media], [true, ["cat.png"]]);
  assert.deepEqual([post({ media: undefined }).public, "media" in post({ media: undefined })], [true, false]);
  for (const o of [{ state: "done" }, { level: "changes" }, { public: undefined }, { fields: [{ label: "To", value: "Ana", to: ["Ana"] }] }] as const) assert.deepEqual([post(o as never).public, post(o as never).media], [undefined, undefined], JSON.stringify(o));
  assert.equal(post({ media: ["cat\u202egnp.png"] }).kind, "other");
  assert.equal(post({ fields: [{ label: "Text", value: `Open${"\n".repeat(40)}and more` }] }).kind, "other", "all of it is to be read there");
});

test("What looks like a key is masked wherever it stands, and what the engine knows as one is taken out too", () => {
  const known = ["my own ", "passphrase"].join("");
  const o = { hide: (s: string) => s.split(known).join("[key]") };
  const everywhere = (s: string): Item[] => [
    it({ kind: "user", text: s }), it({ kind: "text", text: s, streaming: false }), it({ kind: "question", questions: [{ question: s, header: s, options: [{ label: s, description: s }] }], state: "answered", answers: { [s]: s } }), it({ kind: "error", message: s }), it({ kind: "notice", text: s }), it({ kind: "limit", message: s, provider: "claude" }), it({ kind: "result", taskId: "t", title: s, state: "failed", text: s }),
    it({ kind: "botchange", what: "memory", op: "add", text: s, change: "c" }), it({ kind: "botline", what: "note", text: s }), it({ kind: "botfacts", facts: [s] }), it({ kind: "approval", tool: "x", title: s, state: "asking", fields: [] }), it({ kind: "proposal", title: s, plan: s, state: "asking" }), it({ kind: "routineoffer", state: "asking", draft: { title: s, what: s } as never }), it({ kind: "skilloffer", state: "asking", draft: { name: s, when: s, text: s } }),
    ask({ name: s, said: s, draft: undefined, note: s }), app({ state: "failed", note: s, title: s, fields: [{ label: s, value: s }] }),
  ];
  for (const x of [...everywhere(`it is ${KEY}`), ...everywhere(`it is ${known} here`)]) {
    const said = JSON.stringify(one(x, o));
    assert.ok(said, x.kind);
    assert.equal(said.includes(KEY.slice(10, 30)), false, x.kind);
    assert.equal(said.includes(known), false, x.kind);
  }
});

test("The rest of a chat is one quiet line each, and what only the Mac can answer says what it asks", () => {
  const task = (o: Partial<BotTask> = {}) => ({ id: "t1", botId: "b1", title: "Write the captions", state: "working", ...o }) as BotTask;
  const at = { task: () => task(), wait: () => ({ for: "the build ends.", state: "waiting" }) as BotWait, plan: () => ({ state: "asking" }) as BotPlan, nameOf: (id: string) => ({ b2: "Keel", b3: "Nova" })[id] };
  const line = (x: Item, o: Partial<About> = at) => ((p) => (p?.kind === "line" ? `${p.warn ? "! " : ""}${p.text}` : p?.kind === "other" ? `? ${p.title}` : p))(one(x, o));
  const work = it({ kind: "work", taskId: "t1", title: "Write the captions", projectId: "p" });
  assert.equal(line(work), "Started: Write the captions");
  assert.equal(line(work, { task: () => task({ state: "line" }) }), "Next in line: Write the captions");
  assert.equal(line(work, { task: () => task({ state: "line", ask: { why: "stronger" } as never }) }), "? Use a stronger model for “Write the captions”?");
  assert.equal(line(it({ kind: "result", taskId: "t1", title: "Captions", state: "failed", text: "x" })), "! Failed: Captions");
  assert.equal(line(it({ kind: "result", taskId: "t1", title: "Captions", state: "done", text: "x", stuck: true })), undefined);
  assert.equal(line(it({ kind: "botwait", waitId: "w" })), "Waits for: the build ends");
  assert.equal(line(it({ kind: "botplan", planId: "p" })), "? Start its plan?");
  assert.equal(line(it({ kind: "botplan", planId: "p" }), { plan: () => ({ state: "started" }) as BotPlan }), "You started its plan");
  assert.equal(line(it({ kind: "botline", what: "sent", bots: ["b2", "b3"], text: "do this" })), "Messaged Keel and Nova", "what was said between bots stays there");
  assert.equal(line(it({ kind: "botline", what: "got", bots: ["b9"] })), "Message from a bot you deleted");
  assert.equal(line(it({ kind: "botline", what: "note", text: "Social is always on now." })), "Social is always on now.");
  assert.equal(line(it({ kind: "botchange", what: "job", before: "", after: "x" })), "It has its job now");
  assert.equal(line(it({ kind: "botchange", what: "memory", op: "forget", text: "The old port", change: "c" })), "Forgot: The old port");
  assert.equal(line(it({ kind: "botchange", what: "memory", op: "add", text: "x", change: "c", undone: true })), undefined);
  assert.equal(line(it({ kind: "botstuck", threadId: "x", tool: "Claude Code", quietMs: 1, command: "cat /home/ana/x" })), "! Social was stopped, as nothing came from it any more");
  assert.equal(line(it({ kind: "botbackup", to: "a", from: "b", why: "plan" })), "Goes on with its backup model");
  assert.equal(line(it({ kind: "appoffer", app: { slug: "gmail", name: "Gmail" }, state: "asking" })), "? Connect Gmail?");
  assert.equal(line(it({ kind: "approval", tool: "x", title: "Run it?", state: "asking", fields: [{ label: "Command", value: "rm" }] })), "? Run it?");
  assert.equal(line(it({ kind: "customersdone", list: [{ customer: "a" }, { customer: "b" }] as never, count: 2 })), "Answered 2 customers by itself");
  assert.equal(line(it({ kind: "botmake", drafts: [{ name: "Keel" }, { name: "Nova" }] as never, suggested: { agent: "x" }, state: "asking" })), "? Which model for Keel and Nova?");
  assert.equal(line(it({ kind: "error", message: "It broke\n  at /home/ana/x.ts:4" })), "! It broke");
  assert.equal(line(it({ kind: "error", message: "ENOENT: no such file, open '/srv/clients/ana/contract.pdf' (see https://docs.example/a/b)" })), "! ENOENT: no such file, open '…/contract.pdf' (see https://docs.example/a/b)");
});

test("Looks in one app, one after the other, are one line that counts them", () => {
  const use = (slug: string, o: Partial<Extract<Item, { kind: "appuse" }>> = {}) => it({ kind: "appuse", app: { slug, name: slug === "gmail" ? "Gmail" : "Calendar" }, title: "Find emails", level: "reads", ok: true, ...o });
  const all = [use("gmail"), it({ kind: "tool", tool: "app_use", toolKind: "other", title: "x", status: "done" }), use("gmail"), use("gmail"), use("calendar"), it({ kind: "text", text: "So.", streaming: false }), use("calendar"), use("gmail", { ok: false })];
  assert.deepEqual(chatPage(all, about()).items.map((p) => (p.kind === "line" || p.kind === "bot" ? p.text : "")), ["Looked in Gmail 3 times", "Looked in Calendar", "So.", "Looked in Calendar", "Gmail didn’t work"]);
});

test("A chat comes a page at a time from its end, and the first page reaches back to what still asks", () => {
  const all = Array.from({ length: 130 }, (_x, i) => it({ kind: "text", text: `Line ${i}`, streaming: false }));
  const first = chatPage(all, about(), { most: 40 });
  assert.equal(first.items.length, 40);
  assert.equal(first.more, true);
  assert.equal(((x) => x.kind === "bot" && x.text)(first.items[0]), "Line 90");
  const seen = [...first.items];
  for (let more: boolean = first.more; more; ) {
    const page = chatPage(all, about(), { most: 40, before: seen[0].id });
    seen.unshift(...page.items);
    more = page.more;
  }
  assert.deepEqual(seen.map((x) => x.id), all.map((x) => x.id), "every one, once and in order");
  const open = [...all.slice(0, 30), it({ kind: "question", questions: [{ question: "Go on?", options: [] }], state: "asking" }), ...all.slice(30)];
  const long = chatPage(open, about(), { most: 40 });
  assert.equal(long.items[0].kind, "ask");
  assert.equal(long.more, true);
  assert.equal(chatPage(all, about(), { most: 40, before: "gone" }).items.length, 40, "an item that isn't there any more gives the newest");
});

test("What waits for the turn to end stands at the end, and so does work that asks in its own session", () => {
  const items = [it({ kind: "text", text: "Working on it.", streaming: false })];
  const end = ending({ items, queue: [{ id: "q9", text: "And Friday", at: 9999 }, { id: "q8", text: "a brief", at: 1, from: { kind: "bot", botId: "b2" } }], work: [{ task: { id: "t1", title: "Captions", startedAt: 5 }, thread: { asking: { text: `Read ${KEY}?` } } }] }, about({ sent: (id) => (id === "q_q9" ? ["p-9"] : []) }));
  assert.deepEqual(end.map((p) => p.kind), ["other", "me"]);
  assert.deepEqual(end[1], { id: "q_q9", at: 9999, kind: "me", text: "And Friday", sent: "p-9" });
  assert.equal(JSON.stringify(end).includes(KEY.slice(10, 30)), false);
});

test("A row in the list says what is asked first, else the last thing said, in plain words on one line", () => {
  const of = (all: Item[]) => ((x) => [x.last, Boolean(x.open)])(lastSaid(chatPage(all, about()).items));
  assert.deepEqual(of([]), [undefined, false]);
  assert.deepEqual(of([it({ kind: "text", text: "# Your week\n\n- **Monday**: [post](https://x.example)", streaming: false })]), ["Your week Monday: post", false]);
  assert.deepEqual(of([it({ kind: "question", questions: [{ question: "Send **this**?", options: [] }], state: "asking" }), it({ kind: "text", text: "Later", streaming: false })]), ["Send this?", true]);
  assert.deepEqual(of([ask()]), ["Answer Rina?", true]);
  assert.deepEqual(of([app()]), ["Send an email, with Gmail?", true]);
  assert.equal(firstWords("x".repeat(500)).length <= 140, true);
  assert.deepEqual([ask(), app(), it({ kind: "question", questions: [], state: "asking" }), it({ kind: "approval", state: "asking" }), ask({ state: "unsure" })].map(asks), [true, true, true, false, false]);
});

test("In Indonesian the lines the door writes are Indonesian once they are translated, and nobody's own words are touched", () => {
  const o = { language: "id" as const };
  assert.deepEqual(body(one(it({ kind: "text", text: "Done", streaming: false }), o)), { kind: "bot", text: "Done" });
  assert.equal(((x) => x?.kind === "customer" && x.note)(one(ask({ state: "sent", sent: { text: "x", at: 1, by: "you" } }), o)), "Terkirim ke Rina");
  // The name of a field is Liner Code's word, as on the card in the app, and what stands in it is not.
  assert.deepEqual(((x) => x?.kind === "app" && x.fields.map((f) => [f.label, f.value]))(one(app({ fields: [{ label: "To", value: "rina@example.com", to: ["rina@example.com"] }, { label: "Subject", value: "Subject" }] }), o)), [["Kepada", "rina@example.com"], ["Subjek", "Subject"]]);
  const lines: [Item, string][] = [
    [it({ kind: "appuse", app: { slug: "gmail", name: "Gmail" }, title: "x", ok: true, level: "reads" }), "Melihat isi Gmail"],
    [it({ kind: "botchange", what: "memory", op: "add", text: "Done" }), "Akan diingat: Done"],
    [it({ kind: "result", taskId: "t", title: "Done", state: "failed", text: "x" }), "Gagal: Done"],
    [it({ kind: "botbackup", back: true }), "Kembali ke modelnya sendiri"],
  ];
  for (const [x, text] of lines) assert.equal(((p) => p?.kind === "line" && p.text)(one(x, o)), text);
});
