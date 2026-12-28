/*
  What Auto asked about for no reason on a tool with no safety check of its own, and lets by now that it is known whole (risk.ts): a
  file written with a heredoc, a look at a page of this computer, the project's tests run by node, and what npm has installed. Each beside
  what looks like it and isn't, npx among them. And a link in the project to its own .git, through which any command that writes went
  unasked. Run with `node --test engine/test/tools-auto-shapes.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import fs, { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import type { TurnSink } from "../src/providers/types.ts";
import { commandRisk, judge, leavesMac, routine, wordsNamed } from "../src/risk.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { until } from "./bots-stand-in.ts";

const CWD = "/Users/x/shop";
const auto = (c: string, runs?: string) => commandRisk(c) !== "high" && routine(c, CWD, "darwin", runs ? { runs } : {}) && !leavesMac(c);
const goes = (list: string[]) => list.forEach((c) => assert.equal(auto(c), true, c));
const asks = (list: string[]) => list.forEach((c) => assert.equal(auto(c), false, c));
const doc = (head: string, body = "x", tail = "") => `${head}\n${body}\nEOF${tail}`;

test("A file written in the project with a heredoc and nothing more goes at Auto, as the same words by echo do", () => {
  goes([
    doc("cat > a.txt <<'EOF'"), doc("cat >> notes.md << 'EOF'"), doc('cat > src/lib/a.ts <<"EOF"'), doc("cat <<'EOF' > .liner/designs/a.html"), doc("mkdir -p src/lib && cat > src/lib/a.ts <<'EOF'"),
    // The text is only text: a place, a way up or a variable in it is what the file says, not where the command goes.
    doc("cat > a.ts <<'EOF'", 'import x from "../x";\nconst at = "/api/tides";\nconsole.log(x);'), doc("cat > a.ts <<EOF", "export const a = 1;"), doc("cat > a.txt <<'EOF'", "x", "\n"), "cat > empty.txt <<'EOF'\nEOF", doc("cat > a.txt <<'EOF'", "EOF \n EOF\nEOFx"),
  ]);
});

test("A heredoc that does anything besides asks: more after its end, another program that reads it, a text the shell fills in, a place outside", () => {
  asks(["\ntouch /etc/x", "\nsh a.sh", " && sh a.sh", ";sh a.sh", " | sh", "\n\nsh a.sh", "\n#\nsh a.sh"].map((tail) => doc("cat > a.sh <<'EOF'", "x", tail)));
  // Where the text ends elsewhere than it seems to.
  asks(["cat > a <<'EOF'\nEOF\nsh y\nEOF", "cat > a <<'EOF'\nx\nEOF\r\nsh y", "cat > a <<'EOF'\nx\nEO\0F\nsh y\nEOF", "cat > a <<-'EOF'\nx\n\tEOF\nsh y\nEOF", "cat > a <<'E'OF\nx\nEOF\nsh y\nE", "cat > a <<E\\OF\nx\nEOF\nsh y", 'cat > a <<"E$OF"\nx\nE\nsh y\nEOF', "cat > a <<'EOF'\nx", "cat > a <<'EOF'", "cat > a <<''\nx\n\nsh y"]);
  for (const body of ["$(touch y)", "`touch y`", "$HOME", "${x:=1}", "a\\\nEOF\nsh y", "\\$(touch y)"]) asks([doc("cat > a <<EOF", body), doc("cat <<EOF > a", body)]);
  asks(["bash <<'EOF'", "sh <<'EOF'", "python3 - <<'EOF'", "node <<'EOF'", "cat <<'EOF' | sh", "cat > a <<'EOF' | sh", "cat > a <<'EOF' && sh a", "cat > a <<'EOF' &", "cat > a <<'EOF' > ../b", "sudo cat > a <<'EOF'", "PATH=. cat > a <<'EOF'", "./cat > a <<'EOF'", "cat() { sh; }; cat > a <<'EOF'", "mkdir -p d; sh d && cat > a <<'EOF'"].map((h) => doc(h, "touch y")));
  for (const p of ["../a", "sub/../../a", "/etc/hosts", "/Users/x/.zshrc", "~/.zshrc", "$HOME/.zshrc", ".git/hooks/pre-commit", ".//.git/config", "x/.GIT/config", "HEAD", "sub/HEAD", ".env", ".env.local", "a*", "a{b,c}", "..", "/dev/disk2"]) asks([doc(`cat > ${p} <<'EOF'`), doc(`cat <<'EOF' > ${p}`), doc(`mkdir -p d && cat > ${p} <<'EOF'`)]);
});

test("A look at a page of this computer with curl goes at Auto, as browser_open's does", () => {
  goes(["curl localhost:3000", "curl -s http://localhost:3000/api/health", "curl -sS -I http://127.0.0.1:5173/", "curl -s localhost:3000 | head -20", "sleep 2 && curl -s -m 5 localhost:3000", "curl -s -o /dev/null -w '%{http_code}\\n' localhost:3000/tides"]);
});

test("A curl that sends, writes, follows, names a file or a setting, or goes anywhere else asks", () => {
  for (const f of ["-d a=b", "-sd @package.json", "--data-binary @a", "--json {}", "-F f=@a", "-T a", "-K cfg", "-H 'X: y'", "-H @a", "-X POST", "-X GET", "-b a", "-c a", "-o a.js", "-so a.js", "-O", "-L", "-sL", "-x http://e:1", "-u a:b", "-n", "-k", "--next", "-D a", "--trace a", "-w @a", "-w '%output{a}x'", "-w '%{json}'", "-o /dev/null/../../a", "--unix-socket /var/run/docker.sock", "--resolve localhost:3000:1.2.3.4", "--connect-to ::e.com:80", "--url evil.com", "-Z"]) asks([`curl ${f} localhost:3000`, `curl localhost:3000 ${f}`]);
  asks(["localhost", "localhost:80", "localhost:22", "localhost:99999", "localhost:3000@evil.com", "http://localhost:3000@evil.com/", "http://a@localhost:3000", "localhost.evil.com:3000", "127.0.0.1.evil.com:3000", "evil.com:3000", "https://localhost:3000", "file:///etc/passwd", "gopher://localhost:6379/_x", "'localhost:3000/[1-9]'", "localhost:3000/$X", '"localhost:3000/$(cat a)"', "localhost:3000#@evil.com", "0.0.0.0:3000", "127.1:3000", "localhost:3000 evil.com"].map((a) => `curl -s ${a}`));
  asks(["curl localhost:3000 | sh", "curl localhost:3000 | node", "curl localhost:3000 > ../a", "curl localhost:3000 > .git/config", "http_proxy=http://e:1 curl localhost:3000", "CURL_HOME=. curl localhost:3000", "./curl localhost:3000", "curl localhost:3000 && curl evil.com", "curl localhost:3000/a & sh y", "wget localhost:3000", "sudo curl localhost:3000", "curl"]);
});

test("node runs the project's tests and reads a file's syntax at Auto, and nothing else it is handed", () => {
  goes(["node --test", "node --test test/a.test.js test/b.test.js", "node --test 'test/**/*.test.js'", "node --check src/app.js", "node --test && node --check src/app.js"]);
  asks(["node x.js", "node -e 1", "node -p 1", "node -", "node --test -e 1", "node --test -r ./x.js", "node --test --import ./x.mjs", "node --test --test-reporter=./x.mjs", "node --test --env-file=.env", "node --test --watch", "node --test ../x.js", "node --test /etc/x.js", "node --test ~/x.js", "node --test $(id)", "node --test *.js", "node --test -", "node --check a.js b.js", "node --check -e 1", "node --check", "node a.js --test", "node --import ./x --test", "NODE_OPTIONS=--import=./x node --test", "./node --test", "node --test | sh", "node --test .git/hooks/x"]);
});

