/*
  The skills a bot could have besides its own (contracts/src/bot-kit.ts FoundSkill): the ones that come with Liner Code, and those a
  project keeps for its agents. A project's are read only from a folder the person trusts as it is now (providers/claude-trust.ts),
  by name and never through a link, as an import is (bot-import.ts folderTree). Nothing here switches one on: the person's press does
  (bot-kit.ts takeSkill), and then the bot has a copy of the words that were on the screen, so a file changed later changes no bot.
*/
import { createHash } from "node:crypto";
import { basename, dirname } from "node:path";
import type { BotSkill, FoundSkill, FoundSkills, Project, SkillDraft } from "../../contracts/src/index.ts";
import { SKILL_NAME_MAX, SKILL_WHEN_MAX, skillKey } from "../../contracts/src/index.ts";
import { folderTree, frontmatter } from "./bot-import.ts";
import { checkSkill } from "./bot-skills.ts";
import { LINER_2 } from "./creator.ts";
import { plainWords, tidyWords } from "./plain-words.ts";
import { trusted } from "./providers/claude-trust.ts";

/** Where a project keeps skills for its agents. */
const FOLDERS = [".claude/skills", ".codex/skills"];
/** The most of one project's that are listed. */
const EACH_MAX = 60;

const printed = (d: SkillDraft) => createHash("sha256").update(JSON.stringify([d.name, d.when, d.text])).digest("hex").slice(0, 24);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A SKILL.md's words as a skill of a bot: its name and its line cut to fit, its text whole or not at all. `named`: a name in place of its own. */
function drafted(file: string, folder: string, named?: string): { d: SkillDraft; no?: string } {
  const { head, body } = frontmatter(file);
  const one = (s: string) => plainWords(s).replace(/\s+/g, " ").trim();
  const d = { name: named ?? cut(one(head.name || folder), SKILL_NAME_MAX), when: cut(one(head.description ?? "") || "it fits what is asked", SKILL_WHEN_MAX), text: tidyWords(body) };
  try {
    return { d: checkSkill(d) };
  } catch (e) {
    return { d, no: why(e) };
  }
}

/** All of them for one bot, told which it has a copy of: one it has as it reads now is left out, and one whose file reads otherwise since says so. */
export function foundSkills(projects: readonly Pick<Project, "id" | "name" | "path">[], have: readonly BotSkill[]): FoundSkills {
  const list: FoundSkill[] = [];
  const untrusted: string[] = [];
  const add = (key: string, by: "project" | "liner", r: { d: SkillDraft; no?: string }, project?: string) => {
    const mine = have.find((s) => s.src === key);
    const print = printed(r.d);
    // A copy the person or the bot has changed since is theirs: the file's words aren't offered over it.
    if (mine && (mine.by !== by || printed(mine) === print)) return;
    const taken = !mine && have.some((s) => skillKey(s.name) === skillKey(r.d.name));
    const no = r.no ?? (taken ? `It already has a skill called “${r.d.name}”.` : undefined);
    list.push({ ...r.d, key, by, ...(project ? { project } : {}), print, ...(no ? { no } : {}), ...(mine ? { newer: mine.id } : {}) });
  };
  for (const p of projects) {
    try {
      const tree = folderTree(p.path);
      const at = FOLDERS.flatMap((f) => tree.dirs(f).map((d) => `${f}/${d}/SKILL.md`)).filter((f) => tree.has(f)).slice(0, EACH_MAX);
      if (!at.length) continue;
      if (!trusted(p.path)) {
        untrusted.push(p.name);
        continue;
      }
      const seen = new Set<string>();
      for (const f of at) {
        const text = tree.read(f);
        if (text === undefined) continue;
        const r = drafted(text, basename(dirname(f)));
        // The same skill kept for two tools is one.
        if (seen.has(skillKey(r.d.name))) continue;
        seen.add(skillKey(r.d.name));
        add(`project:${p.id}:${f}`, "project", r, p.name);
      }
    } catch {
      // A folder that can't be read has none to offer.
    }
  }
  const own = folderTree(dirname(LINER_2)).read(basename(LINER_2));
  if (own !== undefined) add("liner:liner-2", "liner", drafted(own, "liner-2", "Liner 2.0 design"));
  return { list, untrusted };
}
