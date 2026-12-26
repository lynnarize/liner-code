/*
  What a model is called when all that is known of it is its id ("glm-5.4", "deepseek/deepseek-v4.1-flash",
  "accounts/fireworks/models/glm-5p3"): the id's words, spelled as their makers spell them. Only for what is shown: an id goes to the
  API as it is. Pure and with no imports, so the engine, the app and plain Node read ids the same way.
*/

/** Makers' own spelling, for a name built from an id. */
const SPELLED: Record<string, string> = { gpt: "GPT", deepseek: "DeepSeek", glm: "GLM", qwen: "Qwen", qwq: "QwQ", kimi: "Kimi", minimax: "MiniMax", mimo: "MiMo", llama: "Llama", gemini: "Gemini", gemma: "Gemma", claude: "Claude", grok: "Grok", mistral: "Mistral", codestral: "Codestral", devstral: "Devstral", ernie: "ERNIE", oss: "OSS", ai: "AI", vl: "VL", r1: "R1" };
/** Families whose makers join the name and its number with a hyphen: GPT-6.1. GLM reads with a space, GLM 5.4. */
const JOINED = new Set(["GPT"]);
/** A small whole number, as one part of a version written with hyphens ("opus-5-5"). A date ("20260514") is not one. */
const part = (w: string) => /^\d{1,2}$/.test(w);

/** An id some services give a model they host: the account it is under, whether it is a model or a router that picks one, and its own id. */
const hosted = (id: string) => {
  const m = /^accounts\/([^/]+)\/(model|router)s\/([^/#]+)$/.exec(id);
  return m ? { account: m[1], kind: m[2], tail: m[3] } : undefined;
};
/**
  The model's own id inside a hosted one, with its version written as everyone else writes it: such ids can't hold a point, so
  "accounts/fireworks/models/glm-5p3" is "glm-5.3". Any other id is left as it is. For reading a name or a maker from, never for asking.
*/
export const plainId = (id: string): string => hosted(id)?.tail.replace(/(?<!\d)(\d{1,2})p(\d{1,2})(?!\d)/g, "$1.$2") ?? id;
/** The account a hosted id is under ("fireworks"), or undefined for any other id. */
export const hostedBy = (id: string): string | undefined => hosted(id)?.account;

/**
  A name for a model that a tool reports by its id alone ("deepseek/deepseek-v4.1-flash", as
  Hermes does): the part after the maker, its words spelled as their makers spell them
  ("DeepSeek V4.1 Flash", "GPT-6.1 Sol", "GLM 5.4"). Never a guess at a name it doesn't have.
*/
export function readable(id: string) {
  const own = plainId(id);
  const tail = own.slice(own.lastIndexOf("/") + 1);
  // OpenAI writes its o-series small, hyphen and all: o3, o4-mini.
  if (/^o\d/.test(tail)) return tail;
  const words = tail.split(/[-_:\s]+/).filter(Boolean);
  const out: string[] = [];
  let lastPart = false;
  for (const w of words) {
    const low = w.toLowerCase();
    const said = SPELLED[low] ?? (/^v\d/.test(low) ? `V${w.slice(1)}` : /^a?\d+(\.\d+)?[bm]$/.test(low) ? w.toUpperCase() : /^\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1));
    // A version written with hyphens reads with a point: "opus-5-5" is Opus 5.5.
    if (lastPart && part(w)) out[out.length - 1] += `.${w}`;
    // GPT and its number go together, as OpenAI writes it: GPT-6.1.
    else if (JOINED.has(out.at(-1) ?? "") && /^\d/.test(w)) out[out.length - 1] += `-${w}`;
    else out.push(said);
    lastPart = part(w) && !lastPart;
  }
  return out.join(" ") || id;
}

/** The name of a hosted model ("GLM 5.3"), or undefined for an id of any other form, which whoever shows it reads its own way. */
export const hostedName = (id: string): string | undefined => (hosted(id) ? readable(id) : undefined);
/**
  A name for each of one endpoint's ids, in their order: a hosted one's as people know it, any other id as it is. No two are the same,
  since a row's name is all there is to tell two of them by: a later one of the same name says what sets it apart.
*/
export function hostedNames(ids: readonly string[]): string[] {
  const taken = new Set<string>();
  return ids.map((id) => {
    const h = hosted(id);
    if (!h) return id;
    const name = readable(id);
    const said = [name, ...(h.kind === "router" ? [`${name} (router)`] : []), `${name} (${h.account})`, `${name} (${h.account} ${h.kind})`].find((n) => !taken.has(n)) ?? id;
    taken.add(said);
    return said;
  });
}
