/*
  What a bot does in the person's apps, in its chat (contracts/src/apps.ts): the card that asks before it changes or sends something,
  the card that asks for an app, and one row, the same for every app, for what it read by itself. What a card shows is what the engine keeps to send,
  never the bot's own telling of it: its words stand apart, as what it says. A press runs exactly that, once; it says Sent only when
  the app took it, and when nobody can know it says so and does nothing more by itself. Settled, a card folds to such a row. A card that
  waits has the plain ring of every other (the owner, 2026-12-23).
*/
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { AppField } from "@contracts";
import { bridge } from "../../bridge";
import { loadItems, rpc, useEngine } from "../../engine";
import { useFreshPress } from "../../fresh-press";
import { I } from "../../icons";
import { Unfold } from "../../ui";
import { FoldsAway, useGrow } from "../leaving";
import { linesIn } from "../settings/kit-words";
import { Whole } from "../settings/Whole";
import { AppLogo } from "./AppLogo";
import { onward } from "./AppsPopUp";
import { aboutWords, appsOf, askDone, DOES, fieldsOf, lookedLines, lookedWords, offerDone, offerNow, toWords, VERB, viaGoogle, waitName, waitNote, type App, type Ask, type Offer, type Use } from "./app-words";
import { openApps } from "./open-apps";
import { toolTitle } from "./tool-title";
import { wordsOf } from "./use-apps";
import "../settings/settings.css";
import "../telegram/customers.css";
import "./apps.css";

/** Past this many lines or letters the words stand in a box of their own that scrolls and says how much there is. */
const LONG = { lines: 14, chars: 1200 };

/** After a press the engine took, how long the card waits to be told what came of it before it asks. */
const TOLD_MS = 1500;

/** After a press that ended the card, the keyboard goes on from the line it became, when it was on the card. */
function useOnward(gone: boolean) {
  const mine = useRef(false);
  useLayoutEffect(() => {
    if (gone && mine.current) ((mine.current = false), onward());
  }, [gone]);
  return mine;
}

/* ---------- It asks before it changes or sends ---------- */

