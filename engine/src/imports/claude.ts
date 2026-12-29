/*
  Claude Code's sessions: <config>/projects/<the folder with every other character as ->/<id>.jsonl. Its last lines say its name and
  when it was last worked in: the file's own time doesn't, since Claude Code adds to a transcript when it is only looked at.
*/
import { readdir } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import type { ToolKind } from "../../../contracts/src/index.ts";
import { outside } from "../exec.ts";
import { cachedHead, each, homeOf, linerOwn, linesOf, newest, parse, plainId, ran, reals, tailOf, timeOf, titleOf, yours, type Ask, type Dated, type Json, type Past, type Read, type Telling } from "./shared.ts";

const projectsOf = (env: NodeJS.ProcessEnv) => join(env.CLAUDE_CONFIG_DIR || join(homeOf(env), ".claude"), "projects");
/** The name Claude Code gives a folder's own in its projects folder. */
const named = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, "-");
/** How far into a transcript its first message is looked for: what is attached before it can run to hundreds of kilobytes. */
const HEAD_MAX = 2 * 1024 * 1024;

function contentOf(c: unknown) {
  if (typeof c === "string") return c;
  return Array.isArray(c) ? (c as Json[]).flatMap((b) => (b?.type === "text" && typeof b.text === "string" ? [b.text] : [])).join("\n") : "";
}
/**
  Context Claude Code (or the editor or desktop app around it) puts on top of your words: the file open in the editor, what was
  selected, a reminder, the desktop app's project. It comes off so the words you wrote are what's kept and named after; a tool's
  own wrapper (<command-name>, <local-command-stdout>) isn't one of these, so yours() still leaves that message out.
*/
const PREAMBLE = /^(?:\s*(?:<(system-reminder|ide_opened_file|ide_selection)>[\s\S]*?<\/\1>|<project id="[^"\s]+" type="project">[\s\S]*?<\/project>))+\s*/;
/** What you wrote in a record: your message, or one you sent while it worked (saved as a queued command); "" when it is neither. */
function wrote(o: Json) {
  const a = o.attachment as Json | undefined;
  const raw = o.type === "user" ? contentOf((o.message as Json | undefined)?.content) : o.type === "attachment" && a?.type === "queued_command" && a.commandMode === "prompt" ? contentOf(a.prompt) : "";
  // One the app around it made up, for a run you didn't write.
  if (o.turnOrigin === "host_synthetic") return "";
  const text = raw.replace(PREAMBLE, "");
  // A command or skill you ran, as you typed it. One of Claude Code's own (/model, /clear) starts with its name instead, and is no message.
  if (/^\s*<command-message>/.test(text)) {
    const [name, args] = ["name", "args"].map((k) => new RegExp(`<command-${k}>([\\s\\S]*?)</command-${k}>`).exec(text)?.[1].trim() ?? "");
    return name ? `${name.startsWith("/") ? name : `/${name}`}${args ? ` ${args}` : ""}` : "";
  }
  return yours(text) ? text : "";
}
/** A record that isn't part of the conversation as you had it: a sub-agent's, one the tool added, a summary. */
const aside = (o: Json) => Boolean(o.isSidechain || o.isMeta || o.isCompactSummary);

type Head = { cwds: string[]; first: string; title: string; at: number; asked: boolean; run: boolean };
async function headOf(d: Dated): Promise<Head> {
  const h: Head = { cwds: [], first: "", title: "", at: 0, asked: false, run: false };
  let custom = "";
  let made = "";
  const seen = (o: Json) => {
    if (typeof o.cwd === "string" && o.cwd && !h.cwds.includes(o.cwd)) h.cwds.push(o.cwd);
    if (o.type === "custom-title" && typeof o.customTitle === "string") custom = o.customTitle;
    if (o.type === "ai-title" && typeof o.aiTitle === "string") made = o.aiTitle;
    const at = timeOf(o.timestamp);
    h.at = Math.max(h.at, at);
    return at > 0;
  };
  let begun = "";
  for await (const line of linesOf(d.f, HEAD_MAX)) {
    const o = parse(line);
    if (!o) continue;
    seen(o);
    // A program began it (the SDK, `claude -p`), Liner Code among them: no session you had in Claude Code. One you began there and
    // carried on in a program since is still yours, so only its beginning counts.
    if (typeof o.entrypoint === "string") h.run = (begun ||= o.entrypoint).startsWith("sdk");
    if (!aside(o)) h.first = wrote(o);
    if (h.first || h.run) break;
  }
  // The last lines say when it was last worked in; where one long line fills them (a picture), more of the end is read.
  if (!h.run)
    for (const bytes of [64 * 1024, 1024 * 1024]) {
      let timed = false;
      for (const line of await tailOf(d.f, d.size, bytes)) {
        const o = parse(line);
        if (!o) continue;
        timed = seen(o) || timed;
        // A first message further in than was looked, in a session you did write in.
        if (d.size > HEAD_MAX && o.type === "last-prompt" && typeof o.lastPrompt === "string" && yours(o.lastPrompt)) h.asked = true;
      }
      if (timed || d.size <= bytes) break;
      if (bytes > 64 * 1024) h.at = 0;
    }
  h.title = custom.trim() || made.trim();
  return h;
}

/** Claude Code's sessions: each folder's own when folders are given, else every one there is. */
export async function claudePast({ env, folders, latest }: Ask): Promise<Read> {
  const root = projectsOf(env);
  const dirs = folders ? [...folders].map(named) : await readdir(root).catch(() => []);
  const files = (await each([...new Set(dirs)], 16, async (n) => (await readdir(join(root, n)).catch(() => [])).filter((f) => f.endsWith(".jsonl") && !f.startsWith("agent-") && plainId(f.slice(0, -6))).map((f) => ({ n, f: join(root, n, f) })))).flat();
  const dirOf = new Map(files.map((x) => [x.f, x.n]));
  const onDisk = reals();
  // With folders, the newest of each: one busy folder doesn't hide the others.
  const dated = folders ? (await each([...new Set(dirs)], 8, (n) => newest(files.filter((x) => x.n === n).map((x) => x.f), latest))).flat() : await newest(files.map((x) => x.f), latest);
  const found = await each(dated, 8, async (d): Promise<Past | null> => {
    const h = await cachedHead(d, () => headOf(d));
    if (h.run || linerOwn(h.first)) return null;
    const title = h.title || (h.first && titleOf(h.first));
    // One you never wrote in is nothing to carry on.
    if (!title || !(h.first || h.asked)) return null;
    const dir = dirOf.get(d.f)!;
    // The folder its transcript is kept under is where Claude Code finds it again, wherever its commands went since.
    const cwd = await onDisk(h.cwds.find((c) => named(c) === dir) ?? h.cwds[0] ?? "");
    const here = folders && !folders.has(cwd) ? ([...folders].find((p) => named(p) === dir) ?? cwd) : cwd;
    return { tool: "claude", id: basename(d.f, ".jsonl"), title, at: h.at || d.at, cwd: here };
  });
  return found.filter((x): x is Past => x !== null);
}

/** What a tool call did, in words, from Claude Code's tool and its input. */
function step(name: string, input: Json, cwd: string): { title: string; kind: ToolKind } {
  // Inside the project, from its root; anywhere else, in full.
  const rel = typeof input.file_path === "string" ? relative(cwd, input.file_path) : "";
  const file = typeof input.file_path === "string" ? (rel && !outside(rel) ? rel : input.file_path) : "";
  const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : "");
  switch (name) {
    case "Bash":
      return { title: ran(str("command")), kind: "exec" };
    case "Read":
      return { title: `Read ${file}`, kind: "read" };
    case "Edit":
    case "MultiEdit":
      return { title: `Edit ${file}`, kind: "edit" };
    case "Write":
      return { title: `Write ${file}`, kind: "write" };
    case "Grep":
    case "Glob":
      return { title: `Search for ${str("pattern")}`, kind: "search" };
    case "WebFetch":
    case "WebSearch":
      return { title: `${name === "WebFetch" ? "Fetch" : "Search the web for"} ${str("url") || str("query")}`, kind: "web" };
    case "Task":
    case "Agent":
      return { title: `${str("subagent_type") || "Subagent"}: ${str("description")}`, kind: "task" };
    default:
      return { title: name.replace(/^mcp__(\w+)__/, "$1 · "), kind: "other" };
  }
}

