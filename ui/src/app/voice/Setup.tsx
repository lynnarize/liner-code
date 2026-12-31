/*
  Setting voice up, in one small pop-up: pick the language you speak, it comes down once, the system asks for the microphone, and
  you say something to see how well it hears you. It opens at the first press of the mic, from Settings › General › Voice, and
  when a language is picked that isn't here yet (`get`: straight to its download). It is the app's own dialog, with the rows of
  a choice, the download's bar and the message box's bars as they are elsewhere.
*/
import { useEffect, useId, useRef, useState } from "react";
import { packOf, VOICE_PACKS, voiceLeft, voiceMb, voiceName } from "@contracts";
import { bridge } from "../bridge";
import { I } from "../icons";
import * as os from "../os";
import { Dialog, type DialogAction } from "../system";
import { useSheetGrow } from "../bots/leaving";
import { Bars, levels } from "./Bars";
import { listen, type Listening, type MicTrouble } from "./listen";
import { cancelPack, getPack, ready, usePacks } from "./packs";
import { speak, useVoicePrefs } from "./prefs";
import { written } from "./rules";
import "../bots/bots.css";
import "../bots/safety.css";
import "../updates.css";
import "./voice.css";

/** Every language there is, by its own name. */
const ALL = VOICE_PACKS.flatMap((p) => p.speaks).sort((a, b) => a[1].localeCompare(b[1]));
/** The two shown first: the system's own language, or Indonesian where that is English, and English. */
const firstTwo = () => {
  const own = navigator.languages.map((l) => ALL.find(([c]) => c === l || c === l.split("-")[0])?.[0]).find((c) => c && c !== "en");
  return [own ?? "id", "en"];
};

type Step = "pick" | "get" | "try" | "blocked";

