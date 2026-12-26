/*
  Fireworks, whose model ids are long ("accounts/fireworks/models/glm-5p3"): it runs through Claude Code by Anthropic's Messages,
  its models are named and marked as people know them while the id is what is sent, its list keeps what can chat, and a bot thinks
  with one, starts work on one and moves off one as it does with any endpoint. Run with `node --test engine/test/fireworks.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { Bot, Endpoint, ProviderId, ProviderInfo } from "../../contracts/src/index.ts";
import { checkPick, endpointKey, hostedNames, limitKey, outWords, picturesGuess, pickWords, planWord, plainId, runsBots, splitModel, toolWord } from "../../contracts/src/index.ts";
import { readable, shownName } from "../../ui/src/app/modelName.ts";
import { claude, sdk } from "../src/providers/claude.ts";
import { ResumeFailed, type OpenOptions } from "../src/providers/types.ts";
import { endpointModels, endpointProvider } from "../src/providers/endpoint.ts";
import { providers, syncProviders } from "../src/runtime.ts";
import { opts, recorder, standIn, until as soon } from "./claude-sdk-stand-in.ts";
import { addProject, boot, face, fake, repo, until } from "./bots-stand-in.ts";

const GLM = "accounts/fireworks/models/glm-5p3";
const KIMI = "accounts/fireworks/models/kimi-k3";
const FLASH = "accounts/fireworks/models/deepseek-v4p1-flash-1017";
const FAST = "accounts/fireworks/routers/kimi-fast-latest";
const ID = "claude.api-fireworks" as ProviderId;
const FW: Endpoint = { id: "api-fireworks", label: "Fireworks", url: "https://api.fireworks.ai/inference", protocol: "anthropic", models: [GLM, KIMI, FLASH] };

type App = {
  SERVICES: { id: string; label: string; protocol: string; url: string; keys?: string }[];
  markOf(ref: string): string;
  toolMarkOn(ref: string): string;
  sourceMarkOf(name: string): string;
  modelLabel(ref: string, providers: ProviderInfo[]): string;
};
/** The app's own list of services and names, bundled as Vite would, since they import by the app's aliases. */
const app = async (): Promise<App> => {
  const at = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
  const out = await build({ stdin: { contents: 'export { SERVICES } from "./services"; export { markOf, toolMarkOn, sourceMarkOf, modelLabel } from "./model";', resolveDir: at, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent", alias: { "@contracts": fileURLToPath(new URL("../../contracts/src/index.ts", import.meta.url)) } });
  return (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)) as App;
};

test("A hosted model's long id reads as the model people know, with its version's p as a point, wherever only the id is known", () => {
  for (const [id, name] of [[GLM, "GLM 5.3"], [KIMI, "Kimi K3"], [FLASH, "DeepSeek V4.1 Flash 1017"], [FAST, "Kimi Fast Latest"], ["accounts/fireworks/models/gpt-oss-120b", "GPT OSS 120B"], ["accounts/fireworks/models/qwen3p7-plus", "Qwen3.7 Plus"], ["accounts/my-team/models/minimax-m2p7", "MiniMax M2.7"], ["accounts/fireworks/models/qwen3-235b-a22b", "Qwen3 235B A22B"]]) assert.deepEqual([readable(id), shownName(id)], [name, name], id);
  assert.equal(plainId(GLM), "glm-5.3");
  for (const id of ["deepseek/deepseek-v4.1-flash", "glm-5p3", "accounts/fireworks/deployments/abc", "accounts/fireworks/models/glm-5p3#accounts/me/deployments/x"]) assert.equal(plainId(id), id, "any other id is left alone");
});

test("Two of one endpoint's models never share a name, and an id of another form keeps its own", () => {
  const ids = [KIMI, "accounts/fireworks/routers/kimi-k3", "accounts/my-team/models/kimi-k3", "accounts/my-team/routers/kimi-k3", "deepseek-chat", "z-ai/glm-5.3"];
  assert.deepEqual(hostedNames(ids), ["Kimi K3", "Kimi K3 (router)", "Kimi K3 (my-team)", "Kimi K3 (my-team router)", "deepseek-chat", "z-ai/glm-5.3"]);
});

test("Whether a hosted model takes pictures is guessed from its real version, so GLM 5.1 is sent words and Kimi K2.6 the picture", () => {
  assert.equal(picturesGuess("anthropic", "accounts/fireworks/models/glm-5p1"), false, "text only, as glm-5.1 is");
  assert.equal(picturesGuess("anthropic", "accounts/fireworks/models/kimi-k2p6"), true, "sees, as kimi-k2.6 does");
  assert.equal(picturesGuess("chat", "accounts/fireworks/models/kimi-k2p6"), true);
});

test("Fireworks is added through Claude Code at its Messages address, and one added before through Chat Completions still runs as it was saved", async () => {
  const { SERVICES } = await app();
  assert.deepEqual(SERVICES.filter((s) => s.id === "fireworks").map((s) => [s.label, s.protocol, s.url, s.keys]), [["Fireworks", "anthropic", "https://api.fireworks.ai/inference", "https://app.fireworks.ai/settings/users/api-keys"]]);
  const f = fake();
  try {
    const e = boot();
    const old: Endpoint = { ...FW, url: "https://api.fireworks.ai/inference/v1", protocol: "chat" };
    syncProviders({ ...e.store.settings, endpoints: [old] }, new Map());
    assert.ok(providers["opencode.api-fireworks" as ProviderId]);
    assert.equal(providers[ID], undefined);
  } finally {
    f.restore();
  }
});

test("A hosted model has its maker's mark, one whose maker isn't known the service's, and its name even once the endpoint is gone", async () => {
  const a = await app();
  assert.deepEqual([GLM, KIMI, FLASH, FAST, "accounts/fireworks/models/gpt-oss-120b"].map((m) => a.markOf(`${ID}:${m}`)), ["glm", "kimi", "deepseek", "kimi", "openai"]);
  assert.equal(a.markOf(`${ID}:accounts/openai-friends/models/glm-5p3`), "glm", "the account it is under didn't make it");
  assert.equal(a.markOf(`${ID}:accounts/fireworks/models/firesearch-v2`), "fireworks");
  assert.equal(a.toolMarkOn(`${ID}:${GLM}`), "glm");
  assert.equal(a.sourceMarkOf("fireworks"), "fireworks");
  assert.equal(a.modelLabel(`${ID}:${GLM}`, []), "GLM 5.3");
  const css = readFileSync(new URL("../../ui/src/app/app.css", import.meta.url), "utf8");
  assert.deepEqual([...css.matchAll(/--lc-ember: ([^;]+);/g)].map((m) => m[1]), ["#280016", "#ffffff"], "the service's own two colours, one for each look");
});

test("Find its models leaves out what the service says can't chat, keeps what says nothing, and doesn't stop at the first two hundred", async () => {
  const many = Array.from({ length: 320 }, (_, i) => ({ id: `accounts/fireworks/models/m${i}` }));
  const server = createServer((_req, res) => void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: GLM, supports_chat: true }, { id: "accounts/fireworks/models/flux-1-dev", supports_chat: false }, { id: KIMI }, ...many] })));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const ids = await endpointModels(`http://127.0.0.1:${(server.address() as { port: number }).port}`, "anthropic", "fw_x");
    assert.deepEqual(ids.slice(0, 3), [GLM, KIMI, many[0].id]);
    assert.equal(ids.length, 322);
  } finally {
    server.close();
  }
});

