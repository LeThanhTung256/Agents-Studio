import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { candidates, pick } from './claude.mjs';

test('pick: bỏ qua bản thiếu, hỏng, quá cũ; so phiên bản theo số', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-'));
  const f = (n) => { const p = path.join(dir, n); fs.writeFileSync(p, ''); return p; };
  const [broken, old, ok] = [f('broken'), f('old'), f('ok')];
  const ver = (b) => ({ [broken]: null, [old]: '2.1.99', [ok]: '2.1.326' })[b];
  assert.deepEqual(pick([path.join(dir, 'none'), broken, old, ok], ver), { bin: ok });
  assert.deepEqual(pick([broken, old], ver), { old: '2.1.99' });
  assert.deepEqual(pick([], ver), { old: null });
  fs.rmSync(dir, { recursive: true });
});

test('candidates: PATH trước, rồi các chỗ cài quen thuộc khi PATH của Finder trống', () => {
  const mac = candidates({ env: { PATH: '/a:/b' }, home: '/h', win: false });
  assert.deepEqual(mac.slice(0, 3), ['/a/claude', '/b/claude', '/h/.local/bin/claude']);
  assert.ok(mac.includes('/opt/homebrew/bin/claude'));
  assert.ok(candidates({ env: { Path: 'C' }, home: 'h', win: true }).every((p) => p.endsWith('claude.exe')));
});
