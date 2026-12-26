/*
  Land here (contracts/src/servers.ts): a bot's work on a server is pushed to its project's remote on its own branch (bots.ts
  push), since the server's folder isn't the person's. Here, on the Mac, the person brings that branch into their own folder of
  the same repository: fetched into a ref of Liner Code's own (refs/liner/landing/<branch>), then merged with the guards Land has
  (land.ts): nothing open midway, a folder on a branch, nothing written over a file git doesn't track, no submodule moved, a
  merge that fails taken back without touching one of the person's own, and no hook run.
*/
import type { Project } from "../../contracts/src/index.ts";
import { isOwnProject } from "../../contracts/src/index.ts";
import { run } from "./exec.ts";
import { arriving, branchOk, midway, NO_HOOKS, originOf, repoKey, replaceWords, signerOf, submoduleMoved, subWords, takeBack, untrackedIn } from "./land.ts";
import type { Store } from "./store.ts";

/** How long a fetch or a merge may take. */
const GIT_MS = 120_000;

/**
  servers.landHere: brings `branch` of the repository at `origin` into this computer's own folder of it. `busy` names a session
  working in that folder now, which would be changed under it. Its files, the branch it landed onto, and the folder.
*/
export async function landHere(store: Pick<Store, "projects">, env: NodeJS.ProcessEnv, p: { origin: string; branch: string; sha: string }, busy?: (folder: string) => string | undefined): Promise<{ files: number; onto?: string; folder: string }> {
  const branch = String(p.branch ?? "").trim();
  // The commit the server pushed (BotTask.pushed.sha): what lands is that, never whatever the branch holds by now.
  const sha = String(p.sha ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha)) throw new Error("Liner Code doesn't know which commit was pushed, so nothing lands. Land it again on the server, then here.");
  const key = repoKey(String(p.origin ?? ""));
  if (!key) throw new Error("That isn't the address of a repository.");
  if (!(await branchOk(branch, env))) throw new Error("That isn't a branch git can bring in.");
  let project: Project | undefined;
  for (const x of store.projects.filter((x) => isOwnProject(x) && !x.missing)) {
    if (repoKey(await originOf(x.path, env)) === key) {
      project = x;
      break;
    }
  }
  if (!project) throw new Error(`No project here is a folder of that repository, so ${branch} can't land here. Add your folder of it as a project, or bring ${branch} in yourself.`);
  const folder = project.path;
  const by = await signerOf(folder, env);
  const git = (args: string[]) => run("git", [...NO_HOOKS, ...args], { cwd: folder, env: { ...env, ...by, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: env.GIT_SSH_COMMAND || "ssh -o BatchMode=yes" }, input: "", timeout: GIT_MS, git: "land" });
  const working = busy?.(folder);
  if (working) throw new Error(`“${working}” is working in your folder. Wait for it to finish.`);
  // A merge, rebase or the like the person has open is theirs to finish, and taking a failed landing back would take theirs too.
  const open = await midway(folder, env);
  if (open) throw new Error(`Your folder is in the middle of a ${open}. Finish it or cancel it, then land.`);
  const onto = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).stdout.trim();
  if (!onto || onto === "HEAD") throw new Error("Your folder isn't on a branch now, so there is nowhere to land. Switch it to a branch first.");
  const ref = `refs/liner/landing/${branch}`;
  const fetched = await git(["fetch", "--no-tags", "origin", `+refs/heads/${branch}:${ref}`]);
  if (fetched.code !== 0) throw new Error(`${branch} couldn't be fetched from origin: ${(fetched.stderr || fetched.stdout).trim().split("\n").filter(Boolean).pop() ?? "git gave no reason"}. Nothing changed.`);
  const tip = (await git(["rev-parse", "--verify", "-q", `${ref}^{commit}`])).stdout.trim();
  if (tip !== sha) throw new Error(`Someone pushed to ${branch} since, so it isn't the work that was landed there. Nothing changed.`);
  const head = (await git(["rev-parse", "HEAD"])).stdout.trim();
  const base = tip && head ? (await git(["merge-base", head, tip])).stdout.trim() : "";
  if (!base) throw new Error(`${branch} and your folder share no history, so it can't land. Nothing changed.`);
  if (base === tip) return { files: 0, onto, folder };
  const sub = await submoduleMoved(folder, base, env, tip);
  if (sub) throw new Error(subWords(sub));
  const theirs = await untrackedIn(folder, await arriving(folder, base, env, { head, tip }), env);
  if (theirs) throw new Error(replaceWords("Your folder", theirs));
  const changes = (await git(["diff", "--name-only", "--no-renames", "-z", base, tip])).stdout.split("\0").filter(Boolean);
  const merged = await git(["merge", "--no-verify", "-m", `Land ${branch}`, tip]);
  if (merged.code !== 0) {
    const out = `${merged.stderr}\n${merged.stdout}`;
    const named = /would be overwritten by merge:\s*\n((?:\s+\S.*\n?)+)/.exec(out)?.[1]?.trim().split(/\s*\n\s*/).filter(Boolean);
    const mine = named?.filter((f) => changes.includes(f));
    if (mine?.length) throw new Error(`You have changes you haven't committed in ${mine.slice(0, 3).join(", ")}${mine.length > 3 ? " and more" : ""}, which this work changes too. Commit them or put them aside, then land again. Nothing changed.`);
    if (named?.length || /index contains uncommitted changes/i.test(out)) throw new Error("Your folder has changes staged for a commit, so git won't land this work into it. Commit them or unstage them, then land again. Nothing changed.");
    const conflict = [...out.matchAll(/CONFLICT \([^)]*\): (?:Merge conflict in )?(.+)/g)].map((m) => m[1].trim());
    await takeBack(folder, tip, env);
    throw new Error(conflict.length ? `It changes the same lines as your folder in ${conflict.slice(0, 3).join(", ")}, so it can't land. Nothing changed.` : `It couldn't land: ${out.trim().split("\n").slice(-2).join(" ")}. Nothing changed.`);
  }
  return { files: changes.length, onto, folder };
}
