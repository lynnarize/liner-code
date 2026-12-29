/*
  The person's phone (contracts/src/phone.ts, engine/src/phones.ts): its row in Where bots live, and the pop-up that adds one by a picture
  its camera is pointed at. The picture is a link with a code that works once, for ten minutes: drawn here and nowhere else (qr.ts), and
  made anew while the pop-up stays open. Once a phone came in with it the picture is gone, and another one is a press. Whoever sees the
  picture first can be the one who comes in, so a phone is marked as new until the person put the list away with it in.
  A computer at Instabox has its address from there; a server of the person's is reached through their Tailscale, or an address of their own.
  Every call is this Mac's own engine's.
*/
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Phone, PhonesState } from "@contracts";
import { bridge } from "../bridge";
import { rpcMac, useEngine } from "../engine";
import { I } from "../icons";
import { tr } from "../lang.ts";
import { useBox } from "../settings/InstaboxParts";
import { Dialog } from "../system";
import { CopyIcon } from "../ui";
import { QUIET, qr, qrPath } from "../../phone/qr";
import { andList } from "../list-words";
import { oneAsk } from "../one-ask.ts";
import { anewIn, asAddress, cameIn, LOOK_MS, mayOwn, newOnes, phoneNote, readSeen, rowNote, SEEN_KEY, withSeen } from "./phone-add";
import "../settings/environments.css";
import "./settings/settings.css";
import "./always.css";
import "./add-phone.css";

type Problem = NonNullable<PhonesState["problem"]>;
const wordsOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const seenNow = () => {
  try {
    return readSeen(localStorage.getItem(SEEN_KEY));
  } catch {
    return {};
  }
};
const saw = (serverId: string, phones: readonly Phone[]) => {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(withSeen(seenNow(), serverId, phones)));
  } catch {
    // Storage is shut: they stay marked, which is the safe way to be wrong.
  }
};

