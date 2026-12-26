/*
  A bot's skills: ways of working the person wrote or said yes to, in Liner Code's own folder (<home>/bots/<id>/skills.json) beside
  its memory, never in a folder it works in. The bot is told each one's name and when it is for; its text is read only when a piece
  of work calls for it (bot-kit.ts). A skill is instructions, so every way in ends in the person's press, and words that hold a key
  are refused as its memory's are. Saving over one keeps the words before, once, for Undo.
*/
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { BotSkill, SkillBy, SkillDraft } from "../../contracts/src/index.ts";
import { BOT_SKILLS_MAX, SKILL_NAME_MAX, SKILL_TEXT_MAX, SKILL_WHEN_MAX, skillKey } from "../../contracts/src/index.ts";
import { botDir, holdsSecret, keptFile, readable } from "./bot-memory.ts";
import { plainWords, tidyWords } from "./plain-words.ts";
import { uid, writeAtomic } from "./store.ts";

const fileOf = (home: string, botId: string) => join(botDir(home, botId), "skills.json");

const isDraft = (x: unknown): x is SkillDraft => Boolean(x) && typeof x === "object" && ["name", "when", "text"].every((k) => typeof (x as Record<string, unknown>)[k] === "string");

/** A bot's skills in the order they were made, for whoever saves them changed or takes them elsewhere: throws when their file is there and can't be opened (bot-memory.ts keptFile). A skill in it that isn't whole is left out. */
export function skillsToChange(home: string, botId: string): BotSkill[] {
  const list = keptFile(home, botId, "skills.json");
  return Array.isArray(list) ? list.filter((x): x is BotSkill => isDraft(x) && typeof (x as BotSkill).id === "string").map((x) => ({ ...x, on: x.on === true })) : [];
}
/** The same to read only: a file that can't be opened is no skills, not an error. */
export const botSkills = (home: string, botId: string): BotSkill[] => readable(() => skillsToChange(home, botId), []);

export function saveSkills(home: string, botId: string, list: BotSkill[]) {
  mkdirSync(botDir(home, botId), { recursive: true });
  writeAtomic(fileOf(home, botId), JSON.stringify(list), { backup: true });
  return list;
}

/** Whether any line of a longer text holds a key or a password: each line by itself, as one of a skill's or a job's many. */
export const secretLine = (text: string) => text.split(/\r?\n/).findIndex((l) => holdsSecret(l));

/** A skill's words as they are kept, or a refusal the one who wrote them can act on. What shows as nothing goes, and long runs of empty lines: the card that asks the person shows all there is. */
export function checkSkill(raw: unknown): SkillDraft {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const line = (v: unknown) => plainWords(String(v ?? "")).replace(/\s+/g, " ").trim();
  const name = line(r.name).normalize("NFC");
  const when = line(r.when);
  const text = tidyWords(String(r.text ?? ""));
  if (!name || name.length > SKILL_NAME_MAX) throw new Error(`A skill's name is 1 to ${SKILL_NAME_MAX} characters.`);
  if (!when || when.length > SKILL_WHEN_MAX) throw new Error(`When it is for is one line, 1 to ${SKILL_WHEN_MAX} characters.`);
  if (!text) throw new Error("Say what to do, step by step.");
  if (text.length > SKILL_TEXT_MAX) throw new Error(`A skill is ${SKILL_TEXT_MAX.toLocaleString("en-US")} characters at most, and this is ${text.length.toLocaleString("en-US")}.`);
  const at = secretLine(text);
  if (at >= 0 || holdsSecret(name) || holdsSecret(when)) throw new Error(at >= 0 ? `Line ${at + 1} holds a key or a password. A skill never does.` : "That holds a key or a password. A skill never does.");
  return { name, when, text };
}

const sameWords = (a: SkillDraft, b: SkillDraft) => a.name === b.name && a.when === b.when && a.text === b.text;

/** A new skill in a list, or a refusal: too many, or the name is taken. */
export function withSkill(list: BotSkill[], draft: SkillDraft, by: SkillBy, on = true): BotSkill[] {
  if (list.some((s) => skillKey(s.name) === skillKey(draft.name))) throw new Error(`It already has a skill called “${draft.name}”.`);
  if (list.length >= BOT_SKILLS_MAX) throw new Error(`A bot has ${BOT_SKILLS_MAX} skills at most. Delete one first.`);
  return [...list, { ...draft, id: uid("sk"), on, by, v: 1, at: Date.now() }];
}

/** New words over a skill, one version on, the old ones kept for Undo. `v`: the version they were written against. */
export function withChange(list: BotSkill[], id: string, draft: SkillDraft, by: SkillBy, v?: number): BotSkill[] {
  const was = list.find((s) => s.id === id);
  if (!was) throw new Error("There is no such skill any more.");
  if (v !== undefined && v !== was.v) throw new Error("This skill changed while you were editing it. Close it and look again: nothing was saved.");
  if (list.some((s) => s.id !== id && skillKey(s.name) === skillKey(draft.name))) throw new Error(`It already has a skill called “${draft.name}”.`);
  if (sameWords(was, draft)) return list;
  return list.map((s) => (s.id === id ? { ...s, ...draft, by, v: s.v + 1, before: { name: s.name, when: s.when, text: s.text, by: s.by }, at: Date.now() } : s));
}

/** The words before the last save, once. The version goes on up, so an editor open on the words taken back can't save over them unseen. */
export function withUndo(list: BotSkill[], id: string): BotSkill[] {
  const s = list.find((x) => x.id === id);
  if (!s?.before) throw new Error("There is no change to this skill to undo.");
  const { before, ...rest } = s;
  if (list.some((x) => x.id !== id && skillKey(x.name) === skillKey(before.name))) throw new Error(`It has another skill called “${before.name}” now.`);
  return list.map((x) => (x.id === id ? { ...rest, ...before, v: s.v + 1, at: Date.now() } : x));
}

/** The skill of that name, on ones only unless `any`. */
export const skillNamed = (list: BotSkill[], name: string, any = false) => list.find((s) => (any || s.on) && skillKey(s.name) === skillKey(name));
