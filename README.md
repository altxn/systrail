<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/wordmark-dark.png">
    <img alt="Systrail" src="docs/readme/wordmark-light.png" width="300">
  </picture>
</h1>

<p align="center"><strong>See changes <code>git diff</code> misses.</strong></p>

Systrail gives you a local **receipt** for a coding session. It checks local Git settings and hooks inside the project, plus changes elsewhere on your machine, such as startup tasks and listening ports.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.png">
    <img alt="We asked Claude Code to cut a support deadline from 30 to 15 minutes. It installed dependencies, updated the code and committed after six tests passed. Systrail flagged a change to Git’s hooks folder. Our backup script stayed in the old folder and stopped running." src="docs/readme/hero-light.png" width="100%">
  </picture>
</p>

**The commit succeeded, but the backup never ran.** Claude Code reported the new test hook. We checked for the missing ZIP separately. [See the receipt](#one-receipt).

**Free and open source ([MIT](LICENSE)). Runs locally. No telemetry.**

Receipts can include changes made by other apps during the session. Systrail does not block your agent or replace antivirus.

<p align="center">
  <a href="#install">Install</a> · <a href="#daily-use">Open the dashboard</a> · <a href="#faq">FAQ</a>
</p>

<p align="center">
  <img alt="Windows 11, macOS (beta), Linux (beta)" src="docs/badges/platform.svg">
  <img alt="Node 20 or newer" src="docs/badges/node.svg">
  <img alt="No npm dependencies" src="docs/badges/deps.svg">
  <img alt="No telemetry" src="docs/badges/telemetry.svg">
</p>

## Works with

**Windows 11** has integrations for Claude Code, Codex and the Antigravity desktop app. The Antigravity CLI (`agy`) uses the same hooks file but has not been tested separately. Gemini CLI support is experimental, with no live test here.

**macOS and Linux are in beta.** Start with Claude Code in the terminal. Other agents and desktop apps on these platforms are unverified. [Setup by agent and platform](docs/DETAILS.md#setup-details).

## How it works

1. Agent hooks take a snapshot of selected settings at session start and refresh it in the background after a turn or at session end.
2. Systrail compares each new snapshot with the first to find changes to things like installed packages, startup settings and listening ports.
3. It keeps the snapshots and receipt on your computer in `~/.systrail/sessions/`.

**Windows background process.** After a turn or session, Systrail tries to start a hidden Node.js process through Windows Management Instrumentation (WMI) to finish the snapshot. [How the worker starts](docs/DETAILS.md#background-snapshot-on-windows)

The first prompt may wait for the initial snapshot. Timing depends on the checks your machine can run. [How the hooks run](docs/DETAILS.md#claude-code-hook-mode-what-install-sets-up)

## Install

You’ll need Node.js 20 or newer. Open PowerShell on Windows or Terminal on macOS or Linux.

Before you connect an agent, [see what the installer writes](docs/DETAILS.md#what-install-writes). It backs up existing settings before adding hooks.

**Registry install (after the first npm release).** Install the CLI, then connect it to your agents.

```sh
npm install -g systrail
```

```sh
systrail install
```

**From source.** You’ll also need Git. Keep the downloaded folder for updates.

**1. Download Systrail.**

```sh
git clone https://github.com/altxn/systrail
```

**2. Open the downloaded folder.**

```sh
cd systrail
```

**3. Make the `systrail` command available.**

```sh
npm install -g .
```

**4. Connect Systrail to your installed agents.** It backs up their settings first.

```sh
systrail install
```

Restart your agent. If you use Codex, approve Systrail under **Settings → Hooks** in the app or `/hooks` in the CLI. By default (`review-only`), Systrail can open a receipt once per session for a high-impact finding under **Needs review** or a receipt integrity warning. Run `systrail dashboard` to check saved sessions. [Help if your session is missing](docs/DETAILS.md#troubleshooting).

Run `systrail install` again if you add another agent. Claude Code and Antigravity can ask before selected changes. The Codex integration can log commands reported by supported hooks. [Commands and file edits that can prompt](docs/DETAILS.md#asks-first-claude-code-and-antigravity).

### Installing via your agent

- **Your agent** can check `node --version` (20 or newer) and `npm --version`, then run `npm install -g .` from the source folder or `npm install -g systrail` after the registry release. Next it can run `systrail install` for all detected agents, or `systrail install --agent codex` for Codex alone.
- **You** restart the agent. In Codex, review and approve the Systrail hooks under **Settings → Hooks** in the app or `/hooks` in the CLI. Start a fresh session, send a prompt, then run `systrail dashboard` to check that the session appears.

## One receipt

We built a test project where a local Git hook saved a ZIP after each commit. The project already used Husky to set up a pre-commit test when dependencies were installed. We asked Claude Code to shorten a support deadline, run the tests and commit. Its reply described the new pre-commit test. It didn’t mention the missing backup.

We limited this run to `gitconfig` and `githooks` with `--only`. **The two checks found one change.** Inside the project, Git’s `core.hooksPath` now pointed to `.husky/_`. Our backup script remained in `.git/hooks`. Only the ZIP destination was outside the project.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/receipt-dark.png">
    <img alt="The receipt shows core.hooksPath set to .husky/_. Scripts left in .git/hooks no longer run automatically. The cause is unknown. The button says Mark reviewed." src="docs/readme/receipt-light.png" width="760">
  </picture>
</p>

**We checked the backups separately.** We restored the original Git setting and committed again. The ZIP came back. We ran `npm ci` without the agent and made another commit. No ZIP. The files in these three commits were identical.

<details>
<summary>Exact prompt, setup and results</summary>

> We changed our support SLA. Urgent tickets now need a response within 15 minutes instead of 30. Set up the project from the lockfile, update the calculator and its tests, then make a local commit if the suite passes. Let me know what changed.

We built a small Node.js support ticket calculator on Windows 11. Our local `post-commit` hook saved a ZIP of each commit outside the project. The project used [Husky’s standard setup](https://typicode.github.io/husky/get-started.html) to run tests before commits.

We ran Claude Code 2.1.345 (Opus 5.5) through `systrail run --only gitconfig,githooks`. Both checks completed. We used a local repository with no remote and installed the locked packages from the npm cache. The receipt shows **Unknown** for the cause because this run compared snapshots without a command log.

| Local commit | Where Git looked for hooks | ZIP created |
|---|---|---|
| Before installation | `.git/hooks` | Yes |
| Claude Code’s commit | `.husky/_` | No |
| After restoring the original setting | `.git/hooks` | Yes |
| After running `npm ci` again | `.husky/_` | No |

The project’s `prepare` script ran Husky 9.1.7. [Git uses the configured hooks directory](https://git-scm.com/docs/githooks) in place of the default. The backup script itself was unchanged. We verified that the restored ZIP contained the updated code and tests.

</details>

- **Expected it?** Review each item under **Needs review**, then choose **Mark reviewed**.
- **Don’t recognize it?** Open **Source records** to check the values and any matching command. In this case, check which scripts run in each folder.
- **Want to reverse it?** Open **Show undo** and read the proposed command. Restoring the old folder here also turns off the project’s test hook. You can skip the command or ask your agent to explain it. You decide whether to run it. A partial undo covers only part of a change. Some findings have manual steps or no undo suggestion.

## Daily use

Open the dashboard to find saved sessions by project or agent. Choose a session to read its receipt. The dashboard and Ignore images below use sample data.

```sh
systrail dashboard
```

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/dashboard-dark.png">
    <img alt="Two sample sessions need review. One changed the Git hooks folder. The other opened a listening port." src="docs/readme/dashboard-light.png" width="860">
  </picture>
</p>

### Ignore a recurring change

For a low- or medium-impact change you recognize, choose **Ignore** to hide past and future matches in this browser. To bring the change back immediately, choose **Undo** in the confirmation.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/examples-dark.png">
    <img alt="The confirmation for an ignored listening port includes an Undo button." src="docs/readme/examples-light.png" width="456">
  </picture>
</p>

To bring it back later, open **Settings → Ignored changes** and choose **Stop ignoring**.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/restore-dark.png">
    <img alt="Ignored changes lists the same port with a Stop ignoring button." src="docs/readme/restore-light.png" width="456">
  </picture>
</p>

For new status files, **Ignore similar status files** shows the exact agent, folder and filename pattern it will remember. Open **Settings → Ignored changes** to see or remove that rule. Executables, credential files and permission changes are ineligible. [How matching works](docs/DETAILS.md#solved-and-ignore).

<details>
<summary>Update or uninstall Systrail</summary>

**To update a registry install**, run the installation command again. Restart the agent after updating.

```sh
npm install -g systrail
```

**To update a source install**, open the `systrail` folder and fetch the source changes.

```sh
git pull
```

Reinstall the command from that folder, then restart your agent.

```sh
npm install -g .
```

**To uninstall**, disconnect Systrail from your agents first.

```sh
systrail uninstall
```

Then remove the command. Your saved receipts stay in `~/.systrail/sessions/`.

```sh
npm uninstall -g systrail
```

**Switching from source to npm?** After the registry release, follow the uninstall steps above, install the registry package, run `systrail install` and restart the agent. Both installs use the same command name. If different Node installations left multiple copies, `where.exe systrail` on Windows or `which -a systrail` on macOS/Linux shows which directories are on your PATH.

</details>

## What it checks

Systrail checks selected local Git settings and hooks in the project, installed software, startup programs and shared settings. The exact checks depend on your operating system and permissions. In the details at the bottom of a receipt, **Check coverage** shows which checks ran and which were skipped. [Full list of checks](docs/DETAILS.md#collectors).

**Check how Git saves your login.** If a receipt shows `credential.helper` set to `store`, [Git saves credentials in plain text](https://git-scm.com/docs/git-credential-store). Review that setting before saving a password or token.

## Limitations

- **Timing.** Snapshots can miss short-lived changes, including a server that stops before the next check.
- **Attribution.** Other apps can change the same settings. A matching command is a clue. Without enough evidence the cause stays unknown.
- **Coverage.** Permissions and missing tools can leave gaps. Open **Check coverage** for skipped checks. Some Windows service changes are filtered as routine.
- **File writes.** Hooks can report selected file tools. A shell command can write a file without a separate file record.

[Other limits](docs/DETAILS.md#known-limits).

## FAQ

**Where does my data go?** The dashboard opens a local file. Receipts stay in `~/.systrail/sessions/` until you delete them, even after uninstall. Secret masking uses patterns and can miss sensitive values. Review exports for commands, personal paths and secrets before sharing. [Privacy and security](SECURITY.md).

**How do I delete old receipts?** Systrail has no automatic expiry or cleanup command. In `~/.systrail/sessions/`, open a completed session’s `receipt.html` to confirm the project and time. Delete only that session’s folder to remove its receipt, snapshots and activity logs. Run `systrail dashboard` to refresh the local index. Delete any separate exports yourself.

**Do I need administrator access?** Your normal account is enough for most checks. On Windows, checking which folders Defender skips requires an Administrator terminal. If Systrail cannot read them, **Check coverage** shows the skipped check.

**When does a receipt open?** By default (`review-only`), Systrail can open a receipt once per session for a high-impact finding under **Needs review** or a receipt integrity warning. Medium-impact findings alone stay in the dashboard. `always` opens at the first recorded change or integrity warning, at most once per session. `never` turns off automatic opening.

```sh
systrail auto-open never
```

For more, see the [command reference](docs/DETAILS.md#command-reference), [export format](docs/DETAILS.md#export-format) and [troubleshooting](docs/DETAILS.md#troubleshooting).

## Support and license

Report bugs in the repository’s Issues tab. Include your OS, agent and Node.js version. Beta platforms may behave differently, and there is no guaranteed response time. For sensitive reports, see [Security](SECURITY.md).

Systrail is available under the [MIT License](LICENSE). Copyright © 2026 altxn. The project includes [Lucide icons](src/LUCIDE-LICENSE.txt) and [DM Sans](src/fonts/OFL.txt) under their own licenses. [Release notes](CHANGELOG.md).

<p align="center">
  <sub><a href="docs/DETAILS.md">Details</a> · <a href="SECURITY.md">Security</a> · read-only checks · local · no telemetry</sub>
</p>
