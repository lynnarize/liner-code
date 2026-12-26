/*
  "On this session": the one list of what a session has, at the page's right while the panel is shut (2026-12-26; the session details card
  that said most of it a second time is gone). Changes with how many files, what its agents have ready under it, then the other surfaces the
  panel's head names, the port of what the session runs on Browser, and its pull request once it has one; a gap; the Reviewer with its last word,
  and what the session no longer asks about while there is something; a gap; its team (TeamList.tsx). A press opens the thing in the panel,
  the Terminal under the chat.

  » folds it to a small rail of icons, a number under one that has one, and « opens it again; which one stands is session-list.ts's to
  say. In a page with no room for the wide list, « lays it over the page (`over`) until you press elsewhere. The chat steps aside for
  either (session-page.css). Long, it scrolls in itself, and it ends over the terminal.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LocalServer, Thread } from "@contracts";
import { rpc } from "./engine";
import { I } from "./icons";
import { AllowedRows, useAllowed } from "./Allowed";
import { surfaceOf, type Tab } from "./Surfaces";
import { PANEL_FIRST, prShort } from "./surface-row";
import { keys } from "./Switcher";
import { ReadyRow, TeamRail, TeamRows } from "./TeamList";
import { Pop } from "./ui";

/** The Reviewer as its row says it (Session.tsx useReviewer), and what its row opens. */
export type ReviewerSay = { on: boolean; state?: string; word: string; tip: string; menu: (close: () => void) => ReactNode };
type ListProps = {
  thread: Thread;
  changes: number;
  reviewer: ReviewerSay;
  onOpen: (t: Tab) => void;
  /** Whether the terminal is up: one that has just started something may have a port to show. */
  below: boolean;
  /** It takes its place while you watch, so it fades in; there as the session opens, it is simply there. */
  came?: boolean;
  /** On its way out, and takes no press. */
  closing?: boolean;
};

/** One row of the list, or one icon of the rail. */
type Part = { id: Tab; label: string; icon: (p: { size?: number }) => ReactNode; end?: string; tone?: string; said: string };

/** The port of the page this session runs: asked as the list comes, as a turn starts or ends, as the terminal comes or goes, and as you reach for it. */
function usePort(thread: Thread, below: boolean) {
  const [port, setPort] = useState<number>();
  const asked = useRef(0);
  const look = () => {
    asked.current = performance.now();
    // Only what this session started, and only what a browser can show: another session's server, or a database, is not its page.
    void rpc("ports.list", { threadId: thread.id }).then((l: LocalServer[]) => setPort(l.find((x) => x.owner === "session" && x.web)?.port), () => {});
  };
  useEffect(look, [thread.id, thread.turns, thread.status === "running", below]);
  return { port, reach: () => void (performance.now() - asked.current > 3000 && look()) };
}

/** What the list's first part holds now, the same for the wide list and the rail. */
function partsOf(thread: Thread, changes: number, port: number | undefined): Part[] {
  const parts: Part[] = PANEL_FIRST.map((id) => {
    const s = surfaceOf(id);
    const label = s?.label ?? id;
    const end = id === "changes" && changes > 0 ? String(changes) : id === "browser" && port ? `:${port}` : undefined;
    return { id, label, icon: s?.icon ?? I.app, end, said: id === "changes" && changes > 0 ? `${label}, ${changes} ${changes === 1 ? "file" : "files"}` : end ? `${label}, localhost${end}` : label };
  });
  if (thread.pr) {
    const pr = prShort(thread.pr);
    parts.push({ id: "pr", label: "Pull request", icon: I.pr, end: pr.word, tone: pr.tone, said: `Pull request #${thread.pr.number}, ${pr.word}` });
  }
  return parts;
}
const withKey = (id: Tab, words: string) => (keys(`surface.${id}`) ? `${words} (${keys(`surface.${id}`)})` : words);

