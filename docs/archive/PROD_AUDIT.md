# PROD_AUDIT.md — Ventriee Desktop (production readiness)

Read-only audit of the Electron + React + TypeScript desktop IDE. Ranked most severe first.
Findings verified against source; no style nits.

## Status (2026-12-02)
- Fixed: 1 (background image on disk), 3 (git clone URL check + `--`), 4 (uncaughtException dialog with Restart),
  5 (JSON backup in `<userData>/deleted-projects` before delete), 6 (per-provider keys, including manually assigned
  agents via `agents.providerId`), 9 (automation errors recorded and shown as workflow events),
  10 (30 req/min per address, tokens under 24 chars refused). Dependencies: cross-spawn advisory cleared.
- Not an issue: 8. The snapshot already caps sessions at 120; the 5000 cap is in the on-demand `runsList` call, and
  lowering it would undercount run totals.
- Open: 2 (needs Windows and Apple signing certificates), 7 (MCP secrets stay plaintext when no OS keychain exists;
  the app already shows a warning, and failing closed would break Linux users without a keyring), tar 7.5.24 advisory
  (tar 8 drops the streaming `tar.extract(options)` form that node-gyp and cmake-js use, so an override breaks
  native builds; wait for cmake-js / node-gyp to move to tar 8).

---

## 1. HIGH — Custom background image (up to 10 MB base64) travels in every IPC snapshot
- **file:line** — `src/main/index.ts:257-263` (`sendSnapshot`), `:249-255` (`snapshotFor`), `src/main/core/store.ts:1186-1223` (snapshot includes `settings` at `:1188`); `src/main/index.ts:972-981` (`pickImage` returns a full `data:` base64 string up to 10 MB).
- **What** — Every UI change (a run output chunk, a task update, any notify) triggers `sendSnapshot()`, which serializes the *entire* `Snapshot` object — including `settings.background`, which holds the custom image as an inlined base64 data URL — and sends it to **every open window** over IPC.
- **Scenario** — The user picks a 5 MB background. Now every incremental change (an agent streaming a line, a status flip) pushes ~5 MB+ per window across the IPC boundary. With several windows and chatty agents, this causes visible jank, main/renderer serialization stalls and memory churn; `pickImage` also base64-encodes the file synchronously with `readFileSync` on the main thread while picking.
- **Fix** — Store the image on disk and send only its file path in settings; strip `background` from periodic snapshots (set it once on startup / when changed). At minimum, cap the image at ~1-2 MB and shrink the data URL.

---

## 2. HIGH — Auto-update channel is unsigned and ships prereleases to everyone
- **file:line** — `electron-builder.yml:79-83` (mac `identity: null`, `notarize: false`), `:105-109` (`publish: github`, `releaseType: prerelease`); `src/main/core/updater.ts:42-50` (`allowPrerelease = true`, `autoInstallOnAppQuit = true`), `:87` (`quitAndInstall`).
- **What** — Neither Windows nor macOS artifacts are code-signed, and `electron-updater` verifies only the sha512 in `latest.yml` served beside the GitHub release — it does not verify an Authenticode/notarization signature. Updates install silently on quit (`autoInstallOnAppQuit`).
- **Scenario** — If the GitHub repo or the release upload is ever tampered with, the app will silently download and replace itself with arbitrary code at quit time. A user is also auto-fed unstable prereleases with no opt-in.
- **Fix** — Sign Windows and macOS artifacts (set CSC_LINK / Apple identity) and enable notarization; set `verifyUpdateCodeSignature`/publisherName in the updater; gate `allowPrerelease` behind a setting.

---

## 3. HIGH — `skillInstallUrl` runs `git clone` on an unvalidated URL without `--` (git argument injection)
- **file:line** — `src/main/extensions/skills.ts:159-161`.
- **What** — The renderer-supplied string is passed straight into `git clone --depth 1 <url> <tmpDir>` with no scheme allowlist and no `--` separator before the URL. `git clone` treats a first positional starting with `-` as an option.
- **Scenario** — A crafted URL such as `--config=core.sshCommand=…` or `--upload-pack=…` is parsed as a git option instead of a repository, letting a remote (or local) attacker influence the clone command and run helper processes under the user's account. Contrast `src/main/extensions/plugins.ts:42`, which validates against a strict `https://` pattern and uses `--`.
- **Fix** — Require the URL to match `^https?://` or `^git@`, and insert `--` before the URL argument (`git clone --depth 1 -- <url> <dir>`).

---

