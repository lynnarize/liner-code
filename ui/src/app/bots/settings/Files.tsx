/*
  Files, in a bot's settings: what you gave it to read when a job needs it, as copies kept in Liner Code's own folder, dropped or
  chosen here; and what its work made, from the Library. The bot reads yours and can't change them.
*/
import { useMemo, useRef } from "react";
import type { Bot, BotFile } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import { MenuList, Pop, Row } from "../../ui";
import { FoldsAway } from "../leaving";
import { serverName } from "../server-words";
import { agoWords, fileLine } from "./kit-words";
import { DropFiles } from "./DropFiles";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export function Files({ bot, list, onList }: { bot: Bot; list?: BotFile[]; onList: (l: BotFile[]) => void }) {
  // Where the focus goes when a file's row is gone.
  const chooser = useRef<HTMLButtonElement>(null);
  const runsOn = useEngine((s) => serverName(s));
  return (
    <>
      <DropFiles bot={bot} chooser={chooser} line={`Read when a job needs them. Kept on ${runsOn ?? "this Mac"}.`} onAdded={onList} />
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