/** The transcript of the session `id` that worked in `cwd` (a real path), told line by line; false when it isn't there. */
export async function claudeTold(env: NodeJS.ProcessEnv, id: string, cwd: string, t: Telling): Promise<boolean> {
  const root = projectsOf(env);
  let file = join(root, named(cwd), `${id}.jsonl`);
  // Its folder's name on disk may be another spelling of the path: found by its id among all of them.
  if (!(await newest([file], 1)).length) {
    const all = await readdir(root).catch(() => []);
    const [d] = await newest(all.map((n) => join(root, n, `${id}.jsonl`)), 1);
    if (!d) return false;
    file = d.f;
  }
  for await (const line of linesOf(file, Infinity, t.took)) {
    const o = parse(line);
    if (!o) continue;
    const at = t.when(o.timestamp);
    if (o.type === "custom-title" && typeof o.customTitle === "string") t.named(o.customTitle, true);
    if (aside(o) || o.isVisibleInTranscriptOnly) continue;
    const m = o.message as Json | undefined;
    if (o.type === "user" || o.type === "attachment") {
      const text = wrote(o);
      if (text) t.you(text, at);
    } else if (o.type === "assistant" && Array.isArray(m?.content)) {
      if (typeof m.model === "string" && !m.model.startsWith("<")) t.on(m.model);
      for (const b of m.content as Json[]) {
        if (b?.type === "text" && typeof b.text === "string") t.says(b.text, at);
        else if (b?.type === "tool_use" && typeof b.name === "string") {
          const { title, kind } = step(b.name, (b.input as Json) ?? {}, cwd);
          t.did(b.name, kind, title, at);
        }
      }
    }
  }
  return true;
}
