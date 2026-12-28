/*
  Sign in with Instabox (engine/src/instabox/oauth.ts) against the stand-in of instabox-fake.ts: the browser's way back, what is refused
  of it, the renewal, and where the tokens are kept. Nothing here reaches the real service.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { EngineEvent } from "../../contracts/src/index.ts";
import { Instabox } from "../src/instabox/boxes.ts";
import { Store } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
import { fakeInstabox, KEY, OTHER_KEY } from "./instabox-fake.ts";

async function rig(t: { after(f: () => void): void }, o: { client?: string } = {}) {
  const api = await fakeInstabox();
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-ib-in-")));
  const store = new Store(home);
  const vaultKey = randomBytes(32).toString("base64");
  const vault = new Vault(store, { handed: { key: vaultKey } });
  const events: EngineEvent[] = [];
  const keys = new Map<string, string>();
  const clock = { now: Date.now() };
  const nothing = {} as never;
  const make = (v = vault) => new Instabox({ home, env: { LINER_INSTABOX_URL: api.url, LINER_INSTABOX_CLIENT_ID: o.client ?? "ibapp_test" }, keys, keeps: () => v, emit: (e) => events.push(e), servers: () => nothing, environments: () => nothing, computers: () => nothing, working: () => false, livesOn: () => 0, log: () => {}, now: () => clock.now });
  const boxes = make();
  t.after(() => (boxes.stop(), api.close()));
  /** The person says yes at Instabox: the browser is sent back with what it is given. */
  const yes = async (url: string, over: Record<string, string> = {}) => {
    const q = new URL(url).searchParams;
    const code = `iboc_${randomBytes(6).toString("hex")}`;
    api.signIn.codes.set(code, { challenge: q.get("code_challenge")!, redirect: q.get("redirect_uri")! });
    const back = new URL(q.get("redirect_uri")!);
    for (const [k, v] of Object.entries({ code, state: q.get("state")!, iss: api.url, ...over })) if (v) back.searchParams.set(k, v);
    const r = await fetch(back);
    return { status: r.status, text: await r.text() };
  };
  return { api, home, store, vault, vaultKey, events, keys, clock, boxes, make, yes };
}

test("Signing in goes through the person's browser with PKCE and ends in the account, its tokens sealed in Vault and nowhere else", async (t) => {
  const r = await rig(t);
  r.keys.set("instabox", KEY);
  const { url } = await r.boxes.signInUrl();
  const q = new URL(url).searchParams;
  assert.equal(new URL(url).origin, r.api.url);
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.equal(q.get("scope"), "profile machines:read machines:write machines:delete");
  assert.match(q.get("redirect_uri")!, /^http:\/\/127\.0\.0\.1:\d+\/instabox\/signed-in$/);
  assert.equal((await r.boxes.signInUrl()).url, url, "asked again while it waits, the same page");
  const back = await r.yes(url);
  assert.equal(back.status, 200);
  for (let i = 0; i < 100 && r.boxes.state().account?.by !== "signin"; i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(r.boxes.state().account?.by, "signin");
  assert.equal(r.keys.size, 0, "the key it takes the place of goes");
  const token = /ibo[ar]_\d+_/;
  const files = readdirSync(r.home, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), "latin1")).join("\n");
  assert.ok(!token.test(files) && !token.test(JSON.stringify(r.events)) && !token.test(JSON.stringify(r.boxes.state())));
  assert.doesNotMatch(r.vault.hide(`it is ${r.api.signIn.access}`), token);
  // The door is shut: what opened it once opens nothing.
  await assert.rejects(r.yes(url));
  // Another start of the engine has it, from Vault.
  const next = r.make(new Vault(new Store(r.home), { handed: { key: r.vaultKey } }));
  assert.equal((await next.asked({ fresh: true })).account?.by, "signin");
  next.stop();
});

