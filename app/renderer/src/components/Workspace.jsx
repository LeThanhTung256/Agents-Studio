// Vùng làm việc chính: các khung chia kiểu Visual Studio, mỗi khung một dải tab (tính toán ở ../layout.js).
// Khung và nội dung tab đều là phần tử phẳng đặt theo toạ độ, không lồng theo cây: chia, gộp hay chuyển tab
// không dựng lại nội dung nên không mất nháp, vị trí cuộn, trang PDF đang xem.
import { memo, useEffect, useId, useRef, useState } from 'react';
import { closePane, closeTab, focusPane, moveTab, openTab, panes, parseKey, rects, resize, splitPane, TAB_MIME, zoneAt } from '../layout.js';
import { loadMessages } from './useProject.js';
import { ago, Avatar, Empty, MOD, nameOf } from './Common.jsx';
import AgentProfile from './AgentProfile.jsx';
import ChatView, { renameConv } from './ChatView.jsx';
import FileViewer, { fileIcon } from './FileViewer.jsx';
import Icon from './Icon.jsx';
import Splitter from './Splitter.jsx';

export const convIcon = (c, agentMap, size) => (c.taskId ? <Icon name="task" size={size} /> : c.kind === 'meeting' ? <Icon name="calendar" size={size} /> : c.type === 'direct' ? <Avatar agent={agentMap[c.agents[0]]} id={c.agents[0]} size={size} /> : <Icon name="users" size={size} />);
export function tabInfo({ p, s, agentMap }, key) {
  const x = parseKey(key);
  if (x?.type === 'conv') {
    const c = p.conversations.find((y) => y.id === x.id);
    return c ? { title: c.title, icon: convIcon(c, agentMap, 18), live: s.running[c.id], waiting: p.approvals.filter((a) => a.convId === c.id).length } : { title: 'Đang mở…' };
  }
  if (x?.type === 'agent') return { title: nameOf(agentMap[x.id]) ?? x.id, icon: <Avatar agent={agentMap[x.id]} id={x.id} size={18} /> };
  return { title: x?.path.split(/[\\/]/).pop() ?? '', hint: x?.path, icon: x && fileIcon(x.path) };
}

const tabConv = ({ p }, key) => { const x = parseKey(key); return x?.type === 'conv' && p.conversations.find((c) => c.id === x.id); };

// Tab này có gì mới không: chữ đang chảy vào cuộc khác thì không phải vẽ lại
const BY_CONV = ['messages', 'running'], BY_AGENT = ['statuses', 'activity', 'progress', 'delegations', 'drafts', 'usage']; // khoá theo cuộc; theo "cuộc:agent"
function same(a, b, key) {
  if (a.p !== b.p) return false;
  const x = parseKey(key);
  if (x?.type !== 'conv') return true;
  return Object.keys(b.s).every((k) => {
    const u = a.s[k], v = b.s[k];
    if (u === v || k === 'p') return true;
    if (BY_CONV.includes(k)) return u[x.id] === v[x.id];
    return BY_AGENT.includes(k) && Object.keys({ ...u, ...v }).every((i) => !i.startsWith(x.id + ':') || u[i] === v[i]);
  });
}
// Nội dung một tab. Tab đang ẩn giữ nguyên, tới lúc hiện mới cập nhật
export const TabView = memo(function TabView({ ctx, tab }) {
  const x = parseKey(tab);
  const id = x?.type === 'conv' ? x.id : null;
  useEffect(() => { if (id) loadMessages(ctx.d, ctx.project, id).catch(() => {}); }, [id]);
  const conv = id && ctx.p.conversations.find((c) => c.id === id);
  if (conv) return <ChatView ctx={ctx} conv={conv} detached={!ctx.popOut} />;
  if (x?.type === 'agent' && ctx.agentMap[x.id]) return <AgentProfile ctx={ctx} agent={ctx.agentMap[x.id]} />;
  if (x?.type === 'file') return <FileViewer ctx={ctx} path={x.path} wt={x.wt} inline />;
  return <div className="center muted">{id ? 'Không tìm thấy cuộc trò chuyện.' : 'Không tìm thấy nội dung này.'}</div>;
}, (a, b) => a.tab === b.tab && (!b.visible || same(a.ctx, b.ctx, b.tab)));

