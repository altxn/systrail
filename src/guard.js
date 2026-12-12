// Install guard: a Claude Code PreToolUse hook that looks at each shell command before
// it runs. If the command would change the system outside the project, Claude Code
// asks you first instead of running it straight away. It never blocks on its own.

import { PROTECTED, changesProtected } from './protected.js';

// Reading Systrail's records or the hook settings is fine; changing them is not.
const CHANGES_PROTECTED = { test: changesProtected };

const RULES = [
  // Download a script and run it straight away (irm https://x/install.ps1 | iex, curl ... | sh).
  [/\b(irm|iwr|Invoke-RestMethod|Invoke-WebRequest|curl(\.exe)?|wget)\b[^|\n]*\|\s*(iex|Invoke-Expression)\b/i, 'downloads and runs a script from the internet'],
  [/\b(iex|Invoke-Expression)\b\s*\(*\s*(\(?\s*New-Object\s+(System\.)?Net\.WebClient\s*\)?\s*\.\s*DownloadString|irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\b/i, 'downloads and runs a script from the internet'],
  [/\b(curl|wget)\b[^|\n]*\|\s*(sudo\s+)?(ba|z)?sh\b/i, 'downloads and runs a script from the internet'],
  // The same in two steps: download install.sh (or get-docker.sh), then run it.
  [/(^|[;&|({\n]\s*|\b(then|do|sudo|exec)\s+)((ba|z|da)?sh\s+(-\S+\s+)*)?["']?([^\s;&|"']*\/)?(install|get[-_])[^\s;&|"'\/]*\.sh\b/i, 'runs an install script'],
  [/\b(npm|pnpm|bun)(\.cmd|\.exe|\.ps1)?\s+(i|install|add)\b.*\s(-g|--global)\b/i, 'installs a global npm package'],
  [/\byarn(\.cmd|\.ps1)?\s+global\s+add\b/i, 'installs a global yarn package'],
  [/--break-system-packages/i, 'installs Python packages into the system Python'],
  [/\b(pipx(\.exe)?|uv(\.exe)?\s+tool)\s+install\b/i, 'installs a global Python tool'],
  [/\b(winget|choco|scoop)(\.cmd|\.exe|\.ps1)?\s+(install|upgrade|uninstall|remove)\b/i, 'installs or removes software'],
  [/\bsetx\b/i, 'permanently changes an environment variable'],
  [/SetEnvironmentVariable\s*\(.*['"](User|Machine)['"]/i, 'permanently changes an environment variable'],
  [/\breg(\.exe)?\s+(add|delete|import)\b/i, 'changes the registry'],
  [/\b(New|Set|Remove)-ItemProperty\b.*\b(HKCU|HKLM):/i, 'changes the registry'],
  [/\bsc(\.exe)?\s+(create|config|delete)\b/i, 'changes a Windows service'],
  [/\b(New|Set|Remove)-Service\b/i, 'changes a Windows service'],
  [/\bschtasks(\.exe)?\s+\/(create|change|delete)\b/i, 'changes a scheduled task'],
  [/\b(Register|Set|Unregister)-ScheduledTask\b/i, 'changes a scheduled task'],
  [/\b(Add|Set|Remove)-MpPreference\b/i, 'changes Windows Defender settings'],
  [/\bnetsh\s+(advfirewall|firewall)\b|\b(New|Set|Remove|Enable|Disable)-NetFirewallRule\b/i, 'changes firewall rules'],
  [/(drivers[\\/])?\betc[\\/]hosts\b/i, 'touches the hosts file'],
  [/\$PROFILE\b|PowerShell_profile\.ps1/i, 'touches the PowerShell profile'],
  // macOS
  [/\bbrew\s+services\s+(start|restart|run)\b/i, 'makes a program start by itself (brew services)'],
  [/\bbrew\s+(tap)\s+\S/i, 'adds a new place to install software from (Homebrew tap)'],
  [/\b(brew|port)\s+(install|reinstall|upgrade|uninstall|remove|rm)\b|\binstaller\s+-pkg\b/i, 'installs or removes software'],
  [/\blaunchctl\s+(load|bootstrap|enable|submit)\b/i, 'makes a program start by itself (launchd)'],
  // Writing into a LaunchAgents folder (cat > …, cp, mv, ln, tee); just listing it is fine.
  [/(>>?|\b(cp|mv|ln|tee|install|ditto|rsync)\b[^|;&\n]*)\s*["']?\S*Library\/Launch(Agents|Daemons)\b/i, 'makes a program start by itself (launchd)'],
  [/\bcrontab\b(?!\s+-l\b)/i, 'changes scheduled jobs (cron)'],
  [/(>>?|\btee\b[^|;&]*)\s*["']?\S*\.(zshrc|zprofile|zshenv|zlogin|bashrc|bash_profile|profile)\b/i, 'changes a shell startup file (runs in every new terminal)'],
  [/\bdefaults\s+write\b/i, 'changes system or app settings (defaults write)'],
  [/\bxattr\b.*com\.apple\.quarantine/i, 'removes the warning macOS shows for downloaded files'],
  [/\bspctl\b.*--(master-disable|global-disable|add|disable)\b|\bcsrutil\b/i, 'changes macOS security checks (Gatekeeper or SIP)'],
  [/\bosascript\b.*login item/i, 'adds a login item'],
  [/\bdscl\b.*\s-(create|append|delete|passwd)\b|\bsysadminctl\b/i, 'changes user accounts'],
  [/\bnetworksetup\s+-set/i, 'changes network settings (proxy or DNS)'],
  [/\bsecurity\s+(add-trusted-cert|add-certificates|delete-certificate|remove-trusted-cert)\b/i, 'changes trusted certificates'],
  [/\bsocketfilterfw\b|\bpfctl\b/i, 'changes firewall rules'],
  // Linux
  [/\badd-apt-repository\b|\bdnf\s+config-manager\b|(>>?|\b(cp|mv|ln|tee)\b[^|;&\n]*)\s*["']?\S*(sources\.list(\.d)?|yum\.repos\.d)\b/i, 'adds a new place to install software from'],
  [/\b(apt|apt-get|aptitude|dnf|yum|zypper|apk)\s+(-\S+\s+)*(install|reinstall|remove|purge|erase|autoremove|add|del)\b|\bpacman\s+-[SRU]|\b(dpkg|rpm)\s+(-i|--install)\b/i, 'installs or removes software'],
  [/\b(snap|flatpak)\s+(install|remove|uninstall)\b/i, 'installs or removes software'],
  [/\bsystemctl\s+(--user\s+|--now\s+)*(enable|start|restart|reenable|edit|link|unmask)\b/i, 'makes a program start or run in the background (systemd)'],
  [/(>>?|\b(cp|mv|ln|tee|install)\b[^|;&\n]*)\s*["']?\S*systemd\/(system|user)\b/i, 'makes a program start by itself (systemd)'],
  [/(>>?|\b(cp|mv|ln|tee|install)\b[^|;&\n]*)\s*["']?\S*(\.config\/autostart|xdg\/autostart)\b/i, 'makes a program start at login'],
  [/(>>?|\b(cp|mv|ln|tee|install)\b[^|;&\n]*)\s*["']?\S*\/etc\/cron/i, 'changes scheduled jobs (cron)'],
  [/(>>?|\b(cp|mv|ln|tee)\b[^|;&\n]*)\s*["']?\S*(\/etc\/environment|\/etc\/profile\.d|\.config\/environment\.d)\b/i, 'changes settings every new terminal or login reads'],
  [/\b(useradd|adduser|usermod|userdel|deluser|groupadd|groupdel|gpasswd|chpasswd)\b/i, 'changes user accounts or groups'],
  [/\bufw\s+(allow|deny|reject|limit|enable|disable|delete|reset)\b|\b(iptables|ip6tables)\s+(-t\s+\S+\s+)?-[AIDRFNX]\b|\bnft\s+(add|insert|delete|flush)\b|\bfirewall-cmd\b.*--(add|remove)/i, 'changes firewall rules'],
  [/\bchmod\s+(\S*[ugo]*\+s|[2467][0-7]{3})\b/i, 'makes a program run with its owner\'s rights (setuid)'],
  [/ld\.so\.preload|\/etc\/sudoers/i, 'changes how every program starts, or who may use sudo'],
  [/\bupdate-alternatives\s+--(install|set|config)\b/i, 'changes which program runs for a command'],
  // Last, so a more specific reason wins ("sudo apt install" says it installs software).
  // Only where sudo is the command, not "which sudo" or a file name.
  [/(^|[;&|({\n]\s*|\b(then|do|else|exec|xargs|time|nohup)\s+)sudo\b/i, 'runs a command with admin rights (sudo)'],
  [CHANGES_PROTECTED, "touches Systrail's own records or the agent's hook settings"],
];

// Files that make something start or run again by themselves. Writing or editing one
// with the agent's file tools asks first, like the matching commands do.
const FILE_RULES = [
  [PROTECTED, "touches Systrail's own records or the agent's hook settings"],
  [/[\\/]Library[\\/]Launch(Agents|Daemons)[\\/]/i, 'makes a program start by itself (launchd)'],
  [/[\\/]\.(zshrc|zprofile|zshenv|zlogin|bashrc|bash_profile|profile)$|[\\/]fish[\\/]config\.fish$/i, 'changes a shell startup file (runs in every new terminal)'],
  [/\\Start Menu\\Programs\\Startup\\/i, 'makes a program start at login (Startup folder)'],
  [/PowerShell_profile\.ps1$|[\\/](Windows)?PowerShell[\\/]profile\.ps1$/i, 'touches the PowerShell profile'],
  [/^\/etc\/(hosts|paths(\.d\/.*)?)$|drivers[\\/]etc[\\/]hosts$/i, 'changes a system file'],
  [/[\\/]systemd[\\/](system|user)[\\/]/i, 'makes a program start by itself (systemd)'],
  [/[\\/](\.config|xdg)[\\/]autostart[\\/]/i, 'makes a program start at login'],
  [/^\/etc\/(cron|crontab)/i, 'changes scheduled jobs (cron)'],
  [/^\/etc\/(environment|profile(\.d\/.*)?|bash\.bashrc|apt\/sources\.list.*|yum\.repos\.d\/.*|sudoers.*|ld\.so\.preload)$/i, 'changes a system file'],
];

export function checkFile(file = '') {
  for (const [pattern, reason] of FILE_RULES) {
    if (pattern.test(file)) return reason;
  }
  return null;
}

// Returns the reason a command is risky, or null.
export function checkCommand(command = '') {
  for (const [pattern, reason] of RULES) {
    if (pattern.test(command)) return reason;
  }
  return null;
}

// Builds the hook's JSON answer, or null to let Claude Code decide as usual.
// Shell commands are checked against all rules; file tools (Write/Edit) against the files
// that start things by themselves and Systrail's own records.
export function guardDecision(input) {
  const file = input.tool_input?.file_path ?? '';
  const reason = input.tool_input?.command ? checkCommand(input.tool_input.command) : checkFile(file);
  if (!reason) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: `Systrail: this ${input.tool_input?.command ? 'command' : 'edit'} ${reason}${/internet/.test(reason) ? '' : ' outside the project folder'}.`,
    },
  };
}
