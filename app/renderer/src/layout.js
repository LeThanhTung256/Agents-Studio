// Bố cục vùng làm việc: cây chia khung kiểu Visual Studio. Chỉ hàm thuần (server/layout.test.mjs).
// layout = { root, focus: id khung đang chọn }
//   khung: { id, tabs: [key], active: key | null }   chia: { id, dir: 'row' | 'col', kids: [nút], sizes: [tỉ lệ, cộng lại = 1] }
// key của tab: 'conv:<id>' (cả việc), 'agent:<id>', 'file:<id cuộc có bản sao riêng, hoặc trống>:<đường dẫn>'
export const TAB_MIME = 'application/x-studio-tab'; // loại dữ liệu khi kéo tab, hoặc kéo một dòng ở cột trái vào vùng làm việc
const uid = () => Math.random().toString(36).slice(2, 10);

export const keyOf = (x) => (x.type === 'file' ? `file:${x.wt ?? ''}:${x.path}` : `${x.type}:${x.id}`);
export function parseKey(key) {
  const [, type, rest] = /^(conv|agent|file):([^]+)$/.exec(key ?? '') ?? [];
  if (!type) return null;
  if (type !== 'file') return { type, id: rest };
  const i = rest.indexOf(':');
  return i < 0 || i === rest.length - 1 ? null : { type, wt: rest.slice(0, i) || undefined, path: rest.slice(i + 1) };
}

export const emptyLayout = () => { const p = { id: uid(), tabs: [], active: null }; return { root: p, focus: p.id }; };
export const panes = (n) => (n.kids ? n.kids.flatMap(panes) : [n]);
export const paneOf = (l, key) => panes(l.root).find((p) => p.tabs.includes(key));
export const focused = (l) => panes(l.root).find((p) => p.id === l.focus) ?? panes(l.root)[0];

// Bỏ nút trống (phần của nó về khung liền trước, không có thì liền sau), gộp chia cùng hướng, chia một con thì thay bằng con đó
function tidy({ id, dir, kids, sizes }) {
  const out = [], sz = [];
  let spare = 0;
  kids.forEach((k, i) => {
    if (!k) { if (sz.length) sz[sz.length - 1] += sizes[i]; else spare += sizes[i]; return; }
    const s = sizes[i] + spare; spare = 0;
    if (k.kids && k.dir === dir) { out.push(...k.kids); sz.push(...k.sizes.map((x) => x * s)); } else { out.push(k); sz.push(s); }
  });
  if (out.length < 2) return out[0] ?? null;
  const sum = sz.reduce((a, b) => a + b, 0);
  return { id, dir, kids: out, sizes: sz.map((x) => x / sum) };
}
// Thay khung `id` bằng fn(khung); fn trả null là bỏ khung
const replace = (n, id, fn) => (n.kids ? tidy({ ...n, kids: n.kids.map((k) => replace(k, id, fn)) }) : n.id === id ? fn(n) : n);
const add = (p, key, at = p.tabs.length) => ({ ...p, tabs: [...p.tabs.slice(0, at), key, ...p.tabs.slice(at)], active: key });
const drop = (p, key) => {
  const i = p.tabs.indexOf(key), tabs = p.tabs.filter((k) => k !== key);
  return { ...p, tabs, active: p.active === key ? tabs[Math.min(i, tabs.length - 1)] ?? null : p.active };
};

