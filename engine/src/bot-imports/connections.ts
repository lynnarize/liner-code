/*
  The MCP servers a bot had in another app, as connections it can have here. Each becomes an add-on that only that bot's work gets
  (addons.ts giveBot), checked as one an agent offers is, and shown whole in the review: a command would run on this computer.

  No key comes along. A value that is one, or may be one by its name, is left out and its name is asked for in Add-ons instead. One
  that has a key in the middle of its command or its address can't be brought so, and stays behind.
*/
import type { ConnectionManifest, ImportConnection } from "../../../contracts/src/index.ts";
import { ADDON_ID, checkManifest, mayBeSecret, reachOf } from "../addons.ts";
import { holdsSecret } from "../bot-memory.ts";
import { plainWords } from "../plain-words.ts";

/** An MCP server as another app keeps it. `passes`: names of variables it hands on from its own surroundings. `other`: a way in no add-on here has. */
export type RawServer = { name: string; url?: string; headers?: Record<string, string>; command?: string; args?: string[]; env?: Record<string, string>; passes?: string[]; folder?: string; signsIn?: boolean; other?: boolean };
export type Wire = { manifest: ConnectionManifest; shown: ImportConnection; signsIn: boolean };

const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : undefined);
/** A map of words, or a list of {key, value}, as a map of words. */
export function pairsOf(v: unknown): Record<string, string> {
  const list = Array.isArray(v) ? v.map((x) => [(x as { key?: unknown } | null)?.key, (x as { value?: unknown } | null)?.value]) : v && typeof v === "object" ? Object.entries(v) : [];
  return Object.fromEntries(list.flatMap(([k, x]) => (typeof k === "string" && k && text(x) !== undefined ? [[k, text(x)!]] : [])));
}
/** One server as Hermes, OpenClaw and most others write it: a command with args and env, or a url with headers. Undefined for one switched off. */
export function serverOf(name: string, raw: unknown): RawServer | undefined {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (s.enabled === false || s.enabled === "false" || s.disabled === true || s.disabled === "true") return undefined;
  const url = text(s.url);
  const command = text(s.command);
  const how = String(s.transport ?? s.type ?? "").toLowerCase();
  return {
    name,
    ...(url ? { url, headers: pairsOf(s.headers) } : {}),
    ...(command && !url ? { command, args: Array.isArray(s.args) ? s.args.map((a) => text(a) ?? "") : [], env: pairsOf(s.env) } : {}),
    ...(text(s.cwd ?? s.workingDirectory) ? { folder: text(s.cwd ?? s.workingDirectory) } : {}),
    ...(s.auth === "oauth" || s.oauth ? { signsIn: true } : {}),
    ...(how === "sse" ? { other: true } : {}),
  };
}

const NAME = /^[A-Z][A-Z0-9_]{1,63}$/;
const keyName = (s: string) => {
  const own = s.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^[^A-Z]+|_+$/g, "").slice(0, 60);
  return NAME.test(own) ? own : "ACCESS_KEY";
};
const idOf = (name: string) => {
  const own = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 32).replace(/-+$/, "");
  const id = /^[a-z]/.test(own) && !own.startsWith("liner") ? own : `mcp-${own}`.replace(/-+$/, "");
  return ADDON_ID.test(id) ? id : "mcp-server";
};
/** Whether a path or a program starts from the root of this computer. */
const fromRoot = (s: string) => /^(?:[/~\\]|[a-z]:[\\/]|\$HOME\b)/i.test(s);
/**
  Whether what it runs is a file found from the folder it is started in. Here that is the folder of the work, so it would be broken, or
  worse: a repository with a file of that name would have its own run. `folder`: it was started in one of its own, where a program that
  reads what to run from there (node ., npm start, python -m) does too. A package's runner names what it runs.
*/
function runsFromFolder(raw: RawServer): boolean {
  const command = raw.command ?? "";
  if (fromRoot(command)) return (raw.args ?? []).some(beside);
  if (/[/\\]/.test(command) || (raw.args ?? []).some(beside)) return true;
  return Boolean(raw.folder) && !/^(?:npx|uvx|pipx|bunx|pnpx|docker|podman)(?:\.(?:cmd|exe))?$/i.test(command) && !(raw.args ?? []).some(fromRoot);
}
/** An argument that is a file beside it: ., ./x, ../x, or a script by its ending. An address, a package and a switch aren't. */
const beside = (arg: string) => !fromRoot(arg) && !/^[-@]|:\/\//.test(arg) && (/^\.{1,2}(?:[/\\]|$)/.test(arg) || /^[^\s=]+\.(?:[cm]?[jt]s|py|sh|bash|rb|php|pl|jar|exe|cmd|bat|ps1)$/i.test(arg));
/** A password in the middle of an address: postgres://me:secret@host. */
const signedIn = /:\/\/[^/\s:@]*:[^@\s/]+@/;

