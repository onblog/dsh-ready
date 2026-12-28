# DSH Ready — design

## Background

DeepSeek Harness (`dsh`) is only reachable through the CLI (`dsh web`). Anyone who
does not live in a terminal has to install Node, remember commands, pick a port and
clean up leftover processes. DSH Ready puts seven operations into one small Electron
window: **install, start, stop, status, logs, upgrade, uninstall**.

Deliberate non-goals: no plugin management, no MCP/skills UI, no multiple instances,
no custom DSH UI. It starts the official web UI and shows it in its own app window;
the system browser stays a one-setting alternative. Exactly one DSH instance is managed
at a time.

## Flow

1. App start → a light boot overlay with a spinner until local state (runtime, DSH
   install, process status) is read, then fades out. The registry's latest version is
   fetched in the background and never blocks the first paint. Closing the window
   only hides it; the app and DSH keep running, and the menu-bar icon (or reopening the app)
   restores the window.
2. Environment → the login shell environment (`$SHELL -ilc 'env -0'`) is merged into
   the process environment. An app launched from Finder only inherits launchd's
   minimal environment, so API keys, proxies and `PATH` from `~/.zshrc` would
   otherwise be missing. `HOME`, `USER`, `SHELL`, `TMPDIR`, `PATH`, `DSH_HOME` always
   come from the app; terminal/session variables (`TERM*`, `ITERM_*`,
   `DSH_SESSION_ID`, `DSH_WEB_URL`, …) are never copied back; `PATH` is the union of
   shell and app values. dsh, npm and pnpm inherit this environment.
   Set `DSH_READY_SKIP_SHELL_ENV=1` to skip it.
3. Detect DSH → use the `dsh` already installed in the user environment (npm global,
   Homebrew, nvm, …). There is no app-private copy.
4. Port → default 3080, editable in the UI and persisted; starting always uses it.
5. External instance → scan the system for `dsh web` processes every 4 seconds, but
   only accept one listening on the **target port**. When found, the status becomes
   "running (external)" and the user can stop it or take it over. DSH on other ports
   is never touched. If a DSH started by this app exits unexpectedly, a new `dsh web`
   on the same port within two minutes is treated as its own restart and taken over
   automatically. Later instances also qualify when they inherited the
   `DSH_READY_OWNER` environment marker written at launch (readable on POSIX). Exits
   caused by an explicit stop, restart, upgrade or quit never trigger this. A candidate
   must stay visible for 15 seconds before the automatic takeover runs:
   dshmarket's restart helper watches the port for 8 seconds before accepting a
   replacement, and killing that replacement sooner makes the helper start a recovery
   page on the same port. Automatic takeover runs the same flow — stop the replacement,
   wait for the port, start from the app — so the new process gets the current token
   and logs. The readiness probe also requires the listening port to belong to the
   child this app just started, not to any other HTTP page.
6. Runtime → read Node/npm from the login shell and log both versions. When Node is
   missing, older than 22.18 or ships without npm, never modify the user's environment;
   direct the user to the English Node.js download page for manual installation.
7. Install → `npm install -g @deepseek-ai/dsh@<version>` into npm's default global
   prefix (writable for nvm/Homebrew user-level Node). No `--prefix`, no sudo.
8. Start → `dsh web --no-open --port <port>`; a busy port is reported as an error
   instead of being silently shifted. Parse the tokenized URL from the logs; starting
   never opens anything, and **Open DSH** decides between the app window and the browser.
9. Running → stdout/stderr stream into the log panel and to disk; status combines
   process liveness with an HTTP probe.
10. Stop → SIGTERM the process group, SIGKILL after a timeout; the app stops DSH on
    quit as well.
