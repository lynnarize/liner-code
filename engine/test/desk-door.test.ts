/*
  How a window reaches a bot's computer (engine/src/server.ts, engine/src/desk/): the route its screen comes by and the person's hand goes by,
  what of the screen's own protocol passes for one who only watches, the addresses a page may be at, and the keys.
*/
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { okRest } from "../src/servers.ts";
import { startServer } from "../src/server.ts";
import { Cdp } from "../src/desk/cdp.ts";
import { Chrome } from "../src/desk/chrome.ts";
import { keysymOf, pressOf } from "../src/desk/keys.ts";
import { Gate } from "../src/desk/rfb.ts";
import { deskScript } from "../src/desk/setup-script.ts";
import { cameFromHere, HOST_RULES, wantsPlain, webAddress } from "../src/desk/where.ts";
import { deskRig, SHOP } from "./desk-rig.ts";

test("The screen and the hand of a bot's computer answer only the app's token, and a view that was opened", async () => {
  const r = await deskRig("browser");
  const door = await startServer({ store: r.store, api: r.api, snapshot: r.api.hello, token: "t", port: 0, desk: r.desks } as never);
  const at = `http://127.0.0.1:${door.port}/desk`;
  try {
    const b = await r.make();
    await r.tool(b, "computer_open", { url: SHOP.url });
    const { view, kind } = await r.desks.watch({ botId: b.id });
    assert.equal(kind, "browser");
    assert.equal((await fetch(`${at}/${b.id}/live?view=${view}`)).status, 401);
    assert.equal((await fetch(`${at}/${b.id}/hand?view=${view}`, { method: "POST", body: "[]" })).status, 401);
    const h = { "x-liner-token": "t" };
    assert.equal((await fetch(`${at}/${b.id}/live?view=dv_other`, { headers: h })).status, 404);
    assert.equal((await fetch(`${at}/bot_other/live?view=${view}`, { headers: h })).status, 404, "a view is of one bot's computer");
    assert.equal((await fetch(`${at}/${b.id}/hand?view=${view}`, { headers: h })).status, 405);
    const live = await fetch(`${at}/${b.id}/live?view=${view}`, { headers: h });
    const { value } = await live.body!.getReader().read();
    assert.deepEqual([Buffer.from(value!).readUInt32BE(0), Buffer.from(value!).subarray(4).toString()], [4, "jpeg"], "each picture after its length");
    // Through one of the person's servers it has to pass the check on what is passed on.
    assert.ok(okRest(`desk/${b.id}/live`) && okRest(`desk/${b.id}/hand`));
  } finally {
    await r.desks.stop();
    door.close();
    await r.r.end();
  }
});

test("A login for a page on a server passes only between two engines, never from a window", async () => {
  const r = await deskRig("browser");
  const door = await startServer({ store: r.store, api: r.api, snapshot: r.api.hello, token: "t", port: 0, desk: r.desks } as never);
  try {
    for (const method of ["desk.fill", "desk.site"]) {
      const res = await fetch(`http://127.0.0.1:${door.port}/rpc`, { method: "POST", headers: { "x-liner-token": "t", "content-type": "application/json", origin: `http://127.0.0.1:${door.port}` }, body: JSON.stringify({ method, params: { botId: "x", view: "y" } }) });
      const said = await res.text();
      assert.ok(res.status === 403 || !JSON.parse(said).ok, method);
      assert.ok(!/no bot|That view/i.test(said), `${method} isn't asked at all`);
    }
  } finally {
    door.close();
    await r.r.end();
  }
});

test("Of one who only watches the screen's protocol passes all but the mouse, the keys and what they copied, however it is cut up", () => {
  let mine = false;
  const hello = Buffer.concat([Buffer.from("RFB 003.008\n"), Buffer.from([1]), Buffer.from([1])]);
  const update = Buffer.from([3, 1, 0, 0, 0, 0, 5, 0, 3, 32]);
  const key = Buffer.from([4, 1, 0, 0, 0, 0, 0, 97]);
  const mouse = Buffer.from([5, 1, 0, 9, 0, 9]);
  const mouseMore = Buffer.from([5, 129, 0, 9, 0, 9, 1]);
  const pasted = Buffer.from([6, 0, 0, 0, 0, 0, 0, 2, 104, 105]);
  const all = Buffer.concat([hello, update, key, mouse, mouseMore, pasted, update]);
  for (const step of [1, 3, all.length]) {
    const g = new Gate(() => mine);
    const out: Buffer[] = [];
    for (let i = 0; i < all.length; i += step) out.push(g.pass(all.subarray(i, i + step)));
    assert.deepEqual(Buffer.concat(out), Buffer.concat([hello, update, update]), `${step} at a time`);
  }
  mine = true;
  assert.deepEqual(new Gate(() => mine).pass(all), all);
  assert.throws(() => new Gate(() => mine).pass(Buffer.concat([hello, Buffer.from([99, 1, 2])])), /isn't the screen's protocol/);
});