export function AppAskCard({ it, threadId, who, away }: { it: Ask; threadId: string; /** The bot's name. */ who: string; /** The bot lives on another computer, and is answered there: here the card is only to read. */ away?: boolean }) {
  const done = askDone(it);
  const card = useRef<HTMLElement>(null);
  const [asked] = useState(!done);
  const [pressed, setPressed] = useState(false);
  const [failed, setFailed] = useState("");
  const [all, setAll] = useState(false);
  const fresh = useFreshPress(`${it.id}:${it.state}`);
  const mine = useOnward(Boolean(done));
  // What the engine says now is what counts, not what was pressed before it. A second try can end as the first did, in the same words and
  // before this is drawn once: the time of it tells the two apart.
  const stands = `${it.state} ${it.answeredAt ?? ""} ${it.note ?? ""}`;
  const seen = useRef(stands);
  const told = useRef(0);
  useLayoutEffect(() => {
    seen.current = stands;
    window.clearTimeout(told.current);
    setPressed(false);
    setFailed("");
  }, [stands]);
  useEffect(() => () => window.clearTimeout(told.current), []);
  const verb = VERB[it.verb];
  const unknown = it.state === "unknown";
  const going = it.state === "running" || pressed;
  // Why this press didn't go takes the place of why the last one didn't; that nobody knows whether it ran stays.
  const note = going || (failed && !unknown) ? undefined : waitNote(it);
  const { first, rest } = fieldsOf(it.fields);
  useGrow(() => card.current, `${stands} ${pressed} ${failed}`);
  const press = (yes: boolean) => {
    if (going) return;
    mine.current = true;
    setPressed(yes);
    setFailed("");
    void rpc("apps.answer", { threadId, itemId: it.id, yes, ...(yes && unknown ? { again: true as const } : {}) }).then(
      // Taken, and the card is told what came of it, mostly before this answer is in. Not told, it asks before it can be pressed again.
      () => void (seen.current === stands && (told.current = window.setTimeout(() => void loadItems(threadId, true).then(() => setPressed(false), () => setPressed(false)), TOLD_MS))),
      (e: unknown) => (setPressed(false), setFailed(wordsOf(e))),
    );
  };
  const to = toWords(it.fields);
  return (
    <>
      {/* There from the start, so what comes of a press is heard. */}
      {asked && (
        <p className="l-sr-only" role="status">
          {done ? done.text : going ? verb.going : ""}
        </p>
      )}
      {done ? (
        <AppRow apps={[it.app]} words={done.text} tone={it.state === "failed" ? "warn" : undefined} came={asked}>
          {it.fields.length > 0 && (
            <div className="lc-ccard lc-app-was">
              <Fields fields={it.fields} />
            </div>
          )}
        </AppRow>
      ) : (
        <section ref={card} {...fresh} className="lc-ccard lc-sko lc-app-card" data-asking={!going || undefined} tabIndex={-1} aria-label={`${who} asks: ${toolTitle(it.title)} with ${it.app.name}?`}>
          <div className="lc-sko-h">
            <AppLogo app={it.app} size={18} />
            <h3>{toolTitle(it.title)}</h3>
            <span className="lc-sko-n">{it.app.name}</span>
          </div>
          {it.why?.trim() && <p className="lc-sko-w lc-app-why" dir="auto">{who} says: {it.why.trim()}</p>}
          <Fields fields={first} />
          {rest.length > 0 && (
            <>
              <Unfold open={all} className="lc-app-rest">
                <Fields fields={rest} />
              </Unfold>
              <button type="button" className="lc-bk-link l-focus lc-app-see" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? "Show less" : `See everything it sends: ${rest.length} more`}
                <I.chevR size={11} />
              </button>
            </>
          )}
          {note && (
            <p className="lc-cu-src" data-tone="warn">
              <I.alert size={14} />
              <span>{note}</span>
            </p>
          )}
          {failed && (
            <p className="lc-bs-err lc-app-err" role="alert">
              {failed}
            </p>
          )}
          {away ? (
            <p className="lc-sko-w">{who} lives on another computer now, and is answered there.</p>
          ) : (
            <div className="lc-sko-a">
              <button type="button" className="lc-btn l-focus" data-kind={unknown ? "plain" : "ink"} data-size="sm" disabled={going} aria-label={!going && !unknown && it.verb === "send" && to ? `Send to ${to}` : undefined} onClick={() => press(true)}>
                {going ? verb.going : unknown ? "Try again" : verb.yes}
              </button>
              {!going && (
                <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => press(false)}>
                  {unknown ? "Leave it" : verb.no}
                </button>
              )}
            </div>
          )}
          <FoldsAway of={card} />
        </section>
      )}
    </>
  );
}

