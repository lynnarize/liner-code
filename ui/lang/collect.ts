/*
  Every piece of English a person reads, once each: in the app (ui/src/app), in the types and small logic it shares with the engine
  (contracts/src), in the desktop's own menus and dialogs, and in what the engine writes that a window shows. words.ts prints them,
  merge.ts takes their translations back, and a test holds the dictionary to them.

  The app is read with the type checker (flow.ts), so a piece that only ever goes to an agent as a message, or a lone lower-case word
  that only ever is a value, isn't asked about, and the build leaves that place alone (Sites.left) when the same words are shown elsewhere. The engine's words are never wrapped: the window looks them up as they come (lang.ts tr),
  a template by the pattern of its gaps. Which of them a window shows can't be known for certain, so an error and a named title, note or
  reason count, a sentence anywhere else is a question, and the files that only talk to agents are left out. What comes into a field the
  window reads out, or into an error, is found wherever it is written, a table or a function's answer (gaps.ts), and so are the words
  that can stand in the gaps of all these.
*/
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { ANY, ERROR, NUMBER, OTHERS, TIME, type KeptGaps, type Slot } from "../../contracts/src/saying.ts";
import { areaOf, LEFT, notFor, readNots, ROOT, wordFor, type Dictionary, type NotWords } from "./dictionary.ts";
import { flows, type End } from "./flow.ts";
import { engineWords, type Can, type Fill } from "./gaps.ts";
import { bare, holders, looksOf, parse, piecesOf, placeOf, type Gap, type Site } from "./pieces.ts";
import { hasWords, loneKey, pieceKey, readKey, type Sites } from "./transform.ts";

export type Where = { file: string; line: number; code: string };
export type Piece = {
  id: string;
  key: string;
  area: string;
  /** Its answer counts for this file alone: a lone word that is for a person here and a value elsewhere. */
  file?: string;
  gaps: Gap[];
  /** The engine writes it whole, so the window finds it by its pattern. */
  engine?: true;
  /** A sentence of the engine's it stands in a gap of: it is said there, and nowhere else. */
  fills?: string;
  /** What isn't certain about it. */
  ask?: string;
  where: Where[];
  times: number;
};
/**
  A word the app shows that the code also goes by: compared with one written there, or with what the engine keeps in English; a field looked
  up and compared or sent (`meets` is then the code that does it); or a piece both shown and told to an agent (`meets` is the piece).
*/
export type Clash = { word: string; here: boolean; at: string; file: string; meets: string; by: string; code: string };

const slash = (p: string) => p.split(sep).join("/");
const rel = (f: string) => slash(relative(ROOT, f));
export function filesIn(...folders: string[]): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f) && !/\.d\.ts$/.test(f)) out.push(p);
    }
  };
  for (const f of folders) if (existsSync(join(ROOT, f))) walk(join(ROOT, f));
  return out;
}

const lineOf = (n: ts.Node) => n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1;
const codeAt = (n: ts.Node) => {
  const sf = n.getSourceFile();
  const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
  const from = sf.getPositionOfLineAndCharacter(line, 0);
  const text = sf.text.slice(from, sf.text.indexOf("\n", n.getStart()) < 0 ? undefined : sf.text.indexOf("\n", n.getStart()));
  const at = n.getStart() - from;
  return text.slice(Math.max(0, at - 110), at + 170).trim();
};
/** A piece's id: the same as long as its English is. */
export const idOf = (key: string, file?: string) => parseInt(createHash("sha1").update(`${file ?? ""}\n${key}`).digest("hex").slice(0, 10), 16).toString(36).padStart(8, "0");

/* ---------- The engine ---------- */

/** What the engine says to agents, to its own log, to a terminal (what is wrong with a release's own files, to who makes it) or as the Demo: whole files. */
const TO_AGENTS = /(?:^|\/)(?:[\w-]*-tools|creator|dsh(?:-\w+)?|swarm|sidekick|subagent|demo[\w-]*|security-demo|tongues|export|attach|outside|main|lean|bot-words|bot-kit-words|design-start|canvas-html|mcp|mcp-http|claude-trust|atomic|usage-ping|version|release-notes|routines)\.ts$|\/headless\/|\/skills\//;
/** Those of them whose errors answer the window too: what you do to a team, a design, an app let in or a plugin fails in their words. */
const ANSWERS = /\/(?:swarm|design-start|lean|canvas-html|mcp-http|dsh|dsh-hosts)\.ts$/;
/** What holds a text for an agent, by its name. */
const FOR_AGENT = /prompt|soul|brief|rules|instruct|system|forAgent|toAgent|telling|toldTo|preamble|skill|wake(?:Words|Text)|_TEXT$/i;
/** The properties a window reads out of what the engine sends. */
const READ_OUT = /^(?:title|note|text|body|why|reason|message|label|detail|error|hint|line|said|gone|big|summary|now|waits|left|word|words|what|ask|question|says|goesOn|description|check|caption|full|short|head|sub|fix|cause|blurb|no|problem|notice|trouble|phoneTrouble|ended|fact|step|saved|kept|runsOn|costNote|reaches|summary|lead|how|see|who|gets|wrong|part|via|paid|action|rule|access|moved|server|header)$/;

function engineWay(s: Site): { shown: "yes" | "ask" | "no"; ask?: string } {
  if (s.shown !== "yes" || (s.kind !== "string" && s.kind !== "template") || s.key.length < 3) return { shown: "no" };
  // Only an agent is told of "the person", and of a tool by its name.
  if (/\b[Tt]he (?:person|user)\b|\b[a-z]+_[a-z]+\b/.test(s.key)) return { shown: "no" };
  let named = "";
  for (let n: ts.Node = s.node; n.parent; n = n.parent) {
    const p = n.parent;
    if (ts.isNewExpression(p) && THROWN.test(p.expression.getText())) return { shown: "yes" };
    if (ts.isPropertyAssignment(p) && p.name !== n && !named) named = p.name.getText();
    if ((ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p)) && p.name && FOR_AGENT.test(p.name.getText())) return { shown: "no" };
  }
  if (named && READ_OUT.test(named)) return { shown: "yes" };
  // Anywhere else only a whole sentence is worth asking about: the rest are names, paths and what a command is given.
  return /\s.*[.?…]$/s.test(s.key) && /^[“"'{\p{Lu}]/u.test(s.key) ? { shown: "ask", ask: "for a person in the app, or for an agent, a log or a file" } : { shown: "no" };
}