export function OnSession({ thread, changes, reviewer, onOpen, below, onSmall, over, came, closing }: ListProps & { /** Folds it to the rail, or puts it away where it lies over the page. */ onSmall: () => void; over?: boolean }) {
  const { port, reach } = usePort(thread, below);
  const allowed = useAllowed(thread);
  return (
    <nav className="lc-on" aria-label="On this session" data-over={over || undefined} data-came={came || undefined} data-closing={closing || undefined} inert={closing || undefined} onPointerEnter={reach}>
      <div className="lc-on-h">
        <span aria-hidden>On this session</span>
        <button type="button" className="lc-on-fd l-focus" aria-label={over ? "Close the list" : "Make it small"} title={withKey("session", over ? "Close the list" : "Make it small")} onClick={onSmall}>
          <I.small size={14} />
        </button>
      </div>
      <div className="lc-on-in">
        {partsOf(thread, changes, port).map((p) => (
          <div key={p.id} className="lc-on-one">
            <button type="button" className="lc-on-r l-focus" aria-label={p.said} onClick={() => onOpen(p.id)}>
              <p.icon size={16} />
              <span className="lc-on-n">{p.label}</span>
              {keys(`surface.${p.id}`) && (
                <kbd className="lc-on-k" aria-hidden>
                  {keys(`surface.${p.id}`)}
                </kbd>
              )}
              {p.end && (
                <em className="l-num" data-tone={p.tone}>
                  {p.end}
                </em>
              )}
            </button>
            {p.id === "changes" && <ReadyRow thread={thread} />}
          </div>
        ))}
        <span className="lc-on-gap" aria-hidden />
        <Pop
          label={`Reviewer: ${reviewer.word.toLowerCase()}. ${reviewer.tip}. Change it`}
          menu
          side="left"
          className="lc-on-p"
          triggerClass="lc-on-r"
          triggerAttrs={{ title: reviewer.tip }}
          trigger={
            <>
              <I.shield size={16} />
              <span className="lc-on-n">Reviewer</span>
              <em className="lc-rvw-word" data-state={reviewer.state}>
                {reviewer.word}
              </em>
            </>
          }
        >
          {reviewer.menu}
        </Pop>
        {allowed.yeses.length > 0 && (
          <Pop
            label={`Allowed here: ${allowed.yeses.length}. What this session no longer asks you about`}
            menu
            side="left"
            className="lc-on-p"
            triggerClass="lc-on-r"
            triggerAttrs={{ title: "What this session no longer asks you about" }}
            trigger={
              <>
                <I.hand size={16} />
                <span className="lc-on-n">Allowed here</span>
                <em className="l-num">{allowed.yeses.length}</em>
              </>
            }
          >
            {() => <AllowedRows {...allowed} />}
          </Pop>
        )}
        <div className="lc-on-team">
          <TeamRows thread={thread} />
        </div>
      </div>
    </nav>
  );
}

export function OnSessionRail({ thread, changes, reviewer, onOpen, below, onBig, lit, came, closing }: ListProps & { onBig: () => void; /** The wide list lies over the page, from here. */ lit?: boolean }) {
  const { port, reach } = usePort(thread, below);
  return (
    <nav className="lc-on-rail" aria-label="On this session, small" data-tips="left" data-came={came || undefined} data-closing={closing || undefined} inert={closing || undefined} onPointerEnter={reach}>
      <button type="button" className="lc-on-b lc-on-big l-focus" aria-label="Open the list" aria-expanded={Boolean(lit)} data-tip={withKey("session", "Open the list")} onClick={onBig}>
        <I.big size={15} />
      </button>
      {partsOf(thread, changes, port).map((p) => {
        // Only how many files are changed is a number under its icon: a port and a pull request's state are words for the tip.
        const n = p.id === "changes" ? p.end : undefined;
        return (
          <button key={p.id} type="button" className="lc-on-b l-focus" data-has={n ? "" : undefined} aria-label={p.said} data-tip={withKey(p.id, p.end && !n ? `${p.label}: ${p.end}` : p.label)} onClick={() => onOpen(p.id)}>
            <p.icon size={16} />
            {n && <span className="lc-on-c l-num">{n}</span>}
          </button>
        );
      })}
      {/* Off, it has nothing to say here; the wide list turns it on. */}
      {reviewer.on && (
        <Pop label={`Reviewer: ${reviewer.word.toLowerCase()}. ${reviewer.tip}. Change it`} menu side="left" triggerClass="lc-on-b" tip={`Reviewer: ${reviewer.word}`} trigger={<I.shield size={16} />}>
          {reviewer.menu}
        </Pop>
      )}
      <TeamRail thread={thread} />
    </nav>
  );
}
