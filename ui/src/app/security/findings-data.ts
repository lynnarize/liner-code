/*
  Liner Security: where the Problems page gets its problems and how it acts on one (not a problem, reopen, fix, ask about
  it), and which of its four tabs one is in. From the engine (security.findings.list and friends), asked again whenever
  findings change. In the dev build with ?ls-mock in the URL they come instead from board B's sample, in memory
  (findings-mock.ts, loaded on demand), and the actions change that copy, so the page can be built and checked before the
  Demo's data exists. Production never mocks.
*/
import { useEffect, useSyncExternalStore } from "react";
import type { DismissReason, SecurityFinding, Thread } from "@contracts";
import { rpc } from "../engine";
import { tabFilter, type ProblemsTab } from "./picks";
import { goSecurity, setFindingsFilter, useSecurity } from "./store";

/** Dev only: ?ls-mock in the URL. */
export const MOCK = import.meta.env.DEV && typeof location !== "undefined" && new URLSearchParams(location.search).has("ls-mock");

let mock: SecurityFinding[] | null = null;
let mockLoading = false;
const mockListeners = new Set<() => void>();
const mockSet = (next: SecurityFinding[]) => ((mock = next), mockListeners.forEach((l) => l()));
function mockLoad(projectId: string) {
  if (mock || mockLoading || !MOCK) return;
  mockLoading = true;
  void import("./findings-mock").then((m) => mockSet(m.mockFindings(projectId)));
}
function mockPatch(id: string, fn: (f: SecurityFinding) => SecurityFinding): SecurityFinding {
  const f = (mock ?? []).find((x) => x.id === id);
  if (!f) throw new Error("That problem is gone.");
  const next = fn(f);
  mockSet((mock ?? []).map((x) => (x.id === id ? next : x)));
  return next;
}

/**
  Every problem of one project (or all), whatever its state, worst first as the engine keeps them: the page counts the
  tabs and narrows the list itself. `mockProject`: the project the dev sample is put in.
*/
export function useFindings(projectId: string | undefined, mockProject: string): { list: SecurityFinding[] | null; error: string | null } {
  const live = useSecurity("security.findings.list", projectId ? { projectId } : {}, ["findings"]);
  const sample = useSyncExternalStore(
    (fn) => (mockListeners.add(fn), () => void mockListeners.delete(fn)),
    () => mock,
  );
  useEffect(() => mockLoad(mockProject), [mockProject]);
  if (!MOCK) return { list: live.data, error: live.data ? null : live.error };
  return { list: sample ? sample.filter((f) => !projectId || f.projectId === projectId) : null, error: null };
}

// The four tabs' rules live in picks.ts, where plain Node can test them; they are named here too for the pages that link.
export { inTab, tabFilter, tabOf, type ProblemsTab } from "./picks";

/**
  Shows the Problems page on one of its tabs, a problem open in its panel when one is named. For a link that means a tab
  (the Overview's Fixing count, its "See them all"): a link that only opens a problem can go through goSecurity, and the
  page then opens the tab that problem is in.
*/
export function goProblems(tab: ProblemsTab, finding?: string) {
  // No `state` in the page: a state there would put the page back on that state's own tab (Findings.tsx), Fixing never.
  goSecurity({ kind: "findings", ...(finding ? { finding } : {}) });
  setFindingsFilter(tabFilter(tab));
}

/** What can be done to a problem from its panel. Each resolves with the problem as it is now (or the new session). */
export const act = {
  dismiss: async (id: string, reason: DismissReason, note?: string): Promise<SecurityFinding> =>
    MOCK ? mockPatch(id, (f) => ({ ...f, state: "dismissed", dismissed: { reason, note, at: Date.now() }, activity: [...f.activity, { at: Date.now(), kind: "dismissed", text: `Not a problem${note ? `: ${note}` : ""}`, by: "you" }] })) : rpc("security.finding.dismiss", { id, reason, note }),
  reopen: async (id: string): Promise<SecurityFinding> =>
    MOCK ? mockPatch(id, (f) => ({ ...f, state: "open", dismissed: undefined, fix: undefined, activity: [...f.activity, { at: Date.now(), kind: "reopened", text: "Opened again", by: "you" }] })) : rpc("security.finding.reopen", { id }),
  note: async (id: string, text: string): Promise<SecurityFinding> =>
    MOCK ? mockPatch(id, (f) => ({ ...f, activity: [...f.activity, { at: Date.now(), kind: "note", text, by: "you" }] })) : rpc("security.finding.note", { id, text }),
  look: async (id: string): Promise<SecurityFinding> =>
    MOCK ? mockPatch(id, (f) => ({ ...f, look: { state: "confirmed", by: "mock", words: "Double-checked in mock mode.", at: Date.now() }, activity: [...f.activity, { at: Date.now(), kind: "looked", text: "Double-checked: it holds", by: "mock" }] })) : rpc("security.finding.look", { id }),
  /**
    Starts a fix: a session in a separate copy of the project (a worktree of its own) with the problem as its brief, run by
    `agent` (a model ref "@<provider>:<model>" or one of your agents) when one is given, else by whoever the engine picks.
    The mock marks it being fixed and makes no session (null).
  */
  fix: async (id: string, agent?: string): Promise<Thread | null> => {
    if (!MOCK) return rpc("security.finding.fix", { id, ...(agent ? { agent } : {}) });
    mockPatch(id, (f) => ({ ...f, fix: { threadId: "thread-mock-fix-new", state: "working", at: Date.now() }, activity: [...f.activity, { at: Date.now(), kind: "fix-started", text: "A fix started, in a separate copy", by: "you" }] }));
    return null;
  },
  /** Opens a session with the problem as its context, to ask about it. The mock makes none (null). */
  ask: async (id: string): Promise<Thread | null> => (MOCK ? null : rpc("security.finding.ask", { id })),
};