test("A PDF is refused before it is read and web search isn't offered where the service takes neither, since a PDF once in the conversation ended it", async () => {
  type Hook = (i: unknown) => Promise<{ hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }>;
  const on = async (e: Endpoint) => {
    const stand = standIn();
    const stop = new AbortController();
    const s = endpointProvider(claude, e, () => "fw_x").open({ ...opts(), model: e.models[0] });
    try {
      void s.turn("hi", recorder().sink, stop.signal).catch(() => {});
      await soon(() => stand.made.length > 0, "Claude Code");
      const o = stand.made[0].options as { disallowedTools?: string[]; hooks: { PreToolUse: { hooks: Hook[] }[] } };
      const read = async (file_path: string) => (await o.hooks.PreToolUse[0].hooks[0]({ hook_event_name: "PreToolUse", tool_name: "Read", tool_use_id: file_path, tool_input: { file_path }, cwd: opts().cwd })).hookSpecificOutput;
      return { search: o.disallowedTools?.includes("WebSearch") ?? false, pdf: await read("/p/Tides.PDF"), text: await read("/p/tides.md") };
    } finally {
      stop.abort();
      s.close();
      stand.restore();
    }
  };
  const fw = await on(FW);
  assert.deepEqual([fw.search, fw.pdf?.permissionDecision, fw.text], [true, "deny", undefined]);
  assert.match(fw.pdf?.permissionDecisionReason ?? "", /takes no PDF/);
  const short = await on({ ...FW, url: "https://api.fireworks.ai/inference", models: ["glm-latest"] });
  assert.deepEqual([short.search, short.pdf?.permissionDecision], [true, "deny"], "a short name of theirs too");
  assert.deepEqual(await on({ ...FW, url: "https://api.deepseek.com/anthropic", models: ["deepseek-chat"] }), { search: false, pdf: undefined, text: undefined }, "every other service as before");
});

