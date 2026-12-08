// Bản sao riêng (git worktree) cho mỗi cuộc trò chuyện Làm việc: agent ghi thoải mái, người dùng gộp về project khi muốn.
// Gộp từng file bằng 3-way (git merge-file) nên không đụng index/commit của project, project đang có thay đổi chưa commit vẫn gộp được.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ID = ['-c', 'user.name=AgentsStudio', '-c', 'user.email=agents-studio@local', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null'];
const git = (cwd, args, { buf = false, input } = {}) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: buf ? null : 'utf8', input, maxBuffer: 512e6, stdio: ['pipe', 'pipe', 'pipe'] });
const gitErr = (e) => String(e.stderr || e.message).trim().split('\n').pop();

export function isGitRepo(root) { try { return git(root, ['rev-parse', '--is-inside-work-tree']).trim() === 'true'; } catch { return false; } }

// Chụp trạng thái hiện tại của bản sao làm mốc; lần gộp sau chỉ lấy phần đổi sau mốc
function snapshot(dir) {
  git(dir, ['add', '-A']);
  git(dir, [...ID, 'commit', '-q', '--no-verify', '--allow-empty', '-m', 'AgentsStudio snapshot']);
  return git(dir, ['rev-parse', 'HEAD']).trim();
}

// Tạo bản sao từ HEAD rồi chép cả thay đổi chưa commit + file chưa track, để agent thấy đúng project như bạn đang thấy.
// Trả { dir (gốc repo của bản sao), cwd (thư mục project trong bản sao), top (gốc repo thật), base }
export function createWorktree(root, dest) {
  const top = git(root, ['rev-parse', '--show-toplevel']).trim();
  const prefix = git(root, ['rev-parse', '--show-prefix']).trim();
  try { git(top, ['rev-parse', '--verify', 'HEAD']); } catch { throw new Error('Repo chưa có commit nào, hãy commit một lần trước'); }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try { git(top, ['worktree', 'add', '--detach', '-q', dest, 'HEAD']); } catch (e) { throw new Error(`Không tạo được worktree: ${gitErr(e)}`); }
  try {
    const diff = git(top, ['diff', 'HEAD', '--binary'], { buf: true });
    if (diff.length) git(dest, ['apply', '--whitespace=nowarn'], { input: diff });
    const extra = git(top, ['ls-files', '-o', '--exclude-standard', '-z']).split('\0').filter(Boolean);
    // quy tắc cho phép riêng của máy này thường bị gitignore, thiếu thì agent bị hỏi duyệt nhiều hơn
    for (const f of ['.claude/settings.local.json', 'CLAUDE.local.md']) if (fs.existsSync(path.join(top, prefix, f))) extra.push(path.join(prefix, f));
    for (const rel of extra) { fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true }); fs.copyFileSync(path.join(top, rel), path.join(dest, rel)); }
    return { dir: dest, cwd: path.resolve(dest, prefix), top, base: snapshot(dest) };
  } catch (e) { removeWorktree(top, dest); throw new Error(`Không chép được thay đổi sang bản sao: ${gitErr(e)}`); }
}

// File (tương đối với gốc repo) đã đổi trong bản sao so với mốc
export function changedFiles(dir, base) {
  git(dir, ['add', '-A']);
  return git(dir, ['diff', '--cached', '--name-only', '--no-renames', '-z', base]).split('\0').filter(Boolean);
}

const read = (p) => { try { return fs.readFileSync(p); } catch { return null; } };
const same = (a, b) => (a == null || b == null ? a == b : a.equals(b));
const isText = (b) => b == null || !b.subarray(0, 8000).includes(0);
const put = (p, b) => { if (b == null) fs.rmSync(p, { force: true }); else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); } };
function mergeFile(ours, base, theirs, label) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-merge-'));
  try {
    const [o, b, t] = ['ours', 'base', 'theirs'].map((n, i) => { const p = path.join(tmp, n); fs.writeFileSync(p, [ours, base, theirs][i] ?? ''); return p; });
    const r = spawnSync('git', ['merge-file', '-p', '-L', 'project', '-L', 'gốc', '-L', label, o, b, t], { maxBuffer: 512e6 });
    if (r.status == null || r.status < 0 || r.status > 127) throw new Error(`merge-file lỗi: ${r.stderr}`);
    return { out: r.stdout, conflicts: r.status };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Gộp bản sao về project. Project chưa đổi file đó → lấy bản agent; cả hai cùng sửa file văn bản → trộn 3 bên,
// chỗ đụng nhau đánh dấu <<<<<<< trong file; file nhị phân hoặc một bên xoá → giữ bản project, báo xung đột.
export function mergeWorktree(wt, label = 'agent') {
  const applied = []; const conflicts = []; const kept = [];
  for (const rel of changedFiles(wt.dir, wt.base)) {
    let base = null; try { base = git(wt.dir, ['cat-file', 'blob', `${wt.base}:${rel}`], { buf: true }); } catch { /* file mới */ }
    const theirs = read(path.join(wt.dir, rel)); const target = path.join(wt.top, rel); const ours = read(target);
    if (same(ours, base)) { put(target, theirs); applied.push(rel); continue; }
    if (same(ours, theirs)) continue;
    if (theirs != null && ours != null && isText(ours) && isText(theirs) && isText(base)) {
      const r = mergeFile(ours, base, theirs, label);
      put(target, r.out); (r.conflicts ? conflicts : applied).push(rel);
    } else kept.push(rel);
  }
  return { applied, conflicts, kept, base: snapshot(wt.dir) };
}

export function removeWorktree(top, dir) {
  try { git(top, ['worktree', 'remove', '--force', dir]); } catch { fs.rmSync(dir, { recursive: true, force: true }); try { git(top, ['worktree', 'prune']); } catch { /* bỏ qua */ } }
}