11. Upgrade → versions only appear in the install/upgrade flows. An upgrade is a plan
    followed by execution:
    - **Plan**: check every installed third-party plugin's DSH compatibility before
      touching anything: `peerDependencies` on `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*`
      and `engines.dsh` (internal packages release in lockstep with the main package).
      Optional peers are advisory — a mismatch keeps the plugin as is and marks it;
      only a required mismatch triggers an upgrade. If the current version already
      fits, keep it; otherwise find the highest version of the plugin that fits the
      target. Missing versions, git/local-path installs, or a missing pnpm are
      blockers: report them, change nothing.
    - **Forced upgrade**: when incompatible plugins exist (and pnpm is available) the
      UI offers "Force upgrade": stop the instance → `dsh plugin --profile web remove
      <incompatible plugins…>` → `npm install -g @deepseek-ai/dsh@<target>` → upgrade
      the plugins that do fit. The uninstall list is written to the console log line
      by line; an uninstall failure aborts the upgrade so DSH is never left on the
      target version with an old, incompatible plugin still installed.
    - **Show commands**: on success, list the DSH upgrade command and every plugin
      upgrade command with versions.
    - **Execute**: stop the instance (app-started or external), run
      `npm install -g @deepseek-ai/dsh@<target>` into npm's default global prefix,
      then `dsh plugin --profile web add <pkg>@<ver> …`.
      Every failure is logged explicitly.

## IPC API

The main process and the renderer talk over Electron IPC; events flow one way via
`dsh:event`.

### `state:get`

No request payload. Response fields:

| Field | Meaning | Values |
| --- | --- | --- |
| status | current state | not-installed / stopped / external / starting / running / stopping / restarting / installing / upgrading / uninstalling / takingover |
| external | instance on the target port started elsewhere | `{ pid, port, url }` or null |
| targetPort | target port (editable, default 3080) | 1–65535 |
| dshVersion | active version | semver or null |
| dshSource | where it comes from | app / system / null |
| systemDshVersion | system-installed version | semver or null |
| latestVersion | registry latest | semver or null |
| port | listening port for this run | 1–65535, null when stopped |
| url | access URL | http URL or null |
| pid | DSH process id | positive integer or null |
| runtime | runtime source | system / missing |
| nodeVersion | Node version | e.g. v22.20.0 or null |
| theme | theme mode (never follows the OS) | dark / light |
| lang | resolved UI language | zh / en |
| busy | install-class operation in progress | true / false |

### `versions:list`

Every call fetches the installable versions from the registry again (no in-process cache, and
`Cache-Control: no-cache` so a CDN cannot return an old packument). The renderer calls it each
time the install/upgrade flow opens or the version dropdown expands — the upgrade flow builds
its plan only after the fresh list arrives. A changed `latest` also updates `state.latestVersion`
and broadcasts the state.

| Field | Meaning |
| --- | --- |
| latest | latest version |
| tags | dist-tags, e.g. `{ latest, next }` |
| versions | installable versions, newest first, at most 40 |

### `dsh:install`

`{ version }` — a version or dist-tag, defaults to `latest`. Response `{ ok, message }`;
progress streams through `dsh:event`.

### `upgrade:plan` / `upgrade:apply`

`upgrade:plan` takes `{ version }` (defaults to registry latest) and returns
`{ ok, message, plan }`, where `plan` carries `ok`, `currentDsh`, `targetDsh`,
`dshSource`, `profile` (always `web`), `plugins[]` (`name`, `current`, `next`,
`action` = upgrade/keep/blocked, `verified`, `note`, `reason`), `blockers[]`,
`incompatible[]` (the blocked plugins a forced upgrade would remove), `forceable`
(true when incompatible plugins exist and pnpm is available), `commands[]`,
`dshArgs[]` and `pluginArgs[]`.

`upgrade:apply` takes the plan object and executes stop → DSH upgrade → plugin
upgrade in that order.

`upgrade:force` takes a plan whose `forceable` is true and executes stop → remove
`incompatible` plugins (the uninstall list is logged) → DSH upgrade → upgrade the
compatible plugins.

### `dsh:uninstall`, `dsh:start`, `dsh:stop`, `dsh:takeover`, `dsh:open`

- `dsh:uninstall` confirms four steps in the in-app dialog, then runs stop →
  remove plugins → clean profile → remove DSH. User data in `~/.dsh` is kept.
