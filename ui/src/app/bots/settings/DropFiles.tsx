/*
  Where a bot is given files: dropped on it or chosen, copied one after another into the bot's own folder. The same in its settings
  (Files, Knowledge) and in the last step of connecting it to Telegram.
*/
import { useRef, useState, type ReactNode, type Ref } from "react";
import type { Bot, BotFile } from "@contracts";
import { BOT_FILE_MAX } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../../engine";
import { I } from "../../icons";
import { sizeWords } from "./kit-words";
import { fileData } from "./file-data";
import "./settings.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export function DropFiles({ bot, words = "Drop files, or", line, onAdded, chooser }: { bot: Bot; words?: string; /** What is under it while nothing is being added. */ line: ReactNode; /** After each one that was added: all of the bot's, and that one's name as it came. */ onAdded: (l: BotFile[], name: string) => void; /** The choose button, for where the focus goes when a file's row is gone. */ chooser?: Ref<HTMLButtonElement> }) {
  const pick = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const add = async (files: File[]) => {
    if (!files.length || busy) return;
    setBusy(true);
    // One after another, each said on its own: one that is refused doesn't keep the rest out.
    for (const f of files) {
      try {
        if (f.size > BOT_FILE_MAX) throw new Error(`“${f.name}” is too big: one file is ${sizeWords(BOT_FILE_MAX)} at most.`);
        onAdded(await rpc("bots.addFile", { id: bot.id, name: f.name, data: await fileData(f) }), f.name);
      } catch (e) {
        fail(e);
      }
    }
    setBusy(false);
  };
  return (
    <div
      className="lc-bs-drop"
      data-over={over || undefined}
      onDragOver={(e) => (e.preventDefault(), e.stopPropagation(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => (e.preventDefault(), e.stopPropagation(), setOver(false), void add([...e.dataTransfer.files]))}
    >
      <I.push size={20} />
      <p>
        {words}{" "}
        <button ref={chooser} type="button" className="lc-bs-ul l-focus" disabled={busy} onClick={() => pick.current?.click()}>
          choose
        </button>
      </p>
      <span className="lc-bs-ln" role="status">
        {busy ? "Adding…" : line}
      </span>
      <input ref={pick} type="file" multiple hidden onChange={(e) => (void add([...(e.target.files ?? [])]), (e.target.value = ""))} />
    </div>
  );
}
