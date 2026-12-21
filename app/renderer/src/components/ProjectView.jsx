import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { call, on, studio as shell } from '../api.js';
import { clampCol, closePane, closeTab, COL_MIN, columns, fitSides, focused, keyOf, loadLayout, openTab, packLayout, panes, parseKey, splitPane, unpackLayout } from '../layout.js';
import { draftKey, local, useStored } from '../stored.js';
import { useProject } from './useProject.js';
import { ago, ask, Avatar, isMac, TASK_VI, tell, UsageBar, useAgentMap } from './Common.jsx';
import Sidebar from './Sidebar.jsx';
import Rail from './Rail.jsx';
import Splitter from './Splitter.jsx';
import LayoutMenu from './LayoutMenu.jsx';
import Workspace, { tabInfo, TabView } from './Workspace.jsx';
import FileViewer from './FileViewer.jsx';
import ActivityPanel from './ActivityPanel.jsx';
import NewConversation from './NewConversation.jsx';
import Settings from './Settings.jsx';
import NewTask from './NewTask.jsx';
import { needLogin } from './Connectors.jsx';
import TrustBox from './TrustBox.jsx';
import Icon from './Icon.jsx';

export default function ProjectView({ projectPath, panel, active = true, projectName, slot, onShow }) {
  const [s, d] = useProject(projectPath);
  const [panelKey, setPanelKey] = useState(panel); // cửa sổ tách riêng: tab đang xem
  const [layout, setLayout] = useState(null); // các khung và tab của vùng làm việc (layout.js), nhớ riêng từng project
  const [cols, setCols] = useStored('studio.cols'); // { left, right: px, hideLeft }: chung cho mọi project
  const [modal, setModal] = useState(null);
  const agentMap = useAgentMap(s.p?.agents);
  // panel phải: tab đang mở + gập; nhớ theo máy (localStorage chỉ là tiện ích, lỗi thì dùng mặc định)
  const [panelState, setPanelState] = useState(() => { try { return JSON.parse(localStorage.getItem('studio.panel')) ?? { tab: 'progress', collapsed: false }; } catch { return { tab: 'progress', collapsed: false }; } });
  useEffect(() => { try { localStorage.setItem('studio.panel', JSON.stringify(panelState)); } catch { /* bỏ qua */ } }, [panelState]);
  // Cửa sổ hẹp hoặc chia nhiều khung thì tự gập cột bên. Lúc đó nút gập, mở chỉ có tác dụng tạm (peek); lựa chọn đã nhớ giữ nguyên cho khi rộng lại
  const [win, setWin] = useState(innerWidth);
  useEffect(() => { const f = () => setWin(innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  const fit = layout ? fitSides(win, columns(layout.root), cols) : {};
  const [peek, setPeek] = useState({});
  useEffect(() => setPeek({}), [fit.left, fit.right]);
  const hideLeft = fit.left ? !peek.left : !!cols?.hideLeft;
  const hideRight = fit.right ? !peek.right : panelState.collapsed;
  const setPanel = (x) => { if (fit.right) setPeek((k) => ({ ...k, right: !x.collapsed })); setPanelState((o) => (fit.right ? { ...x, collapsed: o.collapsed } : x)); };
  const nApprovals = s.p?.approvals?.length ?? 0;
  const prevApprovals = useRef(0);
  // có yêu cầu duyệt mới thì mở tab Duyệt: agent đang dừng chờ bạn
  useEffect(() => { if (nApprovals > prevApprovals.current) setPanelState((o) => ({ tab: 'approvals', collapsed: fit.right ? o.collapsed : false })); prevApprovals.current = nApprovals; }, [nApprovals]);

  // <title> của trang đè tên cửa sổ Electron, nên đặt ở đây (đổi tên hiển thị cũng cập nhật theo)
  useEffect(() => { if (s.p?.name && !panel && active) document.title = `${s.p.root === s.p.studio ? '' : projectName + ' · '}${s.p.name} — AgentsStudio`; }, [s.p?.name, panel, active, projectName]);
  useEffect(() => on('project.deleted', (x) => { if (panel && x.key === projectPath) window.close(); }), [panel, projectPath]);

  const layoutKey = 'studio.layout:' + projectPath;
  const exists = (key) => { const x = parseKey(key); return x?.type === 'conv' ? s.p.conversations.some((c) => c.id === x.id) : x?.type === 'agent' ? !!agentMap[x.id] : !!x; };
  if (s.p && !panel && !layout) setLayout(loadLayout(local.get(layoutKey), exists));
  useEffect(() => { if (layout) local.set(layoutKey, JSON.stringify(layout)); }, [layout]);
  // tab file mở lại từ lần trước mà file không còn thì đóng
  const dropMissing = async (l) => {
    const bad = (await Promise.all(panes(l.root).flatMap((x) => x.tabs).map((key) => { const x = parseKey(key); return x.type === 'file' && call('file.read', { project: projectPath, path: x.path, wt: x.wt }).then(() => null, () => key); }))).filter(Boolean);
    if (bad.length) setLayout((y) => bad.reduce(closeTab, y));
    return bad.length;
  };
  useEffect(() => { if (layout) dropMissing(layout); }, [!layout]);

  // Bố cục có tên, riêng từng project. Cửa sổ tách riêng không nằm trong bản lưu
  const [saved, setSaved] = useStored('studio.layouts:' + projectPath);
  const [notice, setNotice] = useState(null); // { text, undo, shown }: ẩn đi rồi vẫn hoàn tác được ở menu
  useEffect(() => { if (!notice?.shown) return; const t = setTimeout(() => setNotice((n) => n && { ...n, shown: false }), 1e4); return () => clearTimeout(t); }, [notice]);
  const snap = () => packLayout(layout, cols, panelState);
  const apply = useRef(null);
  apply.current = async (x, text) => {
    const before = snap(), r = unpackLayout(x, exists, innerWidth);
    const undo = () => apply.current(before, 'Đã quay lại bố cục trước.');
    const say = (lost) => setNotice({ text: text + (lost ? ` Bỏ ${lost} tab không còn.` : ''), undo, shown: true });
    setLayout(r.layout); setCols(r.cols); setPanelState(r.panel); setPeek({}); say(r.lost);
    const files = await dropMissing(r.layout); if (files) say(r.lost + files);
  };
  // cuộc trò chuyện, agent vừa bị xoá thì đóng tab (chỉ khi trước đó có: cuộc mới tạo có thể tới sau lệnh mở)
  const had = useRef([]);
  useEffect(() => {
    if (!s.p) return;
    const now = [...s.p.conversations.map((c) => 'conv:' + c.id), ...s.p.agents.map((a) => 'agent:' + a.id)], set = new Set(now);
    const gone = had.current.filter((k) => !set.has(k)); had.current = now;
    if (gone.length && !panel) setLayout((l) => gone.reduce((acc, k) => closeTab(acc, k), l));
    for (const k of gone) if (k.startsWith('conv:')) local.set(draftKey(k.slice(5)), null);
  }, [s.p?.conversations, s.p?.agents]);
  useEffect(() => on('project.deleted', (x) => { if (x.key !== projectPath) return; local.set(layoutKey, null); setSaved(null); for (const k of had.current) if (k.startsWith('conv:')) local.set(draftKey(k.slice(5)), null); }), [projectPath]);

  // Mở: đang ở cửa sổ riêng thì chuyển tới cửa sổ đó, không thì tới tab đã có hoặc mở trong khung đang chọn.
  // Từ cửa sổ riêng: nhờ cửa sổ chính mở; cửa sổ chính đã đóng thì xem tại chỗ
  const setSel = useCallback(async (x) => {
    if (!x) return; // xoá cuộc, agent: tab tự đóng
    const key = keyOf(x), at = { project: projectPath, panel: key };
    if (panel) { if (!await shell.toMain?.(at)) setPanelKey(key); } else if (!await shell.focusPanel?.(at)) setLayout((l) => openTab(l, key));
  }, [projectPath, panel]);
  const openModal = useCallback((m) => (m?.type === 'file' && !panel ? setSel(m) : setModal(m)), [setSel, panel]);
  const titles = useRef(null); titles.current = (key) => tabInfo({ p: s.p, s, agentMap }, key).title;
  const popOut = useCallback((key) => { shell.openPanel({ project: projectPath, panel: key, title: titles.current(key) }); setLayout((l) => closeTab(l, key)); }, [projectPath]);
  const show = useRef(null); show.current = onShow;
  useEffect(() => { if (!panel) return shell.onDock?.((x) => { if (x.project === projectPath && parseKey(x.panel)) { show.current?.(); setLayout((l) => l && openTab(l, x.panel)); } }); }, [projectPath, panel]);
  const panelTitle = panel && s.p ? titles.current(panelKey) : null;
  useEffect(() => { if (panelTitle) document.title = panelTitle; }, [panelTitle]);

  const toggleLeft = () => (fit.left ? setPeek((k) => ({ ...k, left: !k.left })) : setCols({ ...cols, hideLeft: !cols?.hideLeft }));
  const keys = useRef(null);
  keys.current = (e) => {
    if (document.querySelector('dialog[open]') || !layout || e.altKey) return;
    const f = focused(layout), mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    const run = (fn) => { e.preventDefault(); fn(); };
    if (e.ctrlKey && !e.metaKey && e.key === 'Tab') { if (f.tabs.length > 1) run(() => setLayout(openTab(layout, f.tabs[(f.tabs.indexOf(f.active) + (e.shiftKey ? -1 : 1) + f.tabs.length) % f.tabs.length]))); return; }
    if (!mod) return;
    if (e.code === 'KeyB' && !e.shiftKey) run(toggleLeft);
    else if (e.code === 'KeyK' && !e.shiftKey && hideLeft) toggleLeft(); // ô tìm nằm trong cột đang gập (Sidebar.jsx đưa con trỏ vào)
    else if (e.code === 'Backslash') run(() => setLayout(splitPane(layout, f.id, e.shiftKey ? 'bottom' : 'right')));
    else if (e.code === 'KeyW' && !e.shiftKey && (f.active || layout.root.kids)) run(() => setLayout(f.active ? closeTab(layout, f.active) : closePane(layout, f.id))); // hết tab thì ⌘W đóng cửa sổ như thường
  };
  useEffect(() => { if (panel || !active) return; const k = (e) => keys.current(e); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [panel, active]);

  // Panel phải theo khung đang chọn; đang xem file, hồ sơ thì giữ cuộc vừa xem trước đó
  const sel = panel ? parseKey(panelKey) : layout && parseKey(focused(layout).active);
  const lastConv = useRef(null);
  if (sel?.type === 'conv') lastConv.current = sel.id;
  const main = useRef(null);

  if (s.loading) return <div className="center muted">Đang mở studio…</div>;
  if (s.error) return <div className="center"><div className="issue error">{s.error}</div></div>;
  const p = s.p;
  const conv = sel && p.conversations.find((c) => c.id === lastConv.current);
  const ctx = { s, d, p, project: projectPath, agentMap, setSel, setModal: openModal, popOut: panel ? null : popOut };
  const modals = <>
      {modal?.type === 'newConv' && <NewConversation ctx={ctx} initial={modal.agents} initialKind={modal.kind} initialGroup={modal.groupId} dm={!!modal.dm} onClose={() => setModal(null)} />}
      {modal?.type === 'newTask' && <NewTask ctx={ctx} initial={modal.initial} onClose={() => setModal(null)} />}
      {modal?.type === 'file' && <FileViewer ctx={ctx} path={modal.path} wt={modal.wt} onClose={() => setModal(null)} />}
      {modal?.type === 'settings' && <Settings ctx={ctx} tab={modal.tab} onClose={() => setModal(null)} />}
  </>;

  if (panel) return (
    <div className="panel-window">
      <div className="winbar">{shell.toMain && <button className="ghost small" title="Đóng cửa sổ này và mở lại thành tab ở cửa sổ chính" onClick={async () => { if (await shell.toMain({ project: projectPath, panel: panelKey })) window.close(); else tell('Cửa sổ chính đã đóng\nMở lại studio rồi thử lại.'); }}><Icon name="panel" size={14} />Đưa về cửa sổ chính</button>}</div>
      <div className="pane-view solo"><TabView key={panelKey} ctx={ctx} tab={panelKey} visible /></div>
      {modals}
    </div>
  );

  // Đổi độ rộng cột: khi kéo chỉ đổi biến CSS, thả tay mới lưu. Bấm đúp thì bỏ số đã lưu, về độ rộng mặc định trong layout.css
  const colSplit = (side, sel, label) => <Splitter flip={side === 'right'} label={label} size={() => main.current.querySelector(sel).offsetWidth} min={() => clampCol(COL_MIN[side], side, innerWidth)} max={() => innerWidth * 0.3}
    onSize={(v, done) => { main.current.style.setProperty('--' + side, v + 'px'); if (done) setCols({ ...cols, [side]: Math.round(v) }); }} onReset={() => { main.current.style.removeProperty('--' + side); setCols({ ...cols, [side]: null }); }} />;
  const px = (v) => (Number.isFinite(v) ? v + 'px' : undefined);

  const issues = p.health?.issues ?? [];
  const worst = issues.some((i) => i.level === 'error') ? 'error' : issues.some((i) => i.level === 'warn') ? 'warn' : 'ok';
  return (
    <div className="app">
      {active && slot && createPortal(<>
        {nApprovals > 0 && <button className="approve-badge" onClick={() => setPanel({ tab: 'approvals', collapsed: false })}>Chờ duyệt <span className="badge">{nApprovals}</span></button>}
        {s.healthChecking ? <span className="small muted">Đang kiểm tra…</span> : worst !== 'ok' && <button className={'health ' + worst} title="Xem sức khoẻ studio" onClick={() => setModal({ type: 'settings', tab: 'health' })}><Icon name="alert" size={14} />
          {['error', 'warn'].map((l) => [issues.filter((i) => i.level === l).length, l === 'error' ? 'lỗi' : 'cảnh báo']).filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(' · ')}</button>}
        <label className="approval-mode" title="Agent sửa file / chạy lệnh có cần bạn duyệt không"><Icon name="shield" />
          <select aria-label="Chế độ duyệt thao tác của agent"
            value={p.settings.strictApproval ? 'strict' : p.settings.autoApprove ?? 'off'}
            onChange={async (e) => { const v = e.target.value; if (v === 'all' && !await ask('Bật Tự chạy hết?\nAgent sẽ tự chạy mọi lệnh (kể cả xoá file, cài gói, git push…) mà không hỏi.', 'Bật')) return; call('project.settings', { project: projectPath, patch: { strictApproval: v === 'strict', autoApprove: v === 'strict' ? 'off' : v } }); }}>
            <option value="strict">Duyệt mọi thao tác</option>
            <option value="off">Hỏi tôi khi cần</option>
            <option value="edits">Tự cho sửa file</option>
            <option value="all">Tự chạy hết</option>
          </select></label>
        <UsageBar plan={p.plan} />
        <button className="ghost" onClick={() => setModal({ type: 'settings', tab: 'connectors' })} title={needLogin(p) ? `${needLogin(p)} connector chưa đăng nhập` : 'Gmail, Drive, Notion, Figma…'}><Icon name="plug" />Kết nối</button>
        {layout && <LayoutMenu stored={saved} setStored={setSaved} snap={snap} apply={(...a) => apply.current(...a)} undo={notice?.undo} notify={(text, undo) => setNotice({ text, undo, shown: true })} />}
        <button className="ghost icon-btn" onClick={() => setModal({ type: 'settings', tab: 'models' })} title="Cài đặt" aria-label="Cài đặt"><Icon name="settings" size={18} /></button>
      </>, slot)}
      <div ref={main} className={'main' + (hideRight ? ' collapsed' : '') + (hideLeft ? ' railed' : '')} style={{ '--left': px(cols?.left), '--right': px(cols?.right) }}>
        <Sidebar ctx={ctx} sel={sel} hidden={hideLeft} onHide={toggleLeft} />
        {hideLeft ? <><Rail ctx={ctx} sel={sel} onOpen={toggleLeft} /><span /></> : colSplit('left', '.sidebar', 'Đổi độ rộng cột trái')}
        <Workspace ctx={ctx} layout={layout} setLayout={setLayout} exists={exists} welcome={<Welcome ctx={ctx} />} />
        {hideRight ? <span /> : colSplit('right', '.activity', 'Đổi độ rộng cột phải')}
        <ActivityPanel ctx={ctx} conv={conv} panel={{ ...panelState, collapsed: hideRight }} setPanel={setPanel} />
      </div>
      {active && notice?.shown && <div className="toast" role="status"><span>{notice.text}</span>{notice.undo && <button className="small" onClick={() => { setNotice(null); notice.undo(); }}>Hoàn tác</button>}<button className="ghost icon-btn" aria-label="Đóng thông báo" onClick={() => setNotice({ ...notice, shown: false })}><Icon name="x" size={13} /></button></div>}
      {modals}
    </div>
  );
}

const hello = () => { const h = new Date().getHours(); return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'; };

function Welcome({ ctx }) {
  const { p, setModal, setSel, agentMap } = ctx;
  const groups = new Set(p.agents.map((a) => a.group)).size;
  const cards = [
    ['rose', 'chat', 'Hỏi nhanh', 'Trò chuyện với một người hoặc cả nhóm. Trả lời ngắn, cần kỹ thì bảo "chi tiết".', () => setModal({ type: 'newConv' })],
    ['violet', 'calendar', 'Mở cuộc họp', 'Chủ trì mời đúng người, rồi chốt biên bản: quyết định, việc, câu hỏi mở.', () => setModal({ type: 'newConv', kind: 'meeting' })],
    ['amber', 'task', 'Giao việc', 'Giao cho một người làm thật: đọc, sửa file. Bạn duyệt và xem kết quả.', () => setModal({ type: 'newTask' })],
  ];
  // việc chờ bạn xem trước, rồi các cuộc trò chuyện gần nhất
  const next = [
    ...(p.tasks ?? []).filter((t) => t.status === 'review').map((t) => ({ id: t.convId, title: t.title, who: [t.owner], sub: TASK_VI.review, hot: true })),
    ...p.conversations.filter((c) => !c.taskId).sort((a, b) => b.updatedAt - a.updatedAt).map((c) => ({ id: c.id, title: c.title, who: c.agents, sub: ago(c.updatedAt) })),
  ].slice(0, 5);
  return (
    <div className="welcome">
      <h1>{hello()}, hôm nay mình làm gì?</h1>
      <p className="muted">{p.root === p.studio ? p.name : <span title={p.root}>{p.root.split(/[\\/]/).pop()} · đội của {p.name}</span>} · {p.agents.length} nhân sự · {groups} phòng ban · {p.skills.length} skill</p>
      {p.health?.trusted === false && <TrustBox project={ctx.project} compact />}
      <div className="start-cards">
        {cards.map(([tone, icon, title, desc, onClick]) => (
          <button key={title} className={'start-card ' + tone} onClick={onClick}><span className="start-icon"><Icon name={icon} size={22} /></span><b>{title}</b><span className="muted">{desc}</span></button>
        ))}
      </div>
      <button className="ghost" onClick={async () => { const c = await call('conv.create', { project: ctx.project, agents: [] }); setSel({ type: 'conv', id: c.id }); }}><Icon name="sparkle" />Chat thuần với Claude, không vai trò</button>
      {next.length > 0 && <section className="continue">
        <h2>Tiếp tục</h2>
        {next.map((x) => (
          <button key={x.id} className="continue-row" onClick={() => setSel({ type: 'conv', id: x.id })}>
            <span className="stack">{x.who.slice(0, 3).map((a) => <Avatar key={a} agent={agentMap[a]} id={a} size={26} />)}</span>
            <span className="ellipsis grow">{x.title}</span><span className={'small ' + (x.hot ? 'warn' : 'muted')}>{x.sub}</span>
          </button>
        ))}
      </section>}
    </div>
  );
}
