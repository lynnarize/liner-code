Liner Code is a single-user desktop agent harness (Electron, macOS and Windows) that drives the coding agents already on the user's machine — Claude Code, Codex, OpenCode, Hermes, other ACP agents and OpenAI-compatible API endpoints — with the user's own sign-ins. A local Node engine on 127.0.0.1 serves the app and an RPC API; agents run with the user's permissions on their projects. There is no backend of its own; the marketing site (`site/`) is out of scope. This model follows the owner-reviewed `SECURITY_MODEL.md`: all assets (API keys and sign-ins, project source and git history, code execution on the machine, GitHub-acting routines, and the tokens that guard them) are equally critical, and the attackers that matter are a malicious web page or local app reaching loopback ports, untrusted content steering agents (prompt injection), malicious add-ons/panels/plugins, and a tampered update.

## Engine API and tokens
Only the app holding the per-run `x-liner-token` may drive `/rpc` and `/events`; token-less routes (`/surface`, `/outside`, `/hooks`, `/addon-check`, `/dsh`, `PANEL_FRAME`, `/health`, static UI) must each stay inside their own scoped guard, and the server must resist DNS rebinding and cross-origin calls from web pages.

## Electron shell and IPC
The renderer must stay sandboxed and context-isolated; preload/IPC must expose only narrow, validated capabilities, and anything that opens a path, editor, terminal or external URL must not be steerable into running attacker-chosen code or leaking files outside the project.

## Agent runtime and approvals
Access modes and the risk gate (`risk.ts`) must hold: destructive or irreversible steps ask even in Full access, and untrusted repo/PR/web content must not be able to silently escalate what an agent may run.

## Surfaces and local proxies
The Browser proxy, Terminal, Files and Design surfaces must stay bound to their session and project: no path escape outside the project, no proxy request forgery to other origins or loopback services, and Host/Origin checks must hold against rebinding.

## Add-ons, panels and plugins
Add-on manifests, panel iframes and ported DeepSeek Harness plugins must not reach engine secrets, the keychain or Liner state beyond their allowlist; sandboxing claims (macOS `sandbox-exec`, none on Windows/Linux) must match what the code does.

## Routines and outside access
Webhook secrets and the outside key must be unguessable and compared safely; routine GitHub actions (merge, comment, close) must stay behind their code gates; with `ROUTINES_ON` off no webhook may be taken.

## Updates and releases
A downloaded update must be verified (SHA-256, bundle id, version, codesign, Team ID pinning) before it is swapped in, and the download/verify path must not be steerable to attacker-chosen URLs or files.

## Secrets and stored data
API keys and agent sign-ins must stay in safeStorage/keychain, never in logs, events, model-listing output, spawned-process environments or files readable by other local apps; what the store saves must not expose them to the renderer or add-ons.

## Renderer and untrusted content
Agent output, diffs, designs, markdown and panel HTML shown in the UI must not become script execution in the app origin (XSS), and links/frames must not reach beyond their allowlists.
