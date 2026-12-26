/*
  What a model is called when its tool gives only an id ("glm-5.4", "deepseek/deepseek-v4.1-flash"):
  the id's words, spelled as their makers spell them. A name a tool gives in words is left as it is.
  The reading of an id is the contracts' (model-names.ts), which the engine names an endpoint's models by too.
*/
import { hostedName, readable } from "../../../contracts/src/model-names.ts";
export { readable };

/** A label that is really an id: "maker/model", or one word with no capital in it ("glm-5.4", "gpt-6.1-codex"). */
const isId = (label: string) => /^[\w.-]+\/[\w.:-]+$/.test(label) || /^[a-z0-9][a-z0-9._:-]*$/.test(label);

/** The name to show for what a tool calls a model: an id made readable, a name in words as given. */
export const shownName = (label: string) => hostedName(label) ?? (isId(label) ? readable(label) : label);
