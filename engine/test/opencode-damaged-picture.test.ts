/*
  A picture OpenCode can't read, attached to a message: OpenCode refuses the whole message over it (2.6.7 answers a 400 that names the file by
  its address), so it goes again without that picture. Run with `node --test engine/test/opencode-damaged-picture.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { OpenCodeDaemon, OpenCodeServerSession } from "../src/providers/opencode-server.ts";
import { baseOpts, mockOpenCode, recorder, settled, until } from "./opencode-v2-mock.ts";

type Sent = { text: string; files?: { uri: string }[]; delivery?: string };
/** An OpenCode that can't read a picture with "bad" in its name, and what was sent to it. */
async function setup() {
  const mock = await mockOpenCode();
  const daemon = await OpenCodeDaemon.connect(mock.url, mock.password);
  const dir = mkdtempSync(join(tmpdir(), "lc-oc-picture-"));
  const s = new OpenCodeServerSession(baseOpts(dir), async () => daemon);
  s.reconcileMs = 0;
  const refuse = (body: unknown, res: Parameters<NonNullable<typeof mock.hooks.prompt>>[2]) => {
    const bad = (body as Sent).files?.find((f) => f.uri.includes("bad"));
    if (bad) mock.json(res, 400, { _tag: "InvalidRequestError", message: `Image could not be decoded: ${bad.uri}`, field: "files" });
    return Boolean(bad);
  };
  mock.hooks.prompt = (_sid, body, res) => refuse(body, res);
  mock.hooks.steer = (_sid, body, res) => refuse(body, res);
  const sent = () => mock.requests.filter((r) => r.method === "POST" && r.path.endsWith("/prompt")).map((r) => r.body as Sent);
  const done = async () => (s.close(), daemon.shutdown(), await mock.close());
  return { mock, s, dir, sent, done };
}
const uris = (x: Sent | undefined) => (x?.files ?? []).map((f) => f.uri);

test("A damaged picture is left out and the message goes on with the others, and the agent and you are told which", async () => {
  const { s, dir, sent, done } = await setup();
  try {
    const at = (name: string) => join(dir, name);
    const { sink, notices } = recorder();
    assert.equal(await settled(s.turn("What is in these?", sink, new AbortController().signal, [at("good.png"), at("bad one.png"), at("bad two.png")])), "ok");
    const last = sent().at(-1)!;
    assert.equal(sent().length, 3);
    assert.deepEqual(uris(last), [pathToFileURL(at("good.png")).href]);
    assert.ok(last.text.startsWith("What is in these?"));
    for (const name of ["bad one.png", "bad two.png"]) assert.ok(last.text.includes(at(name)), name);
    assert.deepEqual(notices, ["OpenCode couldn't read bad one.png, so your message went without it.", "OpenCode couldn't read bad two.png, so your message went without it."]);
  } finally {
    await done();
  }
});

test("A message sent into a running turn goes without its damaged picture too", async () => {
  const { mock, s, dir, sent, done } = await setup();
  try {
    mock.hooks.prompt = (_sid, _body, res) => (mock.json(res, 200, { data: { id: "msg_a" } }), true);
    const stop = new AbortController();
    const turn = s.turn("Go", recorder().sink, stop.signal);
    await until(() => sent().length === 1, "the turn began");
    assert.equal(await s.steer("And this?", [join(dir, "bad.png")]), true);
    const last = sent().at(-1)!;
    assert.deepEqual([sent().length, last.delivery, uris(last)], [3, "steer", []]);
    assert.ok(last.text.startsWith("And this?\n\n"));
    stop.abort();
    await settled(turn, 50);
  } finally {
    await done();
  }
});

test("Another refusal still fails the turn with OpenCode's words, and nothing goes again once Stop is pressed", async () => {
  const { mock, s, dir, sent, done } = await setup();
  try {
    mock.hooks.prompt = (_sid, _body, res) => (mock.json(res, 400, { _tag: "InvalidRequestError", message: "Unknown agent", field: "agent" }), true);
    assert.equal(await settled(s.turn("Go", recorder().sink, new AbortController().signal, [join(dir, "good.png")])), "rejected: Unknown agent");
    assert.equal(sent().length, 1);
    const stop = new AbortController();
    mock.hooks.prompt = (_sid, body, res) => {
      stop.abort();
      mock.json(res, 400, { message: `Image could not be decoded: ${uris(body as Sent)[0]}`, field: "files" });
      return true;
    };
    await settled(s.turn("Again", recorder().sink, stop.signal, [join(dir, "bad.png")]), 300);
    assert.equal(sent().length, 2);
  } finally {
    await done();
  }
});
