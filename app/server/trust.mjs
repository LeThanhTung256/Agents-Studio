// Trust folder như hộp thoại "trust this folder" của Claude Code: ghi projects[<gốc>].hasTrustDialogAccepted vào ~/.claude.json.
// File này do Claude Code sở hữu và các phiên khác ghi liên tục: dùng chung khoá <file>.lock của nó, chỉ thêm đúng một cờ, ghi qua file tạm.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const configFile = () => path.join(process.env.CLAUDE_CONFIG_DIR || os.homedir(), '.claude.json');
const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

// Claude Code xét trust theo gốc repo git; ngoài git thì đúng folder đó (trust folder cha không có tác dụng). Đã thử với 2.1.353.
export function trustRoot(dir) {
  const start = real(dir);
  for (let d = start; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (d === path.dirname(d)) return start;
  }
}
const keyOf = (root) => (process.platform === 'win32' ? root.replaceAll('\\', '/') : root).normalize('NFC');

// true | false | null (chưa đọc được cấu hình Claude Code)
export function isTrusted(dir, file = configFile()) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).projects?.[keyOf(trustRoot(dir))]?.hasTrustDialogAccepted === true; } catch { return null; }
}

// Trust thư mục người dùng (hoặc cha của nó) là trust gần như cả máy: không cho
export function trustBlocked(dir, home = os.homedir()) {
  const root = trustRoot(dir); const h = real(home);
  return h === root || h.startsWith(root.endsWith(path.sep) ? root : root + path.sep) ? 'Đây là thư mục người dùng hoặc thư mục cha của nó, không trust cả thư mục này được. Hãy chọn folder cụ thể hơn.' : null;
}

export async function trustFolder(dir, file = configFile(), { waitMs = 5000 } = {}) {
  const blocked = trustBlocked(dir); if (blocked) throw new Error(blocked);
  if (!fs.existsSync(file)) throw new Error('Chưa thấy cấu hình Claude Code trên máy. Đăng nhập Claude Code một lần rồi thử lại.');
  file = real(file); const lock = file + '.lock'; const key = keyOf(trustRoot(dir));
  for (const end = Date.now() + waitMs; ;) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() > end) throw new Error('Claude Code đang ghi cấu hình, thử lại sau vài giây.');
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const tmp = `${file}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  try {
    let cfg; try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error('Không đọc được ~/.claude.json nên không sửa.'); }
    cfg.projects = { ...cfg.projects, [key]: { ...cfg.projects?.[key], hasTrustDialogAccepted: true } };
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: fs.statSync(file).mode & 0o777 });
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); fs.rmdirSync(lock); }
  return key;
}
