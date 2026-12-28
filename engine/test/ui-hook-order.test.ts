/*
  React counts a component's hooks: one that calls fewer the next time it draws is thrown out, and what it stands in goes with it. So no
  component or hook of the app calls one after a line that may already have returned, or inside a condition. Read from the source of the whole
  app, as the types don't say it and the app only shows it once the state behind the early return changes. Run with
  `node --test engine/test/ui-hook-order.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const app = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
/** By its name. React's own `use` may be called anywhere. */
const isHook = (name: string) => /^use[A-Z]/.test(name);
const isDrawn = (name: string) => /^[A-Z]/.test(name) || isHook(name);

/** Each hook of a component or a hook that isn't called every time, as "Name calls useX". */
export function loose(source: string, file = "x.tsx"): string[] {
  const out: string[] = [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const called = (n: ts.Node) => (ts.isCallExpression(n) ? (ts.isIdentifier(n.expression) ? n.expression.text : ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : "") : "");
  const own = (n: ts.Node) => ts.isFunctionLike(n) || ts.isClassLike(n);
  /** Whether a part of a function leaves it: a return of its own, not one of a function in it. */
  const leaves = (n: ts.Node): boolean => ts.isReturnStatement(n) || (!own(n) && Boolean(ts.forEachChild(n, (c) => leaves(c) || undefined)));
  const look = (name: string, body: ts.Block) => {
    let left = false;
    const walk = (n: ts.Node, sometimes: boolean): void => {
      if (own(n)) return;
      const hook = called(n);
      if (isHook(hook) && (sometimes || left)) out.push(`${name} calls ${hook}`);
      if (ts.isIfStatement(n)) return (walk(n.expression, sometimes), walk(n.thenStatement, true), n.elseStatement && walk(n.elseStatement, true));
      if (ts.isConditionalExpression(n)) return (walk(n.condition, sometimes), walk(n.whenTrue, true), walk(n.whenFalse, true));
      if (ts.isBinaryExpression(n) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(n.operatorToken.kind)) return (walk(n.left, sometimes), walk(n.right, true));
      const again = ts.isIterationStatement(n, false);
      ts.forEachChild(n, (c) => void walk(c, sometimes || again));
    };
    for (const s of body.statements) (walk(s, false), !ts.isReturnStatement(s) && leaves(s) && (left = true));
  };
  const find = (n: ts.Node) => {
    const f = ts.isFunctionDeclaration(n) ? n : ts.isVariableDeclaration(n) && n.initializer ? (ts.isCallExpression(n.initializer) ? n.initializer.arguments[0] : n.initializer) : undefined;
    const name = (ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n)) && n.name && ts.isIdentifier(n.name) ? n.name.text : "";
    if (f && isDrawn(name) && (ts.isFunctionDeclaration(f) || ts.isArrowFunction(f) || ts.isFunctionExpression(f)) && f.body && ts.isBlock(f.body)) look(name, f.body);
    ts.forEachChild(n, find);
  };
  find(tree);
  return out;
}

test("A hook after a line that may have returned, or in a condition, is found, and one in a function of the component's isn't", () => {
  assert.deepEqual(loose(`function Pop() { const a = useState(0); if (a) return null; const b = useMemo(() => 1, []); return b; }`), ["Pop calls useMemo"]);
  assert.deepEqual(loose(`const Pop = memo(function Pop({ on }) { if (on) { useEffect(() => {}); } const x = on && useState(1); return on ? useRef() : null; });`), ["Pop calls useEffect", "Pop calls useState", "Pop calls useRef"]);
  assert.deepEqual(loose(`function useIt() { const go = () => { if (a) return; }; useEffect(() => { if (a) return; b(); }); return useState(0); }`), []);
});

test("No component or hook of the app calls a hook after it may have returned: the window it stands in would go as its state changes", () => {
  // The one that took the window with it: the Move pop-up, as its move ended.
  const move = readFileSync(join(app, "bots/MoveBot.tsx"), "utf8");
  const [, keeps] = /(\n  const keeps = useEngine\([\s\S]*?\n  \}\);)/.exec(move)!;
  assert.deepEqual(loose(move.replace(keeps, "").replace("\n  const lines = ", `${keeps}\n  const lines = `)), ["MoveBot calls useEngine"]);
  const files = readdirSync(app, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
  assert.ok(files.length > 200);
  assert.deepEqual(files.flatMap((f) => loose(readFileSync(join(app, f), "utf8"), f).map((x) => `${f}: ${x}`)), []);
});

test("A pop-up about a move that breaks takes only itself: it stands behind a boundary in the app's window, in a bot's own and round the pop-up itself", () => {
  const read = (f: string) => readFileSync(join(app, f), "utf8");
  for (const f of ["App.tsx", "bots/BotWindow.tsx"]) assert.match(read(f), /<Boundary label="The move" quiet place="float">\s*<Suspense fallback=\{null\}>\s*<MoveHost \/>/, f);
  assert.match(read("bots/MoveBot.tsx"), /<Boundary label="The move" quiet place="float" onClose=\{\(\) => setAsk\(null\)\}>\s*<MoveBot /);
});
