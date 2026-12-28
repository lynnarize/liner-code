/*
  What the page asks of the door (contracts/src/phone.ts), and what each answer means. Three things can answer in the door's place, and
  each says another thing to the person: the phone itself, with no internet; what stands before a computer at Instabox, while that one
  sleeps or wakes, whose answers are no JSON of ours; and the door, which knows this phone or doesn't.
  No React and no words here, so plain Node can test it (engine/test/phone-page-store.test.ts).
*/

/**
  `ok`: the door's answer. `stranger`: it doesn't know this phone. `refused`: it turned this down before it did anything, with why when it
  says so; `soon`: for now only, as too much was asked of it at once (`often`) or it is about to start again (`starts`). `asleep`: something else answered for a computer that doesn't, before it was given anything. `barred`: that
  something doesn't let this phone through any more, as its way in was made anew. `gone`: no answer at all, so what was asked may have been
  done.
*/
export type Said<T> = { is: "ok"; body: T } | { is: "stranger" } | { is: "refused"; why?: string; /** The door's own word for it. */ code?: string; soon?: "often" | "starts" } | { is: "asleep" } | { is: "barred" } | { is: "gone" };
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** What an answer means, by its number and whether it is JSON. A gateway that gave up waiting (502, 504) may have passed it on first. */
export function meaning(status: number, json: boolean, why?: string, code?: string): Exclude<Said<never>, { is: "ok" }> | undefined {
  if (json) {
    if (status >= 200 && status < 300) return undefined;
    if (status === 401) return { is: "stranger" };
    return { is: "refused", ...(why ? { why } : {}), ...(code ? { code } : {}), ...(status === 429 ? { soon: "often" as const } : status === 503 ? { soon: "starts" as const } : {}) };
  }
  if (status === 401 || status === 403) return { is: "barred" };
  return status === 502 || status === 504 ? { is: "gone" } : { is: "asleep" };
}

/** One question to the door. It gives up after `ms`, as a line that went says nothing for minutes. */
export async function ask<T>(get: Fetch, path: string, o: { body?: unknown; ms: number; signal?: AbortSignal }): Promise<Said<T>> {
  const over = new AbortController();
  const t = setTimeout(() => over.abort(), o.ms);
  const stop = () => over.abort();
  o.signal?.addEventListener("abort", stop, { once: true });
  if (o.signal?.aborted) stop();
  try {
    // A page of somebody's sign-in in the door's place isn't followed: it is no answer of ours, and says this phone isn't let through.
    const r = await get(path, { method: o.body === undefined ? "GET" : "POST", ...(o.body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(o.body) }), cache: "no-store", credentials: "same-origin", redirect: "manual", signal: over.signal });
    if (r.type === "opaqueredirect") return { is: "barred" };
    const json = /\bjson\b/i.test(r.headers.get("content-type") ?? "");
    const body = json ? ((await r.json()) as unknown) : undefined;
    const { message, why } = (body && typeof body === "object" ? body : {}) as { message?: unknown; why?: unknown };
    return meaning(r.status, json, typeof message === "string" ? message : undefined, typeof why === "string" ? why : undefined) ?? { is: "ok", body: body as T };
  } catch {
    return { is: "gone" };
  } finally {
    clearTimeout(t);
    o.signal?.removeEventListener("abort", stop);
  }
}

/** How long the stream may say nothing: the door sends an empty line now and then, so more than this is a line that went. */
export const QUIET_STREAM_MS = 45_000;

/**
  Reads the door's stream, a line of JSON for each thing that happened, until it ends. `open` is called with its first bytes. It gives back
  what the door meant when it didn't open one, and undefined when it did and it is over.
*/
export async function listen(get: Fetch, path: string, o: { signal: AbortSignal; open: () => void; line: (x: unknown) => void; quiet?: number }): Promise<Exclude<Said<never>, { is: "ok" }> | undefined> {
  const over = new AbortController();
  const stop = () => over.abort();
  o.signal.addEventListener("abort", stop, { once: true });
  if (o.signal.aborted) stop();
  let t: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(t);
    t = setTimeout(stop, o.quiet ?? QUIET_STREAM_MS);
  };
  let opened = false;
  try {
    heard();
    const r = await get(path, { cache: "no-store", credentials: "same-origin", redirect: "manual", signal: over.signal });
    if (r.type === "opaqueredirect") return { is: "barred" };
    const json = /json/i.test(r.headers.get("content-type") ?? "");
    const no = meaning(r.status, json);
    if (no || !r.body) {
      void r.body?.cancel().catch(() => {});
      return no ?? { is: "gone" };
    }
    const reader = r.body.getReader();
    const text = new TextDecoder();
    let held = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      heard();
      if (!opened) ((opened = true), o.open());
      held += text.decode(value, { stream: true });
      const lines = held.split("\n");
      held = lines.pop()!;
      for (const l of lines) {
        if (!l.trim()) continue;
        let x: unknown;
        try {
          x = JSON.parse(l);
        } catch {
          // Half a line of a door that stopped in the middle: what was missed is asked for as it opens again.
          stop();
          return undefined;
        }
        o.line(x);
      }
    }
    return undefined;
  } catch {
    return opened ? undefined : { is: "gone" };
  } finally {
    clearTimeout(t);
    o.signal.removeEventListener("abort", stop);
    stop();
  }
}
