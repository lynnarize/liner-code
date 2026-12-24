/*
  Skills, in a bot's settings: ways of working it reads only when a job calls for one. Each has a switch, whose words it is and,
  after a change, Undo; pressed, it opens to read whole and change, copy to another bot or delete. A new one is written here, or
  offered by the bot in its chat, where only your press saves it (SkillOffer.tsx). After its own come the ones it could have, off: a
  project's, from a folder you trust, and Liner Code's. Switched on, the words you see here are copied; when the file's words change
  later, the row says so and nothing is taken before you press.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Bot, BotSkill, FoundSkill, FoundSkills, SkillDraft } from "@contracts";
import { BOT_SKILLS_MAX, SKILL_NAME_MAX, SKILL_TEXT_MAX, SKILL_WHEN_MAX } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import { useGlide } from "../../glide";
import { TwoPress } from "../../system";
import { MenuList, NamedSwitch, Pop, Row } from "../../ui";
import { BotFace } from "../Face";
import { liveBots } from "../words";
import { joinNames } from "../server-words";
import { linesIn, skillFrom } from "./kit-words";
import { Whole } from "./Whole";
import { useInner, useLeaving } from "./inner";
import { Leaving } from "./Leaving";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const ICON = { you: I.edit, bot: I.sparkle, role: I.idcard, import: I.download, project: I.folderOpen, liner: I.book };

export function Skills({ bot, locked, inner, list, onList, only }: { bot: Bot; /** It lives on another computer: its skills are read here, and changed there. */ locked: boolean; /** How to leave what is open in here, for the panel's back arrow. */ inner: RefObject<(() => void) | null>; list?: BotSkill[]; onList: (l: BotSkill[]) => void; /** Opened from another part for this one alone (Telegram's Staying safe): leaving it goes back there, not to the list. */ only?: { id: string; onDone: () => void } }) {
  // The one open to read and change, or a new one.
  const [open, setOpen] = useState<string | "new" | null>(only?.id ?? null);
  const skill = list?.find((s) => s.id === open);
  const projects = useEngine((s) => s.projects);
  // Read again whenever its own change: one switched on leaves these, one switched off comes back.
  const [found, setFound] = useState<FoundSkills>();
  useEffect(() => {
    if (locked) return;
    let on = true;
    void rpc("bots.foundSkills", { id: bot.id }).then((f) => on && setFound(f), (e) => on && fail(e));
    return () => void (on = false);
  }, [bot.id, bot.kitAt, bot.folders, locked]);
  // One switched on is the bot's own from that moment, before these are read again.
  const could = (found?.list ?? []).filter((f) => !f.newer && !list?.some((s) => s.src === f.key));
  const seen = found?.list.find((f) => f.key === open);
  // One switched on or off goes to its new place in the list, with the focus on its switch (stay).
  const rows = useRef<HTMLUListElement>(null);
  useGlide(() => rows.current, () => ({ pick: "[data-place]", key: (e) => e.dataset.place }), [list, found]);
  const take = (f: FoundSkill) => rpc("bots.takeSkill", { id: bot.id, key: f.key, print: f.print }).then(onList);
  // Switched on or off, one of a project's or Liner's changes places in the list: the focus stays on its switch.
  const stay = (key: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-skill="${CSS.escape(key)}"] [role="switch"]`)?.focus());
  const set = async (s: BotSkill, on: boolean) => {
    try {
      const next = await rpc("bots.setSkill", { id: bot.id, skill: s.id, on });
      if (s.src && !next.some((x) => x.id === s.id)) setFound(await rpc("bots.foundSkills", { id: bot.id }));
      onList(next);
      if (s.src) stay(s.src);
    } catch (e) {
      fail(e);
    }
  };
  const from = (s: BotSkill) => skillFrom(s, bot.name, projects.find((p) => s.src?.startsWith(`project:${p.id}:`))?.name);
  const shut = () => (only ? only.onDone() : setOpen(null));
  // Back on the list the focus is on what was opened.
  const was = useRef<string | null>(null);
  useEffect(() => {
    // Deleted, or made just now, it isn't that row any more: Add is beside where it was.
    if (open === null && was.current) (document.getElementById(`lc-bs-sk-${list?.find((s) => s.src === was.current)?.id ?? was.current}`) ?? document.getElementById("lc-bs-sk-new"))?.focus();
    was.current = open;
  }, [open]);
  if (seen) return <Found key={seen.key} bot={bot} skill={seen} inner={inner} onTake={() => take(seen).then(shut)} onDone={shut} />;
  if (open === "new" || skill) return <Editor key={open} bot={bot} locked={locked} inner={inner} skill={skill} onList={onList} onDone={shut} />;
  return (
    <>
      <p className="lc-bs-note">
        <I.bulb size={14} />
        <span>All optional. {bot.name} reads a skill only when a job calls for it.</span>
      </p>
      <div className="lc-bs-sl">
        <h3 id="lc-bs-skills">{bot.name}'s skills</h3>
        {!locked && (list?.length ?? 0) < BOT_SKILLS_MAX && (
          <button type="button" id="lc-bs-sk-new" className="lc-bs-act l-focus" aria-label="Add a skill" onClick={() => setOpen("new")}>
            <I.plus size={12} />
            Add
          </button>
        )}
      </div>
      {!list ? (
        <section className="lc-bs-card lc-bs-wait" role="status" aria-label="Reading its skills" />
      ) : !list.length && !could.length ? (
        <section className="lc-bs-card lc-bs-pad">
          <p className="lc-bs-ln">None yet. Write one down when {bot.name} should do something your way every time.</p>
        </section>
      ) : (
        <ul ref={rows} className="lc-bs-card" aria-labelledby="lc-bs-skills">
          {list.map((s) => {
            const Icon = ICON[s.by] ?? I.book;
            return (
              <li key={s.id} className="lc-bs-row lc-bs-two" data-skill={s.src} data-place={s.src ?? s.id}>
                <button type="button" id={`lc-bs-sk-${s.id}`} className="lc-bs-main l-focus" aria-label={`${s.name}. ${from(s)}. Open it`} onClick={() => setOpen(s.id)}>
                  <span className="lc-bs-ic">
                    <Icon size={16} />
                  </span>
                  <span className="lc-bs-tx">
                    <span className="lc-bs-nm">{s.name}</span>
                    <span className="lc-bs-ln">{from(s)}</span>
                  </span>
                </button>
                {found?.list.some((f) => f.newer === s.id && !f.no) && (
                  <button type="button" className="lc-bs-ul l-focus" aria-label={`${s.name} reads otherwise there now. Read its new words`} title="Its words there changed since you switched it on" onClick={() => setOpen(found.list.find((f) => f.newer === s.id)!.key)}>
                    New words
                  </button>
                )}
                {s.before && !locked && (
                  <button type="button" className="lc-bs-ul l-focus" aria-label={`Undo the last change to ${s.name}`} title="Put back its words before the last change" onClick={() => void rpc("bots.undoSkill", { id: bot.id, skill: s.id }).then(onList, fail)}>
                    Undo
                  </button>
                )}
                <NamedSwitch name={`Skill: ${s.name}`} checked={s.on} disabled={locked} onCheckedChange={(on) => void set(s, on)} />
              </li>
            );
          })}
          {could.map((f) => {
            const Icon = ICON[f.by];
            const line = f.no ?? skillFrom({ by: f.by, v: 1 }, bot.name, f.project);
            return (
              <li key={f.key} className="lc-bs-row lc-bs-two" data-skill={f.key} data-place={f.key}>
                <button type="button" id={`lc-bs-sk-${f.key}`} className="lc-bs-main l-focus" aria-label={`${f.name}. ${line}. Read it`} onClick={() => setOpen(f.key)}>
                  <span className="lc-bs-ic">
                    <Icon size={16} />
                  </span>
                  <span className="lc-bs-tx">
                    <span className="lc-bs-nm">{f.name}</span>
                    <span className="lc-bs-ln">{line}</span>
                  </span>
                </button>
                <NamedSwitch name={`Skill: ${f.name}`} checked={false} disabled={Boolean(f.no)} onCheckedChange={() => void take(f).then(() => stay(f.key), fail)} />
              </li>
            );
          })}
        </ul>
      )}
      {found && found.untrusted.length > 0 && (
        <p className="lc-bs-ln lc-bs-under">
          {joinNames(found.untrusted)} {found.untrusted.length === 1 ? "keeps skills" : "keep skills"} too. They show here once you trust the folder: a Claude Code session there asks you.
        </p>
      )}
      <div className="lc-bs-sl">
        <h3>New skills</h3>
      </div>
      <section className="lc-bs-card">
        <div className="lc-bs-row">
          <span className="lc-bs-ic">
            <I.wand size={16} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">{bot.name} may suggest one</span>
            <span className="lc-bs-ln">Nothing is saved before you say yes</span>
          </span>
          <NamedSwitch name={`${bot.name} may suggest a skill`} checked={bot.skillOffers !== false} disabled={locked} onCheckedChange={(on) => void rpc("bots.update", { id: bot.id, skillOffers: on }).catch(fail)} />
        </div>
      </section>
    </>
  );
}

/** One it could have, to read whole before it is switched on: whose it is, when it is for, and all of its words as they would be copied. */
function Found({ bot, skill, inner, onTake, onDone }: { bot: Bot; skill: FoundSkill; inner: RefObject<(() => void) | null>; onTake: () => Promise<void>; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useInner(inner, onDone);
  const go = () => {
    setBusy(true);
    void onTake().catch((e: Error) => (setBusy(false), setError(e.message)));
  };
  return (
    <div className="lc-bs-form" role="group" aria-label={skill.name}>
      <p className="lc-bs-note">
        {skill.by === "project" ? <I.folderOpen size={14} /> : <I.book size={14} />}
        <span>{skill.newer ? `These are its words now. ${bot.name} goes on with the ones you switched on until you take these.` : `${skillFrom({ by: skill.by, v: 1 }, bot.name, skill.project)}. ${bot.name} gets a copy of these words when you switch it on.`}</span>
      </p>
      <h3 className="lc-bs-found">{skill.name}</h3>
      <p className="lc-bs-ln">For when: {skill.when}</p>
      <Whole label={`Everything in ${skill.name}`} className="lc-bs-words" lines={linesIn(skill.text)}>
        <pre>{skill.text}</pre>
      </Whole>
      {(error ?? skill.no) && (
        <p className="lc-bs-err" role="alert">
          {error ?? skill.no}
        </p>
      )}
      <div className="lc-bs-acts">
        <span className="lc-grow" />
        <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={onDone}>
          Not now
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={busy || Boolean(skill.no)} onClick={go}>
          {skill.newer ? "Use these words" : "Switch it on"}
        </button>
      </div>
    </div>
  );
}

function Editor({ bot, locked, inner, skill, onList, onDone }: { bot: Bot; locked: boolean; inner: RefObject<(() => void) | null>; skill?: BotSkill; onList: (l: BotSkill[]) => void; onDone: () => void }) {
  const [d, setD] = useState<SkillDraft>(() => (skill ? { name: skill.name, when: skill.when, text: skill.text } : { name: "", when: "", text: "" }));
  // The version it opened with: words saved meanwhile are never written over unseen (the engine refuses).
  const [v] = useState(skill?.v);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const others = useEngine((s) => s.bots);
  const to = liveBots(others).filter((b) => b.id !== bot.id && !b.lives);
  const put = (p: Partial<SkillDraft>) => (setD((x) => ({ ...x, ...p })), setError(null));
  const changed = !skill || d.name !== skill.name || d.when !== skill.when || d.text !== skill.text;
  // A new one with nothing in it has nothing to lose.
  const leaving = useLeaving(!locked && changed && Boolean(d.name.trim() || d.when.trim() || d.text.trim()), onDone);
  useInner(inner, leaving.leave);
  const whole = d.name.trim() && d.when.trim() && d.text.trim();
  const save = () => {
    if (locked || !whole || !changed || busy) return;
    setBusy(true);
    void rpc("bots.saveSkill", { id: bot.id, ...(skill ? { skill: skill.id, v } : {}), ...d }).then(
      (l) => (onList(l), onDone()),
      (e: Error) => (setBusy(false), setError(e.message)),
    );
  };
  return (
    <form
      className="lc-bs-form"
      aria-label={skill ? skill.name : "A new skill"}
      onSubmit={(e) => (e.preventDefault(), save())}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) (e.preventDefault(), e.stopPropagation(), leaving.asking ? leaving.stay() : leaving.leave());
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), save());
      }}
    >
      <label className="lc-bs-l" htmlFor="lc-bs-sn">
        Name
      </label>
      <input id="lc-bs-sn" className="lc-bs-in l-focus" value={d.name} readOnly={locked} maxLength={SKILL_NAME_MAX} autoFocus autoComplete="off" placeholder="Release checklist" onChange={(e) => put({ name: e.target.value })} />
      <label className="lc-bs-l" htmlFor="lc-bs-sw">
        When it is for
      </label>
      <input id="lc-bs-sw" className="lc-bs-in l-focus" value={d.when} readOnly={locked} maxLength={SKILL_WHEN_MAX} autoComplete="off" placeholder="A version is about to go out" onChange={(e) => put({ when: e.target.value })} />
      <label className="lc-bs-l" htmlFor="lc-bs-st">
        What to do
      </label>
      <textarea id="lc-bs-st" className="lc-bs-in lc-bs-area lc-mono l-focus" rows={14} value={d.text} readOnly={locked} maxLength={SKILL_TEXT_MAX} spellCheck={false} placeholder={"1. Bump the version.\n2. Run the tests.\n3. Write the notes."} onChange={(e) => put({ text: e.target.value })} />
      {error && (
        <p className="lc-bs-err" role="alert">
          {error}
        </p>
      )}
      {leaving.asking ? (
        <Leaving of={leaving} what={skill ? "Your change" : "This skill"} />
      ) : locked ? null : (
      <div className="lc-bs-acts">
        {skill && (
          <>
            <TwoPress size="sm" sure="Delete it?" onConfirm={() => void rpc("bots.removeSkill", { id: bot.id, skill: skill.id }).then((l) => (onList(l), onDone()), fail)}>
              Delete
            </TwoPress>
            {to.length > 0 && (
              <Pop label={`Copy ${skill.name} to another bot`} width={220} triggerClass="lc-btn" triggerAttrs={{ "data-kind": "ghost", "data-size": "sm" }} trigger="Copy to…">
                {(close) => (
                  <MenuList label="Copy to">
                    {to.map((b) => (
                      <Row
                        key={b.id}
                        rove
                        title={b.name}
                        icon={<BotFace face={b.face} size={18} />}
                        onPick={() => (close(), void rpc("bots.giveSkill", { id: bot.id, skill: skill.id, to: b.id }).then(() => toast(`${b.name} has it, switched off`, { description: "Turn it on in its skills.", duration: 4000 }), fail))}
                      />
                    ))}
                  </MenuList>
                )}
              </Pop>
            )}
          </>
        )}
        <span className="lc-grow" />
        <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={leaving.leave}>
          Cancel
        </button>
        <button type="submit" className="lc-btn l-focus" data-kind="accent" data-size="sm" disabled={busy || !changed || !whole}>
          Save
        </button>
      </div>
      )}
    </form>
  );
}
