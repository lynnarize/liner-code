/*
  The door a phone comes in through (engine/src/phone/door.ts), attacked: who may be added and how, what an answer carries, by which name
  and from where a request may come, and that nothing of the engine's own can be reached.
  Run with `node --test engine/test/phone-door.test.ts`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { PHONE_CODE_MS, PHONES_MAX, type PhoneDone } from "../../contracts/src/index.ts";
import { PAIR_RATE, PHONE_RATE, PhoneListener } from "../src/phone/door.ts";
import { askLook } from "../src/phone/look.ts";
import { fake, hit, HOST, makeBot, ORIGIN, pageFolder, phoneRig, tick, until } from "./phone-rig.ts";

fake();
const pairing = (code: unknown, name = "iPhone") => JSON.stringify({ code, name });
/** Everything sent as it is, for what no client would send. */
const raw = (port: number, text: string, ms = 1500) =>
  new Promise<string>((done) => {
    let got = "";
    const s = connect(port, "127.0.0.1", () => s.write(text));
    s.on("data", (c) => (got += String(c)));
    s.on("close", () => done(got));
    s.on("error", () => done(got));
    setTimeout(() => (s.destroy(), done(got)), ms);
  });

test("Nothing listens until the Mac opens the way in, and nothing listens again once the picture ran out with nobody added", async () => {
  let now = Date.now();
  const r = await phoneRig({ options: { now: () => now } });
  await r.door.start();
  assert.deepEqual(r.door.state(), { open: false, phones: [] });
  assert.throws(() => r.door.code(), /Nothing leads/);
  const s = await r.door.open({ hosts: [HOST] });
  assert.equal(s.open, true);
  const { port } = r;
  assert.equal((await r.hit("GET", "/p/")).status, 200);
  const { until: ends } = r.door.code();
  assert.equal(ends, now + PHONE_CODE_MS);
  now += PHONE_CODE_MS + 10;
  // As its clock would, a moment after the code is over.
  await (r.door as unknown as { inTurn: (f: () => Promise<void>) => Promise<void>; settle: () => Promise<void> }).inTurn(() => (r.door as unknown as { settle: () => Promise<void> }).settle());
  assert.equal(r.door.state().open, false);
  await assert.rejects(hit(port, "GET", "/p/"), /ECONNREFUSED/);
});

test("The right code adds a phone once, and the same code, an old one, a wrong one and none add nobody", async () => {
  let now = Date.now();
  const r = await phoneRig({ options: { now: () => now } });
  await r.door.open({ hosts: [HOST] });
  assert.equal((await r.hit("POST", "/p/pair", { body: pairing("") })).status, 403, "no code is open");
  const { code } = r.door.code();
  assert.ok(Buffer.from(code, "base64url").length >= 16, "128 bits at least");
  for (const bad of ["", "x", `${code}x`, code.slice(1), code.toLowerCase() === code ? "a" : code.toLowerCase(), 7, null, [code], { code }]) assert.equal((await r.hit("POST", "/p/pair", { body: pairing(bad) })).status, 403, JSON.stringify(bad));
  assert.equal(r.door.state().phones.length, 0);
  const ok = await r.hit("POST", "/p/pair", { body: pairing(code, "  Ana's\u202e iPhone\n ") });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json(), { ok: true });
  // The wrong ones above are counted for a minute.
  now += 61_000;
  assert.equal((await r.hit("POST", "/p/pair", { body: pairing(code) })).status, 403, "used");
  assert.equal(r.door.state().phones.length, 1);
  assert.doesNotMatch(r.door.state().phones[0].name, /[\n\u202e]/);
  const next = r.door.code().code;
  now += PHONE_CODE_MS;
  assert.equal((await r.hit("POST", "/p/pair", { body: pairing(next) })).status, 403, "ten minutes are over");
  const first = r.door.code().code;
  r.door.code();
  assert.equal((await r.hit("POST", "/p/pair", { body: pairing(first) })).status, 403, "a newer picture ends the one before");
  await r.stop();
});

