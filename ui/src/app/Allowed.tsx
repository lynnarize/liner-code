/*
  What a session no longer asks about, and the way to take each yes back: a row on the session's own list (OnSession.tsx), and in the menus of its row in the
  sidebar and of a design, there only while there is something, with how many at its end. The yeses were given on an ask's card ("Allow npm test here", Ask.tsx); the engine holds
  them (approval.rules) and takes them back (approval.forget). The words are ask-text.ts allowedWords.
*/
import { useEffect, useRef, useState } from "react";
import type { RpcResult, Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { allowedWords, TURN_WORDS } from "./ask-text";
import { rpc } from "./engine";
import { I } from "./icons";
import { Row, Sep, StillRow, SubMenu } from "./ui";

type Rules = RpcResult<"approval.rules">;
type Yes = { kind: Rules["grants"][number]["kind"] | "turn"; label: string };
const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/** The yeses of a session, and taking some of them back. `gone`: the last one was taken back, so what shows them has nothing left to show. */
export function useAllowed(thread: Thread, gone?: () => void) {
  const [read, setRead] = useState<Rules | null>(null);
  // The yeses are saved with the session, so the row is there as the menu comes up. The engine is asked too: it knows of the one that isn't saved, for the rest of this turn.
  const rules = read ?? { grants: thread.grants ?? [], turn: false };
  const saved = (thread.grants ?? []).map((g) => `${g.kind}:${g.label}`).join("\n");
  useEffect(() => {
    if (thread.remote) return;
    let on = true;
    rpc("approval.rules", { threadId: thread.id }).then((r) => on && setRead(r), () => {});
    return () => {
      on = false;
    };
  }, [thread.id, thread.status, saved]);
  // Another computer's session is asked, and answered, on that computer.
  const yeses: Yes[] = thread.remote ? [] : [...(rules.turn ? [{ kind: "turn" as const, label: "" }] : []), ...rules.grants];
  const back = async (some: Yes[]) => {
    for (const y of some) await rpc("approval.forget", { threadId: thread.id, kind: y.kind, label: y.label }).catch(fail);
    const left = await rpc("approval.rules", { threadId: thread.id }).catch(() => null);
    if (left) setRead(left);
    if (left && !left.turn && !left.grants.length) gone?.(), toast("Every ask comes to you again");
  };
  return { yeses, back };
}

/** Each yes, with the word that takes it back, and one row for all of them. */
export function AllowedRows({ yeses, back }: ReturnType<typeof useAllowed>) {
  const box = useRef<HTMLDivElement>(null);
  // The word that was pressed goes with its row: the keyboard goes on to the one that comes up in its place.
  const at = useRef(0);
  useEffect(() => {
    if (!box.current || (document.activeElement && document.activeElement !== document.body)) return;
    const words = box.current.querySelectorAll<HTMLElement>(".lc-row-do");
    words[Math.min(at.current, words.length - 1)]?.focus({ preventScroll: true });
  }, [yeses.length]);
  return (
    <div ref={box} role="none">
      {yeses.map((y, i) => {
        const turn = y.kind === "turn";
        const w = turn ? TURN_WORDS : allowedWords({ kind: y.kind as Rules["grants"][number]["kind"], label: y.label });
        const word = turn ? "Ask again" : "Forget";
        return (
          // Only the word is pressed, never the row: a stray press would take back a yes.
          <StillRow
            key={`${y.kind}:${y.label}`}
            title={w.code ? <code className="lc-code">{w.title}</code> : w.title}
            tip={w.tip}
            end={
              <button type="button" role="menuitem" className="lc-row-do l-focus" aria-label={`${word}: ${w.title}`} onClick={() => ((at.current = i), void back([y]))}>
                {word}
              </button>
            }
          />
        );
      })}
      {yeses.length > 1 && (
        <>
          <Sep />
          <Row title="Ask again for all" icon={<I.undo size={16} />} onPick={() => void back(yeses)} />
        </>
      )}
    </div>
  );
}

/** The row in a menu; none while nothing was allowed. */
export function AllowedHere({ thread, close }: { thread: Thread; /** The menu this row is in: with the last yes taken back there is nothing left to show, and it goes. */ close: () => void }) {
  const allowed = useAllowed(thread, close);
  if (!allowed.yeses.length) return null;
  return (
    <SubMenu title="Allowed here" icon={<I.hand size={16} />} value={allowed.yeses.length} note="What this session no longer asks you about" label="What this session no longer asks you about">
      {() => <AllowedRows {...allowed} />}
    </SubMenu>
  );
}
