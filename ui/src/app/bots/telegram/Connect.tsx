/*
  Connecting a bot to Telegram, in a pop-up of four steps: who customers write to (your own account, or a separate bot), the Telegram
  bot @BotFather makes and its token, what is left to do in Telegram, and how it starts. Every step reads where it stands from the
  bot's own record (Bot.telegram), so closed halfway and opened again it carries on there, on any window. What Telegram says, the
  engine asks: this page only asks the engine to look again, when you come back from Telegram and while something is awaited.
  A bot that came back from its backup starts at its token, the one thing that wasn't in it, and the last step offers how it answered before (Bot.telegramHad).
  Opened once all is connected, it starts at the first step, to change who customers write to with the token it has.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Bot, KnownFile, TelegramHad, TelegramSetup, TelegramWay } from "@contracts";
import { TELEGRAM_WELCOME, TELEGRAM_WELCOME_MAX } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../../bridge";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import * as os from "../../os";
import { Dialog } from "../../system";
import { copyText, CopyIcon, NamedSwitch, useCopied } from "../../ui";
import { useSheetGrow } from "../leaving";
import { serverName } from "../server-words";
import { DropFiles } from "../settings/DropFiles";
import { addedWords } from "../settings/kit-words";
import { letterOf } from "./customer-words";
import { helloSaver, typedHello } from "./hello";
import { TelegramMark } from "./TelegramMark";
import { asBefore, asLink, BOTFATHER, canGoOn, endsAs, MODES, needsToken, seenBy, stepAt, stepHead, STEPS, stillWords, todos, told, toFinish, type Step, type Todo } from "./telegram-words";
import { TokenField } from "./TokenField";
import { Ways } from "./Ways";
import "../bots.css";
import "./connect.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** How often Telegram is asked again while Secretary Mode is off, and how often the Start link is kept from running out on screen. */
const LOOK_MS = 3_000;
const LINK_MS = 60_000;
type Mode = TelegramHad["mode"];

