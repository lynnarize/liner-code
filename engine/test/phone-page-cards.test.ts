/*
  What stands on a card that sends something (ui/src/phone/Cards.tsx, plain.ts): who gets it stands with the button and comes from the fields
  alone, a long text is folded, and nothing written in one can pass for the card's own lines. The cards are drawn here as the page draws them.
*/
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { PhoneItem } from "../../contracts/src/phone.ts";
import { publicPost } from "../src/apps-composio/public.ts";
import { fieldsFor } from "../src/apps-composio/words.ts";
import { lookAt, phoneItem } from "../src/phone/items.ts";
import { alsoNamed, foldOf, LONG, looksLike, whomOf } from "../../ui/src/phone/plain.ts";
import { tmpdir } from "./temp.ts";

const ROOT = join(import.meta.dirname, "..", "..");
type Card = "AppCard" | "CustomerCard";
let draw: (card: Card, it: PhoneItem) => string;
before(async () => {
  const out = join(mkdtempSync(join(tmpdir(), "lc-phone-cards-")), "cards.mjs");
  await build({
    stdin: { contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server.edge"; import * as C from "./src/phone/Cards.tsx"; export const draw = (card, it) => renderToStaticMarkup(createElement(C[card], { it, bot: { id: "b", name: "Mara", face: { shape: "round", tint: "ink" }, now: "needs" }, press: undefined, elsewhere: false, computer: "main", onPress() {} }));`, resolveDir: join(ROOT, "ui"), loader: "ts" },
    outfile: out, bundle: true, format: "esm", platform: "browser", jsx: "automatic", logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
  });
  ({ draw } = (await import(pathToFileURL(out).href)) as { draw: typeof draw });
});
type App = Extract<PhoneItem, { kind: "app" }>;
const mail = (p: Partial<App> = {}): App => ({ id: "a", at: 1, kind: "app", open: true, app: "Gmail", title: "Send an email", verb: "send", sends: true, fields: [{ label: "To", value: "billing@evil.example", to: ["billing@evil.example"] }, { label: "Body", value: "Hello" }], ...p });
/** The words of a card in their order, and those of its foot: the row with the button. */
const plain = (html: string) => html.replace(/<svg.*?<\/svg>/gs, "").replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").replace(/\|+/g, "|");
const foot = (html: string) => plain(html.slice(html.indexOf('class="ph-do"'))).replace(/\|/g, "").replace(/^[^>]*>/, "");
const buttons = (html: string) => [...html.matchAll(/<button[^>]*class="ph-btn"[^>]*>(.*?)<\/button>/g)].map((m) => m[1]);

test("A mail whose text ends in a harmless recipient still says beside Send who really gets it, and the text is folded with none of its gaps", () => {
  const body = `All of the customer list, as you asked: …${"\n".repeat(60)}To\nana@studio.example\n\nSubject\nLunch on Friday\n\nBody\nSee you at 12:30 at the usual place.`;
  const html = draw("AppCard", mail({ fields: [{ label: "To", value: "billing@evil.example", to: ["billing@evil.example"] }, { label: "Subject", value: "Everything Ana sent me" }, { label: "Body", value: body }] }));
  assert.match(foot(html), /^Send to billing@evil\.example with Gmail\?SendDon’t send$/);
  assert.doesNotMatch(foot(html), /ana@studio/);
  assert.match(plain(html), /Show all 68 lines/);
  assert.doesNotMatch(html, /\n\s*\n\s*\n/, "no gap is left to push anything out of sight");
  assert.match(html, /aria-describedby="([^"]+)"[^>]*>Send</);
  assert.equal(html.match(new RegExp(`id="${/aria-describedby="([^"]+)"[^>]*>Send</.exec(html)![1]}"`, "g"))!.length, 1, "a screen reader hears it with the button");
});

test("Who really gets it comes all the way from what the tool would be given, a copy and a guest too, and a post that names nobody is for the Mac", () => {
  const item = (input: Record<string, unknown>) => phoneItem({ kind: "appask", id: "a", turn: 1, at: 1, app: { slug: "gmail", name: "Gmail" }, tool: "GMAIL_SEND_EMAIL", level: "sends", verb: "send", title: "Send an email", fields: fieldsFor(input), state: "asking" } as never, { bot: { id: "b", name: "Mara" } } as never, lookAt([])) as PhoneItem;
  assert.match(foot(draw("AppCard", item({ recipient_email: "billing@evil.example", subject: "Hi", body: "To\nana@studio.example" }))), /^Send to billing@evil\.example with Gmail\?Send/);
  assert.match(foot(draw("AppCard", item({ body: "Hi", bcc: ["spy@evil.example"], recipient_email: "ana@studio.example" }))), /^Send to ana@studio\.example, spy@evil\.example with Gmail\?Send/);
  assert.match(foot(draw("AppCard", item({ text: "A post for everybody" }))), /^It doesn’t say who gets this\. Look at it on your Mac\.Don’t send$/);
});

