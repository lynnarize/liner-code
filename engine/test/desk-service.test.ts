/*
  A bot's own computer (engine/src/desk/service.ts), with one that is only written down (desk-rig.ts): what the bot is offered and may do on
  it, what one press of Take control changes, how it is handed back and told of, and when it sleeps.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { DESK_TOOL_NAMES } from "../src/desk/tools.ts";
import { until, tick } from "./apps-rig.ts";
import { deskRig, SHOP } from "./desk-rig.ts";

type R = Awaited<ReturnType<typeof deskRig>>;
async function withDesk(kind: "desktop" | "browser" | undefined, work: (r: R) => Promise<void>, o: Parameters<typeof deskRig>[1] = {}) {
  const r = await deskRig(kind, o);
  try {
    await work(r);
  } finally {
    await r.desks.stop();
    await r.r.end();
  }
}
const lessOf = (r: R, threadId: string) => (r.r.tools.serverFor(threadId)!.env.LINER_BOT_LESS ?? "").split(",");

test("A bot is offered its computer's tools only where there is one, and is told of it as what it is", async () => {
  await withDesk(undefined, async (r) => {
    const b = await r.make();
    assert.ok(DESK_TOOL_NAMES.every((t) => lessOf(r, b.threadId).includes(t)));
    await r.r.runtime.send(b.threadId, "hello");
    assert.ok(!String(r.opened.at(-1)!.soul).includes("computer_open"));
    assert.match((await r.tool(b, "computer_open", { url: SHOP.url })).said, /no computer here/);
    r.here.kind = "desktop";
    r.look();
    assert.ok(!lessOf(r, b.threadId).some((t) => t.startsWith("computer_")));
    await r.r.runtime.send(b.threadId, "and now?");
    assert.match(String(r.opened.at(-1)!.soul), /a computer of your own on this server[^]*mcp__liner__computer_open/);
    assert.equal(r.made.length, 0, "and nothing wakes for that alone");
  });
});

test("A page it opens comes back in words with what can be used on it, as information, and its chat has one line for the turn", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    const { said } = await r.tool(b, "computer_open", { url: "shop.example" });
    assert.match(said, /^Shop · https:\/\/shop\.example\//);
    assert.match(said, /information only[^]*Tea is 4[^]*\[3\] button "Sign in"/);
    await r.tool(b, "computer_read", {});
    assert.deepEqual(r.uses(b).map((x) => x.sites), [["shop.example"]]);
  });
});

test("An address in what it reads has no key or code in it", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    r.last().page = { ...SHOP, url: "https://shop.example/back?code=abc123&page=2&t=" + "x".repeat(50) + "#access_token=zzz" };
    const { said } = await r.tool(b, "computer_read", {});
    assert.match(said, /back\?code=hidden&page=2&t=hidden /);
    assert.ok(!said.includes("abc123") && !said.includes("zzz"));
  });
});

test("It opens nothing of the person's own network, and types into no password field", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    for (const url of ["http://localhost:7317/", "http://192.168.1.1/", "http://2130706433/", "file:///etc/passwd", "chrome://settings"]) assert.ok((await r.tool(b, "computer_open", { url })).bad, url);
    await r.tool(b, "computer_open", { url: SHOP.url });
    assert.match((await r.tool(b, "computer_type", { number: 2, text: "hunter2" })).said, /only the person types/);
    assert.ok(!r.last().did.some((d) => d.startsWith("type") || d.includes("localhost")));
  });
});

test("No picture is taken of a page that shows a password as text", async () => {
  await withDesk("desktop", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    r.last().page = { ...SHOP, shows: true };
    const x = await r.tool(b, "computer_look", {});
    assert.ok(x.bad);
    assert.match(x.said, /shows a password/);
  });
});

test("While the person has control the bot does nothing there and is told nothing of it, and only their own window's hand moves", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    const mine = await r.takes(b);
    const other = (await r.desks.watch({ botId: b.id })).view;
    for (const [tool, args] of [["computer_read", {}], ["computer_look", {}], ["computer_type", { text: "x" }], ["computer_open", { url: SHOP.url }]] as const) {
      const x = await r.tool(b, tool, args);
      assert.ok(x.bad && /has control/.test(x.said) && !x.said.includes("Tea"), tool);
    }
    const hand = async (view: string) => {
      const res = { code: 0, writeHead(n: number) { this.code = n; return this; }, end() {} };
      await r.desks.hand((async function* () { yield Buffer.from(JSON.stringify([{ t: "text", text: `from ${view}` }])); })() as never, res as never, b.id, view);
      return res.code;
    };
    const n = r.last().did.length;
    await hand(other);
    assert.equal(r.last().did.length, n, "a window that only watches does nothing");
    assert.equal(await hand("dv_made_up"), 409);
    assert.equal(await hand(mine), 204);
    assert.equal(r.last().did.at(-1), `type from ${mine}`);
    await r.desks.back({ botId: b.id });
    await hand(mine);
    assert.equal(r.last().did.filter((d) => d.startsWith("type from")).length, 1, "handed back, that window's hand is nobody's");
    assert.ok(!(await r.tool(b, "computer_read", {})).bad);
  });
});

test("What it asks the person for is a card, and handing the computer back answers it in a turn of the bot's own", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    await r.tool(b, "computer_ask", { what: "Sign in to Shop" });
    assert.deepEqual(r.cards(b).map((c) => [c.what, c.site, c.state]), [["Sign in to Shop", "shop.example", "asking"]]);
    assert.equal(r.bot(b.id).deskAsk, "Sign in to Shop");
    assert.ok((await r.tool(b, "computer_ask", { what: "Again" })).bad, "one at a time");
    await r.takes(b);
    await r.desks.back({ botId: b.id });
    assert.equal(r.cards(b)[0].state, "done");
    assert.equal(r.bot(b.id).deskAsk, undefined);
    await until(() => /Sign in to Shop[^]*handed your computer back/.test(r.told()), "it hears of it");
  });
});

test("Not now on that card is heard too, and only the card that asks can be answered", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_ask", { what: "Sign in to Shop" });
    r.desks.decline({ botId: b.id, itemId: "it_other" });
    assert.equal(r.cards(b)[0].state, "asking");
    r.desks.decline({ botId: b.id, itemId: r.cards(b)[0].id });
    assert.equal(r.cards(b)[0].state, "declined");
    await until(() => /They said not now/.test(r.told()), "it hears of it");
  });
});

test("A task the person shows is told as steps with no word they typed, and only once they handed the computer back", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    const view = (await r.desks.watch({ botId: b.id })).view;
    await assert.rejects(r.desks.show({ botId: b.id, on: true }), /Take control first/);
    await r.desks.take({ botId: b.id, view });
    await r.desks.show({ botId: b.id, on: true });
    const c = r.last().chrome!;
    c.step!({ did: "fill", what: "Email" });
    c.step!({ did: "fill", what: "Email" });
    c.step!({ did: "press", what: "Sign in" });
    await r.desks.show({ botId: b.id, on: false });
    await tick(60);
    assert.ok(!r.told().includes("showed you a task"), "with control taken it could only be told that");
    await r.desks.back({ botId: b.id });
    await until(() => r.told().includes("showed you a task"), "it hears of it");
    assert.match(r.told(), /1\. began on https:\/\/shop\.example\/\n2\. filled in “Email”\n3\. pressed “Sign in”\n/);
    // Thrown away, nothing of it is told.
    await r.desks.take({ botId: b.id, view });
    await r.desks.show({ botId: b.id, on: true });
    c.step!({ did: "press", what: "Delete my account" });
    await r.desks.show({ botId: b.id, on: false, keep: false });
    await r.desks.back({ botId: b.id });
    await tick(60);
    assert.ok(!r.told().includes("Delete my account"));
  });
});

test("Nobody uses it for ten minutes and it sleeps, but not while somebody watches or has control", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    r.clock.at += 9 * 60_000;
    r.look();
    assert.equal(r.desks.status().list.length, 1);
    await r.takes(b);
    r.clock.at += 11 * 60_000;
    r.look();
    assert.equal(r.desks.status().list.length, 1, "in their hand");
    // Left alone for longer, it is the bot's again; then it sleeps.
    r.clock.at += 5 * 60_000;
    r.look();
    await until(() => !r.desks.status().list[0]?.control, "handed back by itself");
    await r.desks.sleep({ botId: b.id });
    assert.deepEqual(r.desks.status().list, []);
    assert.ok(r.last().did.includes("stop"));
  });
});

test("A server short of memory wakes no computer, and says so", async () => {
  await withDesk("desktop", async (r) => {
    const b = await r.make();
    r.here.memory = 300 * 1024 * 1024;
    assert.match((await r.tool(b, "computer_open", { url: SHOP.url })).said, /short of memory/);
    assert.equal(r.made.length, 0);
  });
});

test("Each bot has an account of its own on a server, kept over a restart, and one that was deleted leaves its own free", async () => {
  await withDesk("desktop", async (r) => {
    const [a, b] = [await r.make("Ana"), await r.make("Ben")];
    await r.tool(a, "computer_open", { url: SHOP.url });
    await r.tool(b, "computer_open", { url: SHOP.url });
    assert.deepEqual(r.made.map((m) => m.slot), [1, 2]);
    await r.again();
    await r.tool(r.bot(b.id), "computer_open", { url: SHOP.url });
    assert.equal(r.last().slot, 2);
    await r.r.call("bots.remove", { id: a.id });
    await tick(60);
    const c = await r.make("Cat");
    await r.tool(c, "computer_open", { url: SHOP.url });
    assert.equal(r.last().slot, 1);
  });
});

test("With every account of a server taken, a new bot gets that of one that moved away, and none of one that lives there", async () => {
  await withDesk("desktop", async (r) => {
    const bots = [];
    for (let i = 0; i < 9; i++) await r.tool((bots[i] = await r.make(`Bot ${i}`)), "computer_open", { url: SHOP.url });
    const ten = await r.make("Ten");
    assert.match(JSON.stringify(await r.tool(ten, "computer_open", { url: SHOP.url })), /9 bots on this server have a computer already/);
    await r.desks.sleep({ botId: bots[4].id });
    r.r.store.putBot({ ...r.bot(bots[4].id), lives: { on: "m", name: "Mac", state: "gone", moveId: "", at: 1 } });
    await r.tool(ten, "computer_open", { url: SHOP.url });
    assert.equal(r.last().slot, 5);
  });
});

test("Turned off for a bot, its computer sleeps and its tools are gone", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    r.desks.allow({ botId: b.id, on: false });
    await until(() => !r.desks.status().list.length, "asleep");
    assert.ok(lessOf(r, b.threadId).includes("computer_open"));
    assert.match((await r.tool(b, "computer_read", {})).said, /switched your computer off/);
    await assert.rejects(r.desks.watch({ botId: b.id }), /may not use a computer/);
    r.desks.allow({ botId: b.id, on: true });
    assert.equal(r.bot(b.id).desk, undefined);
  });
});

test("A login goes only into the page of the site it is for, while the person has control", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    const at = { botId: b.id, origin: "https://shop.example", user: "me@x.example", password: "pw-1" };
    const { view } = await r.desks.watch({ botId: b.id });
    await assert.rejects(r.desks.fill({ ...at, view }), /Take control first/);
    await r.desks.take({ botId: b.id, view });
    await assert.rejects(r.desks.fill({ ...at, view, origin: "https://bank.example" }), /another site's/);
    assert.deepEqual(await r.desks.fill({ ...at, view }), { user: true, password: true });
    assert.deepEqual(r.last().did.slice(-4), ["field user", "type me@x.example", "field password", "type pw-1"]);
    await r.desks.back({ botId: b.id });
    await tick(60);
    assert.ok(!r.told().includes("pw-1") && !JSON.stringify(r.items(b)).includes("pw-1"));
  });
});

test("A site that signs nobody in while a program drives the browser opens undriven, and is driven again once it is handed back", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    r.last().page = { ...SHOP, url: "https://accounts.google.com/signin" };
    await r.takes(b);
    assert.equal(r.desks.status().list[0].plain, true);
    await assert.rejects(r.desks.show({ botId: b.id, on: true }), /nothing driving it/);
    await r.desks.back({ botId: b.id });
    assert.equal(r.desks.status().list[0].plain, undefined);
    assert.deepEqual(r.last().did.filter((d) => /^plain|^driven/.test(d)), ["plain https://accounts.google.com/signin", "driven"]);
  });
});

test("A picture is held back for a password in the tab the person left in front, which the bot didn't know of", async () => {
  await withDesk("desktop", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    await r.takes(b);
    r.last().inFront = { ...SHOP, url: "https://bank.example/", shows: true };
    await r.desks.back({ botId: b.id });
    const x = await r.tool(b, "computer_look", {});
    assert.ok(x.bad && /shows a password/.test(x.said));
  });
});

test("Where the keyboard is in a password field the bot types nothing, on a desktop or in a browser", async () => {
  for (const kind of ["desktop", "browser"] as const)
    await withDesk(kind, async (r) => {
      const b = await r.make();
      await r.tool(b, "computer_open", { url: SHOP.url });
      r.last().page = { ...SHOP, onPassword: true };
      assert.match((await r.tool(b, "computer_type", { text: "hunter2" })).said, /only the person types/);
      assert.ok(!r.last().did.some((d) => d.includes("hunter2")), kind);
      r.last().page = SHOP;
      assert.ok(!(await r.tool(b, "computer_type", { text: "tea" })).bad, kind);
    });
});

test("A computer woken while it is still going to sleep starts once the one before has ended", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    const first = r.last();
    let ends = () => {};
    first.slow = new Promise<void>((ok) => (ends = ok));
    const asleep = r.desks.sleep({ botId: b.id });
    assert.deepEqual(r.desks.status().list, []);
    const next = r.tool(b, "computer_open", { url: SHOP.url });
    await tick(60);
    assert.equal(r.made.length, 1, "nothing starts beside it");
    ends();
    await asleep;
    assert.ok(!(await next).bad);
    assert.equal(r.made.length, 2);
  });
});

test("A browser that didn't start is ended, so the next one finds its folder free", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    r.here.fails = true;
    assert.match((await r.tool(b, "computer_open", { url: SHOP.url })).said, /opened no page/);
    assert.deepEqual(r.last().did, ["stop"]);
    r.here.fails = false;
    assert.ok(!(await r.tool(b, "computer_open", { url: SHOP.url })).bad);
  });
});

test("A sign-in in the browser's own window is the person's for as long as they keep it open", async () => {
  await withDesk("browser", async (r) => {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    r.last().page = { ...SHOP, url: "https://accounts.google.com/signin" };
    const view = await r.takes(b);
    r.clock.at += 40 * 60_000;
    r.look();
    await tick(30);
    assert.equal(r.desks.status().list[0].control, view);
    r.last().ended!();
    await until(() => !r.desks.status().list[0]?.control, "closing it hands it back");
  });
});
