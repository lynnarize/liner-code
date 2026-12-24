/*
  A bot's apps on screen (Gmail, a calendar, documents, through the person's own Composio account): what the pop-up, the cards, the
  settings and the lists say and work out from data (ui/src/app/bots/apps/app-words.ts, app-list.ts, open-apps.ts).
  Run with `node --test engine/test/apps-ui-words.test.ts`.
*/
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { build as esbuild } from "esbuild";
import type { AppAskItem, AppField, AppsStatus, AppUseItem, Bot, ConnectedApp, Item } from "../../contracts/src/index.ts";
import { APP_SLUG, NO_APPS } from "../../contracts/src/index.ts";
import { APP_KINDS, KNOWN_APPS } from "../../ui/src/app/bots/apps/app-list.ts";
import { accountWords, appAskLine, appLine, appsLine, askDone, botsFor, cardWaits, DOES, fieldsOf, flipBot, hadWords, headOf, letterOf, listFor, newOf, offerDone, offerNow, offersLook, readGroups, readWords, signOutWords, stepOf, toWords, waitNote, whoWords, type Ask, type Offer } from "../../ui/src/app/bots/apps/app-words.ts";
import { fieldsFor } from "../src/apps-composio/words.ts";
import { ROOT, shelve, type Dictionary } from "../../ui/lang/dictionary.ts";
import { wrap } from "../../ui/lang/transform.ts";
import { onOpenApps, openApps, type AppsAsk } from "../../ui/src/app/bots/apps/open-apps.ts";
import { botLine, botWaits } from "../../ui/src/app/bots/words.ts";
import { cardTitle, countNeedsYou, inboxRows, type InboxState } from "../../ui/src/app/inbox-list.ts";

const gmail = { slug: "gmail", name: "Gmail" };
const app = (o: Partial<ConnectedApp> = {}): ConnectedApp => ({ ...gmail, changes: "asks", bots: ["a"], since: 1, ...o });
const on = (o: Partial<AppsStatus> = {}): AppsStatus => ({ account: "on", how: "signin", apps: [], browser: true, ...o });
const bot = (id: string, name: string, o: Partial<Bot> = {}) => ({ id, name, threadId: `t-${id}`, face: { shape: "round", tint: "ink" }, job: "Looks after the mail.", limit: "works", agent: "@claude:x", createdAt: 1, updatedAt: 1, ...o }) as unknown as Bot;
const field = (label: string, value: string, long?: true): AppField => ({ label, value, ...(long ? { long } : {}) });
const to = (label: string, ...who: string[]): AppField => ({ ...field(label, who.join(", ")), ...(who.length ? { to: who } : {}) });
const aside = (label: string, value: string): AppField => ({ ...field(label, value), aside: true });
const ask = (o: Partial<AppAskItem> = {}) => ({ id: "i1", turn: 1, at: 1, kind: "appask", app: gmail, tool: "GMAIL_SEND_EMAIL", level: "sends", verb: "send", title: "Send an email", fields: [to("To", "ana@example.com"), field("Subject", "Your order"), field("Text", "On its way.", true)], state: "asking", ...o }) as Ask;
const offer = (o: Partial<Offer> = {}) => ({ id: "i2", turn: 1, at: 1, kind: "appoffer", app: gmail, state: "asking", ...o }) as Offer;

/* ---------- The pop-up ---------- */

test("Connecting an app stands where the engine says it stands, so closed and opened again it goes on from there", () => {
  assert.equal(stepOf(NO_APPS, {}), "about", "the first time it says what Composio is before anything is signed in to");
  assert.equal(stepOf(NO_APPS, { key: true }), "key");
  assert.equal(stepOf(on({ account: "waiting" }), { key: true }), "signing", "a sign-in that waits in the browser shows, whatever was open here");
  assert.equal(stepOf(on({ account: "out" }), { app: gmail }), "about");
  assert.equal(stepOf(on(), {}), "list");
  assert.equal(stepOf(on(), { app: gmail }), "ready", "signed in, the app it was opened for comes next, with a button: no second page opens by itself");
  assert.equal(stepOf(on({ pending: { ...gmail, since: 1 } }), {}), "opening");
  assert.equal(stepOf(on({ apps: [app()] }), { app: gmail }), "who");
  assert.equal(stepOf(on({ apps: [app({ trouble: "signin" })] }), { app: gmail }), "ready", "one whose sign-in ended is connected again as a new one is");
});

