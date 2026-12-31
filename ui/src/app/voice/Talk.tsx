/*
  Talking into a message box (Composer.tsx): the mic beside Send, and what the row shows while it listens. The words go into the
  draft where the caret was, the newest in grey until they settle, and stay there for you to read: nothing is sent by itself. Cancel puts
  the draft back as it was. The first press of all opens the pop-up that sets it up (Setup.tsx).
*/
import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { voiceLeft, voiceMb, voiceName } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { I } from "../icons";
import * as os from "../os";
import { MenuFoot, Pop, PopTitle, Row, Sep } from "../ui";
import { Bars, levels } from "./Bars";
import type { Listening, MicTrouble } from "./listen";
import { lookPacks, ready, usePacks } from "./packs";
import { speak, useVoicePrefs, voicePrefs } from "./prefs";
import { NOTHING, placed, type Heard } from "./rules";
import "./voice.css";

// Neither is needed until the mic is pressed.
const VoiceSetup = lazy(() => import("./Setup").then((m) => ({ default: m.VoiceSetup })));
const listening = () => import("./listen");

export type Talk = {
  /** Listening, or settling the last words. */ on: boolean;
  /** The newest words in the draft, still a guess, for the mirror to draw in grey. */ guess: { from: number; to: number; cls: string }[];
  /** Keys that belong to it while it listens: Enter keeps, Escape cancels. True when it took one. */ key: (e: KeyboardEvent) => boolean;
  /** The mic, or while it listens the bars, the language and its two buttons. */ controls: ReactNode;
  setup: ReactNode;
};

