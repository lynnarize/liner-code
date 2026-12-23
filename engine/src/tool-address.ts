/*
  Where a tool sends its requests when that is an address of the person's own: ANTHROPIC_BASE_URL for Claude Code, a model provider
  in Codex's config.toml, a provider in opencode.json, the custom model in Hermes's config.yaml. Asked only to tell whether a
  model answers from this computer, so that nothing of it waits while there is no internet (offline.ts). The files are read and
  never written, nothing of them leaves here, and what can't be read says nothing: the person can still send it anyway.
*/
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { onThisComputer } from "./offline.ts";
import { opencodeFiles, jsonc, yamlScalars } from "./providers/acp.ts";
import { codexConfigKey } from "./providers/codex-server.ts";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const read = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};
const json = (path: string) => {
  try {
    return obj(JSON.parse(read(path)));
  } catch {
    return {};
  }
};

/** Claude Code's: its settings' `env` stands over the shell's, the project's own over yours. */
function claudeAddress(env: NodeJS.ProcessEnv, cwd: string) {
  const home = env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), ".claude");
  const files = [join(cwd, ".claude", "settings.local.json"), join(cwd, ".claude", "settings.json"), join(home, "settings.json")];
  for (const f of files) {
    const url = str(obj(json(f).env).ANTHROPIC_BASE_URL);
    if (url) return url;
  }
  return str(env.ANTHROPIC_BASE_URL);
}

/** The local servers a tool knows by name, with no address written for them. */
const LOCAL_NAMES = new Set(["ollama", "ollama-chat", "lmstudio"]);
const LOCAL = "http://localhost";

/** Codex's: the provider config.toml picks, by its own table; with none picked, the address its OpenAI one was given. */
function codexAddress(env: NodeJS.ProcessEnv) {
  const name = codexConfigKey(env, "model_provider");
  if (!name || name === "openai") return codexConfigKey(env, "openai_base_url") ?? str(env.OPENAI_BASE_URL);
  const text = read(join(env.CODEX_HOME || join(homedir(), ".codex"), "config.toml"));
  const at = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Its table to the next one, however its name is quoted.
  const table = new RegExp(`^[ \\t]*\\[model_providers\\.(?:"${at}"|'${at}'|${at})\\][^\\n]*\\n([\\s\\S]*?)(?=^[ \\t]*\\[|$(?![\\s\\S]))`, "m").exec(text)?.[1] ?? "";
  const m = /^\s*base_url\s*=\s*(?:"([^"]*)"|'([^']*)')/m.exec(table);
  return str(m?.[1] ?? m?.[2]) ?? (LOCAL_NAMES.has(name) ? LOCAL : undefined);
}

/** OpenCode's: the address of the provider a model is of ("ollama/qwen3"), the last file that names it standing. */
function opencodeAddress(env: NodeJS.ProcessEnv, cwd: string) {
  const files = opencodeFiles(cwd, env);
  try {
    if (env.OPENCODE_CONFIG_CONTENT) files.push(obj(jsonc(env.OPENCODE_CONFIG_CONTENT)));
  } catch {
    // Not a settings file: it says nothing.
  }
  const own = files.map((f) => str(f.model)).findLast(Boolean);
  return (model: string) => {
    const name = (model.includes("/") ? model : own)?.split("/")[0];
    if (!name) return undefined;
    const url = files.map((f) => str(obj(obj(obj(f.provider)[name]).options).baseURL)).findLast(Boolean);
    return url ?? (LOCAL_NAMES.has(name) ? LOCAL : undefined);
  };
}

/** Hermes's: the address of the model its config.yaml sets, for that model only; another one may be anywhere. */
function hermesAddress(env: NodeJS.ProcessEnv) {
  const c = yamlScalars(read(join(env.HERMES_HOME || join(env.HOME || homedir(), ".hermes"), "config.yaml")));
  const own = c.get("model.default") ?? c.get("model.model") ?? c.get("model.name");
  return (model: string) => (model === "default" || model === own || (own && model.endsWith(`:${own}`)) ? str(c.get("model.base_url")) : undefined);
}

/** The address of the person's own a tool sends each model's requests to, as far as its settings say. The files are read once, as this is asked. */
export function toolAddress(family: string, env: NodeJS.ProcessEnv, cwd: string): (model: string) => string | undefined {
  const all = (url: string | undefined) => () => url;
  if (family === "claude") return all(claudeAddress(env, cwd));
  if (family === "codex") return all(codexAddress(env));
  if (family === "opencode") return opencodeAddress(env, cwd);
  if (family === "hermes") return hermesAddress(env);
  return all(undefined);
}

/** Whether a tool's own settings send a model's requests to this computer. */
export function toolHere(family: string, env: NodeJS.ProcessEnv, cwd: string): (model: string) => boolean {
  const of = toolAddress(family, env, cwd);
  return (model) => onThisComputer(of(model));
}
