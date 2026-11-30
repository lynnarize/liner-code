# Read-Only Review Report — Today's Changes (`2026-11-25`)

**Repository**: `/Users/hilmi/Project/Claude/X Apps/Liner Code` (`design-and-api-endpoints` branch, `HEAD = 2e7dbcfb67bdbc7988047593e244998c84bb163d`)  
**Review Window**: `2026-11-25 13:12:51 – 13:34:12 WIB (+0700)` (`06:12:51 – 06:34:12 UTC`)  
**Overall Verdict**: `REQUEST_CHANGES` (5 High/Major bugs, 7 Medium bugs/regressions, 10 Low/polish/hygiene items; 1 preliminary concern refuted; Victory Audit: `VICTORY CONFIRMED`)

---

## Executive Summary

Today's changes span **3 commits authored/committed on `2026-11-25` (local `+0700`)** — two in both local and UTC (`2e7dbcfb`, `f1b9df88`) and one across the UTC midnight boundary (`94c65420` at `05:16:36 +0700` = `2026-11-24 22:16:36 UTC`) — plus **0 staged files**, **17 unstaged modified tracked files** (`+575/-165`), and **9 untracked paths** (3 app/test files + 6 docs/marketing/design/local paths).

Read-only `npm run typecheck` passed (`exit 0` across `engine`, `ui`, `desktop`) on the reviewed snapshot, and across all **141 `engine/test/*.test.ts` suites**, **107/141 files (1,501/1,554 reported tests) passed cleanly with 0 non-sandbox failures** (including 26/26 targeted suites / 394/394 tests; the remaining 34 files hit execution-sandbox `EPERM` on `127.0.0.1`/`::1`, `lsof`, `/Users/hilmi/Liner Designs`, or `spawn`).

Deep review and empirical probing uncovered **5 High/Major bugs**, **7 Medium bugs/regressions**, and **10 Low/polish/edge-case issues**, while refuting 1 preliminary concern (`Crew.tsx:316`).

---

## 1. Diff Scope

### Today's Commits (`design-and-api-endpoints`; no other branch has commits since `2026-11-24T00:00:00Z`)

| Commit SHA | Author & Commit Date (Local) | UTC Equivalent | Summary |
|---|---|---|---|
| `2e7dbcfb67bdbc7988047593e244998c84bb163d` | `2026-11-25 12:48:42 +0700` | `2026-11-25 05:48:42 UTC` | Cross-tool handoff note (`contracts`, `runtime.ts`) & `Switched`/`Ahead` timeline UI (7 files, `+268/-23`) |
| `f1b9df88ec14a74bcf7e4195249b219e4ec2bdd6` | `2026-11-25 11:17:07 +0700` | `2026-11-25 04:17:07 UTC` | Flush right panel, `Switcher`/popups, `Pane`/`Panel`, chat `Plan`/`Swarm` cards, `design/*` & `security/*` refactor, Swarm pause/audit/effort/fresh-start (151 files, `+11,958/-8,782`) |
| `94c65420d26789bf6a70784b23e90497d977b940` | `2026-11-25 05:16:36 +0700` | `2026-11-24 22:16:36 UTC` | *(Local today / UTC yesterday boundary)* Opt-in `readGoKey` consent gate for OpenCode/Hermes Go limits (11 files, `+101/-13`) |

*(Closest preceding commit: `5dfc5539` at `2026-11-24 19:21:35 +0700` / `12:21:35 UTC`.)*

### Working-Tree State (Reviewed Snapshot)

- **Staged (`git diff --cached`)**: Empty (0 files).
- **Unstaged modified tracked files (17)**: `docs/CHANGELOG-next.md`, `engine/src/api.ts`, `engine/src/swarm.ts`, `engine/test/layout-rules.test.ts`, `engine/test/picker-faults.test.ts`, `engine/test/swarm.test.ts`, `ui/src/app/Composer.tsx`, `ui/src/app/Crew.tsx`, `ui/src/app/Models.tsx`, `ui/src/app/Session.tsx`, `ui/src/app/SessionInfo.tsx`, `ui/src/app/Switcher.tsx`, `ui/src/app/app.css`, `ui/src/app/composer-rules.ts`, `ui/src/app/crew.css`, `ui/src/app/models.css`, `ui/src/app/surfaces.css`.
- **Untracked paths (9)**:
  - App/test files (3): `ui/src/app/pinned.ts`, `engine/test/pinned-card.test.ts`, `engine/test/slash-commands.test.ts`.
  - Non-app/local paths (6): `SECURITY.md`, `engine/.local/state/gh/device-id`, `.taste-skill/`, `docs/demo/`, `ads/`, `site-next/`.