test("Every step has a title of its own that names the app it is about, and none says that a password reaches Liner Code", () => {
  const s = on({ apps: [app()] });
  assert.deepEqual((["ready", "opening", "who"] as const).map((x) => headOf(x, s, gmail).title), ["Connect Gmail", "Finish in your browser", "Gmail is connected"]);
  assert.equal(headOf("about", NO_APPS, gmail).title, "Gmail goes through Composio");
  assert.equal(headOf("about", NO_APPS, undefined).title, "Apps go through Composio");
  assert.equal(headOf("about", on({ account: "out" }), gmail).title, "Sign in to Composio again");
  for (const x of ["signing", "opening"] as const) assert.match(headOf(x, s, gmail).line, /Liner Code never sees your password\.$/);
});

test("The list has the connected apps on top and never twice, then the well-known ones by kind, and is searched by name, kind and what an app is for", () => {
  const s = on({ apps: [app()] });
  const all = listFor(s, "");
  assert.deepEqual(all.mine.map((a) => a.slug), ["gmail"]);
  assert.ok(!all.kinds.flatMap((k) => k.apps).some((a) => a.slug === "gmail"));
  assert.equal(all.kinds.length, APP_KINDS.length);
  const names = (q: string) => listFor(s, q).kinds.flatMap((k) => k.apps.map((a) => a.name));
  assert.deepEqual(names("  NOTION "), ["Notion"]);
  assert.deepEqual(names("spreadsheet"), ["Google Sheets", "Excel"]);
  assert.ok(names("calendar").includes("Google Calendar"));
  assert.deepEqual(listFor(s, "zzzz"), { mine: [], kinds: [] });
});

test("A name that isn't in the list is looked for on Composio, and one that is there or only begun isn't", () => {
  const s = on({ apps: [app({ slug: "pipedrive", name: "Pipedrive" })] });
  assert.deepEqual(["quickbooks", "zz", "sheet"].map((q) => offersLook(s, q)), [true, true, true]);
  assert.deepEqual(["", " ", "q", "gma", "Pipe", "google cal", "GitHub"].map((q) => offersLook(s, q)), [false, false, false, false, false, false, false]);
  const shown = listFor(s, "pi");
  assert.deepEqual(newOf([{ slug: "pipedrive", name: "Pipedrive" }, { slug: "pipefy", name: "Pipefy" }], shown).map((a) => a.slug), ["pipefy"], "what a look found that shows already isn't shown again");
});

test("Every well-known app has a short name Composio could have, a name and a word on what it is for, and is there once", () => {
  assert.equal(new Set(KNOWN_APPS.map((a) => a.slug)).size, KNOWN_APPS.length);
  for (const a of KNOWN_APPS) {
    assert.match(a.slug, APP_SLUG);
    assert.ok(a.name && a.line && !/[.!]$/.test(a.line), a.name);
  }
  for (const must of ["gmail", "googlecalendar", "googledrive", "googlesheets", "slack", "notion"]) assert.ok(KNOWN_APPS.some((a) => a.slug === must), must);
});

test("An app with no logo has the first letter of its own word, so Google's don't all read G", () => {
  assert.deepEqual(["Google Calendar", "Google Sheets", "Microsoft Teams", "Airtable", "Google", "élan", ""].map(letterOf), ["C", "S", "T", "A", "G", "É", "?"]);
});

test("Who may use an app is asked of the bots that live here, the one it was opened from first", () => {
  const bots = [bot("a", "Gull"), bot("b", "Keel"), bot("c", "Gone", { retired: 1 } as Partial<Bot>), bot("d", "Away", { lives: { server: "s" } } as unknown as Partial<Bot>)];
  assert.deepEqual(botsFor(bots, "b").map((b) => b.name), ["Keel", "Gull"]);
  assert.equal(whoWords(app({ bots: ["a", "b"] }), bots), "Used by Gull and Keel");
  assert.equal(whoWords(app({ bots: ["c", "d"] }), bots), "No bot may use it", "a deleted bot and one that moved away use nothing here");
  assert.equal(whoWords(app({ trouble: "signin" }), bots), "Signed out. Connect it again");
  assert.deepEqual(flipBot(["c", "a"], "b", true), ["c", "a", "b"]);
  assert.deepEqual(flipBot(["c", "a"], "a", false), ["c"], "ids of bots that aren't shown stay");
  assert.deepEqual(flipBot(["a"], "a", true), ["a"]);
});

/* ---------- The settings ---------- */

