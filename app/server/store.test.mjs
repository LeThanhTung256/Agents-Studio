// node --test server/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from './store.mjs';

const mk = () => new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-store-')));
const paths = (s) => s.recent().map((x) => x.path);

test('danh sách studio: mở lại vẫn giữ tên hiển thị và dấu sao; tên trống về tên folder', () => {
  const s = mk(); s.touchRecent('/x/a');
  s.updateRecent('/x/a', { displayName: ' Game A ' }); s.updateRecent('/x/a', { favorite: true });
  s.touchRecent('/x/a');
  const [r] = s.recent();
  assert.deepEqual([r.name, r.displayName, r.favorite, s.studioName('/x/a')], ['a', 'Game A', true, 'Game A']);
  s.updateRecent('/x/a', { displayName: '  ' });
  assert.deepEqual([s.studioName('/x/a'), s.recent()[0].favorite], ['a', true]);
});

test('danh sách studio: yêu thích đứng đầu và không bị cắt khi quá 20; xoá chỉ bỏ mục đó', () => {
  const s = mk(); s.touchRecent('/x/fav'); s.updateRecent('/x/fav', { favorite: true });
  for (let i = 0; i < 25; i++) s.touchRecent('/x/p' + i);
  assert.deepEqual(paths(s), ['/x/fav', ...Array.from({ length: 20 }, (_, i) => '/x/p' + (24 - i))]);
  s.touchRecent('/x/p10');
  assert.deepEqual(paths(s).slice(0, 3), ['/x/fav', '/x/p10', '/x/p24']);
  s.updateRecent('/x/fav', { favorite: false });
  assert.equal(paths(s).at(-1), '/x/fav'); // hết yêu thích: về đúng chỗ theo ngày mở
  s.removeRecent('/x/p10');
  assert.equal(paths(s).includes('/x/p10'), false); assert.equal(paths(s).length, 20);
  s.touchRecent('/x/p10');
  assert.equal(paths(s)[0], '/x/p10');
});
