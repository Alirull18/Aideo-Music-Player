# Aideo Music Player — AGENTS.md

## Architecture
- The frontend reaches the backend only through Tauri IPC/commands (`@tauri-apps/api`) — there is no direct import boundary. Don't add calls that bypass it.

## Testing
- `src/test/setup.ts` is required (globals + jsdom) — do not remove it.

## Rust backend build
- Requires **Rust stable** + **protoc 25.1**. `src-tauri/bin/bin/protoc.exe` is bundled locally but gitignored, so a fresh clone needs protoc installed (CI uses `step-security/setup-protoc@v3`).
- Release builds target `x86_64-pc-windows-msvc` and need `TAURI_SIGNING_PRIVATE_KEY` (see `publish.yml`).

## Tauri / runtime quirks
- Styling is custom CSS (`src/App.css`). Tailwind and daisyUI are not set up; do not use utility classes without configuring them first.

## Secrets & env
- `.env` (root) and `src-tauri/.env` hold Supabase keys and signing material. Both are gitignored — never commit them. The Rust build reads `src-tauri/.env`.

## MCP tools: code-review-graph
This repo has a code-review-graph knowledge graph. Prefer its tools over Grep/Glob/Read for code discovery:
- `search_graph` / `semantic_search_nodes_tool` — find functions/classes by name or keyword.
- `query_graph_tool` — callers/callees/imports/tests (`pattern="tests_for"` for coverage).
- `get_impact_radius_tool` / `get_affected_flows_tool` — blast radius of a change.
- `detect_changes_tool` + `get_review_context_tool` — code review.
Fall back to Grep/Glob/Read only when the graph doesn't cover it.

## Engineering rules
- **IPC command hygiene**: never declare Tauri commands dead or delete them from `generate_handler!` based only on exact string search. Check for dynamic template-literal invocations (e.g. ``invoke(`${provider}_resolve_source`)``) and store variable dispatchers.
- **Event bus separation**: do not mix DOM custom events and Tauri IPC events. Tauri's `listen()` only catches backend `app.emit()` / `@tauri-apps/api/event` calls, never DOM `window.dispatchEvent(new CustomEvent(...))`. For DOM events, use `window.addEventListener()`; for IPC events, use Tauri `listen()`.

## Verification gate
- Never declare a fix done without running, all green: `npx tsc --noEmit`, `npx vitest run src/test`, `cargo check --manifest-path src-tauri/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`.
- Audio/DSP/parse fixes ship with a unit test locking the behavior in (see `src-tauri/src/player/dsp_tests.rs`, `scanner.rs`, `dependencies.rs` tests).
- The live DSP chain is `build_dsp_chain` in `player/mod.rs`. Every control in the Audio Control Center must have a node there; the `live_chain_*` tests in `dsp_tests.rs` fail if one is dropped. Unit tests on a single node do not prove it is in the chain.
- When auditing AI-generated changes: `git diff HEAD` is ground truth — never trust changelogs or "VERIFIED" labels without the snippet.
- Run `git status` before verifying claims about the repo state — uncommitted working-tree changes have caused false "already fixed" conclusions before.
