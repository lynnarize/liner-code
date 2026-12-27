/*
  Claude Code or Codex pointed at a test model of Liner Code's own, on this computer: only for Check my tools (doctor.ts), which
  has the real tool ask for a write and a command to see that it still does as its access level says. Never for a model of the
  person's: those run through OpenCode (endpoint.ts), so that nothing of theirs shares a folder or a sign-in with either of these.
  The check gives each a config folder of its own as well (doctor.ts probeEnv).
*/
import { KEY_VAR, type Provider } from "./types.ts";

/** What Claude Code is told in its environment: the address, a key that isn't one, and one model for everything it would ask a model of its own. */
export function claudeAt(url: string, model: string, key: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { ANTHROPIC_API_KEY: _theirs, ...rest } = env;
  return {
    ...rest,
    ANTHROPIC_BASE_URL: url,
    ANTHROPIC_AUTH_TOKEN: key,
    ANTHROPIC_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    ANTHROPIC_SMALL_FAST_MODEL: model,
    CLAUDE_CODE_SUBAGENT_MODEL: model,
    // Telemetry and error reports go to Anthropic, which a check has no part of.
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    // Every tool in the list from the start (Liner Code's own too), not found through Claude Code's tool search.
    ENABLE_TOOL_SEARCH: "false",
  };
}

/** What Codex is told in its settings (-c): a provider of its own with no OpenAI sign-in, over plain HTTP rather than a websocket. */
export const codexAt = (url: string): Record<string, unknown> => ({
  model_provider: "liner_check",
  "model_providers.liner_check": { name: "Liner Code's test model", base_url: url, wire_api: "responses", requires_openai_auth: false, supports_websockets: false, env_key: KEY_VAR },
});

/** `base` (Claude Code or Codex) with every session on the test model. */
export function pointedAt(base: Provider, family: "claude" | "codex", at: { url: string; model: string; key: string }): Pick<Provider, "open"> {
  return {
    open: (o) =>
      family === "claude"
        ? // Its Auto needs a safety check that runs only with Anthropic.
          base.open({ ...o, model: at.model, env: claudeAt(at.url, at.model, at.key, o.env), subagents: undefined, noAuto: true })
        : base.open({ ...o, model: at.model, env: { ...o.env, [KEY_VAR]: at.key }, config: { ...o.config, ...codexAt(at.url) }, subagents: undefined }),
  };
}
