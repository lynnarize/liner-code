/*
  A move between two engines in one test process, step by step as the Mac's servers.ts drives it, with what goes beside the bundle
  (engine/src/move-along.ts). Each step can be taken again, or left out as by a crash, and either engine started anew in between.
*/
import assert from "node:assert/strict";
import type { MoveBundle, MovePlan, MoveTook } from "../../contracts/src/index.ts";
import type { Bots } from "../src/bots.ts";
import { type AlongSide, handOver, settleAlong } from "../src/move-along.ts";

/** An engine of a test's, whichever rig made it. */
export type Side = { call<T>(method: string, params?: unknown): Promise<T>; bots: Bots };
const never = () => false;
/** The calls of the hand-over as the other engine is asked them. */
export const along = (r: Side): Required<AlongSide> => ({ takes: (p) => r.call("move.takes", p), carry: (p) => r.call("move.carry", p), take: (p) => r.call("move.take", p) });
const nameOf = (r: Side) => (r.bots.server ? { id: "srv_1", name: r.bots.server.name } : { id: "mac", name: "this Mac" });
let moves = 0;

/** The plan of a move as the person's window gets it, and what goes beside the bundle. */
export async function planned(a: Side, b: Side, botId: string) {
  const plan = await a.call<MovePlan>("move.plan", { botId });
  return settleAlong(plan, along(b), { from: nameOf(a).name, to: nameOf(b).name, lost: never });
}

/** A move with its bots frozen where they were. */
export async function begin(a: Side, b: Side, botId: string) {
  const id = `mv_${++moves}`;
  const { plan, along: give } = await planned(a, b, botId);
  assert.ok(plan.can, plan.why);
  const bundle = await a.call<MoveBundle>("move.out", { moveId: id, botIds: plan.botIds, to: nameOf(b) });
  let took: MoveTook | undefined;
  const m = {
    id,
    plan,
    give,
    bundle,
    adopt: () => b.call("move.adopt", { moveId: id, bundle: structuredClone(bundle), projects: {}, from: nameOf(a) }),
    /** What goes beside the bundle, handed over; `no` when the other side refused it. */
    async hand() {
      if (!give) return {};
      const h = await handOver(id, give, along(a), along(b), never);
      took = h.took ?? took;
      return h;
    },
    gone: () => a.call("move.gone", { moveId: id, ...(took ? { took, ...(b.bots.server ? { hold: true } : {}) } : {}) }),
    async live() {
      await b.call("move.live", { moveId: id });
      if (b.bots.server) a.bots.move.handed({ moveId: id });
    },
    /** From the hand-over to the end. */
    async rest() {
      const h = await m.hand();
      assert.equal(h.no, undefined);
      await m.gone();
      await m.live();
    },
  };
  return m;
}
/** One whole move. */
export async function move(a: Side, b: Side, botId: string) {
  const m = await begin(a, b, botId);
  await m.adopt();
  await m.rest();
  return m;
}