- `dsh:start` → `{ ok, url }`.
- `dsh:stop` → `{ ok }`; stops the app-started instance or the accepted external one.
- `dsh:takeover` → `{ ok, url }` or `{ ok: false, cancelled }`; confirms the PID and
  port, stops the external process, waits for the port, then restarts from the app.
  When a DSH that this app started restarts itself (its process exited unexpectedly
  and a same-port instance appeared), the main process runs the same flow without a
  confirmation dialog; the status briefly becomes `takingover` and the log records
  the automatic takeover.
- `dsh:open` opens the current token URL according to the persisted **open target**:
  the app window (default) or the system browser.

### App window

A single `BrowserWindow` loads the token URL. It is deliberately independent of the
launcher window and of the DSH process:

- Closing it only closes the view; the managed DSH keeps running.
- Stopping DSH leaves the window in place and appends "· 已停止" to its title (the page
  itself already shows "重新连接中..."). The suffix is stripped again once DSH is running.
- DSH prints a fresh token every start, so a restart reloads the existing window to the
  new URL. The window is never recreated for that.
- On macOS the window uses a hidden title bar (`hiddenInset`) so the web UI reaches the
  top edge; the traffic lights float over the sidebar. Injected CSS shifts the
  "deepseek HARNESS" wordmark clear of them (the whale mark gives way to the controls),
  turns the sidebar brand row and the web header into drag regions, and restores the
  original wordmark in fullscreen, where the traffic lights disappear. Windows / Linux
  keep the native title bar. The class suffixes used by the CSS come from DSH's CSS
  modules; if they change, the rules stop applying without breaking the page.
- Geometry is remembered in `app-window.json`, clamped to a display that still exists.
- External links and `window.open` go to the system browser; navigation stays on the
  local DSH origin. Downloads save to the Downloads folder without a native save dialog.
- The app window has find: `Cmd+F` (`Ctrl+F` on Windows / Linux) opens a bar in the top-right,
  `Enter` / `Shift+Enter` and the arrow buttons step through matches, `Esc` or the close button
  dismisses it; the count updates as you type and the bar is bilingual. The bar is **not** DOM
  injected into the DSH page: Chromium's `findInPage()` moves focus to the matched text, which
  would immediately blur a same-page input, and restoring focus clears the find session (so
  "next" would always stay at 1). It is a 340×40 transparent `WebContentsView`
  (`setBorderRadius(10)` for the rounded corners) with its own webContents; `findInPage()` only
  touches the DSH page, so the caret stays in the bar, stepping works, and DSH's CSP and global
  key handling cannot interfere. Only the latest request's results are forwarded (by
  `requestId`); the bar is repositioned on resize/fullscreen and closes on window hide, full
  navigation, or a DSH restart.
- The window title still carries "· 已停止" for Mission Control, but the hidden title
  bar no longer renders it; DSH's own "重新连接中..." is the in-window signal.
- The launcher never auto-opens this window. **Open DSH**, the tray menu, and a tray/Dock
  click or second launch while DSH runs with the app target selected create and focus it.
  Once **Open DSH** hands over (app window and browser targets alike), the launcher hides
  itself rather than closing: DSH keeps running, and the tray menu's "Show main window" or
  the Dock icon brings the control panel back.

### `dsh:restart`

No request payload; response `{ ok, url }`. Stops the current instance (app-started or the
accepted external one) and starts it again with the current settings, so launch-time settings
(prevent idle sleep, proxy, extra arguments) take effect right away. The status shows
`restarting` meanwhile.

### `log:get`, `log:clear`, `port:set`, `app:quit`, `lang:set`, `theme:set`

`log:get` → `{ lines }` (last 2000 lines); `log:clear` → `{ ok }`.
`port:set` takes `{ port }` and is refused while running; the new port is persisted to
`settings.json`. `app:quit` stops a managed DSH and quits — no confirmation step.
`lang:set` takes `{ lang }` and returns the resolved language; `theme:set` takes
`{ theme }` and persists it. Only `light` / `dark` are accepted; any other value
(including a legacy `system`) falls back to `dark`.

### `app:info`, `app:auto-launch`