/** A one-page PDF, whose page can be counted. */
const PDF = "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n";
const pdfFile = () => {
  const at = join(mkdtempSync(join(tmpdir(), "lc-fw-pdf-")), "my37i93y-spec.pdf");
  writeFileSync(at, PDF);
  return at;
};

test("A PDF you attach is left out where the service takes none, in a session and a bot's chat, and both you and the model are told", async () => {
  const at = pdfFile();
  const sent = async (e: Endpoint, o: Partial<OpenOptions> = {}) => {
    const stand = standIn();
    const stop = new AbortController();
    const s = endpointProvider(claude, e, () => "fw_x").open({ ...opts(o), model: e.models[0] });
    const { r, sink } = recorder();
    try {
      void s.turn("What does this say?", sink, stop.signal, [at]).catch(() => {});
      await soon(() => (stand.made[0]?.sent.length ?? 0) > 0, "the message");
      void s.steer!("And this?", [at]);
      await soon(() => stand.made[0].sent.length > 1, "the steer");
      return { sent: stand.made[0].sent.map((m) => m.message.content), notices: r.notices.map((n) => n.text) };
    } finally {
      stop.abort();
      s.close();
      stand.restore();
    }
  };
  const session = await sent(FW);
  for (const c of session.sent) {
    assert.ok(typeof c === "string", "words alone, with no block of the PDF");
    assert.ok(c.includes(`takes no PDF`) && c.includes(at), c);
  }
  assert.deepEqual(new Set(session.notices), new Set(["This model's service takes no PDF, so the agent was only told where to find spec.pdf."]));
  const chat = await sent(FW, { chat: true, access: "read" });
  for (const c of chat.sent) assert.match(String(c), /can't read spec\.pdf\. Say so/, "nothing there could open it");
  assert.match(chat.notices[0], /your bot can't read spec\.pdf\. Paste its text instead\./);
  const relayed = await sent({ ...FW, url: "http://127.0.0.1:4000/e/api-fireworks", models: ["glm-latest"], bare: true });
  assert.equal(typeof relayed.sent[0], "string", "a short name behind a computer's own relay too");
  const other = await sent({ ...FW, url: "https://api.deepseek.com/anthropic", models: ["deepseek-chat"] });
  assert.deepEqual([(other.sent[0] as { type: string }[]).map((b) => b.type), other.notices], [["document", "text"], []], "every other service as before");
});

test("A session that holds a PDF from before starts anew with the conversation so far, rather than have every message refused", async () => {
  const doc = { type: "document", source: { type: "base64", media_type: "application/pdf", data: "eA==" } };
  const saved = sdk.getSessionMessages;
  const resumed = async (content: unknown, e = FW) => {
    sdk.getSessionMessages = (async () => [{ type: "user", message: { role: "user", content } }]) as unknown as typeof sdk.getSessionMessages;
    const stand = standIn();
    const stop = new AbortController();
    const s = endpointProvider(claude, e, () => "fw_x").open({ ...opts({ resume: "s1" }), model: e.models[0] });
    try {
      const first = s.turn("hi", recorder().sink, stop.signal).catch((x: unknown) => x);
      const lost = await Promise.race([first, soon(() => (stand.made[0]?.sent.length ?? 0) > 0, "the message")]);
      if (lost instanceof ResumeFailed) {
        // What the runtime does next: the message again, with the conversation so far, into a session of its own.
        void s.turn("the talk so far, and hi", recorder().sink, stop.signal).catch(() => {});
        await soon(() => (stand.made[0]?.sent.length ?? 0) > 0, "the message again");
      }
      return { lost: lost instanceof ResumeFailed, resume: stand.made[0].options.resume };
    } finally {
      stop.abort();
      s.close();
      stand.restore();
    }
  };
  try {
    assert.deepEqual(await resumed([doc, { type: "text", text: "read this" }]), { lost: true, resume: undefined }, "attached");
    assert.deepEqual(await resumed([{ type: "tool_result", tool_use_id: "t", content: [doc] }]), { lost: true, resume: undefined }, "read by a step");
    assert.deepEqual(await resumed([{ type: "text", text: 'It says "type":"document" in the code' }]), { lost: false, resume: "s1" }, "words about one are not one");
    assert.deepEqual(await resumed([doc], { ...FW, url: "https://api.deepseek.com/anthropic", models: ["deepseek-chat"] }), { lost: false, resume: "s1" }, "every other service as before");
  } finally {
    sdk.getSessionMessages = saved;
  }
});

test("A model that isn't in a tool's list any more is still said by its name in what a bot is told and what the Reviewer writes", () => {
  const e = boot();
  e.runtime.providerInfo = [];
  assert.equal(e.runtime.labelOf(`${ID}:${GLM}`), "GLM 5.3");
  assert.equal((e.bots.backup as unknown as { label(ref: string): string }).label(`${ID}:${GLM}`), "GLM 5.3");
  assert.equal(e.runtime.labelOf("codex:gpt-6-luna"), "GPT-6-luna", "any other id as before");
});

test("A bot made on a Fireworks model answers with it, starts its work on it with the id whole, and its limit is the service's, not a Claude plan's", async () => {
  const f = fake();
  try {
    // Added in Settings, then the engine starts with it: its own look at the tools finds the endpoint beside Claude Code.
    const before = boot();
    before.store.setSettings({ endpoints: [FW] });
    before.store.flush();
    const e = boot(before.home);
    e.runtime.keys.set(endpointKey(FW.id), "fw_test");
    const agent = `@${ID}:${GLM}`;

    // Made, and New bot's picker lists the model by its name.
    const bot = await e.call<Bot>("bots.create", { name: "Keel", face, agent, job: "Look after the tests." });
    assert.equal(e.store.bot(bot.id).agent, agent);
    const there = (e.runtime.providerInfo as ProviderInfo[]).find((x) => x.id === ID)!;
    assert.deepEqual(there.models.map((m) => [m.id, m.label]), [[GLM, "GLM 5.3"], [KIMI, "Kimi K3"], [FLASH, "DeepSeek V4.1 Flash 1017"]]);
    assert.equal(runsBots(there), true);

    // The rules of a pick.
    assert.deepEqual(checkPick({ agent, effort: "high" }), { agent, effort: "high" });
    assert.deepEqual(splitModel(agent.slice(1)), { provider: ID, model: GLM });
    assert.equal(limitKey(agent), ID);
    assert.deepEqual([planWord(agent), outWords(agent), toolWord({ agent }, [there]), pickWords({ agent }, [there])], [undefined, "at its model's limit", "Fireworks", "GLM 5.3"]);

    // Its chat answers on it.
    await e.call("thread.send", { id: bot.threadId, text: "hello" });
    await until(() => f.opened.length > 0 && !e.runtime.isRunning(bot.threadId), "its chat's turn");
    assert.deepEqual([f.opened[0].model, f.opened[0].env.ANTHROPIC_MODEL, f.opened[0].env.ANTHROPIC_BASE_URL, f.opened[0].env.ANTHROPIC_AUTH_TOKEN], [GLM, GLM, FW.url, "fw_test"]);

    // Its work, in a session of its own, on the same model; then on another of the service's, as you pick it.
    const p = await addProject(e, await repo());
    const start = async (id: string, title: string) => {
      const n = f.opened.length;
      const r = await e.bots.call(bot.threadId, "bot_work", { id, project: p.id, title, brief: `${title} please.` });
      assert.ok(!r.isError, JSON.stringify(r.content));
      await until(() => e.store.botTasks.some((t) => t.title === title && t.state === "done"), title);
      return f.opened.slice(n).find((o) => !o.chat)?.model;
    };
    assert.equal(await start("one", "Fix the chart"), GLM);
    await e.call("bots.update", { id: bot.id, work: { agent: `@${ID}:${KIMI}` } });
    assert.equal(await start("two", "Fix the legend"), KIMI);

    // A backup, and the list it is picked from.
    const choices = await e.call<{ model: string; label: string; other: boolean }[]>("bots.backups", { id: bot.id });
    assert.deepEqual(choices.map((c) => [c.model, c.label, c.other]), [["@claude:claude-opus-5-5", "claude-opus-5-5", true], [`@${ID}:${KIMI}`, "Kimi K3", false], [`@${ID}:${FLASH}`, "DeepSeek V4.1 Flash 1017", false]]);
    assert.equal(e.bots.backup.check(`@${ID}:${KIMI}`), `@${ID}:${KIMI}`);

    // Out of credit: the service's limit.
    f.work = (_t, sink) => sink.error("API Error: 402 Insufficient balance");
    await e.call("thread.send", { id: bot.threadId, text: "again" });
    await until(() => e.store.thread(bot.threadId).status === "limited", "the limit");
    assert.equal(e.store.thread(bot.threadId).limit?.provider, ID);
  } finally {
    f.restore();
    syncProviders(boot().store.settings);
  }
});
