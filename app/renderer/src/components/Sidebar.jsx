import { useEffect, useMemo, useState } from 'react';
import { call } from '../api.js';
import { Avatar, deptOf, MANAGER_ID, nameOf, TASK_VI } from './Common.jsx';

// Ước tính token một lần viết giới thiệu: prompt (~4 ký tự/token, tối đa 12k ký tự) + ~350 token trả lời
const estTokens = (a) => Math.round(Math.min(a.bodyChars ?? 4000, 12000) / 4) + 600;

export default function Sidebar({ ctx, sel }) {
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
      if (q && !(`${a.id} ${a.override?.displayName ?? ''} ${a.description}`.toLowerCase().includes(q.toLowerCase()))) continue;
      const e = add(dept);
      if (dept === a.group) e.order = Math.min(e.order, a.groupOrder ?? 99);
      e.list.push({ ...a, hidden }); if (!hidden) e.total++;
    }
    return Object.entries(g).sort((a, b) => a[1].order - b[1].order || a[1].created - b[1].created);
  }, [p.agents, p.depts, q, showHidden, hiddenGroups]);
  const [dragAgent, setDragAgent] = useState(null);
  const [dropDept, setDropDept] = useState(null);
  const [editDept, setEditDept] = useState(null); // {} = tạo mới
  // phòng đang thu gọn: tuỳ chọn riêng của máy này, lưu trình duyệt
  const [closed, setClosed] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('studio.deptClosed') || '[]')); } catch { return new Set(); } });
  const saveClosed = (set) => { setClosed(set); try { localStorage.setItem('studio.deptClosed', JSON.stringify([...set])); } catch { /* bỏ qua */ } };
  const toggleDept = (g) => { const n = new Set(closed); n.has(g) ? n.delete(g) : n.add(g); saveClosed(n); };
  const deptChat = (name) => call('dept.chat', { project: ctx.project, name }).then((c) => setSel({ type: 'conv', id: c.id })).catch((e) => alert(e.message));
  const dropTo = (name) => ({
    onDragOver: (e) => { if (!dragAgent) return; e.preventDefault(); if (dropDept !== name) setDropDept(name); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropDept(null); },
    onDrop: (e) => { e.preventDefault(); setDropDept(null); if (dragAgent && name !== dragAgent.dept) call('dept.assign', { project: ctx.project, agents: [dragAgent.id], dept: name }).catch((er) => alert(er.message)); setDragAgent(null); },
  });

  const busy = (convId) => s.running[convId];
  // agent đang làm ở bất kỳ cuộc trò chuyện nào (chờ duyệt ưu tiên hiện) và số việc chưa xong
  const agentState = useMemo(() => {
    const m = {};
    for (const [k, v] of Object.entries(s.statuses)) { const id = k.split(':')[1]; if (v.status === 'waiting') m[id] = 'waiting'; else if (['thinking', 'working'].includes(v.status)) m[id] ??= 'busy'; }
    return m;
  }, [s.statuses]);
  const openByOwner = useMemo(() => { const m = {}; for (const t of p.tasks ?? []) if (t.status !== 'done') m[t.owner] = (m[t.owner] ?? 0) + 1; return m; }, [p.tasks]);
  const convs = p.conversations.filter((c) => !c.taskId); // cuộc trò chuyện của task nằm ở tab Việc
  const tasks = p.tasks ?? [];
  const openTasks = tasks.filter((t) => t.status !== 'done').length;
  return (
    <aside className="sidebar">
      <div className="tabs">
        <button className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>Nhân sự ({p.agents.length})</button>
        <button className={tab === 'convs' ? 'on' : ''} onClick={() => setTab('convs')}>Trò chuyện ({convs.length})</button>
        <button className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')} title="Việc chưa xong">Việc ({openTasks})</button>
      </div>
      {tab === 'people' && (
        <>
          <div className="side-tools">
            <input placeholder="Tìm agent…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="row-btns">
              <button className="small grow" onClick={() => openManager(ctx)} title="Nhắn bot để xếp phòng ban, tạo nhóm, cuộc trò chuyện, phòng họp bằng lời">🤖 Bot quản lý</button>
              <button className="small" onClick={() => setEditDept({})}>＋ Phòng ban</button>
              <button className="small ghost" title={closed.size ? 'Mở tất cả phòng' : 'Thu gọn tất cả phòng'} aria-label={closed.size ? 'Mở tất cả phòng' : 'Thu gọn tất cả phòng'} onClick={() => saveClosed(closed.size ? new Set() : new Set(groups.map(([g]) => g)))}>{closed.size ? '⊞' : '⊟'}</button>
            </div>
            <SummaryAll ctx={ctx} />
            <label className="small"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> hiện agent đã ẩn</label>
          </div>
          <div className="scroll">
            {groups.map(([g, { list, icon, total }]) => {
              const convId = p.depts?.[g]?.convId;
              const open = !!q || !closed.has(g); // đang tìm thì mở hết để thấy kết quả
              return (
                <div key={g} className={'group' + (dropDept === g ? ' drop' : '')} {...dropTo(g)}>
                  <div className="group-head" role="button" tabIndex={0} aria-expanded={open} onClick={() => toggleDept(g)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggleDept(g))}>
                    <svg className={'chev' + (open ? '' : ' closed')} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    <span className="group-icon">{icon}</span><b className="grow">{g}</b><span className="muted small">{list.length}</span>
                    <button className="ghost small" title="Đổi tên, biểu tượng" aria-label={`Sửa phòng ${g}`} onClick={(e) => { e.stopPropagation(); setEditDept({ name: g, icon }); }}>✎</button>
                  </div>
                  {open && total > 0 && (
                    <div className={'row dept-chat' + (sel?.type === 'conv' && sel.id === convId ? ' sel' : '')} onClick={() => deptChat(g)} title="Tin không tag ai sẽ đến trưởng phòng; @all để hỏi cả phòng">
                      <span className="dept-chat-icon">💬</span>
                      <div className="row-text"><div className="row-title">Nhắn tin cả phòng</div><div className="row-sub">{total} người{s.running[convId] ? ' · đang trả lời' : ''}</div></div>
                      {s.running[convId] && <span className="dot live" />}
                    </div>
                  )}
                  {open && !list.length && <div className="muted small group-empty">Kéo agent vào đây</div>}
                  {open && list.map((a) => (
                    <div key={a.id} className={'row' + (sel?.type === 'agent' && sel.id === a.id ? ' sel' : '') + (a.hidden ? ' dim' : '') + (dragAgent?.id === a.id ? ' dragging' : '')} onClick={() => setSel({ type: 'agent', id: a.id })}
                      draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setDragAgent({ id: a.id, dept: g }); }} onDragEnd={() => { setDragAgent(null); setDropDept(null); }}>
                      <span className="mention-av"><Avatar agent={a} size={28} />{agentState[a.id] && <span className={'busy ' + agentState[a.id]} title={agentState[a.id] === 'waiting' ? 'Đang chờ bạn duyệt' : 'Đang làm'} />}</span>
                      <div className="row-text"><div className="row-title">{nameOf(a)}</div><div className="row-sub">{a.domain || a.description}</div></div>
                      {openByOwner[a.id] > 0 && <span className="chip tiny" title="Việc chưa xong">{openByOwner[a.id]} việc</span>}
                      {a.model !== 'inherit' && <span className="chip tiny">{a.model}</span>}
                    </div>
                  ))}
                </div>
              );
            })}
            <div className="muted small pad">Kéo agent sang phòng khác để chuyển phòng.</div>
          </div>
          {editDept && <GroupEditor group={editDept} title={editDept.name ? 'Sửa phòng ban' : 'Phòng ban mới'} placeholder="Tên phòng (vd: Gameplay)" onClose={() => setEditDept(null)}
            save={(name, icon) => (editDept.name ? call('dept.update', { project: ctx.project, name: editDept.name, patch: { name, icon } }) : call('dept.create', { project: ctx.project, name, icon }))}
            remove={editDept.name && p.depts?.[editDept.name] ? { msg: `Xoá phòng "${editDept.name}"? Thành viên về phòng mặc định theo roster.`, run: () => call('dept.delete', { project: ctx.project, name: editDept.name }) } : null} />}
        </>
      )}
      {tab === 'convs' && <Conversations ctx={ctx} sel={sel} convs={convs} />}
      {tab === 'tasks' && (
        <>
          <div className="side-tools"><button className="primary" onClick={() => setModal({ type: 'newTask' })}>＋ Giao việc</button></div>
          <div className="scroll">
            {!tasks.length && <div className="muted pad">Chưa có việc. Giao ở đây, từ biên bản họp, hoặc nút "Giao việc" dưới đề xuất HANDOFF.</div>}
            {Object.keys(TASK_VI).map((st) => {
              const list = tasks.filter((t) => t.status === st);
              return list.length > 0 && (
                <div key={st} className="group">
                  <div className="group-title">{TASK_VI[st]} <span className="muted">· {list.length}</span></div>
                  {list.map((t) => (
                    <div key={t.id} className={'row' + (sel?.type === 'conv' && sel.id === t.convId ? ' sel' : '')} onClick={() => setSel({ type: 'conv', id: t.convId })}>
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

function SummaryAll({ ctx }) {
  const { p, project, s } = ctx;
  const job = s.summary;
  const missing = p.agents.filter((a) => !a.profile && !a.error);
  if (job?.running) {
    return (
      <div className="summary-job">
        <div className="small">Đang viết giới thiệu {job.done}/{job.total}{job.current?.length ? ` · ${job.current.join(', ')}` : ''}</div>
        <div className="bar full"><div style={{ width: (job.total ? (job.done / job.total) * 100 : 0) + '%' }} /></div>
        <button className="small" onClick={() => call('agent.summarizeCancel', { project })}>Huỷ</button>
      </div>
    );
  }
  const run = (onlyMissing) => {
    const list = onlyMissing ? missing : p.agents.filter((a) => !a.error);
    if (!list.length) return;
    const tok = list.reduce((n, a) => n + estTokens(a), 0);
    if (confirm(`Claude (Haiku) sẽ viết giới thiệu cho ${list.length} agent.\nƯớc tính ~${Math.round(tok / 1000)}k token, trừ vào hạn mức gói. Tiếp tục?`)) {
      call('agent.summarizeAll', { project, onlyMissing }).catch((e) => alert(e.message));
    }
  };
  return (
    <div className="summary-job">
      <div className="row-btns">
        <button className="small grow" disabled={!missing.length} onClick={() => run(true)} title="Claude (Haiku) viết hồ sơ ngắn cho agent chưa có giới thiệu, hoặc file agent đã đổi">
          ✨ Giới thiệu{missing.length ? ` (${missing.length} thiếu)` : ' (đủ)'}
        </button>
        <button className="small ghost" onClick={() => run(false)} title="Viết lại giới thiệu cho tất cả agent">↻ Tất cả</button>
      </div>
      {job && !job.running && job.total > 0 && (
        <div className="small muted">Xong {job.done - job.failed.length}/{job.total}{job.failed.length ? ` · lỗi ${job.failed.length}: ${job.failed.map((f) => f.id).join(', ')}` : ''}{job.cost ? ` · ≈$${job.cost.toFixed(3)}` : ''}</div>
      )}
    </div>
  );
}

// Trò chuyện chia 3 tab con: Home (nhóm, họp — xếp được vào nhóm), DM (1-1 với một agent), AI (chat thuần với Claude)
const SECTIONS = [['home', '🏠 Home'], ['dm', '💬 DM'], ['ai', '✳ AI']];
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
      <div key={c.id} className={'row' + (sel?.type === 'conv' && sel.id === c.id ? ' sel' : '') + (dragId === c.id ? ' dragging' : '')} onClick={() => setSel({ type: 'conv', id: c.id })}
        draggable={section === 'home'} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setDragId(c.id); }} onDragEnd={() => { setDragId(null); setDropOn(null); }}>
        <div className="stack">{c.agents.slice(0, 3).map((a) => <Avatar key={a} agent={agentMap[a]} id={a} size={22} />)}</div>
        <div className="row-text">
          <div className="row-title">{c.title}</div>
          <div className="row-sub">{section === 'home' ? `${c.kind === 'meeting' ? 'Họp' : 'Nhóm'} · ${c.agents.length} người · ${c.mode === 'discuss' ? 'Thảo luận' : 'Làm việc'}${c.minutes ? ' · có biên bản' : ''}` : section === 'dm' ? `${other?.domain || c.agents[0]} · ${c.mode === 'discuss' ? 'Thảo luận' : 'Làm việc'}` : c.mode === 'discuss' ? 'Thảo luận' : 'Làm việc'}</div>
        </div>
        {s.running[c.id] && <span className="dot live" title="Đang chạy" />}
      </div>
    );
  };
  return (
    <>
      <div className="subtabs">{SECTIONS.map(([k, label]) => <button key={k} className={section === k ? 'on' : ''} onClick={() => pick(k)}>{label} <span className="muted">{count(k)}</span></button>)}</div>
      {section === 'home' && (
        <div className="side-tools row-btns">
          <button className="primary" onClick={() => setModal({ type: 'newConv' })}>＋ Trò chuyện / họp</button>
          <button onClick={() => setEditing({})} title="Tạo nhóm để xếp các cuộc trò chuyện">＋ Nhóm</button>
        </div>
      )}
      {section === 'dm' && <div className="side-tools row-btns"><button className="primary" onClick={() => setModal({ type: 'newConv', dm: true })}>＋ Nhắn riêng cho một người</button></div>}
      {section === 'ai' && <div className="side-tools row-btns"><button className="primary" onClick={async () => { const c = await call('conv.create', { project, agents: [] }); setSel({ type: 'conv', id: c.id }); }}>＋ Chat mới với Claude</button><button onClick={() => openManager(ctx)} title="Xếp phòng ban, tạo nhóm, cuộc trò chuyện, phòng họp bằng lời">🤖 Bot quản lý</button></div>}
      <div className="scroll">
        {section !== 'home' && !list.length && <div className="muted pad">{section === 'dm' ? 'Chưa có tin nhắn riêng. Nhắn riêng để hỏi nhanh một người.' : 'Chưa có chat với Claude. Claude ở đây không giữ vai trò agent nào.'}</div>}
        {section !== 'home' && list.map(row)}
        {section === 'home' && <>
          {!list.length && !groups.length && <div className="muted pad">Chưa có cuộc trò chuyện nhóm hay cuộc họp nào.</div>}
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
                <div className="group-head" onClick={() => call('group.update', { project, id: g.id, patch: { collapsed: !g.collapsed } })}>
                  <svg className={'chev' + (g.collapsed ? ' closed' : '')} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  <span className="group-icon">{g.icon}</span>
                  <b className="grow">{g.name}</b><span className="muted small">{items.length}</span>
                  <button className="ghost small" title="Tạo trò chuyện trong nhóm này" aria-label={`Tạo trò chuyện trong nhóm ${g.name}`} onClick={(e) => { e.stopPropagation(); setModal({ type: 'newConv', groupId: g.id }); }}>＋</button>
                  <button className="ghost small" title="Đổi tên, biểu tượng" aria-label={`Sửa nhóm ${g.name}`} onClick={(e) => { e.stopPropagation(); setEditing(g); }}>✎</button>
                </div>
                {!g.collapsed && items.map(row)}
                {!g.collapsed && !items.length && <div className="muted small group-empty">Kéo cuộc trò chuyện vào đây</div>}
              </div>
            );
          })}
          {groups.length > 0 && <div className="muted small pad">Kéo-thả để xếp nhóm, hoặc chọn nhóm trong menu ⚙ của cuộc trò chuyện.</div>}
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
  const remove = async () => { if (confirm(doRemove.msg)) { await doRemove.run(); onClose(); } };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal narrow" onClick={(e) => e.stopPropagation()}>
        <h3>{title ?? (isNew ? 'Nhóm mới' : 'Sửa nhóm')}</h3>
        <div className="row-btns"><span className="group-icon big">{icon}</span><input className="grow" autoFocus placeholder={placeholder} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && save()} /></div>
        <div className="icon-grid">{ICONS.map((i) => <button key={i} className={'ghost' + (i === icon ? ' on' : '')} onClick={() => setIcon(i)} aria-label={'Biểu tượng ' + i}>{i}</button>)}</div>
        <input placeholder="Hoặc gõ / dán một emoji khác" onChange={(e) => { const v = e.target.value.trim(); if (v) setIcon([...new Intl.Segmenter().segment(v)][0].segment); }} />
        {err && <div className="issue error">{err}</div>}
        <div className="row-btns">{doRemove && <button className="danger" onClick={remove}>Xoá</button>}<div className="spacer" /><button onClick={onClose}>Huỷ</button><button className="primary" disabled={!name.trim()} onClick={save}>{isNew ? 'Tạo' : 'Lưu'}</button></div>
      </div>
    </div>
  );
}
