/*
  What can stand in the gaps of the engine's sentences. "{0} off: turn {1} on when the times look right." is written once, but its first
  gap holds other words of the engine's own: "Its routine is", or "Its 3 routines are". The window gets the sentence whole, so to say
  all of it in the language it has to know which words those can be, and to leave a project called "it" alone it has to know them for
  that gap of that sentence, and for no other. They are worked out here from the code, with the type checker: both sides of a choice, a
  constant, a table asked by its key, what a function gives back for what it was handed, a list joined with "and".

  It also says what words can come into a field the window reads out ("Item.text", a wake's note), so that no sentence of the engine's is
  missed for being in a table or a function of its own. collect.ts asks both, and words.ts keeps the first beside the dictionary
  (ui/lang/id/gaps.json), for the window, the phone and a server.
*/
import ts from "typescript";
import { pluralOf } from "./pieces.ts";

/** Words that can stand in a gap, white space at both ends too, and what can stand in the gaps they have themselves. `of`: every place its words are written, one unless they were put together. */
export type Fill = { said: string; gaps: Can[]; node: ts.Node; of: ts.Node[]; /** The template it is, when nothing of it was put into its words. */ whole?: ts.TemplateExpression };
/** What an expression can be: the engine's own words, and `open` when it can be anything else too, a name or what somebody wrote. `number`: written the English way, "4,000". `time`: a clock's or a calendar's words in English. `error`: what an error says, which may be one of the engine's own. */
export type Can = { own: Map<string, Fill>; open: boolean; number?: true; time?: true; error?: true; /** Cut at a length, so what "…" is put after is only a part of them. */ short?: true };

const S = ts.SyntaxKind;
const F = ts.TypeFlags;
/** Words in a list of them, once each: with gaps they are the same words only where they are written once ("{0}'s {1}", of a window here and of a usage there), and then hold what any of them can. */
function listed(words: readonly Fill[], deep = 0): Map<string, Fill> {
  const out = new Map<string, Fill>();
  for (const w of words) {
    const id = w.gaps.length ? `${w.said}\n${w.node.getSourceFile().fileName}:${w.node.pos}` : w.said;
    const had = out.get(id);
    // A list holds itself, so its likes are put together only so far.
    out.set(id, !had || had === w || !w.gaps.length || deep > 1 ? w : { ...had, gaps: had.gaps.map((g, i) => (g === w.gaps[i] ? g : eitherOf([g, w.gaps[i]], deep + 1))) });
  }
  return out;
}
const nothing = (): Can => ({ own: new Map(), open: false });
const anything = (): Can => ({ own: new Map(), open: true });
const MARKS = ["number", "time", "error", "short"] as const;
const either = (...all: Can[]): Can => eitherOf(all);
const eitherOf = (all: Can[], deep = 0): Can => ({ own: listed(all.flatMap((a) => [...a.own.values()]), deep), open: all.some((a) => a.open), ...Object.fromEntries(MARKS.filter((m) => all.some((a) => a[m])).map((m) => [m, true])) });
/** `s.charAt(0).toUpperCase() + s.slice(1)`, or `s.replace(/^[a-z]/, (c) => c.toUpperCase())`: what has its first letter turned, and which way. */
function turnedCase(e: ts.Node): { of: ts.Expression; up: boolean } | undefined {
  if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && e.expression.name.text === "replace" && /^\/\^\[a-z\]\/,\((\w+)\)=>\1\.toUpperCase\(\)$/.test(e.arguments.map((x) => x.getText()).join(",").replace(/\s/g, ""))) return { of: e.expression.expression, up: true };
  const [a, b] = ts.isBinaryExpression(e) && e.operatorToken.kind === S.PlusToken ? [e.left, e.right] : ts.isTemplateExpression(e) && !e.head.text && e.templateSpans.length === 2 && !e.templateSpans[0].literal.text && !e.templateSpans[1].literal.text ? e.templateSpans.map((x) => x.expression) : [];
  const m = a && /^([\w.]+)(?:\.charAt\(0\)|\[0\])\.to(Upper|Lower)Case\(\)$/.exec(a.getText());
  return m && b!.getText() === `${m[1]}.slice(1)` && ts.isCallExpression(b!) ? { of: (b.expression as ts.PropertyAccessExpression).expression, up: m[2] === "Upper" } : undefined;
}
/** What stands between the plus signs, one after the other. */
const plusOf = (e: ts.Expression): ts.Expression[] => (ts.isParenthesizedExpression(e) ? plusOf(e.expression) : ts.isBinaryExpression(e) && e.operatorToken.kind === S.PlusToken ? [...plusOf(e.left), ...plusOf(e.right)] : [e]);
/** What a function's parameters stand for in one call of it. */
type Handed = Map<ts.Node, { e: ts.Expression; from?: Handed }>;

/** The most forms words put together of others are kept in, and through how many calls a value is followed. */
const [FORMS, DEEP] = [14, 11];
/** Where why an agent's work stayed out, and what the one who made it is called, are looked for by their name: anything more would take what an agent is told for the person's as well. */
const HANDED_ON = /[\\/]engine[\\/]src[\\/]swarm(?:-gather)?\.ts$/;
/** The most that are worked out inside one another at a time. */
const WITHIN = 160;
/** Properties that hold a name, an address or what somebody wrote: never the engine's words where anybody else fills them too. */
const NAMES = /^(?:name|id|path|file|url|branch|host|key|cwd|root|dir|folder|command|cmd|slug|stdout|version|email|login|model|agent|project|prompt|input|output|value|content|body)$/;
/** The methods that cut a text shorter: what is short enough comes through whole. */
const SHORTENS = /^(?:slice|substring|padEnd|padStart|trimEnd|trimStart|trim|normalize|toString)$/;

