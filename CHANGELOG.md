# Changelog

## 0.1.1

- Update the npm package README to show that Systrail is available from the registry. The CLI and runtime are unchanged.

## 0.1.0

- Get a local receipt for changes `git diff` misses, including local Git settings and hooks in the project.
- Review changes by project or agent in the dashboard. Open a finding to see its evidence and any suggested undo steps.
- Clean sessions stay quiet by default. Verified temporary status files are grouped and can be ignored with a rule limited to one agent, folder and filename pattern.
- Wrapped agents and their hooks share a receipt. npm comparisons stay within the session's global prefix, and unverified package changes get manual guidance.
- Includes Windows 11 support, with macOS and Linux in beta.
