/*
  A session on another computer as a person sees it, from what this Mac's engine really keeps of it (engine/src/computers.ts mirror): the card
  after its key was refused, also with another model picked since, and the chip while that computer hasn't said a model. The parts are the app's
  own, drawn by React (cloud-ui-draw.ts). Run with `node --test engine/test/cloud-models-ui-drawn.test.ts`.
*/
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { COMPUTERS_PATH } from "../../contracts/src/computers.ts";
import { emptyUsage, type EnvTools, type Thread } from "../../contracts/src/index.ts";
import { Computers } from "../src/computers.ts";
import { Store } from "../src/store.ts";
import { drawn, tools } from "./cloud-ui-draw.ts";
import { tmpdir } from "./temp.ts";

const GO = { id: "opencode-go", kind: "go" as const, label: "OpenCode Go", models: [{ ref: "opencode:opencode-go/glm-5.4", label: "GLM-5.4" }, { ref: "opencode:opencode-go/kimi-k3", label: "Kimi K3" }] };
const FW = { id: "api-fireworks", kind: "endpoint" as const, label: "Fireworks", models: [{ ref: "opencode.api-fireworks:glm", label: "GLM-5.4" }] };
const CC = { id: "claude", kind: "signin" as const, label: "Claude Code", models: [{ ref: "claude:claude-opus-5-6", label: "Opus 5.6" }] };
const words = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();

/** A session that stopped there, as the engine keeps it once that computer has told of it. */
async function kept(t: TestContext, thread: Partial<Thread>): Promise<Thread> {
  const home = mkdtempSync(join(tmpdir(), "lc-cloud-drawn-"));
  const store = new Store(home);
  const computers = new Computers({ store, key: () => undefined, door: () => ({ on: false, port: 0 }), env: { HOME: home } });
  const server = createServer((q, r) => ((u) => void computers.serve(q, r, u.pathname.slice(COMPUTERS_PATH.length), u))(new URL(q.url!, "http://127.0.0.1")));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.closeAllConnections(), server.close(), computers.stop()));
  const post = async (path: string, body: unknown, key?: string) => (await (await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}${COMPUTERS_PATH}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) })).json()) as { computerId: string; key: string };
  const facts = { platform: "linux", arch: "x64", cores: 4, memoryTotal: 8e9, memoryFree: 4e9, node: "24", version: "0.4.0", runners: ["opencode"], maxAgents: 3 };
  const { computerId, key } = await post("/pair", { code: computers.pairCode("main"), name: "main", facts });
  const one = { id: "th_a", title: "Read the tide table", access: "ask", status: "error", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...thread } as Thread;
  await post("/events", { epoch: "e", facts, threads: [one], events: [{ seq: 1, event: { type: "thread", thread: one } }] }, key);
  const mine = store.threads.find((x) => x.remote?.computerId === computerId);
  assert.ok(mine, "it is kept here");
  Object.assign((await drawn()).state(), { computers: computers.list(), projects: store.projects, threads: [mine], providers: [{ id: "opencode.api-fireworks", label: "Fireworks", models: [], available: true, adapter: true }] });
  tools[computerId] = { tools: [{ ...GO, why: "refused" }, FW, CC], first: FW.models[0].ref, switches: true } satisfies EnvTools;
  return mine;
}
const refused = { kind: "auth" as const, message: "This API key has expired.", at: 5 };

for (const [name, tool] of [["with the tool that was refused named", "opencode"], ["in a record from before the tool was kept", undefined]] as const)
  test(`After a refused key the card names that key's service, whatever model is picked for the next message, and then says that one goes on: ${name}`, async (t) => {
    const app = await drawn();
    const mine = await kept(t, { agent: `@${GO.models[0].ref}`, problem: { ...refused, ...(tool ? { tool } : {}) } });
    // A computer's older record has none, whatever this Mac keeps now.
    const thread = { ...mine, id: `${mine.id}-${tool}`, problem: { ...mine.problem!, ...(tool ? {} : { tool: undefined }) } } as Thread;
    assert.match(words(app.card(thread)), /^OpenCode Go refused main’s key Your work is saved\. Put a new key in, or pick another model\. Put a new key in Go on$/);
    // Another model of Go's is refused as well.
    app.pickNext(thread, GO.models[1].ref);
    assert.match(words(app.card(thread)), /Put a new key in, or pick another model/);
    for (const [ref, label] of [[CC.models[0].ref, "Opus 5.6"], [FW.models[0].ref, "GLM-5.4"]] as const) {
      app.pickNext(thread, ref);
      const card = words(app.card(thread));
      assert.match(card, /^OpenCode Go refused main’s key /, "what stopped it");
      assert.ok(card.includes(`Your next message goes on with ${label}.`), card);
      assert.doesNotMatch(card, /Claude Code|Fireworks/, "the model picked since isn't blamed");
      assert.match(card, /Go on Put a new key in$/, "going on comes first then");
    }
  });

test("A session that is on another tool by now has no card for the refusal before it", async (t) => {
  const mine = await kept(t, { agent: `@${CC.models[0].ref}`, problem: { ...refused, tool: "opencode" } });
  const thread = { ...mine, id: "r-moved", problem: { ...mine.problem!, tool: "opencode" } } as Thread;
  assert.equal((await drawn()).card(thread), "");
});

test("While its computer hasn't said a model, a session's chip opens the picker and says that it picks one as it starts, and never to update Liner Code there", async (t) => {
  const mine = await kept(t, { agent: "@remote:remote", status: "running" });
  const chip = (await drawn()).chip(mine);
  assert.match(chip, /title="main picks a model as it starts\. One picked here takes over from your next message"/);
  assert.match(chip, /aria-haspopup/, "it opens");
  assert.doesNotMatch(chip, /Update Liner Code|No model yet/);
  tools[mine.remote!.computerId] = { tools: [{ ...FW, why: "fetching" }], switches: true };
  assert.match(words((await drawn()).chip(mine)), /^Getting ready…/);
  // With nothing there to run it on it says that, and leads to the keys.
  tools[mine.remote!.computerId] = { tools: [{ ...GO, why: "refused" }], switches: true };
  const none = (await drawn()).chip(mine);
  assert.match(words(none), /^No model yet/);
  assert.match(none, /title="OpenCode Go: its key was refused"/);
});

test("A session's chip says its model and how hard it thinks there, and never the computer's name or its access, which stand under the box", async (t) => {
  const app = await drawn();
  const mine = await kept(t, { agent: `@${FW.models[0].ref}`, effort: "low", access: "ask", status: "done" });
  const levels = { efforts: [{ id: "low", label: "Low" }, { id: "high", label: "High" }], defaultEffort: "high" };
  tools[mine.remote!.computerId] = { tools: [{ ...FW, models: [{ ...FW.models[0], ...levels }] }, CC], first: FW.models[0].ref, switches: true };
  assert.equal(words(app.chip(mine)), "GLM-5.4 Low");
  assert.equal(words(app.chip({ ...mine, id: "r-default", effort: undefined })), "GLM-5.4 High", "its own default with none picked");
  // An older Liner Code there says no levels, so none is claimed.
  tools[mine.remote!.computerId] = { tools: [FW, CC], first: FW.models[0].ref, switches: true };
  assert.equal(words(app.chip(mine)), "GLM-5.4");
});