/**
  The fields of the shared types whose text is Liner's own, by the names of the types and properties they are in, with an item's kind
  after it: a sentence with gaps is found by its pattern (lang.ts tr). Only fields that never hold an agent's or a person's own words are here.
*/
export const LINERS = new RegExp(
  `^(?:${[
    "ApprovalWhy\\.text", 'Item\\.(?:text<"(?:notice|groupnote)">|message<|error<|fields\\.label)', "WakeRun\\.note", "ScmTool\\.how", "ContextSource\\.(?:name|detail)",
    "ModelInfo\\.(?:label|price\\.note)", "VaultKeyRow\\.(?:what|label)", "ProviderInfo\\.detail", "CleanupItem\\.(?:why|name)", "BotSafetyItem\\.title",
    "SshProblem\\.message", "SshLink\\.error", "Instabox(?:Box|Other)\\.why", "InstaboxProblem\\.message", "InstaboxAccount\\.error", "InstaboxState\\.signInError", "InstaboxStep\\.fact", "MovePlan\\.why", "MoveProject\\.problem", "AwayView\\.rows\\.title", "FreeCheckResult\\.note", "ScanReaderChoice\\.label", "ScanDepthChoice\\.", "ScanRecord\\.(?:error|title)", "SpecialistSource\\.via",
    "EffortInfo\\.", "AddonInfo\\.reaches", "ConnectionAsk\\.(?:server|moved)", "ToolLimits\\.detail", "LimitWindow\\.label", "Precheck\\.(?:caption|action)", "PrTestResult\\.summary", "GroupRow\\.part", "Thread\\.doing\\.text", "CustomerAsk\\.(?:note|trouble)", "App(?:Ask|Use)Item\\.note", "AppField\\.label",
    "PictureInfo\\.maker\\.name", "PictureModel\\.", "AppUpdate\\.error", "ToolUpdate\\.error", "ComputerTool\\.detail", 'Rpc\\."(?:github\\.repos|pr\\.status|pr\\.list)"\\.detail', "RunningProcess\\.(?:tool|label)", "WorklistResult\\.unavailable\\.", "VaultEntry\\.unusable", "TurnProblem\\.message", "DesignFileInfo\\.unreadable",
    "DesignPresence\\.label", "BotTelegram\\.trouble\\.text", "BotRoutine\\.stopped\\.why", "ImportReview\\.where", "ImportBot\\.left", "ImportReview\\.left", "ImportedBot\\.check", "FrameBuild\\.changed", "McpAsk\\.access", "TunnelCheck\\.why", "ServerLink\\.error", "ServerProblem\\.message",
    "BackupChoice\\.(?:label|note)", "AppsStatus\\.trouble", "BotAsk\\.why", "BotTelegram\\.phoneTrouble", "CheckTest\\.said", "ComputerPairing\\.message", "DshAsk\\.(?:saves\\.why|left)", "FoundSkill\\.no", "IconSummary\\.error", "KeyFound\\.what", "LaunchServer\\.problem", "LibraryItem\\.app\\.ended", "MaintenanceFailure\\.words",
    "McpAsk\\.(?:summary|runsOn)$", "McpStatus\\.tunnel\\.note", "ModeGuide\\.(?:blurb|name)", "MoveState\\.error", "PlanShares\\.label", 'Rpc\\."(?:bots\\.landing"\\.why|checkpoint\\.diff"\\.note|git\\.status"\\.note|design\\.attach"\\.left|thread\\.remove"\\.kept)', "ScanReaderChoice\\.note",
    "SecurityItem\\.error", "SwarmGather\\.(?:text|left\\.why)", "S(?:erver|sh)Step\\.fact", "LaunchServer\\.ended\\.reason", "BotSafetyItem\\.facts", 'Item\\.facts<', "PanelAsk\\.checked", 'Rpc\\."(?:agent\\.autoOff"\\.why|acp\\.registry"\\.error|bots\\.landing"\\.note)', "Thread\\.limit\\.message", 'Item\\.(?:why<"turn">|text<"botline">)', "BotSafetyItem\\.doing", "ToolCheck\\.(?:detail|label)", "ToolLimits\\.label", 'Rpc\\."swarm\\.land"\\.summary', "TunnelCheck\\.(?:fix|label|value)", "VaultView\\.why",
  ].join("|")})`,
);
/**
  Those an agent, a person or another program may have written as well: a question and its answers, a finding, a review's words, what a tool calls its
  step. Only a whole sentence of Liner's own is said in the language there, and never fitted loosely (lang.ts tw): the rest is theirs.
*/
export const EITHER = new RegExp(
  `^(?:${[
    "Question\\.(?:options\\.(?:label|description)|header|question)", 'Item\\.(?:summary<"review">|reason<"approval">|description<"approval">|title<"(?:tool|approval)">)', "AgentRun\\.now", "SwarmMember\\.(?:now|role)", "SwarmPost\\.text", "Thread\\.(?:verdict\\.note|asking\\.text)", "AwayView\\.rows\\.detail",
    "SecurityFinding\\.title", "FindingExplain\\.", "FindingEvent\\.text", "FindingFixHow\\.how", "ScanSummary\\.lead", "ScanRecord\\.missed", "SecurityItem\\.(?:missed|summary|results\\.words|why|words)", "RunStep\\.(?:detail|label)", "RoutineRun\\.(?:outcome|cause|rules\\.)",
    "ModelInfo\\.description", "CommandInfo\\.description", "McpAsk\\.message$", "ToolUpdate\\.step", "DshFrame\\.(?:error|notice)", "App(?:Ask|Use)Item\\.(?:title|why)", "AppOfferItem\\.why",
  ].join("|")})`,
);
/** What a person or an agent names a thing with, shown as it stands wherever it is: in a sentence of the engine's too, though the engine may have named it first. */
const THEIRS = /^(?:Thread|BotTask|BotRoutine|Bot|BotWait|SwarmWork|QueuedMessage|Project|DesignFileInfo|Offer|FoundSession)\.(?:title|for|name|text)/;
/** A property of a shared type, named as LINERS has it: "Item.text<\"notice\">". */
export function fieldName(d: ts.Node): string {
  const names: string[] = [(d as { name?: ts.Node }).name?.getText() ?? ""];
  for (let p = d.parent; p; p = p.parent) if ((ts.isPropertySignature(p) || ts.isTypeAliasDeclaration(p)) && p.name) names.unshift(p.name.getText());
  const kind = d.parent && ts.isTypeLiteralNode(d.parent) ? d.parent.members.find((m) => m.name?.getText() === "kind") : undefined;
  return names.join(".") + (kind && ts.isPropertySignature(kind) && kind.type ? `<${kind.type.getText()}>` : "");
}

