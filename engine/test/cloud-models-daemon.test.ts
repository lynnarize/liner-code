/*
  What a cloud computer's sessions run on (engine/src/headless/daemon.ts, go.ts, relay.ts): a key its service turned away is noted from the
  answers that pass, is never what a session starts on while something else works, and a new key clears it; the model picked on the Mac is the
  one a session starts on, or goes on with; Claude Code and Codex are there once the person signed in to them on that computer, with none of the
  relay's tokens, and only when picked. Against a fake Mac door and a fake API here; Claude Code, Codex and OpenCode are stand-ins, and
  nothing reads this computer's own sign-ins. Run with `node --test engine/test/cloud-models-daemon.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ComputerConfig } from "../../contracts/src/computers.ts";
import type { Item } from "../../contracts/src/index.ts";
import { main } from "../src/headless/cli.ts";
import { keepRefusals, relayed } from "../src/headless/go.ts";
import { GO_PATH, KeyRelay, refuses, REFUSED_MS } from "../src/headless/relay.ts";
import { providers } from "../src/runtime.ts";
import { api, calls, errorOf, factsOf, GO_EXPIRED, sent, signIn, signInStandIns, temp, tool, world } from "./cloud-models-rig.ts";
import { until } from "./headless-fake-door.ts";

test("A key counts as turned away only when its service says so of the key: not for a model, a region, a limit or money", () => {
  const said = (type: string, message: string) => JSON.stringify({ type: "error", error: { type, message } });
  assert.equal(refuses(401, GO_EXPIRED), true);
  assert.equal(refuses(401, JSON.stringify({ error: { message: "Incorrect API key provided.", type: "invalid_request_error", code: "invalid_api_key" } })), true);
  assert.equal(refuses(401, ""), true, "a 401 that says nothing is about the key");
  assert.equal(refuses(403, JSON.stringify({ error: "The API key you provided is invalid." })), true);
  // OpenCode's own service answers 401 for these as well.
  assert.equal(refuses(401, said("ModelError", "Model beam-contributor is not supported")), false);
  assert.equal(refuses(401, said("CreditsError", "Insufficient balance.")), false);
  assert.equal(refuses(401, said("MonthlyLimitError", "You reached your monthly limit.")), false);
  assert.equal(refuses(403, said("permission_error", "Your API key does not have permission to use the specified resource.")), false);
  assert.equal(refuses(403, JSON.stringify({ error: { message: "This model isn't available in your region." } })), false);
  assert.equal(refuses(403, "Forbidden"), false);
  assert.equal(refuses(403, JSON.stringify({ error: { code: "UNAUTHORIZED", message: "The API key you provided is invalid." } })), true);
  // A good key that may not do this: the kind of refusal doesn't say that the key is bad.
  for (const error of [{ code: "unauthorized", message: "Your team doesn't have access to the model big-1." }, { type: "authorization_error", message: "This model needs a verified organization." }, { code: "model_not_authorized", message: "Not enabled for this project." }, { code: "unauthorized" }, { message: "This API key is not valid for that model." }]) assert.equal(refuses(403, JSON.stringify({ error })), false, JSON.stringify(error));
  assert.equal(refuses(401, JSON.stringify({ error: { type: "authorization_error", message: "This model needs a verified organization." } })), false);
  assert.equal(refuses(403, JSON.stringify({ error: { type: "authentication_error", message: "invalid x-api-key" } })), true);
  for (const status of [200, 400, 402, 404, 429, 500]) assert.equal(refuses(status, GO_EXPIRED), false, String(status));
});

test("The relay notes a refusal from a model's call alone, hands the answer on whole, and forgets it with a good answer, another key or a day", async () => {
  const up = await api();
  const relay = await new KeyRelay().start();
  const heard: boolean[] = [];
  const file = join(temp("refusals"), "refused.json");
  keepRefusals(relay, file, () => void heard.push(relay.refused("e1")));
  const call = (at: { url: string; token: string }, path: string, method = "POST") => fetch(`${at.url}${path}`, { method, headers: { authorization: `Bearer ${at.token}` }, ...(method === "POST" ? { body: "{}" } : {}) });
  try {
    up.bad.set("sk-old-key-1234", { status: 401, body: GO_EXPIRED });
    let e = relay.set("e1", up.url, "sk-old-key-1234");
    // A list, or a wrong path, says nothing of the key.
    await (await call(e, "/models", "GET")).text();
    await (await call(e, "/chat/completion")).text();
    assert.equal(relay.refused("e1"), false);
    const r = await call(e, "/chat/completions");
    assert.equal(r.status, 401);
    assert.equal(await r.text(), GO_EXPIRED, "the tool is told what the service said");
    assert.equal(relay.refused("e1"), true);
    assert.equal(relay.refused("e1", Date.now() + REFUSED_MS), false, "a key put right at its service gets another try");
    // Kept across a restart without the key.
    assert.ok(!readFileSync(file, "utf8").includes("sk-old"));
    const next = await new KeyRelay().start();
    keepRefusals(next, file);
    next.set("e1", up.url, "sk-old-key-1234");
    assert.equal(next.refused("e1"), true);
    next.close();
    // Another key isn't refused; the same one is again, until the service takes it.
    e = relay.set("e1", up.url, "sk-new-key-1234");
    assert.equal(relay.refused("e1"), false);
    e = relay.set("e1", up.url, "sk-old-key-1234");
    assert.equal(relay.refused("e1"), true);
    up.bad.clear();
    await (await call(e, "/chat/completions")).text();
    assert.equal(relay.refused("e1"), false);
    assert.deepEqual(heard, [true, false], "told once as it was turned away, and once as it was taken");
  } finally {
    relay.close();
    up.close();
  }
});

test("The same key and address given again keep the token a running turn holds, however the address is written", async () => {
  const relay = await new KeyRelay().start();
  try {
    for (const [name, url, again, protocol] of [["a", "https://api.example.invalid/v1", "https://api.example.invalid/v1/", "chat"], ["b", "https://api.example.invalid/v1/", " https://api.example.invalid/v1 ", "responses"], ["c", "https://api.example.invalid/anthropic/", "https://api.example.invalid/anthropic/", "anthropic"]] as const) {
      const held = new Map<string, string>();
      const give = (at: string, key = "real-key-123456") => (relayed({ endpoints: [{ id: name, label: name, url: at, protocol, models: ["m"] }], keys: new Map([[`endpoint.${name}`, key]]), relay, held, go: false }), held.get(`endpoint.${name}`));
      const token = give(url);
      assert.equal(give(url), token, url);
      assert.equal(give(again), token, again);
      assert.notEqual(give(url, "another-key-123"), token, "another key is another token");
    }
  } finally {
    relay.close();
  }
});

test("What a computer can run is in its facts: Go's models and each endpoint's, by the names a session's agent has", async () => {
  const w = await world("tools");
  try {
    await until(() => Boolean(tool(w, "opencode-go")?.models.length), 8000, "Go's models in the facts");
    assert.deepEqual(factsOf(w)!.tools, [
      { id: "opencode-go", kind: "go", label: "OpenCode Go", models: [{ ref: "opencode:opencode-go/beam-contributor", label: "beam-contributor" }, { ref: "opencode:opencode-go/kimi-k3", label: "kimi-k3" }] },
      { id: "fw", kind: "endpoint", label: "Fireworks", models: [{ ref: "opencode.fw:accounts/fireworks/models/glm-5p4", label: tool(w, "fw")!.models[0].label }, { ref: "opencode.fw:tide-2", label: "tide-2" }] },
    ]);
    assert.ok(!JSON.stringify(w.door.pushes).includes("real-key"), "no key in what it says");
  } finally {
    await w.down();
  }
});

test("A Go key that was turned away is said to the Mac at once and stops being what a session starts on while an endpoint works, also after a restart; a new key clears it", async () => {
  let w = await world("refused");
  try {
    await until(() => Boolean(tool(w, "opencode-go")?.models.length), 8000, "Go's models");
    await sent(w, { kind: "start", threadId: "th_one", text: "Fix it" });
    assert.match(w.d.store.thread("th_one").agent, /^@opencode:opencode-go\//, "Go first, while nothing is said against it");
    w.up.bad.set("go-real-key-1234", { status: 401, body: GO_EXPIRED });
    const from = Date.now();
    await calls(w, GO_PATH);
    await until(() => tool(w, "opencode-go")?.why === "refused", 5000, "the refusal at the Mac");
    assert.ok(Date.now() - from < 5000, "not at the next minute");
    await sent(w, { kind: "start", threadId: "th_two", text: "Fix it" });
    assert.equal(w.d.store.thread("th_two").agent, "@opencode.fw:accounts/fireworks/models/glm-5p4");
    // A restart (an update, say) doesn't begin with a session that fails on it again.
    await w.down(true);
    w = await world("refused", {}, { root: w.root, up: w.up });
    await until(() => tool(w, "opencode-go")?.why === "refused", 5000, "the refusal at the Mac");
    await sent(w, { kind: "start", threadId: "th_again", text: "Fix it" });
    assert.equal(w.d.store.thread("th_again").agent, "@opencode.fw:accounts/fireworks/models/glm-5p4");
    w.door.config = { ...w.door.config, keys: { ...w.door.config.keys, "opencode-go": "go-another-key-12" } };
    w.door.inbox.push({ id: "c_cfg", kind: "config" });
    await until(() => Boolean(tool(w, "opencode-go")) && tool(w, "opencode-go")!.why === undefined, 8000, "the new key");
    await sent(w, { kind: "start", threadId: "th_three", text: "Fix it" });
    assert.match(w.d.store.thread("th_three").agent, /^@opencode:opencode-go\//);
  } finally {
    await w.down();
  }
});

test("With every key turned away a session still starts, on the one there is, so a key put right at its service works again", async () => {
  const w = await world("only", { endpoints: [], keys: { "opencode-go": "go-real-key-1234" } });
  try {
    await until(() => Boolean(tool(w, "opencode-go")?.models.length), 8000, "Go's models");
    w.up.bad.set("go-real-key-1234", { status: 401, body: GO_EXPIRED });
    await calls(w, GO_PATH);
    await sent(w, { kind: "start", threadId: "th_one", text: "Fix it" });
    assert.match(w.d.store.thread("th_one").agent, /^@opencode:opencode-go\//);
  } finally {
    await w.down();
  }
});

test("The Go model picked for a session is what Go starts with there from then on, not whichever comes first by the alphabet", async () => {
  const w = await world("picked");
  try {
    await until(() => Boolean(tool(w, "opencode-go")?.models.length), 8000, "Go's models");
    await sent(w, { kind: "start", threadId: "th_one", text: "Fix it", agent: "opencode:opencode-go/kimi-k3" });
    assert.equal(w.d.store.thread("th_one").agent, "@opencode:opencode-go/kimi-k3");
    await until(() => tool(w, "opencode-go")?.models[0].ref === "opencode:opencode-go/kimi-k3", 5000, "it to be first");
    await sent(w, { kind: "start", threadId: "th_two", text: "And this" });
    assert.equal(w.d.store.thread("th_two").agent, "@opencode:opencode-go/kimi-k3");
  } finally {
    await w.down();
  }
});

test("An endpoint at the Mac's own address is that computer's there: picked it runs, and nothing turns to it by itself, not even with nothing else", async () => {
  const w = await world("localhost", { opencodeGo: false, keys: { "endpoint.fw": "fw-real-key-1234" } });
  try {
    const lm = { id: "lm", label: "LM Studio", url: w.up.url, protocol: "chat" as const, models: ["qwen"] };
    const now = async (endpoints: typeof w.door.config.endpoints) => {
      w.door.config = { ...w.door.config, endpoints };
      await sent(w, { id: "", kind: "config" });
    };
    await now([lm, w.door.config.endpoints[0]]);
    await until(() => tool(w, "lm")?.doubt === true && !tool(w, "fw")?.doubt, 5000, "both in the facts");
    await sent(w, { kind: "start", threadId: "th_none", text: "Go" });
    assert.match(w.d.store.thread("th_none").agent, /^@opencode\.fw:/);
    await sent(w, { kind: "start", threadId: "th_lm", text: "Go", agent: "opencode.lm:qwen" });
    assert.equal(w.d.store.thread("th_lm").agent, "@opencode.lm:qwen");
    assert.ok(!/didn't start here/.test(errorOf(w, "th_lm")));
    await now([lm]);
    await sent(w, { kind: "start", threadId: "th_alone", text: "Go" });
    assert.match(errorOf(w, "th_alone"), /nothing to run it on yet/);
  } finally {
    await w.down();
  }
});

test("An endpoint the Mac took away, or a model it doesn't list, is refused by name: the session never starts on another model", async () => {
  const w = await world("gone");
  try {
    await until(() => Boolean(tool(w, "opencode-go")?.models.length), 8000, "Go's models");
    await sent(w, { kind: "start", threadId: "th_gone", text: "Go", agent: "opencode.other:big" });
    assert.match(errorOf(w, "th_gone"), /doesn't let this computer use that API endpoint/);
    await sent(w, { kind: "start", threadId: "th_model", text: "Go", agent: "opencode.fw:tide-3" });
    assert.match(errorOf(w, "th_model"), /Fireworks has no model "tide-3"/);
    for (const id of ["th_gone", "th_model"]) assert.ok(!w.d.store.timeline(id).some((x) => x.kind === "user"), "nothing was sent");
    assert.equal(w.d.store.thread("th_gone").agent, "@opencode.other:big", "it says what was asked for");
  } finally {
    await w.down();
  }
});

test("Claude Code and Codex are listed where they are installed, offered in seconds once signed in there, started by neither look, and never what a session starts on while an endpoint works", async (t) => {
  const { opened } = signInStandIns(t);
  const w = await world("signin", { opencodeGo: false, keys: { "endpoint.fw": "fw-real-key-1234" } }, { install: ["claude", "hermes"] });
  try {
    await until(() => tool(w, "claude")?.why === "signed-out", 8000, "Claude Code, signed out");
    assert.deepEqual(tool(w, "claude")!.models, []);
    assert.equal(tool(w, "codex"), undefined, "Codex isn't installed there");
    assert.ok(!Object.hasOwn(providers, "claude"), "it isn't one of the engine's tools yet");
    assert.deepEqual(readdirSync(join(w.root, "marks")), [], "and nothing was started to find out");
    await sent(w, { kind: "start", threadId: "th_out", text: "Go", agent: "claude:claude-opus-5-6" });
    assert.match(errorOf(w, "th_out"), process.platform === "linux" ? /Claude Code isn't signed in on this computer/ : /can't tell whether Claude Code is signed in/);

    const file = signIn(w.root, "claude");
    if (process.platform !== "linux") assert.ok(existsSync(file));
    await until(() => tool(w, "claude")?.why === undefined && tool(w, "claude")!.models.length === 2, 5000, "Claude Code, signed in");
    assert.deepEqual(tool(w, "claude")!.models.map((m) => m.ref), ["claude:claude-opus-5-6", "claude:claude-sonnet-5-5"], "its own default first");
    assert.ok(!Object.hasOwn(providers, "hermes"), "no other tool on PATH is looked at");
    await sent(w, { kind: "start", threadId: "th_none", text: "Go" });
    assert.equal(w.d.store.thread("th_none").agent, "@opencode.fw:accounts/fireworks/models/glm-5p4", "nobody's plan is spent unasked");
    await sent(w, { kind: "start", threadId: "th_claude", text: "Go", agent: "claude:claude-opus-5-6" });
    await until(() => opened.length === 1 && w.d.store.thread("th_claude").status === "done", 8000, "its turn");
    assert.equal(w.d.store.thread("th_claude").agent, "@claude:claude-opus-5-6");
    assert.equal(w.d.store.thread("th_claude").access, "edits", "at the level the Mac set");
    await sent(w, { kind: "start", threadId: "th_unlisted", text: "Go", agent: "claude:claude-opus-9" });
    assert.match(errorOf(w, "th_unlisted"), /Claude Code has no model "claude-opus-9"/);

    // The computer's own status says both, for whoever is at it.
    w.up.bad.set("fw-real-key-1234", { status: 401, body: "" });
    await calls(w, "fw");
    const lines: string[] = [];
    assert.equal(await main(["status"], { env: w.env, cwd: w.root, self: join(w.root, "liner"), out: (l) => void lines.push(l), err: () => {} }), 0);
    assert.ok(lines.some((l) => /Claude Code: signed in, for a run that asks for it/.test(l)), lines.join("\n"));
    assert.ok(lines.some((l) => /Fireworks \(fw\): its service turned its key away/.test(l)));

    rmSync(file);
    await until(() => tool(w, "claude")?.why === "signed-out", 5000, "signed out again");
    assert.ok(!Object.hasOwn(providers, "claude"));
  } finally {
    await w.down();
  }
});

test("When Claude Code is all a computer has, or all that works there, a session with nothing picked runs on it", async (t) => {
  signInStandIns(t);
  for (const [name, config] of [["all", { endpoints: [], keys: {}, opencodeGo: false }], ["all-works", { opencodeGo: false, keys: { "endpoint.fw": "fw-real-key-1234" } }]] as const) {
    const w = await world(name, config as Partial<ComputerConfig>, { install: ["claude"] });
    try {
      signIn(w.root, "claude");
      await until(() => Boolean(tool(w, "claude")?.models.length), 8000, "Claude Code, signed in");
      if (name === "all-works") {
        w.up.bad.set("fw-real-key-1234", { status: 401, body: "" });
        await calls(w, "fw");
        await until(() => tool(w, "fw")?.why === "refused", 5000, "the refusal");
      }
      await sent(w, { kind: "start", threadId: "th_one", text: "Go" });
      assert.equal(w.d.store.thread("th_one").agent, "@claude:claude-opus-5-6");
    } finally {
      await w.down();
    }
  }
});

test("Claude Code and Codex get nothing of the relay's: no token, no setting of OpenCode's, no key a shell had, and their own folders", async (t) => {
  const { opened } = signInStandIns(t);
  const w = await world("env", {}, { install: ["claude", "codex"], env: { ANTHROPIC_API_KEY: "sk-ant-from-a-shell", XDG_CACHE_HOME: "/their/cache" } });
  try {
    for (const id of ["claude", "codex"] as const) signIn(w.root, id);
    await until(() => Boolean(tool(w, "claude")?.models.length && tool(w, "codex")?.models.length && tool(w, "opencode-go")?.models.length), 8000, "both signed in");
    assert.match(w.env.OPENCODE_CONFIG_CONTENT ?? "", /apiKey/, "Go's token is in OpenCode's setting");
    await sent(w, { kind: "start", threadId: "th_c", text: "Go", agent: "claude:claude-opus-5-6" });
    await sent(w, { kind: "start", threadId: "th_x", text: "Go", agent: "codex:gpt-6" });
    await until(() => opened.length === 2, 8000, "both to open");
    for (const { id, o } of opened) {
      const env = o.env!;
      const all = JSON.stringify(env);
      for (const token of [...w.d.relay.tokens, "fw-real-key-1234", "go-real-key-1234"]) assert.ok(!all.includes(token), `${id} holds no token or key`);
      assert.equal(env.OPENCODE_CONFIG_CONTENT, undefined);
      assert.equal(env.XDG_DATA_HOME, undefined);
      assert.equal(env.XDG_CACHE_HOME, "/their/cache", "as it was before OpenCode's folders went in");
    }
    assert.equal(opened.find((x) => x.id === "claude")!.o.env!.ANTHROPIC_API_KEY, undefined, "it bills to its own sign-in there");
    assert.equal(w.d.runtime.envFor("opencode").XDG_DATA_HOME, w.env.XDG_DATA_HOME, "OpenCode keeps its own");
  } finally {
    await w.down();
  }
});

test("A message with another model moves its session: a turn at work is stopped, the next tool is told the conversation, and one that can't run is said while the message isn't sent", async (t) => {
  const { opened, turns } = signInStandIns(t);
  const w = await world("switch", {}, { install: ["claude", "codex"] });
  try {
    for (const id of ["claude", "codex"] as const) signIn(w.root, id);
    await until(() => Boolean(tool(w, "claude")?.models.length && tool(w, "codex")?.models.length), 8000, "both signed in");
    await sent(w, { kind: "start", threadId: "th_s", text: "Hold on, paint the shed", agent: "claude:claude-opus-5-6" });
    await until(() => turns.length === 1, 8000, "the first turn");
    assert.equal(w.d.store.thread("th_s").status, "running");
    await sent(w, { kind: "send", threadId: "th_s", text: "Now the fence", agent: "codex:gpt-6" });
    await until(() => turns.length === 2 && w.d.store.thread("th_s").status === "done", 15_000, "the turn on the other tool");
    assert.equal(turns[0].stopped, true);
    assert.equal(turns[1].id, "codex");
    assert.match(turns[1].text, /Now the fence/);
    assert.match(turns[1].text, /paint the shed/, "told what was said before");
    assert.equal(w.d.store.thread("th_s").agent, "@codex:gpt-6");
    await until(() => w.door.pushes.some((p) => p.threads?.some((x) => x.id === "th_s" && x.agent === "@codex:gpt-6")), 5000, "the Mac to hear");
    // One it can't run: the session stays as it is, says why, and keeps the words.
    const before = opened.length;
    await sent(w, { kind: "send", threadId: "th_s", text: "And the gate", agent: "codex:gpt-7" });
    const said = w.d.store.timeline("th_s").findLast((x): x is Extract<Item, { kind: "notice" }> => x.kind === "notice")!.text;
    assert.match(said, /wasn't sent.*Codex has no model "gpt-7"/s);
    assert.match(said, /And the gate/);
    assert.equal(w.d.store.thread("th_s").agent, "@codex:gpt-6");
    assert.equal(opened.length, before);
    assert.ok(!w.d.store.timeline("th_s").some((x) => x.kind === "user" && x.text === "And the gate"));
  } finally {
    await w.down();
  }
});

test("A level the Mac names is the session's from its first message or its next one on, and what each model takes is in the facts", async (t) => {
  const { turns } = signInStandIns(t);
  const { claude } = await import("../src/providers/claude.ts");
  const listed = await claude.models!({}, "", undefined as never);
  claude.detect = async () => ({ id: "claude", label: "claude", available: true, adapter: true, login: "", signedIn: true, models: listed.map((m) => ({ ...m, efforts: [{ id: "low", label: "Low", description: "Quick" }, { id: "high", label: "High" }], defaultEffort: "high" })), modelsFrom: "builtin", supports: { approvals: true, resume: true, effort: true, plan: false } });
  claude.models = undefined;
  const w = await world("effort", {}, { install: ["claude"] });
  try {
    signIn(w.root, "claude");
    await until(() => Boolean(tool(w, "claude")?.models.length), 8000, "signed in");
    assert.deepEqual(tool(w, "claude")!.models[0].efforts, [{ id: "low", label: "Low" }, { id: "high", label: "High" }]);
    assert.equal(tool(w, "claude")!.models[0].defaultEffort, "high");
    await sent(w, { kind: "start", threadId: "th_e", text: "Paint the shed", agent: "claude:claude-opus-5-6", effort: "low" });
    await until(() => turns.length === 1 && w.d.store.thread("th_e").status === "done", 8000, "the first turn");
    assert.equal(w.d.store.thread("th_e").effort, "low");
    await sent(w, { kind: "send", threadId: "th_e", text: "Now the fence", effort: "high" });
    await until(() => turns.length === 2, 8000, "the second turn");
    assert.equal(w.d.store.thread("th_e").effort, "high");
    // No word of one leaves it, and one that is no level is as none.
    await sent(w, { kind: "send", threadId: "th_e", text: "And the gate" });
    await sent(w, { kind: "send", threadId: "th_e", text: "And the roof", effort: "a b; c" });
    assert.equal(w.d.store.thread("th_e").effort, "high");
  } finally {
    await w.down();
  }
});