---

## 2. Per-Area Evaluation

### Area 1: Cross-Tool Handoff Note & Timeline UI (`2e7dbcfb`)

**Files**: `contracts/src/index.ts`, `engine/src/runtime.ts`, `ui/src/app/Timeline.tsx`, `ui/src/app/app.css`, `engine/test/handoff-note.test.ts`, `engine/test/warm.test.ts`, `docs/CHANGELOG-next.md`.

1. **Summary of changes**:
   - Added `Handoff` type and `Item.handoff?: Handoff` (`contracts/src/index.ts:894, 1055`).
   - `Runtime.runTurn` (`engine/src/runtime.ts:1822-1829`) and `handoff()` (`4555-4620`) attribute prior answers via `this.labelOf(ref)`, use `"The person asked:"` for `"switch"`, preserve failed `exec` tails/errors/stopped notices, keep `firstNote`/`planNote`/`filesNote` outside turn trimming, and emit `handoff` metadata on the notice item.
   - `Timeline.tsx` adds `<Ahead>` (`166, 898-915`) showing upcoming switch handoff and `<Switched>` (`402, 921-947`) collapsible chip (`app.css:2513-2545, 8166-8176`).
2. **Correctness**:
   - `Handoff` wire shape, `openSession`/`warm` `switched` propagation (`runtime.ts:792-797, 940, 975-985`), `ResumeFailed` (`"fork"`/`"restart"`), and `/compact` on unwarmed `fresh` sessions (`runtime.ts:1817-1821`) behave cleanly.
3. **Potential bugs**:
   - **[High / Major] Self-handoff `from` model after failed, stopped, `/compact`, or pair `fix` turn** (`engine/src/runtime.ts:1712, 1817-1828, 4559, 4612`; `ui/src/app/Timeline.tsx:905`): `runTurn` logs `{ kind: "turn", model: newProvider:newModel }` before `openForTurn`/`/compact`, while `t.providerSession` only updates on `sink.session(id)`. If the target turn fails before `sink.session` or runs `/compact`, the next turn still has `switched = true`, and both `runtime.ts:1827`/`4612` and `Timeline.tsx:905` resolve `from` to the *target* model (`codex:gpt-6.1-sol -> codex:gpt-6.1-sol`). **Empirically reproduced** (failed-switch path also emitted duplicate handoff notices). Similarly, pair `fix` turns (`part: "fix"`) can pollute `from`.
   - **[High / Major] `handoff()` newest-turn starvation & `+2` separator budget overflow** (`engine/src/runtime.ts:4591-4619`): Line `4601` truncates an oversized newest turn to `budget >> 1` instead of `Math.max(0, room)`, then line `4602` breaks when `b.length > room`, dropping **all** turns (`kept = []`) whenever `firstNote + planNote + filesNote > budget / 2` (or emitting `> budget` if `room < 0`). Also, `used += b.length` (`line 4607`) omits the `2`-char `"\n\n"` join separator, and `room` subtracts `firstNote` even when Turn 1 is kept. **Empirically reproduced**: at `budget = 24000`, `hasNEWEST_TURN = false`; with `room < 0`, output reached `26892` chars; with 130–260 short turns, `<earlier>` exceeded `budget` by `+240` to `+400` chars.
   - **[Low / A11y]** `Ahead` (`ui/src/app/Timeline.tsx:910`) `<span>→</span>` lacks `aria-label="to"` (unlike `Switched` at line `933`).
4. **Potential regressions**:
   - No regressions found on `"fork"` / `"restart"` callers (`runtime.ts:1885, 2877`) or existing `.lc-fold` / `.lc-thought-t` CSS (`app.css:2465-2556`). `handoff-note.test.ts` and `warm.test.ts` pass.

---

### Area 2: `readGoKey` Consent Gate (`94c65420` + `f1b9df88` brace fix)