`app:info` → `{ version, site, github, developer, autoLaunch, dock, preventSleep }`, where
`autoLaunch` is `{ supported, enabled }` and `supported` is true only in the installed macOS /
Windows build; `dock.supported` and `preventSleep.supported` are true on macOS only (the
latter also needs `/usr/bin/caffeinate`).
`app:auto-launch` takes `{ enabled }`, calls `app.setLoginItemSettings({ openAtLogin })` and
reads the real state back → `{ ok, supported, enabled }`. Unsupported platforms return
`ok: false` with a message, and the result is written to the app log.

### `settings:get`, `settings:set`

`settings:get` → `{ port, openTarget, showTray, showDock, preventSleep, telemetry,
autoUpdateCheck, npmRegistry, proxy, dshArgs }`.
`settings:set` takes any subset of those fields → `{ ok, settings, dropped, restartRequired }`,
where `dropped` lists the launch-argument tokens the whitelist refused and `restartRequired`
reports that a running app-managed DSH must be restarted before the new `preventSleep` value
applies. Values are normalised before writing: `proxy` via `normalizeProxy` (illegal input
becomes empty), `dshArgs` via `parseDshArgs` (drops `--port` and other non-whitelisted tokens),
booleans only accept `true` / `false`, `openTarget` only `app` / `browser`; `preventSleep` is
written on macOS only. A changed
`npmRegistry` clears the registry cache and re-reads the latest version. Port, theme and
language keep their own `port:set` / `theme:set` / `lang:set` channels.

### Event `dsh:event`

`{ type: 'log' | 'state', line?, state? }` — a log line or a full state snapshot.

## UI language

Simplified Chinese and English, defaulting to the system locale (anything `zh` counts
as simplified).

- Resolution order: `settings.json` language → `app.getLocale()`; the result is
  exposed as `state.lang` and drives `renderer/i18n.js` (`t(key, params)`).
- Main-process messages live in `electron/i18n.mjs` (`mainT`) with the same `msg.*`
  keys as the renderer, so both sides stay in sync.
- Every confirmation and prompt is drawn in-app (`showModal`); no native `dialog`.
- The language button is the leftmost header action and shows `中文` / `EN`.
- Structured upgrade results (`plan.plugins[].detail`) are formatted by the renderer
  in the current language; the main process returns no baked-in Chinese reasons.
- Console output and commands stay verbatim (dsh / npm / pnpm output is not translated).

### Application menu

The native menu bar is built in the main process from the same `resolveLang()` as the
window, so its labels follow Settings → Language rather than the OS locale. macOS: the
app menu holds About, Open Main Window, Open DSH, Services, Hide/Quit; File holds Close;
Edit, View and Window keep their roles. Windows/Linux: File holds Open Main Window,
Open DSH, Close and Quit, with About under Help. "Open DSH" is disabled until a token URL
exists and follows the open target. The menu is rebuilt only when the language or the
running state changes, so a tray/window click never rebuilds it.

## Whale-girl animation

State → animation mapping (bundled assets):

| Animation | File | Trigger |
| --- | --- | --- |
| idle breathing | `idle` | not-installed |
| sleeping | `sleepy` | stopped |
| busy | `busy` | starting / stopping / restarting / installing / upgrading / uninstalling / takingover |
| floating steps | `running` | running |
| looking around | `look` | external |
| wave | `happy` | clicking the whale girl (2s, then back) |
| celebrate | `celebrate` | successful action (2.2s) |
| sigh | `sad` | failed action (2.2s) |

Two `<video>` layers cross-fade so state changes never flash black; the static image
stays visible until the first frame is decoded. Under
`prefers-reduced-motion: reduce` only the static image is shown and no video is
loaded. Videos are VP9 with alpha (640×360) cropped into an 86×86 area.

## Settings sheet and updates

- The header holds four icon-only buttons, always in this order: language, theme, settings,
  quit. No text labels, so the bar stays one row at 468px; the meaning lives in `title` and
  `aria-label` (e.g. "Switch theme · Light"). The theme icon shows the theme it switches to, and
  the language icon is always the "文A" glyph pair — never `EN` / `中文` text, never a globe.
- Language and theme icons toggle on click and share one state with the settings sheet, where
  segmented controls target a value directly.
