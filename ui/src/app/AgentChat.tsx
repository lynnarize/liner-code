/*
  One agent's whole chat in the Agents pane, read from its tool only while it is open: a hundred agents at work cost nothing for the
  ninety-nine nobody looks at. It goes on by itself while the agent works. Styles: agent-chat.css.
*/
import { memo, useEffect, useRef, useState } from "react";
import type { AgentStep } from "@contracts";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import { foldOf, joinChat, type ChatRow } from "./agent-chat.ts";
import { rpc } from "./engine";
import { I, StateMark } from "./icons";
import { stepWords } from "./team-list.ts";
import { Unfold } from "./ui";
import "./agent-chat.css";

/** How often the chat of an agent at work is asked for what is new. */
const EVERY_MS = 1200;

/** `state`: "wait" until the first answer, and "none" where the tool can't show it. */
export type ChatRead = { state: "wait" | "here" | "none"; rows: ChatRow[]; writing?: string };

/** Reads the chat of the agent whose row is `item`, all there is and then, while it works (`on`), what comes. */
export function useAgentChat(threadId: string, item: string, shows: boolean, on: boolean): ChatRead {
  const [read, setRead] = useState<ChatRead & { item: string }>({ item, state: "wait", rows: [] });
  const at = useRef({ item, next: 0 });
  useEffect(() => {
    if (!shows) return;
    if (at.current.item !== item) at.current = { item, next: 0 };
    let over = false;
    let timer: number | undefined;
    const ask = async () => {
      const from = at.current.next;
      const said = document.hidden && from ? undefined : await rpc("thread.agentChat", { id: threadId, item, from }).catch(() => null);
      if (over) return;
      if (said) {
        at.current.next = said.next;
        setRead((r) => {
          const rows = r.item === item && from ? r.rows : [];
          return { item, state: "here", rows: said.parts.length ? joinChat(rows, said.parts) : rows, writing: said.writing };
        });
        if (said.more) return void ask();
      } else if (said === null && !from) return setRead({ item, state: "none", rows: [] });
      if (on) timer = window.setTimeout(ask, EVERY_MS);
    };
    void ask();
    // Once it has ended this runs again, and reads its last words.
    return () => {
      over = true;
      window.clearTimeout(timer);
    };
  }, [threadId, item, shows, on]);
  return read.item === item ? read : { state: "wait", rows: [] };
}

export function AgentChatView({ read, on, icons }: { read: ChatRead; on: boolean; icons: Record<AgentStep["toolKind"], typeof I.file> }) {
  return (
    <div className="lc-achat">
      {read.rows.map((r, i) =>
        r.kind === "call" ? <Call key={i} r={r} on={on} icon={icons[r.toolKind]} /> : <Words key={i} kind={r.kind} text={r.text} />,
      )}
      {on && read.writing && <StreamedMarkdown className="lc-md" text={read.writing} streaming animate={false} />}
    </div>
  );
}

const Words = memo(function Words({ kind, text }: { kind: "asked" | "said" | "note"; text: string }) {
  if (kind === "said") return <StreamedMarkdown className="lc-md" text={text} streaming={false} animate={false} />;
  return <div className={kind === "asked" ? "lc-achat-asked" : "lc-squad-none"}>{text}</div>;
});

/** One call, which opens to what it ran or changed and what came back. */
const Call = memo(function Call({ r, on, icon: Icon }: { r: Extract<ChatRow, { kind: "call" }>; on: boolean; icon: typeof I.file }) {
  const [open, setOpen] = useState(false);
  const fold = foldOf(r);
  // One without an answer still runs, or ended with its agent.
  const now = on && r.output === undefined;
  const bad = r.failed || (!on && r.output === undefined);
  const line = (
    <>
      {now ? <StateMark state="working" size={16} label="Working" /> : <Icon size={16} />}
      <span>
        {stepWords(r.title, now)}
        {bad && <span className="l-sr-only">, it did not work</span>}
      </span>
      {fold && <I.chevR size={13} />}
    </>
  );
  if (!fold) return <div className="lc-achat-call" data-bad={bad || undefined}>{line}</div>;
  return (
    <div>
      <button type="button" className="lc-achat-call l-focus" data-bad={bad || undefined} aria-expanded={open} onClick={() => setOpen(!open)}>
        {line}
      </button>
      <Unfold open={open}>
        <div className="lc-achat-more">
          {fold.command && <pre className="lc-pre">{fold.command}</pre>}
          {fold.change && (
            <pre className="lc-pre">
              {fold.change.split("\n").map((l, i) => (
                <span key={i} data-t={l[0] === "+" ? "add" : l[0] === "-" ? "del" : undefined}>{`${l}\n`}</span>
              ))}
            </pre>
          )}
          {(r.cut || r.short) && <p className="lc-squad-none">{r.short ? "Only the end of this output is kept here." : "Only the start of this change is shown here."}</p>}
          {fold.output && <pre className="lc-pre" data-out>{fold.output}</pre>}
        </div>
      </Unfold>
    </div>
  );
});
