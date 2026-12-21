// File agent tạo/sửa trong project: tìm file vừa đổi sau một lượt Làm việc, đọc file để xem trong app (tab File).
import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set(['node_modules', 'Library', 'Temp', 'Logs', 'obj', 'Build', 'Builds', 'dist', 'build', 'out', 'venv', '__pycache__', 'Intermediate', 'Saved', 'DerivedDataCache', 'Binaries']);

// File (không ẩn, ngoài thư mục build/cache) có mtime >= since. Bắt được cả file tạo qua Bash (vd xuất PDF).
// shortcut: dừng sau `cap` mục để project lớn không chậm; cần chính xác hơn thì ghi theo tool Write/Edit hoặc fs.watch
export function changedSince(root, since, cap = 20000) {
  const out = []; let seen = 0;
  const walk = (dir) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.') || ++seen > cap) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p); } else if (e.isFile()) { try { if (fs.statSync(p).mtimeMs >= since) out.push(p); } catch { /* vừa bị xoá */ } }
    }
  };
  walk(root);
  return out;
}

// File đã ghi bằng Write/Edit theo nhật ký sự kiện cũ (để tab File có cả file từ trước khi có tính năng này)
export function writesFromEvents(eventsDir) {
  const out = [];
  let names = []; try { names = fs.readdirSync(eventsDir).filter((n) => n.endsWith('.jsonl')).sort(); } catch { return out; }
  for (const n of names) {
    for (const line of fs.readFileSync(path.join(eventsDir, n), 'utf8').split('\n')) {
      if (!line.includes('"activity"')) continue;
      let e; try { e = JSON.parse(line); } catch { continue; }
      const m = e.type === 'activity' && e.data?.phase === 'start' && /^(?:Write|Edit|MultiEdit|NotebookEdit) (\/.+)$/.exec(e.data.text ?? '');
      if (m) out.push({ abs: m[1], convId: e.convId, agentId: e.agentId, at: e.ts });
    }
  }
  return out;
}

// Mọi mã phiên Claude Code từng dùng, kể cả phiên đã làm mới hoặc của cuộc đã xoá (để xoá project là xoá sạch bản ghi)
export function sessionIdsFromEvents(eventsDir) {
  let names = []; try { names = fs.readdirSync(eventsDir).filter((n) => n.endsWith('.jsonl')); } catch { return []; }
  const ids = new Set();
  for (const n of names) for (const line of fs.readFileSync(path.join(eventsDir, n), 'utf8').split('\n')) {
    if (!line.includes('"sessionId"')) continue;
    try { const e = JSON.parse(line); if (e.type === 'result' && e.data?.sessionId) ids.add(e.data.sessionId); } catch { /* dòng hỏng */ }
  }
  return [...ids];
}

const IMAGE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const TEXT_MAX = 512 * 1024;

// Chỉ chấp nhận file nằm trong project (kể cả qua symlink): ranh giới tin cậy của các RPC file.*
// p: đường dẫn tương đối trong project hoặc tuyệt đối (chọn từ hộp thoại). Trả { real, rel, st }.
export function resolveInProject(root, p) {
  const realRoot = fs.realpathSync(root);
  let real; try { real = fs.realpathSync(path.resolve(realRoot, String(p ?? ''))); } catch { throw new Error(`Không thấy file ${p}`); }
  if (!real.startsWith(realRoot + path.sep)) throw new Error('File nằm ngoài project');
  const st = fs.statSync(real);
  if (!st.isFile()) throw new Error('Không phải file');
  return { real, rel: path.relative(realRoot, real), st };
}

// Đọc file để xem trong app
export function readProjectFile(root, rel) {
  const { real, st } = resolveInProject(root, rel);
  const ext = path.extname(real).slice(1).toLowerCase();
  const base = { abs: real, size: st.size, mtime: st.mtimeMs, ext };
  if (IMAGE[ext] && st.size <= 10e6) return { ...base, kind: 'image', dataUrl: `data:${IMAGE[ext]};base64,${fs.readFileSync(real).toString('base64')}` };
  if (ext === 'pdf' && st.size <= 25e6) return { ...base, kind: 'pdf', base64: fs.readFileSync(real).toString('base64') };
  const buf = Buffer.alloc(Math.min(st.size, TEXT_MAX));
  const fd = fs.openSync(real, 'r'); try { fs.readSync(fd, buf, 0, buf.length, 0); } finally { fs.closeSync(fd); }
  if (buf.subarray(0, 8000).includes(0)) return { ...base, kind: 'other' }; // nhị phân (docx, zip, …): mở bằng app mặc định
  return { ...base, kind: ['md', 'markdown'].includes(ext) ? 'md' : 'text', text: buf.toString('utf8'), truncated: st.size > TEXT_MAX };
}