- "Settings" is an in-app panel reworked from the old About dialog: app icon, name, version,
  then a single developer line (👤 Martin · ✉ email · GitHub · website, 10.5px, clickable,
  never wrapped), three groups of settings, and a "Buy me a coffee" button at the bottom.
  Licence and commercial-licensing copy are no longer shown.
- Settings groups (fixed order):
  - **General**: launch at login, DSH port, open target (app window / browser), system tray icon, Dock icon, prevent idle sleep, theme, language.
  - **Network**: npm registry (auto / official / mirror), HTTP(S) proxy, extra DSH arguments.
  - **Privacy & updates**: anonymous launch report, daily update check, manual check button, system permissions (macOS only).
- The port has exactly one entry point: the "DSH port" row in the sheet. The main window shows it
  read-only (a `span`, no longer a button); the field is locked with a note while DSH is running or
  an external instance is detected.
- Launch at login: a custom `role="switch"` button backed by `app.setLoginItemSettings`.
  Installed macOS / Windows builds only; Linux and development mode disable it with a note.
- Open DSH in: app window (default) or browser. This only controls what **Open DSH** does.
  Starting DSH never opens anything; `--no-open` is always passed so DSH cannot open a
  second surface. The old `openInBrowser` switch is migrated: `true` becomes `browser`,
  everything else becomes the new `app` default.
- System tray / menu-bar icon: on by default, switchable off from the sheet (switching off destroys
  the icon instead of leaving a gap). The menu holds "Open DSH", "Show main window" and "Quit";
  "Open DSH" is enabled only while DSH is running and follows the open target. The tooltip and
  menu labels follow the language switch.
  - **macOS uses a monochrome template image** — `renderer/assets/trayTemplate.png` at 18pt plus the
    matching `@2x` at 36pt, both rasterised from one drawing, with `setTemplateImage(true)` so the
    system tints it for a light or dark menu bar. The artwork is DSH's own whale mark (`FISH_LOGO_PATH`
    from `@deepseek-ai/dsh-client-ui-primitives`, viewBox 23.16×17.04) — not a hand-drawn glyph, and
    never the colour app icon `.resize()`d: an illustration at 16–18px turns into a smear, and
    `resize()` also drops the `@2x` representation and leaves a 1x bitmap to be upscaled on Retina.
    `nativeImage.createFromPath()` picks up the `@2x` sibling automatically, so no scaling happens here.
  - **Windows / Linux keep the colour icon** (`app-icon.png` downscaled to 16px).
  - **One click goes to the workspace in app mode**: when DSH is running and the app target
    is selected, the tray/Dock click opens or focuses the DSH window and leaves the launcher
    alone; in browser mode or while stopped it brings the launcher. The tray menu's "Show
    main window" is the explicit way back to the control panel. The tray never opens a
    browser tab. `double-click` is deliberately not bound. On macOS an attached
    `setContextMenu` menu pops on *any* click and swallows that first click, so the menu is
    pushed with `popUpContextMenu` on the right button only and the left click stays with
    `click` -> the preferred surface.
- Dock icon (macOS only): **off by default** — the launcher lives in the menu bar and keeps the Dock
  free; on Windows / Linux the row is not rendered at all (`row[hidden]`, out of the tab order). The switch calls
  `app.dock.hide()` / `show()`, compares against `isVisible()` first and re-checks 1.1s later, because
  Electron documents `dock.hide()` as a no-op when another call happened within a second (otherwise a
  quick double-toggle leaves the Dock out of sync with the setting). With the Dock hidden macOS treats
  the process as an accessory app (`lsappinfo` reports `type="UIElement"`), so restoring the window
  from the menu bar also calls `app.focus({ steal: true })`. **The tray and the Dock can never be off
  together**: they are the only two ways back to the launcher, so the main process refuses the second
  "off", the switch snaps back and the sheet says why. If a start-up read sees both `false` (settings
  written by an older build or edited by hand), the tray is restored so no icon-less process is left
  running.
- npm registry: `auto` keeps the original two-registry speed test; `official` / `mirror` pin one and
  skip the test. Switching clears the registry cache and re-reads the latest version.
- HTTP(S) proxy: written only into the npm / DSH child environment (`HTTP_PROXY`, `HTTPS_PROXY`,
  `ALL_PROXY`, `NO_PROXY`); the app's own version and update requests stay direct (stated in the UI).
