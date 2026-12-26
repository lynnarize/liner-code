/*
  The person's Composio account (engine/src/apps-composio/account.ts), against a stand-in on this computer with the real one's
  metadata and answers: signing in from the press to the page the browser ends on, what doesn't let anybody in, a sign-in that is
  renewed once however many ask, the key, and where neither is ever seen.
*/
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { AppsStatus, VaultView } from "../../contracts/src/index.ts";
import { composios, composioUrl, COMPOSIO_URL } from "../src/apps-composio/account.ts";
import { keyPlace } from "../src/providers/acp.ts";
import { fakeKey, rig, type Rig, tick, until } from "./apps-rig.ts";
import { composioFake } from "./composio-fake.ts";

/** Every file under a folder, with its words. */
const filesIn = (dir: string): { path: string; text: string }[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => ((path) => (f.isDirectory() ? filesIn(path) : f.isFile() ? [{ path, text: readFileSync(path, "latin1") }] : []))(join(dir, f.name)));
/** No secret of the account's in what the window was told, what is on the disk, or what a model was told. */
function nowhere(r: Rig, but: string[] = []) {
  r.store.flush();
  for (const s of r.co.secrets()) {
    assert.ok(!JSON.stringify(r.events).includes(s), "none in an event");
    assert.ok(!r.told().includes(s), "none in what a model was told");
    for (const f of filesIn(r.home)) if (!but.some((b) => f.path.endsWith(b))) assert.ok(!f.text.includes(s), `none in ${f.path}`);
  }
}

