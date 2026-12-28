/*
  The screens of a bot's apps (ui/src/app/bots/apps), read as they are written: the rules a picture can't hold. The key above all, that
  no logo is fetched, that a card is drawn from what the engine keeps, and that nothing is done in two places.
  Run with `node --test engine/test/apps-ui-screens.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { KEY_PAGE } from "../../ui/src/app/bots/apps/app-words.ts";
import { findHits, MOVED, placeOf } from "../../ui/src/app/settings/places.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const files = readdirSync(new URL("../../ui/src/app/bots/apps/", import.meta.url)).map(String);
const part = (src: string, from: string, to?: string) => src.slice(src.indexOf(from), to ? src.indexOf(to, src.indexOf(from)) : undefined);

test("A pasted Composio key is read from its field once, wiped in the same moment, and is in no state, no storage and no log of the window", () => {
  const key = part(ui("bots/apps/Connect.tsx"), "function Key()", "const Waits");
  assert.match(key, /const key = el\?\.value\.trim\(\);[\s\S]*?el\.value = "";[\s\S]*?rpc\("apps\.key", \{ key \}\)/, "wiped before it is sent on");
  assert.match(key, /type="password"/);
  assert.doesNotMatch(key, /\bvalue=\{|defaultValue|set[A-Z]\w*\((key|el)\b/, "the field is never a part of the page's state");
  for (const f of files) assert.doesNotMatch(ui(`bots/apps/${f}`), /localStorage|sessionStorage|console\./, f);
});

test("The page that has the key is Composio's own, opened in the person's browser", () => {
  assert.match(KEY_PAGE, /^https:\/\/dashboard\.composio\.dev\//);
  assert.match(ui("bots/apps/Connect.tsx"), /bridge\.openExternal\(KEY_PAGE\)/);
});

test("No logo and nothing else of an app's is fetched: the window asks nobody which apps the person has", () => {
  for (const f of files) assert.doesNotMatch(ui(`bots/apps/${f}`), /<img|fetch\(|new Image|url\((?!["']?#)|logos?\.composio/, f);
  assert.match(ui("bots/apps/AppLogo.tsx"), /\{letterOf\(app\.name\)\}/, "one with no drawing here has its letter");
});

test("Every drawing on screen is named with its licence in the notices", () => {
  const notices = readFileSync(new URL("../../THIRD_PARTY_NOTICES.md", import.meta.url), "utf8");
  for (const from of ["gilbarbara/logos", "simple-icons", "bots/apps/AppLogo.tsx"]) assert.ok(notices.includes(from), from);
});

test("The card that asks shows what the engine keeps to send, and the bot's own words apart from it, as what it says", () => {
  const card = part(ui("bots/apps/AppCards.tsx"), "export function AppAskCard", "/** Each thing it would send");
  assert.match(card, /fieldsOf\(it\.fields\)/);
  assert.match(card, /\{who\} says: \{it\.why\.trim\(\)\}/);
  assert.match(card, /useFreshPress\(`\$\{it\.id\}:\$\{it\.state\}`\)/, "a press aimed at what stood there a moment before sends nothing");
  assert.match(card, /disabled=\{going\}/);
  assert.match(card, /yes && unknown \? \{ again: true as const \} : \{\}/, "once more is asked for by name, and only where nobody knows whether it ran");
  assert.match(card, /`See everything it sends: \$\{rest\.length\} more`/);
});

test("A card about an app that waits has no edge of its own: its buttons say that it waits", () => {
  const css = ui("bots/apps/apps.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const cards = [...css.matchAll(/([^{}]*\.lc-app-(?:card|offer)[^{}]*)\{([^{}]*)\}/g)].map((m) => m[2]).join("");
  assert.doesNotMatch(cards, /--l-warn|border(-color|-left)?:/);
  assert.match(css, /\.lc-app-card:focus-visible/);
  // The one amber there is stands in words, on the button at the foot of the bots and in its list, and edges nothing.
  assert.deepEqual([...css.matchAll(/([a-z-]+): var\(--l-warn[a-z-]*\)/g)].map((m) => m[1]), ["color"]);
});

/* ---------- A sign-in page in the pop-up ---------- */

