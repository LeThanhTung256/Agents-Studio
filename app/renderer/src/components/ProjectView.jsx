import { useEffect, useRef, useState } from 'react';
import { call, on, studio } from '../api.js';
import { useProject, loadMessages } from './useProject.js';
import { UsageBar, useAgentMap } from './Common.jsx';
import Sidebar from './Sidebar.jsx';
import ChatView from './ChatView.jsx';
import FileViewer from './FileViewer.jsx';
import AgentProfile from './AgentProfile.jsx';
import ActivityPanel from './ActivityPanel.jsx';
import NewConversation from './NewConversation.jsx';
import Settings from './Settings.jsx';
import NewTask from './NewTask.jsx';

export default function ProjectView({ projectPath, panel, active = true, projectName }) {
  const [s, d] = useProject(projectPath);
  const [sel, setSel] = useState(panel?.startsWith('conv:') ? { type: 'conv', id: panel.slice(5) } : null);
  const [modal, setModal] = useState(null);
  const agentMap = useAgentMap(s.p?.agents);
  // panel phải: tab đang mở + gập; nhớ theo máy (localStorage chỉ là tiện ích, lỗi thì dùng mặc định)
  const [panelState, setPanelState] = useState(() => { try { return JSON.parse(localStorage.getItem('studio.panel')) ?? { tab: 'progress', collapsed: false }; } catch { return { tab: 'progress', collapsed: false }; } });
  useEffect(() => { try { localStorage.setItem('studio.panel', JSON.stringify(panelState)); } catch { /* bỏ qua */ } }, [panelState]);
  const nApprovals = s.p?.approvals?.length ?? 0;
  const prevApprovals = useRef(0);
  // có yêu cầu duyệt mới thì mở tab Duyệt: agent đang dừng chờ bạn
  useEffect(() => { if (nApprovals > prevApprovals.current) setPanelState({ tab: 'approvals', collapsed: false }); prevApprovals.current = nApprovals; }, [nApprovals]);

  // <title> của trang đè tên cửa sổ Electron, nên đặt ở đây (đổi tên hiển thị cũng cập nhật theo)
  useEffect(() => { if (s.p?.name && !panel && active) document.title = `${s.p.root === s.p.studio ? '' : projectName + ' · '}${s.p.name} — AgentsStudio`; }, [s.p?.name, panel, active, projectName]);
  useEffect(() => on('project.deleted', (x) => { if (panel && x.key === projectPath) window.close(); }), [panel, projectPath]);

  useEffect(() => { if (sel?.type === 'conv' && !s.messages[sel.id]) loadMessages(d, projectPath, sel.id); }, [sel, projectPath]);

  if (s.loading) return <div className="center muted">Đang mở studio…</div>;
  if (s.error) return <div className="center"><div className="issue error">{s.error}</div></div>;
  const p = s.p;
  const conv = sel?.type === 'conv' ? p.conversations.find((c) => c.id === sel.id) : null;
  const ctx = { s, d, p, project: projectPath, agentMap, setSel, setModal };

  if (panel) return <div className="panel-window">{conv ? <ChatView ctx={ctx} conv={conv} detached /> : <div className="center muted">Không tìm thấy cuộc trò chuyện.</div>}</div>;

  const issues = p.health?.issues ?? [];
  const worst = issues.some((i) => i.level === 'error') ? 'error' : issues.some((i) => i.level === 'warn') ? 'warn' : 'ok';
  return (
    <div className="app">
      <header className="topbar">
        <b className="proj" title={p.studio}>{p.name}</b>
        <button className={'health ' + worst} onClick={() => setModal({ type: 'settings', tab: 'health' })}>
          {s.healthChecking ? 'Đang kiểm tra…' : worst === 'ok' ? '● Sức khoẻ tốt' : ['error', 'warn'].map((l) => [issues.filter((i) => i.level === l).length, l === 'error' ? 'lỗi' : 'cảnh báo']).filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(' · ')}
        </button>
        <select className="approval-mode" aria-label="Chế độ duyệt thao tác của agent" title="Agent sửa file / chạy lệnh có cần bạn duyệt không"
          value={p.settings.strictApproval ? 'strict' : p.settings.autoApprove ?? 'off'}
          onChange={(e) => { const v = e.target.value; if (v === 'all' && !confirm('Agent sẽ tự chạy mọi lệnh (kể cả xoá file, cài gói, git push…) mà không hỏi. Bật?')) return; call('project.settings', { project: projectPath, patch: { strictApproval: v === 'strict', autoApprove: v === 'strict' ? 'off' : v } }); }}>
          <option value="strict">Duyệt: nghiêm ngặt</option>
          <option value="off">Duyệt: hỏi tôi</option>
          <option value="edits">Duyệt: tự cho sửa file</option>
          <option value="all">Duyệt: tự chạy hết</option>
        </select>
        <div className="spacer" />
        {nApprovals > 0 && <button className="approve-badge" onClick={() => setPanelState({ tab: 'approvals', collapsed: false })}>Chờ duyệt <span className="badge">{nApprovals}</span></button>}
        <UsageBar plan={p.plan} />
        <button onClick={() => setModal({ type: 'settings', tab: 'models' })}>⚙︎ Cài đặt</button>
        <button onClick={() => studio.openLauncher()} title="Mở studio khác">＋ Studio</button>
      </header>
      <div className={'main' + (panelState.collapsed ? ' collapsed' : '')}>
        <Sidebar ctx={ctx} sel={sel} />
        <section className="content">
          {conv && <ChatView ctx={ctx} conv={conv} />}
          {sel?.type === 'agent' && agentMap[sel.id] && <AgentProfile ctx={ctx} agent={agentMap[sel.id]} />}
          {!sel && <Welcome ctx={ctx} />}
        </section>
        <ActivityPanel ctx={ctx} conv={conv} panel={panelState} setPanel={setPanelState} />
      </div>
      {modal?.type === 'newConv' && <NewConversation ctx={ctx} initial={modal.agents} initialKind={modal.kind} initialGroup={modal.groupId} dm={!!modal.dm} onClose={() => setModal(null)} />}
      {modal?.type === 'newTask' && <NewTask ctx={ctx} initial={modal.initial} onClose={() => setModal(null)} />}
      {modal?.type === 'file' && <FileViewer ctx={ctx} path={modal.path} wt={modal.wt} onClose={() => setModal(null)} />}
      {modal?.type === 'settings' && <Settings ctx={ctx} tab={modal.tab} onClose={() => setModal(null)} />}
    </div>
  );
}