/** `write` puts the draft in the box, as typing does. `box`: which draft this is, since a hearing never goes on into another. */
export function useTalk({ field, write, box, hidden }: { field: RefObject<HTMLTextAreaElement | null>; write: (text: string, caret: number) => void; box: string; hidden: boolean }): Talk {
  const prefs = useVoicePrefs();
  const [on, setOn] = useState<"off" | "on" | "last">("off");
  const [guess, setGuess] = useState<Talk["guess"]>([]);
  const [setup, setSetup] = useState<{ get?: string } | null>(null);
  const [sound] = useState(levels);
  const put = useRef(write);
  put.current = write;
  const hearing = useRef<Listening | null>(null);
  /** Goes up at each start and each end, so what an earlier hearing still says finds nobody. */
  const turn = useRef(0);
  const was = useRef({ draft: "", at: { from: 0, to: 0 } });
  const caret = (at: number) =>
    requestAnimationFrame(() => {
      const el = field.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(at, at);
      el.scrollTop = el.scrollHeight;
    });

  const show = (h: Heard, last = false) => {
    const p = placed(was.current.draft, was.current.at, h);
    put.current(p.text, p.end);
    setGuess(last || p.from === p.to ? [] : [{ from: p.from, to: p.to, cls: "guess" }]);
    if (last) caret(p.end);
    else requestAnimationFrame(() => field.current && (field.current.scrollTop = field.current.scrollHeight));
  };
  const over = () => (turn.current++, (hearing.current = null), setOn("off"), setGuess([]));
  const trouble = (why: MicTrouble) => {
    if (why === "off") toast("The microphone is off", { description: os.windows ? "Turn it on for desktop apps in Windows Settings." : "Turn it on for Liner Code in System Settings." });
    else toast(why === "none" ? "No microphone was found" : "It couldn't start listening", { description: why === "none" ? "Connect one, then try again." : "Try again." });
  };

  const start = async () => {
    const el = field.current;
    if (!el) return;
    turn.current++;
    const mine = turn.current;
    was.current = { draft: el.value, at: { from: el.selectionStart, to: el.selectionEnd } };
    setGuess([]);
    setOn("on");
    el.focus({ preventScroll: true });
    try {
      const { listen } = await listening();
      const { lang, mic } = voicePrefs();
      const l = await listen({ lang, mic, onLevel: sound.put, onHeard: (h) => mine === turn.current && show(h), onEnd: (why) => mine === turn.current && (over(), why && trouble(why)) });
      if (mine !== turn.current) return l.drop();
      hearing.current = l;
    } catch (why) {
      if (mine !== turn.current) return;
      over();
      trouble(typeof why === "string" ? (why as MicTrouble) : "broke");
    }
  };
  const press = async () => {
    const packs = await lookPacks().catch(() => null);
    if (packs && !ready(packs, voicePrefs().lang)) return setSetup({});
    if (!packs) return trouble("broke");
    void start();
  };
  const keep = async () => {
    const l = hearing.current;
    // Still on its way to the microphone: there is nothing to keep.
    if (!l) return over();
    if (on === "last") return;
    setOn("last");
    const mine = turn.current;
    const h = await l.keep();
    if (mine !== turn.current) return;
    over();
    show(h, true);
  };
  const cancel = () => {
    hearing.current?.drop();
    over();
    show(NOTHING, true);
  };
  const change = async (lang: string) => {
    await keep();
    if (ready(await lookPacks().catch(() => null), lang)) return speak(lang), void requestAnimationFrame(() => void start());
    setSetup({ get: lang });
  };
  const more = async () => {
    await keep();
    setSetup({});
  };

  // The box shows another draft, or goes: what was heard stays with the draft it was said into.
  useEffect(() => () => (hearing.current?.drop(), over()), [box]);

  const key = (e: KeyboardEvent) => {
    if (on === "off" || (e.key !== "Enter" && e.key !== "Escape")) return false;
    e.preventDefault();
    if (e.key === "Escape") cancel();
    else void keep();
    return true;
  };
  return {
    on: on !== "off",
    guess,
    key,
    controls:
      on !== "off" ? (
        <span className="lc-vo-row" role="group" aria-label="Listening" onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && key(e)}>
          <Bars from={sound} />
          <Spoken lang={prefs.lang} langs={prefs.langs} onPick={(l) => void change(l)} onMore={() => void more()} />
          <button type="button" className="lc-vo-b l-focus" aria-label="Cancel" title="Cancel (Esc)" onClick={cancel}>
            <I.close size={16} />
          </button>
          <button type="button" className="lc-vo-b l-focus" data-main="" aria-label="Keep the words" title="Keep the words (Enter)" aria-busy={on === "last" || undefined} onClick={() => void keep()}>
            <I.check size={16} />
          </button>
        </span>
      ) : prefs.button && !hidden ? (
        <button type="button" className="lc-vo-b lc-vo-mic-b l-focus" aria-label="Speak" title="Speak" onMouseDown={(e) => e.preventDefault()} onClick={() => void press()}>
          <I.mic size={16} />
        </button>
      ) : null,
    setup: setup && (
      <Suspense fallback={null}>
        <VoiceSetup get={setup.get} done="Start talking" onClose={() => setSetup(null)} onDone={() => (setSetup(null), requestAnimationFrame(() => void start()))} />
      </Suspense>
    ),
  };
}

/** The language it hears, and a short list to speak another: those picked before, and the way to all of them. */
function Spoken({ lang, langs, onPick, onMore }: { lang: string; langs: string[]; onPick: (lang: string) => void; onMore: () => void }) {
  const packs = usePacks();
  const name = voiceName(lang);
  return (
    <Pop label={`Language you speak: ${name}. Change it`} side="top" align="end" triggerClass="lc-seg-b" trigger={name}>
      {(close) => (
        <>
          <PopTitle>Language you speak</PopTitle>
          {[...new Set([...langs, "id", "en"])].map((l) => {
            const left = voiceLeft(l, packs?.have ?? []);
            return <Row key={l} title={voiceName(l)} on={l === lang} end={left ? `${voiceMb(left)} MB` : undefined} onPick={() => (close(), l !== lang && onPick(l))} />;
          })}
          <Row title="More languages" chevron onPick={() => (close(), onMore())} />
          <Sep />
          <MenuFoot>Your voice stays on {os.here}.</MenuFoot>
        </>
      )}
    </Pop>
  );
}
