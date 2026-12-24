/*
  Where a piece's words go. pieces.ts judges a piece by where it stands, which is all the build can afford; this follows it with the
  type checker, through the constants, functions, properties and parameters that carry it, to where it ends: on screen, or in a
  comparison, a key, a call to the engine. `npm run words` and a test use it for two things. A lone lower-case word ("done") is for a
  person only if it ends on screen. And words that end on screen and are also compared are a fault waiting to happen, since the shown
  ones change with the language and the compared ones don't.
*/
import ts from "typescript";
import { looksOf, placeOf, worded, type Place } from "./pieces.ts";

export type End = Place & {
  node: ts.Node;
  /** What the code compares it with, as written there: words that would not change with the language. */
  meets?: string[];
  /** The other side of the comparison, whatever it is. */
  other?: ts.Expression;
};

/** The value's own node, up through what only passes it on, and what holds that: the walk of placeOf, stopped where a name takes over. `cuts`: what is taken out of it by a pattern on the way, which reads its words too. */
function holderOf(node: ts.Node): { value: ts.Node; owner: ts.Node; cuts: ts.CallExpression[] } {
  let n = node;
  const cuts: ts.CallExpression[] = [];
  for (;;) {
    const p = n.parent;
    const passes = ts.isParenthesizedExpression(p) || ts.isNonNullExpression(p) || ts.isSatisfiesExpression(p) || ts.isAsExpression(p) || ts.isSpreadElement(p) || ts.isAwaitExpression(p) || ts.isArrayLiteralExpression(p) || (ts.isConditionalExpression(p) && p.condition !== n) || (ts.isBinaryExpression(p) && /^(?:\|\||\?\?|&&|\+|,)$/.test(p.operatorToken.getText())) || (ts.isElementAccessExpression(p) && p.expression === n) || (ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent));
    if (passes) n = p;
    else if (ts.isPropertyAccessExpression(p) && p.expression === n && ts.isCallExpression(p.parent) && p.parent.expression === p && /^(?:filter|concat|flat|reverse|slice|at|sort|toSorted|trim|trimEnd|trimStart|toLowerCase|toUpperCase|join|replace|replaceAll)$/.test(p.name.text)) {
      if (p.name.text.startsWith("replace")) cuts.push(p.parent);
      n = p.parent;
    } else return { value: n, owner: p, cuts };
  }
}