export const focusPane = (l, id) => (l.focus === id ? l : { ...l, focus: id });
// Đã mở ở đâu thì chuyển tới đó; chưa thì mở trong khung đang chọn, ngay sau tab đang xem
export function openTab(l, key) {
  const p = paneOf(l, key);
  if (p) return p.active === key ? focusPane(l, p.id) : { root: replace(l.root, p.id, (x) => ({ ...x, active: key })), focus: p.id };
  const f = focused(l);
  return { root: replace(l.root, f.id, (x) => add(x, key, x.tabs.indexOf(x.active) + 1)), focus: f.id };
}
// Đóng khung: khung bên lan ra; khung cuối cùng thì để trống
export function closePane(l, id) {
  const i = panes(l.root).findIndex((p) => p.id === id);
  if (i < 0) return l;
  const root = replace(l.root, id, () => null);
  if (!root) return emptyLayout();
  const rest = panes(root);
  return { root, focus: l.focus === id ? rest[Math.max(0, i - 1)].id : l.focus };
}
export function closeTab(l, key) {
  const p = paneOf(l, key);
  if (!p) return l;
  return p.tabs.length === 1 ? closePane(l, p.id) : { ...l, root: replace(l.root, p.id, (x) => drop(x, key)) };
}
// Đưa tab (đang mở hoặc kéo từ danh sách) vào khung `to`. zone: center (gộp, chèn ở vị trí `at`) | left | right | top | bottom (chia)
export function moveTab(l, key, to, zone = 'center', at) {
  const src = paneOf(l, key), dst = panes(l.root).find((p) => p.id === to);
  if (!dst || (src === dst && src.tabs.length === 1)) return l;
  if (!dst.tabs.length) zone = 'center';
  if (src === dst && zone === 'center') {
    const i = src.tabs.indexOf(key);
    return { root: replace(l.root, to, (x) => add(drop(x, key), key, at == null ? undefined : at > i ? at - 1 : at)), focus: to };
  }
  let root = src ? replace(l.root, src.id, (x) => (x.tabs.length === 1 ? null : drop(x, key))) : l.root;
  if (zone === 'center') return { root: replace(root, to, (x) => add(x, key, at)), focus: to };
  const p = add({ id: uid(), tabs: [], active: null }, key);
  return { root: splitWith(root, to, zone, p), focus: p.id };
}
const splitWith = (root, id, zone, p) => replace(root, id, (x) => ({
  id: uid(), dir: zone === 'left' || zone === 'right' ? 'row' : 'col', kids: zone === 'left' || zone === 'top' ? [p, x] : [x, p], sizes: [0.5, 0.5],
}));
// "Chia phải / Chia dưới": khung có nhiều tab thì tách `key` ra; chỉ có một tab thì mở khung trống bên cạnh
export function splitPane(l, id, zone, key) {
  const p = panes(l.root).find((x) => x.id === id);
  if (!p?.tabs.length) return l;
  if (p.tabs.length > 1) return moveTab(l, key ?? p.active, id, zone);
  const blank = { id: uid(), tabs: [], active: null };
  return { root: splitWith(l.root, id, zone, blank), focus: blank.id };
}
export function resize(l, id, sizes) {
  const walk = (n) => (n.kids ? { ...n, sizes: n.id === id ? sizes : n.sizes, kids: n.kids.map(walk) } : n);
  return { ...l, root: walk(l.root) };
}

// Vị trí từng khung và từng vạch kéo, theo tỉ lệ 0..1 của cả vùng
export function rects(root) {
  const out = { panes: [], bars: [] };
  const walk = (n, x, y, w, h) => {
    if (!n.kids) return out.panes.push({ pane: n, x, y, w, h });
    let at = 0;
    n.kids.forEach((k, i) => {
      const s = n.sizes[i];
      if (i) out.bars.push({ split: n, i, ...(n.dir === 'row' ? { x: x + at * w, y, w: 0, h, span: w } : { x, y: y + at * h, w, h: 0, span: h }) });
      n.dir === 'row' ? walk(k, x + at * w, y, s * w, h) : walk(k, x, y + at * h, w, s * h);
      at += s;
    });
  };
  walk(root, 0, 0, 1, 1);
  return out;
}
// Con trỏ ở (fx, fy) trong khung (0..1) thì thả vào đâu: gần mép nào dưới 1/4 là chia về phía đó
export function zoneAt(fx, fy) {
  const [d, z] = [[fx, 'left'], [1 - fx, 'right'], [fy, 'top'], [1 - fy, 'bottom']].sort((a, b) => a[0] - b[0])[0];
  return d < 0.25 ? z : 'center';
}