export type Words = ReturnType<typeof engineWords>;
/** `files`: those to look in, of a program whose checker is given. `isName`: whether words are a product's or a model's name, which no language changes. `isOurs`: whether a property called "name" or "detail" holds the engine's own words all the same. `isTheirs`: whether one is a person's to write, so that what the engine puts there first ("Release notes", a routine's own title) is shown as it stands everywhere. */
export function engineWords(checker: ts.TypeChecker, files: readonly ts.SourceFile[], isName: (words: string) => boolean = () => false, isOurs: (property: ts.Node) => boolean = () => false, isTheirs: (property: ts.Node) => boolean = () => false) {
  const real = (s: ts.Symbol | undefined) => (s && s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
  const declsOf = (n: ts.Node) => (real(checker.getSymbolAtLocation(n))?.declarations ?? []).filter((d) => !d.getSourceFile().isDeclarationFile);
  /** What is written into a property anywhere, by its name, and every call, by the function called. */
  const written = new Map<string, ts.Expression[]>();
  const put = (name: string, e: ts.Expression) => void (written.get(name) ?? written.set(name, []).get(name)!).push(e);
  const everyCall: ts.CallExpression[] = [];
  const walk = (n: ts.Node) => {
    if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name))) put(n.name.text, n.initializer);
    else if (ts.isShorthandPropertyAssignment(n)) put(n.name.text, n.name);
    else if (ts.isBinaryExpression(n) && /^(?:\?\?|\|\|)?=$/.test(n.operatorToken.getText()) && ts.isPropertyAccessExpression(n.left)) put(n.left.name.text, n.right);
    if (ts.isCallExpression(n)) everyCall.push(n);
    // What a reason is when none was given (`why ?? "the lead left it out"`).
    if (HANDED_ON.test(n.getSourceFile().fileName) && ts.isBinaryExpression(n) && n.operatorToken.kind === S.QuestionQuestionToken && n.left.getText() === "why") put("why", n.right);
    ts.forEachChild(n, walk);
  };
  files.forEach(walk);
  let calls: Map<ts.Node, ts.CallExpression[]> | undefined;
  const callsOf = (f: ts.Node) => {
    if (!calls) {
      calls = new Map();
      for (const c of everyCall) {
        const d = checker.getResolvedSignature(c)?.declaration;
        if (d) (calls.get(d) ?? calls.set(d, []).get(d)!).push(c);
      }
    }
    return calls.get(f) ?? [];
  };

  /** The properties of the shared types (or of the engine's own) that what is written there goes into. */
  const props = new Map<ts.Node, ts.Node[]>();
  const propsOf = (e: ts.Expression): ts.Node[] => props.get(e) ?? props.set(e, findProps(e)).get(e)!;
  function findProps(e: ts.Expression): ts.Node[] {
    const p = e.parent;
    if (ts.isBinaryExpression(p) && ts.isPropertyAccessExpression(p.left)) return declsOf(p.left.name);
    if (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) return [];
    const name = p.name.getText().replace(/^["']|["']$/g, "");
    // `Object.assign(tool, { state: "failed", error })` writes into the first.
    const into = ts.isCallExpression(p.parent.parent) && p.parent.parent.expression.getText() === "Object.assign" && p.parent.parent.arguments[0] !== p.parent ? p.parent.parent.arguments[0] : undefined;
    const type = into ? checker.getTypeAtLocation(into) : checker.getContextualType(p.parent);
    const direct = type ? (type.isUnion() ? type.types : [type]) : [];
    // In `list.map((x) => ({ … }))` the type it has there is only its own: what the list goes into says more.
    const ofList = eachOf(p.parent).filter((t) => t.getProperty(name));
    const kinds = ofList.length ? ofList : direct;
    // Of a union only those the object can be: `{ kind: "notice", text }` is no question.
    const fixed = p.parent.properties.flatMap((q) => (ts.isPropertyAssignment(q) && /^(?:kind|type|state)$/.test(q.name.getText()) && ts.isStringLiteralLike(q.initializer) ? [[q.name.getText(), q.initializer.text] as const] : []));
    const fits = kinds.filter((t) => fixed.every(([k, v]) => {
      const s = t.getProperty(k);
      const of = s && checker.getTypeOfSymbol(s);
      return !of || !(of.isUnion() ? of.types : [of]).every((x) => x.isStringLiteral() && x.value !== v);
    }));
    const found = (fits.length ? fits : kinds).flatMap((t) => t.getProperty(name)?.declarations ?? []);
    return found.length ? found : [p];
  }

  /** The types of a list's items an object is made for in `list.map((x) => ({ … }))`, by what the whole list goes into. */
  function eachOf(o: ts.Node): ts.Type[] {
    const at = ts.isParenthesizedExpression(o.parent) ? o.parent : o;
    const f = ts.isArrowFunction(at.parent) ? at.parent : undefined;
    const c = f && ts.isCallExpression(f.parent) && ts.isPropertyAccessExpression(f.parent.expression) && /^(?:map|flatMap)$/.test(f.parent.expression.name.text) ? f.parent : undefined;
    const list = c && checker.getContextualType(c);
    return (list ? (list.isUnion() ? list.types : [list]) : []).flatMap((t) => (checker.isArrayType(t) ? checker.getTypeArguments(t as ts.TypeReference) : [])).flatMap((t) => (t.isUnion() ? t.types : [t]));
  }

  /**
    Texts one after the other. A word or two of the engine's beside nothing but marks and names goes together with them, so that a count's
    noun and a verb's object are one phrase ("{0} memories", "Reading {0}"). Longer ones stay in their gap ("{0}: {1}", a routine and why it stopped).
  */
  function together(parts: (string | Can)[], node: ts.Node): Can {
    const plurals = ts.isTemplateExpression(node) && node.templateSpans.some((s) => pluralOf(s.expression));
    const words = parts.some((x) => typeof x === "string" && /\p{L}{2}/u.test(x));
    const lone = parts.filter((x) => typeof x !== "string" && x.own.size).length === 1;
    const brief = (w: Fill) => w.said.split(/\s+/).length <= 7 && !/[.?!…]$/.test(w.said);
    type Form = Pick<Fill, "said" | "gaps" | "of">;
    let forms: Form[] = [{ said: "", gaps: [], of: [node] }];
    let melted = false;
    const melt = (f: Form, w: Fill): Form => {
      const gaps = [...f.gaps];
      return { said: f.said + w.said.replace(/\{(\d+)\}/g, (_all, i: string) => `{${gaps.push(w.gaps[Number(i)] ?? anything()) - 1}}`), gaps, of: [...f.of, ...w.of] };
    };
    for (const [i, part] of parts.entries()) {
      if (typeof part === "string") forms.forEach((f) => (f.said += part));
      else {
        const after = parts[i + 1];
        const x = part.short && typeof after === "string" && after.startsWith("…") ? anything() : part;
        const own = [...x.own.values()];
        // Words of its own keep what stands between them in their gaps.
        const few = !words && lone && !plurals && !x.number && !x.time && !x.error && own.length > 0 && own.length <= FORMS && own.every(brief);
        if (few) {
          melted = true;
          forms = forms.flatMap((f) => [...own.map((w) => melt(f, w)), ...(x.open ? [{ said: `${f.said}{${f.gaps.length}}`, gaps: [...f.gaps, anything()], of: f.of }] : [])]);
        } else forms.forEach((f) => (f.said += `{${f.gaps.push(x) - 1}}`));
      }
    }
    const out: Can = nothing();
    const own: Fill[] = [];
    for (const f of forms) {
      const bare = f.said.replace(/\{\d+\}/g, "").trim();
      // A full stop after a sentence that has its own: the code takes one away, by a rule of its own.
      if (/[.?!…][.…]$/.test(f.said)) f.said = f.said.slice(0, -1);
      // An empty word between two others: the code has a sentence of its own for that. And words that touch a gap aren't a phrase with it.
      if (/\s[?.,!;:](?:\s|$)|\S\s{2,}\S/.test(f.said) || (melted && /\}\p{L}|\p{L}\{/u.test(f.said))) continue;
      // A clock's time, put together of its numbers.
      if (/^\{0\}:\{1\}(?: [ap]m)?$/.test(f.said)) Object.assign(out, { open: true, time: true });
      // Gaps with nothing between them, or the marks of code, are a text put together letter by letter or an attribute, never a phrase, unless each begins a line of its own.
      else if (f.gaps.length && !/\p{L}/u.test(bare) && (!f.gaps.some((g) => g.own.size) || (/(?:\{\d+\}){3}|["=<>]/.test(f.said) && !f.gaps.some((g) => [...g.own.values()].some((w) => w.said.startsWith("\n\n")))))) Object.assign(out, f.said.trim() === "{0}" ? either(out, f.gaps[0]) : { open: true, ...(f.gaps.length === 1 && f.gaps[0].error && { error: true }), ...(f.gaps.some((g) => g.time) && { time: true }) });
      else own.push({ ...f, node, ...(!melted && ts.isTemplateExpression(node) && { whole: node }) });
    }
    return { ...out, own: listed(own) };
  }

  /**
    What no call hands anything to is the same wherever it is asked, and is worked out once. What is asked of itself on the way (a function that
    calls itself, two properties that hold each other) can't be known yet: it is what the time before found, nothing the first time.
    So all of it is asked more than once (`again`), until there is nothing new.
  */
  let known = new Map<ts.Node, Can>();
  let last = new Map<ts.Node, Can>();
  /** And in one call of a function, what it was handed being the same. */
  const inCall = new WeakMap<Handed, Map<ts.Node, Can>>();
  const knownIn = (handed: Handed | undefined) => (handed ? (inCall.get(handed) ?? inCall.set(handed, new Map()).get(handed)!) : known);
  let knownItems = new Map<ts.Node, Can>();
  let lastItems = new Map<ts.Node, Can>();
  const again = () => void ((last = known), (known = new Map()), (lastItems = knownItems), (knownItems = new Map()));
  const busy = new Map<ts.Node, number>();
  const isBusy = (n: ts.Node, most = 1) => (busy.get(n) ?? 0) >= most;
  /** How many are being worked out inside one another: past a good many it is left for the next time, or the stack would run out. */
  let within = 0;
  const during = <T>(n: ts.Node, f: () => T): T => {
    busy.set(n, (busy.get(n) ?? 0) + 1);
    within++;
    try {
      return f();
    } finally {
      within--;
      busy.set(n, busy.get(n)! - 1);
    }
  };
  /** What an expression can be. `handed` is what the parameters of the function it is in stand for, and `deep` through how many calls it was followed with something handed over: without, it is the same from everywhere. */
  function can(e: ts.Node | undefined, handed?: Handed, deep = 0): Can {
    if (!handed) deep = 0;
    if (!e || deep > DEEP) return (e && last.get(e)) ?? anything();
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e) || ts.isAwaitExpression(e)) return can(e.expression, handed, deep);
    if (ts.isStringLiteralLike(e) && isName(e.text)) return anything();
    if (ts.isStringLiteralLike(e)) return { own: new Map([[e.text, { said: e.text, gaps: [], node: e, of: [e] }]]), open: false };
    if (e.kind === S.NullKeyword || e.kind === S.FalseKeyword || (ts.isIdentifier(e) && e.text === "undefined")) return nothing();
    const turned = turnedCase(e);
    if (turned) {
      const on = can(turned.of, handed, deep);
      const first = (w: string) => (/^[^{]/.test(w) ? (turned.up ? w[0].toUpperCase() : w[0].toLowerCase()) + w.slice(1) : w);
      // Words that begin with a gap begin with what stands in it, which is raised there: "the lead" and "The lead" both can.
      const inFirst = (w: Fill): Fill => {
        const own = w.said.startsWith("{0}") ? [...w.gaps[0].own.values()].flatMap((g) => (first(g.said) === g.said ? [] : [{ said: first(g.said), gaps: g.gaps, node: g.node, of: g.of }])) : [];
        return own.length ? { ...w, gaps: [either(w.gaps[0], { own: listed(own), open: false }), ...w.gaps.slice(1)] } : w;
      };
      return { ...on, own: listed([...on.own.values()].map((w) => (first(w.said) === w.said ? inFirst(w) : { said: first(w.said), gaps: w.gaps, node: w.node, of: w.of }))) };
    }
    if (ts.isTemplateExpression(e)) return together([e.head.text, ...e.templateSpans.flatMap((s) => [can(s.expression, handed, deep), s.literal.text])], e);
    if (ts.isConditionalExpression(e)) return either(can(e.whenTrue, handed, deep), can(e.whenFalse, handed, deep));
    if (ts.isBinaryExpression(e)) {
      const op = e.operatorToken.kind;
      if (op === S.QuestionQuestionToken || op === S.BarBarToken) return either(can(e.left, handed, deep), can(e.right, handed, deep));
      if (op === S.AmpersandAmpersandToken || op === S.CommaToken) return can(e.right, handed, deep);
      return op === S.PlusToken ? together(plusOf(e).map((x) => (ts.isStringLiteralLike(x) ? x.text : can(x, handed, deep))), e) : anything();
    }
    if (!ts.isExpression(e)) return anything();
    const given = checker.getTypeAtLocation(e);
    // What an async function gives is what it returns.
    const type = given.symbol?.name === "Promise" ? (checker.getTypeArguments(given as ts.TypeReference)[0] ?? given) : given;
    // A number can't be anything else, which tells two sentences apart that read alike ("{0} answered {1}.", of a service and its status).
    if (!mayBeText(type)) return (type.isUnion() ? type.types : [type]).every((t) => t.flags & F.NumberLike) ? { own: new Map(), open: false, number: true } : anything();
    if (ts.isPropertyAccessExpression(e) && e.name.text === "message" && isError(checker.getTypeAtLocation(e.expression))) return { ...anything(), error: true };
    if (isBusy(e, handed ? 3 : 1) || within > WITHIN) return last.get(e) ?? nothing();
    const had = knownIn(handed).get(e);
    if (had) return had;
    const found = during(e, () => {
      if (ts.isIdentifier(e)) return some(declsOf(e).map((d) => named(d, handed, deep)));
      if (ts.isPropertyAccessExpression(e)) return ofTable(e) ?? ofAnswer(e, deep) ?? some(declsOf(e.name).map((d) => held(d, e.name.text, deep)));
      if (ts.isElementAccessExpression(e)) return asked(e.expression, e.argumentExpression, handed, deep);
      return ts.isCallExpression(e) ? called(e, handed, deep) : anything();
    });
    knownIn(handed).set(e, found);
    return found;
  }
  /** One property of a table written out (`AUTO_OFF_BY.managed`), whatever its type says of it. */
  function ofTable(e: ts.PropertyAccessExpression): Can | undefined {
    const t = ts.isIdentifier(e.expression) ? tableOf(e.expression) : undefined;
    const p = t && ts.isObjectLiteralExpression(t) ? t.properties.find((x) => x.name?.getText().replace(/^["']|["']$/g, "") === e.name.text) : undefined;
    return p && ts.isPropertyAssignment(p) ? held(p, e.name.text, 0) : undefined;
  }
  /** One property of what a function gave back (`w.verb` of `const w = canvasWords(…)`), when all it can give back is written out. */
  function ofAnswer(e: ts.PropertyAccessExpression, deep: number): Can | undefined {
    const d = ts.isIdentifier(e.expression) ? declsOf(e.expression)[0] : undefined;
    const from = d && ts.isVariableDeclaration(d) && !(d.parent.flags & ts.NodeFlags.Let) ? d.initializer : undefined;
    const call = from && ts.isCallExpression(from) ? from : undefined;
    const objects = call && whole(call, ts.isObjectLiteralExpression);
    if (!objects?.length) return undefined;
    const given = handedBy(call!, bodyOf(call!), undefined);
    const found: Can[] = [];
    // `...(frame ? { target: frame } : {})` is looked into; any other spread could hold it unseen.
    const look = (o: ts.ObjectLiteralExpression): boolean =>
      o.properties.every((q) => {
        if (ts.isSpreadAssignment(q)) return whole(q.expression, ts.isObjectLiteralExpression)?.every(look) ?? false;
        if (q.name?.getText() === e.name.text) found.push(ofProperty(q, given, deep));
        return true;
      });
    return objects.every(look) ? either(...found) : undefined;
  }
  const some = (all: Can[]) => (all.length ? either(...all) : anything());
  /** An error, or what was caught, which can be anything. */
  const isError = (t: ts.Type) => /Error$/.test(t.symbol?.name ?? "") || Boolean(t.flags & (F.Any | F.Unknown));
  const mayBeText = (t: ts.Type) => (t.isUnion() ? t.types : [t]).some((x) => x.flags & (F.StringLike | F.Any | F.Unknown | F.TypeParameter));

  /** A name's own: a constant, a variable with all it is set to, a parameter, what was taken out of an object or a list. */
  function named(d: ts.Node, handed: Handed | undefined, deep: number): Can {
    if (deep > DEEP) return anything();
    if (ts.isVariableDeclaration(d)) {
      if (d.initializer && !(d.parent.flags & ts.NodeFlags.Let)) return can(d.initializer, handed, deep);
      if (!(d.parent.flags & ts.NodeFlags.Let)) return anything();
      let scope: ts.Node = d;
      while (scope.parent && !ts.isFunctionLike(scope)) scope = scope.parent;
      const set: Can[] = d.initializer ? [can(d.initializer, handed, deep)] : [];
      const look = (n: ts.Node) => {
        if (ts.isBinaryExpression(n) && ts.isIdentifier(n.left) && n.left.text === d.name.getText() && declsOf(n.left).includes(d)) set.push(/^(?:\?\?|\|\|)?=$/.test(n.operatorToken.getText()) ? can(n.right, handed, deep) : anything());
        ts.forEachChild(n, look);
      };
      look(scope);
      return some(set);
    }
    if (ts.isParameter(d)) {
      const given = handed?.get(d);
      if (given) return can(given.e, given.from, deep);
      const i = d.parent.parameters.indexOf(d);
      // Of `bad.map((b) => …)`, one of the list.
      const each = ts.isArrowFunction(d.parent) && ts.isCallExpression(d.parent.parent) && ts.isPropertyAccessExpression(d.parent.parent.expression) && /^(?:map|flatMap|filter|forEach|find|some|every)$/.test(d.parent.parent.expression.name.text) ? d.parent.parent.expression.expression : undefined;
      if (each && i === 0) return items(each, handed, deep);
      // One handed over as a property or an argument (`stopped: (why) => …`) is called by what it was handed to, by the type it has there.
      const asked = ts.isArrowFunction(d.parent) || ts.isFunctionExpression(d.parent) ? checker.getContextualType(d.parent)?.getNonNullableType().getCallSignatures()[0]?.declaration : undefined;
      const all = [...callsOf(d.parent), ...(asked && !asked.getSourceFile().isDeclarationFile ? callsOf(asked) : [])];
      // Past this many calls what it is given is taken for anything, and the sentences said through it are asked for no more. The lines a driver puts on the
      // timeline passed 80 of them on 2026-12-27, and thirteen lost their Indonesian: so it is far above what anything has.
      return all.length && all.length <= 400 ? either(...(d.initializer ? [can(d.initializer, handed, deep)] : []), ...all.map((c) => (c.arguments[i] ? can(c.arguments[i], undefined, deep) : nothing()))) : anything();
    }
    if (ts.isBindingElement(d) && ts.isVariableDeclaration(d.parent.parent) && d.parent.parent.initializer) {
      const from = d.parent.parent.initializer;
      if (ts.isArrayBindingPattern(d.parent)) {
        const i = d.parent.elements.indexOf(d);
        const lists = whole(from, ts.isArrayLiteralExpression);
        return lists?.length ? either(...lists.map((l) => (l.elements[i] ? can(l.elements[i], handed, deep) : nothing()))) : anything();
      }
      const name = (d.propertyName ?? d.name).getText();
      const objects = whole(from, ts.isObjectLiteralExpression);
      if (objects?.length) return either(...objects.map((o) => inObject(o, name, deep)));
      return some((checker.getTypeAtLocation(d.parent).getProperty(name)?.declarations ?? []).map((q) => held(q, name, deep)));
    }
    return anything();
  }
  /** One property of an object written out, or of another it takes in (`{ ...more, own: "…" }`). */
  function inObject(o: ts.ObjectLiteralExpression, name: string, deep: number): Can {
    const x = o.properties.find((q) => q.name?.getText().replace(/^["']|["']$/g, "") === name);
    if (x) return ofProperty(x, undefined, deep);
    return either(...o.properties.filter(ts.isSpreadAssignment).map((q) => {
      const t = tableOf(q.expression);
      const of = t && ts.isObjectLiteralExpression(t) ? [t] : whole(q.expression, ts.isObjectLiteralExpression);
      return of && deep < DEEP ? either(...of.map((p) => inObject(p, name, deep + 1))) : anything();
    }));
  }
  const isHandedOn = (d: ts.Node) => HANDED_ON.test(d.getSourceFile().fileName) && ts.isPropertySignature(d) && /^(?:why|called)$/.test(d.name.getText());
  /** What is written under a name in one file, or anywhere when that is little. */
  const fewOf = (name: string, f: ts.SourceFile) => ((all) => ((here) => (here.length ? here : all.length > 6 ? [] : all))(all.filter((e) => e.getSourceFile() === f)))(written.get(name) ?? []);
  /** What a property holds: a table's own, or all that is written into it anywhere. */
  function held(d: ts.Node, name: string, deep: number): Can {
    const table = ts.isPropertyAssignment(d) && (ts.isVariableDeclaration(over(d.parent)) || ts.isPropertyAssignment(over(d.parent)));
    if (table) {
      // One that is written to later (`said.error ||= …`) is no table: it holds that too.
      const first = (d as ts.PropertyAssignment).initializer;
      const later = isBusy(d) ? [] : during(d, () => (written.get(name) ?? []).filter((e) => e !== first && ts.isBinaryExpression(e.parent) && propsOf(e).includes(d)).map((e) => value(e)));
      return later.length ? either(anything(), can(first, undefined, deep), ...later) : can(first, undefined, deep);
    }
    if (d.getSourceFile().isDeclarationFile) return anything();
    if (isTheirs(d)) return anything();
    const isName = NAMES.test(name) && !isOurs(d);
    const had = known.get(d);
    if (had) return had;
    if (isBusy(d)) return last.get(d) ?? nothing();
    const found = during(d, () => {
      const into = (written.get(name) ?? []).filter((e) => propsOf(e).includes(d));
      // Made in the middle of a list's own calls (`flatMap((m) => { … return [{ name, why }] })`), a thing isn't known for what it is handed on as: what is written under that name is taken too.
      const all = isHandedOn(d) ? [...new Set([...into, ...fewOf(name, d.getSourceFile())])] : into;
      if (!all.length || all.length > 90) return anything();
      // A name is the engine's when it is one of a table of its own ("An AWS access key"), and nobody else's can be there.
      if (isName) return ((c) => (c.open ? anything() : c))(either(...all.map((e) => value(e))));
      return either(anything(), ...all.map((e) => value(e)));
    });
    known.set(d, found);
    return found;
  }
  /** What an object's property is given, `{ why }` too. */
  const ofProperty = (p: ts.ObjectLiteralElementLike, handed: Handed | undefined, deep: number): Can =>
    ts.isPropertyAssignment(p) ? can(p.initializer, handed, deep) : ts.isShorthandPropertyAssignment(p) ? some((checker.getShorthandAssignmentValueSymbol(p)?.declarations ?? []).map((d) => named(d, handed, deep))) : anything();
  /** What is written into a property. */
  const value = (e: ts.Expression, deep = 0) => (ts.isShorthandPropertyAssignment(e.parent) ? ofProperty(e.parent, undefined, deep) : can(e, undefined, deep));
  const over = (n: ts.Node): ts.Node => (ts.isAsExpression(n.parent) || ts.isSatisfiesExpression(n.parent) || ts.isParenthesizedExpression(n.parent) ? over(n.parent) : n.parent);
  /** Whatever a table or a list has, for one asked by a key, or that one of each row it can be (`HIGH.find(…)[1]`). */
  function asked(e: ts.Expression, key: ts.Expression, handed: Handed | undefined, deep: number): Can {
    const t = tableOf(e);
    if (t && ts.isObjectLiteralExpression(t)) return either(...t.properties.map((x) => (ts.isPropertyAssignment(x) ? can(x.initializer, undefined, deep) : ts.isSpreadAssignment(x) && tableOf(x.expression) ? asked(x.expression, key, handed, deep + 1) : anything())));
    if (t && ts.isArrayLiteralExpression(t)) return items(e, handed, deep);
    // What a pattern cut out of an error's words may be one of the engine's sentences still.
    if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && /^(?:exec|match)$/.test(e.expression.name.text)) return can(e.expression.name.text === "exec" ? e.arguments[0] : e.expression.expression, handed, deep).error ? { ...anything(), error: true } : anything();
    const rows = ts.isNumericLiteral(key) ? rowsOf(e) : undefined;
    if (rows?.length) return either(...rows.map((r) => can(r.elements[Number((key as ts.NumericLiteral).text)], undefined, deep)));
    return checker.isArrayType(checker.getTypeAtLocation(e)) ? either(items(e, handed, deep), anything()) : anything();
  }
  /** The rows of a written-out list that one found in it can be, with those pushed onto it later in its file. */
  function rowsOf(e: ts.Expression): ts.ArrayLiteralExpression[] | undefined {
    if (ts.isIdentifier(e)) return declsOf(e).flatMap((d) => (ts.isVariableDeclaration(d) && d.initializer ? (rowsOf(d.initializer) ?? []) : []));
    if (!ts.isCallExpression(e) || !ts.isPropertyAccessExpression(e.expression) || !/^(?:find|findLast|at)$/.test(e.expression.name.text)) return undefined;
    const list = e.expression.expression;
    const t = tableOf(list);
    const more = everyCall.flatMap((c) => (ts.isPropertyAccessExpression(c.expression) && c.expression.name.text === "push" && c.expression.expression.getText() === list.getText() && c.getSourceFile() === e.getSourceFile() ? [...c.arguments] : []));
    return t && ts.isArrayLiteralExpression(t) ? [...t.elements, ...more].filter(ts.isArrayLiteralExpression) : undefined;
  }
  function tableOf(e: ts.Expression): ts.Expression | undefined {
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
    if (ts.isObjectLiteralExpression(e) || ts.isArrayLiteralExpression(e)) return e;
    for (const d of ts.isIdentifier(e) ? declsOf(e) : []) if (ts.isVariableDeclaration(d) && d.initializer) return tableOf(d.initializer);
    return undefined;
  }
  /** Every object or list an expression can be, when each is written out. */
  function whole<T extends ts.Expression>(e: ts.Expression, is: (n: ts.Node) => n is T, deep = 0): T[] | undefined {
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isAwaitExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
    if (is(e)) return [e];
    if (ts.isConditionalExpression(e)) {
      const [a, b] = [whole(e.whenTrue, is, deep + 1), whole(e.whenFalse, is, deep + 1)];
      return a && b ? [...a, ...b] : undefined;
    }
    const f = ts.isCallExpression(e) && deep < 3 ? bodyOf(e) : undefined;
    const all = f && returnsOf(f).filter((r) => !/^(?:undefined|null)$/.test(r.getText())).map((r) => whole(r, is, deep + 1));
    return all?.every((x) => x) ? all.flatMap((x) => x!) : undefined;
  }

  type Body = ts.FunctionLikeDeclaration;
  function bodyOf(c: ts.CallExpression): Body | undefined {
    const d = checker.getResolvedSignature(c)?.declaration as ts.Node | undefined;
    return d && !d.getSourceFile().isDeclarationFile && (ts.isArrowFunction(d) || ts.isFunctionDeclaration(d) || ts.isMethodDeclaration(d) || ts.isFunctionExpression(d)) && d.body ? d : undefined;
  }
  function returnsOf(f: Body): ts.Expression[] {
    if (!ts.isBlock(f.body!)) return [f.body as ts.Expression];
    const out: ts.Expression[] = [];
    const look = (n: ts.Node) => {
      if (ts.isReturnStatement(n) && n.expression) out.push(n.expression);
      else if (!ts.isFunctionLike(n) && !ts.isClassLike(n)) ts.forEachChild(n, look);
    };
    look(f.body!);
    return out;
  }
  function called(c: ts.CallExpression, handed: Handed | undefined, deep: number): Can {
    const method = ts.isPropertyAccessExpression(c.expression) ? c.expression : undefined;
    const f = bodyOf(c);
    if (method && !f) {
      const m = method.name.text;
      if (m === "toFixed" || (m === "toLocaleString" && /^["']en/.test(c.arguments[0]?.getText() ?? "") && c.arguments.length === 1)) return { ...anything(), number: true };
      if (/^toLocale(?:Date|Time)?String$/.test(m)) return { ...anything(), time: true };
      if (/^(?:at|pop|shift|find|findLast)$/.test(m)) return either(items(method.expression, handed, deep), anything());
      // `await removeWorktree(root).catch(() => null)`: what it gives, or what is given for it.
      if (m === "catch" && c.arguments[0] && (ts.isArrowFunction(c.arguments[0]) || ts.isFunctionExpression(c.arguments[0]))) return either(can(method.expression, handed, deep), ...returnsOf(c.arguments[0]).map((r) => can(r, handed, deep)));
      if (m === "join") return joined(items(method.expression, handed, deep), c.arguments[0] ? can(c.arguments[0], handed, deep) : undefined, c);
      // A list joined and then made small letters: each of its items is.
      const list = /^to(?:Lower|Upper)Case$/.test(m) && ts.isCallExpression(method.expression) && ts.isPropertyAccessExpression(method.expression.expression) && method.expression.expression.name.text === "join" ? method.expression : undefined;
      if (list) return joined(inCase(items((list.expression as ts.PropertyAccessExpression).expression, handed, deep), m), list.arguments[0] ? can(list.arguments[0], handed, deep) : undefined, c);
      if (SHORTENS.test(m) || m === "replace" || m === "replaceAll" || /^to(?:Lower|Upper)Case$/.test(m)) return cut(method, c, handed, deep);
    }
    // `b.title(file)` of a table's rows, each with a function of its own.
    const each = !f && method ? declsOf(method.name).flatMap((d) => (written.get(method.name.text) ?? []).filter((e) => (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) && propsOf(e).includes(d))) : [];
    if (each.length && each.length <= 40) return either(...each.flatMap((e) => returnsOf(e as Body).map((r) => can(r, handedBy(c, e as Body, handed), deep + 1))));
    if (!f) return ts.isIdentifier(c.expression) && c.expression.text === "String" && c.arguments[0] ? can(c.arguments[0], handed, deep) : anything();
    const given = handedBy(c, f, handed);
    const all = returnsOf(f);
    return all.length && all.length <= 40 ? either(...all.map((r) => can(r, given, deep + 1))) : anything();
  }
  const handedBy = (c: ts.CallExpression, f: Body | undefined, handed: Handed | undefined): Handed => new Map((f?.parameters ?? []).flatMap((p, i) => (c.arguments[i] && ts.isIdentifier(p.name) ? [[p, { e: c.arguments[i], ...(handed && { from: handed }) }] as const] : [])));
  const inCase = (c: Can, m: string): Can => ({ ...c, own: listed([...c.own.values()].map((w) => ({ said: m === "toLowerCase" ? w.said.toLowerCase() : w.said.toUpperCase(), gaps: w.gaps, node: w.node, of: w.of }))) });
  /** Words with something done to them: done here as well where it can be, and else as they are, since a short text comes through a cut whole. */
  function cut(method: ts.PropertyAccessExpression, c: ts.CallExpression, handed: Handed | undefined, deep: number): Can {
    const on = can(method.expression, handed, deep);
    // `.replace(/^./, (c) => c.toLowerCase())`: its first letter alone is turned.
    const turn = method.name.text === "replace" && /^\/\^(?:\.|\\w|\[a-zA-Z-]+\]|\\p\{L[lu]?\})\/u?$/.test(c.arguments[0]?.getText() ?? "") ? /^\((\w)\) => \1\.to(Upper|Lower)Case\(\)$/.exec(c.arguments[1]?.getText() ?? "")?.[2] : undefined;
    if (turn) return { ...on, own: listed([...on.own.values()].map((w) => (/^[^{]/.test(w.said) ? { said: (turn === "Upper" ? w.said[0].toUpperCase() : w.said[0].toLowerCase()) + w.said.slice(1), gaps: w.gaps, node: w.node, of: w.of } : w))) };
    const args = c.arguments.map(literal);
    const m = method.name.text;
    const short = /^(?:slice|substring)$/.test(m) ? { short: true as const } : {};
    if (args.some((a) => a === undefined)) return SHORTENS.test(m) ? { ...on, open: true, ...short } : { ...on, own: new Map(), open: true };
    const own: Fill[] = [];
    for (const w of on.own.values()) {
      const [from, to] = args as [number, number?];
      const said = m === "slice" && from === 0 && to !== undefined && to > 1 ? w.said : ((w.said as unknown as Record<string, (...a: unknown[]) => string>)[m](...args) as string);
      // A cut that took a gap away, or half of one, leaves nothing to go by.
      const left = [...said.matchAll(/\{(\d+)\}/g)].map((x) => Number(x[1]));
      if (left.length === w.gaps.length && !/[{}]/.test(said.replace(/\{\d+\}/g, ""))) own.push(said === w.said ? w : { said, gaps: w.gaps, node: w.node, of: w.of });
    }
    return { ...on, own: listed(own), ...short };
  }
  const literal = (a: ts.Expression): unknown =>
    ts.isStringLiteralLike(a) ? a.text : ts.isNumericLiteral(a) ? Number(a.text) : ts.isPrefixUnaryExpression(a) && ts.isNumericLiteral(a.operand) ? -Number(a.operand.text) : ts.isRegularExpressionLiteral(a) ? new RegExp(a.text.slice(1, a.text.lastIndexOf("/")), a.text.slice(a.text.lastIndexOf("/") + 1)) : undefined;

  /** What one item of a list can be, worked out once for each list as `can` is, where nothing was handed over. */
  function items(e: ts.Expression, handed: Handed | undefined, deep: number): Can {
    if (handed) return itemsAnew(e, handed, deep);
    const had = knownItems.get(e);
    if (had) return had;
    if (isBusy(e, 2)) return lastItems.get(e) ?? nothing();
    const found = during(e, () => itemsAnew(e, undefined, deep));
    knownItems.set(e, found);
    return found;
  }
  function itemsAnew(e: ts.Expression, handed: Handed | undefined, deep: number): Can {
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
    if (deep > DEEP) return anything();
    if (ts.isArrayLiteralExpression(e)) return either(nothing(), ...e.elements.map((x) => (ts.isSpreadElement(x) ? items(x.expression, handed, deep) : can(x, handed, deep))));
    if (ts.isConditionalExpression(e)) return either(items(e.whenTrue, handed, deep), items(e.whenFalse, handed, deep));
    if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression)) {
      const m = e.expression.name.text;
      if (/^(?:filter|slice|sort|reverse|toSorted|concat)$/.test(m)) return items(e.expression.expression, handed, deep);
      // The lines of what a program printed: all of it, when it is one. And of words written out, each part (`wrong.split(". ")[0]`).
      if (m === "split") {
        const on = can(e.expression.expression, handed, deep);
        const by = e.arguments[0] && ts.isStringLiteralLike(e.arguments[0]) ? e.arguments[0].text : "";
        return { ...on, open: true, own: listed([...on.own.values()].flatMap((w) => (by && !w.gaps.length && w.said.includes(by) ? w.said.split(by).map((said) => ({ said, gaps: [], node: w.node, of: w.of })) : [w]))) };
      }
      const f = e.arguments[0];
      if (/^(?:map|flatMap)$/.test(m) && f && ts.isArrowFunction(f)) return either(...returnsOf(f).map((r) => (ts.isArrayLiteralExpression(r) || m === "flatMap" ? items(r, handed, deep) : can(r, handed, deep))));
    }
    if (ts.isCallExpression(e)) {
      const f = bodyOf(e);
      return f ? some(returnsOf(f).map((r) => items(r, undefined, deep + 1))) : anything();
    }
    // `doc.loose`: every list that is written into that property, and whatever is put on one of them elsewhere.
    if (ts.isPropertyAccessExpression(e)) {
      const name = e.name.text;
      return some(declsOf(e.name).map((d) => {
        const lists = d.getSourceFile().isDeclarationFile || isBusy(d) || isTheirs(d) || (NAMES.test(name) && !isOurs(d)) ? [] : (written.get(name) ?? []).filter((x) => propsOf(x).includes(d));
        if (!lists.length || lists.length > 40) return anything();
        return during(d, () => either(anything(), ...lists.map((x) => (ts.isShorthandPropertyAssignment(x.parent) ? itemsOf(checker.getShorthandAssignmentValueSymbol(x.parent)?.declarations ?? [], undefined, deep + 1) : items(x, undefined, deep + 1)))));
      }));
    }
    return ts.isIdentifier(e) ? itemsOf(declsOf(e), handed, deep) : anything();
  }
  /** What one item of the list a name stands for can be, with what is pushed onto it where it lives. */
  function itemsOf(decls: readonly ts.Node[], handed: Handed | undefined, deep: number): Can {
    return some(decls.map((d): Can => {
      const given = handed?.get(d);
      if (given) return items(given.e, given.from, deep);
      if (!ts.isVariableDeclaration(d) || !d.initializer) return anything();
      let scope: ts.Node = d;
      while (scope.parent && !ts.isFunctionLike(scope)) scope = scope.parent;
      const more: Can[] = [];
      const look = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^(?:push|unshift)$/.test(n.expression.name.text) && n.expression.expression.getText() === d.name.getText()) more.push(...n.arguments.map((a) => (ts.isSpreadElement(a) ? items(a.expression, handed, deep) : can(a, handed, deep))));
        ts.forEachChild(n, look);
      };
      look(scope);
      return either(items(d.initializer, handed, deep), ...more);
    }));
  }
  /** A list as it is written out: one of them, or one and the rest after what stands between them, which is a word in English ("and") or only a mark. */
  function joined(one: Can, between: Can | undefined, node: ts.Node): Can {
    // Several numbers in a row are no number.
    const out: Can = { ...one, ...(one.number && { open: true }) };
    const marks = between ? [...between.own.values()].map((b) => b.said) : [","];
    out.own = listed([...one.own.values(), ...marks.filter((b) => /\p{L}/u.test(b) || one.own.size).map((b): Fill => ({ said: `{0}${b}{1}`, gaps: [one, out], node, of: [node] }))]);
    return out;
  }

  /** Every place something is written into a property, with the properties it is. */
  const writes = () => [...written.values()].flat().map((e) => ({ e, props: propsOf(e) }));
  /** What is written into a list's property: one of the list. */
  const each = (e: ts.Expression) => (ts.isShorthandPropertyAssignment(e.parent) ? itemsOf(checker.getShorthandAssignmentValueSymbol(e.parent)?.declarations ?? [], undefined, 0) : items(e, undefined, 0));
  return { can, value, each, writes, again };
}
