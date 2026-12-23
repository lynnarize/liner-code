/*
  A key pasted into a message is caught before it is sent (board SVaultCatch): what has the shape of a real key (contracts
  keysIn), or a value Vault keeps already (the engine says where, vault.spot), holds Send until the person chooses. Put it in Vault,
  and the message says its name instead; send it anyway; or take it out. Nothing is sent, saved or changed until then, and a key is
  never written into a saved draft (composer: keepDraft, stash). Every other box is held by the check in front of the calls
  (key-gate.ts, VaultGate.tsx), which what is let go here passes.
  Pasted files and pictures aren't read.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@liner/components/toast/toast";
import { keyRefused } from "./bridge";
import { rpc } from "./engine";
import { I } from "./icons";
import { heldIn, letGo, type Spot, swapped } from "./key-gate";
import { spotIn } from "./vault-spot";
import { catchWords, type Where } from "./vault-catch";
import "./VaultGate";
import "./vault.css";

/** How long after the last key the engine is asked whether the words hold a value it keeps: before the draft is saved (Composer, 300 ms). */
const LOOK_MS = 180;

export function useKeyCatch({ text, setText, projectId, threadId, who, where }: { text: string; setText: (t: string) => void; projectId: string; threadId?: string; who: string; where: Where }) {
  /** Where the engine found values it keeps, in the text it was asked about. */
  const [spots, setSpots] = useState<{ text: string; at: Spot[] }>({ text: "", at: [] });
  /** Goes up when keys are let go, so what holds is worked out again. */
  const [turn, setTurn] = useState(0);
  const [busy, setBusy] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const found = useMemo(() => heldIn(text, spots.text === text ? spots.at : []), [text, spots, turn]);
  const holds = found.length > 0;
  useEffect(() => {
    if (text.trim().length < 6) return;
    let live = true;
    const t = setTimeout(() => void spotIn(text).then((at) => live && at.length && setSpots({ text, at })), LOOK_MS);
    return () => ((live = false), clearTimeout(t));
  }, [text]);
  /** Shows where the choice is, for a Send that waits. */
  const point = () => {
    const el = row.current;
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    el.querySelector<HTMLElement>("button")?.focus();
  };
  /** Asked as a message goes, before anything reads it: true when it may. What was let go is; anything else in it is said first. */
  const mayGo = async (t: string): Promise<boolean> => {
    const at = await spotIn(t);
    if (!heldIn(t, at).length) return true;
    setSpots({ text: t, at });
    requestAnimationFrame(point);
    return false;
  };
  const save = async () => {
    setBusy(true);
    let left = text;
    try {
      // From the end, so the places of those before stay right.
      for (const k of [...found].reverse()) {
        const name = k.known ? k.name : (await rpc("vault.add", { name: k.name, value: text.slice(k.from, k.to), free: true, ...(threadId ? { threadId } : { projects: [projectId], ok: true }) })).name;
        left = swapped(left, k, name);
      }
      setText(left);
      if (found.some((k) => !k.known)) toast("Saved in Vault", { description: where === "bot" ? "Pick the projects it may be used in, in Settings › Vault." : `The message says ${found.length === 1 ? "its name" : "their names"} instead.` });
    } catch (e) {
      // What was saved before the one that failed is out of the message already.
      if (left !== text) setText(left);
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const words = catchWords(found, { who, vault: !keyRefused(), where });
  return {
    holds,
    covers: holds ? words.covers(text) : [],
    point,
    mayGo,
    /** The card over the box. `onSendAnyway` sends at once, with the keys shown here and no others. */
    row: (onSendAnyway: () => void) =>
      holds ? (
        <div ref={row} className="lc-vcatch" role="alert">
          <I.lock size={16} />
          <span className="lc-vcatch-t">
            <b>{words.title}</b>
            <span>{words.line}</span>
          </span>
          <span className="lc-vcatch-acts">
            {words.covers(text).length > 0 && (
              <button type="button" className="lc-btn l-focus" data-kind="ghost" disabled={busy} onClick={() => setText([...found].reverse().reduce((t, k) => swapped(t, k), text))}>
                Take it out
              </button>
            )}
            <button type="button" className="lc-btn l-focus" data-kind="plain" disabled={busy} onClick={() => (letGo(found.map((k) => text.slice(k.from, k.to))), setTurn((n) => n + 1), onSendAnyway())}>
              Send anyway
            </button>
            {words.save && (
              <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={busy} onClick={() => void save()}>
                {words.save}
              </button>
            )}
          </span>
        </div>
      ) : null,
  };
}
