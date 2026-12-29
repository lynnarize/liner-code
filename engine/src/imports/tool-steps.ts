/*
  What a tool call did, in words, for the tools that name theirs plainly (OpenCode, Hermes): by what it was given, since the names
  change between versions (bash and shell, read and read_file).
*/
import { relative } from "node:path";
import type { ToolKind } from "../../../contracts/src/index.ts";
import { outside } from "../exec.ts";
import { parse, ran, type Json } from "./shared.ts";

export function stepOf(name: string, given: unknown, cwd: string): { title: string; kind: ToolKind } {
  const input = (typeof given === "string" ? parse(given) : (given as Json | null)) ?? {};
  const str = (...keys: string[]) => keys.map((k) => input[k]).find((v): v is string => typeof v === "string" && v !== "") ?? "";
  const path = str("path", "filePath", "file_path");
  const rel = path && cwd && path.startsWith("/") ? relative(cwd, path) : "";
  const file = rel && !outside(rel) ? rel : path;
  const plain = name.toLowerCase();
  if (/^(bash|shell|terminal|exec)/.test(plain) && str("command")) return { title: ran(str("command")), kind: "exec" };
  if (/^read/.test(plain) && file) return { title: `Read ${file}`, kind: "read" };
  if (/^(edit|patch|multiedit|apply_patch)/.test(plain)) return { title: file ? `Edit ${file}` : "Edit files", kind: "edit" };
  if (/^write/.test(plain) && file) return { title: `Write ${file}`, kind: "write" };
  if (/^(grep|glob|search_files|codesearch)/.test(plain)) return { title: `Search for ${str("pattern", "query")}`, kind: "search" };
  if (/^(webfetch|websearch|web_)/.test(plain) && str("url", "query")) return { title: `${str("url") ? "Fetch" : "Search the web for"} ${str("url", "query")}`, kind: "web" };
  if (/^(task|delegate_task|subagent)/.test(plain)) return { title: `Subagent: ${str("description", "goal") || "work of its own"}`, kind: "task" };
  return { title: name, kind: "other" };
}
