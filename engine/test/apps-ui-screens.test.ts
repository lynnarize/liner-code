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
  const css = ui("bots/apps/apps.css");
  assert.doesNotMatch(css, /--l-warn|amber|border(-color|-left)?:/);
  assert.match(css, /\.lc-app-card:focus-visible/);
});

test("The chat draws what a bot does in apps, and never the calls of its app tools as steps of a turn as well", () => {
  const chat = ui("bots/BotChat.tsx");
  const own = new RegExp(/const ownTool = .*?&& \/(.*)\/\.test\(it\.tool\);/.exec(chat)![1]);
  for (const t of ["app_use", "mcp__liner_bots__app_find", "liner.app_connect", "bot_work"]) assert.ok(own.test(t), t);
  for (const t of ["app_useful", "map_find", "open_app_window", "Bash"]) assert.ok(!own.test(t), t);
  for (const kind of ["appask", "appoffer", "appuse"]) assert.match(chat, new RegExp(`it\\.kind === "${kind}"`));
  assert.match(chat, /\{!bot\.lives && <AppsPopUp key=\{bot\.id\} bot=\{bot\} \/>\}/, "the chat has the one pop-up, which outlives the card that opened it");
});

test("Apps are the first group of Tools and keys, and add-ons have another name than they do", () => {
  const tools = ui("bots/settings/Tools.tsx");
  assert.ok(tools.indexOf("<AppsGroup") < tools.indexOf('id="lc-bs-conn"'));
  assert.match(tools, /\{!bot\.lives && <AppsGroup bot=\{bot\} \/>\}/, "one that lives elsewhere uses the apps connected there");
  assert.match(tools, /<h3 id="lc-bs-conn">Add-ons<\/h3>/);
  assert.match(ui("bots/apps/AppsGroup.tsx"), /Mail, calendar, documents and more, with your own accounts\./);
});

test("Settings has one row for the Composio account, with who uses what and Sign out, and connects and allows nothing itself", () => {
  const row = ui("bots/apps/ComposioRow.tsx");
  assert.match(row, /rpc\("apps\.signOut", \{\}\)/);
  assert.doesNotMatch(row, /apps\.(set|disconnect|connect|key)"|NamedSwitch/);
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