test("A sign-in page shows in the app's own window alone: not in a page of a browser, and never for a server's page", () => {
  const bridge = ui("bridge.ts");
  assert.match(bridge, /can: \(\) => Boolean\(shell\(\)\?\.onSignIn\) && !PLACE,/);
  assert.match(bridge, /comeForward\(\) \{\s*if \(shell\(\) && !PLACE\)/);
  const pop = ui("bots/apps/Connect.tsx");
  assert.match(pop, /const inside = bridge\.signIn\.can\(\);/);
  assert.match(pop, /const here = inside && !viaGoogle\(a\.slug\);/, "Google's never is, wherever it could");
  assert.match(pop, /if \(!here\) \(setOpened\(true\), bridge\.openExternal\(url\)\);/);
});

test("Its address stands over the page, whole, outside of what gives way in a low window, and the page is let go the moment the pop-up starts to close", () => {
  const frame = ui("bots/apps/SignInFrame.tsx");
  assert.ok(frame.indexOf('className="lc-apps-addr"') < frame.indexOf('className="lc-apps-site"'));
  assert.match(frame, /dialog\?\.hasAttribute\("data-closing"\) \? null : at\(\)/);
  assert.match(frame, /return \(\) => \{\s*over = true;[\s\S]*?bridge\.signIn\.close\(\);\s*\};/, "gone from the page, it is closed in the shell");
  // A page nobody can be named for has neither a name nor a lock.
  assert.match(frame, /\{nameless \? \(\s*<I\.alert size=\{14\} \/>/);
  assert.match(frame, /\{host \|\| \(nameless \? "No address" : ends \?/);
  assert.match(frame, /const host = s\?\.left \? "" : \(s\?\.host \?\? ""\);/, "as the shell says it, with nothing kept from before");
  const css = ui("bots/apps/apps.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (sel: string) => part(css, `${sel} {`, "}");
  assert.match(rule(".lc-apps-host"), /overflow-wrap: anywhere/);
  assert.doesNotMatch(rule(".lc-apps-host"), /ellipsis|nowrap|overflow: hidden/, "the end of a long name is the part that says whose it is");
  assert.match(rule(".lc-apps-addr"), /flex: none/);
  assert.match(rule(".lc-apps-in .lc-dlg-body"), /overflow: hidden/, "nothing scrolls under what the shell draws");
  assert.match(rule(".lc-apps-site"), /min-height: 0/);
});

test("No address is ever in the state of the pop-up or drawn by it, and what the shell tells of the page is its host alone", () => {
  const pop = ui("bots/apps/Connect.tsx");
  assert.match(pop, /const page = useRef<\{ of: string; url: string \} \| null>\(null\);/);
  assert.doesNotMatch(pop, /set[A-Z]\w*\([^)\n]*\burl\b/);
  assert.doesNotMatch(ui("bots/apps/SignInFrame.tsx"), /set[A-Z]\w*\([^)\n]*\burl\b|\{url|href=/);
  assert.match(ui("bridge.ts"), /export type SignInState = \{ id: number; host: string; nameless: boolean; loading: boolean; over: boolean; left\?: [^;]+; escape\?: true \};/);
});

test("Closed while its page shows, nothing is waited for any more; closed while the browser has it, it goes on", () => {
  const pop = ui("bots/apps/Connect.tsx");
  assert.match(pop, /mine\.current = at\.here !== undefined \|\| \(why !== null && !opened\);/, "nor for one that got to Google and was never opened there");
  assert.match(pop, /useEffect\(\(\) => \(\) => void \(mine\.current && rpc\("apps\.cancel", \{\}\)\.catch\(\(\) => \{\}\)\), \[\]\);/);
  // Every way out of the page takes `here` with it: into the browser, at its end, and when it couldn't be asked for.
  assert.match(part(pop, "const inBrowser", "const cancel"), /setAt\(\(\{ here: _, \.\.\.a \}\) => a\);/);
  assert.match(part(pop, "const press", "const fresh"), /setAt\(\(\{ here: _, \.\.\.a \}\) => a\)/);
});

test("Why something didn't work is taken off the pop-up by what the person does next, never by the step it leads back to", () => {
  const pop = ui("bots/apps/Connect.tsx");
  // The order of it all, with the pop-up itself, is tried in desktop/test/signin-page.test.ts.
  const step = part(pop, "const first = useRef(true);", "}, [step]);");
  assert.deepEqual(step.match(/.*setError\(null\).*/g)?.map((x) => x.trim()), ['if (step === "who") setError(null);']);
  assert.match(part(pop, "const press", "const fresh"), /setError\(null\);\s*void what\(\)/, "each press starts clean");
});

test("An app connected for no bot in particular is used by none until Done says who, with your main bot picked first", () => {
  const pop = ui("bots/apps/Connect.tsx");
  assert.match(pop, /if \(!bot && !s\.apps\.find\(\(a\) => a\.slug === was\.slug\)\?\.bots\.length\) setDraft\(main \? \[main\] : \[\]\);/);
  assert.match(pop, /onCheckedChange=\{\(yes\) => \(draft \? onDraft\(flipBot\(draft, b\.id, yes\)\) : flip\(b\.id, yes\)\)\}/);
  assert.match(pop, /go\("Done", \(\) => \(draft \? press\(async \(\) => \(await rpc\("apps\.set", \{ slug: at\.app!\.slug, bots: draft \}\), done\(\)\)\) : done\(\)\)\)/);
});

test("The button stands at the foot of the Bots list, outside of what scrolls, and its list and an app's own rows are the app's one pop-up", () => {
  const side = ui("Sidebar.tsx");
  assert.match(side, /\{listOf\(at\)\}\s*<SideFoot bots=\{at === "bots"\}/, "under the bots");
  assert.doesNotMatch(part(side, "function BotsPane", "</nav>"), /<AppsPill \/>/, "among what scrolls");
  assert.match(part(side, "function SideFoot", "\n}\n"), /\{bots && <AppsPill \/>\}/);
  const pill = ui("bots/apps/AppsPill.tsx");
  assert.match(pill, /if \(!botsFor\(bots\)\.length\) return away\.length \? <AppsAway bots=\{away\} \/> : null;/, "with no bot there is nobody to use an app");
  assert.doesNotMatch(pill, /\bwidth=/);
  assert.match(pill, /<ConfirmRow icon=.* title="Disconnect" sure=/, "taking one out for every bot asks first");
  // Reading is always done and sending always asks: neither is offered as a choice.
  assert.match(pill, /\{CHANGES\.map\(\(c\) => \(/);
});

test("The chat draws what a bot does in apps, and never the calls of its app tools as steps of a turn as well", () => {
  const chat = ui("bots/BotChat.tsx");
  const own = new RegExp(/const ownTool = .*?&& \/(.*)\/\.test\(it\.tool\);/.exec(chat)![1]);
  for (const t of ["app_use", "mcp__liner_bots__app_find", "liner.app_connect", "bot_work"]) assert.ok(own.test(t), t);
  for (const t of ["app_useful", "map_find", "open_app_window", "Bash"]) assert.ok(!own.test(t), t);
  for (const kind of ["appask", "appoffer", "appuse"]) assert.match(chat, new RegExp(`it\\.kind === "${kind}"`));
  assert.match(chat, /\{!bot\.lives && <AppsPopUp key=\{bot\.id\} bot=\{bot\} \/>\}/, "the chat has the one pop-up, which outlives the card that opened it");
});

test("Apps are the first thing on the page of a bot's settings, and add-ons have another name than they do", () => {
  const page = ui("bots/settings/Overview.tsx");
  assert.ok(page.indexOf("<AppRows") > 0 && page.indexOf("<AppRows") < page.indexOf('<SettingRow part="tools"'));
  assert.match(page, /const away = Boolean\(bot\.lives\);/);
  assert.match(page, /\{!away && <AppRows bot=\{bot\} \/>\}/, "one that lives elsewhere uses the apps connected there");
  assert.match(page, /end=\{!away && <ConnectAct bot=\{bot\} \/>\}/);
  // The keyboard comes back from the pop-up to what opened it, also signed out, where the row has the button (AppsPopUp.tsx onward).
  assert.equal(ui("bots/apps/AppsGroup.tsx").match(/data-apps-open/g)?.length, 2);
  const tools = ui("bots/settings/Tools.tsx");
  assert.match(tools, /<h3 id="lc-bs-conn">Add-ons<\/h3>/);
  assert.match(ui("bots/apps/AppsGroup.tsx"), /Mail, calendar, documents and more, with your own accounts\./);
});

test("Settings lists the apps for bots with who uses each, opens the same rows and the same pop-up as the list under the bots, and has the account with Sign out", () => {
  const row = ui("bots/apps/ComposioRow.tsx");
  assert.match(row, /rpc\("apps\.signOut", \{\}\)/);
  // Nothing is asked of the engine here but the sign-out: who uses an app and what it may change are AppsPill's own rows, connecting is Connect's.
  assert.doesNotMatch(row, /apps\.(set|disconnect|connect|key)"|NamedSwitch/);
  assert.match(row, /<OneApp a=\{a\} close=\{close\} \/>/);
  assert.match(row, /\{ask && <ConnectApps ask=\{ask\} onClose=\{\(\) => setAsk\(null\)\} \/>\}/);
  assert.match(ui("settings/Connections.tsx"), /anchor="bot-apps"[\s\S]*?<ComposioRow \/>/);
  for (const q of ["composio", "gmail", "google calendar", "slack"]) assert.ok(findHits(q).some((h) => h.parts.some((p) => p.at === "bot-apps")), q);
  assert.deepEqual([placeOf("mcp").at, MOVED.outside.at], ["apps", "apps"], "the part for apps outside keeps its own place");
});

test("A card whose second try ended as the first did can be pressed again: the time of it tells the two apart, not only its words", () => {
  const card = part(ui("bots/apps/AppCards.tsx"), "export function AppAskCard", "/** Each thing it would send");
  assert.match(card, /const stands = `\$\{it\.state\} \$\{it\.answeredAt \?\? ""\} \$\{it\.note \?\? ""\}`;/);
  assert.match(card, /setPressed\(false\);\s*setFailed\(""\);\s*\}, \[stands\]\);/);
  assert.match(card, /loadItems\(threadId, true\)\.then\(\(\) => setPressed\(false\), \(\) => setPressed\(false\)\), TOLD_MS\)/, "and one that nothing was heard of asks how it stands");
});

test("Cancel leaves the browser's wait for good, whether the news of it comes before the answer to the press or after it", () => {
  const pop = ui("bots/apps/Connect.tsx");
  assert.match(pop, /stopped\.current = s\.pending\?\.slug \?\? null;\s*await rpc\("apps\.cancel", \{\}\);/);
  assert.match(pop, /if \(stopped\.current !== was\.slug\) \(setAt\(\{ app: was \}\), setMissed\(was\.slug\)\);/, "one you stopped is never said to have taken too long");
  assert.match(pop, /setMissed\(null\);\s*stopped\.current = null;/, "and asked for again it is waited for afresh");
});
