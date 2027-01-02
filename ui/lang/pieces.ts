/*
  Finds the pieces of English a person reads in a source file. English stays in the source as it is written; the build wraps each
  piece that has a translation (transform.ts), `npm run words` lists them all (words.ts), and both go by what is worked out here, so
  what a translator is shown and what the app then shows are the same pieces.

  A piece is JSX text, an attribute's string, a string, or a template. Its key is its words with the white space at both ends taken
  off, and a numbered gap for each inner expression: "{0} files to review". A gap that only chooses between an English singular and
  plural says so in the key, "{0} {1:file|files} changed" and "{0} file{1:|s}", since a translation may leave that gap out. Text
  and expressions that stand in one line of JSX are one piece too, so the words can change places: `No {what} matches “{q}”.`

  Whether a piece is for a person is judged by where it stands and what it looks like. Where it stands: a compared value, a key, a
  class name, an id, an argument of rpc() is never one; a title, a label, a child of an element always is. What it looks like: a
  sentence is one; a path, a colour, a list of classes isn't. A lone lower-case word in neither place could be either ("done"):
  it is a question for whoever translates it, in that one file, and stays English until it is answered.
*/
import ts from "typescript";

/** A gap's expression as it is written, and the two words it chooses between when it only makes an English plural. */
export type Gap = { code: string; plural?: [string, string] };
export type Shown = "yes" | "ask" | "no";
export type Site = {
  /** `text`: JSX text alone. `run`: JSX text with what stands between it. `attr`: an attribute's plain string. */
  kind: "text" | "run" | "attr" | "string" | "template";
  start: number;
  end: number;
  /** The words as they are, white space at both ends too, with bare gaps ({0}): what the running app looks up, trimmed. */
  said: string;
  /** The words a dictionary has them by: trimmed, its plural gaps spelled out. */
  key: string;
  gaps: Gap[];
  shown: Shown;
  /** Why it isn't for a person, or what the question is. */
  why?: string;
  /** Its answer counts for this file alone. */
  here?: boolean;
  /** For a run: its children, from the first to the last. */
  parts?: readonly ts.JsxChild[];
  node: ts.Node;
};

const S = ts.SyntaxKind;
const COMPARES = new Set<ts.SyntaxKind>([S.EqualsEqualsEqualsToken, S.ExclamationEqualsEqualsToken, S.EqualsEqualsToken, S.ExclamationEqualsToken, S.InKeyword, S.InstanceOfKeyword, S.LessThanToken, S.GreaterThanToken]);

/** Attributes and properties whose words are for a person, a lone lower-case one too. A sentence is one anywhere. */
const SHOWN_NAMES = new Set(
  "title label note text words word line lines hint tip placeholder alt aria-label aria-description aria-valuetext aria-roledescription aria-placeholder say says said sub subtitle heading aside empty noun verb unit kicker description sentence message caption headline keywords confirmLabel cancelLabel confirm denyLabel approveLabel approvedText deniedText hintLabel doneLabel closeLabel agentWord agentNote data-name".split(" "),
);
/** Those that are never words, whatever they look like. */
const NEVER_NAMES = new Set(
  "className class id key type role href src srcDoc srcSet d transform transformOrigin viewBox style css accept sandbox allow rel target method name-id htmlFor form lang dir cursor display position overflow transition animation easing ease font fontFamily fontWeight fontVariantNumeric background backgroundImage backgroundColor color colour fill stroke stopColor filter clipPath mask boxShadow border borderRadius width height inset margin marginTop padding gap flex grid gridTemplateColumns gridTemplateRows gridArea justifyContent alignItems textAlign whiteSpace wordBreak pointerEvents userSelect willChange contain visibility zIndex opacity translate rotate scale left right top bottom minWidth maxWidth minHeight maxHeight points gradientUnits gradientTransform patternUnits autoComplete autoCapitalize autoCorrect inputMode decoding loading crossOrigin referrerPolicy triggerClass popClass menuClass rowClass wrapClass bodyClass cls glyph icon mark kind tone variant size align side anchor place trail event channel selector tag tagName attr regex pattern re path file folder dir cwd url base host zone locale timeZone command cmd argv args ref model provider mime contentType content-type encoding code keys when at tint ink hue swatch slug ext".split(" "),
);
/** Of those, the ones that hold several words of code: anything else with a sentence in it (`target: "a frame"`, a table's own key) is for a person after all. */
const CODE_NAMES = /^(?:class|className|cls|style|css|d|transform|viewBox|href|src|srcDoc|srcSet|accept|sandbox|allow|rel|when|transition|animation|easing|ease|font\w*|background\w*|filter|clipPath|mask|boxShadow|border\w*|inset|margin|padding|flex|grid\w*|points|regex|pattern|re|argv|args|command|cmd|selector|autoComplete|data-.*|aria-.*)$|Class$|ClassName$/;
/** An aria- or data- attribute is a state or an id, but for the few that are read out. */
const isNeverName = (n: string) => (NEVER_NAMES.has(n) || /Class$|ClassName$|Id$|Ref$|Key$/.test(n) || /^data-/.test(n) || (/^aria-/.test(n) && !SHOWN_NAMES.has(n)) || /^--/.test(n)) && !SHOWN_NAMES.has(n);

