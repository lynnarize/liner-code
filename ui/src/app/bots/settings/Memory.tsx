/*
  Memory, in a bot's settings: what it always has in mind, each line with whose it is, its newest change with Undo at the top, and
  the whole of it as one file you can edit, checked line by line as the bot's own writes are. Every change made here can be taken
  back like any other. Under them, what it looks up only when it needs it (older words of its own chat), which you can try with words
  of your own, and whether it asks before it keeps something about you.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Bot, BotMemory, BotMemoryChange, Recalled } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../../engine";
import { I } from "../../icons";
import { MenuList, NamedSwitch, Pop, Row } from "../../ui";
import { FoldsAway } from "../leaving";
import { useInner, useLeaving } from "./inner";
import { Leaving } from "./Leaving";
import { agoWords, lastChange, lineFrom, memoryLines, memoryText, MEMORY_SHOWN_MAX, plural } from "./kit-words";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
type Mem = { lines: BotMemory[]; changes: BotMemoryChange[] };

export function Memory({ bot, locked, inner, mem, onMem }: { bot: Bot; /** It lives on another computer: its memory is read here, and changed there. */ locked: boolean; /** How to leave the file, for the panel's back arrow. */ inner: RefObject<(() => void) | null>; mem?: Mem; onMem: (m: Mem) => void }) {
  // The file view, on the lines it opened with.
  const [file, setFile] = useState<{ had: BotMemory[]; at?: string } | null>(null);
  const shut = () => setFile(null);
  // The page of what it can look up, and how many lines that is.
  const [looking, setLooking] = useState(false);
  const [lines, setLines] = useState<number>();
  useEffect(() => {
    let on = true;
    void rpc("bots.lookUp", { id: bot.id }).then((r) => on && setLines(r.lines), (e) => on && fail(e));
    return () => void (on = false);
  }, [bot.id, bot.memoryAt, looking]);
  const looker = useRef<HTMLButtonElement>(null);
  const looked = useRef(false);
  useEffect(() => {
    if (!looking && looked.current) looker.current?.focus();
    looked.current = looking;
  }, [looking]);
  const opener = useRef<HTMLButtonElement>(null);
  const was = useRef(false);
  useEffect(() => {
    if (!file && was.current) opener.current?.focus();
    was.current = Boolean(file);
  }, [file]);
  if (!mem) return <section className="lc-bs-card lc-bs-wait" role="status" aria-label="Reading its memory" />;
  if (file) return <MemoryFile bot={bot} locked={locked} inner={inner} had={file.had} at={file.at} now={mem.lines} onMem={onMem} onDone={shut} />;
  if (looking) return <LookUp bot={bot} locked={locked} inner={inner} lines={lines} onDone={() => setLooking(false)} />;
  const last = lastChange(mem.changes, bot.name);
  const undo = (id: string) => void rpc("bots.undoMemory", { id: bot.id, change: id }).then(onMem, fail);
  const forget = (l: BotMemory) =>
    void rpc("bots.forget", { id: bot.id, line: l.id }).then((m) => {
      onMem(m);
      // Its row is gone, and with it the focus: the file's Open is the part's first control.
      opener.current?.focus();
      const c = m.changes.findLast((x) => x.op === "forget" && x.line.id === l.id);
      toast("Forgot it", { description: l.text, action: c ? { label: "Undo", onClick: () => undo(c.id) } : undefined, duration: 6000 });
    }, fail);
  return (
    <>
      <section className="lc-bs-card">
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.details size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Its memory as a file</span>
            <span className="lc-bs-ln">Read it whole and edit it</span>
          </span>
          <button ref={opener} type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label="Open its memory as a file" onClick={() => setFile({ had: mem.lines })}>
            Open
          </button>
        </div>
      </section>
      {last && !locked && (
        <div className="lc-bs-note lc-bs-last" title={last.line}>
          <I.rotate size={14} />
          <span>{last.words}</span>
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label={`Undo: ${last.words}${last.line ? `. ${last.line}` : ""}`} onClick={() => undo(last.id)}>
            Undo
          </button>
        </div>
      )}
      <div className="lc-bs-sl">
        <h3 id="lc-bs-mem">Always in mind</h3>
        <span>
          {mem.lines.length} of {MEMORY_SHOWN_MAX} lines
        </span>
      </div>
      {mem.lines.length ? (
        <ul className="lc-bs-card" aria-labelledby="lc-bs-mem">
          {mem.lines.map((l) => (
            <li key={l.id} className="lc-bs-row lc-bs-mem">
              <span className="lc-bs-tx">
                <span className="lc-bs-nm">{l.text}</span>
                <span className="lc-bs-ln">{lineFrom(l, bot.name)}</span>
              </span>
              {!locked && <Pop label={`What to do with: ${l.text}`} width={180} triggerClass="lc-ib" trigger={<I.more size={16} />} align="end">
                {(close) => (
                  <MenuList label="This line">
                    <Row rove title="Edit" icon={<I.edit size={16} />} onPick={() => (close(), setFile({ had: mem.lines, at: l.text }))} />
                    <Row rove title="Forget it" icon={<I.trash size={16} />} onPick={() => (close(), forget(l))} />
                  </MenuList>
                )}
              </Pop>}
              <FoldsAway />
            </li>
          ))}
        </ul>
      ) : (
        <section className="lc-bs-card lc-bs-pad">
          <p className="lc-bs-ln">Nothing yet. Tell {bot.name} something to remember, or write it in the file.</p>
        </section>
      )}
      <section className="lc-bs-card">
        <button ref={looker} type="button" className="lc-bs-row l-focus" onClick={() => setLooking(true)}>
          <span className="lc-bs-ic">
            <I.search size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Looks up when needed</span>
            <span className="lc-bs-ln">{bot.looksUp === false ? "Off: it only has what is above and its newest messages" : lines === undefined ? "\u00a0" : `${plural(lines, "line")} of its chat and notes`}</span>
          </span>
          <I.chevR size={12} className="lc-bs-go" />
        </button>
      </section>
      <section className="lc-bs-card">
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.brain size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Remember on its own</span>
            <span className="lc-bs-ln">{bot.remembers === false ? "Only what you ask it to in its chat" : "What its work proves. Each change shows here"}</span>
          </span>
          <NamedSwitch name="Remember on its own" checked={bot.remembers !== false} disabled={locked} onCheckedChange={(on) => void rpc("bots.update", { id: bot.id, remembers: on }).catch(fail)} />
        </div>
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.person size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Ask about you first</span>
            <span className="lc-bs-ln">{bot.asksAboutYou === false ? "It keeps a fact about you as any other" : "Anything about you that isn't about the work"}</span>
          </span>
          <NamedSwitch name="Ask before it remembers something about you" checked={bot.asksAboutYou !== false} disabled={locked} onCheckedChange={(on) => void rpc("bots.update", { id: bot.id, asksAboutYou: on }).catch(fail)} />
        </div>
      </section>
    </>
  );
}