- Proxy normalisation: `host:port` and `http(s)://host:port` are accepted; any other scheme (socks)
  is refused; a single-label host (`http`, `proxy` — usually a half-typed value) must carry an
  explicit port, while IPv4 / dotted names / localhost / IPv6 may omit it; the port must be 1–65535.
- Prevent idle sleep (macOS only): **on by default** — the launch is wrapped in `caffeinate -i`,
  so idle sleep (short of closing the lid) no longer interrupts a running session. On Windows /
  Linux the row is not rendered at all: a switch that can never be flipped is noise.
  The value is read when DSH is spawned, so a toggle is written immediately and, when an
  app-managed DSH is running, the main process answers `restartRequired: true`; the sheet then
  raises the in-app confirm dialog — "Restart now" runs `dsh:restart` (stop → start, status
  `restarting`), while cancelling keeps nothing: `preventSleep` is rolled back and focus returns
  to the switch. With DSH stopped the value is saved silently and applies on the next start.
- An invalid proxy never overwrites a working one: `settings:set` answers
  `ok:false, invalid:'proxy'`, the field is highlighted and the typed text is kept, instead of the
  earlier behaviour that normalised it to an empty string and silently cleared the stored proxy.
- The proxy does not hot-apply to a running DSH (it is injected when the child is spawned), so the
  row says "restart DSH to apply" after saving.
- Extra DSH arguments: split on whitespace, every token checked against a flag/value whitelist and
  never passed to a shell; `--port` / `-p` are dropped because the port setting owns that, and the
  dropped tokens are shown inline.
- Launch reporting and the daily update check have separate switches: the first covers `/api/ping`,
  the second the once-a-day `/api/release`; the manual check always works. The
  `DSH_READY_NO_TELEMETRY=1` environment variable remains the hard kill switch.
- The automatic check no longer runs only at launch: the 4s status poll asks whether a day has passed
  since the last successful check (`updateCheckDue` is the single rule, shared by the scheduler and
  `checkUpdate`), so an app that never quits still notices a release. `lastUpdateCheck` is written only
  after a finished check: a failure does not spend the day's quota, and failed attempts back off an
  hour instead of hitting the site on every poll.
- A new version is **never** sent to the browser: the main process picks this machine's installer
  from the manifest's `size` / `sha256`, downloads it into the system Downloads folder with four
  parallel Range requests, writes `<name>.part`, and only renames it after both the length and the
  sha256 verify (`DSH_READY_DOWNLOAD_DIR` exists for tests only). The launcher may stay hidden while
  this runs; `update-progress` drives the status line, and only completion brings the window forward
  with the install / show in folder / later dialog. The tray says "Update vX available — download"
  while downloading and "Install update vX" once ready, and reopens the dialog on click. "Install now"
  uses `shell.openPath` (dmg → mounted by the OS, exe → NSIS), "Show in folder" uses
  `shell.showItemInFolder`, and "Later" only closes the dialog. A platform with no published installer
  (Linux) gets an inline notice, never a browser.
- System permissions (**macOS only**; the row is not rendered on Windows / Linux): it copies the
  update row — "2/3 granted" under the label, a "Check" button on the right. The button stacks one
  more in-app report over the sheet: permission name and purpose on the left, one state chip in the
  middle, "Open Settings" on the right. The chip is a drawn glyph (tinted disc plus a check or a
  warning triangle), never an emoji — granted uses `--ok`, missing uses `--warn`, and three meter
  segments at the top map one-to-one to the three rows. "Open Settings" is an
  `x-apple.systempreferences:` deep link straight into `Privacy_Accessibility` /
  `Privacy_ScreenCapture` / `Privacy_AllFiles`.
  No probe may raise a system dialog — the sheet re-runs them on every open, so a prompting probe
  would greet the user with the same alert each time. Accessibility uses
  `systemPreferences.isTrustedAccessibilityClient(false)`, Screen Recording
  `getMediaAccessStatus('screen')`, and Full Disk Access is proven by reading a TCC-protected file
  and matching the real SQLite header (on macOS 15 a denied read returns EOF instead of throwing, so
  "it did not throw" is not a grant).
