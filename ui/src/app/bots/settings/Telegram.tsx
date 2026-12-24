/*
  Telegram, in a bot's settings, once a token was given: who customers write to (pressed, the pop-up of connecting opens to change it),
  whether it answers, whether a reply waits for you or an easy one goes by itself, your phone, and what always comes to you. While
  Telegram can't be read, or something in it is still to be done, that stands on top with what puts it right. At the end,
  Disconnect, which asks once and says what happens to the customers' chats. A bot with no Telegram has no such page: its row opens
  the pop-up (BotSettings.tsx). What is typed here and not saved, a first message or something it should always ask about, is asked
  about before anything leaves the page with it, as Knowledge does.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Bot, BotSkill, BotTelegram, RpcParams } from "@contracts";
import { TELEGRAM_MORE_LEN, TELEGRAM_MORE_MAX, TELEGRAM_WELCOME, TELEGRAM_WELCOME_MAX } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import * as os from "../../os";
import { Dialog } from "../../system";
import { NamedSwitch, Unfold } from "../../ui";
import { FoldsAway } from "../leaving";
import { serverName } from "../server-words";
import { TelegramMark } from "../telegram/TelegramMark";
import { TokenField } from "../telegram/TokenField";
import { Ways } from "../telegram/Ways";
import { useInner, useLeaving, type Leaving as Asking } from "./inner";
import { Leaving } from "./Leaving";
import { ALWAYS, ALWAYS_FIXED, answersLine, MODES, SAFE_SKILL, SELF_LINE, wayWords, wrongWith } from "../telegram/telegram-words";
import "../telegram/connect.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/** Words typed on this page: what they are, how to change them, and the question asked before they are dropped. */
type Typed = { text: string | null; put: (text: string | null) => void; asking: Asking };

export function Telegram({ bot, inner, onBack, skills, onConnect, onSkill }: { bot: Bot; /** How to leave what is typed here, for the panel's back arrow. */ inner: RefObject<(() => void) | null>; /** Back to the list of its settings. */ onBack: () => void; skills?: BotSkill[]; /** Opens the pop-up where connecting stands. */ onConnect: () => void; /** Opens one of its skills. */ onSkill: (id: string) => void }) {
  const t = bot.telegram!;
  const allPaused = useEngine((s) => Boolean(s.botsPause));
  const [leaving, setLeaving] = useState(false);
  const set = (p: Omit<RpcParams<"telegram.update">, "botId">) => void rpc("telegram.update", { botId: bot.id, ...p }).catch(fail);
  const safe = skills?.find((s) => s.name === SAFE_SKILL && s.on);
  const [hello, setHello] = useState<string | null>(null);
  const [topic, setTopic] = useState<string | null>(null);
  // Where to once nothing typed is left to ask about: back, or to the skill.
  const then = useRef<(() => void) | null>(null);
  const typedHello = t.way === "bot" && hello !== null && hello.trim() !== (t.welcome ?? TELEGRAM_WELCOME);
  const typedTopic = Boolean(topic?.trim());
  const go = () => {
    const to = then.current;
    then.current = null;
    to?.();
  };
  const topicAsks = useLeaving(typedTopic, () => (setTopic(null), go()));
  // One after the other: the second is asked about once the first is answered.
  const helloAsks = useLeaving(typedHello, () => (setHello(null), typedTopic && then.current ? topicAsks.leave() : go()));
  const leave = (to: () => void) => {
    then.current = to;
    if (typedHello) helloAsks.leave();
    else if (typedTopic) topicAsks.leave();
    else go();
  };
  useInner(inner, typedHello || typedTopic ? () => leave(onBack) : null);
  /** The same question for the field's own Escape, which leaves only the field. */
  const asks = (l: Asking): Asking => ({ asking: l.asking, leave: l.leave, stay: () => ((then.current = null), l.stay()) });
  return (
    <>
      <Wrong bot={bot} t={t} onConnect={onConnect} />
      <section className="lc-bs-card">
        <button type="button" className="lc-bs-row l-focus" aria-haspopup="dialog" onClick={onConnect}>
          <span className="lc-bs-ic">
            <TelegramMark size={18} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Customers write to</span>
            <span className="lc-bs-ln">{wayWords(t)}</span>
          </span>
          <I.chevR size={12} className="lc-bs-go" />
        </button>
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.comment size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Answer customers</span>
            <span className="lc-bs-ln">{answersLine(t, { paused: bot.paused, allPaused, name: bot.name })}</span>
          </span>
          <NamedSwitch name="Answer customers" checked={t.answers} onCheckedChange={(answers) => set({ answers })} />
        </div>
      </section>
      <div className="lc-bs-sl">
        <h3 id="lc-tg-mode">When a customer writes</h3>
      </div>
      <section className="lc-bs-card">
        <div role="radiogroup" aria-labelledby="lc-tg-mode">
          <Ways name="lc-bs-tg-mode" value={t.mode} onPick={(mode) => set({ mode })} options={MODES.map((m) => ({ ...m, line: m.id === "self" ? SELF_LINE : m.line, icon: m.id === "show" ? <I.hand size={16} /> : <I.bolt size={16} /> }))} />
        </div>
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.device size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Ask me on my phone too</span>
            <span className="lc-bs-ln" data-tone={t.phone && t.phoneTrouble ? "warn" : undefined}>
              {(t.phone && t.phoneTrouble) || `In your chat with @${t.username}`}
            </span>
          </span>
          <NamedSwitch name="Ask me on my phone too" checked={t.phone} onCheckedChange={(phone) => set({ phone })} />
        </div>
      </section>
      {/* While everything is shown first there is nothing to choose here: these are about what may go by itself. */}
      <Unfold open={t.mode === "self" || topicAsks.asking}>
        <Always bot={bot} t={t} onSet={(always) => set({ always })} typed={{ text: topic, put: setTopic, asking: asks(topicAsks) }} />
      </Unfold>
      {t.way === "bot" && <Welcome bot={bot} t={t} typed={{ text: hello, put: setHello, asking: asks(helloAsks) }} />}
      {safe && (
        <>
          <div className="lc-bs-sl">
            <h3 id="lc-tg-safe">Staying safe</h3>
          </div>
          <section className="lc-bs-card" aria-labelledby="lc-tg-safe">
            <button type="button" className="lc-bs-row l-focus" data-opens="skill" onClick={() => leave(() => onSkill(safe.id))}>
              <span className="lc-bs-ic">
                <I.shield size={16} />
              </span>
              <span className="lc-bs-tx">
                <span className="lc-bs-nm">{safe.name}</span>
                <span className="lc-bs-ln">Ignores tricks and off-topic asks</span>
              </span>
              <I.chevR size={12} className="lc-bs-go" />
            </button>
          </section>
        </>
      )}
      <section className="lc-bs-card lc-tg-end">
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.plug size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">Disconnect Telegram</span>
            <span className="lc-bs-ln">Replies to customers stop</span>
          </span>
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" aria-haspopup="dialog" aria-label="Disconnect Telegram" onClick={() => setLeaving(true)}>
            Disconnect
          </button>
        </div>
      </section>
      {leaving && <Disconnect bot={bot} t={t} onClose={() => setLeaving(false)} />}
    </>
  );
}