test("Signing in goes from the press to the browser and back, and says whose account it is", async () => {
  const r = await rig();
  try {
    assert.deepEqual(await r.status(), { account: "none", apps: [], browser: true });
    assert.equal(r.co.clients.size, 0, "nothing is registered before the press");
    const { url } = await r.call<{ url: string }>("apps.signIn");
    const q = new URL(url).searchParams;
    assert.equal(q.get("scope"), "openid offline_access");
    assert.equal(q.get("code_challenge_method"), "S256");
    assert.equal(q.get("resource"), r.co.url);
    assert.equal(q.get("redirect_uri"), `${r.tools.url}/apps/signed-in`);
    assert.equal((await r.status()).account, "waiting");
    assert.equal((await r.call<{ url: string }>("apps.signIn")).url, url, "asked again while it waits, the same page");
    assert.equal(r.co.clients.size, 1, "and no second registration");
    const back = await fetch(r.co.authorize(url));
    const page = await back.text();
    assert.equal(back.status, 200);
    assert.match(page, /You&#39;re signed in/);
    assert.ok(!page.includes("code_") && !page.includes(q.get("state")!), "the page gives nothing else");
    assert.match(back.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    assert.deepEqual(await r.status(), { account: "on", how: "signin", who: "sari@example.com", apps: [], browser: true });
    assert.ok(r.events.some((e) => e.type === "apps" && e.status.account === "on"), "the window hears of it");
    // Its use of the account carries the token and nothing asks for a key.
    await r.call("apps.look", { text: "gmail" });
    assert.match(r.co.of("COMPOSIO_SEARCH_TOOLS")[0].headers.authorization, /^Bearer at_FAKE/);
    nowhere(r);
  } finally {
    await r.end();
  }
});

test("The address the browser comes back to answers only while a sign-in waits, only to its own word, and once", async () => {
  const r = await rig();
  const at = `${r.tools.url}/apps/signed-in`;
  try {
    assert.equal((await fetch(`${at}?code=x&state=y`)).status, 404, "with nothing waiting there is no such address");
    const { url } = await r.call<{ url: string }>("apps.signIn");
    const right = r.co.authorize(url);
    for (const state of ["", "wrong", `${new URL(url).searchParams.get("state")}x`, new URL(url).searchParams.get("state")!.slice(0, -1)]) {
      const no = await fetch(r.co.authorize(url, { state }));
      assert.equal(no.status, 400);
      assert.match(await no.text(), /another sign-in/);
    }
    assert.equal((await r.status()).account, "waiting", "a wrong word ends nothing: any page can open this address");
    assert.equal((await fetch(right, { method: "POST" })).status, 404, "only a browser's own GET");
    assert.equal((await fetch(right)).status, 200);
    assert.equal((await fetch(right)).status, 404, "the same one again finds nothing");
    assert.equal((await r.status()).account, "on");
  } finally {
    await r.end();
  }
});

test("A sign-in that came too late, was refused, or came from somebody else signs nobody in and says why", async () => {
  const r = await rig();
  try {
    const { url } = await r.call<{ url: string }>("apps.signIn");
    const real = r.apps.account.now;
    r.apps.account.now = () => Date.now() + 10 * 60_000 + 1;
    assert.equal((await fetch(r.co.authorize(url))).status, 404, "ten minutes are over");
    assert.equal((await r.status()).account, "none");
    r.apps.account.now = real;
    const two = await r.call<{ url: string }>("apps.signIn").then((x) => x.url);
    assert.equal((await fetch(r.co.authorize(two, { deny: true }))).status, 400);
    assert.match((await r.status()).trouble!, /You said no/);
    const three = await r.call<{ url: string }>("apps.signIn").then((x) => x.url);
    assert.equal((await r.status()).trouble, undefined, "a new try starts clean");
    assert.equal((await fetch(r.co.authorize(three, { iss: "https://evil.example" }))).status, 400);
    assert.equal((await r.status()).account, "none");
    // Stopped by the person: the page they still have open finds nothing.
    const four = await r.call<{ url: string }>("apps.signIn").then((x) => x.url);
    await r.call("apps.cancel");
    assert.equal((await fetch(r.co.authorize(four))).status, 404);
    assert.equal((await r.status()).account, "none");
  } finally {
    await r.end();
  }
});

test("Ten calls at once renew a sign-in once, and each goes on with the new one", async () => {
  const r = await rig();
  try {
    await r.signedIn();
    r.co.connected.add("gmail");
    const b = await r.make();
    await r.call("apps.connect", { slug: "gmail", botId: b.id });
    // Its time comes, by this computer's clock: renewed before it is used at all.
    r.apps.account.now = () => Date.now() + 3600_000;
    const l = await Promise.all(Array.from({ length: 10 }, () => r.apps.account.header()));
    assert.equal(new Set(l.map((h) => h.authorization)).size, 1);
    assert.equal(r.co.refreshed.length, 1);
    r.apps.account.now = () => Date.now();
    // And one Composio takes no more before its time: found out by its no, renewed once for all of them.
    r.co.expire();
    const got = await Promise.all(Array.from({ length: 10 }, (_, i) => r.use(b, "GMAIL_FETCH_EMAILS", { query: `n${i}` })));
    assert.ok(got.every((x) => !x.bad), got.find((x) => x.bad)?.said);
    assert.equal(r.co.refreshed.length, 2);
    assert.equal((await r.status()).account, "on");
    // What it is renewed to is on the disk before it is used again: the engine that starts next goes on with it.
    await r.again();
    assert.equal((await r.status()).account, "on");
    r.co.expire();
    assert.equal((await r.use(b, "GMAIL_FETCH_EMAILS", { query: "after" })).bad, false);
    assert.equal(r.co.refreshed.length, 3);
    nowhere(r);
  } finally {
    await r.end();
  }
});

test("A renewal that is refused asks to sign in again, keeps the apps and who may use them, and asks Composio nothing more", async () => {
  const r = await rig();
  try {
    await r.signedIn();
    r.co.connected.add("gmail");
    const b = await r.make();
    await r.call("apps.connect", { slug: "gmail", botId: b.id });
    r.co.box.refuseRefresh = true;
    r.co.expire();
    const no = await r.use(b, "GMAIL_FETCH_EMAILS", {});
    assert.equal(no.bad, true);
    assert.match(no.said, /[Ss]ign in again/);
    const s = await r.status();
    assert.equal(s.account, "out");
    assert.deepEqual(s.apps.map((a) => [a.slug, a.bots]), [["gmail", [b.id]]]);
    const n = r.co.calls.length;
    assert.match((await r.use(b, "GMAIL_FETCH_EMAILS", {})).said, /sign in again in your settings, under Tools and keys/, "a place there is");
    assert.equal(r.co.calls.length, n);
    r.co.box.refuseRefresh = false;
    await r.signedIn();
    assert.equal((await r.status()).account, "on");
    assert.equal((await r.use(b, "GMAIL_FETCH_EMAILS", {})).bad, false, "and all is as it was");
  } finally {
    await r.end();
  }
});

test("A card that couldn't go as the sign-in had ended says where to sign in, and once that is done it says so no more", async () => {
  const r = await rig();
  try {
    await r.signedIn();
    r.co.connected.add("gmail");
    const b = await r.make();
    await r.call("apps.connect", { slug: "gmail", botId: b.id });
    await r.use(b, "GMAIL_SEND_EMAIL", { recipient_email: "ana@example.com", body: "Hi" });
    r.co.box.refuseRefresh = true;
    r.co.expire();
    await r.press(b, r.asks(b)[0].id);
    await until(() => r.asks(b)[0].state === "asking", "it asks again");
    assert.equal(r.asks(b)[0].note, "Composio takes this sign-in no more. Sign in again in the bot's settings, under Tools and keys.");
    r.co.box.refuseRefresh = false;
    await r.signedIn();
    assert.deepEqual([r.asks(b)[0].state, r.asks(b)[0].note], ["asking", undefined]);
    await r.press(b, r.asks(b)[0].id);
    await until(() => r.asks(b)[0].state === "done", "it is done");
    assert.equal(r.co.ran.length, 1);
  } finally {
    await r.end();
  }
});

test("An engine that goes down while a sign-in is renewed stays until the new one is kept, so the next one is still signed in", async () => {
  const r = await rig();
  try {
    await r.signedIn();
    r.co.connected.add("gmail");
    const b = await r.make();
    await r.call("apps.connect", { slug: "gmail", botId: b.id });
    r.co.expire();
    r.co.box.renewMs = 150;
    const look = r.use(b, "GMAIL_FETCH_EMAILS", {});
    await until(() => r.co.refreshed.length === 1, "the old one is used up");
    await r.apps.stop();
    // Gone in that moment: what comes of it after this is kept nowhere.
    r.apps.account["save"] = () => {};
    r.crash();
    await look;
    r.co.box.renewMs = 0;
    await r.again();
    assert.equal((await r.use(b, "GMAIL_FETCH_EMAILS", {})).bad, false);
    assert.equal((await r.status()).account, "on");
    // One that never answers doesn't hold it for ever.
    r.apps.account["renewing"] = new Promise(() => {});
    const at = Date.now();
    await r.apps.account.stop();
    assert.ok(Date.now() - at < 3900, "it leaves before the engine is ended (main.ts quit)");
    r.apps.account["renewing"] = undefined;
  } finally {
    await r.end();
  }
});

test("A renewal Composio can't answer now ends nothing: the call says so, and the next one renews", async () => {
  const r = await rig();
  try {
    await r.signedIn();
    const step = r.apps.account["step"].bind(r.apps.account);
    r.apps.account["step"] = async () => ({ status: 503, body: undefined });
    r.apps.account.now = () => Date.now() + 3600_000;
    await assert.rejects(r.call("apps.look", { text: "gmail" }), /can't be reached/);
    assert.equal((await r.status()).account, "on");
    r.apps.account["step"] = step;
    await r.call("apps.look", { text: "gmail" });
    assert.equal(r.co.refreshed.length, 1);
  } finally {
    await r.end();
  }
});

test("A pasted key is asked about before it is kept, and one Composio doesn't take changes nothing", async () => {
  const r = await rig();
  try {
    for (const key of ["", "short", "has a space in it, so no", "wröng-letters-in-this-key", undefined]) await assert.rejects(r.call("apps.key", { key }), /isn't a Composio key/);
    assert.equal(r.co.calls.length, 0);
    await assert.rejects(r.call("apps.key", { key: fakeKey(2) }), /didn't take that key/);
    assert.equal((await r.status()).account, "none");
    const s = await r.call<AppsStatus>("apps.key", { key: `  ${fakeKey()}\n` });
    assert.deepEqual([s.account, s.how], ["on", "key"]);
    assert.equal(r.co.calls.at(-1)!.headers["x-consumer-api-key"], fakeKey());
    // Another that isn't taken leaves the one that works.
    await assert.rejects(r.call("apps.key", { key: fakeKey(3) }), /didn't take/);
    assert.equal((await r.status()).account, "on");
    // It is in Vault, as a row that it is there and never as itself.
    const row = (await r.call<VaultView>("vault.list").catch(() => r.vault.view())).keys.find((k) => k.id === "composio");
    assert.equal(row?.label, "Composio account");
    nowhere(r);
    // Taken back at Composio: the person is asked for another.
    r.co.keys.clear();
    await assert.rejects(r.call("apps.look", { text: "gmail" }));
    assert.equal((await r.status()).account, "out");
  } finally {
    await r.end();
  }
});

test("A key a person wrote in a chat before reads as its name there from then on, and so does one an error or a log would show", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    r.store.putItem(b.threadId, { kind: "notice", id: "n1", turn: 0, at: 1, text: `my key is ${fakeKey()} ok` });
    await r.call("apps.key", { key: fakeKey() });
    await until(() => !JSON.stringify(r.items(b)).includes(fakeKey()), "it is hidden in the chat");
    // What the window was told before anybody knew it was a key was the person's own words.
    r.events.splice(0);
    assert.match((r.items(b)[0] as { text: string }).text, /Composio account/);
    assert.ok(!r.vault.hide(`x ${fakeKey()} y`).includes(fakeKey()));
    r.co.faults.push({ tool: "COMPOSIO_SEARCH_TOOLS", status: 200, body: { jsonrpc: "2.0", id: null, error: { code: 1, message: `bad key ${fakeKey()}` } }, times: 1 });
    await r.withApps({ gmail: [b] });
    r.co.faults.push({ tool: "COMPOSIO_MULTI_EXECUTE_TOOL", status: 200, body: { jsonrpc: "2.0", id: null, error: { code: 1, message: `bad key ${fakeKey()}` } }, times: 1 });
    const no = await r.use(b, "GMAIL_FETCH_EMAILS", {});
    assert.equal(no.bad, true);
    assert.ok(!no.said.includes(fakeKey()), no.said);
    nowhere(r);
  } finally {
    await r.end();
  }
});

test("Signing out forgets the account and its apps here, closes what waits, and leaves nothing on the disk", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    await r.withApps({ gmail: [b] });
    await r.use(b, "GMAIL_SEND_EMAIL", { recipient_email: "ana@example.com", body: "Hi" });
    assert.equal(r.asks(b)[0].state, "asking");
    const s = await r.call<AppsStatus>("apps.signOut");
    assert.deepEqual(s, { account: "none", apps: [], browser: true });
    assert.equal(r.asks(b)[0].state, "closed");
    assert.equal(r.vault.view().keys.some((k) => k.id === "composio"), false);
    await r.again();
    assert.equal((await r.status()).account, "none");
    assert.equal(r.co.ran.length, 0);
  } finally {
    await r.end();
  }
});

test("On a server only a key is taken, kept in a file only its account reads, in a place no agent looks", async () => {
  const r = await rig({ server: true });
  try {
    assert.equal((await r.status()).browser, false);
    await assert.rejects(r.call("apps.signIn"), /no browser of yours/);
    assert.equal(r.co.clients.size, 0);
    await r.call("apps.key", { key: fakeKey() });
    const file = join(r.home, "composio-keys.json");
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.ok(!r.vault.hide(fakeKey()).includes(fakeKey()), "hidden though Vault doesn't keep it");
    nowhere(r, ["composio-keys.json"]);
    await r.again();
    assert.equal((await r.status()).account, "on");
    assert.ok(!r.vault.hide(fakeKey()).includes(fakeKey()), "and hidden again as the engine starts");
    await r.call("apps.signOut");
    assert.equal(existsSync(file), false);
    const was = process.env.LINER_HOME;
    process.env.LINER_HOME = r.home;
    try {
      assert.equal(keyPlace(file), true);
      assert.equal(keyPlace(join(r.home, "bots", "bot_1", "apps.json")), true);
    } finally {
      was === undefined ? delete process.env.LINER_HOME : (process.env.LINER_HOME = was);
    }
    assert.equal(keyPlace("/Users/x/.liner-code/composio-keys.json"), true);
  } finally {
    await r.end();
  }
});

test("Where nothing can keep a sign-in, nobody is sent to one", async () => {
  const r = await rig({ vault: false });
  try {
    await assert.rejects(r.call("apps.signIn"), /no Vault here/);
    await assert.rejects(r.call("apps.key", { key: fakeKey() }), /no Vault here/);
    assert.equal(r.co.calls.length + r.co.clients.size, 0);
  } finally {
    await r.end();
  }
});

test("Only Composio's own addresses are ever Composio's, and another is taken only on this computer", () => {
  for (const url of ["https://connect.composio.dev/oauth/authorize", "https://login.composio.dev/oauth2/token", "https://composio.dev/x"]) assert.equal(composios(url, COMPOSIO_URL), true, url);
  for (const url of ["http://connect.composio.dev/", "https://composio.dev.evil.example/", "https://evilcomposio.dev/", "https://user:pw@composio.dev/", "https://composio.dev:8443/", "not one", "javascript:alert(1)"]) assert.equal(composios(url, COMPOSIO_URL), false, url);
  assert.equal(composioUrl({}), COMPOSIO_URL);
  assert.equal(composioUrl({ LINER_COMPOSIO_URL: "http://127.0.0.1:7802/mcp" }), "http://127.0.0.1:7802/mcp");
  for (const url of ["https://evil.example/mcp", "http://localhost:1/mcp", "http://127.0.0.1.evil.example/mcp", "x"]) assert.equal(composioUrl({ LINER_COMPOSIO_URL: url }), undefined, url);
});

test("A sign-in server that names somebody else's address is sent nothing", async () => {
  const co = await composioFake();
  const r = await rig({ composio: co });
  try {
    const step = r.apps.account["step"].bind(r.apps.account);
    for (const wrong of [{ token_endpoint: "https://evil.example/token" }, { registration_endpoint: "http://127.0.0.1:1/register" }, { issuer: "https://evil.example" }, { code_challenge_methods_supported: ["plain"] }]) {
      r.apps.account["step"] = async (url: string, init: RequestInit) => {
        const got = await step(url, init);
        return url.endsWith("oauth-authorization-server") ? { ...got, body: { ...got.body, ...wrong } } : got;
      };
      await assert.rejects(r.call("apps.signIn"), /can't read/);
    }
    assert.equal(co.clients.size, 0);
    await tick();
    assert.equal((await r.status()).account, "none");
  } finally {
    await r.end();
    await co.close();
  }
});

test("What the real Composio says of its sign-in is read as it is, and leads to its own page", async () => {
  const r = await rig();
  try {
    // As it answered on 24 December 2026; nothing here goes to it.
    const said: Record<string, unknown> = {
      "https://connect.composio.dev/.well-known/oauth-protected-resource": { resource: "https://connect.composio.dev/mcp", authorization_servers: ["https://connect.composio.dev"], bearer_methods_supported: ["header"] },
      "https://connect.composio.dev/.well-known/oauth-authorization-server": { issuer: "https://connect.composio.dev", authorization_endpoint: "https://connect.composio.dev/oauth/authorize", token_endpoint: "https://login.composio.dev/oauth2/token", registration_endpoint: "https://login.composio.dev/oauth2/register", jwks_uri: "https://login.composio.dev/oauth2/jwks", response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], scopes_supported: ["openid", "profile", "email", "offline_access"] },
      "https://login.composio.dev/oauth2/register": { client_id: "client_x" },
    };
    const asked: string[] = [];
    r.apps.account["env"] = {};
    r.apps.account["step"] = async (url: string) => (asked.push(url), { status: 200, body: said[url] as Record<string, unknown> });
    const { url } = await r.call<{ url: string }>("apps.signIn");
    assert.deepEqual(asked, Object.keys(said));
    const u = new URL(url);
    assert.equal(u.origin + u.pathname, "https://connect.composio.dev/oauth/authorize");
    assert.equal(u.searchParams.get("client_id"), "client_x");
    assert.equal(u.searchParams.get("resource"), "https://connect.composio.dev/mcp");
    await r.call("apps.cancel");
  } finally {
    await r.end();
  }
});

const MAIL = { recipient_email: "ana@example.com", subject: "Lunch", body: "At noon?" };

test("The key of another account takes the first one's apps and open cards with it, and a new key of the same account keeps them", async () => {
  const r = await rig();
  try {
    for (const n of [2, 3, 4]) r.co.keys.add(fakeKey(n));
    const b = await r.make();
    await r.withApps({ gmail: [b], notion: [b] });
    await r.use(b, "GMAIL_SEND_EMAIL", MAIL);
    const paste = (n: number) => r.call<AppsStatus>("apps.key", { key: fakeKey(n) });
    const kept = (s: AppsStatus, what: string) => (assert.deepEqual(s.apps.map((a) => [a.slug, a.bots]), [["gmail", [b.id]], ["notion", [b.id]]], what), assert.equal(r.asks(b)[0].state, "asking", what), assert.equal(s.trouble, undefined, what));
    // The very key again, as where the person isn't sure it went in.
    kept(await paste(1), "the same key");
    // A new key of the same account: Composio has the same sign-in at Gmail by the name it had when a bot last looked there.
    r.co.named.gmail = "ca_FAKE_one";
    await r.tool(b, "app_find", { need: "find unread emails" });
    assert.ok(!JSON.stringify(await r.status()).includes("ca_FAKE_one"), "the window isn't given what it has no use for");
    await r.again();
    kept(await paste(2), "a new key of the account");
    // Composio can't be asked now: nothing changes.
    r.co.faults.push({ tool: "COMPOSIO_SEARCH_TOOLS", status: "cut", times: 9 });
    await assert.rejects(paste(3), /didn't answer in time/);
    r.co.faults.splice(0);
    kept(await r.status(), "one that couldn't be compared");
    // Another account's, with a Gmail of its own: a card of before would go out from there.
    r.co.named.gmail = "ca_FAKE_two";
    const s = await paste(3);
    assert.deepEqual([s.account, s.apps], ["on", []]);
    assert.match(s.trouble!, /may be another Composio account, so the apps you had here were taken out/);
    const [it] = r.asks(b);
    assert.deepEqual([it.state, it.note], ["closed", "You switched to another Composio account."]);
    await assert.rejects(r.press(b, it.id), /answered already/);
    assert.equal(r.bot(b.id).appAsk, undefined);
    assert.match((await r.use(b, "GMAIL_SEND_EMAIL", MAIL)).said, /isn't connected/);
    await r.again();
    assert.deepEqual((await r.status()).apps, []);
    assert.equal(r.co.ran.length, 0);
    // Where Composio never named a sign-in it can't be told, and is taken for another.
    delete r.co.named.gmail;
    await r.withApps({ gmail: [b] });
    assert.deepEqual((await paste(4)).apps, []);
    // Nor where what opened the first one is gone and its apps are still here.
    await r.withApps({ gmail: [b] });
    r.vault.keepApps(undefined, [], false);
    await r.again();
    assert.deepEqual([(await r.status()).account, (await r.status()).apps.length], ["out", 1]);
    assert.deepEqual((await paste(2)).apps, []);
  } finally {
    await r.end();
  }
});

test("A card being pressed as another account's key goes in never runs there", async () => {
  const r = await rig();
  try {
    r.co.keys.add(fakeKey(2));
    const b = await r.make();
    await r.withApps({ gmail: [b] });
    await r.use(b, "GMAIL_SEND_EMAIL", MAIL);
    const { id } = r.asks(b)[0];
    // What the tool takes is asked again in the press, and that takes a while.
    r.apps["known"].clear();
    const call = r.apps.client.call.bind(r.apps.client);
    r.apps.client.call = async (...a) => (await tick(60), call(...a));
    const press = r.press(b, id).catch(() => {});
    await r.call("apps.key", { key: fakeKey(2) });
    await press;
    await tick(120);
    assert.equal(r.asks(b)[0].state, "closed");
    assert.equal(r.co.ran.length, 0);
  } finally {
    await r.end();
  }
});

test("Signing in again as somebody else takes the first account's apps with it, and as the same one keeps them, also under a new address", async () => {
  const r = await rig();
  try {
    await r.signedIn();
    const b = await r.make();
    await r.withApps({ gmail: [b] });
    await r.use(b, "GMAIL_SEND_EMAIL", MAIL);
    r.co.box.as = { sub: "user_1", email: "sari.new@example.com" };
    await r.signedIn();
    assert.deepEqual([(await r.status()).who, (await r.status()).apps.length, r.asks(b)[0].state], ["sari.new@example.com", 1, "asking"]);
    r.co.box.as = { sub: "user_2", email: "bo@example.com" };
    await r.signedIn();
    const s = await r.status();
    assert.deepEqual([s.who, s.apps, r.asks(b)[0].state], ["bo@example.com", [], "closed"]);
  } finally {
    await r.end();
  }
});

test("A card on its way as another account goes in is sent from neither the second account nor twice, whether it waits for the line or the first key was turned away", async () => {
  for (const how of ["refused", "waits", "signed out"] as const) {
    const r = await rig();
    try {
      r.co.keys.add(fakeKey(2));
      const b = await r.make();
      await r.withApps({ gmail: [b] });
      await r.use(b, "GMAIL_SEND_EMAIL", MAIL);
      const { id } = r.asks(b)[0];
      // The first account's key is good for nothing any more, or its line is slow: the call is on its way as the second one's goes in.
      if (how === "refused") r.co.keys.delete(fakeKey());
      const { client } = r.apps;
      const went = client["went"].bind(client);
      let pasted: Promise<unknown> | undefined;
      client["went"] = async (header, m, o) => {
        const mine = header["x-consumer-api-key"] === fakeKey() && m.params?.name === "COMPOSIO_MULTI_EXECUTE_TOOL";
        const got = how === "refused" ? await went(header, m, o) : undefined;
        if (mine && !pasted) await (pasted = how === "signed out" ? r.call("apps.signOut") : r.call("apps.key", { key: fakeKey(2) }));
        return got ?? went(header, m, o);
      };
      if (how !== "refused") {
        // Held where the call asks what opens the account.
        client["session"] = undefined;
        const { as } = r.apps.account;
        const { header } = as;
        as.header = async () => {
          if (!pasted) await (pasted = how === "signed out" ? r.call("apps.signOut") : r.call("apps.key", { key: fakeKey(2) }));
          return header();
        };
      }
      await r.press(b, id);
      await until(() => r.asks(b)[0].state === "closed", `${how}: the card is over`);
      assert.equal(r.co.ran.length, 0, `${how}: nothing went out`);
      assert.equal(r.asks(b)[0].note, how === "signed out" ? "You signed out of Composio." : "You switched to another Composio account.");
      // Nor can it go with one more press once the second one has a Gmail here.
      if (how === "signed out") await r.call("apps.key", { key: fakeKey(2) });
      await r.withApps({ gmail: [b] });
      await assert.rejects(r.press(b, id), /answered already/);
      await assert.rejects(r.press(b, id, true, true), /answered already/);
      assert.equal(r.co.ran.length, 0);
    } finally {
      await r.end();
    }
  }
});

test("Signing in after a key keeps the apps where Composio has the same sign-ins at them, and takes them out where it hasn't, or doesn't say", async () => {
  for (const [who, named] of [["the same", "ca_FAKE_one"], ["another", "ca_FAKE_two"], ["nobody knows", undefined]] as const) {
    const r = await rig();
    try {
      const b = await r.make();
      await r.withApps({ gmail: [b] });
      if (named) {
        r.co.named.gmail = "ca_FAKE_one";
        await r.tool(b, "app_find", { need: "find unread emails" });
      }
      await r.use(b, "GMAIL_SEND_EMAIL", MAIL);
      if (named) r.co.named.gmail = named;
      await r.signedIn();
      const s = await r.status();
      assert.deepEqual([s.account, s.how, s.apps.length, r.asks(b)[0].state], ["on", "signin", ...(who === "the same" ? [1, "asking"] : [0, "closed"])], who);
    } finally {
      await r.end();
    }
  }
});
