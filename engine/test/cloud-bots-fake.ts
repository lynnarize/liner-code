/*
  A server engine for the tests of what a server's bots may use (cloud-bots-mac.test.ts). Not a test file itself. It is the stand-in of
  servers-fake.ts with a door of its own in front: that one takes server.setModels, writes down whole what it was given (given.jsonl) and
  says it in server.facts as the real one does (ServerFacts.models), and everything else goes on to the stand-in behind it. Files in its home
  say how it behaves: `old`, an engine from before any of this; `why.json`, why each tool can't run now, by its id; `says.json`, the models
  it claims instead; `heals`, what couldn't run there can once it is given the same again; `drops`, it takes what it is given and has none
  of it a moment later; `holds`, it takes nothing new until that file is gone. What it was given is only in its memory, as with keys that
  aren't kept, so one started again lacks it.
*/
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ServerModels } from "../../contracts/src/index.ts";
import { runStandIn } from "./servers-fake.ts";

/** The package of it, as standInPackage makes one. */
export function modelsPackage(root: string, version: string) {
  const d = join(root, `with-models-${version}-${randomBytes(3).toString("hex")}`);
  mkdirSync(join(d, "server", "engine", "src"), { recursive: true });
  writeFileSync(join(d, "server", "package.json"), JSON.stringify({ name: "@liner-code/server", version, type: "module" }));
  writeFileSync(join(d, "server", "engine", "src", "main.ts"), `import { runWithModels } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "cloud-bots-fake.ts")).href)};\nawait runWithModels(import.meta.dirname);\n`);
  const file = join(d, "p.tgz");
  execFileSync("tar", ["-czf", file, "-C", d, "server"], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
  return { file, version, sha256: createHash("sha256").update(readFileSync(file)).digest("hex") };
}

export async function runWithModels(dir: string) {
  const home = process.env.LINER_HOME!;
  const inner = join(home, "in");
  mkdirSync(inner, { recursive: true, mode: 0o700 });
  process.env.LINER_HOME = inner;
  await runStandIn(dir);
  const token = readFileSync(join(inner, "token"), "utf8").trim();
  mkdirSync(join(home, "run"), { recursive: true, mode: 0o700 });
  chmodSync(join(home, "run"), 0o700);
  writeFileSync(join(home, "token"), `${token}\n`, { mode: 0o600 });
  const json = (name: string) => (existsSync(join(home, name)) ? JSON.parse(readFileSync(join(home, name), "utf8")) : undefined);
  const old = () => existsSync(join(home, "old"));
  let given: ServerModels | undefined;
  const models = () => {
    if (existsSync(join(home, "drops"))) return [];
    const why = json("why.json") ?? {};
    const said = (id: string) => (why[id] ? { why: why[id], ...(why[id] === "failed" ? { detail: "OpenCode 2.4.3 couldn't be fetched: no way out" } : {}) } : {});
    return [...(given?.opencodeGo ? [{ id: "opencode-go", kind: "go", label: "OpenCode Go", models: [{ ref: "opencode:opencode-go/glm-5.4", label: "GLM 5.4" }], ...said("opencode-go") }] : []), ...(given?.endpoints ?? []).map((e) => ({ id: e.id, kind: "endpoint", label: e.label, models: e.models.map((m) => ({ ref: `opencode.${e.id}:${m}`, label: m })), ...said(e.id) }))];
  };
  const sock = join(home, "run", "engine.sock");
  rmSync(sock, { force: true });
  createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = Buffer.concat(chunks);
      const { method, params } = (req.url === "/rpc" ? JSON.parse(body.toString("utf8") || "{}") : {}) as { method?: string; params?: ServerModels };
      if (method === "server.setModels" && req.headers["x-liner-token"] === token && !old()) {
        while (existsSync(join(home, "holds"))) await new Promise((ok) => setTimeout(ok, 20));
        if (given && existsSync(join(home, "heals"))) rmSync(join(home, "why.json"), { force: true });
        given = params;
        appendFileSync(join(home, "given.jsonl"), `${JSON.stringify(params)}\n`);
        return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, result: null }));
      }
      const up = request({ socketPath: join(inner, "run", "engine.sock"), path: req.url, method: req.method, headers: req.headers }, (back) => {
        const out: Buffer[] = [];
        back.on("data", (c: Buffer) => out.push(c));
        back.on("end", () => {
          let text = Buffer.concat(out).toString("utf8");
          if (method === "server.facts" && back.statusCode === 200 && !old()) {
            const j = JSON.parse(text) as { ok: boolean; result: Record<string, unknown> };
            text = JSON.stringify({ ...j, result: { ...j.result, models: json("says.json") ?? models() } });
          }
          res.writeHead(back.statusCode ?? 502, { "content-type": "application/json" }).end(text);
        });
      });
      up.on("error", () => req.socket.destroy());
      up.end(body);
    })();
  }).listen(sock, () => chmodSync(sock, 0o600));
}
