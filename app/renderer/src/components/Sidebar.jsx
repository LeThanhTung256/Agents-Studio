import { useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../api.js';
import { act, agentScore, ago, ask, Avatar, deptOf, Empty, isMac, MANAGER_ID, MOD, Modal, ModalHead, nameOf, norm, TASK_VI, tell } from './Common.jsx';
import Icon, { Chevron } from './Icon.jsx';
import { TAB_MIME } from '../layout.js';

// Ước tính token một lần viết giới thiệu: prompt (~4 ký tự/token, tối đa 12k ký tự) + ~350 token trả lời
const estTokens = (a) => Math.round(Math.min(a.bodyChars ?? 4000, 12000) / 4) + 600;

export default function Sidebar({ ctx, sel, hidden, onHide }) {
  const { p, setSel, setModal, s } = ctx;
  const [tab, setTab] = useState('people');
  const [q, setQ] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const hiddenGroups = p.settings.hiddenGroups ?? [];

  // Phòng ban: theo roster hoặc bạn xếp (kéo agent sang phòng khác, hoặc chọn trong hồ sơ). Phòng tự tạo hiện cả khi chưa có ai.
  const groups = useMemo(() => {
    const g = {};
    const add = (name) => (g[name] ??= { order: 99, created: p.depts?.[name]?.createdAt ?? 0, icon: p.depts?.[name]?.icon ?? '🏢', list: [], total: 0 });
    if (!q) for (const name of Object.keys(p.depts ?? {})) add(name);
    for (const a of p.agents) {
      const dept = deptOf(a);
      const hidden = a.override?.hidden || hiddenGroups.includes(dept);
      if (hidden && !showHidden) continue;
      if (q && agentScore(a, q) < 0) continue; // tìm không dấu, theo tên, vai trò, phòng
      const e = add(dept);
      if (dept === a.group) e.order = Math.min(e.order, a.groupOrder ?? 99);
      e.list.push({ ...a, hidden }); if (!hidden) e.total++;
    }
    return Object.entries(g).sort((a, b) => a[1].order - b[1].order || a[1].created - b[1].created);
  }, [p.agents, p.depts, q, showHidden, hiddenGroups]);
  // ⌘K tìm người và cuộc trò chuyện, ⌘N cuộc mới, ⌘, cài đặt (Windows: Ctrl). Project ở nền vẫn còn đó nên chỉ project đang hiện mới nghe phím
  const tabsRef = useRef(null); const searchRef = useRef(null);
  useEffect(() => {
    const k = (e) => {
      if (!(isMac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey || !tabsRef.current || getComputedStyle(tabsRef.current).visibility === 'hidden' || document.querySelector('dialog[open]')) return;
      const run = { k: () => { setTab((t) => (t === 'tasks' ? 'people' : t)); setTimeout(() => searchRef.current?.focus()); }, n: () => setModal({ type: 'newConv' }), ',': () => setModal({ type: 'settings', tab: 'models' }) }[e.key.toLowerCase()];
      if (run) { e.preventDefault(); run(); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const [dragAgent, setDragAgent] = useState(null);
  const [dropDept, setDropDept] = useState(null);
  const [editDept, setEditDept] = useState(null); // {} = tạo mới
  // phòng đang thu gọn: tuỳ chọn riêng của máy này, lưu trình duyệt
  const [closed, setClosed] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('studio.deptClosed') || '[]')); } catch { return new Set(); } });
  const saveClosed = (set) => { setClosed(set); try { localStorage.setItem('studio.deptClosed', JSON.stringify([...set])); } catch { /* bỏ qua */ } };
  const toggleDept = (g) => { const n = new Set(closed); n.has(g) ? n.delete(g) : n.add(g); saveClosed(n); };
  const deptChat = (name) => call('dept.chat', { project: ctx.project, name }).then((c) => setSel({ type: 'conv', id: c.id })).catch((e) => tell('Không mở được phòng\n' + e.message));
  const dropTo = (name) => ({
    onDragOver: (e) => { if (!dragAgent) return; e.preventDefault(); if (dropDept !== name) setDropDept(name); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropDept(null); },
    onDrop: (e) => { e.preventDefault(); setDropDept(null); if (dragAgent && name !== dragAgent.dept) call('dept.assign', { project: ctx.project, agents: [dragAgent.id], dept: name }).catch((er) => tell('Không chuyển được phòng\n' + er.message)); setDragAgent(null); },
  });

  const busy = (convId) => s.running[convId];
  // agent đang làm ở bất kỳ cuộc trò chuyện nào (chờ duyệt ưu tiên hiện) và số việc chưa xong
  const agentState = useMemo(() => {
    const m = {};
    for (const [k, v] of Object.entries(s.statuses)) { const id = k.split(':')[1]; if (v.status === 'waiting') m[id] = 'waiting'; else if (['thinking', 'working'].includes(v.status)) m[id] ??= 'busy'; }
    return m;
  }, [s.statuses]);
  const openByOwner = useMemo(() => { const m = {}; for (const t of p.tasks ?? []) if (t.status !== 'done') m[t.owner] = (m[t.owner] ?? 0) + 1; return m; }, [p.tasks]);
  // tìm: tên khớp thì lên trước; người chỉ khớp ở phần mô tả thì nhường chỗ cho cuộc trò chuyện
  const words = norm(q).trim().split(/\s+/);
  const hits = q.trim() ? p.conversations.filter((c) => { const t = norm(c.title); return words.every((w) => t.includes(w)); }).sort((a, b) => b.updatedAt - a.updatedAt) : [];
  const people = q.trim() ? groups.flatMap(([, g]) => g.list).sort((a, b) => agentScore(a, q) - agentScore(b, q)) : [];
  const convFirst = hits.length > 0 && !(people[0] && agentScore(people[0], q) < 3);
  const hitList = hits.length > 0 && (
    <div className="group"><div className="group-title">Cuộc trò chuyện <span className="muted">· {hits.length}</span></div>
      {hits.slice(0, 30).map((c) => (
        <div key={c.id} className={'row' + (sel?.type === 'conv' && sel.id === c.id ? ' sel' : '')} {...act(() => setSel({ type: 'conv', id: c.id }))} draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(TAB_MIME, 'conv:' + c.id); }}>
          <div className="stack">{c.agents.slice(0, 3).map((a) => <Avatar key={a} agent={ctx.agentMap[a]} id={a} size={22} />)}</div>
          <div className="row-text"><div className="row-title">{c.title}</div><div className="row-sub">{c.taskId ? 'Việc' : c.kind === 'meeting' ? 'Họp' : c.type === 'group' ? 'Nhóm' : 'Riêng'} · {ago(c.updatedAt)}</div></div>
        </div>))}
    </div>);
  const search = (
    <label className="search grow"><Icon name="search" /><input ref={searchRef} type="search" aria-label="Tìm người, cuộc trò chuyện" placeholder={tab === 'convs' ? 'Tìm cuộc trò chuyện' : 'Tìm người, cuộc trò chuyện'} value={q} onChange={(e) => setQ(e.target.value)}
      onKeyDown={(e) => { if (e.key !== 'Enter' || e.nativeEvent.isComposing) return; if (hits[0] && (convFirst || tab === 'convs')) setSel({ type: 'conv', id: hits[0].id }); else if (people[0] && tab === 'people') setSel({ type: 'agent', id: people[0].id }); }} />{!q && <kbd>{MOD}K</kbd>}</label>);
  const convs = p.conversations.filter((c) => !c.taskId); // cuộc trò chuyện của task nằm ở tab Việc
  const tasks = p.tasks ?? [];
  const openTasks = tasks.filter((t) => t.status !== 'done').length;
  return (
    <aside className="sidebar" hidden={hidden}>
      <div className="tabs" ref={tabsRef}>
        <button className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>Nhân sự</button>
        <button className={tab === 'convs' ? 'on' : ''} onClick={() => setTab('convs')}>Trò chuyện</button>
        <button className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')} title={`${openTasks} việc chưa xong`}>Việc{openTasks > 0 && <span className="count">{openTasks}</span>}</button>
        <button className="ghost icon-btn collapse" title={`Thu gọn cột trái (${MOD}B)`} aria-label="Thu gọn cột trái" onClick={onHide}><Icon name="panel" className="left" /></button>
      </div>
      {tab === 'people' && (
        <>
          <div className="side-tools">
            <div className="row-btns">
              {search}
              <Menu label="Tuỳ chọn danh bạ">
                <button onClick={() => setEditDept({})}><Icon name="plus" />Thêm phòng ban…</button>
                <button onClick={() => saveClosed(closed.size ? new Set() : new Set(groups.map(([g]) => g)))}><Icon name="chevron" />{closed.size ? 'Mở tất cả phòng' : 'Thu gọn tất cả phòng'}</button>
                <button onClick={() => summarize(ctx, true)} disabled={s.summary?.running || !missingProfiles(p).length} title="Claude (Haiku) viết hồ sơ ngắn cho agent chưa có giới thiệu, hoặc file agent đã đổi"><Icon name="sparkle" />Viết giới thiệu {missingProfiles(p).length ? `(${missingProfiles(p).length} người thiếu)` : '(đã đủ)'}</button>
                <button onClick={() => summarize(ctx, false)} disabled={s.summary?.running}><Icon name="refresh" />Viết lại mọi giới thiệu</button>
                <button role="menuitemcheckbox" aria-checked={showHidden} onClick={() => setShowHidden(!showHidden)}><Icon name={showHidden ? 'check' : 'users'} />{showHidden ? 'Đang hiện người đã ẩn' : 'Hiện người đã ẩn'}</button>
              </Menu>
            </div>
            <SummaryJob ctx={ctx} />
            <button className="ghost manager-btn" onClick={() => openManager(ctx)} title="Xếp phòng ban, tạo nhóm, cuộc trò chuyện, phòng họp bằng lời"><Icon name="bot" />Nhờ Bot quản lý sắp xếp</button>
          </div>
          <div className="scroll">
            {convFirst && hitList}
            {q.trim() && !hits.length && !people.length && <Empty icon="search" title="Không tìm thấy">Thử tên người, vai trò, phòng ban hoặc tên cuộc trò chuyện.</Empty>}
            {groups.map(([g, { list, icon, total }]) => {
              const convId = p.depts?.[g]?.convId;
              const open = !!q || !closed.has(g); // đang tìm thì mở hết để thấy kết quả
              return (
                <div key={g} className={'group' + (dropDept === g ? ' drop' : '')} {...dropTo(g)}>
                  <div className="group-head" role="button" tabIndex={0} aria-expanded={open} onClick={() => toggleDept(g)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggleDept(g))}>
                    <Chevron open={open} />
                    <span className="group-icon">{icon}</span><b className="grow">{g}</b><span className="muted small">{list.length}</span>
                    <button className="ghost small" title="Đổi tên, biểu tượng" aria-label={`Sửa phòng ${g}`} onClick={(e) => { e.stopPropagation(); setEditDept({ name: g, icon }); }}><Icon name="edit" size={13} /></button>
                  </div>
                  {open && total > 0 && (
                    <div className={'row dept-chat' + (sel?.type === 'conv' && sel.id === convId ? ' sel' : '')} {...act(() => deptChat(g))} title="Tin không tag ai sẽ đến trưởng phòng; @all để hỏi cả phòng">
                      <span className="dept-chat-icon"><Icon name="chat" size={14} /></span>
                      <div className="row-text"><div className="row-title">Nhắn cả phòng</div></div>
                      {s.running[convId] && <span className="dot live" />}
                    </div>
                  )}
                  {open && !list.length && <div className="muted small group-empty">Kéo agent vào đây</div>}
                  {open && list.map((a) => (
                    <div key={a.id} className={'row' + (sel?.type === 'agent' && sel.id === a.id ? ' sel' : '') + (a.hidden ? ' dim' : '') + (dragAgent?.id === a.id ? ' dragging' : '')} {...act(() => setSel({ type: 'agent', id: a.id }))}
                      draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(TAB_MIME, 'agent:' + a.id); setDragAgent({ id: a.id, dept: g }); }} onDragEnd={() => { setDragAgent(null); setDropDept(null); }}>
                      <span className="mention-av"><Avatar agent={a} size={28} />{agentState[a.id] && <span className={'busy ' + agentState[a.id]} title={agentState[a.id] === 'waiting' ? 'Đang chờ bạn duyệt' : 'Đang làm'} />}</span>
                      <div className="row-text"><div className="row-title">{nameOf(a)}</div><div className="row-sub">{a.domain || a.description}</div></div>
                      {openByOwner[a.id] > 0 && <span className="chip tiny" title="Việc chưa xong">{openByOwner[a.id]} việc</span>}
                      {a.model !== 'inherit' && <span className="model-tag" title="Model ghi trong file agent">{a.model}</span>}
                    </div>
                  ))}
                </div>
              );
            })}
            {!convFirst && hitList}
            {!q && <div className="muted small pad">Kéo agent sang phòng khác để chuyển phòng.</div>}
          </div>
          {editDept && <GroupEditor group={editDept} title={editDept.name ? 'Sửa phòng ban' : 'Phòng ban mới'} placeholder="Tên phòng (vd: Gameplay)" onClose={() => setEditDept(null)}
            save={(name, icon) => (editDept.name ? call('dept.update', { project: ctx.project, name: editDept.name, patch: { name, icon } }) : call('dept.create', { project: ctx.project, name, icon }))}
            remove={editDept.name && p.depts?.[editDept.name] ? { msg: `Xoá phòng "${editDept.name}"? Thành viên về phòng mặc định theo roster.`, run: () => call('dept.delete', { project: ctx.project, name: editDept.name }) } : null} />}
        </>
      )}
      {tab === 'convs' && <div className="side-tools">{search}</div>}
      {tab === 'convs' && q.trim() && <div className="scroll">{hitList || <Empty icon="search" title="Không tìm thấy">Không có cuộc trò chuyện nào tên như vậy.</Empty>}</div>}
      {tab === 'convs' && !q.trim() && <Conversations ctx={ctx} sel={sel} convs={convs} />}
      {tab === 'tasks' && (
        <>
          <div className="side-tools"><button className="primary" onClick={() => setModal({ type: 'newTask' })}><Icon name="plus" />Giao việc</button></div>
          <div className="scroll">
            {!tasks.length && <Empty icon="task" title="Chưa có việc nào">Giao việc ở nút phía trên, từ biên bản họp, hoặc ngay dưới câu trả lời của một agent.</Empty>}
            {Object.keys(TASK_VI).map((st) => {
              const list = tasks.filter((t) => t.status === st);
              return list.length > 0 && (
                <div key={st} className="group">
                  <div className="group-title">{TASK_VI[st]} <span className="muted">· {list.length}</span></div>
                  {list.map((t) => (
                    <div key={t.id} className={'row' + (sel?.type === 'conv' && sel.id === t.convId ? ' sel' : '')} {...act(() => setSel({ type: 'conv', id: t.convId }))}
                      draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(TAB_MIME, 'conv:' + t.convId); }}>
                      <Avatar agent={ctx.agentMap[t.owner]} id={t.owner} size={24} />
                      <div className="row-text"><div className="row-title">{t.parent ? '↳ ' : ''}{t.title}</div><div className="row-sub">@{t.owner}{t.cost ? ` · $${t.cost.toFixed(3)}` : ''}</div></div>
                      {t.status === 'running' && <span className="dot live" title="Đang làm" />}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
}

// Mở cuộc chat với bot quản lý (chỉ một cuộc, chưa có thì tạo)
async function openManager({ p, project, setSel }) {
  const c = p.conversations.find((x) => x.type === 'direct' && x.agents[0] === MANAGER_ID) ?? await call('conv.create', { project, agents: [MANAGER_ID], title: 'Bot quản lý' });
  setSel({ type: 'conv', id: c.id });
}

const missingProfiles = (p) => p.agents.filter((a) => !a.profile && !a.error);
async function summarize({ p, project }, onlyMissing) {
  const list = onlyMissing ? missingProfiles(p) : p.agents.filter((a) => !a.error);
  const tok = list.reduce((n, a) => n + estTokens(a), 0);
  if (list.length && await ask(`Claude (Haiku) sẽ viết giới thiệu cho ${list.length} agent.\nƯớc tính ~${Math.round(tok / 1000)}k token, trừ vào hạn mức gói. Tiếp tục?`, 'Viết giới thiệu', false)) call('agent.summarizeAll', { project, onlyMissing }).catch((e) => tell('Không viết được giới thiệu\n' + e.message));
}

// Tiến độ và kết quả viết giới thiệu; chưa chạy lần nào thì không hiện gì
function SummaryJob({ ctx }) {
  const { project, s: { summary: job } } = ctx;
  if (!job?.total) return null;
  if (!job.running) return <div className="small muted">Đã viết {job.done - job.failed.length}/{job.total} giới thiệu{job.failed.length ? ` · lỗi ${job.failed.length}: ${job.failed.map((f) => f.id).join(', ')}` : ''}{job.cost ? ` · ≈$${job.cost.toFixed(3)}` : ''}</div>;
  return (
    <div className="summary-job">
      <div className="row-btns small"><span className="grow">Đang viết giới thiệu {job.done}/{job.total}</span><button className="link" onClick={() => call('agent.summarizeCancel', { project })}>Huỷ</button></div>
      <div className="bar full"><div style={{ width: (job.done / job.total) * 100 + '%' }} /></div>
    </div>
  );
}

// Nút ⋯ mở danh sách lệnh; chọn xong, bấm ra ngoài hoặc Esc thì đóng
function Menu({ label, children }) {
  const [open, setOpen] = useState(false); const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (e.key === 'Escape' || (e.type === 'mousedown' && !ref.current?.contains(e.target))) setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return (
    <span className="menu-anchor" ref={ref}>
      <button className="ghost icon-btn" aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="more" /></button>
      {open && <div className="menu" onClick={() => setOpen(false)}>{children}</div>}
    </span>
  );
}

// Trò chuyện chia 3 tab con: Chung (nhóm, họp — xếp được vào nhóm), Riêng (1-1 với một agent), Claude (chat thuần, bot quản lý)
const SECTIONS = [['home', 'Chung'], ['dm', 'Riêng'], ['ai', 'Claude']];
const sectionOf = (c) => (c.agents.length === 1 && ['claude', MANAGER_ID].includes(c.agents[0]) ? 'ai' : c.type === 'direct' ? 'dm' : 'home');
const ICONS = ['📁', '🎮', '🎨', '🧩', '🚀', '🧪', '🐞', '📣', '💡', '🗓️', '📋', '🎵', '🧠', '⚙️', '🌟', '🔥', '🏆', '📦', '🛠️', '💬', '🌱', '🧭', '🎯', '📚'];

function Conversations({ ctx, sel, convs }) {
  const { p, project, setSel, setModal, s, agentMap } = ctx;
  const [section, setSection] = useState(() => { try { return localStorage.getItem('studio.convSection') || 'home'; } catch { return 'home'; } });
  const pick = (k) => { setSection(k); try { localStorage.setItem('studio.convSection', k); } catch { /* bỏ qua */ } };
  // mở cuộc trò chuyện từ nơi khác (màn hình chào, tạo mới…) thì nhảy đúng tab con
  const selConv = sel?.type === 'conv' ? convs.find((c) => c.id === sel.id) : null;
  useEffect(() => { if (selConv) pick(sectionOf(selConv)); }, [selConv?.id]);
  const [editing, setEditing] = useState(null); // nhóm đang sửa; {} = tạo mới
  const [dragId, setDragId] = useState(null);
  const [dropOn, setDropOn] = useState(null);
  const groups = [...(p.convGroups ?? [])].sort((a, b) => a.createdAt - b.createdAt);
  const list = convs.filter((c) => sectionOf(c) === section);
  const count = (k) => convs.filter((c) => sectionOf(c) === k).length;
  const ungrouped = list.filter((c) => !c.groupId || !groups.some((g) => g.id === c.groupId));
  const drop = (key, groupId) => ({
    onDragOver: (e) => { if (!dragId) return; e.preventDefault(); if (dropOn !== key) setDropOn(key); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropOn(null); },
    onDrop: (e) => { e.preventDefault(); setDropOn(null); if (dragId) call('conv.update', { project, id: dragId, patch: { groupId } }); setDragId(null); },
  });
  // hàm trả JSX (không phải component) để hàng không bị dựng lại khi đang kéo
  const row = (c) => {
    const other = c.type === 'direct' ? agentMap[c.agents[0]] : null;
    return (
      <div key={c.id} className={'row' + (sel?.type === 'conv' && sel.id === c.id ? ' sel' : '') + (dragId === c.id ? ' dragging' : '')} {...act(() => setSel({ type: 'conv', id: c.id }))}
        draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(TAB_MIME, 'conv:' + c.id); setDragId(c.id); }} onDragEnd={() => { setDragId(null); setDropOn(null); }}>
        <div className="stack">{c.agents.slice(0, 3).map((a) => <Avatar key={a} agent={agentMap[a]} id={a} size={22} />)}</div>
        <div className="row-text">
          <div className="row-title">{c.title}</div>
          <div className="row-sub">{[section === 'home' ? (c.kind === 'meeting' ? 'Họp' : 'Nhóm') + ` ${c.agents.length} người` : section === 'dm' && (other?.domain || c.agents[0]), c.mode === 'work' && 'Làm việc', c.minutes && 'có biên bản', ago(c.updatedAt)].filter(Boolean).join(' · ')}</div>
        </div>
        {s.running[c.id] && <span className="dot live" title="Đang chạy" />}
      </div>
    );
  };
  return (
    <>
      <div className="subtabs">{SECTIONS.map(([k, label]) => <button key={k} className={section === k ? 'on' : ''} onClick={() => pick(k)}>{label}{count(k) > 0 && <span className="count">{count(k)}</span>}</button>)}</div>
      {section === 'home' && (
        <div className="side-tools row-btns">
          <button className="primary" onClick={() => setModal({ type: 'newConv' })}><Icon name="plus" />Trò chuyện, họp</button>
          <button onClick={() => setEditing({})} title="Tạo nhóm để xếp các cuộc trò chuyện"><Icon name="folder" />Nhóm</button>
        </div>
      )}
      {section === 'dm' && <div className="side-tools row-btns"><button className="primary" onClick={() => setModal({ type: 'newConv', dm: true })}><Icon name="plus" />Nhắn riêng cho một người</button></div>}
      {section === 'ai' && <div className="side-tools row-btns"><button className="primary" onClick={async () => { const c = await call('conv.create', { project, agents: [] }); setSel({ type: 'conv', id: c.id }); }}><Icon name="plus" />Chat với Claude</button><button onClick={() => openManager(ctx)} title="Xếp phòng ban, tạo nhóm, cuộc trò chuyện, phòng họp bằng lời"><Icon name="bot" />Bot</button></div>}
      <div className="scroll">
        {section !== 'home' && !list.length && <Empty icon="chat" title={section === 'dm' ? 'Chưa nhắn riêng ai' : 'Chưa chat với Claude'}>{section === 'dm' ? 'Nhắn riêng để hỏi nhanh một người trong đội.' : 'Claude ở đây không giữ vai trò agent nào.'}</Empty>}
        {section !== 'home' && list.map(row)}
        {section === 'home' && <>
          {!list.length && !groups.length && <Empty icon="users" title="Chưa có cuộc nào">Rủ vài người vào một cuộc trò chuyện hoặc cuộc họp để bắt đầu.</Empty>}
          {(ungrouped.length > 0 || (dragId && groups.length > 0)) && (
            <div className={'group' + (dropOn === 'none' ? ' drop' : '')} {...drop('none', null)}>
              {groups.length > 0 && <div className="group-title">Chưa xếp nhóm · {ungrouped.length}</div>}
              {ungrouped.map(row)}
            </div>
          )}
          {groups.map((g) => {
            const items = list.filter((c) => c.groupId === g.id);
            return (
              <div key={g.id} className={'group group-box' + (g.collapsed ? ' collapsed' : '') + (dropOn === g.id ? ' drop' : '')} {...drop(g.id, g.id)}>
                <div className="group-head" aria-expanded={!g.collapsed} {...act(() => call('group.update', { project, id: g.id, patch: { collapsed: !g.collapsed } }))}>
                  <Chevron open={!g.collapsed} />
                  <span className="group-icon">{g.icon}</span>
                  <b className="grow">{g.name}</b><span className="muted small">{items.length}</span>
                  <button className="ghost small" title="Tạo trò chuyện trong nhóm này" aria-label={`Tạo trò chuyện trong nhóm ${g.name}`} onClick={(e) => { e.stopPropagation(); setModal({ type: 'newConv', groupId: g.id }); }}><Icon name="plus" size={13} /></button>
                  <button className="ghost small" title="Đổi tên, biểu tượng" aria-label={`Sửa nhóm ${g.name}`} onClick={(e) => { e.stopPropagation(); setEditing(g); }}><Icon name="edit" size={13} /></button>
                </div>
                {!g.collapsed && items.map(row)}
                {!g.collapsed && !items.length && <div className="muted small group-empty">Kéo cuộc trò chuyện vào đây</div>}
              </div>
            );
          })}
          {groups.length > 0 && <div className="muted small pad">Kéo-thả để xếp nhóm, hoặc chọn nhóm trong menu ⋯ của cuộc trò chuyện.</div>}
        </>}
      </div>
      {editing && <GroupEditor group={editing} onClose={() => setEditing(null)}
        save={(name, icon) => (editing.id ? call('group.update', { project, id: editing.id, patch: { name, icon } }) : call('group.create', { project, name, icon }))}
        remove={editing.id ? { msg: `Xoá nhóm "${editing.name}"? Các cuộc trò chuyện trong nhóm về "Chưa xếp nhóm", không bị xoá.`, run: () => call('group.delete', { project, id: editing.id }) } : null} />}
    </>
  );
}

function GroupEditor({ group, onClose, save: doSave, remove: doRemove, title, placeholder = 'Tên nhóm (vd: Game jigsaw)' }) {
  const isNew = !group.id && !group.name;
  const [name, setName] = useState(group.name ?? '');
  const [icon, setIcon] = useState(group.icon ?? '📁');
  const [err, setErr] = useState('');
  const save = async () => { try { await doSave(name, icon); onClose(); } catch (e) { setErr(e.message); } };
  const remove = async () => { if (await ask(doRemove.msg.replace('? ', '?\n'), 'Xoá')) { await doRemove.run(); onClose(); } };
  return (
    <Modal className="narrow" title={title ?? 'Nhóm'} onClose={onClose}>
        <ModalHead title={title ?? (isNew ? 'Nhóm mới' : 'Sửa nhóm')} onClose={onClose} />
        <div className="row-btns"><span className="group-icon big">{icon}</span><input className="grow" aria-label={title ?? 'Tên nhóm'} autoFocus placeholder={placeholder} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && save()} /></div>
        <div className="icon-grid">{ICONS.map((i) => <button key={i} className={'ghost' + (i === icon ? ' on' : '')} onClick={() => setIcon(i)} aria-label={'Biểu tượng ' + i}>{i}</button>)}</div>
        <input placeholder="Hoặc gõ / dán một emoji khác" onChange={(e) => { const v = e.target.value.trim(); if (v) setIcon([...new Intl.Segmenter().segment(v)][0].segment); }} />
        {err && <div className="issue error">{err}</div>}
        <div className="row-btns">{doRemove && <button className="danger" onClick={remove}>Xoá</button>}<div className="spacer" /><button onClick={onClose}>Huỷ</button><button className="primary" disabled={!name.trim()} onClick={save}>{isNew ? 'Tạo' : 'Lưu'}</button></div>
    </Modal>
  );
}
