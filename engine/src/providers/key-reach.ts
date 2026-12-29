/*
  Whether a command reaches a key outside the project without spelling its name: by a pattern (`cat ~/.ss?/id_*`), by going there first
  (`cd ~ && cat .ssh/id_rsa`), or by sweeping a folder that keys are in (`grep -r x ~`). For Auto on Claude Code, whose own safety check
  decides on a command there and may say yes to one of these (claude.ts keyAtAuto). It only ever adds a question, so what it can't tell it
  leaves to that check: a variable, a script file, a program's own way of reading a folder.
*/
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { shellWords } from "../risk.ts";
import { autoReadWord, inFolder, keyPlace, leaves, secretFile } from "./acp.ts";

/** The commands of a line, one after another: split where the shell ends one, outside quotes. */
function parts(command: string): string[] {
  const out: string[] = [];
  let at = "";
  let quote = "";
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (c === "\\" && quote !== "'") {
      at += c + (command[++i] ?? "");
      continue;
    }
    if (quote) quote = c === quote ? "" : quote;
    else if (c === "'" || c === '"') quote = c;
    // Inside double quotes a substitution still runs, so its brackets and backticks end a part there too.
    if ((!quote && /[;&|()\n`]/.test(c)) || (quote === '"' && (c === "`" || (c === "(" && command[i - 1] === "$")))) {
      out.push(at);
      at = "";
    } else at += c;
  }
  return [...out, at].filter((p) => p.trim());
}

/**
  Programs that read all that is under a folder they are given. grep only where it is told to, and find where what it finds is read:
  by a command of its own, or by one the line hands it to (`fed`: xargs, a loop that reads, a substitution).
*/
function sweeps(words: string[], fed: boolean) {
  const [program = "", ...rest] = words;
  const flag = (r: RegExp) => rest.some((w) => r.test(w));
  if (/^[ef]?grep$/.test(program)) return flag(/^-[a-zA-Z]*[rR]|^--(?:dereference-)?recursive$|^--directories=recurse$/);
  if (program === "find") return fed || flag(/^-(?:exec|execdir|ok|okdir)$/);
  if (/^(?:cp|scp)$/.test(program)) return flag(/^-[a-zA-Z]*[rRa]|^--(?:recursive|archive)$/);
  return /^(?:rg|ag|ack|tar|zip|rsync|ditto)$/.test(program);
}

const isFolder = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

export function reachesKeys(command: string, cwd: string, project: string): boolean {
  const home = homedir();
  const placed = (word: string) => word.replace(/^(?:~|\$HOME|\$\{HOME\})(?=$|\/)/, home).replace(/^\$(?:PWD|\{PWD\})(?=$|\/)/, at);
  let at = cwd;
  const fed = /\bxargs\b|\bread\b|\bparallel\b|\$\(|`/.test(command);
  for (const part of parts(command)) {
    const raw = shellWords(part).filter((w) => !/^(?:do|then|else|if|while|until|!|\{|time|command|builtin|exec|nohup|sudo|env)$/.test(w) && !/^\w+=/.test(w));
    const words = raw.map((w) => w.replace(/["']/g, ""));
    const program = words[0]?.split("/").pop() ?? "";
    if (/^(?:cd|pushd)$/.test(program)) {
      const to = words.slice(1).find((w) => !/^-/.test(w)) ?? "~";
      // `cd -` and a folder in a variable can't be told: the last one known stands.
      if (!/\$/.test(placed(to)) && words[1] !== "-") at = resolve(at, placed(to));
      continue;
    }
    // A line handed to a shell to run is read as the line it is.
    if (/^(?:ba|z|da|k)?sh$|^eval$/.test(program) && words.slice(1).some((w) => /[\s/~]/.test(w) && reachesKeys(w, at, project))) return true;
    const swept = sweeps([program, ...words.slice(1)], fed);
    // What a copy is made into isn't read.
    const last = /^(?:cp|scp|rsync|ditto)$/.test(program) ? words.length - 1 : words.length;
    for (let i = 1; i < last; i++) {
      const word = placed(words[i]);
      if (!word || /^-|[$\s]/.test(word)) continue;
      const path = resolve(at, word);
      // Only what the shell opens up is a pattern: in quotes it is a search's text, or a script's.
      if (/[*?[{]/.test(raw[i].replace(/'[^']*'|"[^"]*"/g, ""))) {
        if (leaves(path, project) && inFolder(home, resolve(path.replace(/[^/\\]*[*?[{].*$/, ""))) && !autoReadWord(path, project, process.platform, true)) return true;
        continue;
      }
      if (inFolder(project, path)) continue;
      if (at !== cwd && !/^[/~]/.test(words[i]) && (keyPlace(path) || secretFile(path)) && leaves(path, project)) return true;
      if (swept && isFolder(path) && !autoReadWord(path, project, process.platform, true)) return true;
    }
    // A search with no folder named reads the one it stands in.
    if (swept && !inFolder(project, at) && !autoReadWord(at, project, process.platform, true)) return true;
  }
  return false;
}
