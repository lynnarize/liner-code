/*
  Files, in a bot's settings: what you gave it to read when a job needs it, as copies kept in Liner Code's own folder, dropped or
  chosen here; and what its work made, from the Library. The bot reads yours and can't change them.
*/
import { useMemo, useRef, useState } from "react";
import type { Bot, BotFile } from "@contracts";
import { BOT_FILE_MAX } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import { MenuList, Pop, Row } from "../../ui";
import { FoldsAway } from "../leaving";
import { serverName } from "../server-words";
import { agoWords, fileLine, sizeWords } from "./kit-words";
import { fileData } from "./file-data";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export function Files({ bot, list, onList }: { bot: Bot; list?: BotFile[]; onList: (l: BotFile[]) => void }) {
  const pick = useRef<HTMLInputElement>(null);
  // Where the focus goes when a file's row is gone.
  const chooser = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const runsOn = useEngine((s) => serverName(s));
  const add = async (files: File[]) => {
    if (!files.length || busy) return;
    setBusy(true);
    // One after another, each said on its own: one that is refused doesn't keep the rest out.
    for (const f of files) {
      try {
        if (f.size > BOT_FILE_MAX) throw new Error(`“${f.name}” is too big: one file is ${sizeWords(BOT_FILE_MAX)} at most.`);
        onList(await rpc("bots.addFile", { id: bot.id, name: f.name, data: await fileData(f) }));
      } catch (e) {
        fail(e);
      }
    }
    setBusy(false);
  };
  return (
    <>
      <div
        className="lc-bs-drop"
        data-over={over || undefined}
        onDragOver={(e) => (e.preventDefault(), e.stopPropagation(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => (e.preventDefault(), e.stopPropagation(), setOver(false), void add([...e.dataTransfer.files]))}
      >
        <I.push size={20} />
        <p>
          Drop files, or{" "}
          <button ref={chooser} type="button" className="lc-bs-ul l-focus" disabled={busy} onClick={() => pick.current?.click()}>
            choose
          </button>
        </p>
        <span className="lc-bs-ln" role="status">
          {busy ? "Adding…" : `Read when a job needs them. Kept on ${runsOn ?? "this Mac"}.`}
        </span>
        <input ref={pick} type="file" multiple hidden onChange={(e) => (void add([...(e.target.files ?? [])]), (e.target.value = ""))} />
      </div>
      <div className="lc-bs-sl">
        <h3 id="lc-bs-mine">From you</h3>
      </div>
      {!list ? (
        <section className="lc-bs-card lc-bs-wait" role="status" aria-label="Reading its files" />
      ) : !list.length ? (
        <section className="lc-bs-card lc-bs-pad">
          <p className="lc-bs-ln">None yet. A guide, a list or a spec that {bot.name} should know where to find.</p>
        </section>
      ) : (
        <ul className="lc-bs-card" aria-labelledby="lc-bs-mine">
          {list.map((f) => (
            <li key={f.name} className="lc-bs-row">
              <span className="lc-bs-ic">
                <I.file size={16} />
              </span>
              <span className="lc-bs-tx">
                <span className="lc-bs-nm" title={f.name}>
                  {f.name}
                </span>
                <span className="lc-bs-ln">{fileLine(f)}</span>
              </span>
              <Pop label={`What to do with ${f.name}`} width={180} triggerClass="lc-ib" trigger={<I.more size={16} />} align="end">
                {(close) => (
                  <MenuList label={f.name}>
                    <Row rove title="Remove" note="Your own file stays" icon={<I.trash size={16} />} onPick={() => (close(), void rpc("bots.removeFile", { id: bot.id, name: f.name }).then((l) => (onList(l), chooser.current?.focus()), fail))} />
                  </MenuList>
                )}
              </Pop>
              <FoldsAway />
            </li>
          ))}
        </ul>
      )}
      <Made bot={bot} />
    </>
  );
}

/** What its work made that the Library keeps, newest first: the Library's own things, so each opens there. */
function Made({ bot }: { bot: Bot }) {
  const library = useEngine((s) => s.library);
  const threads = useEngine((s) => s.threads);
  const made = useMemo(() => {
    const mine = new Set(threads.filter((t) => t.work?.botId === bot.id && !t.work.helper).map((t) => t.id));
    return (library ?? []).filter((x) => x.from && mine.has(x.from.threadId)).slice(0, 8);
  }, [library, threads, bot.id]);
  if (!made.length) return null;
  return (
    <>
      <div className="lc-bs-sl">
        <h3 id="lc-bs-made">Made by {bot.name}</h3>
        <span>Also in Library</span>
      </div>
      <ul className="lc-bs-card" aria-labelledby="lc-bs-made">
        {made.map((x) => (
          <li key={x.id} className="lc-bs-row">
            <button type="button" className="lc-bs-main l-focus" aria-label={`${x.name}, from ${x.from!.title}. Open that session`} onClick={() => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: x.from!.threadId } }))}>
              <span className="lc-bs-ic">
                <I.details size={16} />
              </span>
              <span className="lc-bs-tx">
                <span className="lc-bs-nm">{x.name}</span>
                <span className="lc-bs-ln">
                  {x.from!.title} · {agoWords(x.at)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
