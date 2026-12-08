// node --test server/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changedSince, readProjectFile, writesFromEvents } from './files.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'studio-files-'));

test('readProjectFile: chỉ đọc file trong project, phân loại md/text/ảnh/nhị phân', () => {
  const root = tmp(); const outside = tmp();
  fs.mkdirSync(path.join(root, 'design')); fs.writeFileSync(path.join(root, 'design', 'gdd.md'), '# GDD');
  fs.writeFileSync(path.join(root, 'a.bin'), Buffer.from([1, 0, 2]));
  fs.writeFileSync(path.join(root, 'p.png'), Buffer.from([137, 80]));
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'x');
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'link.txt'));
  assert.deepEqual([readProjectFile(root, 'design/gdd.md').kind, readProjectFile(root, 'design/gdd.md').text], ['md', '# GDD']);
  assert.equal(readProjectFile(root, 'a.bin').kind, 'other');
  assert.match(readProjectFile(root, 'p.png').dataUrl, /^data:image\/png;base64,/);
  assert.throws(() => readProjectFile(root, '../' + path.basename(outside) + '/secret.txt'), /ngoài project/);
  assert.throws(() => readProjectFile(root, path.join(outside, 'secret.txt')), /ngoài project/);
  assert.throws(() => readProjectFile(root, 'link.txt'), /ngoài project/);
  assert.throws(() => readProjectFile(root, 'design'), /Không phải file/);
});

test('changedSince bỏ thư mục ẩn/build; writesFromEvents lấy file Write/Edit từ nhật ký', () => {
  const root = tmp();
  for (const d of ['docs', 'node_modules', '.git']) fs.mkdirSync(path.join(root, d));
  const t0 = Date.now() - 1000;
  for (const f of ['docs/plan.pdf', 'node_modules/x.js', '.git/HEAD', 'readme.md']) fs.writeFileSync(path.join(root, f), 'x');
  fs.utimesSync(path.join(root, 'readme.md'), new Date(t0 - 60e3), new Date(t0 - 60e3)); // cũ
  assert.deepEqual(changedSince(root, t0).map((f) => path.relative(root, f)), ['docs/plan.pdf']);
  const ev = tmp();
  fs.writeFileSync(path.join(ev, '2026-12-01.jsonl'), [
    { ts: 1, type: 'activity', convId: 'c1', agentId: 'gd', data: { phase: 'start', text: 'Write /p/design/gdd.md' } },
    { ts: 2, type: 'activity', convId: 'c1', agentId: 'gd', data: { phase: 'start', text: 'Bash: ls' } },
    { ts: 3, type: 'result', data: {} },
  ].map((x) => JSON.stringify(x)).join('\n'));
  assert.deepEqual(writesFromEvents(ev), [{ abs: '/p/design/gdd.md', convId: 'c1', agentId: 'gd', at: 1 }]);
});