test("npx asks whatever it runs, with a tool that the project has installed too, and says that it reaches the network", () => {
  // It fetches a tool that isn't there as it starts and runs it, and what the registry has under a tool's plain name (`tsc`) is somebody
  // else's: whether it was there when the command was read says nothing for sure of when it runs.
  const runs = mkdtempSync(join(tmpdir(), "lc-npx-"));
  mkdirSync(join(runs, "node_modules", ".bin"), { recursive: true });
  for (const bin of ["tsc", "eslint", "prettier"]) writeFileSync(join(runs, "node_modules", ".bin", bin), "");
  for (const c of ["npx tsc --noEmit", "npx --no-install tsc", "npx eslint src", "npx prettier --check .", "npx tsc --noEmit | head", "npm ci && npx tsc", "npx vitest run", "npx evil"]) {
    assert.equal(auto(c, runs), false, c);
    assert.equal(judge(c, CWD, { runs, platform: "darwin" }).why?.text, "it reaches the network", c);
  }
  goes(["tsc --noEmit", "eslint src"]);
});

test("What npm has installed, and which npm it is, go at Auto", () => {
  goes(["npm ls", "npm ls --depth=0", "npm ls react", "pnpm list", "npm --version", "pnpm -v"]);
  asks(["npm ls -g", "npm ls --location=global", "npm ls --userconfig x", "npm ls --node-options=--import=x", "npm ls --prefix ../x", "npm ls ../x", "npm ls && npm install evil", "npm ls $(id)", "npm --version --script-shell=x", "npm -v install evil", "npm install -v evil"]);
});

