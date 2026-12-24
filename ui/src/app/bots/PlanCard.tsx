/*
  A plan in a bot's own chat (BotPlan), one card: who does what, a row per bot or a plain helper. While it waits for you Start and
  Not now sit in it, and an x on a row leaves that bot out (Bring back puts it in again); writing in the box asks for another plan,
  which takes its place, and the old card is one quiet line. After Start each row says how its part stands and opens its session,
  with Stop in the card, then Go on. Under the chat, by the box, Ready to land gathers what a finished plan changed (LandCard):
  each piece lands through the same Land as in its own session, and only what the button names. A plan whose rest waits for you
  counts as finished there.
*/
import { useEffect, useMemo, useState } from "react";
import type { Bot, BotPlan, BotTask, Item, RpcResult } from "@contracts";
import { rowKey } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { pressTooSoon } from "../ask-text";
import { notYet } from "../fresh-press";
import { rpc, useEngine } from "../engine";
import { tr } from "../lang.ts";
import { I, StateMark } from "../icons";
import { ColourMark } from "../colour-logos";
import { Lines } from "../ui";
import { BotFace, helperMark } from "./Face";
import { canLand, canStart, landButton, landSums, landWhat, NOTHING_IN, planHead, planNoteWords, planRows, toLand, type PlanRowView } from "./plan-words";
import { askButtons, goneNote } from "./page-words";
import { serverName } from "./server-words";
import { botById } from "./words";
import { hhmm } from "../when.ts";
import "./team.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const open = (id: string) => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id } }));

type Facts = { left: number; noCommits: boolean };
/** What Start would leave out of the copies, asked while the card waits, and again as the window comes back: you may have committed meanwhile. */
function useFacts(plan: BotPlan | undefined): Facts | null {
  const [facts, setFacts] = useState<Facts | null>(null);
  const waits = plan?.state === "asking" || plan?.state === "later";
  useEffect(() => {
    if (!plan || !waits) return;
    let live = true;
    const ask = () => void rpc("bots.plan.facts", { id: plan.id }).then((f) => live && setFacts(f), () => {});
    ask();
    window.addEventListener("focus", ask);
    return () => {
      live = false;
      window.removeEventListener("focus", ask);
    };
  }, [plan?.id, waits]);
  return facts;
}

export function PlanCard({ planId }: { planId: string }) {
  const plan = useEngine((s) => s.botPlans.find((p) => p.id === planId));
  const bots = useEngine((s) => s.bots);
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const talk = useEngine((s) => s.botTalks.find((t) => t.botId === plan?.botId));
  const project = useEngine((s) => s.projects.find((p) => p.id === plan?.projectId && !p.missing)?.name);
  const facts = useFacts(plan);
  // A press as the plan came, or the second of a double click, was meant for what stood there before it.
  const [shownAt] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => (plan ? planRows(plan, { bots, tasks, threads, talk }) : []), [plan, bots, tasks, threads, talk]);
  // Moved to another computer without it, or replaced: a line in its place, so the chat still reads in order.
  if (!plan || plan.state === "replaced") return <p className="lc-tm-line">{plan ? "An earlier plan, replaced" : "An earlier plan"}</p>;
  const lead = botById(bots, plan.botId);
  const waits = plan.state === "asking" || plan.state === "later";
  const run = (call: Promise<unknown>) => {
    setBusy(true);
    void call.catch(fail).finally(() => setBusy(false));
  };
  const note = planNoteWords(plan, facts, project, lead, talk);
  const going = plan.state === "started" && !plan.ended;
  // A bot that moved away keeps its card to read; its presses are the other computer's.
  const here = !lead?.lives;
  return (
    <section className="lc-tm-card" data-needs={plan.state === "asking" || undefined} aria-label="Who does what">
      <div className="lc-tm-head">
        <I.group size={16} />
        <h3>Who does what</h3>
        <span className="lc-tm-right">{planHead(plan, { project, rows, talk })}</span>
      </div>
      <ul className="lc-tm-rows">
        {rows.map((r) => (
          <Row key={r.key} plan={plan} r={r} lead={lead} busy={busy || !here} run={run} />
        ))}
      </ul>
      {note && (
        <p className="lc-tm-note" role={note === NOTHING_IN ? "status" : undefined}>
          {note}
        </p>
      )}
      {here && (waits || going) && (
        <div className="lc-tm-acts">
          {waits && (
            <button type="button" className="lc-btn l-focus" data-kind="ink" disabled={busy || !canStart(plan, facts, project, lead, talk)} onClick={(e) => pressTooSoon(e.detail, Date.now(), shownAt) ? notYet(e.currentTarget) : run(rpc("bots.plan.start", { id: plan.id, ...(facts?.noCommits ? { inFolder: true } : {}) }))}>
              Start
            </button>
          )}
          {plan.state === "asking" && (
            <button type="button" className="lc-btn l-focus" data-kind="plain" disabled={busy} onClick={() => run(rpc("bots.plan.later", { id: plan.id }))}>
              Not now
            </button>
          )}
          {going && !talk?.heldBy && (
            <button type="button" className="lc-btn l-focus" data-kind="plain" disabled={busy} title="Stops this plan and what bots say to each other for it. Go on carries it on." onClick={() => run(rpc("bots.talk.stop", { id: plan.botId }))}>
              Stop
            </button>
          )}
          {going && talk?.heldBy && (
            <button type="button" className="lc-btn l-focus" data-kind="ink" disabled={busy} onClick={() => run(rpc("bots.talk.goOn", { id: plan.botId }))}>
              Go on
            </button>
          )}
        </div>
      )}
    </section>
  );
}

