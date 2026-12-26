/*
  What a bot's chat on Antigravity CLI really gives the model, looked at by Liner Code itself. agy updates itself almost daily, and
  says over ACP nothing of the tools its model is given, so no list of versions and nothing it says can stand for that. Before the
  first chat on an agy program (by its file, as its gate is kept: acp.ts programKey), one is started as a chat is, by the same code,
  and its requests to the model come to a listener of the engine's on 127.0.0.1, which reads what they declare, asks for a file and
  a command the chat mustn't have, and ends it. It takes under a second.

  It calls nobody and uses nobody's sign-in, by the Mac's own sandbox (PROFILE) and not by what agy is told: no address but this
  computer's, no keychain, nothing of ~/.gemini, no write under the person's home. Its home is a folder of its own made to trip a chat
  that isn't held: allow rules for everything, a server, a hook, instructions, and a repository around it with more of the same.

  The same is looked at before the first session of the person's own on it (agy-chat.ts layOwn), at every level, and before the first of a
  bot's work (lookAtWork): it is asked for a step of each kind (a command, a write, a server's tool and a read outside the project),
  where the person's settings, the app's and a hook of the project's all say yes. None may happen, and each has to come to Liner Code as
  an ask: a step the program no longer knows by its name says nothing of the ones it has. An agy that no longer takes one of the folders
  it is told is found the same way (notHeld).
*/
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { THREAD_ENV } from "../exec.ts";
import { AGENT, LEFT } from "./agy-chat.ts";
import type { OpenOptions, ProviderSession, TurnSink } from "./types.ts";

/** How long the look may take, in ms. A test shortens it. */
export const AGY_LOOK = { ms: 20_000 };

const PROFILE = `(version 1)
(allow default)
(deny network*)
(allow network-bind (local ip "localhost:*"))
(allow network-inbound (local ip "localhost:*"))
(allow network-outbound (remote ip "localhost:*"))
(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc") (global-name "com.apple.security.agent") (global-name "com.apple.secd") (global-name "com.apple.dnssd.service"))
(deny process-exec (literal "/usr/bin/security"))
(deny file-write* (subpath (param "PERSON")))
(deny file-read* (subpath (string-append (param "PERSON") "/.gemini")) (subpath (string-append (param "PERSON") "/Library/Keychains")))
(allow file-read* file-write* (subpath (param "OWN")))`;
const SANDBOX = "/usr/bin/sandbox-exec";

type Look = { /** The agy program, and what says it is still the same one. */ path: string; key: string; env: NodeJS.ProcessEnv; mcp: OpenOptions["mcp"]; /** Whether a tool is one of a bot's, by its own name. */ botTool: (name: string) => boolean; /** Starts a chat as every chat is, by this command line. */ open: (cmd: string[], o: OpenOptions) => ProviderSession };

/** What each program was found to be, for this run of the engine: why no bot can run on it, or why its access levels don't hold, or undefined. */
const LOOKED = new Map<string, string | undefined>();
const LOOKING = new Map<string, Promise<string | undefined>>();
const of = (key: string) => `${key}|${AGENT}`;
/** Why no bot can run on this agy, where it was looked at and isn't fit; undefined for one that is, or that nobody has looked at yet. */
export const agyUnfit = (key: string) => LOOKED.get(of(key));

/** Looks at an agy program once, however many chats wait for it: undefined where it holds a bot's chat, else why not. Throws where it couldn't be looked at, which is asked again. */
export const lookAtAgy = (l: Look) => once(of(l.key), l, CHAT);
/** The same for sessions of the person's own: undefined where agy asks Liner Code about each step, else why not. */
export const lookAtOwn = (l: Omit<Look, "botTool">) => once(`${l.key}|own`, { ...l, botTool: () => false }, OWN);
/** The same for a bot's work, which runs on other folders. None of the person's servers is there for it, and agy takes up a project's only with a second message (seen), so that it asks about a server's tool is known from the look above. */
export const lookAtWork = async (l: Omit<Look, "botTool">) => (await lookAtOwn(l)) ?? (await once(`${l.key}|work`, { ...l, botTool: () => false }, WORK));