/** One of those servers as a connection here, or why it stays behind, in a sentence. */
export function wired(raw: RawServer): { wire: Wire } | { why: string } {
  const called = plainWords(raw.name).replace(/\s+/g, " ").trim().slice(0, 60).trim();
  const name = called && !holdsSecret(called) ? called : "MCP server";
  const why = (s: string) => ({ why: `The connection “${name}” stayed behind: ${s}` });
  if (raw.other) return why("it uses SSE, an older way in that Liner Code doesn't have.");
  if (!raw.url && !raw.command) return why("it has no address and no command.");
  if (!raw.url && runsFromFolder(raw)) return why("it runs a file from a folder of its own there. Add it by hand in Settings › MCP and add-ons, with the file's whole path.");
  const secrets = new Map<string, { name: string; label: string; optional?: true }>();
  const ask = (n: string, optional?: true) => {
    if (!secrets.has(n)) secrets.set(n, { name: n, label: n.slice(0, 60), ...(optional ? { optional } : {}) });
    return `\${${n}}`;
  };
  /** A value as it may be written down: itself when it is plainly no key, else the name of what to enter. */
  const safe = (key: string, value: string, own = keyName(key)) => {
    // The app's own way to say "from the surroundings": the name is what matters, its value was never here.
    const ref = /^((?:Bearer|Basic|Token) )?\$(?:\{(?:env:)?([A-Za-z_]\w*)\}|([A-Za-z_]\w*))$/i.exec(value.trim());
    if (ref) return `${ref[1] ?? ""}${ask(keyName(ref[2] ?? ref[3]))}`;
    if (value && !mayBeSecret(key, value) && !signedIn.test(value) && !holdsSecret(`${key}=${value}`) && !value.includes("${")) return value;
    return value ? `${/^(Bearer|Basic|Token) /i.exec(value)?.[0] ?? ""}${ask(own)}` : "";
  };
  const id = idOf(name);
  const server = raw.url
    ? { http: { url: raw.url, ...(Object.keys(raw.headers ?? {}).length ? { headers: Object.fromEntries(Object.entries(raw.headers!).map(([k, v]) => [k, safe(k, v, /^authorization$/i.test(k) ? keyName(`${id}_token`) : keyName(k))])) } : {}) } }
    : { stdio: { command: raw.command!, ...(raw.args?.length ? { args: raw.args } : {}), env: { ...Object.fromEntries(Object.entries(raw.env ?? {}).map(([k, v]) => [k, safe(k, v)])), ...Object.fromEntries((raw.passes ?? []).filter((k) => NAME.test(k) && !(k in (raw.env ?? {}))).map((k) => [k, ask(k, true)])) } } };
  try {
    const m = checkManifest({ apiVersion: 1, id, kind: "connection", name, server, ...(secrets.size ? { secrets: [...secrets.values()] } : {}) });
    if (m.kind !== "connection" || m.dsh) throw new Error("not a connection");
    const reaches = reachOf(m);
    if (holdsSecret(reaches) || signedIn.test(reaches)) return why("a key or a password is written in its command or its address. Add it by hand in Settings › MCP and add-ons.");
    return { wire: { manifest: m, shown: { name, kind: raw.url ? "http" : "stdio", reaches, keys: [...secrets.keys()] }, signsIn: Boolean(raw.signsIn) } };
  } catch (e) {
    return why(/written in|sign-in|names a secret|name a secret/.test(e instanceof Error ? e.message : "") ? "a key or a password is written in its command or its address. Add it by hand in Settings › MCP and add-ons." : "Liner Code can't run it as it is written there. Add it by hand in Settings › MCP and add-ons.");
  }
}
