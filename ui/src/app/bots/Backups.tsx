/*
  Backups on this Mac, in Where bots live (BotPlaces.tsx): the row on a server's card, which says when its bots were last backed up or who has
  no new backup, and the page of the same pop-up it opens, with a row for each bot, what is in a backup and what isn't, and Back up now. The
  engine copies them by itself once a day (engine/src/bot-backups.ts); there is nothing to switch on. The row stays while the server can't be
  reached, as that is when a backup counts, and Back up now then says why it waits. Words: backup-words.ts.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { BotServer } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { readServerBots, rpc, rpcMac, takeBackups, useEngine } from "../engine";
import { I } from "../icons";
import * as os from "../os";
import { useBox } from "../settings/InstaboxParts";
import { sleeps } from "../settings/instabox-words.ts";
import { ConfirmDialog } from "../system";
import { backupHeld, backupLine, backupsLine, copiesOf, goesForGood, keysAfter, whoIsThere, type Copy } from "./backup-words";
import { BotFace } from "./Face";

/** Now, moved on each half minute: "a moment ago" and "today" are only true for so long. */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return Math.max(now, Date.now());
}

function useAsked(serverId: string, now: number) {
  const there = useEngine((s) => s.serverBots[serverId]);
  const server = useEngine((s) => s.servers.find((x) => x.id === serverId));
  const bots = useEngine((s) => s.bots);
  const backups = useEngine((s) => s.backups);
  return useMemo(() => ({ serverId, there, last: server?.bots, lastAt: server?.factsAt, bots, backups, now }), [serverId, there, server, bots, backups, now]);
}
/** Who lives on a server, and who doesn't any more though this Mac still has them. */
export function useWhoIsThere(serverId: string) {
  const asked = useAsked(serverId, useNow());
  return useMemo(() => whoIsThere(asked), [asked]);
}
/** A server's bots with what this Mac has of each; unset until its engine said. */
function useCopies(serverId: string, now: number) {
  const asked = useAsked(serverId, now);
  const linked = useEngine((s) => s.serverLinks[serverId]?.state === "connected");
  return useMemo(() => asked.backups && copiesOf({ ...asked, backups: asked.backups, linked }), [asked, linked]);
}

export function BackupsRow({ server, onOpen }: { server: BotServer; onOpen: () => void }) {
  const now = useNow();
  const list = useCopies(server.id, now);
  if (!list?.length) return null;
  const said = backupsLine(list, server.name, now);
  return (
    <button type="button" className="lc-pl-hr l-focus" data-row="" data-to="backups" onClick={onOpen}>
      <I.copy size={18} className="lc-pl-ri" />
      <span className="lc-ka-tw">
        <b>{`Backups on ${os.here}`}</b>
        <small data-tone={said.tone}>{said.text}</small>
      </span>
      <I.chevR size={14} />
    </button>
  );
}

export function BackupsPage({ id, name }: { id: string; name: string }) {
  const link = useEngine((s) => s.serverLinks[id]);
  const box = useBox(id);
  const now = useNow();
  const list = useCopies(id, now);
  const [busy, setBusy] = useState(false);
  const copying = busy || Boolean(list?.some((b) => b.copying));
  const none = Boolean(list) && !list!.some((b) => !b.gone);
  const held = link?.state === "connected" ? (none ? backupHeld(name, "none") : undefined) : backupHeld(name, box?.stands === "gone" ? "gone" : link?.resting || sleeps(box) ? "asleep" : "away");
  // The row a press took away had the keyboard: it goes on at what took its place.
  const page = useRef<HTMLDivElement>(null);
  const acted = useRef<{ id: string; at: number } | null>(null);
  useLayoutEffect(() => {
    const was = acted.current;
    if (!was || !list || list.some((b) => b.id === was.id && b.gone)) return;
    acted.current = null;
    const a = document.activeElement;
    if (a && a !== document.body && a.tagName !== "DIALOG") return;
    const can = (el: ParentNode | null | undefined, q: string) => el?.querySelector<HTMLElement>(q) ?? undefined;
    const rows = [...(page.current?.querySelectorAll(".lc-bkp-l > li") ?? [])].map((li) => can(li, "button:enabled"));
    keysAfter(rows, was.at, [can(page.current, ".lc-bkp-foot > button:enabled"), can(page.current?.closest("dialog"), ".lc-pl-back")])?.focus();
  }, [list]);
  // Pressed again while it goes it does nothing: it keeps the keyboard, so it can't be switched off for good.
  const copy = () => {
    if (copying) return;
    setBusy(true);
    // It answers once each bot was tried. What failed stands in its row, so only a call that came to nothing at all is said here.
    void rpcMac("servers.backUp", { id })
      .then(takeBackups, (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div ref={page} className="lc-bkp">
      <p>{`Once a day ${os.here} copies each bot on ${name} that changed. They keep working meanwhile.`}</p>
      {list && list.length > 0 && (
        <ul className="lc-bkp-l">
          {list.map((b, at) => {
            const said = backupLine(b, name, now);
            return (
              <li key={b.id}>
                <BotFace face={b.face} who={b.id} size={32} />
                <span className="lc-ka-tw">
                  <b>{b.name}</b>
                  <small data-tone={said.tone} role="status">
                    {said.text}
                  </small>
                </span>
                {b.gone && <GoneActs bot={b} serverId={id} off={link?.state !== "connected"} onAct={() => (acted.current = { id: b.id, at })} />}
              </li>
            );
          })}
        </ul>
      )}
      <dl>
        <dt>In a backup</dt>
        <dd>{`Chats, memory, routines, skills and files, and what customers wrote on Telegram. The last three backups are kept, on ${os.here} only.`}</dd>
        <dt>Not in it</dt>
        <dd>API keys, the Telegram token and sign-ins: you connect those again. Nor work in a project that was never pushed.</dd>
      </dl>
      <div className="lc-bkp-foot">
        <span>{held}</span>
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" disabled={Boolean(held) || !list?.length} aria-disabled={copying || undefined} aria-busy={copying || undefined} onClick={copy}>
          {copying ? "Copying…" : list?.some((b) => b.error && !b.gone) ? "Try again" : "Back up now"}
        </button>
      </div>
    </div>
  );
}

/** For a bot its server doesn't have any more: awake here from what this Mac has of it, or gone from here too, which it asks first. */
function GoneActs({ bot: b, serverId, off, onAct }: { bot: Copy; serverId: string; /** Its server can't say now that it doesn't run it, and neither is done before it does. */ off: boolean; onAct: () => void }) {
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const act = (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    onAct();
    void work()
      // It may be there after all, or was settled in another window: the row then says how it stands.
      .catch((e: unknown) => (readServerBots(serverId), toast.error(e instanceof Error ? e.message : String(e))))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label={`Wake ${b.name} here`} disabled={off} aria-disabled={busy || undefined} onClick={() => act(() => rpcMac("servers.wakeHere", { botId: b.id }))}>
        Wake it here
      </button>
      <button type="button" className="lc-ib l-focus" aria-label={`Delete ${b.name} here`} title="Delete it here" disabled={off} aria-disabled={busy || undefined} onClick={() => !busy && setSure(true)}>
        <I.trash size={16} />
      </button>
      {sure && <ConfirmDialog title={`Delete ${b.name}?`} description={goesForGood({ chat: b.moved !== undefined, backups: b.at !== undefined }, os.here)} onConfirm={(done) => done(() => act(() => rpc("bots.remove", { id: b.id })))} onClose={() => setSure(false)} />}
    </>
  );
}
