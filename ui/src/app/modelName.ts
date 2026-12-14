/*
  What a model is called when its tool gives only an id ("glm-5.4", "deepseek/deepseek-v4.1-flash"):
  the id's words, spelled as their makers spell them. A name a tool gives in words is left as it is.
*/

/** Makers' own spelling, for a name built from an id. */
const SPELLED: Record<string, string> = { gpt: "GPT", deepseek: "DeepSeek", glm: "GLM", qwen: "Qwen", qwq: "QwQ", kimi: "Kimi", minimax: "MiniMax", mimo: "MiMo", llama: "Llama", gemini: "Gemini", gemma: "Gemma", claude: "Claude", grok: "Grok", mistral: "Mistral", codestral: "Codestral", devstral: "Devstral", ernie: "ERNIE", oss: "OSS", ai: "AI", vl: "VL", r1: "R1" };
/** Families whose makers join the name and its number with a hyphen: GPT-6.1. GLM reads with a space, GLM 5.4. */
const JOINED = new Set(["GPT"]);
/** A small whole number, as one part of a version written with hyphens ("opus-5-5"). A date ("20260514") is not one. */
const part = (w: string) => /^\d{1,2}$/.test(w);

/**
  A name for a model that a tool reports by its id alone ("deepseek/deepseek-v4.1-flash", as
  Hermes does): the part after the maker, its words spelled as their makers spell them
  ("DeepSeek V4.1 Flash", "GPT-6.1 Sol", "GLM 5.4"). Never a guess at a name it doesn't have.
*/
export function readable(id: string) {
  const tail = id.slice(id.lastIndexOf("/") + 1);
  // OpenAI writes its o-series small, hyphen and all: o3, o4-mini.
  if (/^o\d/.test(tail)) return tail;
  const words = tail.split(/[-_:\s]+/).filter(Boolean);
  const out: string[] = [];
  let lastPart = false;
  for (const w of words) {
    const low = w.toLowerCase();
    const said = SPELLED[low] ?? (/^v\d/.test(low) ? `V${w.slice(1)}` : /^\d+(\.\d+)?[bm]$/.test(low) ? w.toUpperCase() : /^\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1));
    // A version written with hyphens reads with a point: "opus-5-5" is Opus 5.5.
    if (lastPart && part(w)) out[out.length - 1] += `.${w}`;
    // GPT and its number go together, as OpenAI writes it: GPT-6.1.
    else if (JOINED.has(out.at(-1) ?? "") && /^\d/.test(w)) out[out.length - 1] += `-${w}`;
    else out.push(said);
    lastPart = part(w) && !lastPart;
  }
  return out.join(" ") || id;
}

/** A label that is really an id: "maker/model", or one word with no capital in it ("glm-5.4", "gpt-6.1-codex"). */
const isId = (label: string) => /^[\w.-]+\/[\w.:-]+$/.test(label) || /^[a-z0-9][a-z0-9._:-]*$/.test(label);

/** The name to show for what a tool calls a model: an id made readable, a name in words as given. */
export const shownName = (label: string) => (isId(label) ? readable(label) : label);