/** Calls whose arguments are never words for a person: another program's, a selector, a storage or event name, or what a word is compared with. */
const NEVER_CALLS = new Set(
  "rpc rpcMac rpcAt fetch querySelector querySelectorAll closest matches getElementById getElementsByClassName getElementsByTagName getAttribute hasAttribute removeAttribute toggleAttribute addEventListener removeEventListener dispatchEvent createElement createElementNS getPropertyValue setProperty removeProperty getContext getItem setItem removeItem keptRead keptWrite wordRead wordWrite textRead textWrite includes startsWith endsWith indexOf lastIndexOf has delete get match matchAll test exec search split localeCompare hasOwn hasOwnProperty RegExp Set WeakSet URL URLSearchParams CustomEvent Event KeyboardEvent MouseEvent matchMedia supports postMessage padStart padEnd require execCommand observe normalize charCodeAt getComputedStyle elementsFromPoint importModule sendSync invoke getPath setName setPath execFile execFileSync spawn spawnSync existsSync readFileSync writeFileSync appendFileSync mkdirSync".split(" "),
);
/** Calls that say something, or that count a noun: any word in them is for a person. */
const SHOWN_CALLS = new Set("plural unit counted toast success info message Error RpcError EngineAway TypeError say tr alert confirm".split(" "));
/** The array methods a value goes through without being looked at. */
const PASSES = new Set("filter join concat flat reverse slice at toSorted sort trim trimEnd trimStart toLowerCase toUpperCase".split(" "));
/** The array methods that compare. */
const LOOKS = new Set("includes indexOf lastIndexOf some every find findIndex findLast".split(" "));

/** Names of keys on a keyboard and of the language's own types, which are English words too ("Delete", "Home"): where one stands says which it is. */
const KEY_NAMES = new Set("Enter Escape Tab Backspace Delete ArrowUp ArrowDown ArrowLeft ArrowRight Home End PageUp PageDown Shift Control Meta Alt Space Boolean String Number Object Array".split(" "));

/** The words of JSX text as React gets them: each line trimmed, blank ones gone, the rest joined by a space. The same rule the compilers use. */
export function jsxWords(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/);
  let last = 0;
  for (let i = 0; i < lines.length; i++) if (/[^ \t]/.test(lines[i])) last = i;
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\t/g, " ");
    if (i > 0) line = line.replace(/^ +/, "");
    if (i < lines.length - 1) line = line.replace(/ +$/, "");
    if (line) out += i === last ? line : `${line} `;
  }
  return decode(out);
}
const NAMED: Record<string, string> = { nbsp: "\u00a0", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", hellip: "…", middot: "·", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", times: "×", copy: "©", rarr: "→" };
const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, d?: string, x?: string, n?: string) => (d ? String.fromCodePoint(Number(d)) : x ? String.fromCodePoint(parseInt(x, 16)) : (NAMED[n!] ?? unknown(all))));
/** A letter by a name this doesn't know would come out as that name once its piece is wrapped, so the build stops at it. */
const unknown = (name: string): never => {
  throw new Error(`${name} isn't in ui/lang/pieces.ts (NAMED): add the letter it stands for there, or write the letter itself.`);
};

