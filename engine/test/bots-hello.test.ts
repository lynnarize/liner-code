/*
  A bot the person makes wakes by itself (engine/src/bots.ts owed): the press that made it is the yes to its hello, which it says at
  once, or as soon as it can when its tool isn't there or signed in, its model doesn't work or is out of usage, or all bots are paused.
  Once, and never after the person wrote first. One that keeps failing stops by itself after three tries. One brought in from elsewhere waits. Run with `node --test engine/test/bots-hello.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, ProviderInfo } from "../../contracts/src/index.ts";
import { neverSpoke } from "../../contracts/src/index.ts";
import { KEY_VAR } from "../src/providers/types.ts";
import { providers, syncProviders } from "../src/runtime.ts";
import { defaultSettings } from "../src/store.ts";
import { boot, fake, info, tick, until, type Engine } from "./bots-stand-in.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const OPUS = "@claude:claude-opus-5-5";
const SONNET = "@claude:claude-sonnet-5-5";
const face = { shape: "dome", tint: "pink" } as const;

/** An engine that has started, whose Claude Code is faked: `now` is what a look at it finds. */
async function rig(more: Partial<ProviderInfo> = {}) {
  const f = fake((_t, sink) => sink.text("Hello."));
  const now: { more: Partial<ProviderInfo>; looks: number } = { more, looks: 0 };
  providers.claude = { ...providers.claude, detect: async () => (now.looks++, { ...info("claude", ["claude-opus-5-5", "claude-sonnet-5-5"]), ...now.more }) };
  const e = boot();
  await e.api.ready;
  e.bots.start();
  const look = async (next: Partial<ProviderInfo>) => {
    now.more = next;
    await e.call("providers.refresh", {});
  };
  return { f, e, now, look };
}
/** As New bot makes one. */
const make = (e: Engine, o: Record<string, unknown> = {}) => e.call<Bot>("bots.create", { name: "Quill", face, agent: OPUS, limit: "shows", hello: true, ...o });
const idle = (e: Engine, b: Bot) => until(() => !e.runtime.isRunning(b.threadId), "the chat to be free");
const done = (e: Engine) => e.bots.wakes.stop();

test("A bot made while its tool reads as signed out says hello by itself once a look finds it signed in, and says it once", async () => {
  const { f, e, now, look } = await rig({ signedIn: false });
  try {
    const looks = now.looks;
    const bot = await make(e, { job: "Looks after the readme." });
    await tick(60);
    assert.equal(f.texts.length, 0, "a turn there would only fail");
    assert.equal(e.store.bot(bot.id).owesHello, true);
    assert.ok(now.looks > looks, "making it looks at the tool again, as it may have been signed in since");
    await look({ signedIn: true });
    await until(() => f.texts.length === 1, "the hello");
    await idle(e, bot);
    assert.match(f.texts[0].text, /just made/);
    assert.equal(e.store.bot(bot.id).owesHello, undefined);
    await look({ signedIn: false });
    await look({ signedIn: true });
    await tick(60);
    assert.equal(f.texts.length, 1);
  } finally {
    done(e);
    f.restore();
  }
});

test("A bot made just after a sign-in that the last look didn't see says hello with no press and no look of the person's", async () => {
  const { f, e, now } = await rig({ signedIn: false });
  try {
    now.more = { signedIn: true };
    const bot = await make(e);
    await until(() => f.texts.length === 1, "the hello");
    await idle(e, bot);
  } finally {
    done(e);
    f.restore();
  }
});

test("A hello still owed is kept over a restart and said once the tool is found, or a key for it is added", async () => {
  for (const by of ["found", "key"]) {
    const { f, e, now } = await rig({ signedIn: false });
    let next: Engine | undefined;
    try {
      const bot = await make(e);
      await tick(30);
      done(e);
      e.store.flush();
      now.more = by === "found" ? { available: false } : { signedIn: false };
      next = boot(e.home);
      await next.api.ready;
      next.bots.start();
      await tick(60);
      assert.equal(f.texts.length, 0);
      now.more = by === "found" ? {} : { signedIn: false };
      if (by === "found") await next.call("providers.refresh", {});
      else await next.call("keys.set", { provider: "anthropic", key: "test" });
      await until(() => f.texts.length === 1, `the hello, ${by}`);
      await idle(next, bot);
    } finally {
      if (next) done(next);
      f.restore();
    }
  }
});

