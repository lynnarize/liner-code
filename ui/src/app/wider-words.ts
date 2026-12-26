/*
  What a new version of an add-on asks to touch that the one before didn't, as the engine lists it (PanelAsk.wider: addons.ts
  widerAccess and what comes before it), in the window's language. Apart from React and with no alias imports, so plain Node can test it.
*/
import { inShapes } from "./shapes.ts";

export const widerWords = inShapes([
  [/^Run its own program on this Mac$/, () => "Run its own program on this Mac"],
  [/^Run its own program on this Mac, with no sandbox$/, () => "Run its own program on this Mac, with no sandbox"],
  [/^Run its own program on this computer, with no sandbox$/, () => "Run its own program on this computer, with no sandbox"],
  [/^Give your agents (.+)$/s, (tools) => `Give your agents ${tools}`],
  [/^Read the project's files$/, () => "Read the project's files"],
  [/^Read every session's titles and changes$/, () => "Read every session's titles and changes"],
  [/^Read the session it's beside$/, () => "Read the session it's beside"],
  [/^Put text in the message box$/, () => "Put text in the message box"],
  [/^Keep more in its storage: up to (.+), not (.+)$/, (now, was) => `Keep more in its storage: up to ${now}, not ${was}`],
  [/^Keep its own storage, up to (.+)$/, (size) => `Keep its own storage, up to ${size}`],
  [/^Ask a model you pick, billed to its account$/, () => "Ask a model you pick, billed to its account"],
  [/^Reach (.+) instead of (.+)$/, (host, was) => `Reach ${host} instead of ${was}`],
  [/^Reach (.+) over the internet$/, (host) => `Reach ${host} over the internet`],
]);