/** The endings and small words English changes for one and for many. */
const PAIRS = new Set(["is|are", "was|were", "has|have", "it|them", "it|they", "its|their", "this|these", "that|those", "isn't|aren't", "doesn't|don't", "hasn't|haven't", "wasn't|weren't", "does|do", "goes|go", "It|They", "Its|Their", "This|These", "y|ies", "|s", "|es", "a|some", "one|ones", "itself|themselves"]);
const isEnding = (w: string) => /^(?:|s|es|y|ies)$/.test(w);
/** Whether a choice between two words is only English's one and many: it counts to one, or the words are a pair English makes so. */
export function pluralOf(e: ts.Expression): [string, string] | undefined {
  while (ts.isParenthesizedExpression(e)) e = e.expression;
  if (!ts.isConditionalExpression(e)) return undefined;
  const [a, b] = [e.whenTrue, e.whenFalse].map((x) => (ts.isStringLiteralLike(x) ? x.text : undefined));
  if (a === undefined || b === undefined || /[|{}]/.test(a + b)) return undefined;
  const c = e.condition.getText();
  const counts = /(?:[=!]==?|[<>]=?)\s*1$|(?:<|>=)\s*2$|^1\s*[=!]==?/.test(c);
  const pair = PAIRS.has(`${a}|${b}`) || PAIRS.has(`${b}|${a}`) || (a !== b && (`${a}s` === b || `${b}s` === a));
  // One without letters on either side is a mark, not a plural.
  return (counts || pair) && /[a-z]/i.test(a + b) ? [a, b] : undefined;
}

/** Whether a string is one side of a choice between English's one and many. */
const n1 = (n: ts.Node) => ts.isConditionalExpression(n.parent) && n.parent.condition !== n && Boolean(pluralOf(n.parent));

const gapOf = (e: ts.Node): Gap => {
  const code = e.getText().replace(/\s+/g, " ");
  const plural = ts.isExpression(e) ? pluralOf(e) : undefined;
  return { code: code.length > 120 ? `${code.slice(0, 119)}…` : code, ...(plural && { plural }) };
};
/** The key's gaps: bare in what the app looks up, a plural's two words in what the dictionary has. */
const spell = (texts: readonly string[], gaps: readonly Gap[], full: boolean) => texts.map((t, i) => t + (i < gaps.length ? (full && gaps[i].plural ? `{${i}:${gaps[i].plural!.join("|")}}` : `{${i}}`) : "")).join("");
/** A dictionary's key as the running app asks for it: its plural gaps bare. */
export const bare = (key: string) => key.replace(/\{(\d+):[^{}]*\}/g, "{$1}");

/* ---------- What it looks like ---------- */

