/*
  Forget it anyway: a server that can't be reached, let go of for good (Where bots live, BotPlaces.tsx). What still runs there isn't
  known, so it says so, and for each bot of this Mac's that went there, or was on its way, or was made there and has a backup here, the
  person picks what becomes of the copy here: it wakes, or it is deleted. Beside each stands which copy that is and from when: its newest
  backup, or, where there is none, the one from before it moved (backup-words.ts). The engine does nothing until each one has its pick (engine/src/servers.ts forgetAnyway).
  The same is asked for a computer that was deleted at Instabox (`box`, from its page and its card): there nothing runs any more. And for one that answers but has none of these bots any more (`answers`): they were deleted there, or it was set up afresh.
*/
import { useEffect, useState } from "react";
import type { BotServer, InstaboxBox, Phone } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpcMac, useEngine } from "../engine";
import { Choice } from "../settings/LinerMcp";
import { Dialog } from "../system";
import { tokenWords, wakesFrom } from "./backup-words";
import { BotFace } from "./Face";
import { forgetAnywayWords, forgetEmptyWords, forgetGoneWords, forgetWords, moveGoes, phonesLeftWords } from "./server-words";
import { liveBots } from "./words";
import "./server-page.css";
import "./always.css";

type Pick = "here" | "delete";
const PICKS: { value: Pick; label: string }[] = [
  { value: "here", label: "Wake it here" },
  { value: "delete", label: "Delete it here" },
];

export function ForgetServer({ server, box, answers, also, onClose }: { server: BotServer; box?: InstaboxBox; /** It is there, and has none of these bots any more. */ answers?: true; /** Said first of a computer at Instabox that is there still: what becomes of it. */ also?: string; onClose: () => void }) {
  const bots = useEngine((s) => s.bots);
  const moves = useEngine((s) => s.moves);
  const mine = liveBots(bots).filter((b) => b.lives?.on === server.id).map((b) => ({ id: b.id, name: b.name, face: b.face }));
  // One made there whose move back got past being held has its copy here only in what that move brought.
  const coming = moves.filter((m) => m.serverId === server.id && m.dir === "from" && moveGoes(m) && m.at !== "freeze").flatMap((m) => m.bots ?? []);
  const backups = useEngine((s) => s.backups);
  const saved = (backups ?? []).filter((b) => b.serverId === server.id && b.at !== undefined);
  // Made there too, with a backup here: it can go on from that. One that lives here by now needs no pick.
  const backed = saved.filter((b) => !bots.some((x) => x.id === b.botId && !x.retired && !x.lives)).map((b) => ({ id: b.botId, name: b.name, face: b.face }));
  const all = [...mine, ...coming, ...backed].filter((b, i, list) => list.findIndex((x) => x.id === b.id) === i);
  const named = saved.some((b) => all.some((x) => x.id === b.botId)) ? all.map((b) => b.name) : [];
  const made = (server.bots ?? []).filter((b) => !all.some((x) => x.id === b.id)).map((b) => b.name);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const now = Date.now();
  // What a move home had brought when it stopped is newer than any backup, and wakes first.
  const brought = (id: string) => coming.some((b) => b.id === id);
  // Until this Mac's engine said what it has, nothing is said of it: a backup is not called missing unread.
  const from = (id: string) => (brought(id) ? { text: "As it was when its move here stopped", tone: undefined } : backups && wakesFrom({ at: saved.find((b) => b.botId === id)?.at, moved: bots.find((b) => b.id === id)?.lives?.at }, now));
  // Phones added there still get in, as it can't be told now. At Instabox their address goes at once.
  const [phones, setPhones] = useState<Phone[]>([]);
  useEffect(() => {
    // One that answers shuts them out as it goes.
    if (box || answers) return;
    let on = true;
    void rpcMac("phones.state", { serverId: server.id }).then((s) => on && setPhones(s.phones), () => {});
    return () => void (on = false);
  }, [server.id]);
  const left = phonesLeftWords(phones);
  const pickOf = (id: string): Pick => picks[id] ?? "here";
  // Its token went to the server and is in no backup.
  const token = (id: string) => {
    if (pickOf(id) !== "here" || brought(id)) return false;
    const [b, s] = [bots.find((x) => x.id === id), saved.find((x) => x.botId === id)];
    return s ? Boolean(s.telegram) : Boolean(b?.telegramAsk && b.customersAt);
  };
  const tokens = tokenWords(all.filter((b) => token(b.id)).map((b) => b.name));
  const forget = () => {
    setBusy(true);
    setError("");
    const kept = Object.fromEntries(all.map((b) => [b.id, pickOf(b.id)]));
    void (box ? rpcMac("instabox.forget", { id: box.id, bots: kept }) : rpcMac("servers.forget", { id: server.id, anyway: true, bots: kept })).then(
      () => (onClose(), void toast(`${server.name} forgotten`)),
      // Said here, over the picks: it may be that a backup can't be read, and the row then has the date of the one before it.
      (e: unknown) => (setBusy(false), setError(e instanceof Error ? e.message : String(e))),
    );
  };
  return (
    <Dialog onClose={onClose} locked={busy} title={box || answers ? `Forget ${server.name}?` : `Forget ${server.name} anyway?`} description={answers ? forgetEmptyWords(also ?? forgetWords(server.name, server.facts, []), server.name, all.map((b) => b.name), named) : box ? forgetGoneWords(box.name, all.length, made, named) : forgetAnywayWords(server.name, all.length, made, named)} width={520} cancel="Keep it" primary={{ label: box || answers ? "Forget it" : "Forget it anyway", onClick: forget, danger: true, disabled: busy }}>
      {left && <p className="lc-mv-l">{left}</p>}
      {all.length > 0 && (
        <ul className="lc-fgt">
          {/* Two are as soon picked one by one. */}
          {all.length > 2 && (
            <li>
              <span className="lc-fgt-n">All of them</span>
              <button type="button" className="lc-linkbtn l-focus" onClick={() => setPicks({})}>
                Wake here
              </button>
              <button type="button" className="lc-linkbtn l-focus" onClick={() => setPicks(Object.fromEntries(all.map((b) => [b.id, "delete" as const])))}>
                Delete here
              </button>
            </li>
          )}
          {all.map((b) => (
            <li key={b.id}>
              <BotFace face={b.face} who={b.id} state="asleep" size={32} />
              <span className="lc-ka-tw">
                <b>{b.name}</b>
                {from(b.id) && <small data-tone={from(b.id)!.tone}>{from(b.id)!.text}</small>}
              </span>
              <Choice label={`What becomes of ${b.name}`} value={pickOf(b.id)} options={PICKS} onPick={(v) => setPicks((p) => ({ ...p, [b.id]: v }))} />
            </li>
          ))}
        </ul>
      )}
      {tokens && <p className="lc-fgt-t">{tokens}</p>}
      {error && (
        <p className="lc-fgt-t" role="alert" data-tone="warn">
          {error}
        </p>
      )}
    </Dialog>
  );
}