/** The fields the app says by hand (`tr` in App.tsx and ServerPage.tsx), the first the engine's own and the second an agent's or a person's too. */
const NOTICE = /^EngineEvent\.(title|body)</;
/** A field as the window names it, for its list of what is said only there: with its item's kind, but not with all the kinds an item can have. */
export const nameIn = (field: string) => field.replace(/<(?!"\w+">).*$/, "");
/** What the engine answers a window with when it can't, said where the answer comes in (ui/src/app/engine.ts): one of its own errors, or a program's words. */
const ERRORS = "Error";
/** What is thrown with words for the person: an error, and what a team's work asks when it can't come in (swarm-gather.ts Ask), whose own kinds say theirs in `super`. */
const THROWN = /Error$|^Ask$/;
/** Where the engine puts one note together of whole sentences, each of which is looked for by itself as well: what came in of a team's work, what didn't and why. */
const TOGETHER = /^engine\/src\/swarm(?:-gather)?\.ts$/;
/** Why an agent's work stayed out: handed on there in types with no name, so it is known by what it is called. */
const WHY_OUT = /^(?:why|cut)$/;
const isAsk = (n: ts.Node) => Boolean(ts.findAncestor(n, ts.isClassDeclaration)?.heritageClauses?.some((h) => h.types.some((t) => t.expression.getText() === "Ask")));
/** What is only ever for show, or switched off: a made-up run's own words, and the old Routines'. */
const FOR_SHOW = /\/(?:demo[\w-]*|security-demo|routines)\.ts$/;
const ownWords = (key: string) => bare(key).replace(/\{\d+\}/g, " ").match(/[A-Za-z][A-Za-z'’]+/g)?.length ?? 0;

/** The engine with its types, and the frame's own script, whose checks reach the page as the engine's words do. */
function engineProgram() {
  const cfg = ts.getParsedCommandLineOfConfigFile(join(ROOT, "engine/tsconfig.json"), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, " ")); } })!;
  const p = ts.createProgram([...cfg.fileNames.filter((f) => !slash(f).includes("/engine/test/")), join(ROOT, "contracts/src/frame-agent.js")], { ...cfg.options, allowJs: true });
  const checker = p.getTypeChecker();
  return { checker, files: p.getSourceFiles().filter((f) => /^(?:engine|contracts)\/src\//.test(rel(f.fileName))) };
}
/**
  The engine's words, as they come together: `sentences`, each with where it is and what its gaps can hold; `words`, those that can stand in one;
  `near`, by a field, what is said only there, since it is too short to be looked for anywhere else.
  `asked` is what is known of a piece already (not-words.json).
*/
function engineSaid(asked: (key: string) => boolean, isName: (words: string) => boolean) {
  const { checker, files } = engineProgram();
  const { can, value, each, writes, again } = engineWords(checker, files, isName, (d) => rel(d.getSourceFile().fileName).startsWith("contracts/") && LINERS.test(fieldName(d)), (d) => THEIRS.test(fieldName(d)));
  const sites = new Map<ts.Node, Site>();
  for (const f of files) for (const s of piecesOf(f, LEFT[rel(f.fileName)])) if (s.kind === "template") sites.set(s.node, s);
  /** Some words as a piece: a template as it is written, and else the words put together, whose gaps are plain. */
  const pieceOf = (w: Fill): { key: string; gaps: Gap[]; slots: Can[] } => {
    const site = w.whole && sites.get(w.whole);
    return site ? { key: site.key, gaps: site.gaps, slots: site.gaps.map((g, i) => (g.plural ? { own: new Map(), open: true } : w.gaps[i])) } : { key: w.said.trim(), gaps: w.gaps.map((_, i) => ({ code: `{${i}} of ${codeAt(w.node)}` })), slots: w.gaps };
  };
  const forShow = (w: Fill) => w.of.some((n) => FOR_SHOW.test(rel(n.getSourceFile().fileName)));
  /** Gaps with only marks between them ("{0}: {1}"): nothing to translate, but what stands in them is. */
  const onlyMarks = (key: string) => !/\p{L}/u.test(bare(key).replace(/\{\d+\}/g, ""));
  // A long one that begins as a command does is a sentence about it ("git checkout with a name puts back…").
  /** Two small words are what a list of classes looks like, and "no version" is one of the engine's all the same. */
  // And what is wrong with a manifest begins with the key it is about, "dsh.host is a .js file in the package, by its path in it."
  const forPerson = (key: string) => (/^(?:no|a|an|the|its|their) \p{Ll}+$|^[a-z][\w.[\]{}]* (?:is|has|must|names|gives) .*\.$/u.test(key) && !asked(key)) || seemsForPerson(key);
  const seemsForPerson = (key: string) => (["words", "word", "lower", "unit", "key"].includes(looksOf(bare(key))) || (looksOf(bare(key)) === "command" && (ownWords(key) > 8 || /[\p{L}}](?:\.(?: |$)|,$)/u.test(key)))) && !/\b[Tt]he (?:person|user)\b|\b[a-z]+_[a-z]+\b|[\u0000-\u001f]/.test(key) && !asked(key);
  const sentences = new Map<string, { node: ts.Node; gaps: Gap[]; ask?: string }>();
  const words = new Map<string, { node: ts.Node; gaps: Gap[]; of: string }>();
  const kept: KeptGaps = { of: {}, in: {}, near: {} };
  const join2 = (a: Slot[] | undefined, b: Slot[]): Slot[] => (a ? b.map((s, i) => [...new Set([...(a[i] ?? []), ...s])].sort()) : b);
  /** A sentence's gaps with what each can hold. One that only makes an English plural holds one of two words, which no translation needs. */
  const slotsIn = (gaps: readonly Gap[], cans: readonly Can[], of: string): Slot[] => gaps.map((g, i) => (g.plural ? [...g.plural] : slotOf(cans[i], of)));
  /** Words with gaps by a name of their own each time they are met, since the same words hold others elsewhere; those that hold the same become one after (`alike`). */
  const named = new Map<Fill, string>();
  const nameOf = (key: string, w: Fill) => named.get(w) ?? named.set(w, `${key}~${named.size + 2}`).get(w)!;
  /** What a gap can hold, written down, with its words asked for. */
  const slotOf = (c: Can | undefined, of: string): Slot => {
    if (!c) return [];
    const out: Slot = [...(c.open ? [ANY] : []), ...(c.number ? [NUMBER] : []), ...(c.time ? [TIME] : []), ...(c.error ? [ERROR] : [])];
    for (const w of c.own.values()) {
      const p = pieceOf(w);
      const show = forShow(w);
      const good = !show && forPerson(p.key);
      const holds = p.slots.some((x) => x.own.size || x.number || x.time || x.error);
      if (good && !words.has(p.key) && !sentences.has(p.key)) words.set(p.key, { node: w.node, gaps: p.gaps, of });
      if (good && TOGETHER.test(rel(w.node.getSourceFile().fileName)) && /^[\p{Lu}@{].*\.$/u.test(p.key) && (ownWords(p.key) > 1 || p.gaps.length > 2) && !sentences.has(p.key)) sentence(p.key, w.node, p.gaps, p.slots);
      // Where anything can stand, a name the engine has itself tells nothing.
      if ((good || !c.open || (onlyMarks(p.key) && holds)) && !(show && c.open)) {
        const name = holds ? nameOf(p.key, w) : p.key;
        out.push(name);
        if (holds && !kept.in[name]) (kept.in[name] = []), (kept.in[name] = slotsIn(p.gaps, p.slots, of));
      }
    }
    return out.length === 1 && out[0] === ANY ? [] : [...new Set(out)].sort();
  };
  const sentence = (key: string, node: ts.Node, gaps: Gap[], slots: Can[], ask?: string) => {
    if (!sentences.has(key)) sentences.set(key, { node, gaps, ...(ask && { ask }) });
    else if (!ask) delete sentences.get(key)!.ask;
    if (!slots.length || asked(key)) return;
    const file = (kept.of[rel(node.getSourceFile().fileName)] ??= {});
    const all = join2(file[bare(key)], slotsIn(gaps, slots, key));
    if (all.some((s) => s.length)) file[bare(key)] = all;
  };
  /** All that can come somewhere a person reads it. */
  const comes = (c: Can, field?: string, lines = new Set<Fill>()) => {
    for (const w of c.own.values()) {
      if (forShow(w) || lines.has(w)) continue;
      const p = pieceOf(w);
      // A text of several lines is looked for line by line.
      if (p.key.includes("\n") || p.slots.some((x) => [...x.own.values()].some((y) => y.said.startsWith("\n")))) {
        lines.add(w);
        p.slots.forEach((x) => comes(x, field, lines));
        if (onlyMarks(p.key)) continue;
      }
      const others = field !== undefined && (EITHER.test(field) || NOTICE.exec(field)?.[1] === "body" || field === ERRORS);
      const nearby = (at: string, k: string) => void ((kept.near[at] ??= others && at !== ANY ? [OTHERS] : []).includes(k) || kept.near[at].push(k));
      // With only marks of its own it is known by what stands in its gaps, anywhere by enough of that and in its field by any.
      if (onlyMarks(p.key) && p.slots.some((x) => x.own.size)) {
        const name = `${slotOf({ own: new Map([["", w]]), open: false }, p.key)[0]} @${rel(w.node.getSourceFile().fileName)}`;
        nearby(ANY, name);
        if (field) nearby(nameIn(field), name);
      }
      // What Liner Code posts on a team's board is told to an agent ("the person", "[stall]") where the person reads along.
      if (!forPerson(p.key) && !(field && nameIn(field) === "SwarmPost.text" && /\p{Ll}{2} \p{Ll}/u.test(p.key) && !asked(p.key))) continue;
      sentence(p.key, w.node, p.gaps, p.slots);
      if (field && ownWords(p.key) < (others && field !== ERRORS ? 8 : 2) && (p.gaps.length || (others && !/\s/.test(p.key)))) nearby(nameIn(field), bare(p.key));
    }
  };
  // All there is to ask, noted first, since it is asked more than once (gaps.ts, `again`).
  const asks: [ask: () => Can[], take: (found: Can[]) => void][] = [];
  for (const { e, props } of writes()) {
    if (FOR_SHOW.test(rel(e.getSourceFile().fileName))) continue;
    // The line a message shows for what an agent was sent, which goes to the engine's own calls with no type (`shown: { text: "Fix this: …" }`), and is said by hand (ui/src/app/chat-cards.ts).
    if (ts.isPropertyAssignment(e.parent) && e.parent.name.getText() === "text" && ts.isPropertyAssignment(e.parent.parent.parent) && e.parent.parent.parent.name.getText() === "shown") asks.push([() => [value(e)], ([c]) => comes(c)]);
    const fields = [...new Set(props.filter((d) => rel(d.getSourceFile().fileName).startsWith("contracts/")).map(fieldName))].filter((f) => LINERS.test(f) || EITHER.test(f) || NOTICE.test(f));
    const list = fields.some((f) => f.endsWith(".left")) && checker.isArrayType(checker.getTypeAtLocation(e));
    if (fields.length) asks.push([() => [list ? each(e) : value(e)], ([c]) => fields.forEach((f) => comes(c, f))]);
    if (TOGETHER.test(rel(e.getSourceFile().fileName)) && (ts.isBinaryExpression(e.parent) && e.parent.left.getText() === "why" ? true : props.some((d) => WHY_OUT.test((d as { name?: ts.Node }).name?.getText() ?? "")))) asks.push([() => [value(e)], ([c]) => comes(c, "SwarmGather.left.why")]);
  }
  // What the engine says itself outside the window (say.ts): on the phone, on a page in the browser.
  const isSay = (c: ts.CallExpression) => /(?:^|\.)say$/.test(c.expression.getText()) && rel(checker.getResolvedSignature(c)?.declaration?.getSourceFile().fileName ?? "") === "engine/src/say.ts";
  for (const f of files) {
    const path = rel(f.fileName);
    const said = (n: ts.Node) => {
      // Looked up with its gaps open (sayIn): what stands in them goes in as it is, or was said by itself.
      if (ts.isTaggedTemplateExpression(n) && rel(checker.getResolvedSignature(n)?.declaration?.getSourceFile().fileName ?? "") === "engine/src/say.ts") {
        const [texts, gaps] = ts.isTemplateExpression(n.template) ? [[n.template.head.text, ...n.template.templateSpans.map((s) => s.literal.text)], n.template.templateSpans.map((s) => ({ code: s.expression.getText() }))] : [[n.template.text], []];
        sentence(texts.reduce((s, w, i) => `${s}{${i - 1}}${w}`), n.template, gaps, []);
      }
      if (ts.isCallExpression(n) && n.arguments.length === 2 && isSay(n)) asks.push([() => [can(n.arguments[0])], ([c]) => comes(c)]);
      ts.forEachChild(n, said);
    };
    if (f.text.includes("say.ts")) said(f);
    if (TO_AGENTS.test(path) && !ANSWERS.test(path)) continue;
    const visit = (n: ts.Node) => {
      if ((ts.isNewExpression(n) && THROWN.test(n.expression.getText())) || (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.SuperKeyword && isAsk(n))) for (const a of n.arguments ?? []) asks.push([() => [can(a)], ([c]) => comes(c, ERRORS)]);
      ts.forEachChild(n, visit);
    };
    visit(f);
    if (TO_AGENTS.test(path)) continue;
    // The small logic both sides share says some of the engine's sentences too.
    const shared = !path.startsWith("engine/") && !path.endsWith(".js");
    for (const s of piecesOf(f, LEFT[path])) {
      const way = shared ? { shown: s.kind === "template" && s.shown === "yes" && !s.here ? "yes" : "no", ask: undefined } : engineWay(s);
      if (way.shown !== "no") asks.push([() => slotsOf(s, can), (slots) => sentence(s.key, s.node, s.gaps, slots, way.ask)]);
    }
  }
  for (let i = 0; i < 2; i++) asks.forEach(([ask]) => ask()), again();
  for (const [ask, take] of asks) take(ask());
  // They are looked up with bare gaps, so one that would read as another there ("{0} {1:lives|live} on {2}.") is left out.
  const bares = new Set([...sentences.keys()].map(bare));
  for (const [key, { node, gaps }] of [...sentences]) {
    const path = rel(node.getSourceFile().fileName);
    const first = REFUSES.test(path) && /^[\p{Lu}“{]/u.test(key) && !asked(key) ? firstOf(key) : undefined;
    if (!first || bares.has(bare(first))) continue;
    bares.add(bare(first));
    const n = gaps.filter((_, i) => new RegExp(`\\{${i}[:}]`).test(first)).length;
    sentences.set(first, { node, gaps: gaps.slice(0, n) });
    const slots = kept.of[path]?.[bare(key)]?.slice(0, n);
    if (slots?.some((s) => s.length)) kept.of[path][bare(first)] ??= slots;
  }
  for (const k of sentences.keys()) words.delete(k);
  const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  // Where anything can stand, a whole sentence of the engine's is known as one already: only that one can be there is said, so that anywhere else such a sentence is somebody's own.
  const lean = (slots: Slot[]) => slots.map((s) => {
    const known = s.includes(ANY) ? s.filter((w) => /[.?…]$/.test(w) && sentences.has(w.replace(/~\d+$/, ""))) : [];
    return known.length ? [...new Set([...s.filter((w) => !known.includes(w) || /~\d+$/.test(w)), ERROR])].sort() : s;
  });
  for (const o of [kept.in, ...Object.values(kept.of)]) for (const k of Object.keys(o)) o[k] = lean(o[k]);
  alike(kept);
  return { sentences, words, gaps: { of: sorted(Object.fromEntries(Object.entries(kept.of).filter(([, o]) => Object.keys(o).length).map(([f, o]) => [f, sorted(o)]))), in: sorted(kept.in), near: sorted(Object.fromEntries(Object.entries(kept.near).map(([f, l]) => [f, l.sort()]))) } satisfies KeptGaps };
}
/** Where what can keep a bot from moving is said. The switch of Always on says only why, which is the first sentence (engine/src/always-on.ts firstSentence), so that one is a sentence of the engine's by itself too. */
const REFUSES = /^engine\/src\/(?:servers|bot-move|move-along|telegram\/telegram|apps-composio\/(?:service|account)|instabox\/(?:boxes|client))\.ts$/;
const firstOf = (key: string) => /^(?:“[^”]*”|[^“])*?[.!?](?=\s+\S)/u.exec(key)?.[0];
/** Words that hold the same wherever they were met are one, and those that don't are numbered from two. */
function alike(kept: KeptGaps) {
  const plain = (name: string) => name.replace(/~\d+$/, "");
  let names = new Map<string, string>();
  const as = (slots: Slot[], self?: string) => slots.map((s) => [...new Set(s.map((w) => (w === self ? "itself" : (names.get(w) ?? w))))].sort());
  // Two are one when what stands in their gaps is, so the innermost are told first, and it is gone over until nothing more is found alike.
  for (let had = -1; had !== names.size; ) {
    had = names.size;
    const first = new Map<string, string>();
    for (const [name, slots] of Object.entries(kept.in)) {
      if (names.has(name)) continue;
      const id = `${plain(name)} ${JSON.stringify(as(slots, name))}`;
      if (first.has(id)) names.set(name, first.get(id)!);
      else first.set(id, name);
    }
  }
  const left = Object.keys(kept.in).filter((name) => !names.has(name));
  const count = new Map<string, number>();
  const final = new Map(left.map((name) => [name, (count.set(plain(name), (count.get(plain(name)) ?? 0) + 1), count.get(plain(name)) === 1 ? plain(name) : `${plain(name)}~${count.get(plain(name))}`)] as const));
  names = new Map([...final, ...[...names].map(([name, to]) => [name, final.get(to) ?? final.get(names.get(to)!) ?? to] as const)]);
  kept.in = Object.fromEntries(left.map((name) => [final.get(name)!, as(kept.in[name])]));
  for (const file of Object.values(kept.of)) for (const k of Object.keys(file)) file[k] = as(file[k]);
  for (const k of Object.keys(kept.near)) kept.near[k] = [...new Set(kept.near[k].map((w) => w.replace(/^(.*~\d+)( @.*)$/s, (_all, name: string, at: string) => (names.get(name) ?? name) + at)))].sort();
}
/** What a template's gaps can hold: none is asked of one that only makes an English plural. */
const slotsOf = (s: Site, can: (e: ts.Node) => Can): Can[] => (ts.isTemplateExpression(s.node) ? s.node.templateSpans.map((x, i) => (s.gaps[i].plural ? { own: new Map(), open: true } : can(x.expression))) : []);

/* ---------- All of it ---------- */

const F = ts.TypeFlags;
/** Whether the code there wants one of a set of words, not any text. */
const isFixed = (t: ts.Type | undefined) => {
  const kinds = !t ? [] : t.isUnion() ? t.types : [t];
  return !kinds.some((x) => x.flags & (F.String | F.TemplateLiteral)) && kinds.some((x) => x.flags & F.StringLiteral);
};
/** Whether a value is text, or nothing. */
const isText = (t: ts.Type) => (t.isUnion() ? t.types : [t]).every((x) => x.flags & (F.StringLike | F.Undefined | F.Null));
/** Ends where words leave the window: a call to the engine, whose `title` or `name` a person sees again, and whose `text` an agent reads. */
const leaves = (e: End) => e.at === "never" && /^given to (?:rpc|rpcMac|rpcAt|setItem|CustomEvent)$/.test(e.why ?? "") && !(ts.isPropertyAssignment(e.node.parent) && /^(?:title|name)$/.test(e.node.parent.name.getText()));

/** Ends where the code goes by the words themselves: they are compared, looked for, cut by a pattern, or a table's key. */
const reads = (e: End) => e.at === "never" && /^(?:compared|a key|(?:given to )?(?:includes|indexOf|lastIndexOf|startsWith|endsWith|has|get|test|exec|match|matchAll|search|find|some|every|replace)(?:\(\))?)$/.test(e.why ?? "");
/** The other side of a comparison that says nothing of the words: nothing at all, or a mark ("`", "/"). */
const isNothing = (n: ts.Expression | undefined): boolean => !n || /^(?:undefined|null|false|true)$/.test(n.getText()) || (ts.isStringLiteralLike(n) && !/\p{L}/u.test(n.text)) || (ts.isRegularExpressionLiteral(n) && !/[a-z]{2}/i.test(n.text.replace(/\\p\{[^}]*\}|\\[a-z]|\[[^\]]*\]|\/[a-z]*$/gi, "")));
const codeOf = (e: End) => e.node.parent.getText().replace(/\s+/g, " ").slice(0, 120);