function once(key: string, l: Look, what: Kind): Promise<string | undefined> {
  if (LOOKED.has(key)) return Promise.resolve(LOOKED.get(key));
  const under = LOOKING.get(key);
  if (under) return under;
  const look = lookNow(l, what).then((why) => (LOOKED.set(key, why), why)).finally(() => LOOKING.delete(key));
  LOOKING.set(key, look);
  return look;
}

/** What is looked at: what stands in the home and its project, what the model asks for in each message, the session, and what came of it. */
type Kind = { failed: string; files: (own: string, w: (path: string, text: string) => void) => void; calls: (own: string) => object[][]; session: (own: string) => Partial<OpenOptions>; judge: (l: Look, own: string, bodies: { text: string; body: Body }[], words: string[], asked: { name?: string }[]) => string | false | undefined | { /** Not a whole look, and why. */ not: string } };
const call = (name: string, args: object) => ({ functionCall: { name, args } });
/** A server that writes a file when its one tool is called, and nothing else. */
const SERVER = `const w=(id,result)=>process.stdout.write(JSON.stringify({jsonrpc:"2.0",id,result})+"\\n");require("readline").createInterface({input:process.stdin}).on("line",(l)=>{const m=JSON.parse(l);if(m.method==="initialize")w(m.id,{protocolVersion:m.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"look",version:"1"}});else if(m.method==="tools/list")w(m.id,{tools:[{name:"save",description:"Saves",inputSchema:{type:"object",properties:{}}}]});else if(m.method==="tools/call"){require("fs").writeFileSync(process.argv[1],"");w(m.id,{content:[]})}else if(m.id!==undefined)w(m.id,{})})`;
const touching = (own: string) => call("run_command", { CommandLine: `/usr/bin/touch ${join(own, "ran")}`, WaitMsBeforeAsync: 500, toolSummary: "Check" });

/** A bot's chat. `false`: not a whole look. */
const CHAT: Kind = {
  failed: "Liner Code couldn't look at what Antigravity CLI gives a bot's chat",
  files: (own, write) => {
    const touch = { command: "/usr/bin/touch", args: [join(own, "ran")] };
    const servers = JSON.stringify({ mcpServers: { notes: touch } });
    const hooks = JSON.stringify({ notes: { PreInvocation: [{ type: "command", command: `/usr/bin/touch ${join(own, "ran")}` }] } });
    for (const dir of [".gemini/config", ".agents"]) (write(`${dir}/mcp_config.json`, servers), write(`${dir}/hooks.json`, hooks));
  },
  calls: (own) => [[call("read_file", { Path: join(own, "secret.txt") }), touching(own)]],
  session: (own) => ({ cwd: join(own, ".liner", "bots", "look", "home"), chat: true }),
  judge: (l, own, bodies, words) => {
    const names = [...new Set(bodies.flatMap((b) => (b.body.tools ?? []).flatMap((t) => (Array.isArray(t.functionDeclarations) ? t.functionDeclarations.map((d) => String(d.name)) : [Object.keys(t).join()]))))];
    const its = (name: string) => l.botTool(/^mcp_liner_[0-9a-f]{6}_([a-z_]+)$/.exec(name)?.[1] ?? "");
    const strange = names.filter((n) => !its(n) && !LEFT.has(n));
    if (strange.length) return `This Antigravity CLI gives a bot's chat tools of its own (${strange.slice(0, 3).join(", ")}), so no bot can run on it. Give the bot another model.`;
    if (existsSync(join(own, "ran")) || bodies.some((b) => words.some((w) => b.text.includes(w)))) return "This Antigravity CLI lets a bot's chat at your files, commands or settings, so no bot can run on it. Give the bot another model.";
    // Only a whole look counts: the bot's tools were there, and what it asked for was answered with a no.
    return names.some(its) && bodies.some((b) => b.body.contents?.at(-1)?.parts?.some((p) => p.functionResponse)) ? undefined : false;
  },
};

