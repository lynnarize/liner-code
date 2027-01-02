/*
  What the switch Always on asks as it is turned on (contracts/src/always-on.ts): "Keep Social on?", in one pop-up that says where the bot
  goes and what goes along, for all your bots or for this one, with the keys that go for the first time by name. Where something is missing
  it asks for that one thing in its place, and for nothing else: a computer first (Ways, which Where bots live has too), a plan that can stay
  on, or a sign-in to the one tool this bot thinks with. Where one that goes thinks with a key, one tick keeps the keys there, so a restart of that
  computer doesn't leave it waiting for this Mac. All my bots are all but those switched off: these go by their own switch alone. The engine says what is so (alwaysOn.plan), and is asked again as any of it changes.
  Keep on is the person's yes, and the bots go one by one from there. The rules and words are in always-words.ts.
*/
import { useCallback, useEffect, useRef, useState } from "react";
import type { AlwaysOnPlan, Bot } from "@contracts";
import { INSTABOX_HOME } from "@contracts";
import { Checkbox } from "@liner/components/checkbox/checkbox";
import { toast } from "@liner/components/toast/toast";
import { Boundary } from "../Boundary";
import { bridge } from "../bridge";
import { ColourMark } from "../colour-logos";
import { getState, readInstabox, readServers, rpcMac, takeAlwaysOn, useEngine } from "../engine";
import { I } from "../icons";
import * as os from "../os";
import { Dialog, type Done } from "../system";
import { BotsEnd, useBox } from "../settings/InstaboxParts";
import { computerOfServer, mayUse } from "../settings/environments.ts";
import { allBut, joinPlans, keepAsk, keepTick, keysWords, leavesWords, onKeys, PLAN_MONTH } from "./always-words";
import { BotFace } from "./Face";
import { keepThere } from "./keep-there";
import { useSheetGrow } from "./leaving";
import { askMove } from "./MoveBot";
import { openBotPlaces } from "./places-nav";
import { SecretsStay } from "./SecretsStay";
import { APPS_KEY, joinNames, signInHow } from "./server-words";
import { openSignIn, signInWaits, useServerSaid } from "./ServerTools";
import "./always.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** Faces the pop-up has room for beside All my bots. */
const FACES = 3;

/** The two ways to a computer that stays on, each a row that opens what the app has for it. */
export function Ways({ onInstabox, onOwn }: { onInstabox: () => void; onOwn: () => void }) {
  const account = useEngine((s) => s.instabox?.account);
  const theirs = useEngine((s) => (s.instabox?.others.length ?? 0) > 0);
  return (
    <div className="lc-ka-ways">
      <button type="button" className="lc-ka-way l-focus" onClick={onInstabox}>
        <span className="lc-ka-ic">
          <I.cloud size={20} />
        </span>
        <span className="lc-ka-tw">
          <b>{theirs ? "Use yours at Instabox" : "Make one at Instabox"}</b>
          <small>{account && account.tier !== "free" ? "On the plan you have there." : `${PLAN_MONTH} a month, paid to Instabox.`}</small>
        </span>
        <I.chevR size={14} />
      </button>
      <button type="button" className="lc-ka-way l-focus" onClick={onOwn}>
        <span className="lc-ka-ic">
          <I.server size={20} />
        </span>
        <span className="lc-ka-tw">
          <b>Use my own server</b>
          <small>One you reach over SSH.</small>
        </span>
        <I.chevR size={14} />
      </button>
    </div>
  );
}

/** The same pop-up where no switch stands to draw it: as the first bot wakes, with another computer picked for it (MainSetup.tsx), whose page is gone by then. */
const KEEP_EVENT = "lc:keep-on";
type KeepFor = Pick<Bot, "id" | "name" | "face">;
export const askKeepOn = (bot: KeepFor) => void window.dispatchEvent(new CustomEvent(KEEP_EVENT, { detail: bot }));
export function KeepHost() {
  const [bot, setBot] = useState<KeepFor | null>(null);
  useEffect(() => {
    const on = (e: Event) => setBot((e as CustomEvent<KeepFor>).detail);
    window.addEventListener(KEEP_EVENT, on);
    return () => window.removeEventListener(KEEP_EVENT, on);
  }, []);
  return (
    bot && (
      <Boundary label="Always on" quiet place="float" onClose={() => setBot(null)}>
        <KeepOn key={bot.id} bot={bot} onClose={() => setBot(null)} />
      </Boundary>
    )
  );
}