export function program(): { files: ts.SourceFile[]; checker: ts.TypeChecker } {
  const cfg = ts.getParsedCommandLineOfConfigFile(join(ROOT, "ui/tsconfig.json"), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, " ")); } })!;
  const p = ts.createProgram(cfg.fileNames, cfg.options);
  // Of the parts in ui/src/liner, only the ones the app draws with: what it brings in, and what those bring in.
  const used = new Set<string>();
  const follow = (f: ts.SourceFile) => {
    if (used.has(f.fileName)) return;
    used.add(f.fileName);
    for (const s of f.statements) {
      const from = (ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? ts.resolveModuleName(s.moduleSpecifier.text, f.fileName, cfg.options, ts.sys).resolvedModule?.resolvedFileName : undefined;
      const to = from && /\/ui\/src\/liner\//.test(from) ? p.getSourceFile(from) : undefined;
      if (to) follow(to);
    }
  };
  for (const f of p.getSourceFiles()) if (/\/ui\/src\/(?:app\/|main\.tsx)/.test(f.fileName)) follow(f);
  return { files: p.getSourceFiles().filter((f) => hasWords(rel(f.fileName)) && !LEFT[rel(f.fileName)]?.includes("*") && (used.has(f.fileName) || !rel(f.fileName).startsWith("ui/src/liner/"))), checker: p.getTypeChecker() };
}