/**
  What the runtime does with each command at Auto, in a project with a link to its own .git and one that leads out, and a folder `sub`
  with such links of its own (`gl`, `out`) and one to another folder of the project (`near`). `sub`: the tool says the command runs
  there. PROJECT in a command stands for the project's full path. `looks`: how often each had a path looked up on the disk, its card's reasons included.
*/
async function atAuto(commands: string[], sub = false) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "lc-auto-links-")));
  const project = join(root, "shop");
  for (const d of ["shop/.git/hooks", "shop/sub"]) mkdirSync(join(root, d), { recursive: true });
  symlinkSync(".git", join(project, "gitlink"));
  // Not beside the project: a temporary folder is as good as the project at Auto. Nothing here is run.
  symlinkSync("/usr", join(project, "link"));
  symlinkSync("../.git", join(project, "sub", "gl"));
  symlinkSync("/usr", join(project, "sub", "out"));
  // A name with a brace in it, which only some programs would spell out.
  symlinkSync("/usr", join(project, "sub", "{a,b}"));
  mkdirSync(join(project, "other"));
  symlinkSync("../other", join(project, "sub", "near"));
  const info = { id: "claude", label: "claude", available: true, adapter: true, login: "", models: [{ id: "claude-sonnet-5-5", label: "Sonnet", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true, compact: true } } as ProviderInfo;
  const said: Record<string, string> = {};
  const looks: Record<string, number> = {};
  // acp.ts looks a path up through this very function each time (FILES).
  const native = fs.realpathSync.native;
  let count = 0;
  fs.realpathSync.native = ((...a: Parameters<typeof native>) => (count++, native(...a))) as typeof native;
  const was = providers.claude;
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-auto-links-home-")));
  const cards = () => store.timeline("t").filter((x): x is Extract<Item, { kind: "approval" }> => x.kind === "approval");
  providers.claude = {
    id: "claude",
    detect: async () => info,
    open: () => ({
      turn: async (_t: string, sink: TurnSink, signal: AbortSignal) => {
        for (const c of commands) {
          const run = c.replaceAll("PROJECT", project);
          const before = cards().length;
          count = 0;
          let over: { allow: boolean } | undefined;
          const answer = sink.approve({ key: c, tool: "bash", title: c, risk: commandRisk(run), fields: [{ label: "Command", value: run }], unjudged: true, ...(sub ? { cwd: join(project, "sub") } : {}) }, signal).then((a) => (over = a));
          await until(() => Boolean(over) || cards().length > before, c);
          if (cards().length > before) {
            said[c] = (cards().at(-1)!.why ?? []).map((w) => w.text).join("; ");
            runtime.answer("t", cards().at(-1)!.id, false);
          } else said[c] = "goes";
          looks[c] = count;
          await answer;
        }
      },
      update: async () => true,
      close() {},
    }),
  } as never;
  store.putProject({ id: "p", name: "p", path: project, git: true, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access: "auto", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info];
  try {
    await runtime.send("t", "go");
    await until(() => !runtime.isRunning("t"), "the turn ended");
    return { said, looks };
  } finally {
    fs.realpathSync.native = native;
    providers.claude = was;
  }
}

test("A command that writes through a link of the project into its own .git, or out of it, asks and says where it leads", async () => {
  const git = ["echo x > gitlink/config", "echo x >> gitlink/hooks/pre-commit", "mkdir -p gitlink/a", "touch gitlink/a", "cp a.txt gitlink/config", "chmod +x gitlink/hooks/a", "cd gitlink && touch a", doc("mkdir -p gitlink/hooks && cat > ok.txt <<'EOF'"), doc("cat > gitlink/hooks/pre-commit <<'EOF'"), doc("cat <<'EOF' > gitlink/config")];
  const out = ["echo x > link/a", doc("cat > link/a <<'EOF'"), doc("cat <<'EOF' >> link/a"), "node --test link/x.js"];
  // Still as they were: a plain folder, a read, and HEAD where it is a commit.
  const fine = ["echo x > sub/a", doc("cat > sub/a <<'EOF'"), "cat gitlink/config", "git checkout -b fix HEAD"];
  const { said } = await atAuto([...git, ...out, ...fine]);
  for (const c of git) assert.equal(said[c], "it reaches into git's own folder, whose hooks and settings run code", c);
  for (const c of out) assert.match(said[c], /^it names .*\/shop\/link\/[ax](?:\.js)?, outside the project$/, c);
  for (const c of fine) assert.equal(said[c], "goes", c);
});

test("A command that runs in a folder of the project is judged by that folder's links too, not only by the project's own", async () => {
  const git = ["echo x > gl/config", doc("cat > gl/config <<'EOF'"), doc("mkdir -p gl/a && cat > ok.txt <<'EOF'")];
  const out = ["echo x > out/a", doc("cat > out/a <<'EOF'"), doc("mkdir -p out/a && cat > ok.txt <<'EOF'")];
  // A link from there to another folder of the project stays in it.
  const fine = ["echo x > ok.txt", "touch near/a", doc("cat > near/a <<'EOF'")];
  const { said } = await atAuto([...git, ...out, ...fine], true);
  for (const c of git) assert.equal(said[c], "it reaches into git's own folder, whose hooks and settings run code", c);
  for (const c of out) assert.match(said[c], /^it names .*\/shop\/sub\/out\/a, outside the project$/, c);
  for (const c of fine) assert.equal(said[c], "goes", c);
});

test("How long a file is that a heredoc writes doesn't matter to how often the disk is asked about it, whether it goes or asks", async () => {
  // Each of its words was looked up, twice: 64,000 times for 2000 lines, a second in which no other session was heard.
  const text = (lines: number) => Array.from({ length: lines }, (_, i) => `const value${i} = new THREE.Mesh(geometry${i}, material); // part ${i} of src/thing${i}.ts`).join("\n");
  for (const [write, goes] of [
    [(b: string) => doc("cat > src/cat.js <<'EOF'", b), true],
    [(b: string) => doc("cat > src/cat.js <<EOF", b), true],
    // One that a link leads away, whose card says where: its reasons are looked for once more.
    [(b: string) => doc("cat > gitlink/hooks/a <<'EOF'", b), false],
    // Those that aren't known: more after the text, another program that reads it, and a line in it that reads like a search of links.
    [(b: string) => doc("cat > a.js <<'EOF'", b, "\nnode a.js"), false],
    [(b: string) => doc("python3 - <<'EOF'", b), false],
    [(b: string) => doc("python3 - <<'EOF'", `${b}\ngrep -rS x src`), false],
  ] as const) {
    const [short, long] = [write(text(1)), write(text(2000))];
    const { said, looks } = await atAuto([short, long]);
    for (const c of [short, long]) assert.equal(said[c] === "goes", goes, c.slice(0, 40));
    assert.equal(looks[long], looks[short], `${short.slice(0, 40)}: ${looks[long]} times for 2000 lines, ${looks[short]} for one`);
    assert.ok(looks[long] < 200, String(looks[long]));
  }
});

/* ---------- What an attack found: commands that are read one way here and another by the shell or the program ---------- */

test("zsh's forced redirect asks: the ! is part of its arrow, not of the file's name", () => {
  asks(["echo x >>!~/.zshrc", "echo x >!~/a", "echo x >! .git/hooks/post-merge", "echo x >!/Users/x/.zshrc", "echo x >!../a", "echo x>! a.txt", "echo x 1>! a.txt", "echo x >|! a.txt", "echo x &>! a.txt", "echo x >&! a.txt", "npm test >! .git/hooks/pre-commit", doc("cat >! a.txt <<'EOF'"), "echo x >|.git/config", "echo x >>| a.txt"]);
  goes(["echo x >| a.txt", "echo '!' > a.txt", "echo x > '!a'"]);
});

test("A way out written in quotes is read as the program gets it, for every word and every arrow", () => {
  asks(['echo x>.""./other/a', "echo x > .''./other/a", 'touch .""./a', 'cp a.txt ".".""/../a', 'node --test .""./x.test.mjs', "mkdir -p src/'..'/../a", 'sort a.txt > "."./a', 'tee .""./a', "pnpm --filter '{../x}' test"]);
  // A range of commits and three dots are no way up.
  goes(["git diff main..feature", "git log HEAD^..", "git log --oneline v1.0...v2.0", "git commit -m 'Wait... and see'", "go test ./..."]);
});

test("A pattern a program fills in itself goes only where the text says every place it can mean", () => {
  asks(["node --test '{..,x}/a.test.mjs'", "node --test '[.][.]/a.test.mjs'", "node --test 'lin[k]/x.test.mjs'", "node --test '{/etc,src}/a.mjs'", "node --test '@(..|x)/a.mjs'", "node --test 'l?nk/x.mjs'", "node --test '\\\\.\\\\./a.mjs'", "node --test '{a..c}/x'", "node --test 'src/{a,../../b}.mjs'"]);
  asks(["eslint --fix '{..,x}/**/*.js'", "prettier --check '[.][.]/a.js'", "npm run lint -- '{..,x}/a.js'", `jest --config '{"globalSetup":"./\\\\u002e\\\\u002e/x.js"}'`]);
  goes(["node --test 'test/**/*.test.js'", "node --test 'src/*.test.{js,mjs}'", "eslint 'src/**/*.{ts,tsx}'", "prettier --check 'src/**/*.{ts,tsx,d.ts}'", "npm run lint -- 'src/**/*.{js,ts}'", "jest -t 'adds (1 + 2)'", "npm test -- --testNamePattern='a [b]'"]);
  // eslint and prettier take a word that is a file's name for that file, where it is known that they run beside it.
  const runs = mkdtempSync(join(tmpdir(), "lc-literal-"));
  mkdirSync(join(runs, "app", "(.)photo"), { recursive: true });
  writeFileSync(join(runs, "app", "(.)photo", "page.tsx"), "");
  for (const c of ["eslint 'app/(.)photo/page.tsx'", "cd app && prettier --check '(.)photo/page.tsx'"]) assert.equal(auto(c, runs), true, c);
  for (const c of ["eslint 'app/(.)photo/other.tsx'", "node --test 'app/(.)photo/page.tsx'", "npm run lint -- 'app/(.)photo/page.tsx'", "cd app && cd x && eslint '(.)photo/page.tsx'"]) assert.equal(auto(c, runs), false, c);
  assert.equal(auto("eslint 'app/(.)photo/page.tsx'"), false, "not known where it runs");
});

test("A look at this computer's page asks where curl would hand it to a proxy, or has settings of its own", () => {
  const was = { ...process.env };
  const NAMES = ["http_proxy", "HTTP_PROXY", "all_proxy", "ALL_PROXY", "no_proxy", "NO_PROXY", "CURL_HOME", "XDG_CONFIG_HOME"];
  const home = mkdtempSync(join(tmpdir(), "lc-curl-home-"));
  const look = (env: Record<string, string>) => {
    for (const n of NAMES) delete process.env[n];
    Object.assign(process.env, env);
    return routine("curl -s localhost:3000/api", CWD, "darwin", { home });
  };
  try {
    assert.equal(look({}), true);
    for (const env of [{ http_proxy: "http://p:1" }, { ALL_PROXY: "socks5://p:1" }, { http_proxy: "http://p:1", no_proxy: ".local,127.0.0.1" }, { all_proxy: "http://p:1", no_proxy: "", NO_PROXY: "localhost" }] as Record<string, string>[]) assert.equal(look(env), false, JSON.stringify(env));
    for (const env of [{ http_proxy: "http://p:1", no_proxy: "127.0.0.1, localhost" }, { http_proxy: "http://p:1", NO_PROXY: "*" }, { https_proxy: "http://p:1" }] as Record<string, string>[]) assert.equal(look(env), true, JSON.stringify(env));
    mkdirSync(join(home, ".config"));
    writeFileSync(join(home, ".config", "curlrc"), "");
    assert.equal(look({}), false, "a file of settings can name a proxy too");
  } finally {
    for (const n of NAMES) if (was[n] === undefined) delete process.env[n]; else process.env[n] = was[n];
  }
});

test("A place glued to its arrow, one written in full and one in quotes are followed through a link as any other is", async () => {
  const git = ["echo x>gl/hooks/post-merge", "echo x>>gl/config", "echo 'a'>'gl/config'", "sort a.txt>gl/config", "echo x 1>gl/config"];
  const out = ["echo x>out/a", 'echo x>"out"/a', "cat ok.txt>out/a", "touch '{a,b}/x'"];
  const { said } = await atAuto([...git, ...out], true);
  for (const c of git) assert.equal(said[c], "it reaches into git's own folder, whose hooks and settings run code", c);
  for (const c of out) assert.match(said[c], /outside the project$/, c);
  const { said: full } = await atAuto(["touch PROJECT/link/a", "echo x > PROJECT/link/a", "echo x>PROJECT/gitlink/config", "node --test PROJECT/link/x.test.mjs", "node --test '{link,sub}/x.test.mjs'", "npm test -- 'lin[k]/x.test.js'", "eslint '[l]ink/x.js'", "touch PROJECT/sub/a", "echo x>PROJECT/sub/a", "node --test '{sub,other}/x.test.mjs'", "npm test -- 'su[b]/x.test.js'", "echo 'link/a gitlink/config' > sub/a", "printf 'link/a' > sub/b"]);
  assert.deepEqual(Object.values(full).map((why) => (why === "goes" ? "goes" : "asks")), [...Array(7).fill("asks"), ...Array(6).fill("goes")], JSON.stringify(full));
});

test("A place named after a part that may put a link there asks, since the disk is looked at before any of it runs", () => {
  // Seen: the branch had `l`, a link out of the project, and the file was written there.
  asks(["git switch other && echo x > l/a", "git switch other; touch l/b", "git switch - && touch l/b", "git switch -c third other && mkdir -p l/c", "git switch -cthird other && mkdir -p l/c", "git switch --create=third other && mkdir -p l/c", "git checkout -b fourth other && cp a.txt l/d", "git stash pop && touch l/a", "git switch other && node --test l/a.test.js", "git stash && echo hi > l/a", "git stash push -m x && touch l/a", "git switch other && cd l && make", "git switch other && npm --prefix l run x", "git switch other && pnpm -C l test", "git switch other && git init l/repo", "git switch other && eslint --fix l", "git switch other && eslint . -o l/a", "git switch other && tsc --outDir l", "git switch other && tsc l/a.ts", "git switch other && tsc -p l", "git switch other && tsc --project=l/tsconfig.json", "git switch other && tsc -b l", "git switch other && jest --rootDir=l", "git switch other && jest -u --roots l", "git switch other && vitest run --root l", "git switch other && vitest run -r l", "git switch other && pytest --rootdir l", "git switch other && go test -coverprofile=l/x ./...", "git switch other && eslint l --fix=true", "git switch other && jest --json --outputFile=l/a", "npm install && cd node_modules/foo && touch a", "npm ci && npm --prefix node_modules/foo run x", "npm ci && cp a.txt node_modules/foo/a", doc("mkdir -p x && cat > node_modules/lib/a <<'EOF'", "x", "\nnpm install"), "npm install && touch node_modules/lib/e", "npm ci; echo x > node_modules/lib/e"]);
  goes(["git switch -c fifth && echo x > a.txt", "git checkout -b sixth && mkdir -p src/x", "npm install && mkdir -p dist", "npm ci && npm test", "git switch other && npm test", "git stash && git switch other && git stash pop", "git switch other 2>/dev/null", "git switch other && git status --short | head", "git switch main && vitest run", "git switch main && eslint .", "git switch main && tsc -p tsconfig.json", "git switch main && tsc --noEmit -p .", "git switch main && eslint . --fix", "git switch main && vitest run --root .", "git switch main && tsc -b --target es2022", "git switch main && vitest run src", "git switch main && go test ./...", "git switch main && pytest tests -q", "git switch - && jest a.test", "git stash apply && prettier --check .", "git switch main && npm run build", "git stash && npm test && git stash pop", "npm install && cp node_modules/a/b.css public/b.css", "npm install && cd packages/ui && npm test"]);
});

test("zsh's =name with only empty quotes before it, and its pattern for a number, ask", () => {
  // `""=mytool` is the program of that name wherever it is, and `<->b` each file whose name is a number and a b: a link of the project, say.
  asks(['node --test ""=mytool', "echo x > ''=mytool", 'cp a ""=mytool', 'chmod 777 ""\'\'=mytool', 'touch ""~/x', "cp a <->b", "touch <1-9>b", "tee x <-9>b", "echo a | tee x<->"]);
  for (const c of ['touch ""~/x', 'touch ""=mytool', "touch <->b"]) assert.equal(wordsNamed(c), undefined, `${c}: no word of it is known`);
  goes(["echo 'a=b' > c.txt", 'touch "=a"', "touch 'a'=b", "sort < a.txt > b.txt", "echo '<->' > a.txt"]);
});

test("Of the programs that can also delete, fetch, send or open a port, only the flags people use every day go", () => {
  // Each of these did what it says on the real tool, or has a name of its own for the same.
  asks(["eslint --init", "eslint --mcp", "eslint --cache-location=src/work.txt x.js", "eslint --cache-file src/a", "eslint --rule --init", "eslint . --stats=x --init", "prettier -c -uw x.js", "prettier -wc x.js", "prettier --check --cache-location=src/a x.js", "prettier --check --write .", "prettier x.js"]);
  asks(["jest --clearCache", "jest --cacheDirectory=src --clearCache", "jest --globalSetup ./x.js", "jest --config '{\"rootDir\":\"x\"}'", "vitest run --inspectBrk", "vitest --inspect-brk", "vitest run --execArgv=x", "vitest --ui", "vitest --api", "vitest init browser", "vitest --run init", "vitest run --coverage.reportsDirectory=src"]);
  asks(["pytest --basetemp=src", "pytest --base=src", "pytest --pastebin=all", "pytest --pdbcls=a:b", "pytest @args.txt", "pytest -p evil", "pytest -xp evil", "pytest -o addopts=-pevil", "pytest --cov-report=xml:/etc/a", "pytest --cov-report=xml:../a", "python3 -m pytest --basetemp=src", "vitest run --reporter=default,/x/r.js", "npm run x -- a,/etc/x", "npm run x -- --out:/etc/x", "node --test file:///x/a.mjs"]);
  asks(["tsc -b --clean", "tsc --build --clean", "tsc @args.txt", "tsc --generateTrace src", "git switch -C keep HEAD~2", "git switch -qf main", "git switch -fq main", "git switch --orphan new", "git switch --force-create x", "git branch -f keep HEAD~2", "git branch -M a b", "git branch -qM a b", "git branch -C a b", "git branch --force a b", "cp -P sub/up x", "cp -fP a b", "cp -l a b"]);
  assert.equal(commandRisk("git switch -qf main"), "high", "it throws away what isn't committed, as -f does");
  goes(["eslint . --ext .ts,.tsx --max-warnings 0", "eslint src --fix --quiet", "eslint -c eslint.config.mjs -f stylish src", "eslint --rule '{\"no-console\": \"error\"}' src", "eslint --rule 'no-console: [2]' src", "prettier --check .", "prettier -lu src", "prettier -c src/a.ts", "prettier --check --config .prettierrc --log-level warn ."]);
  goes(["jest --ci --coverage --runInBand", "jest -i -t 'returns [] for none'", "jest --maxWorkers=50% --bail=1", "jest --watchAll=false", "jest --run-in-band", "vitest run -t 'adds (two)' --reporter=verbose", "vitest run --coverage --coverage.reporter=text", "vitest --run", "vitest run --no-file-parallelism"]);
  goes(["npm run e2e -- --url http://localhost:3000/a", "pytest -xvs tests", "pytest -k 'cart and not slow' -m 'not slow' --maxfail 2", "pytest -qx --tb=short -n auto", "pytest -p no:cacheprovider -q", "pytest --cov=src --cov-report=term-missing --cov-report xml:cov.xml", "pytest 'tests/test_a.py::test_x[1-2]'", "tsc -p tsconfig.json --noEmit --pretty false", "tsc -b --verbose", "tsc -noEmit", "git switch -qc feat", "git switch - ", "git branch -avv", "git branch --sort=-committerdate", "git branch -m new"]);
});

test("A path of a site or a pattern with brackets goes when nothing it can mean is outside, and each way out of one asks", () => {
  const plain = ["'src/app/[id]/page.tsx'", "'app/(shop)/cart/page.tsx'", "'src/**/*.ts?(x)'", "'src/**/*.{ts,tsx,d.ts}'", "'app/[...slug]/page.tsx'", "'app/[[...slug]]/page.tsx'", "'src/**/*.[jt]s'", "'!(node_modules)/**'", "'{src,tests}/**/*.ts'"];
  for (const w of plain) goes([`eslint ${w}`, `prettier --check ${w}`, `npm run lint -- ${w}`, `pnpm test ${w}`]);
  const out = ["'[.][.]/a.js'", "'{..,x}/a.js'", "'.{,x}./a.js'", "'.[.]/a.js'", "'\\.\\./a.js'", "'.@(.)/a.js'", "'.?/a.js'", "'.*/a.js'", "'.*./a.js'", "'.?(x)./a.js'", "'.!(x)./a.js'", "'{/etc,src}/a.js'", "'{,x}/etc/a.js'", "'[!a][!a]/x'", "'[+-9][+-9]/x'", "'{a..c}/x'", "'{a,{b,..}}/x'", "'x{/../../y,z}'", "'(..|x)/y'", "'[...x][...x]/y'", "'??/y'", "'.(|x)./y'", "'--config={..,x}/e.js'"];
  for (const w of out) asks([`eslint ${w}`, `prettier --check ${w}`, `npm run lint -- ${w}`]);
  // jest and vitest look for such a word in the paths of the tests they find anyway, so it names no place: it ran nothing that they don't run
  // without it (jest 29, vitest 5, whose own search goes through a link the project has already).
  goes(["jest 'src/app/[id]/page.test.tsx'", 'jest "src/(cart|shop)"', "jest 'a\\.test'", "jest --testPathPattern='tests/.*\\.test\\.ts$'", "vitest run 'src/app/[id]/page.test.tsx'", 'npm test -- "src/(cart|shop)"', "npm test -- --testPathPattern='a\\.test'"]);
  // What a script does with its words is its own business, as long as they can't be a place outside.
  goes([`npm run build -- --define '{"a":1}'`, 'npm run build -- --mode "staging (eu)"', "npm run gen -- 'users/[id]'", 'npm run gen -- "price?"', "npm run test -- -t 'returns [1, 2]'"]);
});

test("What echo and printf print is no place, and where it goes is", () => {
  goes(["printf 'x:..\\n' > a", 'echo "a,.." > b.txt']);
  asks(["echo x > ../a", "echo x > 'b/..'", "printf x > .\"\"./a"]);
});
