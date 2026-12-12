// Builds one Windows command line from a command and its arguments, quoting anything
// with spaces or cmd.exe special characters. Needed because .cmd shims (npm, claude)
// only run through a shell, and Node no longer escapes arguments for us there.
export function toCommandLine(cmd, args = []) {
  const quote = (s) => (s === '' || /[\s&()^|<>"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
  return [cmd, ...args].map(quote).join(' ');
}