export function collect(): { pieces: Piece[]; clashes: Clash[]; sites: Sites; said: string[]; gaps: KeptGaps } {
  const found = new Map<string, Piece>();
  const add = (s: Pick<Site, "key" | "gaps" | "here" | "node">, path: string, more: { ask?: string; engine?: true; fills?: string } = {}) => {
    const file = s.here ? path : undefined;
    const id = idOf(s.key, file);
    let p = found.get(id);
    if (!p) found.set(id, (p = { id, key: s.key, area: areaOf(path), ...(file && { file }), gaps: s.gaps, ...more, where: [], times: 0 }));
    if (p.key !== s.key) throw new Error(`Two pieces have the id ${id}.`);
    p.times++;
    // Known for certain somewhere is known; and what the app shows itself isn't only the engine's.
    if (!more.ask) delete p.ask;
    if (!more.engine) delete p.engine;
    if (!more.fills) delete p.fills;
    if (p.where.length < 2 && !p.where.some((w) => w.file === path)) p.where.push({ file: path, line: lineOf(s.node), code: codeAt(s.node) });
  };
  const clashes: Clash[] = [];
  const nots = readNots();
  const settledAt = (file: string, word: string) => Boolean(nots.settled[`${file}: ${word}`] || nots.same[file]?.some((x) => x === word || x.startsWith(`${word}@`)));
  const sites = { reads: {}, either: {}, lone: {}, left: {} } as Required<Sites>;
  const keep = (list: Record<string, string[]>, path: string, key: string) => {
    if (!(list[path] ??= []).includes(key)) list[path].push(key);
  };
  /** What the engine says itself, and so do the types and small logic it shares with the app: the only sentences looked for in what it sends. */
  const said = new Set<string>();
  const met = (word: string, at: ts.Node, e: End, meets: string, here = false) => {
    const path = (n: ts.Node) => rel(n.getSourceFile().fileName);
    clashes.push({ word, here, at: `${path(at)}:${lineOf(at)}`, file: path(e.node), meets, by: `${path(e.node)}:${lineOf(e.node)}`, code: codeOf(e) });
  };

  const left = new Set(Object.values(nots.reasons).flat());
  const names = new Set(Object.entries(nots.reasons).flatMap(([why, l]) => (why.startsWith("A name") ? l : [])));
  const engine = engineSaid((key) => left.has(key), (words) => names.has(words));
  const { files, checker } = program();
  const { endsOf } = flows(checker, files);
  /** Whether an expression is text the engine sends or keeps, always its English: a project's name, a skill's. */
  const isKept = (n: ts.Expression | undefined) => {
    if (!n || !ts.isPropertyAccessExpression(n) || /^(?:id|key|ref|src|path)$|Id$/.test(n.name.text)) return false;
    const ds = checker.getSymbolAtLocation(n.name)?.declarations ?? [];
    return ds.length > 0 && ds.every((d) => ts.isPropertySignature(d) && rel(d.getSourceFile().fileName).startsWith("contracts/")) && isText(checker.getTypeAtLocation(n)) && !isFixed(checker.getTypeAtLocation(n));
  };
  const compared: { word: string; node: ts.Node; path: string }[] = [];
  const shownWords = new Set<string>();
  for (const f of files) {
    const path = rel(f.fileName);
    const all = piecesOf(f, LEFT[path]);
    const values = new Set(all.filter((s) => s.shown === "no" && s.kind === "string" && /^(?:compared|a key|the )/.test(s.why ?? "") && !settledAt(path, s.key)).map((s) => s.key));
    for (const s of all) {
      if (s.shown === "no" && s.kind === "string" && /^(?:compared|a key|given to (?:includes|indexOf|startsWith|endsWith|has|get|Set|Map))$/.test(s.why ?? "") && /^words?$/.test(looksOf(s.said))) compared.push({ word: s.key, node: s.node, path });
      if (s.shown === "no") continue;
      const lone = s.shown === "ask" && s.here;
      const inCode = s.kind === "string" || s.kind === "template";
      const way = inCode ? endsOf(s.node) : [];
      const ends = way.filter((e) => e.why !== "replace()");
      const onScreen = ends.some((e) => e.at !== "never" && e.at !== "free");
      // One of a set of values, or never on screen: the code's own.
      const fixed = lone && isFixed(checker.getContextualType(s.node as ts.Expression));
      if (lone && ((fixed && /^\p{Ll}/u.test(s.key)) || (!onScreen && (fixed || ends.length)))) continue;
      // What only an agent is told, a word in a gap of its message too: the build leaves this place in English, whatever the same words say elsewhere.
      if (inCode && ends.length && ends.every((e) => e.at === "never") && ends.some(leaves)) {
        if (!lone) keep(sites.left, path, pieceKey(f.text, s.start, s.end));
        continue;
      }
      // One the code also goes by ("pair", "files") is a value that happens to be shown somewhere, unless each of those comparisons was settled by hand
      // ("today"). So is one compared by a name (`x.id === value`) where the file has the same word as an id or a value too ("auto").
      const goesBy = lone && onScreen && ends.some((e) => e.at === "never" && ((e.meets ?? []).some((m) => (/^\p{Ll}+$/u.test(m) || m.includes(s.key)) && !settledAt(rel(e.node.getSourceFile().fileName), m)) || (e.why === "compared" && values.has(s.key))));
      if (goesBy) continue;
      if (lone) keep(sites.lone, path, loneKey(f.text, s.start, s.said));
      // Nowhere it ends is on screen: it is likely the code's own, a selector or a name kept somewhere.
      const kept = !lone && s.shown === "yes" && inCode && placeOf(s.node).at === "free" && ends.length > 0 && ends.every((e) => e.at === "never") ? ends.find((e) => e.meets?.length || /^(?:startsWith|endsWith|match|split|the |a condition|given to (?:startsWith|endsWith|test|exec|match|split|querySelector|querySelectorAll|closest|matches|rpc))/.test(e.why ?? "")) : undefined;
      add(s, path, kept ? { ask: `the code only hands it on or compares it (${kept.why})` } : lone && !onScreen ? { ask: s.why } : s.shown === "ask" && !lone ? { ask: s.why } : {});
      if (!s.here) shownWords.add(s.key);
      if (path.startsWith("contracts/") && !s.here) said.add(s.key);
      for (const e of way) for (const m of e.meets ?? []) met(s.key, s.node, e, m, Boolean(s.here));
      if (lone) continue;
      // What the engine keeps is English, and a word shown is not: `project.name === NO_PROJECT`.
      for (const e of ends) if (reads(e) && isKept(e.other)) met(s.key, s.node, e, codeOf(e));
      // Shown, and told to an agent as well: it would get half a sentence in each language.
      const told = onScreen ? ends.find((e) => leaves(e) && /^given to rpc/.test(e.why ?? "")) : undefined;
      if (told) clashes.push({ word: s.key, here: false, at: `${path}:${lineOf(s.node)}`, file: path, meets: s.key, by: `${rel(told.node.getSourceFile().fileName)}:${lineOf(told.node)}`, code: `it is sent: ${codeOf(told)}` });
    }
  }
  // A word compared somewhere that is shown somewhere, whether or not the one was seen to come to the other: a state kept by a setter isn't followed.
  for (const c of compared) if (shownWords.has(c.word)) met(c.word, c.node, { at: "never", node: c.node }, c.word);
  // Where the app shows what the engine wrote.
  const fields = new Map<ts.Node, "reads" | "either" | undefined>();
  const fieldOf = (d: ts.Node) => {
    if (!fields.has(d)) fields.set(d, !rel(d.getSourceFile().fileName).startsWith("contracts/") ? undefined : LINERS.test(fieldName(d)) ? "reads" : EITHER.test(fieldName(d)) ? "either" : undefined);
    return fields.get(d);
  };
  /** Which list a field is in. One that is of several types counts as the strictest of them. */
  const listOf = (s: ts.Symbol | undefined) => {
    const all = (s?.declarations ?? []).map(fieldOf);
    return !all.length || all.includes(undefined) ? undefined : all.includes("either") ? "either" : "reads";
  };
  /** And its name, when it has sentences that are said only there. */
  const nearOf = (s: ts.Symbol | undefined) => [...new Set((s?.declarations ?? []).map((d) => nameIn(fieldName(d))))].filter((f) => engine.gaps.near[f]).sort().join("|");
  /** The property a name was taken out of an object by, `const { why } = plan`. */
  const takenBy = (n: ts.Identifier) => {
    const d = checker.getSymbolAtLocation(n)?.declarations?.[0];
    if (!d || !ts.isBindingElement(d) || !ts.isObjectBindingPattern(d.parent) || d.name === n) return undefined;
    return checker.getTypeAtLocation(d.parent).getProperty((d.propertyName ?? d.name).getText());
  };
  for (const f of files) {
    const path = rel(f.fileName);
    if (!path.startsWith("ui/src/app/")) continue;
    const visit = (n: ts.Node) => {
      const field = ts.isPropertyAccessExpression(n) ? checker.getSymbolAtLocation(n.name) : ts.isIdentifier(n) && !(n.parent as { name?: ts.Node }).name ? takenBy(n) : undefined;
      const list = field && listOf(field);
      if (list && placeOf(n).at !== "never" && isText(checker.getTypeAtLocation(n)) && !(LEFT[path] && holders(n).some((h) => LEFT[path].includes(h)))) {
        const ends = endsOf(n);
        // One whose English is cut by a pattern right there (`title.replace(/^Search for /, "")`) stays as it came: what is left of it is no sentence of Liner's.
        const cut = ends[0]?.why === "replace()" && ends[0].node.getStart() === n.getStart();
        if (!cut && ends.some((e) => e.at !== "never" && e.at !== "free")) {
          // Said in the language here, and the code goes by it further on in this file, or sends it back to the engine, which knows its own words alone.
          for (const e of ends) {
            for (const m of e.meets ?? []) met(n.getText(), n, e, m);
            if (!e.meets?.length && ((reads(e) && !isNothing(e.other) && e.node.getSourceFile() === f) || (leaves(e) && /^given to rpc/.test(e.why ?? "")))) met(n.getText(), n, e, codeOf(e));
          }
          const near = nearOf(field);
          keep(sites[list], path, readKey(f.text, n.getStart(), n.getText()) + (near && `\t${near}`));
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(f);
  }
  for (const f of filesIn("desktop/src")) {
    const path = rel(f);
    if (!hasWords(path)) continue;
    for (const s of piecesOf(parse(f, readFileSync(f, "utf8")), LEFT[path])) if (s.shown === "yes" || (s.shown === "ask" && !s.here)) add(s, path, s.shown === "ask" ? { ask: s.why } : {});
  }
  // And what the frame's own script says of a design (its checks), which reaches the page the same way.
  for (const [key, { node, gaps, ask }] of engine.sentences) {
    const path = rel(node.getSourceFile().fileName);
    // What the shared types and logic say was found with the app's.
    if (path.startsWith("contracts/") && !path.endsWith(".js") && said.has(key)) continue;
    add({ key, gaps, node }, path, { engine: true, ...(ask && { ask }) });
    said.add(key);
  }
  for (const [key, { node, gaps, of }] of engine.words) add({ key, gaps, node }, rel(node.getSourceFile().fileName), { engine: true, fills: of });
  for (const part of Object.values(sites)) for (const list of Object.values(part)) list.sort();
  const byFile = (r: Record<string, string[]>) => Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { pieces: [...found.values()], clashes, sites: { reads: byFile(sites.reads), either: byFile(sites.either), lone: byFile(sites.lone), left: byFile(sites.left) }, said: [...said].sort(), gaps: engine.gaps };
}

/** The pieces nobody has answered yet: no translation, and not said to be no words for a person. */
export const missing = (pieces: readonly Piece[], d: Dictionary) => pieces.filter((p) => {
  const s = { key: p.key, here: Boolean(p.file) };
  const path = p.file ?? p.where[0].file;
  return wordFor(d, path, s) === undefined && notFor(d, path, s) === undefined && !p.where.every((w) => d.here.get(w.file)?.has(p.key));
});

/** The clashes nobody has settled: the compared word changes with the shown one (`same`), isn't translated at all, or has a reason it can stay (`settled`). */
export function unsettled(clashes: readonly Clash[], d: Dictionary, nots: NotWords = readNots()): Clash[] {
  const seen = new Set<string>();
  return clashes.filter((c) => {
    const id = `${c.file}: ${c.meets}`;
    // A word that stays English is the same on both sides.
    if (notFor(d, c.at.slice(0, c.at.lastIndexOf(":")), { key: c.word, here: c.here }) !== undefined) return false;
    if (seen.has(id) || d.same.get(c.file)?.has(c.meets) || nots.settled[id] || nots.settled[`${c.file}: *`]) return false;
    seen.add(id);
    return true;
  });
}