**Files**: `contracts/src/index.ts`, `engine/src/providers/types.ts`, `engine/src/providers/acp.ts`, `engine/src/api.ts`, `engine/src/providers/opencode-go.ts`, `engine/src/usage-ping.ts`, `ui/src/app/Usage.tsx`, `ui/src/app/Settings.tsx`, `engine/test/go-key-consent.test.ts`.

1. **Summary of changes**:
   - Added `Settings.readGoKey?: boolean` and `READS_GO_KEY = ["opencode", "hermes"]` (`contracts/src/index.ts:1242-1247`; `94c65420` initially spliced them outside `Settings`'s closing brace, fixed in `f1b9df88`).
   - Gated `hermes.limits` and `opencode.limits` (`engine/src/providers/acp.ts:2865-2884`) on `o?.readGoKey` before reading `.env` / `auth.json` / `opencode.db`.
   - Passed `{ readGoKey: store.settings.readGoKey === true }` in `askLimits` (`engine/src/api.ts:418`) and watched `readGoKey` in `store.on` (`435-441`).
   - Added consent toggle in `Settings.tsx:730-732` and inline consent prompt/button in `Usage.tsx:273-275, 322-329`.
2. **Correctness**:
   - Repo-wide check confirmed `goKeys`/`hermesGoKey` are only called inside `opencode.limits`/`hermes.limits` (`acp.ts`) and tests (`limits.test.ts`). `usage-ping.ts` and `opencode-go.ts` had comment-only changes. `contracts/src/index.ts` at `HEAD` has no issues. `go-key-consent.test.ts` passes.
3. **Potential bugs**:
   - **[High / Major] Async revocation race in `askLimits` / `store.on`** (`engine/src/api.ts:414-429, 435-441`): When `readGoKey` flips from `true` to `false` while `askLimits` is in flight (`askingLimits.has(id)`), `store.on` clears `limits.delete(id)` and calls `askLimits(id, true)` (when `limits.delete(id)` was true), which attaches to the old in-flight promise (`line 414`). When that promise resolves (or throws with saved `had`), `askLimits` writes `limits.set(id, ...)` without re-checking `store.settings.readGoKey === true`, repopulating Go-key limits after opt-out. **Empirically reproduced**.
   - **[Low / UX]** `Usage.tsx:325` (`onClick={() => void rpc("settings.save", { readGoKey: true })}`) lacks `.catch()` error handling and a pending indicator (`asking`), briefly showing `"No signed-in tool reports plan limits..."` while limits load.
4. **Potential regressions**:
   - No regressions found for non-`READS_GO_KEY` providers (`claude`, `codex`, `endpoint`) or `Settings.tsx` (`725-736`).

---

### Area 3: Swarm, Engine & Runtime Updates (`f1b9df88` + Working Tree)

**Files**: `contracts/src/swarm.ts`, `contracts/src/index.ts`, `engine/src/swarm.ts`, `engine/src/api.ts`, `engine/src/runtime.ts`, `engine/src/liner-tools.ts`, `engine/src/proxy.ts`, `engine/src/addons.ts`, `engine/test/swarm.test.ts`, `engine/test/slash-commands.test.ts`.

1. **Summary of changes**:
   - `f1b9df88`: Added `UserShown.reports`, `swarmReaderModel`/`swarmReaderEffort`, `SwarmMember.audit`/`auditOf`/`effort`, `SwarmPause["reason"]` `"stopped"`, `SWARM_FRESH_AFTER_MS`/`SWARM_FRESH_ABOVE_CONTEXT`, `settle` (`SWARM_ABORT_GRACE_MS`), `failTurn`, `oneAtATime`, joined parent wake (`wakeReportedParents`), `auditPlace`/`refuseWhileAudited`/`auditIn`, `personSpoke`/`carryOn`/`unpause`/`heldDigest`, `liner-tools.ts` schema/wording, `proxy.ts` `nav` `how` field, `addons.ts` `"message box"` wording.
   - Uncommitted working tree: `engine/src/swarm.ts` adds `unlandedTold`, `unlandedCheck`, `atRest`, `noteUnlanded`, `checkUnlanded` (`343, 369, 838, 1020-1077, 1893`) + 7 tests in `swarm.test.ts`; `engine/src/api.ts` exports `LINER_COMMANDS` (`teamwork`, `swarm`) and `commandsWith(tool, team)` (`198-214, 903-912`), filters `TEAM_COMMANDS` when `t?.sideOf || t?.security`, deduplicates cached tool commands, and intercepts `/teamwork`/`/swarm` in `thread.send` (`1334-1350`).
2. **Correctness**:
   - `commandsWith` server-side deduplication and filtering (`api.ts:212-214, 903-912`), `oneAtATime`, `failTurn`, `freshAfterMs`/`freshAboveContext`, `refuseWhileAudited` during `abortGraceMs`, `addons.ts`, `liner-tools.ts`, and `contracts/src/swarm.ts` work as intended.
3. **Potential bugs**:
   - **[High / Major] Stale `unlandedTold` & race in `landWorker`/`killWorker` vs `checkUnlanded`** (`engine/src/swarm.ts:1039-1077, 1546-1605, 2268`): Neither `landWorker` nor `killWorker` calls `this.noteUnlanded(r)`. After `[done]` (`active = false`) or user Stop (`paused.reason === "stopped"`), `scheduleCoordinatorWake` returns early (`line 2268`), so `unlandedTold` stays stale; re-adding a worker with the same name/branch suppresses its new unlanded notice (**empirically reproduced**). Additionally, `checkUnlanded` is not serialized against `landWorker`/`killWorker` across `await git(...)` (`lines 1055-1065`), risking stale notices or `git status` racing worktree removal.
   - **[Medium] `auditPlace` permanently mutates `m.auditOf` when an auditor without `of` audits a first worktree** (`engine/src/swarm.ts:1846-1863`): Running an auditor without `of` when `w1` is the sole unlanded worktree writes `m.auditOf = w1.name` (`line 1851`). If `w1` is later landed and `w2` is created, subsequent turns pin the auditor in `h.project` (main checkout) instead of `w2`'s worktree (**empirically reproduced**).
   - **[Low] `effortOf` ignores `agent.effort` when `t.effort` is unset** (`engine/src/swarm.ts:1176-1180` vs `runtime.ts:725`): `swarmWorkerEffort(undefined, ...)` returns `""`, skipping agent default effort and `"lower"` reduction.
   - **[Low] `workerTurn` timed-out `curLive` & `makeSink().tool`** (`engine/src/swarm.ts:2004-2018, 2178`): If `settle` hits `abortGraceMs` and `hibernateSec > 0`, `m.state = "waiting"` leaves the hung `curLive` open, and `makeSink().tool` lacks an `abort.signal.aborted` guard.
   - **[Low] `thread.send` `/teamwork`/`/swarm` mid-turn drops live session** (`engine/src/api.ts:1334-1337`, `runtime.ts:447`): Calls `enable()` immediately even if a turn is running.
   - **[Low]** `addWorkerNow` lacks post-await `active`/run check (`engine/src/swarm.ts:1252`), `load()` sets coordinator `"hibernated"` without `interrupted` if only coordinator was `"working"` (`479-490`), and `proxy.ts:493` `hashchange` classifies anchor jumps as `"pop"`.
4. **Potential regressions**:
   - Cross-layer mismatch between `api.ts:903-906` (`threadId`-dependent `"agent.commands"`) and `Composer.tsx:277` cache key (detailed in Area 4). No regressions found for non-swarm sessions (`isSwarm(t) === false`) or existing `swarm_manage` args.

---

### Area 4: UI Architecture, Slash Commands, Pinned Cards, Model Picker, Design/Security (`f1b9df88` + Working Tree)

**Files**: `ui/src/app/` (`Pane.tsx`, `pane.css`, `Panel.tsx`, `Switcher.tsx`, `dock.ts`, `pinned.ts`, `Session.tsx`, `SessionInfo.tsx`, `Crew.tsx`, `Composer.tsx`, `composer-rules.ts`, `SideChat.tsx`, `Home.tsx`, `Models.tsx`, `models.css`, `app.css`, `crew.css`, `surfaces.css`, `ui.tsx`, `App.tsx`, `keymap.ts`, `browser-trail.ts`, `pr-pick.ts`, `toast-place.ts`, `design/*`, `security/*`), `docs/CHANGELOG-next.md`, and untracked non-app paths.

1. **Summary of changes**:
   - `f1b9df88`: Replaced right rail & tab strip with `Switcher.tsx` header controls, `Pane*` shared layout (`Pane.tsx`/`pane.css`), `Panel.tsx`, `dock.ts` `dropPopups`, chat `Plan`/`Swarm` cards + agent `reports`, and refactored `design/*` and `security/*` onto shared `Pane*`/`Pop`/`Row`/`StepMark`/single-ink primitives.
   - Working tree: Pinned `SessionPopup` and `TeamPin` into `<aside className="lc-pin">` backed by `pinned.ts` (`localStorage["lc:session-card"]`), `SessionInfo.tsx` `MultiAgentRow` closing `SubMenu` and calling `showTeam`, `Crew.tsx` `TeamChip`, full-width `/` command list with icons (`composer-rules.ts`, `Composer.tsx`, `surfaces.css`), and denser `Models.tsx`/`models.css`.
2. **Correctness**:
   - `Pane.tsx`, `dock.ts` (`dropPopups`/`readDock`), `pinned.ts` (resilient to throwing `localStorage`), `composer-rules.ts` (all 38 `COMMAND_ICONS` + `"slash"` verified in `icons.tsx`), `commit-ask.ts`, `menu-keys.ts`, `design/tray-ink.ts`, `design/CodeTab.tsx`, `security/Findings.tsx` verified solid.
   - **Refuted preliminary concern**: `Crew.tsx:316` **does** execute `popOpen.delete(threadId)` on unmount (`TeamChip`), and `SessionInfo.tsx:133` calls `showTeam(thread.id)`.
3. **Potential bugs**:
   - **[High] Client-side `commandCache` & `team` gating leaks `/teamwork` and `/swarm`** (`ui/src/app/Composer.tsx:276-280, 597-606`, `SideChat.tsx:125, 136`, `Home.tsx:186, 227, 247`, `engine/src/api.ts:903-906`): `commandsFor` keys `commandCache` only on `${projectId}|${agent}` and omits `thread?.id`, `aside`, and `mode`. Opening `/` in a normal session caches `/teamwork`/`/swarm` for side chats and security scans (where `api.ts:1334` ignores them), and opening `/` in a side chat/scan first hides them in normal sessions. Furthermore, `SideChat` before its first turn and `Home` in `"creator"` (Workshop) mode pass `threadId: undefined`, causing `api.ts:903` to default `team = true` and return `/teamwork`/`/swarm`.
   - **[Medium] Dropped `f.tag` rendering in `/` list** (`ui/src/app/Composer.tsx:1438-1444`, `design/Skills.tsx:307`, `design/Dock.tsx:175`): The `f.kind === "/"` branch omits `{f.tag && <span className="lc-mp-def">{f.tag}</span>}`, hiding `"Load for this design"` on unloaded Design skills.
   - **[Medium] `browser-trail.ts` moves backward on Forward in `A -> B -> link A -> Back -> Forward`** (`ui/src/app/browser-trail.ts:33-34`): `landed` checks `t.places[t.at - 1] === path` before `t.places[t.at + 1] === path` on `how === "pop"`, decrementing `at` from `1` to `0` instead of incrementing to `2` (**empirically reproduced**).
   - **[Medium] `.lc-pin` occluded behind `.lc-thread-foot` on `< 1000px` threads** (`ui/src/app/app.css:2023-2062, 2119-2126`): Below `1000px`, `.lc-pin` (`z-index: 4`, `max-height: calc(100% - 16px)`) extends behind `.lc-thread-foot` (`z-index: 5`), clipping the bottom ~132px of pinned cards.
   - **[Medium] `ConfirmRow` stays armed indefinitely inside persistent `TeamPin`** (`ui/src/app/ui.tsx:527-547`, `Crew.tsx:536`): `askedAt` never resets while `TeamPin` remains mounted (`close={() => {}}`), leaving `"Turn the swarm off"` armed in red after a single abandoned click.
   - **[Medium] `useToastPlace` stale `--lc-toast-right` during panel open/transition** (`ui/src/app/App.tsx:161-177`, `toast-place.ts:11-12`): Updates only on `toast.subscribe` and `window.resize`, missing panel toggles and reading pre-transition `.lc-thread` widths during the `520ms` CSS grid animation.
   - **[Medium] `FindingPanel` `Dismiss` `other` state persists after external close** (`ui/src/app/security/FindingPanel.tsx:111-172`): `other` is not reset via `Pop` `onOpenChange`, so Escape/outside-click reopens directly into the `"Other"` textarea.
   - **[Low / A11y / Polish / Repo Hygiene]**:
     - `SubMenu` (`ui/src/app/ui.tsx:467`) hardcodes `role="menuitem"` outside `role="menu"` in `SessionPopup`; `ChecksTab` renders `<Row>` inside `role="menu"` without `InMenu.Provider`.
     - `Models.tsx:776` (`<I.layers size={16} />`) and `models.css:780` (`.lc-pk-ib` `border-radius: 8px`) missed the density shrink (`14px` / `6px`).
     - `keymap.ts:31` / `App.tsx:849` / `docs/CHANGELOG-next.md:53` still say `"Open the Session popup"`; `Session.tsx:173` `bring("session")` only opens instead of toggling; `docs/CHANGELOG-next.md:56` claims `/teamwork` and `/swarm` work in `/` without duplication (impacted by cache bug above); `pr-pick.ts` picks first matching `isMine` PR if two match (even if `CLOSED`).
     - Root `.gitignore` (`1-17`) does not ignore `engine/.local/` (`device-id`), `.taste-skill/`, `ads/`, `docs/demo/`, or `site-next/`. (All untracked dirs are confirmed isolated from root `package.json` workspaces, `tsconfig.json`, and `vite.config.ts`.)
4. **Potential regressions**:
   - `.lc-pop-panel` on `.lc-pin-card` (`Session.tsx:784`, `Crew.tsx:335`) is currently safe because `DesignFace` (`395`) and `Findings` (`327`) do not co-mount with `Session`, though future co-mounting would collide. No other CSS/handler regressions found across `design/*` and `security/*`.

---

## 3. Verification Checks Executed & Observed Results

| Check | Scope | Result | Notes |
|---|---|---|---|
| `git status --porcelain=v1 -uall \| wc -l` | Repo cleanliness (before & after) | `2204` -> `2204` | Strictly zero files/commits modified by review |
| `npm run typecheck` (`tsc --noEmit`) | `engine`, `ui`, `desktop` | **PASS (exit 0)** | 0 errors across all 3 workspaces on reviewed snapshot |
| `node --test --test-concurrency=1` (26 core/today suites) | `swarm`, `handoff-note`, `go-key-consent`, `pinned-card`, `slash-commands`, `warm`, `chat-cards`, `layout-rules`, `picker-faults`, etc. | **26/26 files, 394/394 PASS** | Includes 7 new `swarm.test.ts` unlanded tests |
| `node --test --test-concurrency=1` (69 remaining non-socket suites) | Remaining `engine/test/*.test.ts` | **66/69 files, 697/700 PASS** | 3 sandbox `EPERM` (`audit-runtime`, `design-start`, `polish-addons`), 0 real failures |
| `node --test` (46 socket-using suites) | HTTP/port-binding `engine/test/*.test.ts` | **15/46 files, 410/460 reported PASS** | 31 files hit sandbox `EPERM` on `127.0.0.1`/`::1`/`lsof`, 0 real failures |
| Empirical probes (deleted after run) | `handoff()`, `askLimits`, `swarm.ts`, `browser-trail.ts`, `api.ts`, `dock.ts`, `pinned.ts` | **Confirmed bugs** | Reproduced starvation, `+2` drift, self-handoff, `askLimits` race, `unlandedTold`, `auditOf`, `browser-trail` Forward |

**Not run (to preserve read-only guarantee / sandbox)**: `npm run build`, `node desktop/build.ts`, `npm test -w desktop`. Suggested full CI check outside sandbox:

```bash
npm run typecheck && npm run build && npm run test:steady -w engine && node desktop/build.ts && npm test -w desktop
```

---

## 4. Live Workspace Note (Post-Snapshot Concurrent Edits)

During the independent Victory Audit (`13:34–13:38 +0700`), external concurrent workspace edits starting at `13:32:34 +0700` were observed outside the reviewed 17-file snapshot:

- `engine/src/providers/models.ts` (`13:32:34`): `TS6133` unused-variable errors at lines `102` and `163` (`switchedLevels`, `within`) during audit `engine` typecheck.
- `ui/src/app/model.ts` (`13:33:38`): caused `engine/test/layout-rules.test.ts:575:1` to fail during audit re-run (`said` added to `effortsFor`).
- Additional post-snapshot edits noticed in `contracts/src/index.ts`, `engine/src/api.ts`, `ui/src/app/Composer.tsx`, `ui/src/app/picker.ts`, `engine/test/model-efforts.test.ts`, and `build/`.
