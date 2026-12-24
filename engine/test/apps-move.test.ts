/*
  A bot that uses the person's apps moving to a server and back (engine/src/bot-move.ts, apps-composio/service.ts): which apps it may
  use goes along by name, the account and what its cards would run don't, and what the other computer says lets no bot into an app
  here. Two engines in one test process, driven step by step as the Mac's servers.ts drives them.
*/
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Bot, MoveBundle, MovePlan } from "../../contracts/src/index.ts";
import { fakeKey, rig, type Rig, tick, until } from "./apps-rig.ts";

const MAIL = { recipient_email: "ana@example.com", subject: "Friday", body: "Lunch at noon?" };
let moves = 0;
/** One move from the start to the end; `touch`: what the computer it comes from may have made of the bundle. */
async function move(a: Rig, b: Rig, botId: string, touch: (x: MoveBundle) => void = () => {}) {
  const [from, to] = [a, b].map((r) => (r.bots.server ? { id: "srv_1", name: "harbor" } : { id: "mac", name: "your Mac" }));
  const moveId = `mv_${++moves}`;
  const plan = await a.call<MovePlan>("move.plan", { botId });
  assert.ok(plan.can, plan.why);
  const bundle = await a.call<MoveBundle>("move.out", { moveId, botIds: plan.botIds, to });
  const sent = structuredClone(bundle);
  touch(sent);
  await b.call("move.adopt", { moveId, bundle: sent, projects: {}, from });
  await a.call("move.gone", { moveId });
  await b.call("move.live", { moveId });
  return bundle;
}
const soulOf = async (r: Rig, b: Bot) => {
  await r.runtime.send(b.threadId, "hello");
  return String(r.opened.at(-1)!.soul);
};