test("Whoever comes with a picture that was used is told so, and nobody else learns that one was", async () => {
  let now = Date.now();
  const r = await phoneRig({ options: { now: () => now } });
  await r.door.open({ hosts: [HOST] });
  const { code } = r.door.code();
  const why = async (c: string) => (await r.hit("POST", "/p/pair", { body: pairing(c) })).json<{ ok: boolean; why?: string }>().why;
  assert.equal(await why(code), undefined);
  assert.equal(await why(code), "used");
  assert.equal(await why("another"), "code");
  now += PHONE_CODE_MS;
  assert.equal(await why(code), "code", "its time would be over by now anyway");
  assert.equal(r.door.state().phones.length, 1);
  await r.stop();
});

test("What the door says no with is in the language of the Mac's app, as the page shows it as it comes", async () => {
  const r = await phoneRig();
  await r.door.open({ hosts: [HOST] });
  const { code } = r.door.code();
  const said = async (c: string) => (await r.hit("POST", "/p/pair", { body: pairing(c) })).json<{ message?: string }>().message;
  assert.equal(await said("another"), "The ten minutes of this picture are over. Make a new one on your Mac.");
  r.door.others({ bots: [], language: "id" });
  assert.equal(await said("another"), "Kode QR ini hanya berlaku sepuluh menit, dan waktunya sudah habis. Buat yang baru di Mac kamu.");
  await said(code);
  assert.equal(await said(code), "Kode QR ini sudah dipakai. Kalau itu bukan kamu, hapus ponsel itu di Mac kamu.");
  assert.equal((await r.hit("GET", "/p/state")).json<{ message?: string }>().message, "Ponsel ini belum ditambahkan di sini.");
  for (let i = 0; i < PAIR_RATE; i++) await said(`wrong-${i}`);
  assert.equal(await said("another"), "Terlalu banyak percobaan. Tunggu satu menit.");
  await r.stop();
});

test("Two phones that show the same code at the same moment: one is added", async () => {
  const r = await phoneRig();
  await r.door.open({ hosts: [HOST] });
  const { code } = r.door.code();
  const all = await Promise.all(Array.from({ length: 8 }, () => r.hit("POST", "/p/pair", { body: pairing(code) })));
  assert.equal(all.filter((x) => x.status === 200).length, 1);
  assert.equal(r.door.state().phones.length, 1);
  await r.stop();
});

test("Wrong codes are soon not even looked at for a minute, and the right one is taken in the middle of a flood of them", async () => {
  const r = await phoneRig();
  await r.door.open({ hosts: [HOST] });
  const { code } = r.door.code();
  const all: number[] = [];
  for (let i = 0; i < PAIR_RATE + 15; i++) all.push((await r.hit("POST", "/p/pair", { body: pairing(`wrong-${i}`) })).status);
  assert.equal(all.filter((s) => s === 403).length, PAIR_RATE);
  assert.equal(all.at(-1), 429);
  assert.equal((await r.hit("POST", "/p/pair", { body: pairing(code) })).status, 200, "the person isn't kept out by somebody else's guessing");
  await r.stop();
});

test("The cookie is the browser's alone: it has every mark that keeps it there, and here only its hash is written, in a file only the person can read", async () => {
  const r = await phoneRig();
  await r.door.open({ hosts: [HOST] });
  const got = await r.hit("POST", "/p/pair", { body: pairing(r.door.code().code) });
  const set = got.headers["set-cookie"]![0];
  assert.match(set, /^__Host-[\w-]+=[\w-]{43}; Path=\/; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict$/);
  const token = /=([\w-]{43});/.exec(set)![1];
  const file = join(r.e.home, "phone", "door.json");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(join(r.e.home, "phone")).mode & 0o777, 0o700);
  assert.equal(readFileSync(file, "utf8").includes(token), false);
  assert.equal(JSON.stringify(r.door.state()).includes(token), false);
  assert.equal(r.logs.join("\n").includes(token), false);
  const cookie = set.split(";")[0];
  const again = await r.hit("GET", "/p/state", { cookie });
  assert.equal(again.headers["set-cookie"]![0], set, "its year begins anew as the page is opened");
  for (const bad of ["", cookie.slice(0, -1), `${cookie}x`, cookie.replace("__Host-", ""), `${cookie.split("=")[0]}=${"A".repeat(43)}`]) assert.equal((await r.hit("GET", "/p/state", { cookie: bad })).status, 401, bad);
  await r.stop();
});