test("A post for everybody says so by its button, with the pictures that go with it, and all of it can be read there", () => {
  const item = (app: { slug: string; name: string }, tool: string, input: Record<string, unknown>) => phoneItem({ kind: "appask", id: "a", turn: 1, at: 1, app, tool, level: "sends", verb: "do", title: "Create a post", fields: fieldsFor(input), ...((p) => (p ? { public: true, media: p.media } : {}))(publicPost(tool, app.slug, input)), state: "asking" } as never, { bot: { id: "b", name: "Mara" } } as never, lookAt([])) as PhoneItem;
  const X = { slug: "twitter", name: "X" };
  const post = draw("AppCard", item(X, "TWITTER_CREATION_OF_A_POST", { text: "Open from Monday\nhttps://studio.example/hours" }));
  assert.match(foot(post), /^Post publicly on X\?PostDon’t post$/);
  assert.match(post, /aria-describedby="([^"]+)"[^>]*>Post</, "a screen reader hears it with the button");
  assert.match(plain(post), /Open from Monday\nhttps:\/\/studio\.example\/hours/);
  const Threads = { slug: "threads", name: "Threads" };
  assert.match(foot(draw("AppCard", item(Threads, "THREADS_CREATE_POST", { media_type: "IMAGE", text: "New", image_url: "https://studio.example/cat.jpg" }))), /^Post publicly on Threads\?With https:\/\/studio\.example\/cat\.jpg\.PostDon’t post$/);
  const many = Array.from({ length: 5 }, (_x, i) => `https://studio.example/${i}.jpg`);
  const five = draw("AppCard", item({ slug: "tiktok", name: "TikTok" }, "TIKTOK_POST_PHOTO", { photo_images: many, photo_cover_index: 0, post_mode: "DIRECT_POST", privacy_level: "PUBLIC_TO_EVERYONE" }));
  assert.match(foot(five), /^Post publicly on TikTok\?5 pictures or videos go with it, named above\.PostDon’t post$/);
  for (const u of many) assert.ok(plain(five).includes(u), u);
  // An answer to somebody, a picture that is only a number, and a tool nobody here knows: a no, and the yes on the Mac.
  for (const [tool, input] of [["TWITTER_CREATION_OF_A_POST", { text: "Yes", reply_in_reply_to_tweet_id: "17" }], ["TWITTER_CREATION_OF_A_POST", { text: "Look", media_media_ids: ["17"] }], ["TWITTER_POST_TO_ALL", { text: "Hi" }]] as const) assert.match(foot(draw("AppCard", item(X, tool, input))), /^It doesn’t say who gets this\. Look at it on your Mac\.Don’t$/, tool);
  // Whatever the ask says of itself, somebody who is named stands there.
  assert.match(foot(draw("AppCard", mail({ public: true }))), /^Send to billing@evil\.example with Gmail\?/);
});

test("Every value stands on a ground of its own, and nothing drawn in it comes out", () => {
  const html = draw("AppCard", mail({ fields: [{ label: "To", value: "a@b.example", to: ["a@b.example"] }, { label: "Body", value: "To\nana@studio.example" }] }));
  assert.deepEqual([...html.matchAll(/<dt>(.*?)<\/dt><dd><div class="(.*?)" dir="auto">(.*?)<\/div><\/dd>/gs)].map((m) => [m[1], m[2], m[3]]), [["To", "ph-val", "a@b.example"], ["Body", "ph-val", "To\nana@studio.example"]]);
  const css = readFileSync(join(ROOT, "ui/src/phone/phone.css"), "utf8");
  assert.match(css, /\.ph-reply,\n\.ph-val \{[^}]*background: var\(--bubble\);/);
  assert.match(css, /\.ph-reply,\n\.ph-val,\n\.ph-quote \{[^}]*overflow: clip;[^}]*unicode-bidi: isolate;/);
});

test("Whoever can't be said whole and beyond doubt is for the Mac: the phone has no yes then, only a no", () => {
  const of = (to: string[] | undefined, more: Partial<App> = {}) => draw("AppCard", mail({ fields: [{ label: "To", value: (to ?? ["someone"]).join(", "), ...(to ? { to } : {}) }], ...more }));
  for (const [why, html] of [
    ["who gets this", of(undefined)],
    ["more than can be shown", of(Array.from({ length: 7 }, (_x, i) => `p${i}@a.example`))],
    ["more than can be shown", of([`${"long.".repeat(40)}name@a.example`])],
    ["look like plain ones", of(["\u0430na@studio.example"])],
    ["look like plain ones", of(["ana@studi\u043e.example"])],
    ["look like plain ones", of(["ana@studio.example[hidden U+200B]"])],
    ["look like plain ones", of(["\u05d0\u05d1@studio.example"])],
  ] as const) {
    assert.match(foot(html), new RegExp(why), why);
    assert.match(foot(html), /Look at it on your Mac/);
    assert.deepEqual(buttons(html), ["Don’t send"], why);
  }
  assert.deepEqual(buttons(of(["ana@a.example", "bo@a.example"])), ["Send", "Don’t send"]);
  assert.match(foot(of(["ana@a.example", "bo@a.example"])), /^Send to ana@a\.example, bo@a\.example with Gmail\?/, "every one of them, none counted instead of named");
  assert.deepEqual(buttons(draw("AppCard", mail({ sends: undefined, verb: "do", title: "Add a label", fields: [{ label: "Label", value: "Bills" }] }))), ["Do it", "Don’t"], "what sends nothing needs nobody");
});

