/*
  What a role brings a bot (contracts/src/bot-roles.ts), as chips that each open what they hold, whole: its skills and its routine,
  and in New bot its job. The same in New bot and on the card of a bot that another one makes for you (MakeCard.tsx), so both show all it will have.
*/
import { Fragment, useEffect, useRef, useState } from "react";
import type { BotRole, SkillDraft } from "@contracts";
import { roleSkills } from "@contracts";
import { prefersReducedMotion } from "@liner/lib/spring";
import { I } from "../icons";
import { ASKED } from "../lang.ts";
import { MOTION } from "../motion";
import { Unfold } from "../ui";
import { kitWhenWords } from "./settings/kit-words";
import "./newbot.css";

/** What a role brings, by name; each opens what it holds, whole, under the row. `job`: the form's own, as you may have changed it; left out where the job stands beside it already. */
export function ComesWith({ role, job }: { role: BotRole; job?: string }) {
  const [open, setOpen] = useState<"job" | "skill" | "routine" | null>(null);
  const skills = roleSkills(role, ASKED);
  const count = skills.length === 1 ? "1 skill" : `${skills.length} skills`;
  const rows = open === "skill" && skills.length > 1;
  const chip = (k: "job" | "skill" | "routine", icon: React.ReactNode, label: string) => (
    <button type="button" className="lc-nb-chip l-focus" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>
      {icon}
      {label}
    </button>
  );
  return (
    <>
      <div className="lc-nb-come" role="group" aria-label={`Comes with the ${role.name} role`}>
        <span>Comes with</span>
        {job !== undefined && chip("job", <I.idcard size={12} />, "Its job")}
        {chip("skill", <I.book size={12} />, count)}
        {chip("routine", <I.clock size={12} />, `${role.routine.chip}, off`)}
      </div>
      <Unfold open={open !== null}>
        <div className={rows ? "lc-nb-what lc-nb-sks" : "lc-nb-what"} role="region" aria-label={open === "job" ? "Its job" : rows ? `Its ${count}` : open === "skill" ? role.skill.name : role.routine.title} tabIndex={rows ? undefined : 0}>
          {open === "job" && <p>{job?.trim() || "You cleared its job: it asks you for one."}</p>}
          {/* Said only where English among Indonesian would look like a fault: a role's skills and its routine are saved in it. */}
          {ASKED === "id" && (open === "skill" || open === "routine") && <span className="lc-nb-en">Saved in English, which every model reads. What it writes is still in your language.</span>}
          {rows && <SkillRows skills={skills} />}
          {open === "skill" && !rows && (
            <>
              <b>{role.skill.name}</b>
              <span>For when {role.skill.when}</span>
              <p>{role.skill.text}</p>
            </>
          )}
          {open === "routine" && (
            <>
              <b>{role.routine.title}</b>
              <span>{kitWhenWords(role.routine.when)}. Off until you turn it on.</span>
              <p>{role.routine.what}</p>
            </>
          )}
        </div>
      </Unfold>
    </>
  );
}

/** How much of a skill's words is in sight once its row is open: six lines. */
const WORDS_SEEN = 108;
/** Several skills, a row each so that all of them are seen at once; a row unfolds its words, one at a time. */
function SkillRows({ skills }: { skills: SkillDraft[] }) {
  const [row, setRow] = useState<string | null>(null);
  const at = useRef<HTMLButtonElement>(null);
  // The last of five stands at the list's foot, where its words unfold out of sight and a press seems to do nothing: once they are there, the list moves up to their first lines.
  useEffect(() => {
    const [el, box] = [at.current, at.current?.parentElement];
    if (!row || !el || !box) return;
    const t = window.setTimeout(() => {
      const low = el.getBoundingClientRect().bottom + WORDS_SEEN - box.getBoundingClientRect().bottom;
      if (low > 0) box.scrollBy({ top: low, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }, MOTION.fold);
    return () => window.clearTimeout(t);
  }, [row]);
  return skills.map((s) => (
    <Fragment key={s.name}>
      <button type="button" ref={row === s.name ? at : undefined} className="lc-nb-sk l-focus" aria-expanded={row === s.name} onClick={() => setRow(row === s.name ? null : s.name)}>
        <span>
          <b>{s.name}</b>
          <span>For when {s.when}</span>
        </span>
        <I.chevR size={12} className="lc-nb-chev" />
      </button>
      <Unfold open={row === s.name}>
        <p>{s.text}</p>
      </Unfold>
    </Fragment>
  ));
}