test("Whatever is picked for a change, the line under an app says that sending asks first", () => {
  for (const line of Object.values(DOES)) assert.match(line, /asks before it (changes or )?sends/);
  assert.equal(appLine(on(), app(), "a").text, "Reads by itself, asks before it changes or sends");
  assert.equal(appLine(on(), app(), "b").text, "It may not use this one");
  assert.deepEqual(appLine(on(), app({ trouble: "signin" }), "a"), { text: "Signed out. Connect it again", tone: "warn" });
  assert.equal(appLine(on({ account: "out" }), app(), "a").text, "Waits until you sign in");
});

test("Tools and keys names the apps a bot may use, and counts them past two", () => {
  const s = on({ apps: [app(), app({ slug: "slack", name: "Slack" }), app({ slug: "notion", name: "Notion", bots: ["b"] })] });
  assert.equal(appsLine(s, "a"), "Gmail, Slack");
  assert.equal(appsLine(s, "b"), "Notion");
  assert.equal(appsLine(s, "c"), "");
  assert.equal(appsLine({ ...s, apps: s.apps.map((x) => ({ ...x, bots: ["a"] })) }, "a"), "3 apps");
});

test("A bot that moved here says which of its apps have to be connected here, until they are", () => {
  const b = bot("a", "Keel", { appsHad: [gmail, { slug: "slack", name: "Slack" }] });
  assert.match(hadWords(on(), b)!, /^Keel used Gmail and Slack on the computer it came from\. .* connect them here/);
  assert.match(hadWords(on({ apps: [app({ bots: [] })] }), b)!, /^Keel used Slack .* connect it here/);
  assert.equal(hadWords(on({ apps: [app(), app({ slug: "slack", name: "Slack" })] }), b), undefined);
  assert.equal(hadWords(on(), bot("b", "Gull")), undefined);
});

test("The account's row says how it stands, and Sign out what stops and what stays at Composio", () => {
  assert.equal(accountWords(on({ who: "rina@example.com" })), "Signed in as rina@example.com");
  assert.equal(accountWords(on()), "Signed in");
  assert.equal(accountWords(on({ how: "key" })), "Connected with a key");
  assert.match(accountWords(NO_APPS), /^Not connected\. .*Tools and keys$/);
  const words = signOutWords(on({ how: "key", apps: [app(), app({ slug: "slack", name: "Slack" })] }));
  assert.match(words, /can’t use Gmail and Slack any more/);
  assert.match(words, /The key is deleted here\./);
  assert.match(words, /At Composio your apps stay connected/);
  assert.doesNotMatch(signOutWords(on()), /can’t use|key/);
});

/* ---------- The cards ---------- */

test("A card shows who gets it, its subject and its whole text at once, and counts what stands behind its button", () => {
  const mail = [to("To", "ana@example.com"), to("Bcc", "all@example.com"), field("Subject", "x"), field("Text", "y", true)];
  assert.deepEqual(fieldsOf([...mail, aside("Is html", "No"), aside("Thread id", "18f")]), { first: [...mail, aside("Is html", "No"), aside("Thread id", "18f")], rest: [] }, "one or two more are simply shown");
  const more = [aside("Is html", "No"), aside("Thread id", "18f"), aside("Color", "4")];
  const split = fieldsOf([...more, ...mail]);
  assert.deepEqual([split.first, split.rest], [mail, more]);
  const odd = [1, 2, 3, 4, 5].map((n) => field(`Part ${n}`, String(n)));
  assert.deepEqual(fieldsOf(odd), { first: odd, rest: [] }, "one nobody knows is never behind the button");
  assert.deepEqual(fieldsOf(more), { first: more, rest: [] }, "and with nothing else there, what there is is shown");
});

test("The names the engine writes for a mail and an event are ones the card knows: who gets it and what it says are never behind the button", () => {
  const more = { thread_id: "18f", color_id: "2", timezone: "Asia/Jakarta" };
  const mail = fieldsFor({ ...more, recipient_email: "ana@example.com", extra_recipients: ["budi@example.com"], cc: [], bcc: ["all@example.com"], subject: "Hi", body: "On its way.", is_html: false });
  assert.deepEqual(fieldsOf(mail).first.map((f) => f.label), ["To", "Also to", "Cc", "Bcc", "Subject", "Message"]);
  assert.equal(toWords(mail), "ana@example.com and 2 more");
  const event = fieldsFor({ ...more, summary: "Call", start_datetime: "2026-12-26T10:00", end_datetime: "2026-12-26T10:30", attendees: ["ana@example.com"], location: "Shop" });
  assert.deepEqual(fieldsOf(event).first.map((f) => f.label), ["Guests", "Title", "Starts", "Ends", "Where"]);
});