/** The question with where the focus goes after each answer to it: nowhere else when another question has taken it already, or the page is gone. */
const back = (l: Asking, dropped: () => void, stayed: () => void): Asking => ({ asking: l.asking, leave: () => (l.leave(), requestAnimationFrame(() => document.activeElement === document.body && dropped())), stay: () => (l.stay(), stayed()) });

/** What keeps customers from being answered now, and the one thing that puts it right: a new token, or the steps that are left. */
function Wrong({ bot, t, onConnect }: { bot: Bot; t: BotTelegram; onConnect: () => void }) {
  const wrong = wrongWith(t);
  if (!wrong) return null;
  return (
    <div className="lc-tg-wrong">
      <div className="lc-bs-note lc-bs-last" role="status">
        <I.info size={14} />
        <span>{wrong.text}</span>
        {wrong.fix === "steps" && (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-haspopup="dialog" aria-label="Go on connecting Telegram" onClick={onConnect}>
            Go on
          </button>
        )}
      </div>
      {wrong.fix === "paste" && (
        <div className="lc-tg-again">
          <TokenField botId={bot.id} way={t.way} words="Paste a new token" onDone={() => toast("The new token works", { duration: 3000 })} />
        </div>
      )}
      <FoldsAway />
    </div>
  );
}

/** What always comes to you: three kinds you may switch off, more in your own words, and two that nobody can. */
function Always({ bot, t, onSet, typed: { text, put: setText, asking } }: { bot: Bot; t: BotTelegram; onSet: (a: Partial<BotTelegram["always"]>) => void; /** What is being added. */ typed: Typed }) {
  const field = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const adding = text !== null;
  useEffect(() => {
    if (adding) field.current?.focus({ preventScroll: true });
  }, [adding]);
  const save = (more: string[]) => rpc("telegram.update", { botId: bot.id, more });
  const shut = () => (setText(null), requestAnimationFrame(() => add.current?.focus()));
  const done = () => {
    const words = (text ?? "").trim();
    if (!words) return shut();
    void save([...t.more.filter((m) => m.toLowerCase() !== words.toLowerCase()), words]).then(shut, fail);
  };
  return (
    <>
      <div className="lc-bs-sl">
        <h3 id="lc-tg-always">Always ask me about</h3>
        {t.more.length < TELEGRAM_MORE_MAX && (
          <button ref={add} type="button" className="lc-bs-act l-focus" aria-label="Add something it always asks you about" style={adding ? { visibility: "hidden" } : undefined} onClick={() => setText("")}>
            <I.plus size={12} />
            Add
          </button>
        )}
      </div>
      <section className="lc-bs-card lc-tg-rows" aria-labelledby="lc-tg-always">
        {ALWAYS.map(([k, name]) => (
          <div key={k} className="lc-bs-row">
            <span className="lc-bs-nm lc-grow">{name}</span>
            <NamedSwitch name={`Always ask me about ${name.toLowerCase()}`} checked={t.always[k]} onCheckedChange={(on) => onSet({ [k]: on })} />
          </div>
        ))}
        {t.more.map((m) => (
          <div key={m} className="lc-bs-row">
            <span className="lc-bs-nm lc-grow" title={m}>
              {m}
            </span>
            <button type="button" className="lc-ib l-focus" aria-label={`Stop asking me about ${m}`} title="Take it out" onClick={() => void save(t.more.filter((x) => x !== m)).then(() => add.current?.focus(), fail)}>
              <I.close size={16} />
            </button>
            <FoldsAway />
          </div>
        ))}
        <Unfold open={adding}>
          <div className="lc-bs-row">
            <div className="lc-bs-inline">
              <input
                ref={field}
                className="lc-bs-in l-focus"
                aria-label="What it should always ask you about"
                value={text ?? ""}
                maxLength={TELEGRAM_MORE_LEN}
                autoComplete="off"
                placeholder="Orders over 10 cups"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") (e.preventDefault(), done());
                  if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), text?.trim() ? (asking.asking ? asking.stay() : asking.leave()) : shut());
                }}
              />
              {!asking.asking && (
                <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={!text?.trim()} onClick={done}>
                  Save
                </button>
              )}
            </div>
            {asking.asking && <Leaving of={back(asking, () => (add.current ?? field.current)?.focus(), () => field.current?.focus())} what="This" />}
          </div>
        </Unfold>
        {ALWAYS_FIXED.map((name) => (
          <div key={name} className="lc-bs-row">
            <span className="lc-bs-nm lc-grow">{name}</span>
            <span className="lc-bs-ln">Always</span>
          </div>
        ))}
      </section>
    </>
  );
}