test("A phone that was added is known after a restart of the engine, on the same port, and one that was taken away is not", async () => {
  const r = await phoneRig();
  const a = await r.pair("iPhone");
  const b = await r.pair("iPad");
  const { port } = r;
  await r.door.remove({ id: r.door.state().phones.find((p) => p.name === "iPad")!.id });
  await r.stop();
  await assert.rejects(hit(port, "GET", "/p/"), /ECONNREFUSED/);
  const door = r.make();
  await door.start();
  assert.equal(door.state().port, port);
  assert.deepEqual(door.state().phones.map((p) => p.name), ["iPhone"]);
  assert.equal((await hit(port, "GET", "/p/state", { cookie: a })).status, 200);
  assert.equal((await hit(port, "GET", "/p/state", { cookie: b })).status, 401);
  await door.stop();
});

test("Taking a phone away ends what it hears at once, and the last one gone shuts the door", async () => {
  const r = await phoneRig();
  const one = await r.pair("iPhone");
  const two = await r.pair("iPad");
  const [a, b] = [await r.hear(one, 0), await r.hear(two, 0)];
  await r.door.remove({ id: r.door.state().phones[0].id });
  await until(() => a.ended(), "its stream to end");
  assert.equal(a.events.at(-1)?.type, "out", "its page hears why, as it can't ask any more once nothing listens");
  assert.equal(b.events.some((e) => e.type === "out"), false);
  assert.equal(b.ended(), false, "the other goes on");
  assert.equal((await r.hit("GET", "/p/state", { cookie: one })).status, 401);
  assert.equal((await r.hit("POST", "/p/do", { cookie: one, body: "{}" })).status, 401);
  const { port } = r;
  await r.door.close();
  await until(() => b.ended(), "the other to end with the door");
  assert.equal(b.events.at(-1)?.type, "out");
  assert.deepEqual(r.door.state(), { open: false, phones: [] });
  await assert.rejects(hit(port, "GET", "/p/"), /ECONNREFUSED/);
  assert.doesNotMatch(readFileSync(join(r.e.home, "phone", "door.json"), "utf8"), /iPhone|iPad|example/);
});

test("Only so many phones: the next one gets no code, and a phone added again takes its own place", async () => {
  const r = await phoneRig();
  let last = "";
  for (let i = 0; i < PHONES_MAX; i++) last = await r.pair();
  assert.deepEqual(new Set(r.door.state().phones.map((p) => p.name)).size, PHONES_MAX, "each has a name of its own");
  assert.throws(() => r.door.code(), /added already/);
  await r.door.remove({ id: r.door.state().phones[0].id });
  const again = await r.hit("POST", "/p/pair", { body: pairing(r.door.code().code), cookie: last });
  assert.equal(again.status, 200);
  assert.equal(r.door.state().phones.length, PHONES_MAX - 1);
  assert.equal((await r.hit("GET", "/p/state", { cookie: last })).status, 401, "its cookie from before is over");
  await r.stop();
});

test("Only a request that names an address of ours is answered, and any other gets an empty page that says nothing", async () => {
  const r = await phoneRig();
  const cookie = await r.pair();
  const { port } = r;
  for (const host of [HOST, HOST.toUpperCase(), `${HOST}:443`, `127.0.0.1:${port}`, `localhost:${port}`]) assert.equal((await r.hit("GET", "/p/state", { cookie, host })).status, 200, host);
  for (const host of ["evil.example", `${HOST}.evil.example`, `x${HOST}`, `${HOST}:8443`, `evil.example:${port}`, `127.0.0.1:${port + 1}`, `[::1]:${port}`, `${HOST}/x`, `a@${HOST}`]) {
    const no = await r.hit("GET", "/p/", { cookie, host });
    assert.ok(no.status === 404 || no.status === 400, `${host}: ${no.status}`);
    assert.equal(no.body, "", host);
    assert.equal(no.headers["content-type"], undefined);
  }
  // Named another way than in Host, it is still the wrong address.
  assert.equal((await r.hit("GET", "/p/state", { cookie, host: "evil.example", headers: { "x-forwarded-host": HOST, forwarded: `host=${HOST}` } })).status, 404);
  assert.match(await raw(port, "GET /p/ HTTP/1.1\r\n\r\n"), /^HTTP\/1\.1 400/, "none at all");
  assert.match(await raw(port, "GET /p/ HTTP/1.1\r\nhost: \r\nconnection: close\r\n\r\n"), /^HTTP\/1\.1 40[04]/, "an empty one");
  assert.match(await raw(port, `GET /p/ HTTP/1.1\r\nhost: evil.example\r\nhost: ${HOST}\r\nconnection: close\r\n\r\n`), /^HTTP\/1\.1 40[04]/, "two of them");
  await r.stop();
});