/** What it can look up, with its switch, and the same search it uses to try with words of your own: nothing you type here goes to it. */
function LookUp({ bot, locked, inner, lines, onDone }: { bot: Bot; locked: boolean; inner: RefObject<(() => void) | null>; lines?: number; onDone: () => void }) {
  const [words, setWords] = useState("");
  const [found, setFound] = useState<Recalled[]>();
  useInner(inner, onDone);
  useEffect(() => {
    const q = words.trim();
    if (!q) return setFound(undefined);
    let on = true;
    // A moment after the last letter, so a word typed asks once.
    const t = window.setTimeout(() => void rpc("bots.lookUp", { id: bot.id, words: q }).then((r) => on && setFound(r.found), (e) => on && fail(e)), 150);
    return () => ((on = false), clearTimeout(t));
  }, [words, bot.id]);
  return (
    <>
      <p className="lc-bs-note">
        <I.search size={14} />
        <span>When {bot.name} needs something said long ago, it searches its own chat with you and its own notes, back to where you last started it fresh. Never another bot's chat, a session or a file.</span>
      </p>
      <section className="lc-bs-card">
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.comment size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Look things up</span>
            <span className="lc-bs-ln">{lines === undefined ? "\u00a0" : `${plural(lines, "line")} to look through`}</span>
          </span>
          <NamedSwitch name={`${bot.name} may look up older words`} checked={bot.looksUp !== false} disabled={locked} onCheckedChange={(on) => void rpc("bots.update", { id: bot.id, looksUp: on }).catch(fail)} />
        </div>
      </section>
      <div className="lc-bs-sl">
        <label htmlFor="lc-bs-look">See what it would find</label>
      </div>
      <input id="lc-bs-look" className="lc-bs-in lc-bs-find l-focus" value={words} maxLength={200} autoComplete="off" spellCheck={false} placeholder="A few words" onChange={(e) => setWords(e.target.value)} />
      <div role="status">
        {found && !found.length && <p className="lc-bs-ln lc-bs-under">Nothing in its chat or notes says that.</p>}
        {found && found.length > 0 && (
          <ul className="lc-bs-card" aria-label="What it would find">
            {found.map((f, i) => (
              <li key={i} className="lc-bs-row lc-bs-mem">
                <span className="lc-bs-tx">
                  <span className="lc-bs-nm">{f.text}</span>
                  <span className="lc-bs-ln">
                    {f.who === "you" ? "You" : f.who.charAt(0).toUpperCase() + f.who.slice(1)} · {agoWords(f.at)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/** Its memory as text, a line each. `at`: the line Edit was pressed on, picked out as the file opens. */
function MemoryFile({ bot, locked, inner, had, at, now, onMem, onDone }: { bot: Bot; locked: boolean; inner: RefObject<(() => void) | null>; had: BotMemory[]; at?: string; now: BotMemory[]; onMem: (m: Mem) => void; onDone: () => void }) {
  const [text, setText] = useState(() => memoryText(had));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = text !== memoryText(had);
  const leaving = useLeaving(!locked && changed, onDone);
  useInner(inner, leaving.leave);
  const meanwhile = now.length !== had.length || now.some((l) => !had.some((h) => h.id === l.id));
  const n = memoryLines(text).length;
  const save = () => {
    if (locked || !changed || busy) return;
    setBusy(true);
    void rpc("bots.saveMemory", { id: bot.id, lines: memoryLines(text), had: had.map((l) => l.id) }).then(
      (m) => (onMem(m), onDone(), toast("Saved", { description: `${bot.name} reads it with its next turn.`, duration: 3000 })),
      (e: Error) => (setBusy(false), setError(e.message)),
    );
  };
  return (
    <form
      className="lc-bs-form"
      aria-label={`${bot.name}'s memory as a file`}
      onSubmit={(e) => (e.preventDefault(), save())}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) (e.preventDefault(), e.stopPropagation(), leaving.asking ? leaving.stay() : leaving.leave());
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), save());
      }}
    >
      <div className="lc-bs-sl">
        <label htmlFor="lc-bs-mf">One line, one thing to remember</label>
        <span data-tone={n > MEMORY_SHOWN_MAX ? "warn" : undefined}>
          {n} of {MEMORY_SHOWN_MAX}
        </span>
      </div>
      <textarea
        id="lc-bs-mf"
        className="lc-bs-in lc-bs-area lc-bs-file lc-mono l-focus"
        rows={18}
        value={text}
        readOnly={locked}
        spellCheck={false}
        placeholder="- Weeks start on Monday."
        ref={(el) => {
          if (!el || el.dataset.seen) return;
          el.dataset.seen = "1";
          el.focus();
          const i = at ? el.value.indexOf(`- ${at}`) : -1;
          el.setSelectionRange(i < 0 ? el.value.length : i + 2, i < 0 ? el.value.length : i + 2 + at!.length);
        }}
        onChange={(e) => (setText(e.target.value), setError(null))}
      />
      {meanwhile && !error && (
        <p className="lc-bs-err" role="status">
          Its memory changed while this was open. Close it and open it again to see the new lines.
        </p>
      )}
      {error && (
        <p className="lc-bs-err" role="alert">
          {error}
        </p>
      )}
      {leaving.asking ? (
        <Leaving of={leaving} what="Your change" />
      ) : locked ? null : (
      <div className="lc-bs-acts">
        <span className="lc-bs-ln">Never a key or a password.</span>
        <span className="lc-grow" />
        <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={leaving.leave}>
          Cancel
        </button>
        <button type="submit" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={busy || !changed || meanwhile || n > MEMORY_SHOWN_MAX}>
          Save
        </button>
      </div>
      )}
    </form>
  );
}
