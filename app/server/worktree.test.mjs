import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changedFiles, createWorktree, isGitRepo, mergeWorktree, removeWorktree } from './worktree.mjs';

const g = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' });
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const r = (p) => fs.readFileSync(p, 'utf8');

test('worktree: chép thay đổi chưa commit, gộp 3 bên, xung đột được đánh dấu', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-test-'));
  const repo = path.join(tmp, 'repo'); const proj = path.join(repo, 'game');
  w(path.join(proj, 'a.md'), 'dòng 1\ndòng 2\ndòng 3\n'); w(path.join(proj, 'b.md'), 'B\n'); w(path.join(proj, 'c.md'), 'C gốc\n');
  g(tmp, 'init', '-q', repo); g(repo, 'add', '-A'); g(repo, 'commit', '-qm', 'init');
  assert.equal(isGitRepo(proj), true); assert.equal(isGitRepo(tmp), false);
  w(path.join(proj, 'b.md'), 'B chưa commit\n'); w(path.join(proj, 'new.txt'), 'chưa track\n');

  const wt = createWorktree(proj, path.join(tmp, 'wts', 'c1'));
  assert.equal(wt.cwd, path.join(tmp, 'wts', 'c1', 'game'));
  assert.equal(r(path.join(wt.cwd, 'b.md')), 'B chưa commit\n');
  assert.equal(r(path.join(wt.cwd, 'new.txt')), 'chưa track\n');
  assert.deepEqual(changedFiles(wt.dir, wt.base), []);

  // agent sửa trong bản sao; cùng lúc bạn sửa project
  w(path.join(wt.cwd, 'a.md'), 'dòng 1\ndòng 2\ndòng 3 agent\n');
  w(path.join(proj, 'a.md'), 'dòng 1 bạn\ndòng 2\ndòng 3\n');
  w(path.join(wt.cwd, 'c.md'), 'C agent\n'); w(path.join(proj, 'c.md'), 'C bạn\n');
  w(path.join(wt.cwd, 'gdd/x.md'), 'mới\n');
  const res = mergeWorktree(wt, '@designer');
  assert.deepEqual(res.applied.sort(), ['game/a.md', 'game/gdd/x.md']);
  assert.deepEqual(res.conflicts, ['game/c.md']);
  assert.equal(r(path.join(proj, 'a.md')), 'dòng 1 bạn\ndòng 2\ndòng 3 agent\n');
  assert.equal(r(path.join(proj, 'gdd/x.md')), 'mới\n');
  assert.match(r(path.join(proj, 'c.md')), /<<<<<<< project\nC bạn\n=======\nC agent\n>>>>>>> @designer/);
  assert.equal(g(repo, 'rev-parse', 'HEAD'), g(repo, 'rev-parse', 'HEAD')); // project không bị commit
  assert.equal(g(repo, 'log', '--oneline').trim().split('\n').length, 1);

  // gộp lần 2 chỉ lấy phần mới
  wt.base = res.base;
  assert.deepEqual(mergeWorktree(wt).applied, []);
  removeWorktree(wt.top, wt.dir);
  assert.equal(fs.existsSync(wt.dir), false);
  fs.rmSync(tmp, { recursive: true, force: true });
});
