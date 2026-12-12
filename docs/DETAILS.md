# Systrail in detail

Systrail checks for changes `git diff` misses. In the project, this includes selected local Git settings in `.git/config` and hook files in `.git/hooks`. Other checks cover shared settings and software on your machine.
For installing and everyday use, see the [README](../README.md).

## Setup details

After updating a source checkout, run `npm install -g .` from that folder again and restart your agent.

`systrail install` adds hooks for detected agents. To choose one, pass `--agent claude|codex|antigravity|gemini`. The installer backs up existing settings before editing them. `systrail uninstall` removes Systrail’s hooks.

| Agent | Settings file | Receipt | File tools logged for writes outside the project | Install guard |
|---|---|---|---|---|
| Claude Code | `~/.claude/settings.json` | yes | Write/Edit tools | yes (asks first) |
| Codex | `~/.codex/hooks.json` | yes | `apply_patch` | no: Codex can't "ask" yet |
| Antigravity (desktop app, CLI unverified) | `~/.gemini/config/hooks.json` | yes | `write_file`, `edit_file` | yes (asks first) |
| Gemini CLI (experimental, untested) | `~/.gemini/settings.json` | yes | `write_file`, `replace` | no: Gemini can only allow/deny |

Codex only runs hooks you have trusted: start Codex once and run `/hooks` to trust them.

