/*
  Updates, as you meet them: one list for Liner Code and the agent tools, which the button beside your circle opens (UpdateButton.tsx)
  and which your menu holds while the lists are hidden (Rail.tsx). A row each: what it goes from and to, or how it goes, and its one
  button; under them all of them at once, and what is true of the sessions that work. What each says is worked out in update-notices.ts.
  Settings › About and Maintenance have the rest.
*/
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { BuiltinProvider, Updates } from "@contracts";
import { updateModes } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { BendMark } from "./Bend";
import { bridge, isNative } from "./bridge";
import { rpc, useEngine } from "./engine";
import { I, ModelMark, StateMark } from "./icons";
import { markOf } from "./model";
import { openNotes } from "./NotesCard";
import { PopTitle } from "./ui";
import { atWork, footLine, putAway, runAfter, startOrder, updateFace, updateRows, wideButton, type RowAct, type UpdateFace, type UpdateId, type UpdateRow } from "./update-notices";
import "./updates.css";

export { appHasNews, sizeOf } from "./update-notices";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export const updates = {
  restart: () => bridge.installUpdate().catch(fail),
  download: () => void rpc("updates.download", {}).catch(fail),
  tool: (id?: BuiltinProvider) => void rpc("updates.tool", { id }).catch(fail),
  check: () => rpc("updates.check", {}).catch(fail),
  dismiss: (key: UpdateId) => void rpc("updates.dismiss", { key }).catch(() => {}),
};
const start = (id: UpdateId) => (id === "app" ? updates.download() : updates.tool(id));

/** Settings, where the whole story is: the app's in About, a tool's among the tools' versions in Maintenance. */
const details = (of: "app" | "tools") => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: of === "app" ? "updates" : "tool-updates" }));

/** The run that goes now (update-notices.ts runAfter), worked out once for each state the engine sends, so the button, your circle and the list all count from the same. */
let run: UpdateId[] = [];
let of: Updates | null = null;
const runNow = (u: Updates, rows: readonly UpdateRow[]) => {
  if (u !== of) (of = u), (run = runAfter(run, rows));
  return run;
};

/** What there is to say about updates now. `kept`: the open list's own memory of what it showed, for the ones that went in meanwhile. */
export function useUpdates(kept?: Set<UpdateId>): { rows: UpdateRow[]; run: readonly UpdateId[]; face: UpdateFace | null } {
  const u = useEngine((s) => s.updates);
  const app = useEngine((s) => updateModes(s.settings).app);
  const tools = useEngine((s) => updateModes(s.settings).tools);
  const native = isNative();
  let rows = updateRows(u, { app, tools }, { native });
  const run = runNow(u, rows);
  const face = updateFace(rows, run);
  if (kept) {
    for (const id of [...run, ...rows.map((r) => r.id)]) kept.add(id);
    rows = updateRows(u, { app, tools }, { native, kept });
  }
  return { rows, run, face };
}

const SAYS: Record<RowAct, string> = { update: "Update", again: "Try again", restart: "Restart", page: "Release page", details: "Details" };