export function Connect({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const t = bot.telegram;
  const [step, setStep] = useState<Step>(() => (toFinish(bot) ? STEPS : stepAt(t, bot.telegramHad)));
  const [way, setWay] = useState<TelegramWay>(t?.way ?? bot.telegramHad?.way ?? "account");
  // The owner's own Start link: from the engine alone, asked again whenever this opens, and in no record of the bot's.
  const [start, setStart] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // The first message typed in the last step is saved as that step or the pop-up is left. Where it can't be, both wait: it opens again with the words in it.
  const [shown, setShown] = useState(true);
  const hello = useRef<(() => Promise<boolean>) | null>(null);
  const left = () => hello.current?.() ?? Promise.resolve(true);
  const out = () => (setShown(false), void left().then((ok) => (ok ? onClose() : setShown(true))));
  const take = (r: TelegramSetup) => (setStart(r.start), setError(null));

  const secretary = Boolean(t?.needs.includes("secretary"));
  const starting = Boolean(t?.needs.includes("start"));
  const looks = Boolean(t && t.way === way && t.needs.length) && (step === 2 || step === 3);
  useEffect(() => {
    if (!looks) return;
    let on = true;
    const look = () => void rpc("telegram.look", { botId: bot.id }).then((r) => on && take(r), (e: Error) => on && setError(e.message));
    look();
    const every = step === 2 ? (secretary ? LOOK_MS : 0) : starting ? LINK_MS : 0;
    const timer = every ? window.setInterval(look, every) : 0;
    // Back from Telegram: what was done there shows at once.
    window.addEventListener("focus", look);
    return () => ((on = false), window.clearInterval(timer), window.removeEventListener("focus", look));
  }, [bot.id, looks, step, secretary, starting]);

  // Into a step the focus goes to what it is for: the choice, the token, or what opens Telegram. As the pop-up opens the dialog does it.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    box.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  }, [step]);

  // Disconnected meanwhile in another window, or its token stopped working: a token is what is missing, and step 2 has its field.
  const noToken = !t || needsToken(t);
  useEffect(() => {
    if (noToken && step > 2) setStep(2);
  }, [noToken, step]);

  const lines = step === 2 || step === 3 ? told(step, way, t) : [];
  useSheetGrow(box, `${step} ${way} ${lines.map((l) => l.text).join()} ${error ?? ""}`);
  const changes = Boolean(t && t.way !== way);
  const next = () => {
    if (step !== 1 || !changes) return setStep((step + 1) as Step);
    // The other way with the bot it has: the engine keeps the token, so it is asked for by name of the way alone.
    setBusy(true);
    void rpc("telegram.connect", { botId: bot.id, way }).then(
      (r) => (setBusy(false), take(r), setStep(2)),
      (e: Error) => (setBusy(false), setError(e.message)),
    );
  };
  const had = asBefore(bot, way);
  // It shows everything first until the person ends here with how it answered before still picked, or picks another. What was picked is known here before the bot's record says so.
  const picked = useRef<Mode>(undefined);
  const finish = (done: () => void) => {
    if (!bot.telegramHad) return done();
    setBusy(true);
    void rpc("telegram.update", { botId: bot.id, mode: endsAs(bot, picked.current) }).then(() => (setBusy(false), done()), (e: Error) => (setBusy(false), setError(e.message)));
  };
  const { title, line } = stepHead(step, way, noToken && t ? undefined : had, !noToken);
  return (
    <Dialog
      open={shown}
      onClose={out}
      title={
        <span className="lc-tg-t">
          <TelegramMark size={20} />
          {title}
        </span>
      }
      description={line}
      className="lc-tg"
      summary={`Step ${step} of ${STEPS}`}
      actions={(done) => (
        <>
          <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" disabled={busy} onClick={() => (setError(null), step === 1 ? done() : void left().then((ok) => ok && setStep((step - 1) as Step)))}>
            {step === 1 ? "Cancel" : "Back"}
          </button>
          <button type="button" className="lc-btn" data-kind="accent" data-size="lg" disabled={busy || !canGoOn(step, way, t)} onClick={() => (step === STEPS ? finish(done) : next())}>
            {step === STEPS ? "Done" : "Next"}
          </button>
        </>
      )}
    >
      <div ref={box} className="lc-nb">
        <p className="l-sr-only" role="status">{`Step ${step} of ${STEPS}. ${title}`}</p>
        {step === 1 && <Who way={way} t={t ?? bot.telegramHad} onWay={(w) => (setWay(w), setError(null))} changes={changes && !t?.needs.length} />}
        {step === 2 && (
          <ol className="lc-nb-box lc-tg-list">
            <Todos step={2} way={way} bot={bot} />
            <li className="lc-tg-in">
              <TokenField botId={bot.id} way={way} had={t?.way === way && !noToken} words={noToken && t ? "Paste a new token" : had && !t ? "Paste its token again" : undefined} describedBy="lc-tg-told" onDone={take} onBusy={setBusy} />
            </li>
          </ol>
        )}
        {step === 3 && (
          <ol className="lc-nb-box lc-tg-list">
            <Todos step={3} way={way} bot={bot} start={starting ? start : undefined} />
          </ol>
        )}
        {(step === 2 || step === 3) && (
          <div id="lc-tg-told" className="lc-tg-told" role="status">
            {lines.map((l) => (
              <p key={l.text} data-k={l.k}>
                {l.k === "ok" ? <I.check size={14} /> : l.k === "warn" ? <I.info size={14} /> : <span className="lc-tg-spin" aria-hidden />}
                <span>{l.text}</span>
              </p>
            ))}
          </div>
        )}
        {step === 4 && t && <Starts bot={bot} hello={hello} onMode={(m) => (picked.current = m)} />}
        {error && (
          <p className="lc-bs-err" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** Step 1: the two ways, and what a customer meets with the one picked, drawn small. */
function Who({ way, t, onWay, changes }: { way: TelegramWay; t: Bot["telegram"] | TelegramHad; onWay: (w: TelegramWay) => void; /** Another than the one that answers customers now. */ changes: boolean }) {
  const bot = way === "bot";
  const seen = seenBy(way, t);
  return (
    <>
      <div className="lc-nb-box lc-sf-ways" role="radiogroup" aria-label="Who do customers write to?">
        <Ways
          name="lc-tg-way"
          first
          value={way}
          onPick={onWay}
          options={[
            { id: "account", name: "Your Telegram account", line: "They write to you, as they do now. Your name, your photo", icon: <I.person size={16} /> },
            { id: "bot", name: "A separate bot", line: "They write to a new bot you share a link to", icon: <I.robot size={16} /> },
          ]}
        />
      </div>
      <span className="lc-tg-l">Customers see</span>
      <div className="lc-tg-peek">
        <span className="lc-tg-av" data-way={way} aria-hidden>
          {letterOf(seen.name)}
        </span>
        <span className="lc-bp-tw">
          <span className="lc-bp-tn">
            {seen.name}
            {bot && <span className="lc-tg-bot">bot</span>}
          </span>
          <span className="lc-bp-ts">{seen.line}</span>
        </span>
      </div>
      {changes && <p className="lc-nb-hint">When you press Next, replies stop going the way they do now, and customers who still wait are yours to answer.</p>}
    </>
  );
}

/** What to do in Telegram, a numbered row each, with the one control it needs at its end. */
function Todos({ step, way, bot, start }: { step: 2 | 3; way: TelegramWay; bot: Bot; /** The owner's Start link, while it is still to be opened. */ start?: string }) {
  const onServer = useEngine((s) => serverName(s));
  const username = bot.telegram?.username ?? "";
  const starting = bot.telegram?.needs.includes("start") ?? false;
  // On a server there is no Vault: the token is kept in a file of its own there.
  return todos(step, way, username, onServer ? `Kept on ${onServer}` : `Kept in Vault on ${os.here}`, !starting, needsToken(bot.telegram) ? undefined : asBefore(bot, way), Boolean(bot.telegram)).map((x, i) => (
    <li key={x.name} className="lc-nb-row lc-tg-todo" data-off={x.off}>
      <span className="lc-tg-n" aria-hidden>
        {i + 1}
      </span>
      <span className="lc-bp-tw">
        <span className="lc-bp-tn">{x.name}</span>
        <span className="lc-bp-ts">{x.line}</span>
      </span>
      <Act act={x.act} username={username} start={start} needed={starting} />
    </li>
  ));
}
function Act({ act, username, start, needed }: { act: Todo["act"]; username: string; start?: string; needed: boolean }) {
  if (act === "botfather") return <OpenIt label="Open @BotFather in Telegram" url={BOTFATHER} />;
  if (act === "username") return <CopyIt label={`Copy @${username}`} text={`@${username}`} />;
  if (act === "link") return <CopyIt label={`Copy the link to @${username}`} text={`https://t.me/${username}`} />;
  if (act !== "start" || !needed) return null;
  return (
    <span className="lc-tg-acts">
      {/* For the phone, where most people have Telegram: sent there, the same link says who the owner is. */}
      {start && <CopyIcon text={asLink(start)} label="Copy your own Start link, to open on your phone" title="Copy, to open on your phone" />}
      <OpenIt label={`Open @${username} in Telegram, with your own Start link`} url={start && asLink(start)} first />
    </span>
  );
}
function OpenIt({ label, url, first }: { label: string; url?: string; first?: boolean }) {
  return (
    <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label={label} data-autofocus={first || undefined} disabled={!url} onClick={() => url && bridge.openExternal(url)}>
      Open
      <I.external size={12} />
    </button>
  );
}
/** Copy with its word, as the row has room for it; the icon turns into a tick once it is on the clipboard. */
function CopyIt({ label, text }: { label: string; text: string }) {
  const [on, mark] = useCopied();
  return (
    <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label={label} onClick={() => void copyText(text).then((ok) => ok && mark())}>
      Copy
      {on ? <I.check size={12} /> : <I.copy size={12} />}
      <span className="l-sr-only" role="status">
        {on ? "Copied" : ""}
      </span>
    </button>
  );
}

/** Step 4: how it answers, whether your phone is asked too, and the first files it answers from. Each is saved as it is picked. */
function Starts({ bot, hello, onMode }: { bot: Bot; hello: Leaves; onMode: (m: Mode) => void }) {
  const t = bot.telegram!;
  const had = asBefore(bot, t.way);
  const onServer = useEngine((s) => serverName(s));
  const [added, setAdded] = useState<string[]>([]);
  // How those stand for customers: a price list a reply can't read is said here, where it can still be put right.
  const [known, setKnown] = useState<KnownFile[]>([]);
  const add = (name: string) => (setAdded((a) => [...a.filter((x) => x !== name), name]), void rpc("bots.knowledge", { id: bot.id }).then((k) => setKnown(k.files), fail));
  const set = (p: { mode?: "show" | "self"; phone?: boolean }) => void rpc("telegram.update", { botId: bot.id, ...p }).catch(fail);
  return (
    <>
      <span className="lc-nb-l lc-tg-first" id="lc-tg-when">
        When a customer writes
      </span>
      <div className="lc-nb-box lc-tg-tight">
        <div role="radiogroup" aria-labelledby="lc-tg-when">
          <Ways name="lc-tg-mode" first value={had?.mode ?? t.mode} onPick={(mode) => (onMode(mode), set({ mode }))} options={MODES.map((m) => ({ ...m, line: m.id === "self" ? stillWords(t.always) : m.line, icon: m.id === "show" ? <I.hand size={16} /> : <I.bolt size={16} /> }))} />
        </div>
        {t.way === "bot" && <Hello bot={bot} now={t.welcome ?? TELEGRAM_WELCOME} leaves={hello} />}
        <div className="lc-nb-row lc-tg-todo">
          <I.device size={16} className="lc-wr-ic" />
          <span className="lc-bp-tw">
            <span className="lc-bp-tn">Ask me on my phone too</span>
            <span className="lc-bp-ts">@{t.username} shows you each reply</span>
          </span>
          <NamedSwitch name="Ask me on my phone too" checked={t.phone} onCheckedChange={(phone) => set({ phone })} />
        </div>
      </div>
      {had?.mode === "self" && <p className="lc-nb-hint">As it was before. It answers by itself again once you press Done.</p>}
      {/* At the bot itself the person has no chat of their own to find a customer in who wrote meanwhile. */}
      {t.way === "bot" && !onServer && <p className="lc-nb-hint">While {os.here} is off or asleep nobody is answered, and Telegram keeps what customers write for one day.</p>}
      <span className="lc-nb-l">What it answers from</span>
      <DropFiles bot={bot} words="Drop a price list or common questions, or" line={added.length ? addedWords(added, known) : "You can add more any time"} onAdded={(_, name) => add(name)} />
    </>
  );
}

/**
  The one thing that goes out before any Send: what somebody who presses Start in a separate bot is sent, at once. Said where "Nothing is
  sent until you press Send" stands, and changed there. Saved as you leave the field, as everything of this step is once it is picked,
  and with whatever closes the step, so words typed here are never lost (hello.ts); emptied, the engine puts its own back.
*/
type Leaves = RefObject<(() => Promise<boolean>) | null>;
function Hello({ bot, now, leaves }: { bot: Bot; now: string; leaves: Leaves }) {
  const [text, setText] = useState<string | null>(() => typedHello(bot.id));
  const [saver] = useState(() => helloSaver(bot.id, { save: (welcome) => rpc("telegram.update", { botId: bot.id, welcome }), saved: () => setText(null), fail }));
  const last = useRef(() => Promise.resolve(true));
  last.current = () => saver.leave(text, now);
  useEffect(() => {
    leaves.current = () => last.current();
    return () => ((leaves.current = null), void last.current());
  }, []);
  return (
    <div className="lc-nb-row lc-tg-todo lc-tg-hello">
      <I.comment size={16} className="lc-wr-ic" />
      <span className="lc-bp-tw">
        <span className="lc-bp-tn">New customers get your first message at once</span>
        {text === null ? (
          <span className="lc-bp-ts">
            “{now}”{" "}
            <button type="button" className="lc-bs-ul l-focus" aria-label="Change your first message" onClick={() => setText(now)}>
              Change
            </button>
          </span>
        ) : (
          <textarea className="lc-nb-in lc-nb-job l-focus" aria-label="First message to a new customer" rows={2} maxLength={TELEGRAM_WELCOME_MAX} value={text} autoFocus onChange={(e) => (saver.typing(), setText(e.target.value))} onBlur={() => void saver.save(text, now)} />
        )}
      </span>
    </div>
  );
}