function Welcome({ ctx }) {
  const { p, setModal } = ctx;
  const groups = new Set(p.agents.map((a) => a.group)).size;
  const cards = [
    ['💬', 'Hỏi nhanh', 'Trò chuyện 1-1 hoặc theo nhóm. Agent trả lời ngắn; viết "chi tiết" khi cần đầy đủ.', () => setModal({ type: 'newConv' })],
    ['🗓️', 'Mở cuộc họp', 'Chủ trì tự mời người cần thiết rồi chốt biên bản: quyết định, việc, câu hỏi mở.', () => setModal({ type: 'newConv', kind: 'meeting' })],
    ['📋', 'Giao việc', 'Giao cho một agent làm thật (đọc, sửa file). Theo dõi ở tab Việc.', () => setModal({ type: 'newTask' })],
  ];
  return (
    <div className="welcome">
      <h2>{p.root === p.studio ? p.name : p.root.split(/[\\/]/).pop()}</h2>
      {p.root !== p.studio && <p className="muted small">{p.root} · dùng đội của studio {p.name}</p>}
      <p className="muted">{p.agents.length} nhân sự · {groups} phòng ban · {p.skills.length} skill{p.hasClaudeMd ? ' · có CLAUDE.md' : ''}</p>
      <div className="start-cards">
        {cards.map(([icon, title, desc, onClick]) => (
          <button key={title} className="start-card" onClick={onClick}><span className="start-icon">{icon}</span><b>{title}</b><span className="muted small">{desc}</span></button>
        ))}
      </div>
      <button className="link" onClick={async () => { const c = await call('conv.create', { project: ctx.project, agents: [] }); ctx.setSel({ type: 'conv', id: c.id }); }}>hoặc chat thuần với Claude, không vai trò</button>
      <p className="muted small">Chọn một người bên trái để xem hồ sơ.</p>
    </div>
  );
}