/** The list itself: in the button's pop-up, or beside your menu (`menu`), where each button is one of the menu's rows for the arrow keys. */
export function UpdateList({ close, menu }: { close: () => void; menu?: boolean }) {
  const kept = useRef(new Set<UpdateId>());
  const { rows, run } = useUpdates(kept.current);
  const latest = useEngine((s) => s.updates.app.latest);
  const url = useEngine((s) => s.updates.app.url);
  const carryOn = useEngine((s) => s.settings.continueAfterRestart !== false);
  const working = useEngine((s) => atWork(s.threads) + atWork(s.sides) + atWork(s.chats));
  const box = useRef<HTMLDivElement>(null);
  // A button goes as it is pressed (its row says how far it is instead), and would leave the keyboard nowhere: it goes on at the wide one.
  const inside = useRef(false);
  useLayoutEffect(() => {
    if (inside.current && (document.activeElement === document.body || !document.activeElement)) box.current?.querySelector<HTMLElement>(".lc-up-wide, button")?.focus({ preventScroll: true });
  });
  const role = menu ? "menuitem" : undefined;
  const wide = wideButton(rows, run);
  const line = footLine(rows, { working, carryOn });
  const away = putAway(rows);
  const act: Record<RowAct, (r: UpdateRow) => void> = {
    update: (r) => start(r.id),
    again: (r) => start(r.id),
    restart: () => void updates.restart(),
    page: () => (close(), url && bridge.openExternal(url)),
    details: () => (close(), details("app")),
  };
  const press = () => (wide?.act === "restart" ? void updates.restart() : wide?.act === "all" ? startOrder(rows).forEach(start) : undefined);
  // What a tool's update runs and prints is with the tools' versions; while one goes or is in, that is a press away.
  const tools = rows.some((r) => r.id !== "app" && r.act === undefined);
  return (
    <div ref={box} className="lc-up" role="none" onFocus={() => (inside.current = true)} onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && (inside.current = false)}>
      <PopTitle
        end={
          rows.some((r) => r.id === "app") && (
            <button type="button" role={role} className="lc-up-link l-focus" onClick={() => (close(), openNotes(latest))}>
              What's new
            </button>
          )
        }
      >
        Updates
      </PopTitle>
      {rows.map((r) => (
        <div key={r.id} className="lc-up-row" role="none" data-is={r.state}>
          <span className="lc-up-mark" aria-hidden>
            {r.id === "app" ? <BendMark size={20} /> : <ModelMark kind={markOf(`${r.id}:`)} size={18} />}
          </span>
          <span className="lc-up-t">
            <b>{r.name}</b>
            <small title={r.tip}>{r.say}</small>
          </span>
          {r.act && wide?.for !== r.id && (
            <button type="button" role={role} className="lc-btn lc-up-act" aria-label={`${SAYS[r.act]}: ${r.name}`} onClick={() => act[r.act!](r)}>
              {SAYS[r.act]}
            </button>
          )}
          {r.state === "going" && <StateMark state="working" size={16} className="lc-up-end" />}
          {r.state === "done" && <I.check size={16} className="lc-up-end lc-up-in" />}
          {r.note && (
            <p className="lc-up-note" title={r.note}>
              {r.note}
            </p>
          )}
        </div>
      ))}
      {(wide || line || away || tools) && (
        <div className="lc-up-foot" role="none">
          {wide && (
            <button type="button" role={role} className="lc-btn lc-up-wide" data-kind="primary" data-size="lg" data-autofocus={wide.act === "all" || undefined} aria-disabled={wide.act === "still" || undefined} onClick={press}>
              {wide.word}
            </button>
          )}
          {line && <p>{line}</p>}
          {(away || tools) && (
            <div className="lc-up-quiet" role="none">
              {away && (
                <button type="button" role={role} className="lc-up-link l-focus" title="Until a newer version" onClick={() => (close(), away.ids.forEach(updates.dismiss))}>
                  {away.word}
                </button>
              )}
              {tools && (
                <button type="button" role={role} className="lc-up-link l-focus" title="The agent tools’ versions" onClick={() => (close(), details("tools"))}>
                  Details
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <p className="l-sr-only" role="status">
        {rows.map((r) => `${r.name}: ${r.state === "going" ? "Updating" : r.say}`).join(". ")}
      </p>
    </div>
  );
}

/** The sign before the button's word, here and in your menu. One that didn't go in is said beside Restart too. */
export const updateIcon = (face: UpdateFace, size = 16): ReactNode =>
  face.kind === "going" ? <StateMark state="working" size={size} /> : face.kind === "waits" ? <I.clock size={size} /> : face.kind === "ready" && !face.bad ? <I.refresh size={size} /> : face.bad ? <I.alert size={size} className="lc-up-bad" /> : face.kind === "done" ? <I.check size={size} className="lc-up-in" /> : <I.down size={size} />;
