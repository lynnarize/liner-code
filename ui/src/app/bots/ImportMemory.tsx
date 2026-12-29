/*
  What ChatGPT or Claude remembers about you, for a bot of yours, inside the Import bots pop-up (ImportBots.tsx). Neither keeps a whole
  bot, or its memory on this computer: you copy a question to it and paste its answer here, or choose the .zip Claude exports. The lines
  are read here (engine/src/bot-imports/memory.ts), shown one by one with a tick, and only the ticked ones go to the bot you pick.
*/
import { useId, useRef, useState, type ReactNode } from "react";
import type { Bot, ImportMemory } from "@contracts";
import { IMPORT_BYTES_MAX, IMPORT_TEXT_MAX } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { tr } from "../lang.ts";
import type { DialogAction } from "../system";
import { copyText, saidCopied } from "../ui";
import { BotFace } from "./Face";
import { fileData } from "./settings/file-data";
import { plural, sizeWords } from "./settings/kit-words";
import { liveBots } from "./words";

type From = "ChatGPT" | "Claude";
/** What the person asks the other app, word for word. It goes to that app only as they paste it. */
const ASK = "List everything you remember about me, from saved memories and from past chats: facts, preferences, projects, people and how I like things done. Write one short fact on each line, starting with a dash. Leave out passwords and keys. Write nothing before or after the list.";

/** What the pop-up around draws for this source: its title, Back, foot and body. */
type FromMemory = { head: string; width: number; busy: boolean; back?: () => void; primary?: DialogAction; actions?: ReactNode; body: ReactNode };

export function useMemories({ on, onBack, onClose, onError }: { /** This source is the one shown. */ on: boolean; onBack: () => void; onClose: () => void; onError: (e: string | null) => void }): FromMemory {
  const [from, setFrom] = useState<From>("ChatGPT");
  const [text, setText] = useState("");
  const [read, setRead] = useState<ImportMemory | null>(null);
  const [off, setOff] = useState<number[]>([]);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const area = useId();
  // One that lives on another computer is given its memories there.
  const all = useEngine((s) => s.bots) as readonly Bot[];
  const bots = liveBots(all).filter((b) => !b.lives);
  const bot = bots.find((b) => b.id === picked) ?? bots[0];

  const go = async (what: () => Promise<void>) => {
    setBusy(true);
    onError(null);
    try {
      await what();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const look = (f?: File) =>
    go(async () => {
      if (f && f.size > IMPORT_BYTES_MAX) throw new Error(`That file is too big: ${sizeWords(IMPORT_BYTES_MAX)} at most.`);
      setRead(await rpc("bots.importMemory", f ? { name: f.name, data: await fileData(f) } : { text }));
      setOff([]);
    });
  const keep = read?.lines.filter((_, i) => !off.includes(i)) ?? [];
  const give = () =>
    go(async () => {
      if (!bot) return;
      const r = await rpc("bots.addMemory", { id: bot.id, lines: keep, from });
      const same = keep.length - r.added - r.full;
      toast(r.added ? `${bot.name} remembers ${plural(r.added, "more thing")}` : `Nothing new for ${bot.name}`, { description: [r.full ? `${plural(r.full, "line")} didn't fit: its memory is full.` : "", same ? `It knew ${same} already.` : ""].filter(Boolean).join(" ") || undefined, duration: 5000 });
      onClose();
    });

  const base = { width: 480, busy, back: read ? () => (onError(null), setRead(null)) : onBack, actions: <></> };
  if (!on) return { ...base, head: "", body: null };
  if (read)
    return {
      ...base,
      head: `What ${from} remembers`,
      primary: { label: `Add ${plural(keep.length, "memory", "memories")}`, disabled: busy || !keep.length || !bot, onClick: () => void give() },
      actions: undefined,
      body: (
        <>
          <div className="lc-bim-lead">
            <p>Untick what a bot shouldn't know.</p>
          </div>
          <ul className="lc-bim-lines" aria-label={`What ${from} remembers`}>
            {read.lines.map((l, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" className="lc-tick l-focus" checked={!off.includes(i)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== i) : [...off, i])} />
                  <span>{l}</span>
                </label>
              </li>
            ))}
          </ul>
          {bots.length ? (
            <fieldset className="lc-bim-who">
              <legend className="lc-nb-l">Give them to</legend>
              {bots.map((b) => (
                <label key={b.id} data-on={b.id === bot?.id || undefined}>
                  <input type="radio" className="l-focus" name={area} checked={b.id === bot?.id} onChange={() => setPicked(b.id)} />
                  <BotFace face={b.face} who={b.id} size={18} />
                  {b.name}
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="lc-bs-warn" role="note">
              You have no bot on this computer yet. Make one first, then bring these in.
            </p>
          )}
          {read.left.length > 0 && (
            <div className="lc-bim-left">
              <b>Won't come</b>
              {read.left.map((x) => (
                <span key={x}>{tr(x)}</span>
              ))}
            </div>
          )}
        </>
      ),
    };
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
  return {
    ...base,
    head: "From ChatGPT or Claude",
    primary: { label: "Read it", disabled: busy || !text.trim(), onClick: () => void look() },
    actions: undefined,
    body: (
      <>
        <div className="lc-bim-lead">
          <p>They don't let whole bots out, only what they remember about you. A bot of yours can know it too.</p>
        </div>
        <Segmented
          size="sm"
          full
          aria-label="Which app"
          value={from}
          onValueChange={setFrom}
          options={[
            { value: "ChatGPT" as From, label: "ChatGPT" },
            { value: "Claude" as From, label: "Claude" },
          ]}
        />
        <ol className="lc-bim-steps lc-bim-ask">
          {step(
            1,
            `Ask ${from}`,
            "Paste this question in a new chat there.",
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => void copyText(ASK).then((ok) => ok && saidCopied("Copied", { description: `Paste it in ${from}.`, duration: 3000 }))}>
              <I.copy size={14} />
              Copy the question
            </button>,
          )}
          {step(
            2,
            "Paste its answer",
            from === "Claude" ? "Or choose the .zip Claude's own memory export gives you." : "You see every line before a bot gets it.",
            <>
              <textarea id={area} className="lc-bs-in lc-bs-area l-focus" aria-label={`${from}'s answer`} rows={6} maxLength={IMPORT_TEXT_MAX} value={text} placeholder="- Lives in Bandung" onChange={(e) => (setText(e.target.value), onError(null))} />
              {from === "Claude" && (
                <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => file.current?.click()}>
                  <I.folderOpen size={14} />
                  Choose file…
                </button>
              )}
            </>,
          )}
        </ol>
        <input
          ref={file}
          type="file"
          accept=".zip,.md,.txt"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void look(f);
          }}
        />
        <p className="lc-bim-foot">
          <I.lock size={14} />
          It is read on this computer. Lines that hold a key or a password are left out.
        </p>
      </>
    ),
  };
}
