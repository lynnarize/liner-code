/*
  Knowledge, in the settings of a bot that answers customers on Telegram, in the place of Files: the files you gave it, each with
  whether customers are answered from it, the answers you gave it one by one, and a field to try it as a customer would. Nothing said
  in that field is kept or sent. What a file or an answer says goes to customers in the bot's own words, so what isn't for them is
  said on its row.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Bot, BotAnswer, BotKnowledge, CustomerTry } from "@contracts";
import { ANSWER_A_MAX, ANSWER_Q_MAX, BOT_ANSWERS_MAX } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../../engine";
import { I } from "../../icons";
import { MenuList, Pop, Row } from "../../ui";
import { FoldsAway } from "../leaving";
import { DropFiles } from "./DropFiles";
import { useInner, useLeaving } from "./inner";
import { knownLine, tryWords } from "./kit-words";
import { Leaving } from "./Leaving";
import "../telegram/connect.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export function Knowledge({ bot, inner, know, onKnow }: { bot: Bot; /** How to leave the answer being written, for the panel's back arrow. */ inner: RefObject<(() => void) | null>; know?: BotKnowledge; onKnow: (k: BotKnowledge) => void }) {
  // The answer that is open to change, or a new one.
  const [open, setOpen] = useState<BotAnswer | "new" | null>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const adder = useRef<HTMLButtonElement>(null);
  // Back on the list the focus is on what was opened, or on New where that is gone.
  const was = useRef<string | null>(null);
  useEffect(() => {
    if (!open && was.current) (document.querySelector<HTMLElement>(`[data-answer="${CSS.escape(was.current)}"] button`) ?? adder.current)?.focus();
    was.current = open === "new" ? "new" : (open?.id ?? null);
  }, [open]);
  if (open) return <Answer bot={bot} inner={inner} answer={open === "new" ? undefined : open} onKnow={onKnow} onDone={() => setOpen(null)} />;
  const remove = (a: BotAnswer) =>
    void rpc("bots.removeAnswer", { id: bot.id, answer: a.id }).then((k) => {
      onKnow(k);
      adder.current?.focus();
      toast("Removed the answer", { description: a.q, action: { label: "Undo", onClick: () => void rpc("bots.saveAnswer", { id: bot.id, q: a.q, a: a.a }).then(onKnow, fail) }, duration: 6000 });
    }, fail);
  return (
    <>
      <DropFiles bot={bot} chooser={chooser} line="Prices, rules, common questions" onAdded={() => void rpc("bots.knowledge", { id: bot.id }).then(onKnow, fail)} />
      <div className="lc-bs-sl">
        <h3 id="lc-kn-files">Files</h3>
      </div>
      {!know ? (
        <section className="lc-bs-card lc-bs-wait" role="status" aria-label="Reading what it knows" />
      ) : !know.files.length ? (
        <section className="lc-bs-card lc-bs-pad">
          <p className="lc-bs-ln">None yet. A price list or your rules, as text (.txt, .md or .csv).</p>
        </section>
      ) : (
        <ul className="lc-bs-card" aria-labelledby="lc-kn-files">
          {know.files.map((f) => {
            const line = knownLine(f);
            const theirs = f.customers !== "no";
            return (
              <li key={f.name} className="lc-bs-row">
                <span className="lc-bs-ic">
                  <I.file size={16} />
                </span>
                <span className="lc-bs-tx">
                  <span className="lc-bs-nm" title={f.name}>
                    {f.name}
                  </span>
                  <span className="lc-bs-ln" data-tone={line.tone}>
                    {line.text}
                  </span>
                </span>
                <Pop label={`What to do with ${f.name}`} width={220} triggerClass="lc-ib" trigger={<I.more size={16} />} align="end">
                  {(close) => (
                    <MenuList label={f.name}>
                      <Row rove title={theirs ? "Not for customers" : "Answer customers from it"} note={theirs ? "Only you and the bot’s own work" : undefined} icon={theirs ? <I.eyeOff size={16} /> : <I.comment size={16} />} onPick={() => (close(), void rpc("bots.fileFor", { id: bot.id, name: f.name, customers: !theirs }).then(onKnow, fail))} />
                      <Row rove title="Remove" note="Your own file stays" icon={<I.trash size={16} />} onPick={() => (close(), void rpc("bots.removeFile", { id: bot.id, name: f.name }).then(() => (onKnow({ ...know, files: know.files.filter((x) => x.name !== f.name) }), chooser.current?.focus()), fail))} />
                    </MenuList>
                  )}
                </Pop>
                <FoldsAway />
              </li>
            );
          })}
        </ul>
      )}
      <div className="lc-bs-sl">
        <h3 id="lc-kn-answers">Answers you gave</h3>
        {know && know.answers.length < BOT_ANSWERS_MAX && (
          <button ref={adder} type="button" className="lc-bs-act l-focus" aria-label="A new answer" onClick={() => setOpen("new")}>
            <I.plus size={12} />
            New
          </button>
        )}
      </div>
      {!know ? (
        <section className="lc-bs-card lc-bs-wait" role="status" aria-label="Reading its answers" />
      ) : !know.answers.length ? (
        <section className="lc-bs-card lc-bs-pad">
          <p className="lc-bs-ln">None yet. Tell {bot.name} a fact for customers in its chat, or write one here.</p>
        </section>
      ) : (
        <ul className="lc-bs-card" aria-labelledby="lc-kn-answers">
          {know.answers.map((a) => (
            <li key={a.id} className="lc-bs-row" data-answer={a.id}>
              <span className="lc-bs-ic">
                <I.comment size={16} />
              </span>
              <span className="lc-bs-tx" title={`${a.q}\n${a.a}`}>
                <span className="lc-bs-nm">{a.q}</span>
                <span className="lc-bs-ln lc-kn-a">{a.a}</span>
              </span>
              <Pop label={`What to do with: ${a.q}`} width={180} triggerClass="lc-ib" trigger={<I.more size={16} />} align="end">
                {(close) => (
                  <MenuList label="This answer">
                    <Row rove title="Edit" icon={<I.edit size={16} />} onPick={() => (close(), setOpen(a))} />
                    <Row rove title="Remove" icon={<I.trash size={16} />} onPick={() => (close(), remove(a))} />
                  </MenuList>
                )}
              </Pop>
              <FoldsAway />
            </li>
          ))}
        </ul>
      )}
      <Try bot={bot} />
    </>
  );
}

