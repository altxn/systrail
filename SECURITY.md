# Security

## What Systrail is (and is not)

Systrail records selected changes during a coding session, including local Git settings and hooks inside the project and shared settings elsewhere on the machine.
Other activity can appear in the same receipt. Someone running programs as your user may be able
to change the evidence.

An agent with access to the same files as your user may be able to interfere with a session by

- editing or deleting Systrail's records in `~/.systrail`,
- removing Systrail's hooks from the agent's settings,
- editing Systrail's own code,
- doing something that only takes effect after the session (for example a task that runs tomorrow).

Systrail makes such tampering **visible** where it can:

- Claude Code and Antigravity can ask before selected commands or file edits touch Systrail's records or hook settings. Codex records commands.
- The receipt warns when the "before" snapshot was changed during the session (hash check), when the agent touched Systrail's files or hook settings, and when the hooks are gone.
- The dashboard marks such sessions with "possible tampering".

None of this can stop a determined attacker running as your user.

## What Systrail never does

- The dashboard and receipts open as local HTML files. Systrail has no telemetry endpoint, update service, or listening web server. The system tools it calls, such as package managers, can have their own network behavior.
- It never runs undo commands; it only suggests them.
- Systrail keeps sessions under `~/.systrail` by default. Install and uninstall update hook settings and back up existing settings files. Commands such as export also write to the output path you choose.

Secret masking uses patterns and can miss sensitive values. Review commands, paths and usernames before sharing a receipt or export. Saved sessions survive uninstall and stay until you delete them.

## Reporting a problem

Please open a private security advisory on GitHub (Security > Report a vulnerability)
instead of a public issue.