// Đọc bố cục đã lưu: bỏ tab đã bị xoá (alive trả false), tab trùng, khung trống; dữ liệu hỏng thì về mặc định
export function loadLayout(raw, alive) {
  try {
    const l = JSON.parse(raw), seen = new Set();
    const build = (n) => {
      if (Array.isArray(n?.kids)) return tidy({ id: uid(), dir: n.dir === 'col' ? 'col' : 'row', kids: n.kids.map(build), sizes: n.kids.map((_, i) => (n.sizes?.[i] > 0.02 && n.sizes[i] < 1 ? n.sizes[i] : 1 / n.kids.length)) });
      const tabs = (Array.isArray(n?.tabs) ? n.tabs : []).filter((k) => typeof k === 'string' && parseKey(k) && !seen.has(k) && alive(k) && seen.add(k));
      if (!tabs.length) return null;
      const id = typeof n.id === 'string' && !seen.has('#' + n.id) ? n.id : uid(); seen.add('#' + id);
      return { id, tabs, active: tabs.includes(n.active) ? n.active : tabs[0] };
    };
    const root = build(l.root);
    return root ? { root, focus: focused({ root, focus: l.focus }).id } : emptyLayout();
  } catch { return emptyLayout(); }
}

// Hai cột bên. Kéo, áp dụng bố cục đã lưu và tự gập đều qua đây để cùng một giới hạn
export const COL_MIN = { left: 200, right: 220 };
export const clampCol = (v, side, win) => Math.max(Math.min(COL_MIN[side], win * 0.3), Math.min(win * 0.3, v));
export const columns = (n) => (n.kids ? n.kids.map(columns).reduce((a, b) => (n.dir === 'row' ? a + b : Math.max(a, b))) : 1);
// Cửa sổ rộng `win` chia `n` khung ngang: cột nào phải gập để khung không bị ép (phải trước, trái sau). Chỉ là gợi ý tạm, không đụng lựa chọn đã nhớ.
// 56, 48: cột trái, phải khi gập; 32: các khe; độ rộng mặc định khớp --cl, --cr ở layout.css
export function fitSides(win, n, cols) {
  const left = cols?.hideLeft ? 56 : Math.min(cols?.left ?? Math.max(200, Math.min(280, win * 0.22)), win * 0.3);
  const right = Math.min(cols?.right ?? Math.max(220, Math.min(310, win * 0.25)), win * 0.3);
  const tight = (win - 32 - left - right) / n < 320;
  return { right: tight, left: (win - 32 - left - (tight ? 48 : right)) / n < 240 };
}

// Bố cục có tên: khung + tab + tỉ lệ, hai cột bên, tab của panel phải
export const packLayout = (l, cols, panel) => ({ root: l.root, focus: l.focus, left: cols?.left ?? null, right: cols?.right ?? null, hideLeft: !!cols?.hideLeft, tab: panel.tab, hideRight: !!panel.collapsed });
const PANEL_TABS = ['approvals', 'progress', 'tasks', 'files'];
export function unpackLayout(x, alive, win) {
  const all = new Set();
  const layout = loadLayout(JSON.stringify(x ?? null), (k) => { all.add(k); return alive(k); });
  const width = (side) => (x?.[side] > 0 && Number.isFinite(x[side]) ? Math.round(clampCol(x[side], side, win)) : null);
  return {
    layout, lost: all.size - panes(layout.root).flatMap((p) => p.tabs).length,
    cols: { left: width('left'), right: width('right'), hideLeft: !!x?.hideLeft },
    panel: { tab: PANEL_TABS.includes(x?.tab) ? x.tab : 'progress', collapsed: !!x?.hideRight },
  };
}
const nameKey = (s) => s.normalize('NFC').trim().toLocaleLowerCase('vi');
export const namedLayouts = (list) => (Array.isArray(list) ? list.filter((x) => typeof x?.name === 'string' && x.name.trim()) : []);
export const findNamed = (list, name) => list.find((x) => nameKey(x.name) === nameKey(name));
// Lưu dưới tên này; đã có thì thay tại chỗ
export const putNamed = (list, name, snap) => { const old = findNamed(list, name), it = { ...snap, name }; return old ? list.map((x) => (x === old ? it : x)) : [...list, it]; };