test("A change needs the page's own Origin, is JSON, and is refused when a browser says it comes from another site", async () => {
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const body = JSON.stringify({ do: "seen", bot: b.id });
  const post = (x: Parameters<typeof r.hit>[2]) => r.hit("POST", "/p/do", { cookie, body, ...x });
  assert.deepEqual((await post({})).json<PhoneDone>(), { ok: true });
  for (const origin of [null, "null", "https://evil.example", `http://${HOST}`, `${ORIGIN}.evil.example`, `${ORIGIN}:8443`, `http://127.0.0.1:${r.port}`]) assert.equal((await post({ origin })).status, 404, String(origin));
  assert.equal((await post({ headers: { "sec-fetch-site": "same-origin" } })).status, 200);
  for (const site of ["cross-site", "same-site", "none"]) assert.equal((await post({ headers: { "sec-fetch-site": site } })).status, 404, site);
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/jsonx"]) assert.equal((await post({ type })).status, 415, type);
  for (const bad of ["", "{", "[]", "7", "null", '"do"']) assert.equal((await post({ body: bad })).status, 400, bad);
  // A forwarder that writes this computer's own address as Host leaves the browser's Origin as it is.
  assert.equal((await post({ host: `127.0.0.1:${r.port}` })).status, 200);
  assert.equal((await post({ host: `127.0.0.1:${r.port}`, origin: `http://127.0.0.1:${r.port}` })).status, 404);
  assert.equal((await r.hit("GET", "/p/state", { cookie, origin: "https://evil.example" })).status, 404, "nobody else's page reads either");
  assert.equal((await r.hit("GET", "/p/state", { cookie, headers: { "sec-fetch-site": "cross-site" } })).status, 404);
  assert.equal((await r.hit("OPTIONS", "/p/do", { origin: "https://evil.example", headers: { "access-control-request-method": "POST" } })).status, 404);
  assert.equal((await r.hit("OPTIONS", "/p/do", {})).headers["access-control-allow-origin"], undefined);
  await r.stop();
});

test("Every answer carries the headers that keep the page to itself, a refusal as well", async () => {
  const r = await phoneRig();
  const cookie = await r.pair();
  const all = [await r.hit("GET", "/"), await r.hit("GET", "/p/"), await r.hit("GET", "/p/assets/app-1a2b.js"), await r.hit("GET", "/p/state", { cookie }), await r.hit("GET", "/p/state"), await r.hit("GET", "/nothing"), await r.hit("GET", "/p/", { host: "evil.example" }), await r.hit("POST", "/p/pair", { body: pairing("x") })];
  for (const x of all) {
    const csp = String(x.headers["content-security-policy"]);
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(csp, /unsafe|\*|http/);
    assert.equal(x.headers["x-content-type-options"], "nosniff");
    assert.equal(x.headers["x-frame-options"], "DENY");
    assert.equal(x.headers["referrer-policy"], "no-referrer");
    assert.match(String(x.headers["strict-transport-security"]), /max-age=31536000/);
    assert.equal(x.headers["x-powered-by"] ?? x.headers.server, undefined);
  }
  assert.equal(all[0].status, 302);
  assert.equal(all[0].headers.location, "/p/");
  assert.equal(all[1].headers["cache-control"], "no-cache");
  assert.match(String(all[2].headers["cache-control"]), /immutable/);
  for (const x of all.slice(3)) assert.equal(x.headers["cache-control"], "no-store");
  await r.stop();
});

