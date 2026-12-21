import test from 'node:test';
import assert from 'node:assert/strict';
import { clampCol, closePane, closeTab, columns, emptyLayout, fitSides, focused, keyOf, loadLayout, moveTab, namedLayouts, openTab, packLayout, paneOf, panes, parseKey, putNamed, rects, resize, splitPane, unpackLayout, zoneAt } from '../renderer/src/layout.js';

const open = (...keys) => keys.reduce(openTab, emptyLayout());
const shape = (n) => (n.kids ? { [n.dir]: n.kids.map(shape) } : n.tabs.map((k) => k.slice(5)).join(''));
const [a, b, c, d] = ['conv:a', 'conv:b', 'conv:c', 'conv:d'];
const id = (l, k) => paneOf(l, k).id;
const sum = (n) => n.sizes.reduce((x, y) => x + y, 0);

test('khoá tab: đi và về, đường dẫn có dấu hai chấm', () => {
  for (const x of [{ type: 'conv', id: 'x1' }, { type: 'agent', id: 'qa-lead' }, { type: 'file', wt: 'c1', path: 'docs/a:b.md' }, { type: 'file', wt: undefined, path: 'a.md' }]) assert.deepEqual(parseKey(keyOf(x)), x);
  for (const bad of ['', null, 'conv:', 'file:x', 'file::', 'rác:1']) assert.equal(parseKey(bad), null);
});

test('mở: thêm vào khung đang chọn, đã mở ở đâu thì chuyển tới đó', () => {
  let l = moveTab(open(a, b), b, focused(open(a)).id); // khung không tồn tại: giữ nguyên
  assert.equal(shape(l.root), 'ab');
  l = moveTab(l, b, id(l, a), 'right');
  assert.equal(focused(l).active, b);
  l = openTab(l, a);
  assert.deepEqual([shape(l.root), focused(l).active], [{ row: ['a', 'b'] }, a]);
  assert.deepEqual(shape(openTab(l, c).root), { row: ['ac', 'b'] });
});

test('chia lồng nhau, chia cùng hướng thì nằm phẳng', () => {
  let l = open(a, b, c, d);
  l = moveTab(l, b, id(l, a), 'right');
  l = moveTab(l, c, id(l, b), 'bottom');
  assert.deepEqual(shape(l.root), { row: ['ad', { col: ['b', 'c'] }] });
  l = moveTab(l, d, id(l, a), 'left');
  assert.deepEqual(shape(l.root), { row: ['d', 'a', { col: ['b', 'c'] }] });
  assert.ok(Math.abs(sum(l.root) - 1) < 1e-9);
  assert.deepEqual(l.root.sizes, [0.25, 0.25, 0.5]);
  // kéo từ danh sách (chưa mở) vào mép trên
  assert.deepEqual(shape(moveTab(l, 'conv:e', id(l, a), 'top').root), { row: ['d', { col: ['e', 'a'] }, { col: ['b', 'c'] }] });
});

test('thả giữa để gộp, đổi thứ tự trong khung', () => {
  let l = moveTab(open(a, b, c), c, id(open(a), a), 'right');
  l = open(a, b, c);
  const p = id(l, a);
  assert.equal(shape(moveTab(l, a, p, 'center', 3).root), 'bca');
  assert.equal(shape(moveTab(l, c, p, 'center', 0).root), 'cab');
  l = moveTab(l, c, p, 'right');
  l = moveTab(l, a, id(l, c), 'center', 0);
  assert.deepEqual(shape(l.root), { row: ['b', 'ac'] });
  assert.equal(shape(moveTab(l, b, id(l, c)).root), 'acb'); // khung nguồn hết tab thì biến mất
  const one = open(a);
  assert.equal(moveTab(one, a, id(one, a), 'left'), one); // tab duy nhất thả vào chính khung của nó
});

test('đóng: tab cuối thì khung mất, khung bên lan ra; khung cuối cùng còn lại trống', () => {
  let l = open(a, b, c);
  l = moveTab(l, b, id(l, a), 'right'); l = moveTab(l, c, id(l, b), 'bottom');
  l = closeTab(l, b);
  assert.deepEqual([shape(l.root), focused(l).active], [{ row: ['a', 'c'] }, c]);
  const s3 = moveTab(resize(l, l.root.id, [0.6, 0.4]), d, id(l, a), 'left'); // [d .3, a .3, c .4]
  assert.deepEqual([closeTab(s3, a), closeTab(s3, d)].map((x) => x.root.sizes), [[0.6, 0.4], [0.6, 0.4]]); // khung liền kề nhận chỗ, khung khác không đổi
  l = closeTab(l, c);
  assert.deepEqual([shape(l.root), focused(l).active], ['a', a]);
  l = closeTab(l, a);
  assert.deepEqual([panes(l.root).length, focused(l).active], [1, null]);
  assert.equal(closeTab(l, 'conv:zz'), l);
  let t = open(a, b, c); t = openTab(t, b);
  assert.equal(focused(closeTab(t, b)).active, c); // sang tab kế
});

test('Chia phải/dưới bằng lệnh: nhiều tab thì tách tab, một tab thì mở khung trống rồi mở vào đó', () => {
  let l = open(a, b);
  l = splitPane(l, id(l, a), 'right');
  assert.deepEqual(shape(l.root), { row: ['a', 'b'] });
  l = splitPane(l, id(l, b), 'bottom');
  assert.deepEqual(shape(l.root), { row: ['a', { col: ['b', ''] }] });
  assert.equal(splitPane(l, l.focus, 'right'), l); // khung trống không chia tiếp
  assert.deepEqual(shape(openTab(l, c).root), { row: ['a', { col: ['b', 'c'] }] });
  assert.deepEqual(shape(moveTab(l, a, l.focus, 'left').root), { col: ['b', 'a'] }); // thả vào mép khung trống = vào giữa
  assert.deepEqual(shape(closePane(l, l.focus).root), { row: ['a', 'b'] });
});