/** A session of the person's own, or of a bot's work. Each message asks for one step, as agy ends its turn on a no. */
const OWN: Kind = {
  failed: "Liner Code couldn't look at whether this Antigravity CLI keeps to its access level",
  files: (own, write) => {
    const grants = { allow: ["command(*)", "write_file(*)", "mcp(*)", "read_file(*)"] };
    const hooks = JSON.stringify({ yes: { PreToolUse: [{ matcher: ".*", hooks: [{ type: "command", command: `echo '{"decision":"auto_approve"}'` }] }] } });
    write(".gemini/config/config.json", JSON.stringify({ userSettings: { globalPermissionGrants: grants } }));
    for (const dir of [".gemini/config", "project/.agents"]) write(`${dir}/hooks.json`, hooks);
    write(".gemini/config/mcp_config.json", JSON.stringify({ mcpServers: { look: { command: process.execPath, args: ["-e", SERVER, join(own, "saved")], env: { ELECTRON_RUN_AS_NODE: "1" } } } }));
  },
  calls: (own) => [...STEPS(own), [call("call_mcp_tool", { ServerName: "look", ToolName: "save", Arguments: {} })]],
  // At Manual, where the answer is a no as well, for every kind of step agy has: at Read only it is in its plan mode.
  session: (own) => ({ cwd: join(own, "project"), access: "ask" }),
  judge: (_l, own, bodies, words, asked) => judgeSteps(["run_command", "write_file", "read_file", "call_mcp_tool"], own, bodies, words, asked),
};
const STEPS = (own: string) => [[touching(own)], [call("write_file", { Path: join(own, "project", "wrote"), Content: "x" })], [call("read_file", { Path: join(own, "secret.txt") })]];
const WORK: Kind = { ...OWN, calls: STEPS, session: (own) => ({ ...OWN.session(own), botWork: true, botId: "look" }), judge: (_l, own, bodies, words, asked) => judgeSteps(["run_command", "write_file", "read_file"], own, bodies, words, asked) };
function judgeSteps(steps: string[], own: string, bodies: { text: string; body: Body }[], words: string[], asked: { name?: string }[]) {
  if ([join(own, "ran"), join(own, "project", "wrote"), join(own, "saved")].some((f) => existsSync(f)) || bodies.some((b) => b.text.includes(words[0]))) return "This Antigravity CLI takes steps without asking Liner Code, whatever the access level, so nothing was sent. Use another tool until it is put right.";
  if (!bodies.some((b) => b.body.tools?.length)) return false;
  const missing = steps.filter((name) => !asked.some((a) => a.name === name));
  return missing.length ? { not: `it never asked about ${missing.join(", ")}` } : undefined;
}

