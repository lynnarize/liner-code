/*
  A bot that uses the person's apps moving to a server and back (engine/src/bot-move.ts, apps-composio/service.ts): which apps it may
  use goes along by name, the account and what its cards would run don't, and what the other computer says lets no bot into an app
  here. With an account opened by a key, and a server that has none, the key, the apps and the cards that wait go along as well, in calls of
  their own. Two engines in one test process, driven step by step as the Mac's servers.ts drives them.
*/
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Bot, MoveBundle, MovePlan } from "../../contracts/src/index.ts";
import { fakeKey, rig, type Rig, tick, until } from "./apps-rig.ts";
import { begin, move as moveWhole, planned } from "./move-along-rig.ts";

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
    assert.match(soul, /On the computer you lived on before you could use Gmail, Notion\. That doesn't come along.*in your settings here, under Apps and tools/);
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

/** What a file of this computer's own holds, or "" where there is none. */
const read = (r: Rig, ...file: string[]) => ((f) => (existsSync(f) ? readFileSync(f, "utf8") : ""))(join(r.home, ...file));

test("A bot takes its apps to a server that has no account, with the key, their rules and the card that waits, and the key goes again with the last such bot", async () => {
  const mac = await rig();
  const srv = await rig({ server: true, composio: mac.co });
  try {
    const [b, other, plain] = [await mac.make("Keel"), await mac.make("Gull"), await mac.make("Tern")];
    await mac.withApps({ gmail: [b, other], notion: [b], slack: [other] });
    await mac.call("apps.set", { slug: "notion", changes: "does" });
    await mac.use(b, "GMAIL_SEND_EMAIL", MAIL);
    const card = mac.asks(b)[0];
    assert.deepEqual(mac.apps.packApps([b.id, plain.id], "same").apps.map((a) => [a.slug, a.bots]), [["gmail", [b.id]], ["notion", [b.id]]], "each app says which of those that move may use it, and none that stays");
    const first = await begin(mac, srv, b.id);
    assert.deepEqual([first.plan.stays, first.plan.gives, first.give], [undefined, ["Composio"], { telegram: [], apps: "new" }], "said before the press, as every key that goes");
    assert.ok(!JSON.stringify(first.bundle).includes(fakeKey()), "the Mac keeps the bundle in a file");
    await first.adopt();
    assert.equal(srv.asks(b)[0].state, "closed", "until its apps are there");
    await first.rest();
    const status = await srv.status();
    assert.deepEqual([status.account, status.how], ["on", "key"]);
    assert.deepEqual(status.apps.map((a) => [a.slug, a.changes, a.bots]), [["gmail", "asks", [b.id]], ["notion", "does", [b.id]]], "its own apps alone, for it alone");
    assert.ok(read(srv, "composio-keys.json").includes(fakeKey()));
    assert.equal(srv.bot(b.id).appsHad, undefined);
    // The card goes on where it was, and runs once, there.
    assert.deepEqual([srv.asks(b)[0].id, srv.asks(b)[0].state, srv.asks(b)[0].fields], [card.id, "asking", card.fields]);
    assert.equal(srv.bot(b.id).appAsk?.app, "Gmail");
    await srv.press(b, card.id);
    await until(() => srv.asks(b)[0].state === "done", "it is sent");
    assert.equal(mac.co.ran.length, 1);
    await assert.rejects(mac.press(b, card.id), /harbor/);
    assert.equal((await srv.use(b, "GMAIL_FETCH_EMAILS", {})).bad, false);
    assert.equal((await mac.use(other, "GMAIL_FETCH_EMAILS", {})).bad, false, "the Mac's own bots go on with the same account");

    // The next one finds the same account there; the stricter of two rules holds for both.
    await srv.call("apps.set", { slug: "gmail", changes: "never" });
    const second = await begin(mac, srv, other.id);
    assert.deepEqual([second.plan.stays, second.plan.gives, second.give], [undefined, undefined, { telegram: [], apps: "same" }]);
    await second.adopt();
    await second.rest();
    assert.deepEqual((await srv.status()).apps.map((a) => [a.slug, a.changes, a.bots]), [["gmail", "never", [b.id, other.id]], ["notion", "does", [b.id]], ["slack", "asks", [other.id]]]);
    // One that uses none takes nothing.
    assert.deepEqual([(await planned(mac, srv, plain.id)).plan.stays, (await planned(mac, srv, plain.id)).along], [undefined, undefined]);

    // Home again: the key stays there while a bot there uses it, and goes with the last.
    await moveWhole(srv, mac, b.id);
    assert.equal((await srv.status()).account, "on");
    await moveWhole(srv, mac, other.id);
    assert.deepEqual([(await srv.status()).account, (await srv.status()).apps, read(srv, "composio-keys.json")], ["none", [], ""]);
    assert.deepEqual((await mac.status()).apps.map((a) => [a.slug, a.changes, a.bots]), [["gmail", "asks", [b.id, other.id]], ["notion", "does", [b.id]], ["slack", "asks", [other.id]]], "as the person left it here");
  } finally {
    await srv.end();
    await mac.end();
  }
});

test("Apps stay behind with a sign-in, which works on one computer at a time, and with another account there, and the plan says which it is", async () => {
  const mac = await rig();
  const srv = await rig({ server: true, composio: mac.co });
  try {
    const b = await mac.make();
    await mac.signedIn();
    mac.co.connected.add("gmail");
    await mac.call("apps.connect", { slug: "gmail", botId: b.id });
    const signed = await planned(mac, srv, b.id);
    assert.deepEqual([signed.plan.can, signed.plan.stays, signed.plan.gives, signed.along], [true, { apps: ["Gmail"] }, undefined, undefined]);
    assert.match(signed.plan.staysWhy!, /Gmail opens through your Composio sign-in, which works on one computer at a time\. With a Composio key instead/);
    await moveWhole(mac, srv, b.id);
    assert.equal((await srv.status()).account, "none");
    assert.equal(read(srv, "composio-keys.json"), "");
    await moveWhole(srv, mac, b.id);
    // A key, and a server whose person pasted another one there.
    await mac.call("apps.key", { key: fakeKey() });
    await mac.call("apps.connect", { slug: "gmail", botId: b.id });
    srv.apps.account["save"]({ how: "key", key: `${fakeKey()}-another` });
    const apart = await planned(mac, srv, b.id);
    assert.deepEqual([apart.plan.stays, apart.along], [{ apps: ["Gmail"] }, undefined]);
    assert.equal(apart.plan.staysWhy, "harbor has another Composio account already, so its apps can't go along.");
    // Put in while the bot was on its way: refused, and nothing of the one there is touched.
    await assert.rejects(async () => srv.apps.takeApps({ key: fakeKey(), apps: [], cards: [] }, [b.id]), /another Composio account here already/);
    assert.ok(read(srv, "composio-keys.json").includes("-another"));
  } finally {
    await srv.end();
    await mac.end();
  }
});

test("A key the person pasted on the server themselves stays there when its bots leave", async () => {
  const mac = await rig();
  const srv = await rig({ server: true, composio: mac.co });
  try {
    const b = await mac.make();
    await mac.withApps({ gmail: [b] });
    await srv.call("apps.key", { key: fakeKey() });
    const m = await begin(mac, srv, b.id);
    assert.deepEqual([m.plan.gives, m.give?.apps], [undefined, "same"]);
    await m.adopt();
    await m.rest();
    assert.deepEqual((await srv.status()).apps.map((a) => a.bots), [[b.id]]);
    await moveWhole(srv, mac, b.id);
    assert.equal((await srv.status()).account, "on");
  } finally {
    await srv.end();
    await mac.end();
  }
});

test("Back on the Mac a bot is out of an app the person took it out of on the server, and what the server says lets it into nothing", async () => {
  const mac = await rig();
  const srv = await rig({ server: true, composio: mac.co });
  try {
    const [b, other] = [await mac.make("Keel"), await mac.make("Gull")];
    await mac.withApps({ gmail: [b], notion: [b, other], slack: [other] });
    await moveWhole(mac, srv, b.id);
    await srv.call("apps.set", { slug: "gmail", bots: [] });
    mac.co.connected.add("slack");
    await srv.call("apps.connect", { slug: "slack", botId: b.id });
    await srv.use(b, "GMAIL_SEND_EMAIL", MAIL);
    await moveWhole(srv, mac, b.id);
    assert.deepEqual((await mac.status()).apps.map((a) => [a.slug, a.bots]), [["gmail", []], ["notion", [b.id, other.id]], ["slack", [other.id]]]);
    assert.deepEqual(mac.bot(b.id).appsHad, [{ slug: "slack", name: "Slack" }], "it may ask for that one here");
  } finally {
    await srv.end();
    await mac.end();
  }
});

test("A move that ends undone or taken back leaves the bot's card open on the Mac, and no key on the server", async () => {
  const mac = await rig();
  const srv = await rig({ server: true, composio: mac.co });
  try {
    const b = await mac.make();
    await mac.withApps({ gmail: [b] });
    await mac.use(b, "GMAIL_SEND_EMAIL", MAIL);
    const undone = await begin(mac, srv, b.id);
    await undone.adopt();
    await undone.hand();
    await srv.call("move.letGo", { moveId: undone.id });
    await mac.call("move.keep", { moveId: undone.id });
    assert.deepEqual([(await srv.status()).account, read(srv, "composio-keys.json"), mac.asks(b)[0].state], ["none", "", "asking"]);
    const back = await begin(mac, srv, b.id);
    await back.adopt();
    await back.hand();
    await back.gone();
    await mac.bots.move.reclaim({ moveId: back.id, bundle: back.bundle, projects: {}, from: { id: "srv_1", name: "harbor" } });
    await srv.call("move.disown", { moveId: back.id, to: { id: "mac", name: "this Mac" }, bots: [{ id: b.id, epoch: mac.bot(b.id).epoch }], telegram: [] });
    assert.deepEqual([(await srv.status()).account, read(srv, "composio-keys.json")], ["none", ""]);
    await mac.press(b, mac.asks(b)[0].id);
    await until(() => mac.asks(b)[0].state === "done", "it is sent from here");
    assert.equal(mac.co.ran.length, 1);
  } finally {
    await srv.end();
    await mac.end();
  }
});

test("A bot whose card was pressed a moment ago doesn't move before the press is through, or it would run once here and wait there to be pressed again", async () => {
  const mac = await rig();
  try {
    const b = await mac.make();
    await mac.withApps({ gmail: [b] });
    await mac.use(b, "GMAIL_SEND_EMAIL", MAIL);
    let go = () => {};
    const looked = new Promise<void>((ok) => (go = ok));
    const mayRun = mac.apps["mayRun"].bind(mac.apps);
    mac.apps["mayRun"] = async (...x) => (await looked, mayRun(...x));
    const press = mac.press(b, mac.asks(b)[0].id);
    const plan = await mac.call<MovePlan>("move.plan", { botId: b.id });
    assert.deepEqual([plan.can, plan.passes], [false, true]);
    assert.match(plan.why!, /on its way/);
    go();
    await press;
    await until(() => mac.asks(b)[0].state === "done", "it is sent");
    assert.equal((await mac.call<MovePlan>("move.plan", { botId: b.id })).can, true);
  } finally {
    await mac.end();
  }
});

test("The key a bot brought goes from the server with the last one there that uses an app, however that one ends: deleted, shut out of it, or the app taken out. One pasted there stays", async () => {
  for (const how of ["deleted", "shut out", "taken out"] as const)
    for (const pasted of [false, true]) {
      const mac = await rig();
      const srv = await rig({ server: true, composio: mac.co });
      try {
        const [b, c] = [await mac.make(), await mac.make("Quill")];
        await mac.withApps({ gmail: [b, c] });
        if (pasted) await srv.call("apps.key", { key: fakeKey() });
        for (const x of [b, c]) await moveWhole(mac, srv, x.id);
        const key = () => read(srv, "composio-keys.json").includes(fakeKey());
        assert.deepEqual([key(), (await srv.status()).account], [true, "on"]);
        const ends = (id: string, left: string[]) => (how === "deleted" ? srv.call("bots.remove", { id }) : how === "shut out" ? srv.call("apps.set", { slug: "gmail", bots: left }) : left.length ? srv.call("bots.remove", { id }) : srv.call("apps.disconnect", { slug: "gmail" }));
        await ends(b.id, [c.id]);
        assert.equal(key(), true, `${how}: another there still uses it`);
        await ends(c.id, []);
        assert.deepEqual([key(), (await srv.status()).account], pasted ? [true, "on"] : [false, "none"], `${how}, ${pasted ? "pasted there" : "brought"}`);
      } finally {
        await srv.end();
        await mac.end();
      }
    }
});

test("A server that stops before it lets go of the key its last bot left does so as it starts", async () => {
  const mac = await rig();
  const srv = await rig({ server: true, composio: mac.co });
  try {
    const b = await mac.make();
    await mac.withApps({ gmail: [b] });
    await moveWhole(mac, srv, b.id);
    srv.apps.left = () => {};
    await moveWhole(srv, mac, b.id);
    assert.ok(read(srv, "composio-keys.json").includes(fakeKey()));
    await srv.again();
    assert.deepEqual([read(srv, "composio-keys.json"), (await srv.status()).account, (await srv.status()).apps], ["", "none", []]);
  } finally {
    await srv.end();
    await mac.end();
  }
});