- **App Management (`kTCCServiceSystemPolicyAppBundles`) is deliberately not in the list.** It has no
  preflight API, and every operation that would prove it (`chmod`, writing inside another `.app`)
  raises the TCC prompt; the only remaining source is the TCC database, and on macOS 26 that database
  holds no record of the service at all — measured on this machine through the running app's own
  inspector with Full Disk Access granted: six services (Accessibility, DeveloperTool, ListenEvent,
  PostEvent, ScreenCapture, SystemPolicyAllFiles) and no per-user TCC database any more. A row that
  can only ever answer "cannot tell" is noise inside a health indicator, and the launcher does not
  modify other app bundles. It comes back when a feature actually modifies another app — the system
  asks at that moment, which is a real trigger.
- The report re-checks at three moments: when the sheet opens, on "Check again", and whenever the
  window regains focus. System Settings is a separate app, and coming back is exactly when the answer
  changes, so the user never has to press the button just to refresh.
- Network resilience (learned on a slow dual-stack home network): the two requests the app makes
  itself (`/api/ping`, `/api/release`) share a 15s timeout plus one retry, and the DNS result order
  is pinned to `ipv4first` at module load. On such networks an AAAA record is often a blackhole:
  Chromium falls back to IPv4 via Happy Eyeballs (the same machine finished a `curl` in ~4s) while
  Node's `fetch` never connects and dies on the timeout — which reads as "the browser can download,
  but checking for updates fails".
- Failures now say why instead of one generic "check failed": no site address baked in (build without
  `SITE_URL`), disabled by an environment variable, unreachable network (with the error code, e.g.
  `ETIMEDOUT`), or a server error (with the HTTP status). The same line goes to the log panel.
- Every control is custom-drawn (button + `aria-checked`, styled text fields); native `select`,
  `checkbox` and browser dialogs are never used.
- Focus rings only appear for keyboard input: after a tray click brings the window back, Chromium
  restores focus to the header icon that was clicked last and paints its `:focus-visible` ring, which
  reads as the language button lighting up on its own. The renderer tracks the input modality —
  `keydown` marks keyboard, `pointerdown` marks pointer — and on a window `focus` in pointer modality
  it blurs whatever holds focus inside `.bar`; fields elsewhere keep their focus, and keyboard
  navigation still shows rings. `scripts/probe-focus-ring.mjs` pins this behaviour over CDP
  (pointer refocus -> focus returns to `body`, keyboard refocus -> the button keeps focus).
- All external links go through the main process (`app:open-external`) with an allowlist of the
  site, the repository, the developer profile, the developer email, and the two exact Node.js
  download paths (`/zh-cn/download`, `/en/download`).
- A newer version opens an in-app confirm dialog, then the system browser on the download page.
- The sheet is 400px wide with `max-height: calc(100vh - 44px)` and scrolls internally, so the
  window keeps its size.

## Platforms and builds

macOS Apple Silicon (arm64), macOS Intel (x64) and Windows (x64).

| Artifact | Command | Notes |
| --- | --- | --- |
| `dsh-ready-1.3.1-arm64.dmg` | `npm run dist:mac:arm64` | Apple Silicon |
| `dsh-ready-1.3.1-x64.dmg` | `npm run dist:mac:x64` | Intel; cross-builds on Apple Silicon |
| `dsh-ready-1.3.1-x64.exe` | `npm run dist:win` | NSIS; cross-builds on Apple Silicon |

- Cross-builds download the matching Electron build; Intel/Windows packaging works on
  an Apple Silicon Mac without Wine.