test("A bot whose model can't run says hello once you give it one that can", async () => {
  const { f, e } = await rig({ signedIn: false });
  try {
    const bot = await make(e);
    await tick(40);
    assert.equal(f.texts.length, 0);
    const other = { ...info("opencode.api-x", ["m-1"]), endpoint: "localhost:9", signedIn: true };
    providers["opencode.api-x"] = { ...providers.claude, id: "opencode.api-x", detect: async () => other };
    await e.call("providers.refresh", {});
    await tick(40);
    assert.equal(f.texts.length, 0, "another tool being there is no reason to speak");
    await e.call("bots.update", { id: bot.id, agent: "@opencode.api-x:m-1" });
    await until(() => f.texts.length === 1, "the hello");
    await idle(e, bot);
    // And one made on the endpoint at once, whatever Claude Code itself says of its sign-in.
    const two = await make(e, { name: "Keel", agent: "@opencode.api-x:m-1", job: "Checks changes." });
    await until(() => f.texts.length === 2, "the second one's hello");
    await idle(e, two);
  } finally {
    delete providers["opencode.api-x"];
    done(e);
    f.restore();
  }
});

test("A bot paused with its hello owed says it as it is turned on", async () => {
  const { f, e, look } = await rig({ signedIn: false });
  try {
    const bot = await make(e);
    await e.call("bots.update", { id: bot.id, paused: true });
    await look({ signedIn: true });
    await tick(60);
    assert.equal(f.texts.length, 0);
    await e.call("bots.update", { id: bot.id, paused: false });
    await until(() => f.texts.length === 1, "the hello");
    await idle(e, bot);
  } finally {
    done(e);
    f.restore();
  }
});

test("A hello that failed isn't said again by a look that changes nothing, and is once its tool is signed in again", async () => {
  const { f, e, look } = await rig({ signedIn: true });
  try {
    f.work = (_t, sink) => sink.error("Not logged in · Please run /login");
    const bot = await make(e);
    await until(() => f.texts.length === 1, "the first try");
    await idle(e, bot);
    await look({ signedIn: true });
    await look({ signedIn: true });
    await tick(60);
    assert.equal(f.texts.length, 1, "it would go round for as long as it fails");
    f.work = (_t, sink) => sink.text("Hello.");
    await look({ signedIn: false });
    await tick(40);
    assert.equal(f.texts.length, 1);
    await look({ signedIn: true });
    await until(() => f.texts.length === 2, "the hello");
    await idle(e, bot);
    assert.equal(neverSpoke(e.store.timeline(bot.threadId)), false);
    assert.equal(e.store.bot(bot.id).owesHello, undefined);
  } finally {
    done(e);
    f.restore();
  }
});

test("A bot you wrote to before it could say hello answers you and never says hello after it", async () => {
  const { f, e, look } = await rig({ signedIn: false });
  try {
    const bot = await make(e);
    await e.runtime.send(bot.threadId, "Look after the tests, please");
    await until(() => f.texts.length === 1, "the answer");
    await idle(e, bot);
    await look({ signedIn: true });
    await tick(60);
    assert.equal(f.texts.length, 1);
    assert.equal(e.store.bot(bot.id).owesHello, undefined);
  } finally {
    done(e);
    f.restore();
  }
});

test("A hello the person stopped stays stopped, whatever changes after it", async () => {
  const { f, e, look } = await rig({ signedIn: true });
  try {
    f.work = (_t, _s, signal) => new Promise((r) => signal.addEventListener("abort", () => r()));
    const bot = await make(e);
    await until(() => f.texts.length === 1, "its turn");
    await e.call("thread.stop", { id: bot.threadId });
    await idle(e, bot);
    f.work = (_t, sink) => sink.text("Hello.");
    await look({ signedIn: false });
    await look({ signedIn: true });
    await tick(60);
    assert.equal(f.texts.length, 1);
    assert.equal(e.store.bot(bot.id).owesHello, undefined);
  } finally {
    done(e);
    f.restore();
  }
});

test("A bot brought in from elsewhere waits for the person, and one that lives on another computer owes nothing here", async () => {
  const { f, e, look } = await rig({ signedIn: true });
  try {
    const came = e.bots.create({ name: "Gull", face, agent: SONNET, job: "Reads the news." }, { quiet: true });
    assert.equal(came.owesHello, undefined);
    f.work = (_t, sink) => sink.error("Not logged in · Please run /login");
    const away = await make(e, { name: "Cove" });
    await until(() => f.texts.length === 1, "its try");
    await idle(e, away);
    e.store.putBot({ ...e.store.bot(away.id), lives: { on: "s1", name: "harbor", state: "gone", at: 1 } as unknown as Bot["lives"] });
    await look({ signedIn: false });
    await look({ signedIn: true });
    await tick(60);
    assert.equal(f.texts.length, 1);
  } finally {
    done(e);
    f.restore();
  }
});