test("The page and its files come by exact name, and no spelling of a path leads to another file", async () => {
  const page = pageFolder();
  writeFileSync(join(page, "..", "secret.txt"), "not yours");
  writeFileSync(join(page, "secret.js"), "not yours");
  writeFileSync(join(page, "assets", ".hidden.map"), "not yours");
  mkdirSync(join(page, "assets", "deep.js"));
  symlinkSync(join(page, "secret.js"), join(page, "assets", "link.js"));
  const r = await phoneRig({ page });
  const cookie = await r.pair();
  assert.match((await r.hit("GET", "/p/")).body, /<title>Bots/);
  assert.match((await r.hit("GET", "/p/?_token=x")).body, /<title>Bots/, "what stands behind ? changes nothing");
  assert.equal((await r.hit("GET", "/p")).headers.location, "/p/");
  const js = await r.hit("GET", "/p/assets/app-1a2b.js");
  assert.match(String(js.headers["content-type"]), /javascript/);
  const zipped = await new Promise<Buffer>((done) => void import("node:http").then(({ get }) => get({ host: "127.0.0.1", port: r.port, path: "/p/assets/app-1a2b.js", headers: { host: HOST, "accept-encoding": "br, gzip" } }, (x) => ((b: Buffer[]) => (x.on("data", (c: Buffer) => b.push(c)), x.on("end", () => (assert.equal(x.headers["content-encoding"], "gzip"), done(Buffer.concat(b))))))([]))));
  assert.equal(gunzipSync(zipped).toString(), js.body);
  for (const path of ["/p/assets/", "/p/assets", "/p/assets/../phone.html", "/p/assets/../../secret.txt", "/p/assets/%2e%2e/secret.js", "/p/assets/..%2fsecret.js", "/p/assets/..%5csecret.js", "/p/assets/link.js", "/p/assets/deep.js", "/p/assets/.hidden.map", "/p/assets/app-1a2b.js/", "/p/assets//app-1a2b.js", "/p//", "//p/", "/p/./", "/p/phone.html", "/p/secret.js", "/p/assets/APP-1a2b.js", "/p/assets/app-1a2b.js%00", "/P/", `http://${HOST}/p/`, "/p/assets/__proto__", "/p/constructor", "*"]) {
    const no = await r.hit("GET", path, { cookie });
    assert.equal(no.status, 404, path);
    assert.equal(no.body, "", path);
  }
  await r.stop();
});

test("Nothing of the engine's own answers here, whatever the path, the method or the key", async () => {
  const r = await phoneRig();
  const cookie = await r.pair();
  for (const [method, path] of [["POST", "/rpc"], ["GET", "/events"], ["POST", "/p/rpc"], ["POST", "/surface"], ["POST", "/outside"], ["GET", "/health"], ["GET", "/index.html"], ["GET", "/remote/s_12345678/rpc"], ["POST", "/hooks/r/x"], ["GET", "/p/pair"], ["GET", "/p/do"], ["POST", "/p/state"], ["POST", "/p/chat"], ["POST", "/p/events"], ["POST", "/p/"], ["PUT", "/p/do"], ["DELETE", "/p/state"], ["HEAD", "/p/state"], ["PATCH", "/p/do"], ["TRACE", "/p/"], ["GET", "/p/do/x"], ["GET", "/p/state/"]] as const) {
    const no = await r.hit(method, path, { cookie, origin: ORIGIN, body: method === "POST" ? "{}" : undefined, headers: { "x-liner-token": "x" } });
    assert.equal(no.status, 404, `${method} ${path}`);
    assert.equal(no.body, "");
  }
  assert.deepEqual(r.calls, []);
  await r.stop();
});

test("What is too long, too slow or too much is let go of, and the door stays open for the phone", async () => {
  const r = await phoneRig({ options: { waits: { requestMs: 300, gatherMs: 15 } } });
  const cookie = await r.pair();
  r.door.code();
  assert.equal((await r.hit("POST", "/p/pair", { body: pairing("x".repeat(5000)) })).status, 413);
  assert.equal((await r.hit("POST", "/p/do", { cookie, body: JSON.stringify({ x: "y".repeat(70_000) }) })).status, 413);
  // Longer than it says, or without saying: it is counted as it comes.
  const chunked = await raw(r.port, `POST /p/pair HTTP/1.1\r\nhost: ${HOST}\r\norigin: ${ORIGIN}\r\ncontent-type: application/json\r\ntransfer-encoding: chunked\r\n\r\n1388\r\n${"x".repeat(5000)}\r\n0\r\n\r\n`);
  assert.match(chunked, /^HTTP\/1\.1 413/);
  const began = Date.now();
  const half = await raw(r.port, `POST /p/pair HTTP/1.1\r\nhost: ${HOST}\r\norigin: ${ORIGIN}\r\ncontent-type: application/json\r\ncontent-length: 40\r\n\r\n{`, 5000);
  assert.ok(Date.now() - began < 4000, "a body that never ends is no way to hold it");
  assert.doesNotMatch(half, /200 OK/);
  const slow = await raw(r.port, "GET /p/ HTTP/1.1\r\nhost: ", 5000);
  assert.doesNotMatch(slow, /200 OK/);
  assert.equal((await r.hit("GET", "/p/state", { cookie })).status, 200);
  await r.stop();
});

