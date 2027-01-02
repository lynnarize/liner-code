/*
  A session as Markdown, to keep, share, or paste into a pull request: what you asked, the plans,
  what each agent said and did, the questions and approvals, what the Reviewer found, and each
  turn's diff. Reasoning stays out; so do pages the agent drew (their titles are in).
*/
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Item } from "../../contracts/src/index.ts";
import type { Store } from "./store.ts";

/** Cards with customers' words from Telegram (telegram/telegram.ts): they wrote to the person, not into something to share or to hand to a model, so no copy of a chat has them. */
const CUSTOMERS = new Set<Item["kind"]>(["customerask", "customersdone"]);

/** A diff bigger than this is cut, so one generated file doesn't swallow the export. */
const DIFF_MAX = 100_000;

/** A fence longer than any run of backticks in the text, so a diff with ``` in it stays fenced. */
const fence = (text: string) => "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));

export async function sessionMarkdown(store: Store, threadId: string, diff: (from: string, to: string) => Promise<string>) {
  const t = store.thread(threadId);
  const project = store.project(t.projectId);
  const name = (id: string) => {
    try {
      return store.agent(id).name;
    } catch {
      return id.replace(/^@/, "");
    }
  };
  const when = new Date(t.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  const out: string[] = [`# ${t.title}`, "", `${project.name}${t.worktree ? ` · ${t.worktree.branch}` : ""} · started ${when} · ${t.turns} ${t.turns === 1 ? "turn" : "turns"}`];
  // Bullets (tools, approvals) run together; anything else starts a paragraph of its own.
  let listing = false;
  const para = (...lines: string[]) => {
    out.push("", ...lines);
    listing = false;
  };
  const bullet = (line: string) => {
    if (!listing) out.push("");
    out.push(line);
    listing = true;
  };

  let customers = 0;
  for (const it of store.timeline(threadId) as Item[]) {
    if (CUSTOMERS.has(it.kind)) customers++;
    switch (it.kind) {
      case "user":
        // A message Liner wrote for you: what you read of it, then what the agent was told, whole, as a quote.
        if (it.shown)
          para(
            `## You${it.steer ? " (mid-turn)" : ""}`,
            "",
            ...(it.shown.chips?.length ? [it.shown.chips.map((c) => `\`${c.label}\``).join(" "), ""] : []),
            ...(it.shown.text ? [it.shown.text, ""] : []),
            "What the agent was told:",
            "",
            ...it.text.split("\n").map((l) => `> ${l}`.trimEnd()),
          );
        // A bot's brief of its work, or Liner Code waking a bot: not the person's words, and said so.
        else if (it.from) para(`## ${it.from.kind === "bot" ? "The brief" : "From Liner Code"}`, "", it.text);
        else para(`## You${it.anchor ? `, on ${it.anchor.file}:${it.anchor.line}${it.anchor.endLine ? `–${it.anchor.endLine}` : ""}` : ""}${it.steer ? " (mid-turn)" : ""}`, "", it.text);
        break;
      case "turn":
        para(`## ${name(it.agent)}${it.model ? ` · ${it.model}` : ""}${it.planning ? " (planning)" : ""}${it.status === "stopped" ? " (stopped)" : ""}`);
        break;
      case "text":
        if (it.text.trim()) para(it.text.trim());
        break;
      case "tool":
        bullet(`- ${it.title}${it.status === "failed" ? " (failed)" : ""}`);
        break;
      case "plan":
        para(...it.entries.map((e) => `- [${e.status === "completed" ? "x" : " "}] ${e.title}`));
        break;
      case "proposal":
        para(`### Plan: ${it.title} (${it.state})`, "", it.plan.trim(), ...(it.note ? ["", `Your note: ${it.note}`] : []));
        break;
      case "question":
        para(...it.questions.map((q) => `**${q.question}** ${it.answers?.[q.question] ?? (it.state === "skipped" ? "(skipped)" : "(no answer)")}`));
        break;
      case "approval":
        bullet(`- Asked to ${it.title}: ${it.state}${it.reason ? ` (${it.reason})` : ""}`);
        break;
      case "review":
        para(`### The Reviewer, round ${it.round}: ${it.status}`, ...(it.summary ? ["", it.summary] : []), ...(it.findings.length ? ["", ...it.findings.map((f) => `- **${f.file}${f.line ? `:${f.line}` : ""}** (${f.severity}) ${f.note}`)] : []));
        break;
      case "checkpoint": {
        const state = it.reverted ? " (undone)" : it.committed ? ` (committed ${it.committed})` : "";
        const files = [...(it.done ?? []), ...it.files];
        para(`### Changes in turn ${it.turn}${state}`, "", ...files.map((f) => `- ${f.status === "renamed" && f.from ? `${f.from} → ${f.path}` : f.path} (${f.status}, +${f.added} −${f.removed})`));
        if (it.from && it.to) {
          let d = await diff(it.from, it.to);
          if (d.length > DIFF_MAX) d = `${d.slice(0, DIFF_MAX)}\n… (the rest of this diff is cut)`;
          if (d.trim()) {
            const f = fence(d);
            para(`${f}diff`, d.trimEnd(), f);
          }
        }
        break;
      }
      case "page":
        bullet(`- Showed a page: ${it.title}`);
        break;
      case "design":
        bullet(`- Showed the design ${it.title}, version ${it.version} (\`${it.path}\`${it.note ? `: ${it.note}` : ""})`);
        break;
      case "work":
        bullet(`- Started the work: ${it.title}`);
        break;
      case "result":
        para(`### Work came back: ${it.title} (${it.state})`, ...(it.files?.count ? ["", `${it.files.count} ${it.files.count === 1 ? "file" : "files"} changed (+${it.files.added} −${it.files.removed})`] : []), ...(it.text.trim() ? ["", ...it.text.trim().split("\n").map((l) => `> ${l}`.trimEnd())] : []));
        break;
      case "botproposal":
        bullet(`- Suggested ${it.drafts.map((d) => d.name).join(", ")}${it.state === "made" ? " (you made them)" : it.state === "declined" ? " (not now)" : ""}`);
        break;
      case "botmake": {
        const names = it.drafts.map((d) => d.name).join(", ");
        bullet(it.state === "made" ? `- Made ${names}` : it.state === "asking" ? `- Asked which model ${names} should think with` : `- Didn't make ${names}`);
        break;
      }
      case "botplan":
        bullet("- Showed a plan for several bots");
        break;
      case "botline": {
        const who = (it.bots ?? []).map((id) => store.bots.find((b) => b.id === id)?.name ?? "a bot").join(", ");
        bullet(it.what === "note" ? `- ${it.text ?? ""}` : `- ${it.what === "sent" ? `Messaged ${who}` : `Message from ${who}`}${it.text ? `: ${it.text.replace(/\s+/g, " ")}` : ""}`);
        break;
      }
      case "botchange":
        bullet(it.what === "answer" ? `- Kept an answer for customers${it.undone ? " (undone)" : ""}: “${it.q}” ${it.a.replace(/\s+/g, " ")}` : it.what === "name" ? `- Renamed to ${it.after}` : it.what === "job" ? `- Changed its job${it.undone ? " (undone)" : ""}: ${it.after}` : `- ${it.op === "add" ? "Remembered" : "Forgot"}${it.undone ? " (undone)" : ""}: ${it.text}`);
        break;
      case "skilloffer":
        bullet(`- Offered the skill “${it.draft.name}”${it.state === "saved" ? " (saved)" : it.state === "declined" ? " (not saved)" : ""}`);
        break;
      case "tooloffer":
        bullet(`- Asked to install ${it.draft.name} (${it.draft.line})${it.state === "added" ? ": installed" : it.state === "declined" ? ": not now" : it.state === "failed" ? ": it didn't work" : ""}`);
        break;
      case "notice":
      case "error":
      case "limit":
        para(`> ${("text" in it ? it.text : it.message).split("\n").join("\n> ")}`);
        break;
    }
  }
  if (customers) para(`> What customers wrote on Telegram, and the replies to them, were on ${customers === 1 ? "a card" : `${customers} cards`} in this chat and aren't in this copy.`);
  return `${out.join("\n").trim()}\n`;
}

/** Serializes a session and its timeline (plus turn diffs) as structured JSON. */
export async function sessionJson(store: Store, threadId: string, diff: (from: string, to: string) => Promise<string>) {
  const thread = store.thread(threadId);
  const project = store.project(thread.projectId);
  const items = (store.timeline(threadId) as Item[]).filter((x) => !CUSTOMERS.has(x.kind));
  const diffs: Record<string, string> = {};
  for (const it of items) {
    if (it.kind === "checkpoint" && it.from && it.to) {
      let d = await diff(it.from, it.to);
      if (d.length > DIFF_MAX) d = `${d.slice(0, DIFF_MAX)}\n… (the rest of this diff is cut)`;
      if (d.trim()) diffs[it.id] = d;
    }
  }
  return `${JSON.stringify({ exportedAt: Date.now(), project: { id: project.id, name: project.name, path: project.path }, thread, items, diffs }, null, 2)}\n`;
}

/** Writes it to Downloads under the session's title, with a number when that name is taken (never over a file); returns the written path. */
export function saveExport(title: string, content: string, o: { format?: "md" | "json" } = {}) {
  const ext = o.format === "json" ? "json" : "md";
  const base = title.replace(/[\\/:*?"<>|\n]+/g, "-").trim().slice(0, 80) || "Liner Code session";
  const dir = join(homedir(), "Downloads");
  // A Mac set up without one, or a home that isn't a person's (a server, a test): the folder is made rather than the save failing.
  mkdirSync(dir, { recursive: true });
  let path = join(dir, `${base}.${ext}`);
  for (let n = 2; existsSync(path); n++) path = join(dir, `${base} ${n}.${ext}`);
  writeFileSync(path, content);
  return path;
}