/** The row "Your phone" in Where bots live. It is about the computer the bots live on; with none there is nothing a phone could reach yet. */
export function PhoneRow() {
  const home = useEngine((s) => s.alwaysOn?.home);
  const id = home?.serverId;
  const [state, setState] = useState<PhonesState | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!id || open) return;
    let on = true;
    setState((s) => (s?.serverId === id ? s : null));
    // Asking wakes no computer and keeps none awake: one that sleeps answers with what was heard last. A phone can come in while this shows.
    const ask = oneAsk(() => rpcMac("phones.state", { serverId: id }).then((s) => void (on && setState(s))));
    const read = () => void (document.visibilityState === "visible" && ask());
    read();
    const t = window.setInterval(read, 2 * LOOK_MS);
    return () => ((on = false), window.clearInterval(t));
  }, [id, open]);
  const phones = state?.phones ?? [];
  const fresh = id ? newOnes(seenNow(), id, phones) : [];
  return (
    <section className="lc-pl-home" aria-label="Your phone">
      <div className="lc-pl-hr">
        <span className="lc-ka-ic">
          <I.device size={20} />
        </span>
        <span className="lc-ka-tw">
          <b>Your phone</b>
          <small>{home ? rowNote(phones, fresh) : "Once your bots live on a computer that stays on"}</small>
        </span>
        {home && (
          <button type="button" className="lc-btn l-focus" data-kind="plain" aria-haspopup="dialog" aria-label={phones.length ? "Your phones" : "Add your phone"} onClick={() => setOpen(true)}>
            {phones.length ? "Open" : "Add"}
          </button>
        )}
      </div>
      {open && home && <AddPhone serverId={home.serverId} name={home.name} known={phones} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** The pop-up. `known`: the phones the row had, so it opens as it will stay: on its picture where there is none yet, on the list where there is one. */
export function AddPhone({ serverId, name, known = [], onClose }: { serverId: string; name: string; known?: Phone[]; onClose: () => void }) {
  const box = useBox(serverId);
  const [state, setState] = useState<PhonesState | null>(null);
  const phones = state?.phones ?? known;
  /** What stands at the top: a picture on its way or there, why there is none, that a phone came in, or only that there can be another. */
  const [top, setTop] = useState<{ is: "rest" } | { is: "making"; slow?: true } | { is: "picture"; link: string; until: number } | { is: "problem"; problem: Problem } | { is: "came"; name: string; /** It was here before, and came in again with a new picture. */ back?: boolean }>(known.length ? { is: "rest" } : { is: "making" });
  const [own, setOwn] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [wrong, setWrong] = useState("");
  /** The phones there were as the picture was made, and which making this is: an older one's answer is let go. */
  const before = useRef<readonly Phone[]>(known);
  const turn = useRef(0);
  const live = useRef(true);
  // As the pop-up opened: closing it is what makes them seen.
  const [seen] = useState(seenNow);
  const fresh = newOnes(seen, serverId, phones);
  useEffect(() => {
    // Set here as well, since a view made twice while developing is let go once in between.
    live.current = true;
    return () => void (live.current = false);
  }, []);

  /** Whether a phone came in since the picture was made: then the picture gives way to it. */
  const came = (s: PhonesState) => {
    const one = cameIn(before.current, s.phones).at(-1);
    if (!one) return false;
    const back = before.current.some((p) => p.id === one.id);
    before.current = s.phones;
    turn.current++;
    setTop({ is: "came", name: one.name, back });
    return true;
  };
  /** Makes a picture. `quiet`: the one that shows stays until the next is there. */
  const make = useCallback(
    async (o: { quiet?: boolean; url?: string } = {}) => {
      const my = ++turn.current;
      const now = () => live.current && my === turn.current;
      if (!o.quiet) setTop({ is: "making" });
      setWrong("");
      const slow = window.setTimeout(() => now() && !o.quiet && setTop({ is: "making", slow: true }), 2_500);
      try {
        const r = await rpcMac("phones.add", { serverId, ...(o.url !== undefined ? { reach: "own" as const, url: o.url } : {}) });
        if (!now()) return;
        if ("problem" in r) return setTop({ is: "problem", problem: r.problem });
        // As of now, so a phone that came in with the picture before this one isn't taken for one of this one's.
        const s = await rpcMac("phones.state", { serverId }).catch(() => null);
        if (!now()) return;
        if (s) setState(s);
        // One that came in with the picture before this one, in the moment between.
        if (o.quiet && s && came(s)) return;
        before.current = s?.phones ?? before.current;
        if (o.url !== undefined) setOwn(null);
        setTop({ is: "picture", ...r });
      } catch (e) {
        if (now()) setTop({ is: "problem", problem: { why: "other", message: wordsOf(e) } });
      } finally {
        clearTimeout(slow);
      }
    },
    [serverId],
  );
  useEffect(() => {
    // A moment later, so a view made twice while developing makes one code, not two.
    const t = window.setTimeout(() => {
      if (!known.length) return void make();
      void rpcMac("phones.state", { serverId }).then((s) => live.current && setState(s), () => {});
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // While a picture shows: a phone that comes in with it, and a new one before its code is over. Without one the list is still looked at: a code that was shown before can be used for ten minutes.
  const picture = top.is === "picture" ? top : undefined;
  useEffect(() => {
    const ask = oneAsk(() => rpcMac("phones.state", { serverId }).then((s) => void (live.current && (setState(s), picture && came(s)))));
    const look = window.setInterval(() => {
      if (picture && Date.now() >= picture.until) return void make({ quiet: true });
      ask();
    }, LOOK_MS);
    const anew = picture && window.setTimeout(() => void make({ quiet: true }), anewIn(picture.until, Date.now()));
    return () => (window.clearInterval(look), window.clearTimeout(anew));
  }, [picture]);

  const remove = (p: Phone) => {
    setRemoving(p.id);
    setWrong("");
    void rpcMac("phones.remove", { serverId, id: p.id })
      .then(
        (s) => {
          if (!live.current) return;
          setState(s);
          before.current = s.phones;
          if (s.problem) setWrong(tr(s.problem.message));
          setTop((t) => (t.is === "came" ? { is: "rest" } : t));
          // At Instabox the picture that shows is over with it: the way in was made anew.
          if (box && picture) void make();
        },
        (e: unknown) => live.current && setWrong(wordsOf(e)),
      )
      .finally(() => live.current && setRemoving(null));
  };
  const giving = own !== null;
  const again = phones.some((p) => p.again);
  // The same again: not for one that is told to be updated first, nor while an address is being given, which has its own button.
  const mayTry = top.is === "problem" && !giving && top.problem.why !== "old";
  const send = () => own?.trim() && void make({ url: asAddress(own) });
  return (
    <Dialog
      onClose={() => (saw(serverId, phones), onClose())}
      title="Your bots on your phone"
      width={500}
      actions={(done) => (
        <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="lg" onClick={() => done()}>
          Done
        </button>
      )}
      aside={
        mayOwn(Boolean(box), state?.reach, giving) && (top.is === "picture" || top.is === "problem") ? (
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="lg" onClick={() => setOwn("")}>
            Use an address of my own
          </button>
        ) : undefined
      }
    >
      {top.is === "rest" ? null : top.is === "came" ? (
        <div className="lc-aph-came" role="status">
          <I.check size={20} />
          <p>
            <b>{top.back ? `${top.name} can come in again.` : `${top.name} is added.`}</b> Your bots are open there, with every chat as it is here. Not yours? Remove it below.
          </p>
        </div>
      ) : top.is === "problem" ? (
        <div className="lc-env-panel" role="alert">
          <p>{tr(top.problem.message)}</p>
          {top.problem.command && (
            <span className="lc-env-cmd lc-aph-cmd">
              <code>{top.problem.command}</code>
              <CopyIcon text={top.problem.command} label="Copy the command" />
            </span>
          )}
          {(top.problem.link || mayTry) && (
            <div className="lc-env-panel-foot">
              {top.problem.link && (
                <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" onClick={() => bridge.openExternal(top.problem.link!)}>
                  Open its page
                </button>
              )}
              <span className="lc-grow" />
              {mayTry && (
                <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="lg" onClick={() => void make()}>
                  Try again
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="lc-aph">
          {picture ? <Picture link={picture.link} /> : <div className="lc-aph-pic" data-wait="" aria-hidden />}
          <div>
            <p role="status">{picture ? "Point your phone’s camera at this. Your bots open there, with every chat as it is here." : top.is === "making" && top.slow ? `Opening a way in to ${name}. If it sleeps, this takes up to a minute.` : "Making the picture…"}</p>
            <small>Nothing to install. The picture works once, for ten minutes.</small>
          </div>
        </div>
      )}
      {giving && (
        <form className="lc-aph-own" onSubmit={(e) => (e.preventDefault(), send())}>
          <label htmlFor="lc-aph-url">
            <b>An address of your own</b>
            <small>One you forward to Liner Code on {name}, with https. It says where to, if nothing answers there yet.</small>
          </label>
          <span>
            <input id="lc-aph-url" className="lc-bs-in l-focus" autoFocus autoComplete="off" spellCheck={false} placeholder="https://bots.example.com" value={own} onChange={(e) => setOwn(e.target.value)} />
            <button type="submit" className="lc-btn l-focus" data-kind="plain" data-size="lg" disabled={!own.trim() || top.is === "making"}>
              Use it
            </button>
          </span>
        </form>
      )}
      {phones.length > 0 && (
        <section className="lc-pl-home" aria-label="Phones that are added">
          {phones.map((p, i) => (
            <div key={p.id} className="lc-pl-hr" data-row={i ? "" : undefined}>
              <span className="lc-ka-ic">
                <I.device size={20} />
              </span>
              <span className="lc-ka-tw">
                <b>
                  {p.name}
                  {fresh.includes(p) && <span className="lc-aph-new">New</span>}
                </b>
                <small>{phoneNote(p)}</small>
              </span>
              <button type="button" className="lc-btn l-focus" data-kind="plain" aria-label={`Remove ${p.name}`} disabled={removing !== null} onClick={() => remove(p)}>
                {removing === p.id ? "Removing…" : "Remove"}
              </button>
            </div>
          ))}
        </section>
      )}
      {box && phones.length > 1 && !again && <p className="lc-aph-say">Removing one shuts the others out too, until you show each a new picture.</p>}
      {again && !picture && top.is !== "making" && <p className="lc-aph-say">The way in was made anew as a phone was removed. Make a picture and point the camera of each phone that needs it there.</p>}
      {state?.dropped?.length ? <p className="lc-aph-say">Removed as this computer was added here, since it could still come in from before: {andList(state.dropped)}.</p> : null}
      {(wrong || (state?.problem && top.is === "rest")) && (
        <p className="lc-aph-wrong" role="alert">
          {wrong || tr(state!.problem!.message)}
        </p>
      )}
      {(top.is === "rest" || top.is === "came") && (
        <button type="button" className="lc-btn l-focus lc-aph-more" data-kind="ghost" onClick={() => void make()}>
          <I.plus size={16} />
          {again ? "Make a new picture" : phones.length ? "Add another phone" : "Add a phone"}
        </button>
      )}
    </Dialog>
  );
}

/** The link as a QR code: black on white in both looks, as a camera wants it, with the empty border it needs. */
function Picture({ link }: { link: string }) {
  const m = useMemo(() => qr(link), [link]);
  const n = m.length + 2 * QUIET;
  return (
    <svg className="lc-aph-pic" viewBox={`${-QUIET} ${-QUIET} ${n} ${n}`} role="img" aria-label="The picture for your phone’s camera" shapeRendering="crispEdges">
      <path d={qrPath(m)} fill="#111" />
    </svg>
  );
}