export function flows(checker: ts.TypeChecker, files: readonly ts.SourceFile[]) {
  const real = (s: ts.Symbol | undefined) => (s && s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
  /** What a name names, in our own files: a library's (a ref's `current`) is everyone's, and following it leads anywhere. */
  const declsOf = (s: ts.Symbol | undefined) => (real(s)?.declarations ?? []).filter((d) => !d.getSourceFile().isDeclarationFile);
  /** Every place a name is used, by what it names. A property is known by its declaration, so an object's own and its type's are one. */
  const uses = new Map<ts.Node, ts.Node[]>();
  const keep = (s: ts.Symbol | undefined, n: ts.Node) => {
    for (const d of declsOf(s)) {
      const list = uses.get(d);
      if (list) list.push(n);
      else uses.set(d, [n]);
    }
  };
  const walk = (n: ts.Node) => {
    if (ts.isIdentifier(n) && !ts.isImportSpecifier(n.parent) && !ts.isImportClause(n.parent)) {
      if (ts.isBindingElement(n.parent) && (n.parent.propertyName ?? n.parent.name) === n) {
        // `{ word }` of an object: the name it gives is used where the property is.
        const from = checker.getTypeAtLocation(n.parent.parent);
        const prop = from.getProperty(n.text);
        if (prop) keep(prop, n.parent);
      }
      if (ts.isShorthandPropertyAssignment(n.parent)) keep(checker.getShorthandAssignmentValueSymbol(n.parent), n);
      else if (!((n.parent as { name?: ts.Node }).name === n && !ts.isPropertyAccessExpression(n.parent))) keep(checker.getSymbolAtLocation(n), n);
    }
    ts.forEachChild(n, walk);
  };
  for (const f of files) walk(f);

  /** Where a value ends, each way it goes. */
  function endsOf(node: ts.Node, seen = new Set<ts.Node>(), depth = 0): End[] {
    if (seen.has(node) || depth > 9) return [];
    seen.add(node);
    const { value, owner, cuts } = holderOf(node);
    const read = cuts.flatMap((c): End[] => (literals(c.arguments[0]).length ? [{ at: "never", why: "replace()", node: c.expression, meets: literals(c.arguments[0]), other: c.arguments[0] }] : []));
    return [...read, ...ways(value, owner, (n) => endsOf(n, seen, depth + 1))];
  }
  function ways(value: ts.Node, owner: ts.Node, on: (n: ts.Node) => End[]): End[] {
    // `{ word }` hands it on by the same name.
    if (ts.isShorthandPropertyAssignment(owner)) return carried(value, owner, on);
    // A member of what holds it (`WORDS.done`, `WORDS[state]`), and a string asked about itself.
    if (ts.isPropertyAccessExpression(owner) && owner.expression === value) {
      const call = ts.isCallExpression(owner.parent) && owner.parent.expression === owner;
      if (call) {
        const m = owner.name.text;
        if (/^(?:includes|indexOf|lastIndexOf|startsWith|endsWith|match|matchAll|search|split|some|every|find|findIndex|findLast|localeCompare|has|get)$/.test(m)) return [{ at: "never", why: `${m}()`, node: owner, meets: literals((owner.parent as ts.CallExpression).arguments[0]), other: (owner.parent as ts.CallExpression).arguments[0] }];
        if (/^(?:map|flatMap|forEach|entries|values|push|unshift)$/.test(m)) {
          const f = (owner.parent as ts.CallExpression).arguments[0];
          const out: End[] = [];
          if (f && ts.isFunctionLike(f) && f.parameters[0] && ts.isIdentifier(f.parameters[0].name)) for (const u of uses.get(f.parameters[0]) ?? []) out.push(...on(u));
          return out;
        }
        return [];
      }
      return owner.name.text === "length" ? [] : on(owner);
    }
    if (ts.isSwitchStatement(owner)) return [{ at: "never", why: "compared", node: value, meets: owner.caseBlock.clauses.flatMap((c) => (ts.isCaseClause(c) ? literals(c.expression) : [])) }];
    const p = placeOf(value);
    // A name that is mostly the code's (`ink: "Black"`) can be a table's own key, so it is followed too.
    if (p.at !== "free" && !(p.soft && ts.isPropertyAssignment(owner))) {
      if (p.at === "never") return [{ ...p, node: value, meets: literals(otherOf(value, owner)), other: otherOf(value, owner) }];
      if (p.at === "gap") {
        // A gap of a template that is itself compared or a key.
        let t: ts.Node = value;
        while (t && !ts.isTemplateExpression(t)) t = t.parent;
        const outer = t ? on(t) : [];
        return outer.length ? outer : [{ ...p, node: value }];
      }
      const self: End = { ...p, node: value };
      if (p.at !== "shown") return [self];
      // A title is shown, and its component may look into it.
      const further = carried(value, owner, on);
      return [self, ...further.filter((e) => e.at === "never")];
    }
    return carried(value, owner, on);
  }

  /** The words an expression of code stands for, when they are written there: a string, a list or a set of them, a table's keys, a pattern. Ones a person reads change with the language on both sides, and don't count. */
  function literals(e: ts.Expression | undefined, deep = 0): string[] {
    if (!e || deep > 4) return [];
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e)) return literals(e.expression, deep);
    if (ts.isStringLiteralLike(e)) return /\p{L}/u.test(e.text) && !(deep && looksOf(e.text) !== "lower") ? [e.text] : [];
    if (ts.isTemplateExpression(e)) return worded(e) && !deep ? [e.getText()] : [];
    if (ts.isRegularExpressionLiteral(e)) return /[a-z]{2}/i.test(e.text.replace(/\\p\{[^}]*\}|\\[a-z]|\[[^\]]*\]|\/[a-z]*$/gi, "")) ? [e.text] : [];
    if (ts.isConditionalExpression(e)) return [...literals(e.whenTrue, deep), ...literals(e.whenFalse, deep)];
    if (ts.isArrayLiteralExpression(e)) return e.elements.flatMap((x) => literals(x, deep + 1));
    if (ts.isNewExpression(e)) return (e.arguments ?? []).flatMap((x) => literals(x, deep + 1));
    if (ts.isObjectLiteralExpression(e)) return e.properties.flatMap((x) => (x.name && ts.isStringLiteralLike(x.name) ? [x.name.text] : []));
    if (ts.isIdentifier(e)) return declsOf(checker.getSymbolAtLocation(e)).flatMap((d) => (ts.isVariableDeclaration(d) && d.initializer ? literals(d.initializer, deep + 1) : []));
    return [];
  }
  /** What stands on the other side of a comparison a value is in. */
  function otherOf(value: ts.Node, owner: ts.Node): ts.Expression | undefined {
    if (ts.isBinaryExpression(owner)) return owner.left === value ? owner.right : owner.left;
    if (ts.isElementAccessExpression(owner)) return owner.expression;
    return ts.isCallExpression(owner) && ts.isPropertyAccessExpression(owner.expression) && /^(?:includes|indexOf|has|get|test|exec|startsWith|endsWith)$/.test(owner.expression.name.text) ? owner.expression.expression : undefined;
  }

  /** On through the name that takes the value: a constant, a function's result, a property, a parameter. */
  function carried(value: ts.Node, owner: ts.Node, on: (n: ts.Node) => End[]): End[] {
    const usesOf = (d: ts.Node) => (uses.get(d) ?? []).flatMap((u) => (ts.isBindingElement(u) ? (ts.isIdentifier(u.name) ? (uses.get(u) ?? []).flatMap(on) : []) : ts.isPropertyAccessExpression(u.parent) && u.parent.name === u ? on(u.parent) : on(u)));
    // A template with no words of its own is what is in its gaps.
    if (ts.isTemplateSpan(owner)) return on(owner.parent);
    if (ts.isVariableDeclaration(owner) && owner.initializer === value) {
      if (ts.isIdentifier(owner.name)) return usesOf(owner);
      return owner.name.elements.flatMap((e) => (ts.isBindingElement(e) && ts.isIdentifier(e.name) ? (uses.get(e) ?? []).flatMap(on) : []));
    }
    if (ts.isBinaryExpression(owner) && owner.operatorToken.kind === ts.SyntaxKind.EqualsToken && owner.right === value) return declsOf(checker.getSymbolAtLocation(owner.left)).flatMap(usesOf);
    if ((ts.isParameter(owner) || ts.isBindingElement(owner)) && owner.initializer === value) return usesOf(owner);
    if (ts.isReturnStatement(owner) || (ts.isArrowFunction(owner) && owner.body === value)) {
      let f: ts.Node = owner;
      while (f && !ts.isFunctionLike(f)) f = f.parent;
      return f ? resultOf(f, on) : [];
    }
    if ((ts.isPropertyAssignment(owner) && owner.initializer === value) || ts.isShorthandPropertyAssignment(owner)) {
      const name = ts.isComputedPropertyName(owner.name) ? "" : owner.name.getText().replace(/^["']|["']$/g, "");
      const type = checker.getContextualType(owner.parent);
      const decls = new Set<ts.Node>([owner, ...declsOf(type?.getProperty(name)), ...(type?.isUnion() ? type.types.flatMap((t) => declsOf(t.getProperty(name))) : [])]);
      const direct = [...decls].flatMap(usesOf);
      // A table asked by its key (`WORDS[state]`) is used by its own name, never by the property's.
      return [...direct, ...tableOf(owner.parent, on)];
    }
    if (ts.isJsxAttribute(owner)) {
      const type = checker.getContextualType(owner.parent);
      return declsOf(type?.getProperty(owner.name.getText())).flatMap(usesOf);
    }
    if ((ts.isCallExpression(owner) || ts.isNewExpression(owner)) && owner.expression !== value) {
      const i = (owner.arguments ?? []).findIndex((a) => a === value);
      const sig = checker.getResolvedSignature(owner);
      const d = i >= 0 ? sig?.parameters[Math.min(i, sig.parameters.length - 1)]?.valueDeclaration : undefined;
      return d && !d.getSourceFile().isDeclarationFile ? (ts.isParameter(d) && !ts.isIdentifier(d.name) ? [] : usesOf(d)) : [];
    }
    return [];
  }
  /** The object a property stands in, when it is asked by a key: where the answer goes. */
  function tableOf(obj: ts.Node, on: (n: ts.Node) => End[]): End[] {
    const { value, owner } = holderOf(obj);
    if (ts.isElementAccessExpression(value) || value !== obj) {
      let n: ts.Node = obj;
      while (n !== value && !ts.isElementAccessExpression(n)) n = n.parent;
      if (ts.isElementAccessExpression(n)) return on(n);
    }
    if (!ts.isVariableDeclaration(owner)) return [];
    return (uses.get(owner) ?? []).flatMap((u) => {
      let n: ts.Node = u;
      while (ts.isParenthesizedExpression(n.parent) || ts.isAsExpression(n.parent) || ts.isNonNullExpression(n.parent)) n = n.parent;
      if (ts.isElementAccessExpression(n.parent) && n.parent.expression === n) return on(n.parent);
      return [];
    });
  }
  /** Where a function's result goes: each call of it by its name, or, handed over nameless, what it was handed to. */
  function resultOf(f: ts.Node, on: (n: ts.Node) => End[]): End[] {
    let n = f;
    while (ts.isParenthesizedExpression(n.parent) || ts.isAsExpression(n.parent)) n = n.parent;
    const p = n.parent;
    const name = ts.isFunctionDeclaration(f) ? f : ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) || ts.isMethodDeclaration(f) ? (ts.isMethodDeclaration(f) ? f : p) : undefined;
    if (name) {
      return (uses.get(name) ?? []).flatMap((u) => {
        let c: ts.Node = ts.isPropertyAccessExpression(u.parent) && u.parent.name === u ? u.parent : u;
        while (ts.isNonNullExpression(c.parent) || ts.isParenthesizedExpression(c.parent)) c = c.parent;
        return ts.isCallExpression(c.parent) && c.parent.expression === c ? on(c.parent) : ts.isCallExpression(c.parent) ? on(c.parent) : [];
      });
    }
    if (ts.isCallExpression(p) && p.expression !== n) return on(p);
    if (ts.isCallExpression(p) && p.expression === n) return on(p);
    return [];
  }
  return { endsOf };
}
