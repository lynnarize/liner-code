/*
  The line to Composio (engine/src/apps-composio/client.ts), against a stand-in on this computer: answers as JSON and as a stream,
  a session that is lost, what a call came to when it goes wrong, and the limits on time, size and number.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { AppsError, ANSWER_MAX, Client, type Opens, TOOLS } from "../src/apps-composio/client.ts";
import { composioFake, fakeKey, type ComposioFake, type Fault } from "./composio-fake.ts";

const as: Opens = { header: async () => ({ "x-consumer-api-key": fakeKey() }), refused: async () => false, ended: () => {} };
async function line(o: Parameters<typeof composioFake>[0] = {}) {
  const co = await composioFake(o);
  co.connected.add("gmail");
  const c = new Client({ LINER_COMPOSIO_URL: co.url });
  c.callMs = 300;
  c.openMs = 300;
  c.againMs = 5;
  return { co, c };
}
const use = (c: Client, o: { looks?: boolean; signal?: AbortSignal } = {}, tool = "GMAIL_FETCH_EMAILS") => c.call(as, TOOLS.use, () => ({ tools: [{ tool_slug: tool, arguments: {} }], sync_response_to_workbench: false }), o);
const ended = async (p: Promise<unknown>) => {
  try {
    await p;
    return "worked";
  } catch (e) {
    assert.ok(e instanceof AppsError, String(e));
    return e.end;
  }
};
const fault = (co: ComposioFake, status: Fault["status"], more: Partial<Fault> = {}) => co.faults.push({ tool: TOOLS.use, status, times: 1, ...more });

test("An answer is read the same as JSON and as a stream of events, with the session it was made in", async () => {
  for (const stream of [false, true]) {
    const { co, c } = await line({ stream, pages: 3 });
    try {
      const got = await use(c);
      assert.equal((got.data as { success_count: number }).success_count, 1);
      await use(c);
      assert.deepEqual(co.calls.map((x) => x.method), ["initialize", "notifications/initialized", "tools/list", "tools/list", "tools/list", "tools/call", "tools/call"], "it is opened once");
      const s = co.calls.at(-1)!.headers;
      assert.ok(s["mcp-session-id"]);
      assert.equal(s["mcp-protocol-version"], "2025-06-18");
      assert.equal(s.accept, "application/json, text/event-stream");
    } finally {
      await co.close();
    }
  }
});

test("A lost session is made anew once and the call goes once more, as nothing ran", async () => {
  const { co, c } = await line();
  try {
    await use(c);
    fault(co, "session");
    assert.equal(await ended(use(c)), "worked");
    assert.equal(co.calls.filter((x) => x.method === "initialize").length, 2);
    assert.equal(co.ran.length, 2);
    fault(co, "session");
    fault(co, "session");
    assert.equal(await ended(use(c)), "refused", "lost again at once, it isn't tried for ever");
  } finally {
    await co.close();
  }
});

test("What a call came to is told apart: a no, no way there, and nobody knowing", async () => {
  const { co, c } = await line();
  try {
    await use(c);
    for (const [status, end] of [[400, "refused"], [403, "refused"], [404, "refused"], [429, "busy"], [500, "lost"], [502, "lost"], [503, "lost"], ["hang", "lost"], ["lost", "lost"], ["cut", "lost"], [401, "signin"]] as const) {
      // Without a session id a 404 is only a no.
      if (status === 404) c["session"]!.id = undefined;
      fault(co, status);
      assert.equal(await ended(use(c)), end, String(status));
      if (status === 404) c.forget();
    }
    await co.close();
    assert.equal(await ended(use(new Client({ LINER_COMPOSIO_URL: co.url }))), "away");
  } finally {
    await co.close().catch(() => {});
  }
});

test("Only a look is tried once more, and one told to wait long isn't", async () => {
  const { co, c } = await line();
  try {
    await use(c);
    const tries = async (o: { looks?: boolean }, f: Partial<Fault> & { status: Fault["status"] }) => {
      co.faults.splice(0);
      co.calls.splice(0);
      fault(co, f.status, { times: 9, ...f });
      await ended(use(c, o));
      return co.of(TOOLS.use).length;
    };
    assert.equal(await tries({}, { status: 500 }), 1);
    assert.equal(await tries({}, { status: 429 }), 1);
    assert.equal(await tries({ looks: true }, { status: 500 }), 2);
    assert.equal(await tries({ looks: true }, { status: 429 }), 2);
    assert.equal(await tries({ looks: true }, { status: 429, after: 60 }), 1);
    assert.equal(await tries({ looks: true }, { status: 403 }), 1);
    co.faults.splice(0);
    fault(co, 429, { after: 120 });
    await assert.rejects(use(c), /Try again in 2 minutes/);
    fault(co, 500);
    assert.equal(await ended(use(c, { looks: true })), "worked", "one that works the second time worked");
  } finally {
    await co.close();
  }
});

test("Three calls go at once for the whole app, the rest wait their turn, and one let go of there never goes", async () => {
  const { co, c } = await line();
  try {
    await use(c);
    co.calls.splice(0);
    fault(co, "hang", { times: 3 });
    const three = [use(c), use(c), use(c)].map(ended);
    const stop = new AbortController();
    const fourth = ended(use(c, { signal: stop.signal }));
    const fifth = ended(use(c));
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(co.of(TOOLS.use).length, 3);
    stop.abort();
    assert.equal(await fourth, "stopped");
    assert.deepEqual(await Promise.all(three), ["lost", "lost", "lost"]);
    assert.equal(await fifth, "worked");
    assert.equal(co.of(TOOLS.use).length, 4);
    // One on its way is let go of as well, and leaves its place.
    fault(co, "hang");
    const late = new AbortController();
    const p = ended(use(c, { signal: late.signal }));
    setTimeout(() => late.abort(), 20);
    assert.equal(await p, "stopped");
    assert.equal(await ended(use(c)), "worked");
  } finally {
    await co.close();
  }
});

test("An answer over 2 MB isn't read to its end, and isn't asked for again", async () => {
  const { co, c } = await line();
  try {
    co.tools.GMAIL_FETCH_EMAILS.run = () => ({ messages: "x".repeat(ANSWER_MAX) });
    c.callMs = 5000;
    await assert.rejects(use(c, { looks: true }), /over 2 MB/);
    assert.equal(co.of(TOOLS.use).length, 1);
  } finally {
    await co.close();
  }
});

test("A server without the tools apps need is no way to them", async () => {
  const { co, c } = await line();
  try {
    co.faults.push({ method: "tools/list", status: 200, body: { jsonrpc: "2.0", id: 2, result: { tools: [{ name: "something_else" }] } }, times: 1 });
    await assert.rejects(use(c), /didn't offer the tools/);
    // Where it is slow to open, nothing of the call itself went.
    co.faults.push({ method: "initialize", status: "hang", times: 1 });
    assert.equal(await ended(use(c)), "away");
    assert.equal(co.of(TOOLS.use).length, 0);
  } finally {
    await co.close();
  }
});