const ACT = { back: "Bring back", again: "Try again", helper: "Use a helper" } as const;

/** Under a part whose model can't run now: which one would take its place and why it asks, with your yes to exactly that one, or the part out of the line. */
function ModelAsk({ r, busy, run }: { r: PlanRowView; busy: boolean; run: (call: Promise<unknown>) => void }) {
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const { id, ask } = r.task!;
  return (
    <div className="lc-tm-ask">
      {ask!.why === "gone" && <p>{goneNote(ask!, providers)}</p>}
      <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={() => run(rpc("bots.answerModel", { taskId: id, pick: ask!.want }))}>
        {askButtons(ask!, ask!.want, { name: r.bot?.name ?? "", settings, providers }).yes}
      </button>
      <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} aria-label={`Take ${r.title} out`} title="It doesn’t start" onClick={() => run(rpc("bots.stopTask", { taskId: id }))}>
        Take it out
      </button>
    </div>
  );
}

/** One row: its bot's face, the work and whose it is, how it stands with its mark; the row opens its session once it has one. */
function Row({ plan, r, lead, busy, run }: { plan: BotPlan; r: PlanRowView; lead: Bot | undefined; busy: boolean; run: (call: Promise<unknown>) => void }) {
  const working = r.mark === "working";
  const body = (
    <>
      {r.bot ? (
        <BotFace face={r.bot.face} who={r.bot.id} state={r.bot.paused ? "asleep" : working ? "working" : r.tone && r.mark === "needs" ? "needs" : "awake"} size={30} />
      ) : (
        <span className="lc-tm-help" aria-hidden>
          <ColourMark kind={helperMark(lead)} size={16} />
        </span>
      )}
      <span className="lc-tm-words">
        <span className="lc-tm-t">{r.title}</span>
        <span className="lc-tm-w">{r.who}</span>
      </span>
      {r.state && (
        <span className="lc-tm-s" data-tone={r.tone}>
          <span>{r.state}</span>
          {r.mark && <StateMark state={r.mark} size={14} />}
        </span>
      )}
    </>
  );
  const name = r.bot?.name ?? "the helper";
  const press = (act: "again" | "helper" | "back") => run(act === "back" ? rpc("bots.plan.row", { id: plan.id, row: r.key, out: false }) : act === "again" ? rpc("bots.plan.again", { id: plan.id, taskId: r.task!.id }) : rpc("bots.plan.toHelper", { id: plan.id, taskId: r.task!.id }));
  // One that asks has its way out beside the yes, in words, so no x hides on its row.
  const drops = r.acts.includes("drop") && !r.acts.includes("model");
  const x = r.acts.includes("out") ? { label: `Leave ${name} out`, go: () => run(rpc("bots.plan.row", { id: plan.id, row: r.key, out: true })) } : drops ? { label: `Take “${r.title}” out of the line`, go: () => run(rpc("bots.stopTask", { taskId: r.task!.id })) } : undefined;
  const row = (
    <div className="lc-tm-row" data-out={r.row.out || undefined} data-drop={drops || undefined}>
      {r.thread ? (
        <button type="button" className="lc-tm-open l-focus" aria-label={`${r.title}, ${r.who}: ${r.state}. Open its session`} onClick={() => open(r.thread!)}>
          {body}
        </button>
      ) : (
        <div className="lc-tm-open">{body}</div>
      )}
      {(["back", "again", "helper"] as const).filter((a) => r.acts.includes(a)).map((a) => (
        <button key={a} type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label={`${ACT[a]}: ${r.title}`} disabled={busy} onClick={() => press(a)}>
          {ACT[a]}
        </button>
      ))}
      {x && (
        <button type="button" className="lc-ib l-focus lc-tm-x" aria-label={x.label} title={x.label} disabled={busy} onClick={x.go}>
          <I.close size={16} />
        </button>
      )}
    </div>
  );
  return (
    <li>
      {row}
      {r.acts.includes("model") && <ModelAsk r={r} busy={busy} run={run} />}
    </li>
  );
}

type Landing = RpcResult<"bots.landing">;

