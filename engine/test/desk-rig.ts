/*
  What the tests of the bots' computers share: the bots' rig (apps-rig.ts), with a computer that is only written down. Its page is one a test
  sets, and all that was done to it is kept in order. `clock` moves the time the sleeping and handing back go by.
*/
import type { Bot, DeskAskItem, DeskUseItem, Item } from "../../contracts/src/index.ts";
import type { Desks } from "../src/desk/service.ts";
import { rig } from "./apps-rig.ts";

export type Page = { url: string; title: string; text: string; controls: string[]; fields?: Record<number, { password?: true; list?: string[]; field?: true }>; shows?: true; onPassword?: true };
export const SHOP: Page = { url: "https://shop.example/", title: "Shop", text: "Tea is 4", controls: ['[1] email field "Email"', '[2] password field "Password"', '[3] button "Sign in"'], fields: { 1: { field: true }, 2: { field: true, password: true }, 3: {} } };

export class FakeComputer {
  did: string[] = [];
  page: Page = { ...SHOP, url: "about:blank" };
  pages: Record<string, Page> = { [SHOP.url]: SHOP };
  /** What the person's hand put in front: known only once Chrome is asked (look). */
  inFront?: Page;
  /** Its end takes until this is over. */
  slow?: Promise<void>;
  fails = false;
  plain = false;
  awake = false;
  ended?: () => void;
  changed?: () => void;
  onLine?: (b: Buffer) => void;
  chrome?: ReturnType<FakeComputer["makes"]>;
  readonly kind: "desktop" | "browser";
  readonly slot: number;
  constructor(kind: "desktop" | "browser", slot = 0) {
    this.kind = kind;
    this.slot = slot;
  }
  private makes() {
    const say = (s: string) => void this.did.push(s);
    const me = this;
    return {
      asked: [] as string[],
      step: undefined as ((s: { did: string; what: string }) => void) | undefined,
      filmed: undefined as ((b: Buffer) => void) | undefined,
      get tab() {
        return { id: "t1", url: me.page.url, title: me.page.title };
      },
      get tabs() {
        return [this.tab];
      },
      look: async () => void (me.inFront && ((me.page = me.inFront), (me.inFront = undefined))),
      settles: async () => {},
      open: async (url: string) => (say(`open ${url}`), (me.page = me.pages[url] ?? { url, title: "", text: "", controls: [] }), me.changed?.()),
      back: async () => say("back"),
      bring: async (id: string) => say(`bring ${id}`),
      read: async () => ({ url: me.page.url, title: me.page.title, at: "all of it is on the screen", text: me.page.text, controls: me.page.controls, more: false }),
      shows: async () => Boolean(me.page.shows),
      onPassword: async () => Boolean(me.page.onPassword),
      place: async (n: number) => (me.page.fields?.[n] ? { x: n * 10, y: 5, ...me.page.fields[n], ...(me.page.fields[n].list ? { list: true } : {}) } : null),
      pick: async () => null,
      mark: async () => say("mark"),
      signIn: async (which: string) => (say(`field ${which}`), true),
      mouse: async (t: string, x: number, y: number) => say(`${t} ${x},${y}`),
      click: async (x: number, y: number) => say(`click ${x},${y}`),
      wheel: async () => say("wheel"),
      type: async (t: string) => say(`type ${t}`),
      key: async (k: { key: string; down: boolean }) => say(`${k.down ? "down" : "up"} ${k.key}`),
      press: async (p: { key: { key: string } }) => say(`press ${p.key.key}`),
      picture: async () => Buffer.from("jpeg"),
      film(take?: (b: Buffer) => void) {
        this.filmed = take;
      },
      watch: async (on: boolean) => say(`watch ${on}`),
    };
  }
  async start() {
    if (this.fails) throw new Error("The browser opened no page.");
    this.awake = true;
    if (this.kind === "browser") this.chrome = this.makes();
  }
  async stop() {
    this.awake = false;
    this.did.push("stop");
    await this.slow;
  }
  async browser() {
    return (this.chrome ??= this.makes());
  }
  get open() {
    return this.plain ? undefined : this.chrome;
  }
  async undrive(url?: string) {
    this.plain = true;
    this.did.push(`plain ${url}`);
  }
  async drive() {
    this.plain = false;
    this.did.push("driven");
  }
  async app(name: string) {
    this.did.push(`app ${name}`);
  }
  picture = async () => Buffer.from("png");
  hands = { click: async (x: number, y: number) => void this.did.push(`hand click ${x},${y}`), type: async (t: string) => void this.did.push(`hand type ${t}`), press: async () => {}, wheel: async () => {} };
}

type Seams = { o: { make?: unknown; here?: unknown; now?: unknown; memory?: () => number }; now: () => number; look(): void };

export async function deskRig(kind: "desktop" | "browser" | undefined, o: Parameters<typeof rig>[0] = {}) {
  const r = await rig(o);
  const made: FakeComputer[] = [];
  const clock = { at: Date.now() };
  const here = { kind, memory: 8e9 } as { kind?: "desktop" | "browser"; why?: "set-up"; memory: number; fails?: boolean };
  const wire = () => {
    const desks = r.bots.desks;
    const s = desks as unknown as Seams;
    s.o.make = (_id: string, slot: number) => (made.push(Object.assign(new FakeComputer(here.kind!, slot), { fails: Boolean(here.fails) })), made.at(-1));
    s.o.here = () => (here.kind ? { kind: here.kind } : { why: here.why ?? "set-up" });
    s.o.memory = () => here.memory;
    s.now = () => clock.at;
    return desks;
  };
  let desks: Desks = wire();
  return {
    ...r,
    r,
    made,
    clock,
    here,
    get desks() {
      return desks;
    },
    /** What time does by itself every half minute. */
    look: () => (desks as unknown as Seams).look(),
    async again() {
      await r.again();
      desks = wire();
    },
    last: () => made.at(-1)!,
    cards: (b: Bot) => r.items(b).filter((x): x is Item & DeskAskItem => x.kind === "deskask"),
    uses: (b: Bot) => r.items(b).filter((x): x is Item & DeskUseItem => x.kind === "deskuse"),
    /** The person opens the view and takes control. */
    async takes(b: Bot) {
      const v = await desks.watch({ botId: b.id });
      await desks.take({ botId: b.id, view: v.view });
      return v.view;
    },
  };
}