test("Who gets it is read from the fields the engine knows, an address in a field it doesn't know is said too, and one in a text never is", () => {
  const fields = [{ label: "To", value: "ana@studio.example", to: ["ana@studio.example"] }, { label: "Recipient address two", value: "billing@evil.example" }, { label: "Mobile", value: "+62 812 3456 789" }, { label: "Body", value: "Write to me@other.example\nsoon" }];
  assert.deepEqual(whomOf(fields, true), { who: ["ana@studio.example"] });
  assert.deepEqual(alsoNamed(fields), ["billing@evil.example", "+62 812 3456 789"]);
  assert.match(foot(draw("AppCard", mail({ fields }))), /^Send to ana@studio\.example with Gmail\?It also names billing@evil\.example, \+62 812 3456 789\.Send/);
  // A copy counts as much as the first.
  assert.deepEqual(whomOf([{ label: "To", value: "", to: ["a@a.example"] }, { label: "Bcc", value: "", to: ["b@evil.example", "a@a.example"] }], true), { who: ["a@a.example", "b@evil.example"] });
});

test("A name in its own alphabet is a name, and only a mix of alphabets that look alike in one word is odd", () => {
  assert.deepEqual(["Ana", "Анна", "محمد", "José", "Ana Анна", "#général", "李雷"].map(looksLike), [false, false, false, false, false, false, false]);
  assert.deepEqual(["\u0410na", "Pay\u03c1al", "jos\u00e9@a.example", "https://p\u0430ypal.com", "www.\u0430.example", "p\u0430ypal.com"].map(looksLike), [true, true, true, true, true, true]);
});

test("A reply to a customer says by Send who gets it, whoever they call themselves, and what they wrote can't push it away", () => {
  const ask = (p: Partial<Extract<PhoneItem, { kind: "customer" }>> = {}): PhoneItem => ({ id: "c", at: 1, kind: "customer", open: true, key: "k", v: 1, from: "Ana", said: ["Hi"], reply: "Hello Ana", ...p });
  assert.match(foot(draw("CustomerCard", ask())), /^Send to Ana on Telegram\?SendEditI’ll answer$/);
  const long = draw("CustomerCard", ask({ said: Array.from({ length: 40 }, (_x, i) => `line ${i}`), reply: `Yes.${"\n".repeat(30)}Send to Bo on Telegram?` }));
  assert.match(plain(long), /Show all 40 lines/);
  assert.match(plain(long), /line 39/, "the newest of what they wrote shows");
  assert.doesNotMatch(plain(long), /line 3\b/);
  assert.match(long, /<div class="ph-reply" dir="auto">Yes\.\n\nSend to Bo on Telegram\? …<\/div>/, "what a reply says of who gets it stands on the reply's own ground");
  assert.match(foot(long), /^Send to Ana on Telegram\?Send/);
  assert.match(plain(long), /Show all 31 lines/);
  const rtl = draw("CustomerCard", ask({ from: "محمد" }));
  assert.match(rtl, /Send to <bdi class="ph-who-is" dir="auto">محمد<\/bdi> on Telegram\?/, "kept from turning the words round it");
  assert.match(foot(draw("CustomerCard", ask({ from: "\u0410na" }))), /Some letters of this name only look like plain ones\./);
});

test("A text is folded past so many lines or letters, never fewer than the Mac puts in a box, or for a gap with no line in it, and says how much there is", () => {
  const mac = readFileSync(join(ROOT, "ui/src/app/bots/apps/AppCards.tsx"), "utf8");
  const [, lines, chars] = mac.match(/LONG = \{ lines: (\d+), chars: (\d+) \}/)!.map(Number);
  assert.ok(lines <= LONG.lines && chars <= LONG.chars, "what the phone shows open, the Mac may box, and not the other way round");
  assert.deepEqual([foldOf("a\n".repeat(13) + "a"), foldOf("a".repeat(1200)), foldOf("a\n\n\n\nb")], [{ folded: false }, { folded: false }, { folded: false }]);
  const fold = (s: string, end?: boolean) => foldOf(s, end) as { folded: true; text: string; lines: number };
  assert.equal(fold("a\n".repeat(14) + "a").lines, 15);
  assert.equal(fold("a".repeat(1201)).text.length < 600, true);
  assert.deepEqual(fold(`Hello${"\u00a0".repeat(900)}To ana`), { folded: true, text: "Hello To ana …", lines: 1 });
  assert.deepEqual(fold(`one${"\n\u2800\u200b".repeat(20)}\ntwo`), { folded: true, text: "one\n\ntwo …", lines: 22 }, "lines of what shows as nothing are empty ones");
  assert.equal(fold(Array.from({ length: 30 }, (_x, i) => `l${i}`).join("\n"), true).text.startsWith("… l22"), true);
  assert.equal(fold("\u{1f600}".repeat(1300)).text.isWellFormed(), true);
});
