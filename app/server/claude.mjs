// Tìm Claude Code đã cài trên máy: bản cài của app không kèm file chạy `claude` (~380 MB).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MIN = '2.1.326'; // bản cũ hơn không nhận MCP server theo cách SDK gửi mặc định; nâng SDK thì xem lại số này
const run = (bin, args, timeout) => execFileSync(bin, args, { encoding: 'utf8', timeout, killSignal: 'SIGKILL', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });

export function candidates({ env = process.env, home = os.homedir(), win = process.platform === 'win32' } = {}) {
  const dirs = (env.PATH ?? env.Path ?? '').split(win ? ';' : ':').filter(Boolean);
  // npm trên Windows chỉ đặt claude.cmd vào PATH, mà spawn không chạy được .cmd: trỏ thẳng vào file .exe bên trong
  if (win) return [...dirs, path.join(home, '.local', 'bin'), path.join(home, 'AppData', 'Roaming', 'npm')].flatMap((d) => [path.join(d, 'claude.exe'), path.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')]);
  return [...dirs, path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.claude', 'local')].map((d) => path.join(d, 'claude'));
}

const versionOf = (bin) => { try { return run(bin, ['--version'], 10000).match(/\d+\.\d+\.\d+/)?.[0] ?? null; } catch { return null; } };
const newEnough = (v) => v.localeCompare(MIN, 'en', { numeric: true }) >= 0;

// Bản đầu tiên đủ mới; `old` là phiên bản quá cũ gặp trên đường (để báo lỗi cho đúng)
export function pick(list, getVersion = versionOf) {
  let old = null;
  for (const bin of new Set(list)) {
    if (!fs.existsSync(bin)) continue;
    const v = getVersion(bin);
    if (v && newEnough(v)) return { bin };
    old ??= v;
  }
  return { old };
}

// App mở từ Finder không có PATH của terminal: nvm, fnm, volta… chỉ hiện ra khi hỏi shell của người dùng
function fromShell() {
  if (process.platform === 'win32') return [];
  try { return run(process.env.SHELL || '/bin/zsh', ['-lic', 'command -v claude'], 5000).split('\n').filter((l) => l.startsWith('/')); } catch { return []; }
}

let found = null;
export function claudePath() {
  if (found && fs.existsSync(found)) return found;
  let r = pick(candidates());
  if (!r.bin) { const s = pick(fromShell()); r = { bin: s.bin, old: r.old ?? s.old }; }
  if (!r.bin) throw new Error(r.old
    ? `Claude Code trên máy là bản ${r.old}, AgentsStudio cần từ ${MIN}. Cập nhật (chạy \`claude update\` trong Terminal) rồi thử lại.`
    : 'Không tìm thấy Claude Code trên máy. Cài tại https://claude.com/claude-code, chạy `claude` rồi `/login`, sau đó thử lại.');
  return (found = r.bin);
}