/** One answer: what a customer asks, and what to tell them. */
function Answer({ bot, inner, answer, onKnow, onDone }: { bot: Bot; inner: RefObject<(() => void) | null>; answer?: BotAnswer; onKnow: (k: BotKnowledge) => void; onDone: () => void }) {
  const [q, setQ] = useState(answer?.q ?? "");
  const [a, setA] = useState(answer?.a ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = q !== (answer?.q ?? "") || a !== (answer?.a ?? "");
  const leaving = useLeaving(changed, onDone);
  useInner(inner, leaving.leave);
  const can = Boolean(q.trim() && a.trim()) && changed && !busy;
  const save = () => {
    if (!can) return;
    setBusy(true);
    void rpc("bots.saveAnswer", { id: bot.id, ...(answer ? { answer: answer.id } : {}), q: q.trim(), a: a.trim() }).then(
      (k) => (onKnow(k), onDone()),
      (e: Error) => (setBusy(false), setError(e.message)),
    );
  };
  return (
    <form
      className="lc-bs-form"
      aria-label={answer ? "Change this answer" : "A new answer"}
      onSubmit={(e) => (e.preventDefault(), save())}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) (e.preventDefault(), e.stopPropagation(), leaving.asking ? leaving.stay() : leaving.leave());
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), save());
      }}
    >
      <label className="lc-bs-l" htmlFor="lc-kn-q">
        What a customer asks
      </label>
      <input id="lc-kn-q" className="lc-bs-in l-focus" value={q} maxLength={ANSWER_Q_MAX} autoFocus autoComplete="off" placeholder="Can you gift wrap?" onChange={(e) => (setQ(e.target.value), setError(null))} />
      <label className="lc-bs-l" htmlFor="lc-kn-a">
        What to tell them
      </label>
      <textarea id="lc-kn-a" className="lc-bs-in lc-bs-area l-focus" rows={5} value={a} maxLength={ANSWER_A_MAX} placeholder="Yes, it’s free." onChange={(e) => (setA(e.target.value), setError(null))} />
      {error && (
        <p className="lc-bs-err" role="alert">
          {error}
        </p>
      )}
      {leaving.asking ? (
        <Leaving of={leaving} what="Your answer" />
      ) : (
        <div className="lc-bs-acts">
          <span className="lc-bs-ln">Any customer may be told this.</span>
          <span className="lc-grow" />
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={leaving.leave}>
            Cancel
          </button>
          <button type="submit" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={!can}>
            Save
          </button>
        </div>
      )}
    </form>
  );
}

/** Try it as a customer: one message, answered as a customer's would be, with nothing sent and nothing kept. */
function Try({ bot }: { bot: Bot }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState<{ try: CustomerTry } | { error: string } | null>(null);
  // Only the newest one asked is shown: a slow answer to an older one is let go.
  const asked = useRef(0);
  useEffect(() => () => void (asked.current = -1), []);
  const ask = () => {
    const text = q.trim();
    if (!text || busy) return;
    const n = ++asked.current;
    setBusy(true);
    void rpc("telegram.try", { botId: bot.id, text }).then(
      (r) => n === asked.current && (setBusy(false), setGot({ try: r })),
      (e: Error) => n === asked.current && (setBusy(false), setGot({ error: e.message })),
    );
  };
  const words = got && "try" in got ? tryWords(got.try) : null;
  return (
    <>
      <div className="lc-bs-sl">
        <h3 id="lc-kn-try">Try it as a customer</h3>
      </div>
      <section className="lc-bs-card lc-kn-try" aria-labelledby="lc-kn-try">
        <form className="lc-kn-ask" onSubmit={(e) => (e.preventDefault(), ask())}>
          <input className="lc-bs-in l-focus" aria-label="Ask as a customer" value={q} maxLength={1000} autoComplete="off" placeholder="How long is shipping?" onChange={(e) => setQ(e.target.value)} />
          <button type="submit" className="lc-ib l-focus" aria-label="Ask" title="Ask" disabled={!q.trim() || busy}>
            <I.up size={16} />
          </button>
        </form>
        <div className="lc-kn-ans" role="status" data-busy={busy || undefined}>
          {busy ? (
            <p data-none>Writing a reply…</p>
          ) : got && "error" in got ? (
            <p data-none>{got.error}</p>
          ) : (
            words && (
              <>
                <p data-none={words.none}>{words.text}</p>
                {words.lines.map((l) => (
                  <span key={l} className="lc-bs-ln">
                    {l}
                  </span>
                ))}
              </>
            )
          )}
        </div>
      </section>
    </>
  );
}
