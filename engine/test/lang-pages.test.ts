// What the engine writes straight into a browser is in the language of Settings › General, and says so on the page: the waiting page of an app
// that signs in itself (mcp-oauth.ts), the page after signing in at Composio (apps-composio/account.ts) and the Browser panel's own notes (proxy.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Language } from "../../contracts/src/index.ts";
import { Account } from "../src/apps-composio/account.ts";
import { McpApps } from "../src/mcp-apps.ts";
import { McpOAuth, urlsOf } from "../src/mcp-oauth.ts";
import { Proxies } from "../src/proxy.ts";

const folder = (name: string) => mkdtempSync(join(tmpdir(), `lc-pages-${name}-`));
const urls = urlsOf("https://liner.tail1234.ts.net");
/** The words of a page a person reads. */
const read = (html: string) => html.replace(/<(style|script)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_all, n: string) => String.fromCharCode(Number(n))).replace(/\s+/g, " ").trim();
const langOf = (html: string) => /<html lang="(\w+)">/.exec(html)?.[1];

test("The page an app's sign-in waits on is Indonesian when the app is, by the setting as it is now, and English word for word otherwise.", () => {
  let language: Language | undefined;
  const oauth = new McpOAuth(new McpApps(folder("oauth")), undefined, () => language);
  const refused = () => oauth.authorize(new URLSearchParams(), urls);
  assert.equal(langOf(refused().html!), "en");
  assert.equal(read(refused().html!).split("This sign-in can't go on").length, 3, "its title and its heading");
  language = "id";
  assert.equal(langOf(refused().html!), "id");
  assert.equal(refused().status, 400);
  assert.doesNotMatch(read(refused().html!), /sign-in|expecting|try again/i);
  oauth.expect("claude");
  const { client_id } = oauth.register({ client_name: "Claude", redirect_uris: ["https://claude.ai/cb"] }).json as { client_id: string };
  const first = oauth.authorize(new URLSearchParams({ response_type: "code", client_id, redirect_uri: "https://claude.ai/cb", code_challenge: "a".repeat(43), code_challenge_method: "S256" }), urls);
  const waiting = oauth.authorize(new URL(first.headers!.location, urls.issuer).searchParams, urls);
  assert.equal(waiting.status, 200);
  assert.match(read(waiting.html!), /Claude menunggu kamu/);
  assert.doesNotMatch(read(waiting.html!), /\b(?:Allow|waiting|choose)\b/);
  assert.match(waiting.html!, /http-equiv="refresh" content="3;url=&#47;authorize|http-equiv="refresh" content="3;url=\/authorize/, "and it goes on by itself as before");
});

test("The page after a sign-in at Composio is in the app's language.", async () => {
  for (const [language, says, lang] of [["en", /This page is of another sign-in Go back to Liner Code/, "en"], ["id", /Kembali ke Liner Code/, "id"]] as const) {
    const a = new Account({ home: folder("composio"), env: {}, vault: () => undefined, server: () => false, changed: () => {}, language: () => language });
    (a as unknown as { waiting: object }).waiting = { state: "mine", at: Date.now() };
    const page = (await a.back(new URLSearchParams({ state: "another" })))!;
    assert.equal(page.status, 400);
    assert.match(read(page.html), says);
    assert.equal(langOf(page.html), lang);
    if (language === "id") assert.doesNotMatch(read(page.html), /sign-in|open the/);
  }
});

test("The Browser panel's own notes are in the app's language, with the file's name as it is and nothing in it taken for a tag.", async () => {
  // A port nothing listens on: one that was free a moment ago.
  const port = await new Promise<number>((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
  const root = folder("files");
  writeFileSync(join(root, "a.html"), "<p>Hi</p>");
  for (const [language, missing, dead] of [[undefined, /No b<i>\.html in this session's folder yet\./, /Nothing answers on localhost:\d+\. Start the dev server, then reload\./], ["id", /b<i>\.html di folder sesi ini/, /localhost:\d+/]] as const) {
    const proxies = new Proxies(() => language);
    try {
      const page = await (await fetch(`${await proxies.files(root)}/b%3Ci%3E.html`)).text();
      assert.match(read(page), missing);
      assert.doesNotMatch(page, /b<i>/);
      assert.equal(langOf(page), language ?? "en");
      const none = await (await fetch(await proxies.url(port))).text();
      assert.match(read(none), dead);
      if (language) assert.doesNotMatch(read(page) + read(none), /folder yet|Nothing answers|reload/);
    } finally {
      proxies.closeAll();
    }
  }
});