test("A way back with another word, from another place or with a no signs nobody in", async (t) => {
  const r = await rig(t);
  const { url } = await r.boxes.signInUrl();
  // Another page's guess ends nothing: the person can still come back.
  assert.equal((await r.yes(url, { state: "guess" })).status, 400);
  assert.equal(r.boxes.state().signInError, undefined);
  // As many letters as the right one and more bytes: it is answered as any other, and not left waiting.
  assert.equal((await r.yes(url, { state: "é".repeat(new URL(url).searchParams.get("state")!.length) }).catch(() => ({ status: 0 }))).status, 400);
  assert.equal((await r.yes(url, { iss: "https://evil.example" })).status, 400);
  assert.match(r.boxes.state().signInError!, /didn't come from Instabox/);
  assert.equal(r.api.of("POST", /oauth\/token/).length, 0);
  const again = await r.boxes.signInUrl();
  assert.equal(r.boxes.state().signInError, undefined);
  await r.yes(again.url, { error: "access_denied" });
  assert.match(r.boxes.state().signInError!, /didn't let Liner Code in/);
  assert.equal(r.boxes.state().account, undefined);
});

test("A sign-in is renewed once however many calls ask, the new pair saved before it is used, and one Instabox takes no more is said", async (t) => {
  const r = await rig(t);
  await r.yes((await r.boxes.signInUrl()).url);
  for (let i = 0; i < 100 && !r.boxes.state().account; i++) await new Promise((ok) => setTimeout(ok, 20));
  const first = r.api.signIn.refresh;
  r.clock.now += 3_590_000;
  await Promise.all([r.boxes.asked({ fresh: true }), r.boxes.asked({ fresh: true }), r.boxes.asked({ fresh: true })]);
  const renewals = () => r.api.of("POST", /oauth\/token/).filter((c) => c.body.includes("refresh_token"));
  assert.equal(renewals().length, 1);
  assert.ok(renewals()[0].body.includes(first));
  assert.equal((r.vault.boxesKept() as { refresh: string }).refresh, r.api.signIn.refresh);
  // Ended at Instabox.
  r.api.signIn.access = "";
  r.api.signIn.refresh = "";
  assert.match((await r.boxes.asked({ fresh: true })).account!.error!, /Sign in again/);
});

test("What was asked with a key before a sign-in is not taken in after it: the account is the one that was signed in to", async (t) => {
  const r = await rig(t);
  r.keys.set("instabox", OTHER_KEY);
  r.api.there({ name: "theirs", org: "org_2" });
  r.api.there({ name: "mine" });
  await r.boxes.asked({ fresh: true });
  assert.deepEqual(r.boxes.state().others.map((o) => o.name), ["theirs"]);
  r.api.answer((c) => /^\/v1\/machines\?limit/.test(c.path), { late: 600 });
  const old = r.boxes.asked({ fresh: true });
  await new Promise((ok) => setTimeout(ok, 100));
  await r.yes((await r.boxes.signInUrl()).url);
  for (let i = 0; i < 100 && r.boxes.state().account?.by !== "signin"; i++) await new Promise((ok) => setTimeout(ok, 20));
  await old;
  assert.equal(r.boxes.state().account?.by, "signin");
  assert.deepEqual(r.boxes.state().others.map((o) => o.name), ["mine"]);
});

test("A computer of the account before reads as that one's from the moment another is signed in to, not as deleted by its word", async (t) => {
  const r = await rig(t);
  const m = r.api.there({ name: "theirs", org: "org_2" });
  r.keys.set("instabox", OTHER_KEY);
  mkdirSync(join(r.home, "instabox"), { recursive: true });
  writeFileSync(join(r.home, "instabox", "boxes.json"), JSON.stringify({ v: 1, org: "org_2", boxes: [{ id: m.id, name: "theirs", org: "org_2", spec: { vcpus: 4, memMiB: 8192 }, staysOn: false, createdAt: 1, state: "running" }], others: [], making: [] }));
  const boxes = r.make();
  t.after(() => boxes.stop());
  await boxes.tick();
  assert.equal(boxes.state().boxes[0].stands, "awake");
  // The new account's own word on itself takes its time, and the computer is looked at meanwhile.
  const { url } = await boxes.signInUrl();
  r.api.answer((c) => c.path === "/v1/me", { late: 1500 });
  await r.yes(url);
  await boxes.tick();
  for (let i = 0; i < 40 && boxes.state().boxes[0].stands === "awake"; i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(boxes.state().boxes[0].stands, "elsewhere");
});

test("Without the app's id at Instabox there is no sign-in to offer, and nothing is opened", async (t) => {
  const r = await rig(t, { client: "" });
  assert.equal(r.boxes.state().signIn, false);
  await assert.rejects(r.boxes.signInUrl(), /Paste a key instead/);
  assert.equal(r.api.calls.length, 0);
});