/**
  Connections opened and left with `first` sent on each, as somebody would who wants the door for themselves. Let go of as the test ends too,
  however it ends: hundreds left open take this computer's network memory from every test after it.
*/
async function hold(t: TestContext, port: number, n: number, first: string | ((i: number) => string)) {
  const all: Socket[] = [];
  t.after(() => all.forEach((s) => s.destroy()));
  for (let i = 0; i < n; i++) {
    const s = connect(port, "127.0.0.1");
    s.on("error", () => {});
    s.on("connect", () => s.write(typeof first === "string" ? first : first(i)));
    s.pause();
    all.push(s);
    if (i % 100 === 99) await tick(10);
  }
  await tick(100);
  return () => all.forEach((s) => s.destroy());
}
const slowPair = `POST /p/pair HTTP/1.1\r\nhost: ${HOST}\r\norigin: ${ORIGIN}\r\ncontent-type: application/json\r\ncontent-length: 1000\r\n\r\n{`;
const room = (r: Awaited<ReturnType<typeof phoneRig>>) => (r.door as unknown as { room: { strangers: Set<unknown> }; pairs: Set<unknown> });

test("Nobody can hold the door shut: with hundreds of connections kept by strangers, an added phone is answered and hears on", { timeout: 60_000 }, async (t) => {
  const page = pageFolder();
  writeFileSync(join(page, "assets", "big-1.js"), "x".repeat(6_000_000));
  const r = await phoneRig({ page });
  const cookie = await r.pair();
  const h = await r.hear(cookie, (await r.state(cookie)).seq);
  r.door.code();
  // More than the network takes by itself, so it stays half said. The rest of it lies in this computer's network memory, which hundreds of those would use up: a few, and then the others.
  const unread = (i: number) => `GET /${i < 12 ? "p/assets/big-1.js" : "x"} HTTP/1.1\r\nhost: ${HOST}\r\n\r\n`;
  for (const [what, first] of [["half a body", slowPair], ["an answer nobody reads", unread], ["nothing more after one request", `GET /x HTTP/1.1\r\nhost: ${HOST}\r\n\r\n`], ["half of the headers", "GET /p/ HTTP/1.1\r\nhost: "], ["nothing at all", ""]] as const) {
    const end = await hold(t, r.port, 600, first);
    const got = await Promise.race([r.hit("GET", "/p/state", { cookie }).then((x) => x.status), tick(2000).then(() => "nothing")]);
    assert.equal(got, 200, what);
    assert.ok(room(r).room.strangers.size <= 128, `${what}: ${room(r).room.strangers.size}`);
    assert.ok(room(r).pairs.size <= 20, what);
    assert.equal(h.ended(), false, `${what}: what it hears goes on`);
    end();
    await tick(50);
  }
  h.close();
  await r.stop();
});

test("In the middle of such a flood the person can still add a phone with the right code", { timeout: 30_000 }, async (t) => {
  const r = await phoneRig();
  await r.door.open({ hosts: [HOST] });
  const { code } = r.door.code();
  const end = await hold(t, r.port, 300, slowPair);
  const got = await Promise.race([r.hit("POST", "/p/pair", { body: pairing(code) }).then((x) => x.status), tick(2000).then(() => "nothing")]);
  assert.equal(got, 200);
  end();
  await r.stop();
});

test("With no picture to be right about, a code is turned away before anything of it is read", async () => {
  let now = Date.now();
  const r = await phoneRig({ options: { now: () => now } });
  await r.pair();
  now += PHONE_CODE_MS;
  const began = Date.now();
  const got = await raw(r.port, slowPair, 3000);
  assert.match(got, /^HTTP\/1\.1 403/);
  assert.ok(Date.now() - began < 1000, "it isn't waited for");
  assert.equal(room(r).pairs.size, 0);
  await r.stop();
});