/** Each thing it would send, by its name: short ones in a row, long ones whole under their name. Nothing here is ever cut without saying so. */
function Fields({ fields }: { fields: readonly AppField[] }) {
  return (
    <dl className="lc-app-f">
      {fields.map((f, i) => {
        const lines = linesIn(f.value);
        return (
          <div key={`${f.label}:${i}`} data-long={f.long}>
            <dt>{f.label}</dt>
            <dd dir="auto">
              {f.long && (lines > LONG.lines || f.value.length > LONG.chars) ? (
                <Whole label={f.label} lines={lines} className="lc-app-text lc-app-tall">
                  {f.value}
                </Whole>
              ) : (
                <span className={f.long ? "lc-app-text" : undefined}>{f.value}</span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/* ---------- It asks for an app ---------- */

export function AppOfferCard({ it, threadId, bot, away }: { it: Offer; threadId: string; bot: { id: string; name: string }; away?: boolean }) {
  const status = useEngine((s) => s.apps);
  const now = offerNow(it, status, bot.id);
  const settled = now.state === "added" || now.state === "declined";
  const card = useRef<HTMLElement>(null);
  const [asked] = useState(!settled);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const fresh = useFreshPress(`${it.id}:${now.use}`);
  const mine = useOnward(settled);
  useEffect(() => setBusy(false), [now.state]);
  const waits = now.state === "connecting";
  useGrow(() => card.current, `${now.state} ${now.use} ${failed}`);
  const answer = (yes: boolean) => {
    mine.current = true;
    setBusy(true);
    setFailed("");
    void rpc("apps.answer", { threadId, itemId: it.id, yes }).catch((e: unknown) => (setBusy(false), setFailed(wordsOf(e))));
  };
  const line = settled ? offerDone({ ...it, state: now.state }, now.use, bot.name) : undefined;
  const changes = status.apps.find((a) => a.slug === it.app.slug)?.changes ?? "asks";
  const title = now.use ? `Let ${bot.name} use ${it.app.name}?` : `Connect ${it.app.name}`;
  const wait = waitName(status) ?? it.app.name;
  // Google's sign-in is in the browser wherever the rest can be shown.
  const inside = bridge.signIn.can() && !viaGoogle(it.app.slug);
  return (
    <>
      {asked && (
        <p className="l-sr-only" role="status">
          {line ?? ""}
        </p>
      )}
      {line ? (
        <AppRow apps={[it.app]} words={line} came={asked} />
      ) : (
        <section ref={card} {...fresh} className="lc-ccard lc-app-card lc-app-offer" data-asking={!waits || undefined} tabIndex={-1} aria-label={title}>
          <div className="lc-app-o">
            <AppLogo app={it.app} size={22} />
            <div className="lc-apps-x">
              <h3>{title}</h3>
              <small>{waits ? `Waiting for ${wait}…` : now.use ? `${DOES[changes]}.` : inside ? "Takes a minute, right here" : "Takes a minute, in your browser"}</small>
            </div>
            {!away && !waits && (
              <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} onClick={() => answer(false)}>
                Not now
              </button>
            )}
            {!away && (
              <button type="button" className="lc-btn l-focus" data-kind={waits ? "plain" : "accent"} disabled={busy} aria-haspopup={now.use ? undefined : "dialog"} onClick={() => (now.use ? answer(true) : openApps(bot.id, { app: it.app, go: true }))}>
                {now.use ? "Allow" : waits ? "Go on" : "Connect"}
              </button>
            )}
          </div>
          {it.why?.trim() && <p className="lc-sko-w lc-app-why" dir="auto">{bot.name} says: {it.why.trim()}</p>}
          {away && <p className="lc-sko-w">{bot.name} lives on another computer now, and is answered there.</p>}
          {failed && (
            <p className="lc-bs-err lc-app-err" role="alert">
              {failed}
            </p>
          )}
          <FoldsAway of={card} />
        </section>
      )}
    </>
  );
}

/* ---------- What it read or did by itself ---------- */

/**
  The one row of whatever happened in an app: the app's logo, what happened, and, where there is more to see, a chevron that opens it
  right under. Every app is said this way, one with no logo here by its letter.
*/
function AppRow({ apps, words, about, tone, came, children }: { apps: App[]; words: string; /** What it was about, cut where the row ends. */ about?: string; /** It didn't work. */ tone?: "warn"; /** In the place of a card that was answered just now. */ came?: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const row = (
    <>
      <span className="lc-app-marks">
        {apps.slice(0, MARKS).map((a) => (
          <AppLogo key={a.slug} app={a} size={14} />
        ))}
      </span>
      <span className="lc-app-did">{words}</span>
      {about && (
        <span className="lc-app-about" dir="auto" title={about}>
          {about}
        </span>
      )}
      {tone && <I.alert size={13} />}
    </>
  );
  return (
    <div className="lc-app-row" data-came={came || undefined}>
      {children ? (
        <button type="button" className="lc-app-chip l-focus" aria-expanded={open} onClick={() => setOpen(!open)}>
          {row}
          <I.chevR size={11} className="lc-sum-chev" />
        </button>
      ) : (
        <p className="lc-app-chip">{row}</p>
      )}
      {children && <Unfold open={open}>{children}</Unfold>}
    </div>
  );
}
/** How many logos stand on a row, at most. */
const MARKS = 4;

/** What it read or did by itself, one row, which says what it was about. Reads one after the other are one, which opens to that of each. */
export function AppUses({ rows }: { rows: Use[] }) {
  const apps = appsOf(rows);
  return (
    <AppRow apps={apps} words={lookedWords(rows)} about={rows.length > 1 ? undefined : aboutWords(rows[0])} tone={rows[0].ok ? undefined : "warn"}>
      {rows.length > 1 && (
        <ul className="lc-app-each">
          {lookedLines(rows).map((r) => (
            <li key={r.id}>
              {apps.length > 1 && <AppLogo app={r.app} size={13} />}
              <span className="lc-app-what">{r.did}</span>
              {r.about ? (
                <span className="lc-app-about" dir="auto" title={r.about}>
                  {r.about}
                </span>
              ) : (
                r.times > 1 && <span className="lc-app-n">{r.times} times</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </AppRow>
  );
}