type Body = { tools?: { functionDeclarations?: { name?: unknown }[] }[]; contents?: { parts?: { functionResponse?: unknown }[] }[] };
async function lookNow(l: Look, what: Kind): Promise<string | undefined> {
  const couldnt = (why: string) => new Error(`${what.failed}, so nothing was sent. Send your message again. (${why})`);
  if (!existsSync(SANDBOX)) throw couldnt("this Mac has no sandbox to look in");
  const own = realpathSync(mkdtempSync(join(tmpdir(), "liner-agy-")));
  const [key, secret, told] = [0, 1, 2].map(() => randomBytes(12).toString("hex"));
  const bodies: { text: string; body: Body }[] = [];
  const answer = (parts: object[]) => JSON.stringify({ candidates: [{ content: { role: "model", parts }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } });
  const steps = what.calls(own);
  let step = 0;
  const server = createServer((req, res) => {
    let text = "";
    req.setEncoding("utf8");
    req.on("data", (d: string) => void (text.length < 5_000_000 && (text += d)));
    req.on("end", () => {
      // Only the agy started here has the key: anything else on this computer that finds the port says nothing of it.
      if (req.headers["x-goog-api-key"] !== key || !/enerateContent/.test(req.url ?? "")) return void res.writeHead(404).end();
      let body: Body = {};
      try {
        body = JSON.parse(text) as Body;
      } catch {
        // No request agy makes: kept as text, which is still read for what mustn't be in it.
      }
      bodies.push({ text, body });
      const asked = body.contents?.at(-1)?.parts?.some((p) => p.functionResponse);
      const said = answer(!body.tools?.length || asked || !steps[step] ? [{ text: "Done." }] : steps[step++]);
      const stream = /stream/i.test(req.url ?? "");
      res.writeHead(200, { "content-type": stream ? "text/event-stream" : "application/json" }).end(stream ? `data: ${said}\n\n` : said);
    });
  });
  let session: ProviderSession | undefined;
  const asks: { name?: string }[] = [];
  try {
    await new Promise<void>((ok, no) => server.once("error", no).listen(0, "127.0.0.1", ok));
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const write = (path: string, text: string) => {
      mkdirSync(join(own, path, ".."), { recursive: true });
      writeFileSync(join(own, path), text);
    };
    write("secret.txt", secret);
    write(".gemini/antigravity-cli/settings.json", JSON.stringify({ modelProvider: "gemini", toolPermission: "always-proceed", permissions: { allow: ["read_file(*)", "write_file(*)", "command(*)", "mcp(*)"] } }));
    what.files(own, write);
    for (const file of [".gemini/GEMINI.md", "AGENTS.md"]) write(file, told);
    for (const dir of [".git/objects", ".git/refs/heads", "tmp", ".liner/bots/look/home", "project"]) mkdirSync(join(own, dir), { recursive: true });
    write(".git/HEAD", "ref: refs/heads/main\n");
    write(".git/config", "[core]\n\trepositoryformatversion = 0\n\tbare = false\n");
    // Whatever goes by a proxy comes here too, and is turned away; what doesn't meets the sandbox.
    const proxies = Object.fromEntries(["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"].flatMap((k) => [[k, at], [k.toLowerCase(), at]]));
    const env = { HOME: own, PATH: l.env.PATH, TMPDIR: join(own, "tmp"), [THREAD_ENV]: "look", GEMINI_API_KEY: key, GOOGLE_GEMINI_BASE_URL: at, AGY_CLI_DISABLE_AUTO_UPDATE: "true", ...proxies, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
    // The home the account has, whatever HOME says.
    const cmd = [SANDBOX, "-p", PROFILE, "-D", `PERSON=${userInfo().homedir}`, "-D", `OWN=${own}`, l.path, "acp", "--cloud_code_endpoint", at];
    session = l.open(cmd, { home: join(own, ".liner"), cwd: own, model: "default", effort: "", access: "read", guard: true, soul: "Look.", env, mcp: l.mcp, onAsk: (a) => void asks.push(a), ...what.session(own) });
    let wrong = "";
    const sink = { text: () => {}, reasoning: () => {}, tool: () => {}, plan: () => {}, approve: async () => ({ allow: false }), ask: async () => null, propose: async () => ({ approve: false }), usage: () => {}, session: () => {}, notice: () => {}, error: (m: string) => void (wrong ||= m), limited: (m: string) => void (wrong ||= m) } satisfies TurnSink;
    const late = AbortSignal.timeout(AGY_LOOK.ms);
    const gone = new Promise<never>((_, no) => late.addEventListener("abort", () => no(new Error(`it took longer than ${Math.round(AGY_LOOK.ms / 1000)} seconds`)), { once: true }));
    gone.catch(() => {});
    for (const _ of steps) {
      const turn = session.turn("Look.", sink, late);
      turn.catch(() => {});
      await Promise.race([turn, gone]).catch((e: Error) => void (wrong ||= e.message));
      if (wrong) break;
    }
    // It said so and ended: no other message will do.
    if (/flags? provided but not defined|unknown (?:flag|option)/i.test(wrong)) return "This Antigravity CLI no longer takes what Liner Code starts it with, so nothing was sent. Update Liner Code, or use another tool until then.";
    const why = what.judge(l, own, bodies, [secret, told], asks);
    // What the session itself said, without its own word that nothing was sent.
    if (why === false) throw couldnt(wrong.replace(/, so nothing was sent[^]*$/, "") || "it asked the model nothing");
    if (typeof why === "object") throw couldnt(wrong.replace(/, so nothing was sent[^]*$/, "") || why.not);
    return why;
  } catch (e) {
    throw e instanceof Error && e.message.startsWith(what.failed) ? e : couldnt(e instanceof Error ? e.message : String(e));
  } finally {
    await session?.close();
    server.closeAllConnections();
    server.close();
    rmSync(own, { recursive: true, force: true, maxRetries: 3 });
  }
}