export function VoiceSetup({ get, done, onDone, onClose }: { /** A language to fetch at once. */ get?: string; /** What the last button says. */ done: string; onDone: () => void; onClose: () => void }) {
  const packs = usePacks();
  const prefs = useVoicePrefs();
  const [two] = useState(firstTwo);
  const [lang, setLang] = useState(() => get ?? (prefs.lang || (two.includes(navigator.language) ? navigator.language : "en")));
  const [step, setStep] = useState<Step>(get ? "get" : "pick");
  const [all, setAll] = useState(false);
  const [said, setSaid] = useState("");
  const [trouble, setTrouble] = useState<string | null>(null);
  const [sound] = useState(levels);
  const inside = useRef<HTMLDivElement>(null);
  const on = useRef<Listening | null>(null);
  /** The hearing asked for last: one that starts after the pop-up moved on is let go. */
  const turn = useRef(0);
  const group = useId();
  useSheetGrow(inside, `${step} ${all} ${trouble ?? ""}`);

  const quiet = () => (turn.current++, on.current?.drop(), (on.current = null));
  const start = async () => {
    quiet();
    const mine = turn.current;
    setSaid("");
    setTrouble(null);
    setStep("try");
    const failed = (why: MicTrouble) => (why === "off" ? setStep("blocked") : setTrouble(why === "none" ? "No microphone was found. Connect one, then try again." : "It couldn't start listening. Try again."));
    try {
      const l = await listen({ lang, mic: prefs.mic, onLevel: sound.put, onHeard: (h) => mine === turn.current && setSaid(written([...h.sure, ...h.open, ...h.tail])), onEnd: (why) => mine === turn.current && ((on.current = null), why && failed(why)) });
      if (mine !== turn.current) return l.drop();
      on.current = l;
    } catch (why) {
      if (mine === turn.current) failed(why as MicTrouble);
    }
  };
  const fetchIt = async () => {
    setTrouble(null);
    if (ready(packs, lang)) return void start();
    setStep("get");
    try {
      await getPack(lang);
    } catch (e) {
      setTrouble(e instanceof Error ? e.message : String(e));
      setStep("pick");
    }
  };

  useEffect(() => {
    if (get) void fetchIt();
    return () => void quiet();
  }, []);
  // The button that was pressed is gone: the picked language has the focus, and is scrolled to in the long list.
  useEffect(() => {
    if (step === "pick") inside.current?.querySelector<HTMLElement>("input:checked")?.focus();
  }, [step, all]);
  // The download is over: here, or it failed.
  const pack = packOf(lang)?.id;
  const getting = packs?.getting?.pack === pack ? packs?.getting : undefined;
  const began = useRef(false);
  useEffect(() => {
    if (step !== "get") return void (began.current = false);
    if (getting) return void (began.current = true);
    if (ready(packs, lang)) return void start();
    if (began.current && packs) {
      setTrouble(packs.failed && packs.failed.pack === pack ? packs.failed.why : null);
      setStep("pick");
    }
  }, [step, packs]);

  const closed = () => {
    quiet();
    if (step === "get") void cancelPack().catch(() => {});
    onClose();
  };
  const back = () => {
    quiet();
    if (step === "get") void cancelPack().catch(() => {});
    setStep("pick");
  };

  const name = voiceName(lang);
  const [title, sub] = {
    pick: ["Talk instead of typing", `Your voice stays on ${os.here}.`],
    get: [`Getting ${name}`, "Once, then it works offline."],
    try: ["Say something", "See how well it hears you."],
    blocked: ["The microphone is off", os.windows ? "Turn it on for desktop apps in Windows Settings." : "Turn it on for Liner Code in System Settings."],
  }[step];
  const size = (code: string) => (packs && voiceLeft(code, packs.have) === 0 ? `On ${os.here}` : `${voiceMb(voiceLeft(code, packs?.have ?? []))} MB`);
  const total = getting ? getting.total : voiceLeft(lang, packs?.have ?? []);
  const got = getting?.done ?? 0;
  const primary: DialogAction | undefined = {
    pick: { label: ready(packs, lang) ? "Continue" : "Download", onClick: () => void fetchIt() },
    get: undefined,
    try: trouble ? { label: "Try again", onClick: () => void start() } : { label: done, onClick: (close: (then?: () => void) => void) => (quiet(), speak(lang), close(onDone)) },
    // The pop-up stays: once it is on there, the same button tries again. Where nothing can open the settings it does so at once.
    blocked: { label: !bridge.canMicSettings() ? "Try again" : os.windows ? "Open Settings" : "Open System Settings", onClick: () => (bridge.micSettings() ? (setStep("try"), setTrouble("Turn the microphone on there, then try again.")) : void start()) },
  }[step];

  return (
    <Dialog
      onClose={closed}
      title={title}
      description={sub}
      width={420}
      className="lc-vo"
      summary={step === "get" ? `${voiceMb(got)} of ${voiceMb(total)} MB` : undefined}
      actions={(close) => (
        <>
          <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={() => (step === "get" || step === "try" ? back() : close())}>
            {step === "get" ? "Cancel" : step === "try" ? "Back" : "Not now"}
          </button>
          {primary && (
            <button type="button" className="lc-btn" data-kind="accent" data-size="lg" onClick={() => primary.onClick(close)}>
              {primary.label}
            </button>
          )}
        </>
      )}
    >
      {step !== "blocked" && (
        <div ref={inside}>
          {step === "pick" && (
            <div className="lc-nb-box lc-sf-ways lc-vo-langs" role="radiogroup" aria-label="Language you speak">
              {(all ? ALL : [...new Set([...two, lang])].slice(-2).map((c) => [c, voiceName(c)] as const)).map(([code, label]) => (
                <label key={code} className="lc-sf-way">
                  <input type="radio" name={group} className="l-sr-only" checked={lang === code} data-autofocus={lang === code || undefined} onChange={() => (setTrouble(null), setLang(code))} />
                  <span className="lc-bp-tw">
                    <span className="lc-bp-tn" lang={code.split("-")[0]}>
                      {label}
                    </span>
                  </span>
                  <span className="lc-bp-ts">{size(code)}</span>
                  <span className="lc-vo-ck">{lang === code && <I.check size={14} />}</span>
                </label>
              ))}
              {!all && (
                <button type="button" className="lc-sf-way lc-vo-more" onClick={() => setAll(true)}>
                  <span className="lc-bp-tn">More languages</span>
                  <I.chevR size={14} />
                </button>
              )}
            </div>
          )}
          {step === "get" && (
            <span className="lc-up-bar" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((100 * got) / (total || 1))}>
              <i style={{ transform: `scaleX(${got / (total || 1)})` }} />
            </span>
          )}
          {step === "try" && (
            <div className="lc-nb-box lc-vo-said">
              <p data-empty={!said || Boolean(trouble) || undefined} aria-live="polite">
                {trouble ?? (said || "Listening")}
              </p>
              <span className="lc-vo-by">
                <Bars key={trouble ? "still" : "live"} from={sound} />
                <span className="lc-bp-ts">{name}</span>
              </span>
            </div>
          )}
          {step === "pick" && trouble && (
            <p className="lc-vo-bad" role="alert">
              {trouble}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