/** With a separate bot: what someone who presses Start in it is sent, at once and as it is written here. */
function Welcome({ bot, t, typed: { text, put: setText, asking } }: { bot: Bot; t: BotTelegram; typed: Typed }) {
  const now = t.welcome ?? TELEGRAM_WELCOME;
  const field = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const save = () => {
    // Emptied, the engine puts its own back.
    const welcome = text?.trim();
    if (welcome === undefined || welcome === now || busy) return;
    setBusy(true);
    void rpc("telegram.update", { botId: bot.id, welcome })
      .then(() => setText(null), fail)
      .finally(() => setBusy(false));
  };
  return (
    <>
      <div className="lc-bs-sl">
        <h3 id="lc-tg-hello">First message to a new customer</h3>
      </div>
      <section className="lc-bs-card lc-bs-pad">
        <textarea
          ref={field}
          className="lc-bs-in lc-bs-area l-focus"
          aria-labelledby="lc-tg-hello"
          rows={2}
          maxLength={TELEGRAM_WELCOME_MAX}
          value={text ?? now}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Escape" && text !== null) (e.preventDefault(), e.stopPropagation(), asking.asking ? asking.stay() : asking.leave());
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), save());
          }}
        />
        <Unfold open={text !== null && text.trim() !== now} className="lc-bs-more">
          {asking.asking ? <Leaving of={back(asking, () => field.current?.focus(), () => field.current?.focus())} what="This" /> : <div className="lc-bs-acts">
            <span className="lc-grow" />
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => setText(null)}>
              Cancel
            </button>
            <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={busy} onClick={save}>
              Save
            </button>
          </div>}
        </Unfold>
      </section>
    </>
  );
}

/** Asked once: what stops, and whether the chats kept here stay. They stay unless you say so. */
function Disconnect({ bot, t, onClose }: { bot: Bot; t: BotTelegram; onClose: () => void }) {
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const here = useEngine((s) => serverName(s)) ?? os.here;
  return (
    <Dialog
      onClose={onClose}
      title="Disconnect Telegram?"
      description={`${bot.name} stops reading and answering your customers here, and its token is deleted.${t.way === "account" ? ` In Telegram, @${t.username} stays in Chat Automation until you take it out there.` : ""}`}
      className="lc-tg"
      locked={busy}
      primary={{
        label: "Disconnect",
        danger: true,
        disabled: busy,
        onClick: (done) => {
          setBusy(true);
          void rpc("telegram.disconnect", { botId: bot.id, chats: keep ? "keep" : "delete" }).then(() => done(), (e) => (setBusy(false), fail(e)));
        },
      }}
    >
      <div className="lc-nb-box">
        <div className="lc-nb-row lc-tg-todo">
          <span className="lc-bp-tw">
            <span className="lc-bp-tn">Keep the customers’ chats</span>
            <span className="lc-bp-ts">{keep ? `They stay on ${here}, and show again if you connect again` : `Deleted from ${here} for good. Telegram keeps its own`}</span>
          </span>
          <NamedSwitch name="Keep the customers’ chats" checked={keep} onCheckedChange={setKeep} />
        </div>
      </div>
    </Dialog>
  );
}
