/*
  What a package is, asked of the registry that has it, before a bot's card offers to install it (bot-installs.ts): the version there
  now, and whether it is an MCP server, a program with a command of its own, or a library that is no use by itself. Only the package's
  name goes out, and nothing of the package is fetched or run here: that waits for the person's press.
*/
import { npmOf } from "./dsh.ts";

export type Look = { from: "npm" | "pypi"; name: string; version: string; kind: "mcp" | "program" | "library"; /** Its maker says not to use it any more. */ old?: true };
type Fetch = typeof fetch;

const PY_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;
const VERSION = /^[A-Za-z0-9][\w.+-]{0,63}$/;
/** "mcp" as a word of a package's name: @playwright/mcp, mcp-server-git, notion-mcp; and the protocol's own servers, whose names don't say it. */
const NAMED_MCP = /(?:^|[-_./@])mcp(?:[-_./]|$)|^@modelcontextprotocol\/server-/i;
const SAYS_MCP = /\bmcp\b|model context protocol/i;
const KEYWORD = /^(?:mcp|mcp-server|model-?context-?protocol)$/i;

async function json(f: Fetch, url: string, where: string, what: string): Promise<Record<string, unknown>> {
  const r = await f(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) }).catch((e: unknown) => {
    throw new Error(`${where} couldn't be reached: ${e instanceof Error ? e.message : String(e)}`);
  });
  if (r.status === 404) throw new Error(`There's no ${what} on ${where}.`);
  if (!r.ok) throw new Error(`${where} answered ${r.status} for ${what}.`);
  const d = (await r.json()) as unknown;
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error(`${where} gave nothing that reads for ${what}.`);
  return d as Record<string, unknown>;
}
const words = (v: unknown) => (typeof v === "string" ? v : "");
const some = (v: unknown, ok: (s: string) => boolean) => Array.isArray(v) && v.some((x) => typeof x === "string" && ok(x));
const pinned = (v: unknown, where: string, name: string) => {
  // It goes into a command line: only what a version is made of.
  if (typeof v !== "string" || !VERSION.test(v)) throw new Error(`${where} gave no version of ${name} that can be installed.`);
  return v;
};

/** An npm package as it was named: "vercel", "@playwright/mcp@0.0.88", or a whole "npm i -g vercel". */
export async function lookNpm(raw: string, f: Fetch = fetch): Promise<Look> {
  const spec = npmOf(raw.trim());
  if (!spec) throw new Error(`“${raw.trim().slice(0, 80)}” isn't the name of an npm package. Give its exact name, like @playwright/mcp.`);
  const d = await json(f, `https://registry.npmjs.org/${spec.name.replace("/", "%2f")}/${encodeURIComponent(spec.version ?? "latest")}`, "npm", `package called ${spec.name}${spec.version ? ` at ${spec.version}` : ""}`);
  const version = pinned(d.version, "npm", spec.name);
  const runs = typeof d.bin === "string" ? Boolean(d.bin) : Boolean(d.bin && typeof d.bin === "object" && Object.keys(d.bin).length);
  // Many a program only talks to MCP servers and has the same library for it, so that alone says nothing: its own words have to.
  const uses = Boolean(d.dependencies && typeof d.dependencies === "object" && ("@modelcontextprotocol/sdk" in d.dependencies || "fastmcp" in d.dependencies));
  const mcp = runs && (Boolean(words(d.mcpName)) || NAMED_MCP.test(spec.name) || (uses && some(d.keywords, (k) => KEYWORD.test(k)) && SAYS_MCP.test(words(d.description))));
  return { from: "npm", name: spec.name, version, kind: mcp ? "mcp" : runs ? "program" : "library", ...(words(d.deprecated) ? { old: true as const } : {}) };
}

/** A Python package the same way. PyPI doesn't say whether it has a command, so a library is only told as uv refuses it. */
export async function lookPypi(raw: string, f: Fetch = fetch): Promise<Look> {
  const [name, version, more] = raw.trim().replace(/^(?:pip3?|uv tool|pipx) install\s+/i, "").split(/==|@/);
  if (more !== undefined || !PY_NAME.test(name) || (version !== undefined && !VERSION.test(version))) throw new Error(`“${raw.trim().slice(0, 80)}” isn't the name of a Python package. Give its exact name, like mcp-server-git.`);
  const d = await json(f, `https://pypi.org/pypi/${name}/${version ? `${encodeURIComponent(version)}/` : ""}json`, "PyPI", `package called ${name}${version ? ` at ${version}` : ""}`);
  const i = (d.info && typeof d.info === "object" ? d.info : {}) as Record<string, unknown>;
  const uses = some(i.requires_dist, (r) => /^(?:mcp|fastmcp)(?![\w.-])/i.test(r));
  const mcp = NAMED_MCP.test(name) || (uses && SAYS_MCP.test(words(i.summary)));
  return { from: "pypi", name, version: pinned(i.version, "PyPI", name), kind: mcp ? "mcp" : "program", ...(i.yanked === true ? { old: true as const } : {}) };
}