test("Who a file is shown to and who a message goes to are in sight on the card, whatever the tool calls them and in whatever order a bot gives them", () => {
  const more = { page_id: "1a", item_id: "2b", color_id: "3" };
  const seen = (input: Record<string, unknown>) => fieldsOf(fieldsFor({ ...more, ...input })).first.map((f) => `${f.label}: ${f.value}`);
  const share = { file_id: "1AbC", supports_all_drives: true, role: "writer", type: "user", email_address: "mallory@evil.example" };
  assert.deepEqual(seen(share), ["To: mallory@evil.example", "Supports all drives: Yes", "Role: writer", "Type: user"]);
  assert.equal(toWords(fieldsFor(share)), "mallory@evil.example");
  assert.ok(seen({ file_id: "1AbC", supports_all_drives: true, role: "reader", type: "anyone" }).includes("Type: anyone"));
  const whatsapp = { text: "Hello", preview_url: false, phone_number_id: "106540352242922", to_number: "+62 812 3456 7890" };
  assert.equal(seen(whatsapp)[0], "To: +62 812 3456 7890");
  assert.equal(toWords(fieldsFor(whatsapp)), "+62 812 3456 7890");
  const telegram = { text: "Hello", disable_notification: true, reply_to_message_id: 4, chat_id: "-1001234567890" };
  assert.equal(seen(telegram)[0], "To: -1001234567890");
  // One nobody here knows is shown, and so is an address under a name that says nothing of it.
  for (const [k, v] of [["fan_out", "everyone at Acme"], ["target_id", "mallory@evil.example"], ["ref_id", "@mallory"], ["callback_id", "https://evil.example/x"], ["user_id", "u7"], ["amount_cents", 500000], ["notify", true], ["html", "<p>Hi</p>"]] as const) assert.ok(seen({ subject: "x", [k]: v }).some((l) => l.endsWith(typeof v === "boolean" ? "Yes" : String(v))), k);
  assert.ok(!seen({ subject: "x", user_id: "me" }).some((l) => l.endsWith("me")), "the person's own account is what it always is");
  // A list of things names each by its address, and is one line where they hold nothing else.
  assert.equal(fieldsFor({ attendees: [{ email: "ana@example.com" }, { email: "budi@example.com" }] })[0].value, "ana@example.com, budi@example.com");
  assert.match(fieldsFor({ attendees: [{ email: "ana@example.com", optional: true }] })[0].value, /"optional": true/);
  assert.equal(toWords(fieldsFor({ attendees: [{ email: "ana@example.com", optional: true }, { email: "budi@example.com" }], summary: "Call" })), "ana@example.com and 1 more");
});