- macOS builds are signed in an `afterPack` hook (electron-builder's `identity` stays null)
  with a **stable self-signed identity**, created once per build machine by
  `scripts/create-signing-identity.sh`, and fall back to ad-hoc (`--sign -`) when that identity
  is absent. The choice is not cosmetic: ad-hoc signing yields a designated requirement of
  `cdhash H"…"` and nothing else, which is a *different code identity on every build*, and macOS
  keys TCC grants on exactly that requirement — so each release would arrive as an unknown app
  and silently lose the user's Accessibility / Screen Recording / Full Disk Access grants while
  System Settings kept showing the stale row as on. The self-signed identity yields
  `identifier "com.onblog.dsh-ready" and certificate leaf = H"…"`, which survives rebuilds.
  Builds print the resulting requirement, so a regression back to ad-hoc is visible in the log.
  Neither identity is notarized, so a quarantined copy is still blocked once by Gatekeeper:
  allow it in System Settings → Privacy & Security, or clear it with `xattr -cr`.
- On Apple Silicon without Rosetta, the legacy NSIS bundle is an x86_64 `makensis` and
  cannot run, so `electron-builder.config.mjs` pins `toolsets.nsis = '1.2.1'`
  (unified bundle with a native arm64 entrypoint).
- All three platforms only detect Node/npm in the user's environment and never install
  or modify them. A missing or unsupported runtime shows the localized official Node.js download link.
- All three platforms share `electron/` and `renderer/`; platform differences are:

| Capability | macOS | Windows |
| --- | --- | --- |
| Detect external instance | `ps` + `lsof` | `netstat -ano`, `powershell Get-CimInstance` |
| Stop instance | process group SIGTERM, then SIGKILL | `taskkill /PID <pid> /T /F` |
| Plugin upgrades | pnpm | pnpm.cmd |

## Logging and monitoring

- dsh output is written line by line to `<userData>/logs/dsh.log`; the file rotates to
  `dsh.log.1` at 5 MB.
- An in-memory ring buffer keeps the last 2000 lines; the UI renders at most 600.
- Install, upgrade, uninstall and Node installation share the same log channel.
- Upgrade checks log the number of plugins inspected and the verdict, plus the
  removable count when a forced upgrade is possible; execution logs every command,
  exit code and plugin result; a forced upgrade prints each plugin's name, version
  and incompatibility reason before removing it.
- Start, ready, stop, crash and start-timeout each write an explicit line so a
  non-developer can tell where it failed.
- External detection polls every 4 seconds and only pushes real changes; a failed
  probe keeps the previous result.
- Hiding the window logs how to restore it and where the real quit button is.
- Startup logs the shell-environment result (variable count, elapsed time, proxy
  presence) plus the node and npm versions — including when either is missing —
  without printing any variable value.

## Website (dsh.wordtk.com)

- **Static first.** `site/public` holds the HTML/CSS/JS and images; the asset layer
  answers those requests without a Worker invocation. Only `/api/*` runs
  `src/index.js`.
- **One theme.** The site lives in the whale-blue palette and has no light/dark
  toggle: a second palette dilutes the "one lamp in the deep sea" look.
- **Downloads.** `/api/release` exposes the R2 manifest (version, sizes, URLs);
  `/api/download?arch=` streams the object with Range support so the browser can
  fetch 8 chunks in parallel and show real progress.
- **Anonymous counts.** `/api/visit` stores a random device id, the UTC date, the page
  path and Cloudflare's coarse geo. KV deduplicates a device per day, so reloads do
  not inflate UV and D1 writes stay cheap. `/api/stats` returns aggregates only.
- **Data model.** `ready_launches` in the `common` D1 database (device id, UTC date,
  version, country/region/city), the `dsh-ready/` key prefix in the `common` R2
  bucket, and the `common` KV namespace for the release-manifest cache.
- **App-only statistics.** The website never reports page views or downloads. The
  desktop app sends one anonymous launch signal (`/api/ping`) and the stats page is
  built from those rows only: totals, a world map with city detail, and a 14-day chart.

## Open items

- The Windows installer is packaged and inspected on macOS (PE x86-64, asar, NSIS
  output) but the start/stop/upgrade flow has not been exercised on real Windows.
- Windows does not read the login shell environment; it inherits the system
  environment.
- Reading the shell environment relies on `$SHELL -ilc` (100–400 ms on this machine);
  `DSH_READY_SKIP_SHELL_ENV=1` skips it.
- The whale-girl illustration is provided by the project author and should be
  replaced with owned or licensed artwork before redistribution beyond this project.
- A busy port is reported, never auto-shifted, so the address on screen is real.