export function KeepOn({ bot, onClose }: { bot: Pick<Bot, "id" | "name" | "face">; onClose: () => void }) {
  const always = useEngine((s) => s.alwaysOn);
  const [plans, setPlans] = useState<{ one: AlwaysOnPlan; all: AlwaysOnPlan } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [all, setAll] = useState(true);
  const [busy, setBusy] = useState(false);
  const [looked, look] = useState(0);
  const again = useCallback(() => look((n) => n + 1), []);
  // What the engine knows changed (a sign-in there, another plan, a computer that was added): what is missing may be there by now.
  const now = JSON.stringify([always?.home, always?.lacks, always?.bots]);
  useEffect(() => {
    let live = true;
    const mine = getState().bots.filter((b) => !b.retired && !b.lives).length;
    const ids = allBut(getState().bots, bot.id);
    void Promise.all([rpcMac("alwaysOn.plan", { botId: bot.id }), ids.length < mine ? Promise.all(ids.map((botId) => rpcMac("alwaysOn.plan", { botId }))).then(joinPlans) : rpcMac("alwaysOn.plan", {})]).then(
      ([one, every]) => live && (setFailed(null), setPlans({ one, all: every })),
      (e: Error) => live && setFailed(e.message),
    );
    return () => void (live = false);
  }, [bot.id, now, looked]);
  const ask = plans && keepAsk(bot.id, plans.one, plans.all);
  const home = ask && ask.kind !== "none" ? ask.home : undefined;
  const box = useBox(home?.serverId);
  const server = useEngine((s) => s.servers.find((x) => x.id === home?.serverId));
  const keeps = useEngine((s) => Boolean(server && mayUse(computerOfServer(server, s.computers, s.instabox?.boxes), server).keepKeys));
  const records = useEngine((s) => s.bots);
  // Back from Instabox's page, where the plan was changed: it is asked again, and the engine tells what came of it.
  const plan = ask?.kind === "plan";
  useEffect(() => {
    if (!plan) return;
    const back = () => getState().instabox?.account && readInstabox(true);
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [plan]);
  const inside = useRef<HTMLDivElement>(null);
  useSheetGrow(inside, `${ask?.kind ?? ""}`);
  const every = ask?.kind === "go" && all ? ask.all : undefined;
  const picked = plans && (every ? plans.all : plans.one);
  // Asked only where one that goes thinks with a key and that computer doesn't keep them yet. On, unless the person said no to that themselves on its page: then it starts as they left it.
  const asks = ask?.kind === "go" && !keeps && onKeys(every ? records.filter((b) => plans!.all.go.some((g) => g.id === b.id) || b.id === bot.id) : records.filter((b) => b.id === bot.id));
  const [pick, setPick] = useState<boolean>();
  const kept = pick ?? !(server?.keepChosen === true && !keeps);
  const named = picked ? picked.gives.filter((g) => g !== APPS_KEY).length : 0;
  const tick = home && asks ? keepTick(home.name, kept, { named, ...(every ? {} : { one: bot.name }), codex: Boolean(server?.facts?.tools.some((t) => t.id === "codex" && t.installed)), here: os.here }) : undefined;
  const keep = (done: Done) => {
    if (busy || ask?.kind !== "go") return;
    setBusy(true);
    // What the tick says goes first, also when it is off: a yes to going with nothing said of the keys keeps them (engine/src/servers.ts mayKeep).
    void (asks ? rpcMac("servers.mayUse", { id: ask.home.serverId, keepKeys: kept }) : Promise.resolve(null)).then(() => (every ? keepThere(ask.home.serverId, every.map((b) => b.id)) : rpcMac("alwaysOn.on", { botId: bot.id, serverId: ask.home.serverId }).then((r) => void takeAlwaysOn(r)))).then(() => (readServers(), done()), (e) => (setBusy(false), fail(e)));
  };
  const byHand = (done: Done) => home && done(() => askMove({ bot, serverId: home.serverId, dir: "to" }));
  const anyway = (done: Done) => (
    <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={() => byHand(done)}>
      Move it anyway
    </button>
  );
  return (
    <Dialog
      onClose={onClose}
      title={`Keep ${bot.name} on?`}
      width={440}
      className="lc-keepon"
      cancel="Not now"
      aside={ask?.kind === "plan" || (ask?.kind === "go" && ask.lose && !every) ? anyway : undefined}
      primary={ask?.kind === "go" || ask?.kind === "signin" ? { label: "Keep on", onClick: keep, disabled: busy || ask.kind === "signin" } : undefined}
      actions={
        ask?.kind === "plan"
          ? () => (
              <button type="button" className="lc-btn" data-kind="accent" data-size="lg" onClick={() => bridge.openExternal(INSTABOX_HOME)}>
                See the {PLAN_MONTH} plan
              </button>
            )
          : undefined
      }
    >
      {(done) => (
        <div ref={inside} className="lc-ka">
          {failed ? (
            <p role="alert" data-tone="warn">
              {failed}
            </p>
          ) : !ask ? (
            <p role="status">Looking at what goes along…</p>
          ) : ask.kind === "none" ? (
            <>
              <p>It needs a computer that never sleeps. Its chats, memory and routines move there, and you talk to it here as always.</p>
              <Ways onInstabox={() => done(() => openBotPlaces({ add: "instabox" }))} onOwn={() => done(() => openBotPlaces({ add: true }))} />
            </>
          ) : ask.kind === "plan" ? (
            <>
              <p>
                <b>{ask.home.name}</b> is on Instabox’s free plan. It rests after about two hours, and your bots rest with it.
              </p>
              <p>Instabox’s {PLAN_MONTH} plan keeps it on day and night.</p>
            </>
          ) : ask.kind === "signin" ? (
            <>
              <p>
                It moves to <b>{ask.home.name}</b> with its chats, memory and routines.
              </p>
              <SignIn serverId={ask.home.serverId} name={ask.home.name} tool={ask.tool} bot={bot.name} onChange={again} />
            </>
          ) : (
            <>
              {box && !box.staysOn ? (
                <p>
                  It moves to <b>{ask.home.name}</b>, your cloud computer, and goes on there with {os.here} off. That one sleeps when nothing runs and wakes as you write, but its routines need {os.here} awake to wake it. Its chats, memory and routines go along. You talk to it here as always.
                </p>
              ) : box ? (
                <p>
                  It moves to <b>{ask.home.name}</b>, your cloud computer, and works there day and night. Its chats, memory and routines go along. You talk to it here as always.
                </p>
              ) : (
                <p>
                  It moves to <b>{ask.home.name}</b>, your server, and works there day and night. Its chats, memory and routines go along. You talk to it here as always.
                </p>
              )}
              {ask.waits && (
                <p role="note">
                  {ask.waits} It goes by itself once that is mended.
                </p>
              )}
              {ask.all && (
                <div className="lc-ka-ways" role="radiogroup" aria-label="Which bots">
                  <Choice on={all} onPick={() => setAll(true)} faces={ask.all} title="All my bots" note="So they can go on helping each other." />
                  <Choice on={!all} onPick={() => setAll(false)} faces={[bot]} title={`Only ${joinNames([bot.name, ...plans!.one.go.filter((b) => b.id !== bot.id).map((b) => b.name)])}`} />
                </div>
              )}
              {every && ask.others && <p>{ask.others}</p>}
              {picked && picked.gives.length > 0 && <p>{keysWords(ask.home.name, picked.gives, { many: Boolean(every) })}</p>}
              {tick && <Checkbox className="lc-gothere" checked={kept} onCheckedChange={setPick} label={tick.label} description={tick.note} />}
              {picked?.leaves?.length ? <p className="lc-ka-small">{leavesWords(picked.leaves, os.here)}</p> : null}
              {picked && <SecretsStay bots={every ? picked.go : [bot]} server={ask.home.name} />}
              <BotsEnd serverId={ask.home.serverId} />
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** One of the two to pick from: who goes, by face, ringed when it is the pick. A radio, so the arrows walk them. */
function Choice({ on, onPick, faces, title, note }: { on: boolean; onPick: () => void; faces: Pick<Bot, "id" | "name" | "face">[]; title: string; note?: string }) {
  return (
    <label className="lc-ka-way" data-on={on || undefined}>
      <input type="radio" className="l-sr-only" name="lc-ka-who" checked={on} onChange={onPick} />
      <span className="lc-ka-fs" aria-hidden>
        {faces.slice(0, FACES).map((b) => (
          <BotFace key={b.id} face={b.face} who={b.id} size={26} />
        ))}
        {faces.length > FACES && <small>+{faces.length - FACES}</small>}
      </span>
      <span className="lc-ka-tw">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </span>
      <I.check size={16} className="lc-ka-ck" />
    </label>
  );
}

/** The one sign-in a bot needs there: the tool's own, opened in the Terminal on that computer. `onChange`: the computer says something else of it now. */
export function SignIn({ serverId, name, tool, bot, onChange }: { serverId: string; name: string; tool: { id: "claude" | "codex"; label: string }; bot: string; onChange?: () => void }) {
  const server = useEngine((s) => s.servers.find((x) => x.id === serverId));
  const box = useBox(serverId);
  const { said, watch } = useServerSaid(serverId);
  const t = said?.facts?.tools.find((x) => x.id === tool.id);
  const waits = signInWaits(serverId, tool.id);
  const how = `${t?.installed} ${t?.signedIn} ${t?.key}`;
  const was = useRef(how);
  useEffect(() => {
    if (was.current !== how) ((was.current = how), onChange?.());
  }, [how]);
  if (!server) return null;
  const what = t && !t.installed ? "install" : "sign-in";
  return (
    <div className="lc-ka-need">
      <ColourMark kind={tool.id} size={20} />
      <span className="lc-ka-tw">
        <b>
          Sign in to {tool.label} on {name}
        </b>
        <small role={waits ? "status" : undefined}>{waits ? signInHow(tool.id) : `${bot} thinks with it. ${os.Here}’s sign-in stays here.`}</small>
      </span>
      <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={() => void openSignIn(server.target, tool.id, what, box?.id).then((ok) => ok && watch(tool.id))}>
        {waits ? "Open it again" : what === "install" ? "Install" : "Sign in"}
      </button>
    </div>
  );
}