/**
  Ready to land, by the box: what the bot's finished plans changed and you haven't landed, the newest plan's. It asks what each
  piece would put in your folder as it shows and after each lands; the press lands the pieces that can, one after another in the
  plan's order, and says which couldn't and why. Landed, it says so until you leave the chat.
*/
export function LandCard({ botId, items }: { botId: string; /** The chat's items: what came back says what each piece changed itself. */ items: readonly Item[] }) {
  const plans = useEngine((s) => s.botPlans);
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const projects = useEngine((s) => s.projects);
  const onServer = useEngine((s) => serverName(s));
  const first = useMemo(() => toLand(botId, plans, tasks, threads)[0], [botId, plans, tasks, threads]);
  const list = first?.list ?? [];
  const [facts, setFacts] = useState<Record<string, Landing>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ what: string; at: number } | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  // Anything that ends in the project may change the answer: it committed, or freed your folder.
  const running = threads.reduce((n, t) => n + (t.projectId === first?.plan.projectId && t.status === "running" ? 1 : 0), 0);
  const key = list.map((t) => t.id).join();
  useEffect(() => {
    if (!key || busy) return;
    let live = true;
    void Promise.all(key.split(",").map(async (taskId) => [taskId, await rpc("bots.landing", { taskId })] as const)).then((all) => live && setFacts(Object.fromEntries(all)), () => {});
    return () => void (live = false);
  }, [key, running, busy]);
  useEffect(() => setDone(null), [botId]);
  const projectOf = (t: BotTask | undefined) => projects.find((p) => p.id === t?.projectId)?.name;
  const verb = onServer ? ("Push" as const) : ("Land" as const);
  if (!first)
    return done ? (
      <section className="lc-tm-card lc-tm-land" aria-label={onServer ? "Pushed" : "Landed"}>
        <div className="lc-tm-head" role="status">
          <StateMark state="done" size={14} />
          <h3>{onServer ? "Pushed" : "Landed"} {hhmm(done.at)}</h3>
        </div>
        <p className="lc-tm-note">{done.what}</p>
      </section>
    ) : null;
  const known = list.every((t) => facts[t.id]);
  const can = canLand(list, facts);
  // A check made on top of another piece here holds that one's change too, so it counts only what it changed itself.
  const keyIn = (t: BotTask) => first.plan.rows.find((r) => t.key.startsWith(`g-${first.plan.id}-${rowKey(r)}`));
  const sums = landSums(
    list.map((t) => {
      const after = keyIn(t)?.after;
      const came = items.find((x) => x.kind === "result" && x.taskId === t.id);
      return { facts: facts[t.id], own: came?.kind === "result" ? came.files : undefined, onTop: Boolean(after && list.some((x) => x !== t && rowKey(keyIn(x) ?? { who: "bot" }) === after)) };
    }),
  );
  const blocked = known ? list.filter((t) => !can.includes(t)) : [];
  // What the person should know before the press: work read by a check that changed after.
  const notes = [...new Set(list.flatMap((t) => (facts[t.id]?.note ? [`“${t.title}”: ${tr(facts[t.id].note)}`] : [])))];
  const land = async () => {
    setBusy(true);
    setWhy(null);
    const went: BotTask[] = [];
    let stop: string | null = null;
    // In the order they wait for each other: a check lands after the work it was made on, and the engine refuses it before.
    for (const t of can) {
      try {
        await rpc("bots.land", { taskId: t.id });
        went.push(t);
      } catch (e) {
        stop = `${went.length ? `${landWhat(went, undefined).replace(/\.$/, "")} ${went.length > 1 ? "are" : "is"} in. ` : ""}“${t.title}”: ${e instanceof Error ? e.message : String(e)}`;
        break;
      }
    }
    if (went.length) setDone({ what: landWhat(went, projectOf(went[0])), at: Date.now() });
    setWhy(stop);
    setBusy(false);
  };
  const said = why ?? ([...blocked.map((t) => `“${t.title}”: ${facts[t.id].why}`), ...notes].join(" ") || null);
  return (
    <section className="lc-tm-card lc-tm-land" data-needs aria-label={onServer ? "Ready to push" : "Ready to land"}>
      <div className="lc-tm-head">
        <StateMark state="ready" size={14} />
        <h3>{onServer ? "Ready to push" : "Ready to land"}</h3>
        {known && sums.files > 0 && (
          <span className="lc-tm-right">
            {sums.files} {sums.files === 1 ? "file" : "files"} <Lines added={sums.added} removed={sums.removed} />
          </span>
        )}
      </div>
      <p className="lc-tm-note">{landWhat(list, projectOf(list[0]))}</p>
      {said && (
        <p className="lc-tm-note" data-tone="warn" role={why ? "alert" : undefined}>
          {said}
        </p>
      )}
      <div className="lc-tm-acts">
        <button type="button" className="lc-btn l-focus" data-kind="ink" disabled={busy || !known || !can.length} onClick={() => void land()}>
          {landButton(known ? can.length : list.length, list.length, verb)}
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="plain" onClick={() => list[0].threadId && window.dispatchEvent(new CustomEvent("lc:show-surface", { detail: { id: list[0].threadId, tab: "changes" } }))}>
          See the changes
        </button>
      </div>
    </section>
  );
}