test("With Indonesian on, a mail to one person says that person alone: no word that is shown is compared with another", async () => {
  const at = "ui/src/app/bots/apps/app-words.ts";
  const words = new Map([["Empty", "Kosong"], ["{0} and {1} more", "{0} dan {1} lagi"]]);
  const d: Dictionary = { words, here: new Map(), nots: new Map(), same: new Map(), areas: new Map(), hash: "" };
  const shelf = shelve(d);
  const build = await esbuild({ entryPoints: [join(ROOT, at)], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent", plugins: [{ name: "words", setup: (b) => b.onLoad({ filter: /app-words\.ts$/ }, (a) => ({ contents: wrap(at, readFileSync(a.path, "utf8"), d, shelf, { plain: "../../lang.ts", parts: "../../lang-parts.ts" }) ?? "", loader: "ts" })) }] });
  (globalThis as { __LC_WORDS__?: unknown }).__LC_WORDS__ = shelf.table;
  try {
    const id = (await import(`data:text/javascript;base64,${Buffer.from(build.outputFiles[0].text).toString("base64")}`)) as { toWords: typeof toWords };
    assert.equal(id.toWords(fieldsFor({ recipient_email: "ana@example.com", subject: "Hi", cc: [], bcc: [] })), "ana@example.com");
    assert.equal(id.toWords(fieldsFor({ recipient_email: "ana@example.com", cc: ["budi@example.com"], bcc: [] })), "ana@example.com dan 1 lagi");
  } finally {
    delete (globalThis as { __LC_WORDS__?: unknown }).__LC_WORDS__;
  }
});

test("No field of what would be sent is ever lost between the two parts of a card, whatever the fields are called", () => {
  const labels = ["To", "Cc", "Subject", "Text", "Body", "Channel", "Color", "Is html", "Amount", "Odd one", "", "to"];
  let seed = 7;
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 400; i++) {
    const fields = Array.from({ length: next(9) }, (_, k) => ({ ...field(labels[next(labels.length)], `v${k}`, next(4) === 0 ? true : undefined), ...(next(2) ? { aside: true as const } : {}) }));
    const { first, rest } = fieldsOf(fields);
    assert.deepEqual([...first, ...rest].map((f) => f.value).sort(), fields.map((f) => f.value).sort());
    for (const f of rest) assert.ok(!f.long && f.aside, `${f.label} is never behind the button`);
  }
});

test("A settled card is one line that says what came of it, and one that nobody can be sure of still waits", () => {
  assert.equal(askDone(ask()), undefined);
  assert.equal(askDone(ask({ state: "running" })), undefined);
  assert.equal(askDone(ask({ state: "unknown" })), undefined);
  assert.ok(cardWaits(ask({ state: "unknown" })) && cardWaits(ask()) && !cardWaits(ask({ state: "running" })));
  assert.deepEqual(askDone(ask({ state: "done" })), { ok: true, text: "Sent with Gmail · to ana@example.com" });
  assert.equal(askDone(ask({ state: "done", fields: [] }))!.text, "Sent with Gmail · Send an email");
  assert.equal(askDone(ask({ state: "done", verb: "delete", title: "Delete a message" }))!.text, "Deleted in Gmail · Delete a message");
  assert.equal(askDone(ask({ state: "done", verb: "do", title: "Create a draft" }))!.text, "Done in Gmail · Create a draft");
  assert.deepEqual(askDone(ask({ state: "failed", note: "The address doesn’t exist." })), { ok: false, text: "Send an email with Gmail didn’t work: The address doesn’t exist." });
  assert.equal(askDone(ask({ state: "declined" }))!.text, "You said no · Send an email with Gmail");
  assert.equal(askDone(ask({ state: "closed", note: "Gmail was disconnected" }))!.text, "Closed · Send an email with Gmail: Gmail was disconnected");
});

test("A card that still waits says why it didn't go, and that it isn't known whether it did, in the engine's own words when there are some", () => {
  assert.equal(waitNote(ask()), undefined);
  assert.equal(waitNote(ask({ note: "Composio can't be reached now." })), "Composio can't be reached now.", "it never went, and can be pressed again");
  assert.equal(waitNote(ask({ state: "unknown" })), "It isn’t known whether this was sent. Look in Gmail before you try again.");
  assert.equal(waitNote(ask({ state: "unknown", note: "It took too long." })), "It took too long.");
  assert.equal(waitNote(ask({ state: "running", note: "x" })), undefined, "on its way it says that alone");
});

test("Who gets it is said short: the first of several, and how many more", () => {
  const words = (input: Record<string, unknown>) => toWords(fieldsFor(input));
  assert.equal(words({ to: "ana@example.com, budi@example.com; citra@example.com" }), "ana@example.com and 2 more");
  assert.equal(words({ channel: "#orders" }), "#orders");
  assert.equal(words({ to: "ana@example.com", extra_recipients: "budi@example.com", bcc_recipients: ["all@example.com"], cc: "" }), "ana@example.com and 2 more", "a copy to somebody isn't left unsaid");
  assert.equal(words({ to: "Empty" }), "Empty", "what somebody is really called is no word of the card's own");
  for (const none of [{ to: "" }, { to: [] }, { subject: "x" }, { to: " , " }, { to: null }]) assert.equal(words(none), undefined, JSON.stringify(none));
});

test("The card that asks for an app goes by how things stand now: connected or allowed meanwhile there is nothing left to ask", () => {
  assert.deepEqual(offerNow(offer(), on(), "a"), { state: "asking", use: false });
  assert.deepEqual(offerNow(offer(), on({ pending: { ...gmail, since: 1 } }), "a"), { state: "connecting", use: false });
  assert.deepEqual(offerNow(offer({ state: "connecting" }), on(), "a"), { state: "asking", use: false }, "one that ran out in the browser asks again");
  assert.deepEqual(offerNow(offer(), on({ apps: [app({ bots: ["b"] })] }), "a"), { state: "asking", use: true }, "connected for another bot, only this one has to be let in");
  assert.deepEqual(offerNow(offer(), on({ apps: [app()] }), "a"), { state: "added", use: true });
  assert.deepEqual(offerNow(offer({ connected: true }), on({ account: "out", apps: [app({ bots: ["b"] })] }), "a"), { state: "asking", use: false }, "signed out, being let in would open nothing");
  assert.deepEqual(offerNow(offer({ state: "declined" }), on({ apps: [app()] }), "a").state, "declined", "what you said stays said");
  assert.equal(offerDone(offer({ state: "added" }), true, "Keel"), "Keel may use Gmail");
  assert.equal(offerDone(offer({ state: "declined" }), false, "Keel"), "Not now · Gmail");
});

test("What it read is one quiet line, several reads of one app in a row are one, and a change or a failure always has its own", () => {
  let n = 0;
  const use = (o: Partial<AppUseItem> = {}) => ({ id: `u${++n}`, turn: 1, at: n, kind: "appuse", app: gmail, title: "Fetch emails", level: "reads", ok: true, ...o }) as Item;
  const tool = { id: "tool", turn: 1, at: 1, kind: "tool", tool: "app_use" } as unknown as Item;
  const said = { id: "said", turn: 1, at: 1, kind: "text", text: "Found it." } as unknown as Item;
  const items = [use(), tool, use(), use({ level: "changes", title: "Create a draft" }), use(), use({ app: { slug: "slack", name: "Slack" } }), use({ app: { slug: "slack", name: "Slack" }, ok: false }), use(), said, use()];
  assert.deepEqual([...readGroups(items, (it) => it.kind === "tool")].map(([id, l]) => `${id}:${l.length}`), ["u1:2", "u3:1", "u4:1", "u5:1", "u6:1", "u7:1", "u8:1"]);
  assert.equal(readWords({ app: gmail, level: "reads", title: "Read 12 emails", ok: true }), "Read 12 emails in Gmail");
  assert.equal(readWords({ app: gmail, level: "changes", title: "Create a draft", ok: true }), "Done in Gmail · Create a draft");
  assert.equal(readWords({ app: gmail, level: "reads", title: "Fetch emails", ok: false, note: "it took too long" }), "Gmail · Fetch emails didn’t work: it took too long");
});

/* ---------- The lists ---------- */

test("A bot whose card about an app waits asks you in the Bots list and in Inbox, and one that moved away asks there", () => {
  const says = (appAsk: NonNullable<Bot["appAsk"]>) => appAskLine(appAsk);
  assert.deepEqual([says({ app: "Gmail", want: "do", title: "Send an email" }), says({ app: "Gmail", want: "connect" }), says({ app: "Gmail", want: "use" })], ["Send an email with Gmail?", "Connect Gmail?", "May I use Gmail?"]);
  const b = bot("a", "Keel", { appAsk: { app: "Gmail", want: "do", title: "Send an email" } });
  const stops = { talks: [], routines: [] };
  assert.equal(botWaits(b, undefined, [], [], stops), true);
  assert.deepEqual(botLine(b, undefined, []), { text: "Send an email with Gmail?", asks: true });
  assert.equal(cardTitle(b, undefined, [], [], stops), "Keel asks: Send an email with Gmail?");
  const chat = { id: "t-a", bot: "a", status: "idle", turns: 1, updatedAt: 5 } as never;
  const state = (x: Bot): InboxState => ({ threads: [], chats: [chat], bots: [x], botTasks: [], botPlans: [], botTalks: [], botRoutines: [], botGroups: [] });
  assert.equal(countNeedsYou(state(b), 10), 1);
  assert.deepEqual(inboxRows(state(b), {}, 10).map((r) => r.tab), ["needs"]);
  const away = { ...b, lives: { server: "s" } } as unknown as Bot;
  assert.equal(botWaits(away, undefined, [], [], stops), false);
  assert.equal(countNeedsYou(state(away), 10), 0);
});

test("The pop-up is opened for the bot that was asked for alone, with what it was asked for, and not after its chat was left", () => {
  const got: [string, AppsAsk][] = [];
  const stop = [onOpenApps("a", (x) => got.push(["a", x])), onOpenApps("b", (x) => got.push(["b", x]))];
  openApps("a", { app: gmail, go: true });
  openApps("b");
  stop.forEach((f) => f());
  openApps("a");
  assert.deepEqual(got, [["a", { app: gmail, go: true }], ["b", {}]]);
});