const HOUR = 3_600_000;
const text = (x: { text: string }) => x.text.replace(/\s+/g, " ");
const said = (e: Engine, b: Bot) => e.store.timeline(b.threadId).filter((x) => x.kind === "text").length;

test("A hello that met a usage limit is said by itself once the limit has reset, and once", async () => {
  const { f, e, look } = await rig({ signedIn: true });
  try {
    const until0 = Date.now() + 200;
    f.work = (_t, sink) => sink.limited("You've hit your limit", until0);
    const bot = await make(e);
    await until(() => f.texts.length === 1, "the first try");
    await idle(e, bot);
    f.work = (_t, sink) => sink.text("Hello.");
    e.bots.freeLimits(until0 - 1);
    await look({ signedIn: true });
    await tick(30);
    assert.equal(f.texts.length, 1, "nothing goes before the reset");
    assert.equal(neverSpoke(e.store.timeline(bot.threadId)), true, "a turn that ran out before a word said nothing");
    assert.equal(e.store.bot(bot.id).owesHello, true);
    await until(() => Date.now() > until0, "the reset");
    e.bots.freeLimits(Date.now());
    await until(() => f.texts.length === 2, "the hello");
    await idle(e, bot);
    assert.match(text(f.texts[1]), /just made/);
    assert.equal(e.store.bot(bot.id).owesHello, undefined);
    e.bots.freeLimits(Date.now() + HOUR);
    e.runtime.resumeLimited(Date.now() + HOUR);
    await tick(60);
    assert.deepEqual([f.texts.length, said(e, bot)], [2, 1]);
  } finally {
    done(e);
    f.restore();
  }
});

test("With sessions carrying on at the reset, what comes in a new bot's chat is its hello and never a Continue", async () => {
  const { f, e } = await rig({ signedIn: true });
  try {
    e.store.setSettings({ resumeAtReset: true });
    const until0 = Date.now() + 100;
    f.work = (_t, sink) => sink.limited("You've hit your limit", until0);
    const bot = await make(e);
    await until(() => f.texts.length === 1, "the first try");
    await idle(e, bot);
    f.work = (_t, sink) => sink.text("Hello.");
    await until(() => Date.now() > until0, "the reset");
    e.runtime.resumeLimited(until0 + 120_000);
    await until(() => f.texts.length === 2, "the hello");
    await idle(e, bot);
    e.bots.freeLimits(until0 + 120_000);
    await tick(60);
    assert.deepEqual(f.texts.map((x) => /just made/.test(x.text)), [true, true]);
    assert.ok(!e.store.timeline(bot.threadId).some((x) => x.kind === "notice" && /carries on by itself/.test(x.text)), "nothing there goes on");
  } finally {
    done(e);
    f.restore();
  }
});

test("A hello that met an empty balance waits for another key or model, or for the person's press, and isn't tried again by the hour", async () => {
  for (const by of ["key", "model", "press"]) {
    const { f, e, look } = await rig({ signedIn: true });
    try {
      f.work = (_t, sink) => sink.limited("Insufficient balance");
      const bot = await make(e);
      await until(() => f.texts.length === 1, "the first try");
      await idle(e, bot);
      f.work = (_t, sink) => sink.text("Hello.");
      e.bots.freeLimits(Date.now() + 5 * HOUR);
      await look({ signedIn: true, version: "2" });
      await tick(60);
      assert.equal(f.texts.length, 1, "nothing says that the balance is back");
      if (by === "key") await e.call("keys.set", { provider: "anthropic", key: "another" });
      else if (by === "model") await e.call("bots.update", { id: bot.id, agent: SONNET });
      else await e.call("bots.hello", { id: bot.id });
      await until(() => f.texts.length === 2, `the hello, by ${by}`);
      await idle(e, bot);
      assert.match(text(f.texts[1]), /just made/);
      assert.deepEqual([e.store.bot(bot.id).owesHello, e.store.thread(bot.threadId).status], [undefined, "done"]);
    } finally {
      done(e);
      f.restore();
    }
  }
});

test("A hello that met a limit is said by the bot's backup where it has one, and by no other tool where Settings carries sessions on", async () => {
  for (const backup of [true, false]) {
    const { f, e } = await rig({ signedIn: true });
    const was = providers.codex;
    try {
      providers.codex = { ...providers.claude, id: "codex", detect: async () => ({ ...info("codex", ["gpt-6"]), signedIn: true }) };
      await e.call("providers.refresh", {});
      e.store.setSettings(backup ? { botBackup: "@codex:gpt-6" } : { onLimit: "carry" });
      const out = Date.now() + HOUR;
      f.work = (_t, sink, _s, _c, o) => (o.model === "gpt-6" ? sink.text("Hello.") : sink.limited("You've hit your limit", out));
      const bot = await make(e);
      await until(() => f.texts.length === (backup ? 2 : 1), "its tries");
      await idle(e, bot);
      await tick(80);
      assert.deepEqual(f.texts.map((x) => /just made/.test(x.text)), backup ? [true, true] : [true], "an empty chat has nothing to continue");
      assert.equal(e.store.bot(bot.id).owesHello, backup ? undefined : true);
    } finally {
      providers.codex = was;
      done(e);
      f.restore();
    }
  }
});