## 4. MEDIUM — Uncaught exceptions terminate the app; there is no recovery or restart
- **file:line** — `src/main/index.ts:2025-2026` (`process.on('uncaughtExceptionMonitor', …)` and `unhandledRejection`).
- **What** — Only `uncaughtExceptionMonitor` is installed, which (as the code comment says) *observes but does not change how errors are handled`. The default crash behavior is unchanged, so any uncaught exception in the main process kills the whole IDE instantly.
- **Scenario** — A single unexpected throw in a scheduler callback, fs watcher, updater, or child-process path brings down the app with no restart, losing unsaved UI state and any mid-flight run. The error is recorded to the log, but the user is just dropped with a dead window.
- **Fix** — Add `process.on('uncaughtException', …)` that records and offers a graceful relaunch (e.g. `app.relaunch(); app.exit()` or a dialog), keeping the monitor for recording.

---

## 5. MEDIUM — Deleting a project irreversibly destroys all its data with no backup
- **file:line** — `src/main/core/store.ts:237-244` (`deleteProject` hard-DELETEs agents, tasks, messages, events, sessions, memories, automations, jobs); `src/main/index.ts:1035-1039`.
- **What** — Project deletion removes every associated record from SQLite in a single step with no backup, no trash, and no restore path.
- **Scenario** — A user misclicks Delete on the wrong project (or an agent/autopilot path triggers it), and months of tasks, sessions, and memories are permanently gone with no recovery. The DB keeps schema backups only around migrations, not around deletes.
- **Fix** — Move the row to a `deleted_at` state / trash table (or export a backup file) before hard deletion, and require explicit typed confirmation with the project name.

---

## 6. MEDIUM — Multiple custom providers on the same engine silently share (and clobber) one API key
- **file:line** — `src/main/index.ts:1618-1623` (`addProvider` mirrors the key into the shared engine slot via `creds.set(config.engine, …)`).
- **What** — Execution resolves a key by *engine*, so saving a second provider that uses the same engine overwrites the first provider's key with the new one; the first provider then runs with the wrong credentials.
- **Scenario** — A user configures two OpenAI-compatible providers with different keys (e.g. a corporate endpoint and a personal one). After adding the second, runs against the first provider silently use the second provider's key, causing auth failures or billing to the wrong account.
- **Fix** — Resolve keys per provider id (`cred:provider:<id>`) everywhere execution picks a key, instead of mirroring into the engine slot.

---

## 7. MEDIUM — MCP env/header secrets fall back to plaintext in SQLite when the OS keychain is absent
- **file:line** — `src/main/extensions/mcpSecrets.ts:38-40` (throws when `safeStorage` unavailable), `src/main/index.ts:1906-1919` (`mcpPlaintextFallback`, legacy plaintext left in the settings blob).
- **What** — When the OS keychain is unavailable (common on Linux without a keyring), MCP server env/header values stay as plaintext in the `settings` kv row, and the legacy plaintext originals are never scrubbed in that state.
- **Scenario** — On a Linux machine with no keyring, a keyboard/API secret or auth header embedded in an MCP server's config is stored unencrypted in `ventriee.db`. Any process or backup that can read the user-data folder has the secret in the clear.
- **Fix** — Refuse to persist MCP secrets unless secure storage is available (fail closed rather than fall back), or encrypt with a key derived from something stable; scrub legacy plaintext on the path that keeps it.

---

## 8. MEDIUM — Snapshot eagerly materializes thousands of sessions and all conversations on every patch
- **file:line** — `src/main/core/store.ts:1192-1213` (snapshot includes `sessions` for the project plus `sessionIndex` = a query over *every* conversation across all projects); `src/main/index.ts:463` (`sessions(id, 5000)`).
- **What** — Every snapshot pulls up to 5000 session rows and the full conversation index, even though the UI mostly needs titles/counts.
- **Scenario** — With a long-lived project, every 120 ms debounced notify re-queries and re-serializes these heavy arrays, compounding finding 1's IPC payload and adding avoidable DB query time on the main thread.
- **Fix** — Send session titles/counts lazily or on demand; cap and paginate the arrays in the snapshot; split the patch into small per-area delta messages.

---

## 9. LOW — Scheduler, watcher, and workflow errors are swallowed with no user-visible surface
- **file:line** — `src/main/index.ts:1893` (`void checkEventTriggers().catch(() => {})`), `:1772` (`catch { /* already running */ }`), `:1740` (`.catch(...)` sends only a workflow event), `:1804-1848` (nothing surfaces on trigger failures).
- **What** — Errors during background trigger evaluation, file-watcher setup, and workflow start are caught and discarded or only recorded to the error log.
- **Scenario** — A file trigger silently stops firing (folder gone, watcher error), or a scheduled workflow fails to start, and the user is never told; automation appears dead with no explanation.
- **Fix** — Route these through a visible status surface (e.g. an "automation health" notice or an unread message) instead of empty catches; at least surface `checkEventTriggers` failures to the error log/UI.

---

## 10. LOW — Webhook trigger server has token-only auth, no rate limiting, and a fixed port
- **file:line** — `src/main/index.ts:1782-1800` (`startWebhookServer`, fixed `WEBHOOK_PORT`, token via `timingSafeEqual`).
- **What** — A loopback HTTP listener accepts POSTs to `/hooks/<workflow>/<token>`; the only control is the token. There is no rate limit, lockout, or TLS, and the token lives in the workflow record.
- **Scenario** — Any local process, or a script on a machine where the port is reachable, can brute-force short tokens or hammer the endpoint; a leaked/weak token lets an attacker trigger paid agent runs or destructive workflows.
- **Fix** — Add a per-IP/per-key rate limit, require a minimum-entropy token, and consider disabling the server when no webhook-triggered workflow exists.

---

### Notes
- Electron hardening is otherwise solid: `contextIsolation`/`sandbox` on, `nodeIntegration` off, no `webviewTag`, `will-navigate`/`will-redirect`/`setWindowOpenHandler` restrict navigation to the renderer origin, incoming IPC is gated to the studio frame and origin (`src/main/index.ts:424-432`), and `openExternal`/`openPath`/`revealFile` are constrained to http(s) / safe workspace paths.
- DB migrations are transactional, versioned, and backup before upgrade (`src/main/core/db.ts:262-294`); newer-data is detected and refused safely.
- API keys are safeStorage-encrypted and never exported to the renderer; `credentials.list()` only returns masked hints. `supabaseKey` is the public anonymous key.
- File saves are atomic (`temp` + `fsync` + `rename`, `src/main/editor/files.ts:171-179`).
