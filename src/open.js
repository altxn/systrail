import { spawn } from 'node:child_process';

// Opens a file (the receipt) in the default program, without waiting for it.
export function openFile(file) {
  const [cmd, args] =
    process.platform === 'win32' ? ['explorer.exe', [file]]
    : process.platform === 'darwin' ? ['open', [file]]
    : ['xdg-open', [file]];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Opening is a convenience; the receipt path is still printed or logged.
  }
}
