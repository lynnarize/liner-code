/*
  Forget it anyway: a server that can't be reached, let go of for good (Where bots live, BotPlaces.tsx). What still runs there isn't
  known, so it says so, and for each bot of this Mac's that went there, or was on its way, the person picks what becomes of the copy
  here: it wakes, or it is deleted. The engine does nothing until each one has its pick (engine/src/servers.ts forgetAnyway).
  The same is asked for a computer that was deleted at Instabox (`box`, from its page and its card): there nothing runs any more.
*/
import { useEffect, useState } from "react";
import type { BotServer, InstaboxBox, Phone } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpcMac, useEngine } from "../engine";
import { Choice } from "../settings/LinerMcp";
import { Dialog } from "../system";
import { BotFace } from "./Face";
import { forgetAnywayWords, forgetGoneWords, moveGoes, phonesLeftWords } from "./server-words";
import { liveBots } from "./words";
import "./server-page.css";

type Pick = "here" | "delete";
const PICKS: { value: Pick; label: string }[] = [
  { value: "here", label: "Wake it here" },
  { value: "delete", label: "Delete it here" },
];

export function ForgetServer({ server, box, onClose }: { server: BotServer; box?: InstaboxBox; onClose: () => void }) {
  const bots = useEngine((s) => s.bots);
  const moves = useEngine((s) => s.moves);
  const mine = liveBots(bots).filter((b) => b.lives?.on === server.id).map((b) => ({ id: b.id, name: b.name, face: b.face }));
  // One made there whose move back got past being held has its copy here only in what that move brought.
  const coming = moves.filter((m) => m.serverId === server.id && m.dir === "from" && moveGoes(m) && m.at !== "freeze").flatMap((m) => m.bots ?? []);
  const all = [...mine, ...coming.filter((b, i) => !mine.some((x) => x.id === b.id) && coming.findIndex((x) => x.id === b.id) === i)];
  const made = (server.bots ?? []).filter((b) => !all.some((x) => x.id === b.id)).map((b) => b.name);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [busy, setBusy] = useState(false);
  // Phones added there still get in, as it can't be told now. At Instabox their address goes at once.
  const [phones, setPhones] = useState<Phone[]>([]);
  useEffect(() => {
    if (box) return;
    let on = true;
    void rpcMac("phones.state", { serverId: server.id }).then((s) => on && setPhones(s.phones), () => {});
    return () => void (on = false);
  }, [server.id]);
  const left = phonesLeftWords(phones);
  const pickOf = (id: string): Pick => picks[id] ?? "here";
  const forget = () => {
    setBusy(true);
    const kept = Object.fromEntries(all.map((b) => [b.id, pickOf(b.id)]));
    void (box ? rpcMac("instabox.forget", { id: box.id, bots: kept }) : rpcMac("servers.forget", { id: server.id, anyway: true, bots: kept })).then(
      () => (onClose(), void toast(`${server.name} forgotten`)),
      (e: unknown) => (setBusy(false), void toast.error(e instanceof Error ? e.message : String(e))),
    );
  };
  return (
    <Dialog onClose={onClose} title={box ? `Forget ${box.name}?` : `Forget ${server.name} anyway?`} description={box ? forgetGoneWords(box.name, all.length, made) : forgetAnywayWords(server.name, all.length, made)} width={460} cancel="Keep it" primary={{ label: box ? "Forget it" : "Forget it anyway", onClick: forget, danger: true, disabled: busy }}>
      {left && <p className="lc-mv-l">{left}</p>}
      {all.length > 0 && (
        <ul className="lc-fgt">
          {all.length > 1 && (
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
              <BotFace face={b.face} who={b.id} state="asleep" size={22} />
              <span className="lc-fgt-n">{b.name}</span>
              <Choice label={`What becomes of ${b.name}`} value={pickOf(b.id)} options={PICKS} onPick={(v) => setPicks((p) => ({ ...p, [b.id]: v }))} />
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