const EPS = 1e-6, MIN = 180; // px nhỏ nhất của một khung khi kéo vạch
// Chỗ của khung, chừa nửa khe 8px ở cạnh giáp khung khác
const box = ({ x, y, w, h }) => {
  const l = x > EPS ? 4 : 0, t = y > EPS ? 4 : 0, r = x + w < 1 - EPS ? 4 : 0, b = y + h < 1 - EPS ? 4 : 0;
  return { '--x': `calc(${x * 100}% + ${l}px)`, '--y': `calc(${y * 100}% + ${t}px)`, '--w': `calc(${w * 100}% - ${l + r}px)`, '--h': `calc(${h * 100}% - ${t + b}px)` };
};
const DROP_VI = { center: 'Mở ở khung này', left: 'Chia sang trái', right: 'Chia sang phải', top: 'Chia lên trên', bottom: 'Chia xuống dưới' };
const HALF = { center: [0, 0, 1, 1], left: [0, 0, 0.5, 1], right: [0.5, 0, 0.5, 1], top: [0, 0, 1, 0.5], bottom: [0, 0.5, 1, 0.5] };

export default function Workspace({ ctx, layout, setLayout, exists, welcome }) {
  const root = useRef(null), uid = useId();
  const [live, setLive] = useState(null); // { id, sizes } khi đang kéo vạch
  const [over, setOver] = useState(null); // { id, zone, at } chỗ sẽ thả
  const [menu, setMenu] = useState(null); // { tab, pane, at: phần tử mở menu }
  const { panes: ps, bars } = rects((live ? resize(layout, live.id, live.sizes) : layout).root);
  const seen = useRef(new Set()); // tab mở lại từ lần trước chỉ dựng khi được xem tới
  const views = ps.flatMap((r) => r.pane.tabs.map((key) => ({ key, r, on: key === r.pane.active }))).filter((v) => v.on || seen.current.has(v.key)).sort((a, b) => (a.key < b.key ? -1 : 1)); // thứ tự cố định để DOM không bị dời
  seen.current = new Set(views.map((v) => v.key));
  const focus = (id) => setLayout((l) => focusPane(l, id));

  // bấm vào trong iframe (PDF) không có sự kiện ở trang ngoài: nhận qua việc cửa sổ mất focus.
  // đang kéo tab thì iframe phải thôi nhận chuột, không thì nó nuốt sự kiện thả
  useEffect(() => {
    const blur = () => setTimeout(() => { const el = document.activeElement; if (el?.tagName === 'IFRAME' && root.current?.contains(el)) focus(el.closest('.pane-view').dataset.pane); });
    const start = (e) => { if (e.dataTransfer?.types.includes(TAB_MIME)) setTimeout(() => { document.documentElement.dataset.drag = 'tab'; }); };
    const end = () => { setTimeout(() => { delete document.documentElement.dataset.drag; }); setOver(null); };
    const evs = [['blur', blur], ['dragstart', start], ['dragend', end], ['drop', end, true]]; // drop: tab đã dời chỗ thì dragend của nó không nổi lên tới đây
    evs.forEach((a) => window.addEventListener(...a));
    return () => evs.forEach((a) => window.removeEventListener(...a));
  }, []);

  const hit = (e) => {
    const b = root.current.getBoundingClientRect(), fx = (e.clientX - b.left) / b.width, fy = (e.clientY - b.top) / b.height;
    const r = ps.find(({ x, y, w, h }) => fx >= x && fx <= x + w && fy >= y && fy <= y + h);
    if (!r) return null;
    const strip = e.target.closest?.('.pane-tabs');
    if (!strip) return { id: r.pane.id, zone: zoneAt((fx - r.x) / r.w, (fy - r.y) / r.h) };
    const i = [...strip.querySelectorAll('.pane-tab')].findIndex((el) => { const t = el.getBoundingClientRect(); return e.clientX < t.left + t.width / 2; });
    return { id: r.pane.id, zone: 'center', at: i < 0 ? r.pane.tabs.length : i };
  };
  const onDragOver = (e) => {
    if (!e.dataTransfer.types.includes(TAB_MIME)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    const h = hit(e);
    setOver((o) => (o?.id === h?.id && o?.zone === h?.zone && o?.at === h?.at ? o : h));
  };
  const onDrop = (e) => {
    if (!e.dataTransfer.types.includes(TAB_MIME)) return;
    e.preventDefault(); setOver(null);
    const key = e.dataTransfer.getData(TAB_MIME), h = hit(e);
    if (h && exists(key)) setLayout((l) => moveTab(l, key, h.id, h.zone, h.at));
  };
  const target = over && ps.find((r) => r.pane.id === over.id);
  const [hx, hy, hw, hh] = HALF[over?.zone ?? 'center'];

  return (
    <section className="workspace" ref={root} aria-label="Vùng làm việc" onDragOver={onDragOver} onDrop={onDrop} onDragLeave={(e) => { if (!root.current.contains(e.relatedTarget)) setOver(null); }}>
      {ps.map((r) => {
        const { pane } = r;
        return (
          <div key={pane.id} className={'content pane' + (pane.id === layout.focus ? ' focus' : '')} style={box(r)} onPointerDownCapture={() => focus(pane.id)} onFocusCapture={() => focus(pane.id)}>
            {(pane.tabs.length > 0 || ps.length > 1) && (
              <div className="pane-head">
                <div className="pane-tabs" role="tablist" aria-label="Tab của khung" onWheel={(e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>
                  {pane.tabs.map((key, i) => <Tab key={key} ctx={ctx} tab={key} id={uid + key} on={key === pane.active} before={over?.id === pane.id && over.at === i}
                    onOpen={() => setLayout((l) => openTab(l, key))} onClose={() => setLayout((l) => closeTab(l, key))} onMenu={(at) => setMenu({ tab: key, pane, at })}
                    onStep={(d) => { const k = pane.tabs[(i + d + pane.tabs.length) % pane.tabs.length]; setLayout((l) => openTab(l, k)); document.getElementById(uid + k)?.focus(); }} />)}
                </div>
                {pane.active
                  ? <><button className="ghost icon-btn" title={`Chia phải (${MOD}\\)`} aria-label="Chia phải" onClick={() => setLayout((l) => splitPane(l, pane.id, 'right'))}><Icon name="panel" /></button>
                    <button className="ghost icon-btn" title="Lệnh của tab đang xem" aria-label="Lệnh của tab đang xem" aria-haspopup="menu" onClick={(e) => setMenu({ tab: pane.active, pane, at: e.currentTarget })}><Icon name="more" /></button></>
                  : <button className="ghost icon-btn" title="Đóng khung" aria-label="Đóng khung" onClick={() => setLayout((l) => closePane(l, pane.id))}><Icon name="x" /></button>}
              </div>
            )}
            {!pane.active && (ps.length > 1 ? <BlankPane ctx={ctx} opened={ps.flatMap((x) => x.pane.tabs)} /> : welcome)}
          </div>
        );
      })}
      {views.map(({ key, r, on }) => (
        <div key={key} className={'pane-view' + (on ? '' : ' off')} style={box(r)} data-pane={r.pane.id} role="tabpanel" id={uid + key + ':v'} aria-labelledby={uid + key} tabIndex={-1}
          onPointerDownCapture={() => focus(r.pane.id)} onFocusCapture={() => focus(r.pane.id)}><TabView ctx={ctx} tab={key} visible={on} /></div>
      ))}
      {bars.map(({ split: n, i, x, y, w, h, span }) => {
        const row = n.dir === 'row', both = n.sizes[i - 1] + n.sizes[i];
        const px = () => root.current[row ? 'clientWidth' : 'clientHeight'] * span; // cả nhánh chia này dài bao nhiêu px
        const set = (v, done) => {
          const sizes = [...n.sizes]; sizes[i - 1] = v / px(); sizes[i] = both - sizes[i - 1];
          setLive(done ? null : { id: n.id, sizes }); if (done) setLayout((l) => resize(l, n.id, sizes));
        };
        const min = () => Math.min(MIN, (px() * both) / 2);
        return <Splitter key={n.id + i} dir={n.dir} label="Đổi cỡ khung" style={row ? { left: `calc(${x * 100}% - 4px)`, top: y * 100 + '%', height: h * 100 + '%' } : { top: `calc(${y * 100}% - 4px)`, left: x * 100 + '%', width: w * 100 + '%' }}
          size={() => n.sizes[i - 1] * px()} min={min} max={() => px() * both - min()} onSize={set} onReset={() => set((px() * both) / 2, true)} />;
      })}
      {target && <div className="drop-hint" style={box({ x: target.x + hx * target.w, y: target.y + hy * target.h, w: hw * target.w, h: hh * target.h })}><span>{DROP_VI[over.zone]}</span></div>}
      {menu && <TabMenu {...menu} next={ps[(ps.findIndex((r) => r.pane.id === menu.pane.id) + 1) % ps.length].pane.id} ctx={ctx} setLayout={setLayout} onClose={() => setMenu(null)} />}
    </section>
  );
}

// Khung vừa chia ra: mở nhanh một cuộc gần đây chưa mở ở khung nào
function BlankPane({ ctx, opened }) {
  const { p, agentMap, setSel, setModal } = ctx;
  const recent = p.conversations.filter((c) => !c.taskId && !opened.includes('conv:' + c.id)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4);
  return (
    <div className="blank-pane">
      <Empty icon="panel" title="Khung trống">Mở một cuộc gần đây, chọn ở cột trái, hoặc kéo một tab vào.</Empty>
      {recent.map((c) => <button key={c.id} className="continue-row" onClick={() => setSel({ type: 'conv', id: c.id })}><span className="tab-icon">{convIcon(c, agentMap, 22)}</span><span className="ellipsis grow">{c.title}</span><span className="small muted">{ago(c.updatedAt)}</span></button>)}
      <button className="ghost" onClick={() => setModal({ type: 'newConv' })}><Icon name="plus" />Cuộc trò chuyện mới</button>
    </div>
  );
}

function Tab({ ctx, tab, id, on, before, onOpen, onClose, onMenu, onStep }) {
  const ref = useRef(null);
  const { title, hint, icon, live, waiting } = tabInfo(ctx, tab);
  const conv = tabConv(ctx, tab);
  useEffect(() => { if (on) ref.current.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [on]);
  const onKeyDown = (e) => {
    const f = { ArrowLeft: () => onStep(-1), ArrowRight: () => onStep(1), Delete: onClose, ArrowDown: () => document.getElementById(id + ':v')?.focus() }[e.key];
    if (f) { e.preventDefault(); f(); }
  };
  // thả ra ngoài cửa sổ thì tách thành cửa sổ riêng
  const onDragEnd = (e) => { if (e.dataTransfer.dropEffect === 'none' && (e.screenX || e.screenY) && (e.clientX < 0 || e.clientY < 0 || e.clientX > innerWidth || e.clientY > innerHeight)) ctx.popOut(tab); };
  return (
    <div ref={ref} className={'pane-tab' + (on ? ' on' : '') + (before ? ' before' : '')} title={hint ?? title + (conv ? '\nBấm đúp để đổi tên' : '')} draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(TAB_MIME, tab); }} onDragEnd={onDragEnd}
      onContextMenu={(e) => { e.preventDefault(); onMenu(ref.current); }} onAuxClick={(e) => { if (e.button === 1) onClose(); }}>
      <button role="tab" id={id} aria-selected={on} aria-controls={id + ':v'} tabIndex={on ? 0 : -1} onClick={onOpen} onDoubleClick={conv && (() => renameConv(ctx, conv))} onKeyDown={onKeyDown}>
        <span className="tab-icon">{icon}</span><span className="ellipsis">{title}</span>
        {live && <span className="dot live" title="Đang chạy" />}{waiting > 0 && <span className="badge" title="Chờ bạn duyệt">{waiting}</span>}
      </button>
      <button className="tab-x" tabIndex={-1} aria-label={`Đóng ${title}`} title={`Đóng (${MOD}W)`} onClick={onClose}><Icon name="x" size={12} /></button>
    </div>
  );
}

// Mọi việc kéo thả làm được thì menu này cũng làm được bằng bàn phím
function TabMenu({ ctx, at, tab, pane, next, setLayout, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ visibility: 'hidden' });
  useEffect(() => {
    const a = at.getBoundingClientRect(), m = ref.current.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(a.left, innerWidth - m.width - 8)), top: Math.min(a.bottom + 4, innerHeight - m.height - 8) });
    const close = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    document.addEventListener('mousedown', close); window.addEventListener('blur', onClose);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('blur', onClose); };
  }, []);
  useEffect(() => { if (!pos.visibility) ref.current.querySelector('button').focus(); }, [pos]);
  const conv = tabConv(ctx, tab);
  const items = [
    conv && ['Đổi tên…', 'edit', () => renameConv(ctx, conv)],
    ['Chia phải', 'panel', () => setLayout((l) => splitPane(l, pane.id, 'right', tab))],
    ['Chia dưới', 'panel down', () => setLayout((l) => splitPane(l, pane.id, 'bottom', tab))],
    next !== pane.id && ['Chuyển sang khung kế bên', 'chevron right', () => setLayout((l) => moveTab(l, tab, next))],
    ['Mở cửa sổ riêng', 'external', () => ctx.popOut(tab)],
    pane.tabs.length > 1 && ['Đóng các tab khác', 'x', () => setLayout((l) => pane.tabs.filter((k) => k !== tab).reduce((acc, k) => closeTab(acc, k), l))],
    ['Đóng', 'x', () => setLayout((l) => closeTab(l, tab))],
  ].filter(Boolean);
  const onKeyDown = (e) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); onClose(); (at.matches('button') ? at : at.querySelector('button'))?.focus(); return; }
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault(); const all = [...ref.current.children]; all[(all.indexOf(document.activeElement) + d + all.length) % all.length].focus();
  };
  return (
    <div className="menu tab-menu" role="menu" aria-label="Lệnh của tab" ref={ref} style={pos} onKeyDown={onKeyDown}>
      {items.map(([label, icon, run]) => { const [name, turn] = icon.split(' '); return <button key={label} role="menuitem" onClick={() => { onClose(); run(); }}><Icon name={name} className={turn} />{label}</button>; })}
    </div>
  );
}
