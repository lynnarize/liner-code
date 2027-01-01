/*
  New bot, in a pop-up: its face large, then a name, a face (twelve bodies and twelve colours, each a radio group the
  arrows walk, or Shuffle; a bot being changed that has an older one finds its own first), what it thinks with (a model of a tool
  bots can run on: Claude Code, Codex, OpenCode, Antigravity CLI, Liner Code Cli or an API endpoint of yours), and under Advanced its job, what it may do and, where you have a server, which of your computers it lives on
  (made there, its chat opens here with that computer's name beside it). Start from a role turns the same pop-up into the list of
  roles (contracts/src/bot-roles.ts), as wide and as high as the form was; one picked fills the form in, and Comes with names what it brings, each to read whole: its
  job, its skill or skills, and a routine that arrives switched off. Enter in the name makes the bot, and its chat opens. With no job it asks
  you for one in its first message. Opened on a bot (`edit`), it changes only the name and the face.
*/
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Bot, BotLimit, BotRole, ProviderInfo, ServerFacts } from "@contracts";
import { BOT_JOB_MAX, BOT_LIMITS, BOT_NAME_MAX, BOT_NAME_TAKEN, BOT_ROLES, BOT_RUNS_ON, botNamed, botNameOf, findRoles, GO_KEY, isEndpoint, LINER_CLI_PROVIDER, roleOf, ROLES_FIRST, runsBots, startOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { getState, goPlace, herePlace, readServerBots, rpc, rpcAt, rpcMac, takeAlwaysOn, useEngine } from "../engine";
import { isGo } from "../cloud-models.ts";
import { I } from "../icons";
import { everyModel } from "../model";
import { ColourMarks, ModelPop } from "../Models";
import * as os from "../os";
import { Dialog } from "../system";
import { Unfold } from "../ui";
import { BotsEnd, BotsFree, useWarnBots, wakeServer } from "../settings/InstaboxParts";
import { boxOf, homeNote, takesBots } from "../settings/instabox-words.ts";
import { ComesWith } from "./ComesWith";
import { openBotPlaces } from "./places-nav";
import { homeOf } from "./always-words";
import { BotFace } from "./Face";
import { linePicture } from "./face-bodies";
import { hop } from "./face-greet";
import { firstModel, needsSignIn } from "./first-run";
import { useSheetGrow } from "./leaving";
import { modelThere, shuffled } from "./settings/kit-words";
import { computerOfServer, mayUse } from "../settings/environments.ts";
import "./newbot.css";
import { freshFace, NEW_SHAPES, NEW_TINTS, SHAPE_NAME, swatchOf, TINT_NAME, withOwn } from "./faces";

/** The models a bot can think with, across the tools that are ready here. */
export const botModels = (providers: ProviderInfo[]) => everyModel(providers.filter(runsBots));
export { firstModel };

export function NewBot({ edit, onClose, onMade }: { edit?: Bot; onClose: () => void; onMade: (id: string) => void }) {
  const bots = useEngine((s) => s.bots);
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const ready = useMemo(() => botModels(providers), [providers]);
  const keys = useEngine((s) => s.keys);
  const start = firstModel(startOf(settings, providers)?.agent, ready, providers.filter((p) => needsSignIn(p, keys)).map((p) => p.id));
  const [name, setName] = useState(edit?.name ?? "");
  // None of your other bots' faces, those on your servers included.
  const [face, setFace] = useState(() => edit?.face ?? freshFace([...bots, ...Object.values(getState().serverBots).flat()]));
  // By the face it had when this opened, so an older one stays in reach after another is picked.
  const shapes = withOwn(NEW_SHAPES, edit?.face.shape);
  const tints = withOwn(NEW_TINTS, edit?.face.tint);
  const [model, setModelNow] = useState(start);
  // Tools found after the dialog opened (providers come in late) give it a model, until you pick one by hand.
  const [byHand, setByHand] = useState(false);
  const setModel = (ref: string) => (setByHand(true), setModelNow(ref));
  useEffect(() => {
    if (!byHand) setModelNow(start);
  }, [start]);
  const [advanced, setAdvanced] = useState(false);
  const [job, setJob] = useState("");
  const [limit, setLimit] = useState<BotLimit>("shows");
  const [busy, setBusy] = useState(false);
  // Where it lives: this window's own computer until you pick another. What tools a server has is asked as it is picked.
  const servers = useEngine((s) => s.servers);
  const links = useEngine((s) => s.serverLinks);
  // Where new bots live: the computer that keeps your bots on, else the one picked in Settings › Computers and devices, while it can be reached; else here, and it is said.
  const wanted = useEngine((s) => (s.place || edit ? undefined : s.servers.find((x) => x.id === (homeOf(s.alwaysOn)?.serverId ?? s.settings.newBotsOn))));
  // One made at Instabox sleeps when nothing runs, and is woken for a new bot: its line being down doesn't rule it out.
  const instabox = useEngine((s) => s.instabox);
  const boxAt = (id: string) => boxOf(instabox, id);
  const canGo = (id: string) => (boxAt(id) ? takesBots(boxAt(id)!) : links[id]?.state === "connected");
  const [home, setHome] = useState(() => (wanted && canGo(wanted.id) ? wanted.id : herePlace));
  // This Mac picked by hand, while your bots go to live elsewhere by themselves: this one stays, or it would be gone from here a moment later.
  const [stays, setStays] = useState(false);
  const goes = useEngine((s) => Boolean(s.alwaysOn?.home));
  const stay = (b: { id: string }) => (stays && goes && !home ? rpcMac("alwaysOn.off", { botId: b.id }).then(takeAlwaysOn, (e: Error) => void toast.error(e.message)) : undefined);
  const warn = useWarnBots(!edit && home !== herePlace ? home : undefined);
  const away = home !== herePlace;
  const there = servers.find((s) => s.id === home)?.name ?? "this Mac";
  const [facts, setFacts] = useState<ServerFacts>();
  useEffect(() => {
    setFacts(undefined);
    if (!home || !away) return;
    let on = true;
    void rpcMac("servers.facts", { id: home }).then((r) => on && setFacts(r.facts), () => {});
    return () => void (on = false);
  }, [home]);
  // Which of your keys that computer may use now (settings/environments.ts mayUse): one it hasn't got yet goes to it as the bot is made there.
  const computers = useEngine((s) => s.computers);
  const homeAt = servers.find((s) => s.id === home);
  const twin = homeAt && computerOfServer(homeAt, computers, instabox?.boxes);
  const may = mayUse(twin, homeAt);
  // In a server's own window neither is known, and a key is given from this Mac's own.
  const known = homeAt && herePlace === "";
  const noGo = useEngine((s) => !s.keys.includes(GO_KEY) && s.settings?.readGoKey !== true);
  const why = !edit && away ? modelThere(model, there, facts?.tools, { models: facts?.models, ...(known ? { may, noGo } : {}), labels: settings.endpoints }) : undefined;
  // This Mac's engine makes sure of the model there first: it gives its key and waits until that has arrived, or says why it can't run there.
  const give = () => (home && model && (isGo(model) || isEndpoint(model.split(":")[0]) || model.startsWith(`${LINER_CLI_PROVIDER}:`)) ? rpcMac("servers.mayUse", { id: home, bot: model }) : null);
  // The role it starts from, and whether the pop-up shows the list of them now. What a role filled in and you didn't change goes
  // again when you take it off.
  const [roleId, setRoleId] = useState<string | undefined>(undefined);
  const role = roleOf(roleId);
  const [listing, setListing] = useState(false);
  const unmarked = useRef({ face, limit });
  const pickRole = (r: BotRole) => {
    if (!role) unmarked.current = { face, limit };
    if (!name.trim() || name === role?.name) setName(r.name);
    if (!job.trim() || job === role?.job) setJob(r.job);
    setFace(r.face);
    setLimit(r.limit);
    setRoleId(r.id);
    setListing(false);
  };
  const dropRole = () => {
    if (!role) return;
    if (name === role.name) setName("");
    if (job === role.job) setJob("");
    if (face.shape === role.face.shape && face.tint === role.face.tint) setFace(unmarked.current.face);
    if (limit === role.limit) setLimit(unmarked.current.limit);
    setRoleId(undefined);
  };
  // Back from the list the focus goes to the name, as the pop-up opened with it.
  const field = useRef<HTMLInputElement>(null);
  const listed = useRef(false);
  useEffect(() => {
    if (listing) listed.current = true;
    else if (listed.current) ((listed.current = false), field.current?.focus());
  }, [listing]);
  // Another shape or colour, by a press, an arrow key, Shuffle or a role: the face you are making answers with a hop.
  const big = useRef<HTMLDivElement>(null);
  const was = useRef(`${face.shape} ${face.tint}`);
  useEffect(() => {
    const now = `${face.shape} ${face.tint}`;
    if (was.current === now) return;
    was.current = now;
    hop(big.current?.querySelector<HTMLElement>(".lc-face"));
  }, [face.shape, face.tint]);
  // Tab and Shift+Tab go round inside the dialog: with Create off, its last control is Cancel, and a Tab past it left the
  // dialog for the page under it.
  const box = useRef<HTMLDivElement>(null);
  // The list takes the form's place at the height the form has then, so the pop-up stays as it is under the press.
  const seeRoles = () => {
    const frame = box.current?.closest<HTMLElement>(".lc-sheet-frame");
    frame?.closest<HTMLElement>("dialog")?.style.setProperty("--lc-nb-tall", `${frame.offsetHeight}px`);
    setListing(true);
  };
  useEffect(() => {
    const dialog = box.current?.closest("dialog");
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const stops = [...dialog.querySelectorAll<HTMLElement>("button, input, textarea, select, [tabindex]")].filter((el) => !el.matches(":disabled, [tabindex='-1']") && el.offsetParent !== null && !(el instanceof HTMLInputElement && el.type === "radio" && !el.checked));
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
    };
    dialog.addEventListener("keydown", onKey);
    return () => dialog.removeEventListener("keydown", onKey);
  }, []);
  const noTool = !edit && ready.length === 0;
  // Into the roles and back, with a role put on or taken off, the pop-up goes from one height to the other.
  useSheetGrow(box, `${listing} ${roleId ?? ""}`);
  // Another bot of yours has this name: said under it, and nothing is made (the engine refuses it too).
  // Not its own name as it is, nor while it is being made, when the new bot is in the list already.
  const taken = !busy && botNameOf(name) !== edit?.name && Boolean(botNamed(bots, name, edit?.id));
  const can = Boolean(name.trim()) && !taken && !busy && (edit ? name.trim() !== edit.name || face.shape !== edit.face.shape || face.tint !== edit.face.tint : Boolean(model) && !why?.stops);
  const go = () => {
    if (!can) return;
    setBusy(true);
    const call = edit ? rpc("bots.update", { id: edit.id, name: name.trim(), face }) : (away ? wakeServer(home).then(give) : Promise.resolve()).then(() => rpcAt(home, "bots.create", { name: name.trim(), face, agent: `@${model}`, ...(job.trim() ? { job: job.trim() } : {}), limit, hello: true, ...(role ? { role: role.id } : {}) })).then(async (b) => (await stay(b), b));
    void call.then(
      // Made on another computer it isn't among this one's bots: that computer's are read again, and its chat opens from there.
      (b) => (onClose(), away && !edit ? (home && readServerBots(home), goPlace(home, { kind: "bot", id: b.id })) : onMade(b.id)),
      (e: Error) => (setBusy(false), toast.error(e.message)),
    );
  };
  if (listing)
    return (
      <Dialog
        key="new-bot"
        onClose={onClose}
        title={
          <span className="lc-nb-back">
            <button type="button" className="lc-ib l-focus" aria-label="Back to New bot" title="Back" onClick={() => setListing(false)}>
              <I.chevL size={16} />
            </button>
            Start from a role
          </span>
        }
        width={440}
        className="lc-newbot lc-makebot lc-roles"
        aside={<span />}
        actions={<></>}
      >
        <Roles box={box} onPick={pickRole} onBack={() => setListing(false)} />
      </Dialog>
    );
  return (
    <Dialog
      key="new-bot"
      onClose={onClose}
      title={edit ? `Change ${edit.name}` : "New bot"}
      width={440}
      className="lc-newbot lc-makebot"
      primary={{ label: edit ? "Save" : warn ? "Try it anyway" : name.trim() && !taken ? `Make ${botNameOf(name)}` : "Make bot", onClick: go, disabled: !can }}
    >
      <div ref={box} className="lc-nb">
        <div ref={big} className="lc-nb-big">
          <BotFace face={face} size={80} />
          {!edit &&
            (role ? (
              <span className="lc-nb-role" data-on>
                <button type="button" className="l-focus" aria-label={`The ${role.name} role. Choose another`} onClick={seeRoles}>
                  <BotFace face={role.face} size={16} />
                  {role.name} role
                </button>
                <button type="button" className="lc-nb-rx l-focus" aria-label={`Start without the ${role.name} role`} title="Start without a role" onClick={dropRole}>
                  <I.close size={10} />
                </button>
              </span>
            ) : (
              <button type="button" className="lc-nb-role l-focus" onClick={seeRoles}>
                <I.sparkle size={14} />
                Start from a role
                <I.chevR size={10} />
              </button>
            ))}
        </div>
        <label className="lc-nb-l" htmlFor="lc-nb-name">
          Name
        </label>
        <input
          id="lc-nb-name"
          ref={field}
          className="lc-nb-in l-focus"
          value={name}
          maxLength={BOT_NAME_MAX}
          // The dialog hands its first focus to data-autofocus (system.tsx), else to its ×: the name is what you came to write.
          data-autofocus
          autoComplete="off"
          spellCheck={false}
          placeholder="Name your bot"
          aria-invalid={taken || undefined}
          aria-describedby={taken || (!edit && !job.trim()) ? "lc-nb-hint" : undefined}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter") (e.preventDefault(), go());
          }}
        />
        {taken ? (
          <p id="lc-nb-hint" className="lc-nb-hint" data-k="warn" role="status">
            {BOT_NAME_TAKEN}
          </p>
        ) : (
          !edit &&
          !job.trim() && (
            <p id="lc-nb-hint" className="lc-nb-hint">
              Next, it asks you what to look after.
            </p>
          )
        )}
        {role && !edit && <ComesWith role={role} job={job} />}
        <div className="lc-nb-lh">
          <span className="lc-nb-l" id="lc-nb-face">
            Face
          </span>
          <button type="button" className="lc-nb-shuffle l-focus" onClick={() => setFace(shuffled(NEW_SHAPES, NEW_TINTS, bots.filter((b) => !b.retired && b.id !== edit?.id).map((b) => b.face), face))}>
            <I.shuffle size={14} />
            Shuffle
          </button>
        </div>
        <div className="lc-nb-faces">
          <div className="lc-nb-shapes" data-n={shapes.length} role="radiogroup" aria-labelledby="lc-nb-face">
            {shapes.map((s) => (
              <label key={s} className="lc-nb-shape" data-on={face.shape === s || undefined} title={SHAPE_NAME[s]}>
                <input type="radio" className="l-sr-only" name="lc-nb-shape" checked={face.shape === s} aria-label={SHAPE_NAME[s]} onChange={() => setFace((f) => ({ ...f, shape: s }))} />
                {face.shape === s && <i className="lc-nb-line" style={{ "--lc-nb-o": linePicture(s) } as CSSProperties} aria-hidden />}
                <BotFace face={{ shape: s, tint: face.tint }} size={36} />
              </label>
            ))}
          </div>
          {/* Your main bot stays black and white: only its shape is yours to change. */}
          <div className="lc-nb-tints" role="radiogroup" aria-label="Colour" style={edit?.main ? { display: "none" } : undefined}>
            {tints.map((t) => (
              <label key={t} className="lc-nb-tint" data-on={face.tint === t || undefined} title={TINT_NAME[t]}>
                <input type="radio" className="l-sr-only" name="lc-nb-tint" checked={face.tint === t} aria-label={TINT_NAME[t]} onChange={() => setFace((f) => ({ ...f, tint: t }))} />
                <span className="lc-nb-dot" style={{ background: swatchOf(t) }} aria-hidden />
              </label>
            ))}
          </div>
        </div>
        {!edit && (
          <>
            <span className="lc-nb-l">Thinks with</span>
            {noTool ? (
              <div className="lc-nb-none" role="note">
                <p>A bot runs on {BOT_RUNS_ON}, and none is ready on {os.here}.</p>
                <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => (onClose(), window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "tools" })))}>
                  Set one up
                </button>
              </div>
            ) : (
              <div className="lc-nb-with">
                <ColourMarks.Provider value>
                  <ModelPop label="What it thinks with" value={model} only={runsBots} onPick={setModel} align="start" />
                </ColourMarks.Provider>
              </div>
            )}
            {why && (
              <p className="lc-nb-hint" data-k={why.gives ? undefined : "warn"} role="status">
                {why.words}
                {why.detail && <> {why.detail}</>}
              </p>
            )}
            <button type="button" className="lc-nb-adv l-focus" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
              <I.chevR size={12} className="lc-nb-chev" />
              <span>Advanced</span>
              <span className="lc-nb-advn">{away ? `it lives on ${there}` : wanted && !canGo(wanted.id) ? `it lives on ${os.here}: ${wanted.name} can't be reached` : role && job === role.job ? "its job is filled in from the role" : servers.length ? "its job, limits and computer" : "its job and what it may do"}</span>
            </button>
            <Unfold open={advanced}>
              <div className="lc-nb-more">
                <label className="lc-nb-l" htmlFor="lc-nb-job">
                  Its job
                </label>
                <textarea id="lc-nb-job" className="lc-nb-in lc-nb-job l-focus" rows={3} maxLength={BOT_JOB_MAX} value={job} placeholder="What should it look after? Leave it empty and it asks you" onChange={(e) => setJob(e.target.value)} />
                <span className="lc-nb-l" id="lc-nb-lim">
                  What it may do
                </span>
                <div className="lc-nb-lims" role="radiogroup" aria-labelledby="lc-nb-lim">
                  {(Object.keys(BOT_LIMITS) as BotLimit[]).map((k) => (
                    <label key={k} className="lc-nb-lim">
                      <input type="radio" className="l-focus" name="lc-nb-limit" checked={limit === k} onChange={() => setLimit(k)} />
                      <span className="lc-nb-lw">
                        <span>{BOT_LIMITS[k].name}</span>
                        <span className="lc-nb-ln">{BOT_LIMITS[k].note}</span>
                      </span>
                    </label>
                  ))}
                </div>
                {servers.length > 0 && (
                  <>
                    <span className="lc-nb-l" id="lc-nb-home">
                      Where it lives
                    </span>
                    {away && (!why || why.gives) && (
                      <p className="lc-nb-hint" role="status">
                        {`It is made on ${there} and works there.`}
                      </p>
                    )}
                    <div className="lc-nb-lims" role="radiogroup" aria-labelledby="lc-nb-home">
                      {[{ id: "", name: herePlace ? "This Mac" : os.Here, note: `Awake while the ${os.machine} is open` }, ...servers.map((s) => ({ id: s.id, name: s.name, note: boxAt(s.id) ? homeNote(boxAt(s.id)!) : links[s.id]?.state === "connected" || s.id === herePlace ? "Always awake" : "Can't be reached now" }))].map((p) => (
                        <label key={p.id} className="lc-nb-lim">
                          <input type="radio" className="l-focus" name="lc-nb-home" checked={home === p.id} disabled={Boolean(p.id) && p.id !== herePlace && !canGo(p.id)} onChange={() => (setHome(p.id), setStays(!p.id))} />
                          <span className="lc-nb-lw">
                            <span>{p.name}</span>
                            <span className="lc-nb-ln">{p.note}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </Unfold>
            {/* Under Advanced and not in it: the default can be such a computer with nothing opened. */}
            {warn && (
              <div className="lc-nb-free">
                <BotsFree onOwn={() => openBotPlaces({ add: true })} />
              </div>
            )}
            {!edit && home !== herePlace && <BotsEnd serverId={home} />}
          </>
        )}
      </div>
    </Dialog>
  );
}

/** The roles in the pop-up's own size: a search, the first six, and See all. The arrows walk the rows from the search on; Escape goes back to the form. */
function Roles({ box, onPick, onBack }: { box: React.RefObject<HTMLDivElement | null>; onPick: (r: BotRole) => void; onBack: () => void }) {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  useSheetGrow(box, String(all));
  const search = useRef<HTMLInputElement>(null);
  const found = findRoles(q);
  const shown = all || q.trim() ? found : found.slice(0, ROLES_FIRST);
  useEffect(() => search.current?.focus(), []);
  const walk = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return void (e.preventDefault(), e.stopPropagation(), onBack());
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    const rows = [...(box.current?.querySelectorAll<HTMLElement>("[data-role]") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    if (at + step < 0) search.current?.focus();
    else rows[Math.min(rows.length - 1, at + step)]?.focus();
  };
  return (
    <div ref={box} className="lc-rl" onKeyDown={walk}>
      <label className="lc-rl-s">
        <I.search size={14} />
        <input ref={search} value={q} autoComplete="off" spellCheck={false} aria-label="Search roles" placeholder="Search roles" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && q.trim() && shown[0] && (e.preventDefault(), onPick(shown[0]))} />
      </label>
      <div className="lc-rl-list">
        {shown.map((r) => (
          <button key={r.id} type="button" className="lc-rl-r l-focus" data-role={r.id} onClick={() => onPick(r)}>
            <BotFace face={r.face} size={32} />
            <span className="lc-rl-x">
              <span>{r.name}</span>
              <span>{r.line}</span>
            </span>
            <I.chevR size={12} />
          </button>
        ))}
        {!shown.length && <p className="lc-rl-none">No role for that. Go back and write its job yourself.</p>}
      </div>
      <p className="l-sr-only" role="status">
        {q.trim() ? `${shown.length} ${shown.length === 1 ? "role" : "roles"}` : ""}
      </p>
      {!all && !q.trim() && (
        <button type="button" className="lc-rl-all l-focus" onClick={() => setAll(true)}>
          See all {BOT_ROLES.length} roles
          <I.chevR size={10} />
        </button>
      )}
    </div>
  );
}