A session can stay open after you close its window. A turn-end hook can request a new check while the session is still running. By default (`review-only`), Systrail can open a receipt once per session for a high-impact finding under **Needs review** or a receipt integrity warning. [Automatic opening options](#turning-off-the-automatic-receipt)

On Windows, use Claude Code, Codex or the Antigravity desktop app. The Antigravity CLI uses the same configuration file, but its behavior is unverified. Gemini CLI support is experimental.

On macOS and Linux, start with Claude Code in the terminal. These platforms are in beta. Other agents and desktop apps on these platforms are unverified.

### What install writes

Before changing an existing settings file, `systrail install` copies it to
`<filename>.systrail-backup-<timestamp>` in the same folder. If the file is missing,
Systrail creates it. It replaces its own hook entries and keeps other hooks and settings.

For example, on Windows, `systrail install --agent codex` adds this group to the
`hooks.SessionStart` array in `~/.codex/hooks.json` (or `$CODEX_HOME/hooks.json`).
The path here is an example. The installer uses the location of your copy of Systrail.

```json
{
  "hooks": [
    {
      "type": "command",
      "command": "node \"C:/tools/systrail/bin/systrail.js\" hook start --agent codex",
      "timeout": 600
    }
  ]
}
```

Codex also gets `PostToolUse` for logging and `Stop` and `SessionEnd` for updating the
receipt. Run `systrail hook config --agent codex` to print the hook configuration without
editing settings. On macOS and Linux, the installer uses an absolute path to Node.

### Plugin files in the repository

For 0.1.0, use the CLI and `systrail install` to set up the integrations. The repository also contains experimental plugin files for Claude Code and Codex. The npm package contains the CLI and runtime under `bin/` and `src/`. It omits `plugin.json`, `hooks/`, `.claude-plugin/` and `.agents/`.

If you are testing the repository plugins, use one setup method per agent to avoid duplicate hooks. The [generator](../scripts/plugin.mjs) builds the plugin files from the hook configuration. The [plugin tests](../test/plugin.test.js) check the generated files and paths. They do not exercise a marketplace install.

On a Mac, the hooks call node by its full path (for example `/opt/homebrew/bin/node`), because
apps started from the Dock get a short PATH without Homebrew or nvm. If you move node (a
different nvm version, say), run `systrail install` again.

### Background snapshot on Windows

After a turn or session, the Windows hook asks WMI (`Win32_Process.Create`) to start a hidden Node.js worker for the final snapshot. The worker can finish after the agent exits. If that request fails, Systrail tries a detached child process. See [the worker code](../src/hook.js).

## Usage

### Command reference

| Command | What it does |
|---|---|
| `systrail install` | Install hooks for agents found on this computer and back up their settings. |
| `systrail uninstall` | Remove the hooks. |
| `systrail dashboard` | Open the local session list. |
| `systrail auto-open [never\|review-only\|always]` | Show or change the automatic opening policy. The old `off` and `on` choices mean `never` and `always`. |
| `systrail export [-o file]` | Export all sessions to JSON. Without a file, print the JSON. |
| `systrail import [file]` | Import sessions from JSON. Without a file, open the file picker. |
| `systrail receipt <session folder>` | Rebuild a saved session receipt. |
| `systrail receipt <diff.json> [-o file]` | Render a receipt from a saved diff. |
| `systrail run -- <command…>` | Take snapshots around a command and write a receipt. |
| `systrail snapshot [-o file]` | Save the current state of the places Systrail checks. |
| `systrail diff <before.json> <after.json> [-o file]` | Compare two snapshots. |
| `systrail hook config` | Print hook settings for manual setup. |
| `systrail --help` | Show command usage. |


### Wrap any agent

```sh
systrail run -- claude
systrail run -- codex
```

Systrail takes a snapshot, starts the agent in your terminal, and when it exits takes
another snapshot and writes a receipt to `~/.systrail/sessions/<time>/receipt.html`.
If the agent has Systrail hooks, their file and command events go into the wrapper's receipt.
Without hooks, the receipt contains the snapshot comparison. With `--no-open`, Systrail
prints the receipt path on the summary line and preserves the wrapped command's exit code.

### Claude Code hook mode (what `install` sets up)

When the hooks run, the session folder is `~/.systrail/sessions/<session id>/`. Run `systrail hook config` to inspect the configuration.

- `SessionStart` takes the first snapshot. This can delay the first prompt.
- `Stop` and `SessionEnd` request a background comparison against the first snapshot. If the check fails, look for `error.log` in the session folder.
- The wrapper (`systrail run`) owns both snapshots when it launches an agent with these hooks. The wrapper and the hooks share a session ID.

### Files written outside the project (Claude Code)

A `PostToolUse` hook can log writes and edits reported by supported file tools outside the project folder. Shell commands can write files without a separate file record.

### What the receipt shows

- The verdict counts groups to review. Open a change to see its likely cause and source records.
- **Likely routine** pairs Windows per-user services when the name and recorded settings match apart from the sign-in suffix. Findings without an undo command appear in a separate list when they need review.
- **Show undo** reveals the proposed commands and any permission requirements. One **Copy** action copies the group's script. A partial undo explains what it can restore.
- **Raw records** contains individual observations, including long identifiers and full paths.
- **Commands the agent ran** lists shell commands reported by the hooks. Selected commands are flagged for review.
- **Session details**: agent and version, model, permission mode, project folder, time, Windows build or macOS version.
- **pip origin**: a package installed from a local folder, wheel or git shows `(from …)`.
- **Check coverage** lists completed and skipped checks. A skipped check also appears in the summary.
- Open **Export** in the top bar to copy Markdown, download JSON or print the expanded report to PDF. A `receipt.md` is also saved next to `receipt.html`.

### Turning off the automatic receipt

By default (`review-only`), Systrail can open a receipt once per session for a high-impact finding under **Needs review** or a receipt integrity warning. Medium-impact findings alone stay in the dashboard. `always` opens at the first recorded change or integrity warning, at most once per session. `never` turns off automatic opening. Existing `on` and `off` settings map to `always` and `never`. Use `systrail auto-open` to inspect the current mode. `systrail run --no-open` suppresses automatic opening for that run.

### Dashboard

`systrail dashboard` opens the local session list in `~/.systrail/index.html`. Each session uses the same review groups as its receipt.

- **Unreviewed** opens first and shows sessions with outstanding changes.
- **Reviewed** shows sessions marked reviewed for the current findings.
- **All** also includes sessions with no changes or no end check.

**Needs review** shows the highest-priority finding in each session. Up to five sessions appear at first. Open the next rows for the rest. Windows service rotations appear under **Likely routine** when the session has no findings to review. A session with both stays under **Needs review**. **No automatic undo** links directly to the relevant section of each receipt. The **Changes** column counts the individual observations that remain after your ignores.

Open a session with review findings to inspect and mark it reviewed. For older receipts, the dashboard generates a reviewable copy beside the archived HTML from the saved diff. A previous *Solved* flag alone does not certify that the current findings were reviewed. For sessions without review findings, the dashboard supports individual and bulk marks. Search covers findings, packages, files, commands and folders. Filter by agent or project and use **Changes** to sort inside each group.

**No end check** means Systrail has the "before" list but not the "after" list, so the changes are
not known. Either the session is still running (the receipt is made when the agent stops), or it
ended without Systrail's end hook, for example because the agent was closed mid-task. The row
says how long ago the last command ran.

The warning sign next to a title means the receipt may be unreliable: the tamper check found something; open the receipt to
see what. Run `systrail dashboard` to rebuild the index from saved sessions. The refresh button at the top right (and
coming back to the tab) loads new sessions without reloading the page. It is a plain file, so no
local server or port is involved.

Use the gear button in the dashboard or receipt to set the
theme (System, Light or Dark) and how dates and clock times are shown (automatic from your
browser's language, `31.12.2026 23:59`, `12/31/2026 11:59 PM` or `2026-12-31 23:59`). Both are
remembered in this browser.

Each HTML page embeds the DM Sans font and Lucide icons. A saved receipt can display both offline.
The licenses are in [fonts/OFL.txt](../src/fonts/OFL.txt) and [LUCIDE-LICENSE.txt](../src/LUCIDE-LICENSE.txt).

### Solved and Ignore

Both are for keeping the list short. Neither changes your computer or the saved receipts.

- **Mark reviewed** becomes available after you open each group that needs review. It moves the session to *Reviewed* on the dashboard. You can clear the mark in either view.
- **Ignore** hides matching low- or medium-impact changes in this browser, including matches in older receipts. High-impact changes are ineligible. The rule matches the area, scope and name, so a new version or value can still match.
- Press **Undo** in the confirmation to reverse a new rule. Later, go to **Settings → Ignored changes** and select **Stop ignoring**.

A pattern is offered only after a confirmed new file write in a temporary or cache directory. It matches the same agent, exact parent folder, filename stem (`marker`, `status`, `progress` or `heartbeat`), optional numeric suffix, and `.txt` or `.log` extension. Systrail checks a small, fixed set of status words. Links, executable files, sensitive paths, repeated writes and sessions with recorded permission-changing commands are ineligible. Old receipts and imports without local verification keep the exact-file behavior. The pattern is displayed in Settings. Browser ignores do not change the CLI's automatic opening policy.

Ignored changes use the browser's local storage key `systrail-ignore`. Each entry contains the change title and the time it was ignored.

Solved and Ignore are saved in this browser only (its local storage for `file://` pages), not in
`~/.systrail`. A different browser, a private window or clearing site data starts empty again, and
they are not part of `systrail export`.

### Undo suggestions

Global npm inventories use the prefix observed at session start. A package appearing in
that prefix can have several causes. Systrail offers an uninstall command only when it
also recorded a successful direct npm install naming that package and explicitly targeting
the same prefix. That undo command targets the recorded prefix. Other npm findings and
older receipts without this evidence ask you to check the package manually.

**Show undo** can offer a command for you to review and run yourself. A partial undo covers only part of the change. Other findings have manual steps or no undo suggestion. Read the whole command, including the target and any permission requirements. Systrail displays the suggestion and leaves execution to you.

### Asks first (Claude Code and Antigravity)

The `PreToolUse` hook can ask for confirmation when a supported command or file edit matches a [guard rule](../src/guard.js). Examples include global package installs, startup file edits and changes to services. This covers selected tools and command patterns. The Codex and Gemini integrations do not include this prompt.

### Secrets in commands

Commands are stored with secrets replaced by a short fingerprint (`[hidden 1a2b3c4d]`): known
token formats (OpenAI/Anthropic `sk-…`, GitHub, GitLab, npm, Slack, AWS, Google, JWTs), values of
names like `*_KEY`, `*_TOKEN`, `*PASSWORD*`, `Authorization: Bearer …` and passwords in URLs.
Redaction also covers assignments through `setx` and `SetEnvironmentVariable`, common credential
flags such as `--api-key`, `--token` and `--password`, Basic authorization headers and Google
tokens. The environment, shell startup, autostart, agent config, cron, launchd and systemd checks
also mask secret-looking values. Redaction is pattern-based. Review exports for secrets and
private paths before sharing them.

### Manual

```sh
systrail snapshot -o before.json
systrail snapshot -o after.json
systrail diff before.json after.json -o diff.json
systrail receipt diff.json -o receipt.html
```

`--only npm,pip` limits which collectors run. Run `npm test` for the tests.

## Collectors

| Collector | Command | What it is, and why it matters |
|---|---|---|
| `npm` | `npm ls -g --json --depth=0` | Packages from `npm install -g`. They live in one shared folder for your user and add commands to PATH, so they affect every project, not just the agent's. |
| `pip` | `py -0p`, then `<python> -m pip list --format json` | Python packages. Each Python install has its own list, so we ask the Windows `py` launcher which Pythons exist and list packages in each one. |
| `pytools` | `pipx list --json`, `uv tool list` | Python command-line tools from `pipx install` or `uv tool install`. Each gets its own hidden environment, so a separate `pip list` can miss them, but their commands are on PATH for every project. Not installed counts as "no tools". All systems. |
| `winget` | `winget export --include-versions` | The Windows Package Manager installs apps and tools (Git, Node, VS Code) system-wide. `export` gives clean JSON instead of a table that is hard to parse. |
| `choco` | `choco list -r` | Chocolatey, an older package manager that installs programs for every user on the computer. Not installed counts as "no packages". |
| `scoop` | `scoop export` | Scoop installs command-line tools into your user folder (`~\scoop`) without admin rights. |
| `uninstall` | Registry `…\CurrentVersion\Uninstall` (HKLM, HKLM 32-bit, HKCU) | Programs registered for removal can appear here, including software installed by setup.exe or an MSI. |
| `path` | `reg query HKCU\Environment` and `HKLM\…\Session Manager\Environment` | PATH is the list of folders Windows searches for commands. HKCU is your user's part, HKLM is the machine-wide part. A new folder here means new terminals will run programs from it. |
| `env` | `reg query HKCU\Environment` and the HKLM equivalent | Other environment variables (JAVA_HOME, API keys…). Selected secret-like names trigger fingerprinting. Other values may still be sensitive. |
| `services` | `Get-Service` | Background programs Windows runs, often from boot and with high privileges. A new one keeps running after the session. Running/stopped is ignored because it changes all the time; start type is tracked. Per-user copies that Windows makes again at each sign-in (names like `CDPUserSvc_97e9a`) count as the same service, so a restart during a session is not a change. |
| `tasks` | `Get-ScheduledTask` | Commands Windows runs on a schedule or event (at logon, hourly). Used by updaters, and a classic way to make something run again later unnoticed. Skipped as Windows' own upkeep: tips tasks under `\SoftLanding\` that run no program, and Defender's tasks moving to its new version folder. |
| `ports` | `Get-NetTCPConnection -State Listen` | Network ports a program is waiting on. One still open after the session means a program is still running; `0.0.0.0` means other computers can reach it. |
| `runkeys` | `reg query …\CurrentVersion\Run` and `RunOnce` (HKCU + HKLM), plus both Startup folders (shortcuts shown as the program they open) | Programs Windows can start at sign-in. |
| `defender` | `Get-MpPreference` | Folders, programs and file types Windows Defender skips, and whether real-time protection is on. Without sufficient permissions, the receipt lists this check as skipped. |
| `profile` | PowerShell profile files (5 and 7, your user and all users) | Scripts PowerShell can run on startup. Only line count and a fingerprint are kept. |
| `hosts` | `C:\Windows\System32\drivers\etc\hosts` | Decides where website names point before asking the internet. An entry can send you to a different server or block one. |
| `firewall` | `Get-NetFirewallRule`, ports from the firewall rules in the registry | Which programs may use the network, on which port, and on which kinds of network (private, public, work). A new "Allow" inbound rule means something can be reached from outside; on public networks that includes café and hotel Wi-Fi. |
| `gitconfig` | `git config --global --list` | Global git settings. Some make git run other programs (`core.hooksPath`, `credential.helper`) or send traffic elsewhere (`url.*.insteadOf`). |
| `githooks` | `.git/hooks/*` (not `*.sample`, by content hash) and risky settings in `.git/config` (`core.hooksPath`, `core.fsmonitor`, aliases, filters, credential helpers…) of the project | Local settings can change which programs Git runs. These files are outside the tracked working tree. |
| `agentconfig` | MCP servers (`~/.claude.json` incl. per-project, `~/.codex/config.toml`, `~/.gemini/settings.json`, `~/.gemini/antigravity/mcp_config.json`, `~/.cursor/mcp.json`), Claude Code permission rules, default mode and plugins, Codex approval/sandbox/trust settings, hooks of other tools (Systrail's own are left out), VS Code/Cursor/Windsurf extensions. The collector omits MCP environment values and masks recognized secret patterns in arguments. | An MCP server or hook runs a program whenever the agent starts or uses a tool; an allow rule skips the prompt that would ask you first. |

### macOS

On a Mac, the Windows-only checks above are not run. `npm`, `pip`, `pytools`, `ports`, `hosts`, `gitconfig`,
`githooks` and `agentconfig` work the same way, plus these:

| Collector | Where it looks | What it is, and why it matters |
|---|---|---|
| `brew` | `brew list --versions --formula`, `--cask`, `brew tap` | Homebrew packages and apps. A new tap means software can now come from someone other than Homebrew itself. |
| `apps` | `/Applications` and `~/Applications` (version from each app's `Info.plist`) | Apps dragged in, installed by a `.pkg` or by `brew install --cask`. |
| `launchd` | `~/Library/LaunchAgents`, `/Library/LaunchAgents`, `/Library/LaunchDaemons` | Programs macOS starts by itself: at login, at boot (as root), on a timer or kept running. `brew services start` writes one. The main way software stays running on a Mac. |
| `cron` | `crontab -l` | Commands run on a schedule, even when you are not there. |
| `shellrc` | `~/.zshrc`, `~/.zprofile`, `~/.zshenv`, `~/.zlogin`, `~/.bashrc`, `~/.bash_profile`, `~/.profile`, fish `config.fish`, and the `/etc` versions | Scripts your shell can run on startup. Installers add their PATH here. The receipt shows the lines that were added; lines that look like secrets are hidden first. |
| `path` | `/etc/paths` and `/etc/paths.d/*` | The PATH for all users. |
| `ports` | `lsof -iTCP -sTCP:LISTEN` | Listening ports, as on Windows. |
| `hosts` | `/etc/hosts` | As on Windows. |

For new launchd jobs, `codesign` shows whether the program is signed and by whom
(Apple, a known developer, or "ad-hoc": signed without a developer identity, which is normal
for programs Homebrew builds itself). pip looks for Homebrew and python.org Pythons.

### Linux

On Linux, `npm`, `pip`, `pytools`, `ports`, `hosts`, `gitconfig`, `githooks`, `agentconfig`, `cron` and
`shellrc` work as on macOS (cron also reads `/etc/crontab`, `/etc/cron.d` and the
`/etc/cron.daily` style folders; shell files include `/etc/bash.bashrc` and `/etc/profile.d`),
plus these:

| Collector | Where it looks | What it is, and why it matters |
|---|---|---|
| `apt` | `dpkg-query -W` and `/etc/apt/sources.list(.d)`, or `rpm -qa` and `/etc/yum.repos.d` | System packages. A new source means packages can now come from someone other than your distribution. |
| `snap` | `snap list`, `flatpak list --app` | Apps from Snap and Flatpak. |
| `systemd` | `/etc/systemd/system`, `~/.config/systemd/user`, `/etc/systemd/user`: unit files, `*.wants` links (enabled units) and `*.d` overrides | Services and timers that start by themselves, often as root. `apt install` of a server, `systemctl enable` and install scripts add these. |
| `autostart` | `~/.config/autostart`, `/etc/xdg/autostart` | Programs that start when you log in to the desktop. |
| `accounts` | `/etc/passwd`, `/etc/group` | New user accounts (install scripts add service users) and group members. Being added to `sudo`, `wheel` or `docker` gives admin rights and is rated high. |
| `env` | `/etc/environment`, `~/.config/environment.d/*.conf` | Variables for every login. Secret-looking values are kept only as a fingerprint. |
| `path` | `PATH=` in `/etc/environment` | The PATH for all users. |
| `ports` | `ss -tlnp` (or `lsof`) | Listening ports. Without admin rights, other users' programs (system services) show without a name; the undo step says how to look them up. |

For new services and autostart entries, Systrail asks the package manager whether the
program came from a package (`dpkg -S` or `rpm -qf`). "Not from any package" means it was
put there by hand or by a script.

A collector that fails (tool not installed, wrong system) is recorded as `ok: false` and the
diff marks it `skipped` instead of reporting everything as removed.

## Impact levels

Impact estimates what a change can affect. It does not certify software as safe.

- **high**: autostart (Run keys, Startup folder, launchd, systemd, desktop autostart), scheduled tasks and cron jobs, services, new listening ports, Defender exclusions or real-time protection turned off, firewall rules that let traffic in on public networks, PowerShell profiles and shell startup files, the hosts file, AI agent setup, git hooks. These start or run by themselves, which is how unwanted software usually stays on a computer (MITRE ATT&CK "Persistence").
- **medium**: PATH, environment variables, other firewall rules, global git settings, a new Homebrew tap or software source, user accounts (change what runs, how programs behave or where software comes from), or removed autostart/tasks/services.
- **low**: installed software (npm, pip, pipx, uv tools, winget, choco, scoop, Uninstall keys, Homebrew, apps, apt/dnf, Snap, Flatpak) and files outside the project.

A user added to an admin group (sudo, wheel, docker…) is rated high.

A high-priority indicator belongs to the finding that needs review. Likely routine rotations have their own group.

**Needs review** groups findings that merit attention. A command match can suggest a cause. Other apps or background tasks may also have changed the same setting.

For new or changed autostart entries, scheduled tasks and services, Systrail looks up
the program file they run and whether Windows says it is digitally signed, and by whom
(`Get-AuthenticodeSignature`, read-only; `codesign` for launchd jobs on a Mac; on Linux, the
package the program came from). "Not signed" is not proof of harm, but worth a
closer look.

Download JSON and Print / PDF name the file after the agent and start time,
e.g. `systrail-codex-2026-12-10-2153.json`.

## Snapshot format

```json
{
  "schema": 1,
  "createdAt": "2026-12-10T10:00:00.000Z",
  "platform": { "os": "win32", "release": "10.0.26100" },
  "collectors": {
    "npm":    { "ok": true, "data": { "typescript": "5.7.2" } },
    "pip":    { "ok": true, "data": { "C:\\Python313\\python.exe": { "requests": "2.32.3" } } },
    "winget": { "ok": true, "data": { "Git.Git": "2.47.1" } },
    "path":   { "ok": true, "data": { "user": ["..."], "machine": ["..."] } }
  }
}
```

The diff lists `added`, `removed` and `changed` (version) per collector, plus `totalChanges`.

## Export format

`systrail export` (or **Export shown** in the dashboard) writes one JSON file:

- `format`: always `"systrail-export"`, and `version`: `1`.
- `sessions`: one entry per session, each with `id`, `meta` and `diff`.
- `meta`: what the hook knew at the start: `agent`, `agentVersion`, `model`, `permissionMode`,
  `cwd` (the project folder), `startedAt`.
- `diff`: `before` and `after` (times), `totalChanges`, `platform`, `collectors` (per check:
  `added`, `removed` and `changed`, grouped where a check has groups, or `skipped` with a
  `reason`), `commands` (time, tool and command, with secrets hidden), `programs` (the program
  file and signer for new autostart entries) and `warnings` (from the tamper check).

`diff` is `null` for a session with no end check. `systrail import <file>` adds the sessions to
the dashboard on another computer and rebuilds their receipts.

In this shortened export from a Claude Code session on Ubuntu, the user joined the Docker group.

```json
{
  "format": "systrail-export",
  "version": 1,
  "sessions": [
    {
      "id": "example-session",
      "meta": { "agent": "Claude Code", "agentVersion": "2.1.341", "cwd": "/home/you/example" },
      "diff": {
        "before": "2026-12-11T06:20:37.969Z",
        "after": "2026-12-11T06:20:50.793Z",
        "totalChanges": 1,
        "collectors": {
          "accounts": { "groups": { "added": [], "removed": [], "changed": [{ "name": "docker", "from": "", "to": "you" }] } }
        },
        "commands": [{ "time": "2026-12-11T06:20:46Z", "tool": "Bash", "command": "sudo -n usermod -aG docker you" }]
      }
    }
  ]
}
```

## Troubleshooting

**No sessions after install.** Restart the agent after adding the hooks. In Codex, use `/hooks` in the CLI or **Settings › Hooks** in the app and trust the Systrail hooks if prompted. Run `systrail install` again if you added an agent after setup.

**When no receipt shows up.** Run `systrail dashboard` after a session.

- **Session missing.** Check whether the agent loaded the hooks. Restart the agent after installing them. In Codex, review hook approval under `/hooks` or **Settings → Hooks**.
- **No end check.** The background comparison may still be running, or the session may have ended before the hook fired. Check the session folder for `error.log`.
- **No changes.** The completed checks found no differences. They can miss a change reversed between snapshots.
- **Receipt saved but no tab opened.** By default (`review-only`), Systrail can open a receipt once per session for a high-impact finding under **Needs review** or a receipt integrity warning. Run `systrail auto-open` to check the mode. See [automatic opening options](#turning-off-the-automatic-receipt).
- **A check is skipped:** the receipt's *Check coverage* says which and why. On Windows, Defender
  exclusions need an Administrator terminal.
- **An older receipt shows noise a newer version ignores** (for example dozens of services
  created and removed after a restart): run `systrail receipt <session folder>`. It compares the
  saved snapshots again with the current rules. Both views group routine Windows changes when the snapshots or their original records are available.

## Known limits

- Windows switches a few of its own services (BITS, PcaSvc, Windows Update and similar) between Manual and Automatic by itself. Systrail ignores only that flip for those services; a change to Disabled is outside that filter.

- Gemini CLI hook mode is experimental. The Antigravity CLI uses the same configuration file as the desktop app and is unverified.
- Ports only show programs still listening at the "after" snapshot; a dev server that already stopped is not shown.
- winget `export` only lists packages a winget source knows; the installed-programs check may find additional entries.
- Defender exclusions are only visible from an Administrator terminal.
- PATH entries are kept unexpanded (`%USERPROFILE%\bin`) so the diff shows exactly what was written.
- macOS: login items added in **System Settings > General > Login Items** by an app itself (Apple's newer "background items") are kept in a database only root can read, so they are not seen. Items added as LaunchAgents are.
- macOS: without admin rights `lsof` only sees your own programs' ports. Other users’ processes may be missing.
- macOS: on a Mac without Apple's developer tools, `/usr/bin/git` and `/usr/bin/python3` are stand-ins that pop up an install window, so Systrail skips them (and the git config check) there.
- Linux: only the files and folders above are read; changes made directly in `/etc` (an nginx config, say) only show up through their effect (a port, a service).
- Requires Node.js 20 or newer.