test('vị trí khung, vạch kéo, vùng thả', () => {
  let l = open(a, b, c);
  l = moveTab(l, b, id(l, a), 'right'); l = moveTab(l, c, id(l, b), 'bottom');
  l = resize(l, l.root.id, [0.25, 0.75]);
  const r = rects(l.root);
  assert.deepEqual(r.panes.map(({ x, y, w, h }) => [x, y, w, h]), [[0, 0, 0.25, 1], [0.25, 0, 0.75, 0.5], [0.25, 0.5, 0.75, 0.5]]);
  assert.deepEqual(r.bars.map(({ split, x, y, span }) => [split.dir, x, y, span]), [['row', 0.25, 0, 1], ['col', 0.25, 0.5, 1]]);
  assert.deepEqual([[0.1, 0.5], [0.95, 0.5], [0.5, 0.05], [0.5, 0.9], [0.5, 0.5], [0.1, 0.02]].map((x) => zoneAt(...x)), ['left', 'right', 'top', 'bottom', 'center', 'top']);
});

test('đọc bố cục đã lưu: giữ nguyên, dọn tab chết, dữ liệu hỏng về mặc định', () => {
  let l = open(a, b, c);
  l = moveTab(l, b, id(l, a), 'right'); l = moveTab(l, c, id(l, b), 'bottom'); l = resize(l, l.root.id, [0.3, 0.7]);
  const raw = JSON.stringify(l), all = () => true;
  const back = loadLayout(raw, all);
  assert.deepEqual([shape(back.root), back.root.sizes, back.focus], [shape(l.root), [0.3, 0.7], l.focus]);
  assert.deepEqual(shape(loadLayout(raw, (k) => k !== c).root), { row: ['a', 'b'] });
  assert.equal(focused(loadLayout(raw, (k) => k !== c)).active, a);
  assert.equal(shape(loadLayout(raw, () => false).root), '');
  for (const bad of [null, '', '{', '[]', 'null', '{"root":5}', '{"root":{"kids":[]}}', '{"root":{"tabs":"x"}}']) assert.equal(shape(loadLayout(bad, all).root), '', String(bad));
  const odd = loadLayout(JSON.stringify({ root: { dir: 'x', sizes: ['a', -1, null], kids: [{ id: 'p', tabs: [a, a, 7, 'rác'], active: 'zz' }, null, { id: 'p', tabs: [a, b] }] } }), all);
  assert.deepEqual([shape(odd.root), odd.root.sizes], [{ row: ['a', 'b'] }, [2 / 3, 1 / 3]]);
  assert.notEqual(...panes(odd.root).map((p) => p.id));
});

test('hẹp thì gập cột phải trước, trái sau; rộng thì thôi', () => {
  let l = open(a, b, c);
  assert.equal(columns(l.root), 1);
  l = moveTab(l, b, id(l, a), 'right'); assert.equal(columns(l.root), 2);
  l = moveTab(l, c, id(l, b), 'bottom'); assert.equal(columns(l.root), 2); // chia dưới không thêm cột
  assert.deepEqual([fitSides(1400, 1), fitSides(1400, 2), fitSides(1400, 3)], [{ right: false, left: false }, { right: false, left: false }, { right: true, left: false }]);
  assert.deepEqual([fitSides(1000, 1), fitSides(1000, 2), fitSides(1000, 3), fitSides(720, 1)], [{ right: false, left: false }, { right: true, left: false }, { right: true, left: true }, { right: true, left: false }]);
  assert.deepEqual([clampCol(900, 'left', 1000), clampCol(10, 'left', 1000), clampCol(10, 'right', 600)], [300, 200, 180]);
});

test('bố cục có tên: lưu, áp dụng lại, tab mất thì đếm, dữ liệu hỏng về mặc định', () => {
  let l = open(a, b); l = moveTab(l, b, id(l, a), 'right'); l = resize(l, l.root.id, [0.3, 0.7]);
  const snap = JSON.parse(JSON.stringify(packLayout(l, { left: 500, right: null, hideLeft: true }, { tab: 'files', collapsed: true })));
  const r = unpackLayout(snap, () => true, 1000);
  assert.deepEqual([shape(r.layout.root), r.layout.root.sizes, r.lost], [{ row: ['a', 'b'] }, [0.3, 0.7], 0]);
  assert.deepEqual([r.cols, r.panel], [{ left: 300, right: null, hideLeft: true }, { tab: 'files', collapsed: true }]);
  const cut = unpackLayout(snap, (k) => k !== b, 1000); assert.deepEqual([shape(cut.layout.root), cut.lost], ['a', 1]);
  for (const bad of [null, 5, {}, { root: 1, left: 'x', tab: 'zz' }]) assert.deepEqual([shape(unpackLayout(bad, () => true, 1000).layout.root), unpackLayout(bad, () => true, 1000).panel.tab], ['', 'progress']);
  let list = putNamed(putNamed(namedLayouts('hỏng'), 'Họp', snap), 'Code', snap);
  list = putNamed(list, ' họp ', { ...snap, tab: 'tasks' });
  assert.deepEqual(list.map((x) => [x.name.trim(), x.tab]), [['họp', 'tasks'], ['Code', 'files']]);
  assert.equal(namedLayouts([null, { name: '' }, ...list]).length, 2);
});
