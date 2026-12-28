/*
  How the Mac knows that an address leads to this very door, and not to something else that answers there: it asks with a word only it and
  the door can make, and hears one back. The key for it is new in each run of the engine there and goes to the Mac through its own tunnel
  alone. To anybody else the same address is a page that isn't there, as every other one is.
*/
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { PHONE_PATH } from "../../../contracts/src/index.ts";

const HERE = `${PHONE_PATH}/here/`;
const word = (key: string, what: "ask" | "answer", nonce: string) => createHmac("sha256", key).update(`${what} ${nonce}`).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const newLook = () => randomBytes(24).toString("base64url");
/** What the Mac asks, and what only the door answers to it. */
export function askLook(key: string): { path: string; answer: string } {
  const nonce = randomBytes(16).toString("base64url");
  return { path: `${HERE}${nonce}.${word(key, "ask", nonce)}`, answer: word(key, "answer", nonce) };
}
/** The door's answer to a path, or nothing where the key wasn't there to ask with. */
export function answerLook(key: string, path: string): string | undefined {
  const m = path.startsWith(HERE) ? /^([\w-]{16,64})\.([\w-]{43})$/.exec(path.slice(HERE.length)) : null;
  return m && same(m[2], word(key, "ask", m[1])) ? word(key, "answer", m[1]) : undefined;
}
