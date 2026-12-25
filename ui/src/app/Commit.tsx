/*
  Committing what's left to review. The button opens the message, written by a quick model from
  the changes and what you asked for; change it, or commit as it is. The message is kept, edits and
  all, until the changes move on: a new turn, an undo, or a commit writes a fresh one. Every file is in unless you
  untick some, which stay for a later commit. From a session's menu the commit can go on to a
  push, or to the PR card in the chat.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import { WRITER_CANCELLED, type Thread } from "@contracts";
import { changeKey, HELD_KEY } from "./commit-held.ts";
import { toast } from "@liner/components/toast/toast";
import { isCheckpoint, rpc, saidBy, useEngine, useItemsWhere } from "./engine";
import { checkpointsOf, modelLabel, plural } from "./model";
import { I, StateMark } from "./icons";
import { ship } from "./Ship";
import { Lines, Pop, PopActs, PopTitle, Row, StillRow, SubMenu } from "./ui";
import { onCommitAsk, takeCommit } from "./commit-ask";

/** Changes' one action, the last button of its foot in ink (Pane.tsx PaneButton's look), opening the form above it. */
export function CommitButton({ thread, files, disabled }: { thread: Thread; files: number; disabled?: boolean }) {
  // The session title menu's Commit opens this form, with what it says follows the commit (commit-ask.ts); its own press commits only.
  const [open, setOpen] = useState(false);
  const [then, setThen] = useState<Then>("commit");
  const take = (t: Then) => (setThen(t), setOpen(true));
  useEffect(() => {
    if (disabled) return;
    const t = takeCommit(thread.id);
    if (t) take(t);
    return onCommitAsk(thread.id, take);
  }, [thread.id, disabled]);
  return (
    <Pop open={open} onOpenChange={(o) => (setOpen(o), o || setThen("commit"))} label={`Commit ${plural(files, "file")}`} side="top" align="end" triggerClass="lc-pane-btn" triggerAttrs={{ "data-ink": true }} disabled={disabled} trigger={<>Commit {plural(files, "file")}</>}>
      {(close) => <CommitForm thread={thread} files={files} then={then} onDone={close} />}
    </Pop>
  );
}

export type Then = "commit" | "push" | "pr";

/** The last message per session, with the changes it was written for. */
type Saved = { key: string; message: string; by: string | null };
// Kept with the change set it was written for (commit-held.ts), so it is offered again only for those very changes.
const SAVED = HELD_KEY;
const saved = (): Record<string, Saved> => {
  try {
    return JSON.parse(localStorage.getItem(SAVED) || "{}") as Record<string, Saved>;
  } catch {
    return {};
  }
};
const save = (threadId: string, s: Saved | null) => {
  const all = saved();
  if (s) all[threadId] = s;
  else delete all[threadId];
  try {
    localStorage.setItem(SAVED, JSON.stringify(all));
  } catch {
    // Full or blocked: it's written again next time.
  }
};