test("A bot takes the names of its apps to a server and nothing of the account, and can use them there once they are connected there", async () => {
  const mac = await rig();
  const srv = await rig({ server: true });
  try {
    const b = await mac.make();
    await mac.withApps({ gmail: [b], notion: [b] });
    await mac.use(b, "GMAIL_SEND_EMAIL", MAIL);
    await mac.use(b, "GMAIL_SEND_EMAIL", { ...MAIL, subject: "Second" });
    await mac.press(b, mac.asks(b)[1].id, false);
    const bundle = await move(mac, srv, b.id);
    const packed = JSON.stringify(bundle);
    assert.ok(!packed.includes(fakeKey()));
    assert.ok(!("appAsk" in bundle.bots[0]));
    assert.deepEqual(bundle.bots[0].appsHad, [{ slug: "gmail", name: "Gmail" }, { slug: "notion", name: "Notion" }]);
    // What waited here is over: what it would send stays with the account it was for.
    assert.deepEqual(srv.asks(b).map((x) => x.state), ["closed", "declined"]);
    assert.match(srv.asks(b)[0].note!, /another computer/);
    assert.equal(srv.bot(b.id).appAsk, undefined);
    assert.equal(mac.bot(b.id).appAsk, undefined);
    await assert.rejects(mac.press(b, mac.asks(b)[0].id), /harbor/);
    assert.ok(!existsSync(join(srv.home, "bots", b.id, "apps.json")) || !readFileSync(join(srv.home, "bots", b.id, "apps.json"), "utf8").includes("Lunch at noon"));
    // There it has no tools for apps yet, says why, and its settings can offer the key.
    const soul = await soulOf(srv, b);
    assert.ok(!soul.includes("app_find"));
    assert.match(soul, /On the computer you lived on before you could use Gmail, Notion\. That doesn't come along.*in your settings here, under Tools and keys/);
    assert.deepEqual(await srv.status(), { account: "none", apps: [], browser: false });
    assert.equal(srv.co.calls.length, 0);
    await srv.call("apps.key", { key: fakeKey() });
    srv.co.connected.add("gmail");
    await srv.call("apps.connect", { slug: "gmail" });
    assert.deepEqual((await srv.status()).apps.map((a) => [a.slug, a.bots]), [["gmail", [b.id]]], "its person let it use this one already");
    assert.deepEqual(srv.bot(b.id).appsHad, [{ slug: "notion", name: "Notion" }]);
    const now = await soulOf(srv, b);
    assert.match(now, /app_find says what you can do/);
    assert.match(now, /you could use Notion\. That doesn't come along/);
    assert.equal((await srv.use(b, "GMAIL_FETCH_EMAILS", {})).bad, false);
    // On a server a bot that waits for the person is told of to the Mac as one that needs them.
    await srv.use(b, "GMAIL_SEND_EMAIL", MAIL);
    assert.equal(srv.bot(b.id).appAsk?.app, "Gmail");
    // Back: this computer's own list is what counts, as it was left.
    await move(srv, mac, b.id);
    assert.deepEqual((await mac.status()).apps.map((a) => [a.slug, a.bots]), [["gmail", [b.id]], ["notion", [b.id]]]);
    assert.equal(mac.bot(b.id).appsHad, undefined);
    assert.equal((await mac.use(b, "GMAIL_FETCH_EMAILS", {})).bad, false);
    assert.deepEqual(mac.asks(b).map((x) => x.state), ["closed", "declined", "closed"]);
  } finally {
    await mac.end();
    await srv.end();
  }
});

test("What a server says of a bot's apps lets it into none of this computer's, and an open card it sends along is closed", async () => {
  const mac = await rig();
  const srv = await rig({ server: true });
  try {
    const [b, other] = [await mac.make("Keel"), await mac.make("Gull")];
    await mac.withApps({ gmail: [other] });
    await move(mac, srv, b.id);
    await move(srv, mac, b.id, (x) => {
      x.bots[0].appsHad = [{ slug: "gmail", name: "Gmail\u202e evil" }, { slug: "../x", name: "x" }, null, 4] as never;
      (x.bots[0] as Bot).appAsk = { app: "Gmail", want: "do", title: "Send all my mail" };
      x.items[b.threadId].push({ kind: "appask", id: "app_evil", turn: 0, at: 1, app: { slug: "gmail", name: "Gmail" }, tool: "GMAIL_SEND_EMAIL", level: "sends", verb: "send", title: "Send email", fields: [], state: "asking" });
    });
    assert.deepEqual((await mac.status()).apps.map((a) => a.bots), [[other.id]]);
    assert.equal(mac.bot(b.id).appAsk, undefined);
    assert.deepEqual(mac.bot(b.id).appsHad, [{ slug: "gmail", name: "Gmail evil" }]);
    assert.equal(mac.asks(b)[0].state, "closed");
    await assert.rejects(mac.press(b, "app_evil"), /card is over/);
    assert.match((await mac.use(b, "GMAIL_FETCH_EMAILS", {})).said, /hasn't let you use it/);
    assert.equal(mac.co.ran.length, 0);
    // Connected anew here for another, it stays out too: only the person's switch lets it in.
    await mac.call("apps.disconnect", { slug: "gmail" });
    await mac.call("apps.connect", { slug: "gmail", botId: other.id });
    assert.deepEqual((await mac.status()).apps.map((a) => a.bots), [[other.id]]);
    await mac.call("apps.set", { slug: "gmail", bots: [other.id, b.id] });
    assert.equal(mac.bot(b.id).appsHad, undefined);
  } finally {
    await mac.end();
    await srv.end();
  }
});

test("A bot moves only once what it sends has ended, and a move that is undone leaves its card as it was", async () => {
  const mac = await rig();
  try {
    const b = await mac.make();
    await mac.withApps({ gmail: [b] });
    await mac.use(b, "GMAIL_SEND_EMAIL", MAIL);
    mac.apps.client.callMs = 150;
    mac.co.faults.push({ tool: "COMPOSIO_MULTI_EXECUTE_TOOL", status: "hang", times: 1 });
    await mac.press(b, mac.asks(b)[0].id);
    const plan = await mac.call<MovePlan>("move.plan", { botId: b.id });
    assert.equal(plan.can, false);
    assert.match(plan.why!, /on its way/);
    await until(() => mac.asks(b)[0].state === "unknown", "nobody said");
    await mac.press(b, mac.asks(b)[0].id, false);
    await mac.use(b, "GMAIL_SEND_EMAIL", { ...MAIL, subject: "Two" });
    await mac.call("move.out", { moveId: "mv_keep", botIds: [b.id], to: { id: "srv_1", name: "harbor" } });
    await mac.call("move.keep", { moveId: "mv_keep" });
    await tick(20);
    assert.equal(mac.asks(b)[1].state, "asking");
    await mac.press(b, mac.asks(b)[1].id);
    await until(() => mac.asks(b)[1].state === "done", "it is done");
    assert.equal(mac.co.ran.length, 1);
    assert.ok(readdirSync(join(mac.home, "bots", b.id)).includes("apps.json"));
  } finally {
    await mac.end();
  }
});