test("A bot's browser opens web pages alone, and none on this computer or its network, however the address is written", () => {
  for (const url of ["http://127.0.0.1/", "127.1", "http://0x7f.1/", "http://[::1]/", "http://10.0.0.4", "http://172.20.1.1", "http://169.254.169.254/latest/meta-data", "http://printer.local", "http://router", "http://100.100.100.200/", "javascript:alert(1)", "data:text/html,x", "view-source:https://a.example", ""]) assert.ok("why" in webAddress(url), url);
  assert.deepEqual(webAddress("shop.example/tea"), { url: "https://shop.example/tea" });
  assert.match(HOST_RULES, /localhost/);
  assert.ok(wantsPlain("https://accounts.google.com/v3/signin") && !wantsPlain("https://accounts.google.com.evil.example/"));
});

test("A name on the web that leads to this computer is closed before the bot reads it, and one through a proxy here is not", async () => {
  const from = (url: string, remoteIPAddress: string, remotePort: number) => cameFromHere({ url, remoteIPAddress, remotePort });
  for (const [url, ip, port] of [["http://trick.example:3000/", "127.0.0.1", 3000], ["http://trick.example/", "192.168.1.1", 80], ["https://trick.example/", "[::1]", 443], ["https://trick.example/", "fd00::1", 443], ["http://trick.example/", "::ffff:10.0.0.1", 80]] as const) assert.ok(from(url, ip, port), `${url} ${ip}`);
  for (const [url, ip, port] of [["https://shop.example/", "93.184.216.34", 443], ["https://shop.example/", "127.0.0.1", 7890], ["https://shop.example/", "[2606:2800::1]", 443], ["https://shop.example/", "", 0]] as const) assert.ok(!from(url, ip, port), `${url} ${ip}`);

  // A browser that says what Chrome says as such a page comes in.
  const [out, back] = [new PassThrough(), new PassThrough()];
  const sent: string[] = [];
  const says = (o: object) => back.write(`${JSON.stringify(o)}\0`);
  const page = { targetId: "t", type: "page", title: "", url: "about:blank" };
  let ip = "127.0.0.1";
  out.on("data", (b: Buffer) => {
    for (const m of b.toString("utf8").split("\0").filter(Boolean).map((x) => JSON.parse(x) as { id: number; method: string; params: { url?: string } })) {
      if (m.method === "Target.setAutoAttach") says({ method: "Target.attachedToTarget", params: { sessionId: "s", targetInfo: page } });
      if (m.method === "Page.navigate") {
        sent.push(m.params.url!);
        if (m.params.url !== "about:blank") says({ method: "Network.responseReceived", sessionId: "s", params: { type: "Document", frameId: "f", response: { url: m.params.url, remoteIPAddress: ip, remotePort: 80 } } });
        says({ method: "Target.targetInfoChanged", params: { targetInfo: { ...page, url: m.params.url } } });
      }
      says({ id: m.id, result: m.method === "Page.getFrameTree" ? { frameTree: { frame: { id: "f" } } } : {} });
    }
  });
  const c = new Chrome(new Cdp(back, out), { guarded: true });
  await c.start();
  await assert.rejects(c.open("http://trick.example/"), /own computer or network/);
  assert.deepEqual(sent, ["http://trick.example/", "about:blank"]);
  ip = "93.184.216.34";
  await c.open("http://shop.example/");
  assert.equal(c.tab?.url, "http://shop.example/");
});

test("Keys are read as people write them, and what isn't one is refused", () => {
  assert.equal(pressOf("Enter")!.key.key, "Enter");
  assert.deepEqual(pressOf("ctrl+shift+t")!.held.map((h) => h.key), ["Control", "Shift"]);
  assert.equal(pressOf("ctrl++")!.key.key, "+");
  assert.equal(pressOf("hello"), undefined);
  assert.equal(pressOf("hyper+x"), undefined);
  assert.equal(keysymOf("ü"), 0xfc);
  assert.equal(keysymOf("あ"), 0x1003042);
});

test("The set-up of a server gives its one right to the account Liner Code runs as, and to no name that could say more", () => {
  const s = deskScript("ana");
  assert.match(s, /ana ALL=\(liner-desk1, ?liner-desk2[^\n]*NOPASSWD: ?\/usr\/local\/lib\/liner-code\/desk/);
  assert.ok(!/ana ALL=\((ALL|root)/.test(s));
  for (const bad of ["ana; rm", "a b", "$(id)", "", "ana ALL=(ALL) NOPASSWD: ALL"]) assert.throws(() => deskScript(bad));
});