type Look = "words" | "word" | "lower" | "caps" | "unit" | "command" | "key" | "code" | "none";
const CSS = /\b(?:cubic-bezier|linear-gradient|radial-gradient|calc|var|rgba?|hsla?|translate[XYZ3d]*|scale[XYZ]?|rotate[XYZ]?|url|clamp|min|max|blur|inset|repeat|minmax|circle|polygon|color-mix|steps|matrix)\(|^-?[\d.]+(?:px|r?em|vh|vw|fr|ms|deg|%)?(?:\s+-?[\d.]+(?:px|r?em|vh|vw|fr|ms|deg|%)?)*$|!important|\b\d+px\b.*\b(?:solid|auto|ease|\d+px|0)\b/;
const COMMAND = /^(?:npm|npx|pnpm|yarn|node|git|gh|glab|brew|curl|ssh|scp|cd|ls|rm|mkdir|sudo|claude|codex|opencode|hermes|python3?|pip|docker|uv|bun|irm|winget|xcrun|tailscale) (?:-|[a-z])/;
const COMMON = /^(?:a|an|the|and|or|of|to|in|on|is|are|for|with|it|its|your|you|by|at|as|not|no|this|that|from|when|has|have|was|were|be|can|will|more|new|than|so|if|but|all|one|up|out|off)$/;

/** What only a class, a selector or a property has: a prefix of ours, two hyphens or underscores, a bracket. */
const CLASS = /^(?:l[a-z]{0,2}|is|has|at|data|aria)-[a-z{]|--|_|\[/;

export function looksOf(said: string): Look {
  const gaps = /\{\d+\}/.test(said);
  const bareWords = said.replace(/\{\d+\}/g, " ").trim();
  if (!/\p{L}/u.test(bareWords)) return "none";
  const text = said.trim();
  if (/^(?:https?:|file:|data:|blob:|mailto:|\.{0,2}\/|~\/|<[a-z!/?]|#[0-9a-f]{3,8}$|[.#][a-z][\w-]*[\s>:.,[]|\[[a-z-]+[\]=^*$~|])/i.test(text)) return "code";
  // What a page may load and do, as a browser is told it.
  if (/\b(?:default|script|style|img|connect|font|media|frame|form|base|object|worker|child|manifest)-(?:src|action|uri|ancestors)\b/.test(text)) return "code";
  // The source of a pattern put together of others.
  if (/\(\?[:=!<]/.test(text)) return "code";
  if (/^(?:text|image|application)\/[\w.+-]+|^<\$|<!--|^[\w-]+="/.test(text)) return "code";
  if (CSS.test(text) || /^(?:#!|@echo |\((?:prefers|min|max|pointer|hover)[a-z-]*: )/.test(text)) return "code";
  // A selector: one of its own marks, or a class of ours by its prefix.
  if (/:(?:not|is|where|has|focus-visible|hover|scope)\b|\[[a-z-]+(?:[~^$*|]?=["']?[\w{}-]*["']?)?\]|(?:^|[\s,>+~\w])\.l[a-z]?-[a-z]/.test(text)) return "code";
  const parts = text.split(/\s+/);
  if (parts.length === 1) {
    if (gaps) {
      // What is left round the gaps: "{0}m", "{0}s", "v{0}" are for a person where they are shown; "bot:{0}", "lc-{0}" are ids.
      const left = text.replace(/\{\d+\}/g, " ").trim();
      // "{0}-hour" could be a length of time or an id ("{0}-left").
      if (/^\{\d+\}-\p{Ll}{3,}$/u.test(text)) return "unit";
      if (/^\p{L}{1,4}$/u.test(left) && !/^\{\d+\}\p{Lu}/u.test(text) && !COMMON.test(left.toLowerCase())) return "unit";
      if (/^[“”"'(‘’]*\p{Lu}?\p{Ll}+[“”"')‘’.…?!:,]*(?:\s+[“”"')‘’.…?!,:]+)?$/u.test(left) && !/[-_:/#=@$&]|\w\.\{|\}\.\w/.test(text)) return "word";
      return "code";
    }
    if (/^[“"'(‘]*\p{Lu}\p{Ll}+(?:['’]\p{Ll}+)?(?:[-–/]\p{L}\p{Ll}*)*[….?!:,)”"’']*$/u.test(text)) return KEY_NAMES.has(text) ? "key" : "word";
    if (/^\p{Ll}+(?:['’]\p{Ll}+)?$/u.test(text)) return "lower";
    if (/^\p{Ll}+(?:['’]\p{Ll}+)?[….?!:,)]$/u.test(text) || /^[(,.…]\p{L}+[….?!:,)]?$/u.test(text)) return "word";
    if (/^\p{Lu}{2,5}s?$/u.test(text)) return "caps";
    return "code";
  }
  // A length of time, "{0}h {1}m", before what looks like the letters of a drawing.
  if (gaps && parts.every((p) => /^(?:\{\d+\})?(?:h|m|min|s|d)?(?:\{\d+\})?$/.test(p))) return "unit";
  if (/^[MmLlHhVvCcSsQqTtAaZz\d\s.,{}-]+$/.test(text) && /^[Mm][\s\d.{-]|[\d}][Zz]$|[\s\d}][LHVCQAlhvcqa][\s\d{-]/.test(text)) return "code";
  // A list of classes or of a frame's powers, and one of properties: lower-case, with a class's marks or several hyphens, and no word that only prose has.
  const plain = parts.map((p) => p.replace(/[.,:;?!…()“”"']/g, "").replace(/\{\d+\}/g, ""));
  if (!plain.some((p) => COMMON.test(p)) && parts.every((p) => /^[a-z0-9{}[\]:%().,_*/#-]*$/.test(p)) && (parts.some((p) => CLASS.test(p) || (!gaps && /^[a-z]+:$/.test(p))) || parts.filter((p) => /[a-z]-[a-z{]/.test(p)).length > 1) && !/[.?…]$/.test(text)) return "code";
  if (/^[\w$.]+\(.*\)[;,]?$|=>|[{};]\s*$|^\{\s*"|&&|\|\||^@(?:media|keyframes|import|font)/.test(text.replace(/\{\d+\}/g, "")) && !/[.?!…]$/.test(text)) return "code";
  if (COMMAND.test(text)) return "command";
  // Gaps with only units left: "{0}h {1}m".
  if (gaps && bareWords.split(/\s+/).every((p) => /^\p{L}{1,2}$/u.test(p) && !COMMON.test(p.toLowerCase()))) return "unit";
  return "words";
}

/* ---------- Where it stands ---------- */

export type Place = { at: "never" | "shown" | "child" | "gap" | "free"; why?: string; fixed?: boolean; prop?: string; /** Never but for a sentence. */ soft?: boolean };
const never = (why: string): Place => ({ at: "never", why });
const neverNamed = (name: string): Place => ({ at: "never", why: `the ${name}`, soft: !CODE_NAMES.test(name) });

const nameOf = (n: ts.PropertyName | ts.JsxAttributeName | ts.BindingName | undefined): string => (!n ? "" : ts.isIdentifier(n) || ts.isStringLiteralLike(n) || ts.isPrivateIdentifier(n) ? n.text : ts.isJsxNamespacedName(n) ? n.getText() : "");
/** The last name of what is called, and what it is called on. */
function calleeOf(e: ts.Expression): { name: string; on: string } {
  while (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
  if (ts.isPropertyAccessExpression(e)) return { name: e.name.text, on: e.expression.getText() };
  return { name: ts.isIdentifier(e) ? e.text : e.kind === S.ImportKeyword ? "require" : e.kind === S.SuperKeyword ? "Error" : "", on: "" };
}

/** Where a value stands: up from it through what only passes it on, to what takes it. */
export function placeOf(node: ts.Node): Place {
  let n: ts.Node = node;
  let fixed = false;
  for (;;) {
    const p = n.parent;
    if (!p) return { at: "free", fixed };
    if (ts.isParenthesizedExpression(p) || ts.isNonNullExpression(p) || ts.isSatisfiesExpression(p) || ts.isSpreadElement(p) || ts.isAwaitExpression(p)) n = p;
    else if (ts.isAsExpression(p)) {
      if (p.type.getText() === "const") fixed = true;
      n = p;
    } else if (ts.isConditionalExpression(p)) {
      if (p.condition === n) return never("a condition");
      n = p;
    } else if (ts.isBinaryExpression(p)) {
      const op = p.operatorToken.kind;
      if (COMPARES.has(op)) return never("compared");
      if (op === S.EqualsToken && p.right === n) {
        const to = ts.isPropertyAccessExpression(p.left) ? p.left.name.text : "";
        const on = ts.isPropertyAccessExpression(p.left) ? p.left.expression.getText() : "";
        if (/dataset$|\bstyle$/.test(on)) return never("a state or a style");
        if (/^(?:textContent|innerText|title|placeholder|ariaLabel|alt)$/.test(to)) return { at: "shown" };
        return isNeverName(to) ? neverNamed(to) : { at: "free", fixed, prop: to };
      }
      if (op === S.BarBarToken || op === S.QuestionQuestionToken || op === S.PlusToken || op === S.CommaToken || op === S.AmpersandAmpersandToken) n = p;
      else return { at: "free", fixed };
    } else if (ts.isTemplateSpan(p)) {
      const t = p.parent;
      if (ts.isTaggedTemplateExpression(t.parent)) return never("a template of code");
      const outer = placeOf(t);
      if (outer.at === "never") return outer;
      return worded(t) ? { at: "gap" } : { at: outer.at === "child" || outer.at === "shown" ? outer.at : "free", fixed };
    } else if (ts.isPropertyAssignment(p)) {
      if (p.name === n) return never("a key");
      const name = nameOf(p.name);
      const held = insideNever(p);
      if (held) return held;
      if (isNeverName(name)) return neverNamed(name);
      if (SHOWN_NAMES.has(name)) return { at: "shown", prop: name };
      // A table asked by its key, `{ a: "x" }[k]`: where the table stands says it.
      let o: ts.Node = p.parent;
      while (ts.isParenthesizedExpression(o.parent) || ts.isAsExpression(o.parent) || ts.isSatisfiesExpression(o.parent)) o = o.parent;
      if (ts.isElementAccessExpression(o.parent) && o.parent.expression === o) n = o.parent;
      else return { at: "free", fixed: fixed || (ts.isAsExpression(o) && o.type.getText() === "const"), prop: name };
    } else if (ts.isJsxExpression(p)) {
      if (ts.isJsxAttribute(p.parent)) n = p;
      else return insideNever(p) ?? { at: "child" };
    } else if (ts.isJsxAttribute(p)) {
      const name = nameOf(p.name);
      if (isNeverName(name)) return neverNamed(name);
      return SHOWN_NAMES.has(name) ? { at: "shown", prop: name } : { at: "free", fixed, prop: name };
    } else if (ts.isArrayLiteralExpression(p)) {
      n = p;
    } else if (ts.isPropertyAccessExpression(p) && p.expression === n && ts.isCallExpression(p.parent) && p.parent.expression === p) {
      if (LOOKS.has(p.name.text)) return never("compared");
      if (PASSES.has(p.name.text)) n = p.parent;
      else return { at: "free", fixed };
    } else if (ts.isElementAccessExpression(p)) {
      if (p.argumentExpression === n) return never("a key");
      n = p;
    } else if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
      if (p.expression === n) return { at: "free", fixed };
      const { name, on } = calleeOf(p.expression);
      const i = (p.arguments ?? ([] as readonly ts.Node[])).findIndex((a) => a === n);
      if (name === "Map" || on === "console" || on === "performance" || /classList$/.test(on)) return never(`given to ${on || name}`);
      if (name === "setAttribute" && i === 1) {
        const a = (p.arguments![0] as ts.StringLiteral).text ?? "";
        return SHOWN_NAMES.has(a) ? { at: "shown" } : never("an attribute");
      }
      // The field a text was read from, which the look-up goes by.
      if (/^t[rw]$/.test(name) && i === 1) return never("a field's name");
      // A path put together: `join("Library", …)` of its parts, not a list's words joined.
      if (/^(?:join|resolve|relative)$/.test(name) && /^(?:path)?$/.test(on)) return never("a path");
      if (((name === "replace" || name === "replaceAll" || name === "set") && i === 0) || name === "setAttribute" || NEVER_CALLS.has(name)) return never(`given to ${name}`);
      const held = insideNever(p);
      if (held) return held;
      if (name === "join") return { at: "shown" };
      return SHOWN_CALLS.has(name) || on === "toast" ? { at: "shown" } : { at: "free", fixed, prop: name };
    } else if (ts.isCaseClause(p)) return never("compared");
    else if (ts.isTaggedTemplateExpression(p) || ts.isLiteralTypeNode(p) || ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isExternalModuleReference(p) || ts.isComputedPropertyName(p) || ts.isModuleDeclaration(p) || ts.isImportAttribute(p) || ts.isExpressionStatement(p)) return never("code");
    else if ((ts.isShorthandPropertyAssignment(p) || ts.isBindingElement(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isPropertySignature(p)) && (p as { name?: ts.Node }).name === n) return never("a key");
    else return insideNever(p) ?? { at: "free", fixed, prop: ts.isVariableDeclaration(p) ? nameOf(p.name) : undefined };
  }
}
/** Whether it is held, however deep, by what is never words: an object handed to rpc(), a style, a set of values. A function of its own ends the search. */
function insideNever(from: ts.Node): Place | undefined {
  for (let n = from; n.parent && !ts.isFunctionLike(n) && !ts.isStatement(n); n = n.parent) {
    const p = n.parent;
    if ((ts.isCallExpression(p) || ts.isNewExpression(p)) && p.expression !== n) {
      const { name, on } = calleeOf(p.expression);
      if (NEVER_CALLS.has(name) || on === "console" || /classList$/.test(on)) return never(`given to ${name}`);
    } else if (ts.isJsxAttribute(p) && isNeverName(nameOf(p.name))) return never(`the ${nameOf(p.name)}`);
    else if (ts.isPropertyAssignment(p) && p.name !== n && /^(?:style|css|className|class)$/.test(nameOf(p.name))) return never(`the ${nameOf(p.name)}`);
  }
  return undefined;
}

/* ---------- The pieces of one file ---------- */

/** Whole files with no word for a person, and the parts of others that are written for an agent or for a test of the app: by file, the names of what holds them ("*" is all of it). */
export type Left = Record<string, readonly string[]>;

/** A colour, a whole address, or a letter that is a mark ("M" for a file that changed): never words, wherever it stands. */
const SAME = /^(?:#[0-9a-f]{3,8}|(?:https?|file|data|blob):\S*|\p{L})$/iu;
const judged = (look: Look, said: string, place: Place, node: ts.Node, asText = false): { shown: Shown; why?: string; here?: boolean } => {
  // What stands in the page as text is read, whatever it looks like ("tok/s").
  if (asText && place.at === "child" && look === "code") return { shown: "yes" };
  // `kind: "Document"` could be the name that is shown or the value the code goes by: asked in its file, as a lone lower-case word is.
  if (place.at === "never" && place.soft && look === "word") return { shown: "ask", why: "a word for a person, or a value", here: true };
  if (place.at === "never" && !(place.soft && look === "words")) return { shown: "no", why: place.why };
  const surely = place.at !== "free";
  // Where only a person reads, what looks like code is asked about rather than dropped: an address and a file's name are the same in both languages, "add-on" isn't.
  if (look === "code" && surely && !insideCode(node) && !SAME.test(said.trim())) return { shown: "ask", why: "code, a name or an address, or words" };
  if (look === "none" || look === "code") return { shown: "no", why: "code" };
  if (look === "key") return surely ? { shown: "yes" } : { shown: "ask", why: "a word for a person, or the name of a key", here: true };
  if (look === "words") return { shown: "yes" };
  if (look === "command") return { shown: "ask", why: "a command, or a sentence" };
  if (look === "word") return { shown: "yes" };
  if (surely) return { shown: "yes" };
  if (look === "lower") return place.fixed ? { shown: "no", why: "one of a set of values" } : { shown: "ask", why: "a word for a person, or a value", here: true };
  return { shown: "ask", why: look === "caps" ? "a short name, or a value" : "a unit, or an id", here: true };
};

/** Text set as code or as a key says what is typed, and is the same in both languages. */
const insideCode = (n: ts.Node) => ts.isJsxElement(n) && /^(?:code|kbd|pre)$/.test(n.openingElement.tagName.getText());

/** The names of the functions, constants and properties that hold a node, outermost last. */
export function holders(node: ts.Node): string[] {
  const out: string[] = [];
  for (let n: ts.Node | undefined = node; n; n = n.parent) if ((ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n) || ts.isPropertyAssignment(n) || ts.isMethodDeclaration(n)) && n.name && ts.isIdentifier(n.name)) out.push(n.name.text);
  return out;
}

export const parse = (path: string, source: string): ts.SourceFile => ts.createSourceFile(path, source, ts.ScriptTarget.ESNext, true, /x$/.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** A template's words round its gaps, and the gaps. */
const templateParts = (t: ts.TemplateExpression) => ({ texts: [t.head.text, ...t.templateSpans.map((s) => s.literal.text)], gaps: t.templateSpans.map((s) => gapOf(s.expression)) });
/** Whether a template has words of its own round its gaps. */
export const worded = (t: ts.TemplateExpression) => {
  const { texts, gaps } = templateParts(t);
  return !["none", "code"].includes(looksOf(texts.map((x, i) => x + (i < gaps.length && !(gaps[i].plural && gaps[i].plural!.every(isEnding)) ? `{${i}}` : "")).join("")));
};

/** Every string, template and text of a file that has a letter in it, in order, with whether it is for a person. `left` is the file's own part of what is left out. */
export function piecesOf(file: ts.SourceFile, left: readonly string[] = []): Site[] {
  if (left.includes("*")) return [];
  const out: Site[] = [];
  const add = (kind: Site["kind"], node: ts.Node, start: number, end: number, texts: string[], gaps: Gap[], place: Place, parts?: readonly ts.JsxChild[]) => {
    const said = spell(texts, gaps, false);
    // A plural's ending says nothing alone, but a template of gaps with one in it ("{0} {1}{2:|s}") makes English plurals.
    const ending = (g: Gap) => Boolean(g.plural && isEnding(g.plural[0]) && isEnding(g.plural[1]));
    const seen = looksOf(texts.map((t, i) => t + (i < gaps.length && !ending(gaps[i]) ? `{${i}}` : "")).join(""));
    const look = seen === "none" && gaps.some(ending) ? "word" : seen;
    if (look === "none" || (kind === "string" && isEnding(said) && n1(node))) return;
    const held = left.length ? holders(node).find((h) => left.includes(h)) : undefined;
    out.push({ kind, node, start, end, said, key: spell(texts, gaps, true).trim(), gaps, ...(held ? { shown: "no" as const, why: "written for an agent, or for a test" } : judged(look, said, place, node, (kind === "text" || kind === "run") && !insideCode(node))), ...(parts && { parts }) });
  };
  const visit = (n: ts.Node) => {
    if (ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
    if (ts.isStringLiteralLike(n)) {
      if (ts.isJsxAttribute(n.parent)) add("attr", n, n.getStart(), n.end, [decode(n.text)], [], placeOf(n));
      else add("string", n, n.getStart(), n.end, [n.text], [], placeOf(n));
      return;
    }
    if (ts.isTemplateExpression(n)) {
      const { texts, gaps } = templateParts(n);
      add("template", n, n.getStart(), n.end, texts, gaps, placeOf(n));
    } else if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
      const plainOnly = ts.isJsxElement(n) && /^(?:title|option|textarea|style|script)$/.test(n.openingElement.tagName.getText());
      for (const run of runsOf(n.children, plainOnly)) add(run.gaps.length ? "run" : "text", run.parts[0], run.parts[0].pos, run.parts[run.parts.length - 1].end, run.texts, run.gaps, insideNever(n) ?? { at: "child" }, run.parts);
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return out;
}

type Run = { parts: ts.JsxChild[]; texts: string[]; gaps: Gap[] };
/**
  An element's children as the lines a person reads: text, and the expressions and elements that stand in one line with it. What
  begins on a line of its own next to text has no space between them, an icon above a button's word, and isn't part of its line.
  An element that holds nothing (an icon, a rule) isn't either, when it stands at an end.
*/
function runsOf(children: readonly ts.JsxChild[], plainOnly: boolean): Run[] {
  type One = { c: ts.JsxChild; text?: string; /** White space with a line break was dropped before it, after it. */ before: boolean; after: boolean };
  const ones: One[] = [];
  let broke = false;
  for (const c of children) {
    if (ts.isJsxText(c)) {
      const raw = c.getFullText();
      const text = jsxWords(raw);
      const [lead, trail] = [/^\s*/.exec(raw)![0].includes("\n"), /\s*$/.exec(raw)![0].includes("\n")];
      if (!text) broke = broke || lead;
      else {
        ones.push({ c, text, before: lead || broke, after: trail });
        broke = false;
      }
    } else if (ts.isJsxExpression(c) && !c.expression) continue;
    else {
      const space = ts.isJsxExpression(c) && c.expression && ts.isStringLiteralLike(c.expression) && !/\S/.test(c.expression.text) ? c.expression.text : undefined;
      ones.push({ c, ...(space !== undefined && { text: space }), before: broke, after: false });
      broke = false;
    }
  }
  const joined = (a: One, b: One) => {
    if (!a.after && !b.before) return true;
    // A space written out, {" "}, or a comma that starts the next line holds two lines together.
    return (a.text !== undefined && /\s$/.test(a.text) && !ts.isJsxText(a.c)) || (b.text !== undefined && ((/^\s/.test(b.text) && !ts.isJsxText(b.c)) || /^[,.;:!?)”’]/.test(b.text)));
  };
  const out: Run[] = [];
  let group: One[] = [];
  const close = () => {
    const hollow = (o: One) => ts.isJsxSelfClosingElement(o.c) || (o.text !== undefined && !/\S/.test(o.text));
    while (group.length && hollow(group[0])) group.shift();
    while (group.length && hollow(group[group.length - 1])) group.pop();
    const cut = plainOnly ? group.filter((o) => o.text !== undefined).map((o) => [o]) : [group];
    for (const g of cut) {
      if (!g.some((o) => o.text !== undefined && /\p{L}/u.test(o.text))) continue;
      const run: Run = { parts: g.map((o) => o.c), texts: [""], gaps: [] };
      for (const o of g) {
        if (o.text !== undefined) run.texts[run.texts.length - 1] += o.text;
        else run.gaps.push(gapOf(ts.isJsxExpression(o.c) ? o.c.expression! : o.c)), run.texts.push("");
      }
      out.push(run);
    }
    group = [];
  };
  for (const o of ones) {
    if (group.length && !joined(group[group.length - 1], o)) close();
    group.push(o);
  }
  close();
  return out;
}