test("One phone has only so many requests open at once, and they are nobody else's trouble", async (t) => {
  const r = await phoneRig();
  const one = await r.pair();
  const two = await r.pair("iPad");
  const slow = `POST /p/do HTTP/1.1\r\nhost: ${HOST}\r\norigin: ${ORIGIN}\r\ncookie: ${one}\r\ncontent-type: application/json\r\ncontent-length: 1000\r\n\r\n{`;
  const end = await hold(t, r.port, 40, slow);
  assert.equal((await r.hit("GET", "/p/state", { cookie: one })).status, 429);
  assert.equal((await r.hit("GET", "/p/state", { cookie: two })).status, 200);
  end();
  await tick(50);
  assert.equal((await r.hit("GET", "/p/state", { cookie: one })).status, 200);
  await r.stop();
});

test("One phone may ask only so much in a minute, and another isn't held up by it", async () => {
  let now = Date.now();
  const r = await phoneRig({ options: { now: () => now } });
  const one = await r.pair();
  const two = await r.pair();
  let last = 0;
  for (let i = 0; i < PHONE_RATE + 5; i++) last = (await r.hit("GET", "/p/chat?bot=x", { cookie: one })).status;
  assert.equal(last, 429);
  assert.equal((await r.hit("GET", "/p/state", { cookie: two })).status, 200);
  now += 61_000;
  assert.equal((await r.hit("GET", "/p/state", { cookie: one })).status, 200);
  await r.stop();
});

test("The Mac's own word at an address tells it that this door is there, and tells nobody else anything", async () => {
  const r = await phoneRig();
  await r.door.open({ hosts: [HOST] });
  const key = r.door.state().look!;
  const { path, answer } = askLook(key);
  const yes = await r.hit("GET", path);
  assert.equal(yes.status, 200);
  assert.equal(yes.body, answer);
  for (const bad of [askLook("another key").path, path.slice(0, -1), "/p/here/", "/p/here/x.y", path.replace("/here/", "/there/")]) {
    const no = await r.hit("GET", bad);
    assert.equal(no.status, 404);
    assert.equal(no.body, "");
  }
  assert.notEqual((await phoneRig()).make().state().look, key);
  await r.stop();
});

test("A port that is taken is left to whoever has it, and the next one is used", async () => {
  const other = createServer((_q, s) => void s.end("mine"));
  await new Promise<void>((ok) => other.listen(0, "127.0.0.1", ok));
  const taken = (other.address() as { port: number }).port;
  const r = await phoneRig({ options: { port: taken } });
  await r.door.open({ hosts: [HOST] });
  assert.notEqual(r.port, taken);
  assert.equal((await r.hit("GET", "/p/")).status, 200);
  await r.stop();
  other.close();
});

test("It listens on this computer alone unless the Mac says otherwise", async () => {
  const r = await phoneRig();
  await r.door.open({ hosts: [HOST] });
  const bound = () => ((r.door as unknown as { server: { address(): { address: string } } }).server.address().address);
  assert.equal(bound(), "127.0.0.1");
  const { port } = r;
  await r.door.open({ hosts: [HOST], everywhere: true });
  assert.equal(bound(), "0.0.0.0");
  assert.equal(r.port, port, "at the same port, as its address leads there");
  await r.door.open({ hosts: [HOST] });
  assert.equal(bound(), "127.0.0.1");
  for (const hosts of [["a b"], ["evil.example/x"], ["https://x"], [""], "x" as never, [7 as never]]) await assert.rejects(async () => r.door.open({ hosts }), /address/);
  await r.stop();
});

test("A Liner Code without the phone's page opens nothing", async () => {
  const r = await phoneRig({ page: "/nowhere/at/all" });
  await assert.rejects(r.door.open({ hosts: [HOST] }), /page isn't in the Liner Code/);
  assert.equal(r.door.state().open, false);
});

test("What was kept is damaged: nobody is let in by it, and the door says so in the log", async () => {
  const r = await phoneRig();
  const cookie = await r.pair();
  await r.stop();
  const file = join(r.e.home, "phone", "door.json");
  writeFileSync(file, readFileSync(file, "utf8").slice(0, 60));
  const door: PhoneListener = r.make();
  await door.start();
  assert.deepEqual(door.state(), { open: false, phones: [] });
  assert.ok(r.logs.some((l) => /couldn't be read/.test(l)));
  void cookie;
  await tick();
  await door.stop();
});