export function CommitForm({ thread, files, onDone, then: follows = "commit" }: { thread: Thread; files: number; onDone: () => void; then?: Then }) {
  const providers = useEngine((s) => s.providers);
  // What follows the commit: nothing, a push, or a push and a pull request. It starts as whoever opened the form asked.
  const [then, setThen] = useState<Then>(follows);
  const branch = useEngine((s) => thread.worktree?.branch ?? s.projects.find((p) => p.id === thread.projectId)?.branch);
  // The files still to commit, each once with its lines from every turn; unticked ones wait.
  const items = useItemsWhere(thread.id, isCheckpoint);
  const { open, key } = useMemo(() => {
    const by = new Map<string, { path: string; added: number; removed: number }>();
    const waiting = checkpointsOf(items ?? []).filter((c) => !c.reverted && !c.committed);
    for (const f of waiting.flatMap((c) => c.files)) {
      const had = by.get(f.path);
      by.set(f.path, { path: f.path, added: (had?.added ?? 0) + f.added, removed: (had?.removed ?? 0) + f.removed });
    }
    const key = items ? changeKey(items, files) : null;
    return { open: [...by.values()], key };
  }, [items, files]);
  const kept = key ? saved()[thread.id] : undefined;
  const fresh = kept && kept.key === key ? kept : undefined;
  const [message, setMessage] = useState(fresh?.message ?? "");
  const [writing, setWriting] = useState(!fresh);
  const [busy, setBusy] = useState(false);
  const [by, setBy] = useState<string | null>(fresh?.by ?? null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const chosen = open.filter((f) => !left.has(f.path));
  const count = open.length ? chosen.length : files;
  // The message being written, by number: only the newest is heard, and the session it's for is told to stop it if the card closes first.
  const asking = useRef(0);
  const out = useRef<string | null>(null);
  const write = () => {
    if (!key) return;
    const n = ++asking.current;
    out.current = thread.id;
    setWriting(true);
    void rpc("git.message", { threadId: thread.id })
      .then((r) => {
        if (n !== asking.current) return;
        out.current = null;
        const label = modelLabel(r.by, providers);
        setMessage(r.message);
        setBy(label);
        setWriting(false);
        save(thread.id, { key, message: r.message, by: label });
        requestAnimationFrame(() => field.current?.focus());
      })
      .catch((e) => {
        if (n !== asking.current) return;
        out.current = null;
        setWriting(false);
        // Stopped (the card closed, or a newer ask took its place): nothing went wrong.
        if (saidBy(e) === WRITER_CANCELLED) return;
        toast.error(e instanceof Error ? e.message : String(e));
      });
  };
  // Closed while it's still writing: the quick model stops, rather than spending for a card no one sees.
  useEffect(
    () => () => {
      if (out.current) void rpc("writer.cancel", { threadId: out.current, kind: "message" }).catch(() => {});
    },
    [],
  );
  // Written once the changes are known, and again only when they've moved on since.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!key || asked.current === key) return;
    asked.current = key;
    const k = saved()[thread.id];
    if (k?.key === key) {
      setMessage(k.message);
      setBy(k.by);
      setWriting(false);
      requestAnimationFrame(() => field.current?.focus());
      return;
    }
    write();
  }, [key]);
  const edit = (m: string) => {
    setMessage(m);
    if (key) save(thread.id, { key, message: m, by });
  };
  const commit = async () => {
    // ⌘Enter asks too, so it holds to what the button does: no files picked is nothing to commit, not all of them.
    if (busy || writing || !message.trim() || count === 0) return;
    // Commit and push plays out in the thread, as a card that grows from the chip and folds back.
    if (then === "push") {
      onDone();
      const lines = (open.length ? chosen : []).reduce((n, f) => ({ added: n.added + f.added, removed: n.removed + f.removed }), { added: 0, removed: 0 });
      // The message stays kept until the commit lands, so a failed one (a hook, signing) doesn't lose your edits.
      if (await ship(thread, { message, paths: left.size ? chosen.map((f) => f.path) : undefined, files: count, ...lines })) save(thread.id, null);
      return;
    }
    setBusy(true);
    try {
      const r = await rpc("git.commit", { threadId: thread.id, message: message.trim() || undefined, paths: left.size ? chosen.map((f) => f.path) : undefined });
      save(thread.id, null);
      toast.success(`Committed ${plural(r.files, "file")}`, { description: `${r.sha} · ${message.split("\n")[0] || thread.title}` });
      onDone();
      // The PR card takes it from here, in the chat.
      if (then === "pr") await rpc("thread.send", { id: thread.id, text: "create pr" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <div className="lc-commit" onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && void commit()}>
      <PopTitle
        end={
          <button type="button" className="lc-ib l-focus" data-size="sm" aria-label="Write the message again" title={by ? `Write it again. Written by ${by}` : "Write it again"} disabled={writing || busy} onClick={write}>
            <I.refresh size={16} />
          </button>
        }
      >
        Commit {plural(count, "file")}
      </PopTitle>
      {writing ? (
        // The field's own size, so nothing jumps as the words land in it; the mark says an agent is at work on it, and keeps moving under Reduce motion.
        <div className="lc-commit-m" data-wait role="status">
          <StateMark state="working" size={12} />
          Writing the message
        </div>
      ) : (
        <textarea ref={field} className="lc-commit-m" value={message} onChange={(e) => edit(e.target.value)} placeholder="What these changes do" aria-label="Commit message" spellCheck={false} />
      )}
      {open.length > 0 && (
        // Every file is in unless you take it out here, which leaves it for a later commit.
        <SubMenu title="Files" icon={<I.changes size={16} />} value={left.size ? `${chosen.length} of ${open.length}` : "All"} label="Which files go in">
          {() =>
            open.map((f) => {
              const on = !left.has(f.path);
              const flip = () => setLeft((s) => (on ? new Set([...s, f.path]) : new Set([...s].filter((p) => p !== f.path))));
              return <Row key={f.path} title={f.path} path note={f.path} end={<Lines added={f.added} removed={f.removed} />} on={on} onPick={flip} />;
            })
          }
        </SubMenu>
      )}
      {branch && <StillRow title={branch} icon={<I.branch size={16} />} tip="The branch it goes on" />}
      <Row title="Push after" icon={<I.push size={16} />} sw={then !== "commit"} onPick={() => setThen(then === "commit" ? "push" : "commit")} />
      <Row title="Open a pull request" note="It pushes the branch too" icon={<I.pr size={16} />} sw={then === "pr"} onPick={() => setThen(then === "pr" ? "push" : "pr")} />
      <PopActs>
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={busy || writing || !message.trim() || count === 0} onClick={() => void commit()}>
          {busy ? "Committing" : "Commit"}
        </button>
      </PopActs>
    </div>
  );
}