test("A key added while the hello was still failing counts: it is said again with it, with no other change", async () => {
  const { f, e } = await rig({ signedIn: true });
  try {
    let fail!: () => void;
    f.work = (_t, sink) => new Promise<void>((r) => (fail = () => (sink.error("401 invalid x-api-key"), r())));
    const bot = await make(e);
    await until(() => f.texts.length === 1, "the first try");
    await e.call("keys.set", { provider: "anthropic", key: "right" });
    f.work = (_t, sink) => sink.text("Hello.");
    fail();
    await until(() => f.texts.length === 2, "the hello");
    await idle(e, bot);
    assert.equal(e.store.bot(bot.id).owesHello, undefined);
  } finally {
    done(e);
    f.restore();
  }
});

test("A hello that keeps failing stops by itself after three tries, over launches and looks, and another key or a press gives it one more each", async () => {
  const { f, e, now } = await rig({ signedIn: true });
  let next: Engine = e;
  try {
    f.work = (_t, sink) => sink.error("The model failed: 500 server error");
    const bot = await make(e);
    await until(() => f.texts.length === 1, "the first try");
    await idle(e, bot);
    for (let i = 0; i < 4; i++) {
      done(next);
      next.store.flush();
      next = boot(e.home);
      await next.api.ready;
      next.bots.start();
      await tick(60);
      await idle(next, bot);
    }
    assert.equal(f.texts.length, 3, "it is tried again at every launch");
    for (const more of [{}, { signedIn: true, version: "1" }, {}, { signedIn: true, version: "2" }]) {
      now.more = more;
      await next.call("providers.refresh", {});
      await tick(30);
    }
    assert.equal(f.texts.length, 3, "a look at the tools that says a little more or less is no change");
    await next.call("bots.hello", { id: bot.id });
    await until(() => f.texts.length === 4, "the person's press");
    await idle(next, bot);
    await next.call("keys.set", { provider: "anthropic", key: "another" });
    await until(() => f.texts.length === 5, "another key");
    await idle(next, bot);
    await tick(60);
    assert.equal(f.texts.length, 5);
    now.more = { signedIn: false };
    next.runtime.keys.clear();
    await next.call("providers.refresh", {});
    f.work = (_t, sink) => sink.text("Hello.");
    now.more = { signedIn: true };
    await next.call("providers.refresh", {});
    await until(() => f.texts.length === 6, "the sign-in");
    await idle(next, bot);
    assert.equal(next.store.bot(bot.id).owesHello, undefined);
  } finally {
    done(next);
    f.restore();
  }
});

test("A bot on an API endpoint whose key was refused says hello with the key you paste after it, with no other press", async () => {
  const { f, e } = await rig({ signedIn: true });
  const was = providers.opencode;
  try {
    providers.opencode = { ...providers.claude, id: "opencode", detect: async () => info("opencode", []) };
    f.work = (_t, sink, _s, _c, o) => (o.env[KEY_VAR] === "good" ? sink.text("Hello.") : sink.error("The API key you provided is invalid.", { status: 401 }));
    e.runtime.keys.set("endpoint.api-fw", "bad");
    await e.call("settings.save", { endpoints: [{ id: "api-fw", label: "Fireworks", url: "https://api.fireworks.ai/inference", protocol: "anthropic", models: ["m-1"] }] });
    await e.call("providers.refresh", {});
    const bot = await make(e, { agent: "@opencode.api-fw:m-1" });
    await until(() => f.texts.length === 1, "the first try");
    await idle(e, bot);
    await tick(80);
    assert.deepEqual([f.texts.length, e.store.thread(bot.threadId).problem?.kind], [1, "auth"]);
    await e.call("keys.set", { provider: "endpoint.api-fw", key: "good" });
    await until(() => f.texts.length === 2, "the hello");
    await idle(e, bot);
    await tick(80);
    assert.deepEqual([f.texts.length, f.opened.at(-1)!.env[KEY_VAR], said(e, bot), e.store.bot(bot.id).owesHello], [2, "good", 1, undefined]);
  } finally {
    providers.opencode = was;
    syncProviders(defaultSettings);
    done(e);
    f.restore();
  }
});
