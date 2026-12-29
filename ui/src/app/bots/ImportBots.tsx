/*
  Import bots: one pop-up that finds the bots in every app on this computer (OpenBot, Hermes, OpenClaw, Claude Code's agents) and
  shows them all in one review, or takes them from Grok Bot, a file, or another computer of yours. Every bot is shown whole, and
  nothing is made before you press Import. From another computer bots move rather than being copied: those steps are
  ImportComputer.tsx's, in this same pop-up, as are ImportMemory.tsx's, for what ChatGPT and Claude remember of you.
  Each part of a bot opens under it to read, and has a tick to leave it out; a file somebody gave you opens with them all shown. What
  is said of a bot is one short line that opens to the sentences, so a list of bots reads at a glance. Bots come with their routines off,
  a name you have already gets a number. Lines and text files with a key in them are left out; what the words name is said, so you
  can add it. What the file says for itself stands as said by the file, never as Liner's words. The engine reads and checks
  (engine/src/bot-import.ts), and makes exactly the review shown here.
  With bots in your other apps it opens on them, and Back has the other ways in. BringBots.tsx is the same import in the whole window,
  for the first time: it draws the review and what they think with from here, so both ask and show the same.
*/
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { Bot, ImportApp, ImportBot, ImportedBot, ImportFound, ImportFrom, ImportPart, ImportReview } from "@contracts";
import { BOT_LIMITS, BOT_RUNS_ON, IMPORT_BYTES_MAX, IMPORT_HERE, runsBots, startOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { ColourMark } from "../colour-logos";
import { I, ModelMark } from "../icons";
import { ColourMarks, ModelPop } from "../Models";
import * as os from "../os";
import { Dialog } from "../system";
import { copyText, saidCopied, Unfold } from "../ui";
import { EXPORT_ASK, EXPORT_HELPER, EXPORT_HOW, EXPORT_SKILL } from "./export-skill";
import { BotFace } from "./Face";
import { botModels, firstModel } from "./NewBot";
import { useFromComputer } from "./ImportComputer";
import { useMemories } from "./ImportMemory";
import { hasBots, NONE_FOUND } from "./bring-rules";
import { openBringBots } from "./import-nav";
import { ImportRow } from "./ImportRow";
import { useSheetGrow } from "./leaving";
import { joinNames, serverName } from "./server-words";
import { fileData } from "./settings/file-data";
import { firstPicks, kitWhenWords, linesIn, partsOf, plural, sizeWords, todoLine, warnsOf, type PartKey } from "./settings/kit-words";
import { appZone } from "./zone";
import { locale, tr } from "../lang.ts";
import { inShapes } from "../shapes.ts";
import "./bots.css";
import "./settings/settings.css";
import "./newbot.css";
import "./import.css";

type Step = { k: "where" } | { k: "grok" } | { k: "review"; r: ImportReview } | { k: "computer" } | { k: "memory" } | { k: "done"; made: ImportedBot[] };
const FROM: Record<ImportFrom, string> = { here: "Bots in your other apps", openbot: "From OpenBot", hermes: "From Hermes", openclaw: "From OpenClaw", grok: "From Grok Bot", claude: "Claude Code agents", file: "From a bot file" };
/** Stands for OpenClaw, whose own mark isn't among Liner's: a claw, drawn as the other icons are. */
export function Claw({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="#c8372d" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 14v-3.5M8 10.5c-3.5 0-5.5-2.2-5.5-5 0-1.8 1.2-3 2.6-3.3-.5 1.7.1 3 1.4 3.7M8 10.5c3.5 0 5.5-2.2 5.5-5 0-1.8-1.2-3-2.6-3.3.5 1.7-.1 3-1.4 3.7" />
    </svg>
  );
}
/** Each app's name over its bots, and its mark: one with none of its own here has a bot's. */
export const APPS: Record<ImportApp, { name: string; mark: ReactNode }> = {
  openbot: { name: "OpenBot", mark: <I.robot size={16} /> },
  hermes: { name: "Hermes", mark: <ModelMark kind="hermes" size={16} /> },
  openclaw: { name: "OpenClaw", mark: <Claw size={16} /> },
  claude: { name: "Claude Code agents", mark: <ColourMark kind="claude" size={16} /> },
  grok: { name: "Grok Bot", mark: <ModelMark kind="grok" size={16} /> },
  file: { name: "A bot file", mark: <I.file size={16} /> },
};

export function ImportBots({ ways, onClose, onOpen }: { /** Opens on the ways in, whatever was found. */ ways?: boolean; onClose: () => void; /** Opens a bot's chat. */ onOpen: (id: string) => void }) {
  const [step, setStep] = useState<Step>({ k: "where" });
  const [found, setFound] = useState<ImportFound | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which bots come, by their place in the review, and what they all run on.
  const [picks, setPicks] = useState<number[]>([]);
  // What each of them leaves behind, by its key.
  const [without, setWithout] = useState<Record<number, ImportPart[]>>({});
  const thinks = useImportModel();
  const model = thinks.model;
  const file = useRef<HTMLInputElement>(null);
  // Which source the file picker was opened for: read as the file comes back, so not a state of the page.
  const asked = useRef<ImportFrom>("file");
  const title = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let on = true;
    void rpc("bots.importFound", {})
      .catch(() => NONE_FOUND)
      .then((f) => {
        if (!on) return;
        setFound(f);
        if (!ways && hasBots(f)) void read("here");
      });
    return () => void (on = false);
  }, []);
  // A new step is said and read from its title, not from wherever the last step's button stood.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    title.current?.focus();
    title.current?.closest("dialog")?.querySelector(".lc-dlg-body")?.scrollTo(0, 0);
  }, [step.k]);

  // Each step is as tall as it needs, and the pop-up goes from one to the next (its width by the sheet, import.css).
  useSheetGrow(title, step.k);

  const read = async (from: ImportFrom, f?: File) => {
    setBusy(true);
    setError(null);
    try {
      if (f && f.size > IMPORT_BYTES_MAX) throw new Error(`That file is too big: ${sizeWords(IMPORT_BYTES_MAX)} at most.`);
      const r = await rpc("bots.importRead", { from, ...(f ? { name: f.name, data: await fileData(f) } : {}) });
      setPicks(firstPicks(r.bots, from === "here"));
      setWithout({});
      setStep({ k: "review", r });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const choose = (from: ImportFrom) => {
    if (!file.current) return;
    asked.current = from;
    setError(null);
    file.current.accept = from === "hermes" ? ".zip" : ".json,.zip";
    file.current.click();
  };
  const back = () => (setError(null), setStep(step.k === "review" && step.r.from === "grok" ? { k: "grok" } : { k: "where" }));
  const make = async () => {
    if (step.k !== "review" || !model || !picks.length) return;
    setBusy(true);
    setError(null);
    try {
      setStep({ k: "done", made: await rpc("bots.importMake", { id: step.r.id, picks, without, agent: `@${model}`, zone: appZone() }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  const leave = () => (setError(null), setStep({ k: "where" }));
  const from = useFromComputer({ on: step.k === "computer", title, onBack: leave, onClose, onOpen });
  const memory = useMemories({ on: step.k === "memory", onBack: leave, onClose, onError: setError });
  // A source with steps of its own draws the title, Back and foot of whichever it is on.
  const own = step.k === "computer" ? from : step.k === "memory" ? memory : undefined;

  const head = own ? own.head : step.k === "where" ? "Import bots" : step.k === "grok" ? FROM.grok : step.k === "review" ? FROM[step.r.from] : step.k === "done" ? `${plural(step.made.length, "bot")} imported` : "";
  return (
    <Dialog
      onClose={onClose}
      locked={busy || Boolean(own?.busy)}
      width={own ? own.width : step.k === "review" ? 500 : step.k === "grok" ? 480 : 460}
      className="lc-newbot lc-bim"
      title={
        <span className="lc-nb-back" data-first={step.k === "where" || step.k === "done" || (own && !own.back) || undefined}>
          {(step.k === "grok" || step.k === "review" || own?.back) && (
            <button type="button" className="lc-ib l-focus" aria-label="Back" title="Back" disabled={busy || own?.busy} onClick={own ? own.back : back}>
              <I.chevL size={16} />
            </button>
          )}
          <span ref={title} tabIndex={-1}>
            {head}
          </span>
        </span>
      }
      primary={own ? own.primary : step.k === "review" ? { label: picks.length ? `Import ${plural(picks.length, "bot")}` : "Import", disabled: busy || !picks.length || !model, onClick: () => void make() } : undefined}
      actions={
        step.k === "done" ? (
          <button type="button" className="lc-btn" data-kind="accent" data-size="lg" onClick={onClose}>
            Done
          </button>
        ) : own ? own.actions : step.k === "review" ? undefined : (
          <></>
        )
      }
    >
      <input
        ref={file}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void read(asked.current, f);
        }}
      />
      {step.k === "where" && <Where found={found} busy={busy} onRead={(from) => void read(from)} onChoose={choose} onGrok={() => (setError(null), setStep({ k: "grok" }))} onMemory={() => (setError(null), setStep({ k: "memory" }))} onComputer={() => (setError(null), setStep({ k: "computer" }))} />}
      {own?.body}
      {step.k === "grok" && <Grok busy={busy} onChoose={() => choose("grok")} />}
      {step.k === "review" && <Review r={step.r} picks={picks} onPicks={setPicks} without={without} onWithout={setWithout} busy={busy} onZip={() => choose("hermes")} onWelcome={() => (onClose(), openBringBots())} />}
      {step.k === "review" && (
        <>
          <ThinkWith {...thinks} />
          <WontCome left={step.r.left} whole={step.r.from === "file"} />
        </>
      )}
      {step.k === "done" && <Done made={step.made} onOpen={(id) => (onClose(), onOpen(id))} />}
      <p className="lc-bs-err lc-bim-err" role="alert">
        {error}
      </p>
    </Dialog>
  );
}

/** What bots that come in would think with: the model your own sessions start with where a bot can run on it, until another is picked. */
export function useImportModel() {
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const ready = useMemo(() => botModels(providers), [providers]);
  const [byHand, setByHand] = useState<string | undefined>(undefined);
  return { model: byHand ?? firstModel(startOf(settings, providers)?.agent, ready), any: ready.length > 0, onPick: setByHand };
}
export function ThinkWith({ model, any, onPick }: ReturnType<typeof useImportModel>) {
  return (
    <div className="lc-bim-with">
      <span className="lc-nb-l">Thinks with</span>
      {any ? (
        <div className="lc-nb-with">
          <ColourMarks.Provider value>
            <ModelPop label="What they think with" value={model} only={runsBots} onPick={onPick} align="start" />
          </ColourMarks.Provider>
        </div>
      ) : (
        <p className="lc-bs-warn" role="note">
          A bot runs on {BOT_RUNS_ON}, and none is ready on {os.here}. Set one up in Settings first.
        </p>
      )}
    </div>
  );
}

/** What of the whole import stays behind, whichever bots are ticked. */
export function WontCome({ left, whole }: { left: string[]; whole?: boolean }) {
  if (!left.length) return null;
  return (
    <div className="lc-bim-stays">
      <Notes label="What stays behind" whole={whole}>
        {left.map((x) => (
          <p key={x} className="lc-bim-note">
            {tr(x)}
          </p>
        ))}
      </Notes>
    </div>
  );
}

/** A short line that opens to the sentences behind it. `whole`: open from the start. */
function Notes({ label, whole, children }: { label: string; whole?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(Boolean(whole));
  return (
    <>
      <button type="button" className="lc-bim-more l-focus" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        <I.chevR size={10} />
      </button>
      <Unfold open={open} className="lc-bim-notes">
        {children}
      </Unfold>
    </>
  );
}

function Where({ found, busy, onRead, onChoose, onGrok, onMemory, onComputer }: { found: ImportFound | null; busy: boolean; onRead: (from: ImportFrom) => void; onChoose: (from: ImportFrom) => void; onGrok: () => void; onMemory: () => void; onComputer: () => void }) {
  const here = useEngine((s) => serverName(s)) ?? "this Mac";
  const card = (icon: ReactNode, name: string, line: string, go: () => void, badge?: string) => (
    <button key={name} type="button" className="lc-bim-src l-focus" disabled={busy} onClick={go}>
      <span className="lc-bim-ic">{icon}</span>
      <span className="lc-bs-tx">
        <span className="lc-bs-nm">{name}</span>
        <span className="lc-bs-ln">{line}</span>
      </span>
      {badge && <span className="lc-bim-n">{badge}</span>}
      <I.chevR size={12} className="lc-bs-go" />
    </button>
  );
  const there = found ? IMPORT_HERE.filter((a) => found[a]) : [];
  return (
    <>
      <div className="lc-bim-lead">
        <b>Where are your bots now?</b>
        <p>Liner copies them here. You see every part before anything is made.</p>
      </div>
      <div className="lc-bim-srcs">
        {there.length ? (
          card(<I.search size={18} />, `Your other apps on ${here}`, `${joinNames(there.map((a) => APPS[a].name))}. See every bot at once.`, () => onRead("here"), "Found")
        ) : (
          <div className="lc-bim-src" data-still role="status">
            <span className="lc-bim-ic">
              <I.search size={18} />
            </span>
            <span className="lc-bs-tx">
              <span className="lc-bs-nm">{`Your other apps on ${here}`}</span>
              <span className="lc-bs-ln">{found ? "No bots in OpenBot, Hermes, OpenClaw or Claude Code." : "Looking for bots…"}</span>
            </span>
          </div>
        )}
        {card(<ModelMark kind="grok" size={18} />, "Grok Bot", "In the cloud. A helper there packs your bots into one file.", onGrok)}
        {card(<I.brain size={18} />, "ChatGPT or Claude", "What it remembers about you, for a bot of yours.", onMemory)}
        {card(<I.file size={18} />, "A bot file", "A copy someone shared with you, or one you saved.", () => onChoose("file"))}
        {found && !found.hermes && card(<ModelMark kind="hermes" size={18} />, "A Hermes folder", "A .zip with its SOUL.md, memories, skills and cron.", () => onChoose("hermes"))}
        {/* A move, not a copy: said here, as the lead speaks of copies. */}
        {card(<I.server size={18} />, "Another computer of yours", "Moves them with their chats, never a copy.", onComputer)}
      </div>
      <p className="lc-bim-foot">
        <I.lock size={14} />
        Lines and text files that hold a key or a password are left out.
      </p>
    </>
  );
}

function Grok({ busy, onChoose }: { busy: boolean; onChoose: () => void }) {
  const [how, setHow] = useState(false);
  const howId = useId();
  const step = (n: number, name: string, line: string, act?: ReactNode) => (
    <li className="lc-bim-step">
      <span className="lc-bim-no" aria-hidden>
        {n}
      </span>
      <span className="lc-bs-tx">
        <span className="lc-bs-nm">{name}</span>
        <span className="lc-bs-ln">{line}</span>
        {act}
      </span>
    </li>
  );
  return (
    <>
      <div className="lc-bim-lead">
        <p>Grok Bot keeps your bots in the cloud, so a helper bot there packs them into one file for Liner.</p>
      </div>
      <ol className="lc-bim-steps">
        {step(
          1,
          "Add the helper to Grok Bot",
          `Make a new bot there called ${EXPORT_HELPER}, and give it Liner's export skill.`,
          <>
            <span className="lc-bim-acts">
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => void copyText(EXPORT_SKILL).then((ok) => ok && saidCopied("Copied", { description: "Paste it as the new bot's instructions.", duration: 3000 }))}>
                <I.copy size={14} />
                Copy the skill
              </button>
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-expanded={how} aria-controls={how ? howId : undefined} onClick={() => setHow(!how)}>
                <I.external size={14} />
                Show me how
              </button>
            </span>
            <Unfold open={how}>
              <ol id={howId} className="lc-nb-what lc-bim-how">
                {EXPORT_HOW.map((x) => (
                  <li key={x.name}>
                    <b>{x.name}</b>
                    <span>{x.line}</span>
                  </li>
                ))}
              </ol>
            </Unfold>
          </>,
        )}
        {step(2, `Tell it: “${EXPORT_ASK}”`, "It asks which bots, and whether to bring their files. Old messages stay in Grok Bot; it writes short facts as memories instead.")}
        {step(
          3,
          "Choose the file",
          "It lands in Downloads as liner-bots and a date, a .zip.",
          <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={onChoose}>
            <I.folderOpen size={14} />
            Choose file…
          </button>,
        )}
      </ol>
      <p className="lc-bim-foot">
        <I.info size={14} />
        Routines that start on an email or a webhook can't move. They come as a note to set up again.
      </p>
    </>
  );
}

/** Where the engine says it found them: a file by its name, a folder on this computer in the language on screen. */
const foundIn = inShapes([
  [/^(~\/\.hermes) on (.+)$/, (folder, here) => `${folder} on ${tr(here)}`],
  [/^((?:its folder|Claude Code's agents|the apps|OpenBot|OpenClaw) on .+)$/, (where) => tr(where, "ImportReview.where")],
]);

type Picking = { r: ImportReview; picks: number[]; onPicks: (p: number[]) => void; without: Record<number, ImportPart[]>; onWithout: (w: Record<number, ImportPart[]>) => void };

function Review({ busy, onZip, onWelcome, ...p }: Picking & { busy: boolean; onZip: () => void; onWelcome: () => void }) {
  const { r } = p;
  const hermes = r.from === "here" ? r.bots.some((b) => b.app === "hermes") : r.from === "hermes" && !/\.zip$/i.test(r.where);
  return (
    <>
      <div className="lc-bim-lead">
        <p>
          {r.from !== "here" && <>Found in {foundIn(r.where)}. </>}
          {r.from === "file" ? "Someone else may have written it: read it before you say yes." : "Tick what comes along."}
          {hermes && (
            <>
              {" "}
              <button type="button" className="lc-bs-ul l-focus" disabled={busy} onClick={onZip}>
                {r.from === "here" ? "Use a .zip of Hermes instead" : "Use a .zip instead"}
              </button>
            </>
          )}
          {r.from === "here" && (
            <>
              {" "}
              <button type="button" className="lc-bs-ul l-focus" disabled={busy} onClick={onWelcome}>
                Play the welcome
              </button>
            </>
          )}
        </p>
      </div>
      <ReviewBots {...p} />
    </>
  );
}

/** Every bot of a review, those of several apps under each app's name. `size`: their faces'. */
export function ReviewBots({ r, picks, onPicks, without, onWithout, size }: Picking & { size?: number }) {
  const row = (b: ImportBot) => {
    const out = without[b.key] ?? [];
    return <One key={b.key} id={r.id} b={b} size={size} on={picks.includes(b.key)} whole={r.from === "file"} out={out} onOut={(k) => onWithout({ ...without, [b.key]: out.includes(k) ? out.filter((x) => x !== k) : [...out, k] })} onPick={(on) => onPicks(on ? [...picks, b.key] : picks.filter((k) => k !== b.key))} />;
  };
  if (r.from !== "here") return <ul className="lc-bim-bots">{r.bots.map(row)}</ul>;
  return [...new Set(r.bots.map((b) => b.app))].map((a) => (
    <section key={a} className="lc-bim-app" aria-labelledby={`lc-bim-${a}`}>
      <h3 id={`lc-bim-${a}`}>
        {APPS[a].mark}
        {APPS[a].name}
        <span>{r.bots.filter((b) => b.app === a).length}</span>
      </h3>
      <ul className="lc-bim-bots">{r.bots.filter((b) => b.app === a).map(row)}</ul>
    </section>
  ));
}

/** One bot of a review: its tick, its face, and its parts, each opening whole under it. `whole`: all shown from the start. */
function One({ id, b, size, on, whole, out, onOut, onPick }: { /** The review it is in. */ id: string; b: ImportBot; size?: number; on: boolean; whole: boolean; /** The parts of it that stay behind. */ out: ImportPart[]; onOut: (k: ImportPart) => void; onPick: (on: boolean) => void }) {
  const body: Record<PartKey, { lines: number; body: ReactNode }> = {
    job: {
      lines: linesIn(b.job.trim() || "-"),
      body: (
        <>
          <p>{b.job.trim() || "It came without a job. It asks you for one in its chat."}</p>
          {(b.talk || b.quick?.length) && <span>{[b.talk ? "Its answers are detailed." : "", b.quick?.length ? `Quick asks: ${b.quick.join(" · ")}` : ""].filter(Boolean).join(" ")}</span>}
        </>
      ),
    },
    skills: {
      lines: linesIn(...b.skills.map((s) => s.text)),
      body: b.skills.map((s) => (
        <div key={s.name}>
          <b>{s.name}</b>
          <span>For when {s.when}</span>
          <p>{s.text}</p>
        </div>
      )),
    },
    memory: { lines: b.memory.length, body: b.memory.map((m) => <p key={m}>{m}</p>) },
    routines: {
      lines: linesIn(...b.routines.map((x) => x.what)),
      body: b.routines.map((x, i) => (
        <div key={i}>
          <b>{x.title}</b>
          <span>{kitWhenWords(x.when)}. Off until you turn it on.</span>
          <p>{x.what}</p>
        </div>
      )),
    },
    files: { lines: b.files.length, body: b.files.map((f) => <InFile key={f.name} id={id} bot={b.key} f={f} />) },
    chat: {
      lines: linesIn(...(b.chat?.last ?? []).map((l) => l.text)),
      body: b.chat && (
        <>
          <b>{b.chat.title || "Its last conversation"}</b>
          <span>{`Last written in on ${new Date(b.chat.at).toLocaleDateString(locale("en-GB"), { day: "numeric", month: "long", year: "numeric" })}. It goes on here from its last message.${b.chat.messages > b.chat.last.length ? ` These are the last ${b.chat.last.length} of ${b.chat.messages}.` : ""}`}</span>
          {b.chat.last.map((l, i) => (
            <p key={i} className="lc-bim-say">
              <b>{l.who === "you" ? "You" : b.name}</b> {l.text}
            </p>
          ))}
        </>
      ),
    },
    connections: { lines: b.connections?.length ?? 0, body: b.connections?.map((c, i) => <Link key={i} c={c} />) },
  };
  // The number in its name says already that you have one of that name.
  const warns = warnsOf(whole ? b : { ...b, was: undefined });
  const notes = warns.length + b.left.length;
  return (
    <ImportRow name={b.name} face={b.face} size={size} limit={b.limit === "shows" && !whole ? undefined : BOT_LIMITS[b.limit].name} on={on} whole={whole} parts={partsOf(b).map(({ fixed, ...p }) => ({ ...p, ...body[p.k], ...(fixed || p.k === "job" ? {} : { out: out.includes(p.k), flip: () => onOut(p.k as ImportPart) }) }))} tick={`Bring in ${b.name}`} onPick={onPick}>
      {notes > 0 && (
        <Notes label={plural(notes, "note")} whole={whole}>
          {warns.map((w) => (
            <p key={w} className="lc-bs-warn">
              {w}
            </p>
          ))}
          {b.left.map((w, i) => (
            <p key={i} className="lc-bim-note">
              {tr(w)}
            </p>
          ))}
        </Notes>
      )}
      <Said said={b.said} />
    </ImportRow>
  );
}

/** One connection a bot had: what it reaches or runs, all of it, and what has to be typed in for it. */
function Link({ c }: { c: NonNullable<ImportBot["connections"]>[number] }) {
  return (
    <div className="lc-bim-link">
      <b>{c.name}</b>
      <span className="lc-mono">{c.reaches}</span>
      <span>{[c.have ? "Already added" : c.kind === "http" ? "" : "Runs here", c.keys.length ? `Needs ${c.keys.join(", ")}` : ""].filter(Boolean).join(" · ")}</span>
    </div>
  );
}

/** What the file itself says about a bot: its writer's words, named as theirs and set apart, so none reads as an instruction of Liner's. */
function Said({ said }: { said: string[] }) {
  if (!said.length) return null;
  return (
    <blockquote className="lc-bim-said">
      {said.map((x, i) => (
        <p key={i}>
          <b>The file says:</b> “{x}”
        </p>
      ))}
    </blockquote>
  );
}

/** One file a bot brings: its name and size, and its text to read, where it is one. */
function InFile({ id, bot, f }: { id: string; bot: number; f: ImportBot["files"][number] }) {
  const [read, setRead] = useState<{ text: string; more: number } | null>(null);
  if (f.look === "closed") return <p>{`${f.name}, ${sizeWords(f.size)}. Liner can't look inside this one, for keys either.`}</p>;
  return (
    <div>
      <span>
        {`${f.name}, ${sizeWords(f.size)} `}
        <button type="button" className="lc-bs-ul l-focus" aria-expanded={read !== null} aria-label={read ? `Hide ${f.name}` : `Read ${f.name}`} onClick={() => (read ? setRead(null) : void rpc("bots.importFile", { id, bot, name: f.name }).then(setRead, (e: Error) => toast.error(e.message)))}>
          {read ? "Hide" : "Read"}
        </button>
      </span>
      <Unfold open={read !== null}>
        {read && <p>{read.text}</p>}
        {read && read.more > 0 && <span>{`And ${read.more.toLocaleString(locale("en-US"))} more characters that don't show here.`}</span>}
      </Unfold>
    </div>
  );
}

function Done({ made, onOpen }: { made: ImportedBot[]; onOpen: (id: string) => void }) {
  return (
    <MadeBots made={made} onOpen={onOpen} />
  );
}

/** The bots that came in, each with what waits for you in one line, which opens to the whole of it, and the way to its chat. */
export function MadeBots({ made, onOpen }: { made: ImportedBot[]; onOpen: (id: string) => void }) {
  const bots = useEngine((s) => s.bots) as readonly Bot[];
  return (
    <ul className="lc-bim-made">
      {made.map((b) => (
        <li key={b.id}>
          <BotFace face={b.face} who={b.id} size={26} />
          <div className="lc-bim-x">
            <b>{b.name}</b>
            {b.check.length + b.said.length ? (
              <Notes label={todoLine(b.todo)}>
                {b.check.map((c, i) => (
                  <p key={i} className="lc-bim-note">
                    {tr(c)}
                  </p>
                ))}
                <Said said={b.said} />
              </Notes>
            ) : (
              <span className="lc-bim-note">{todoLine(b.todo)}</span>
            )}
          </div>
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label={`Open ${b.name}`} disabled={!bots.some((x) => x.id === b.id)} onClick={() => onOpen(b.id)}>
            Open
          </button>
        </li>
      ))}
    </ul>
  );
}
