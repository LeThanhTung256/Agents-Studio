import { useState } from 'react';
import { call, studio } from '../api.js';
import { ago, Avatar, fmtTok, nameOf, STATUS_VI, TASK_VI } from './Common.jsx';
import { fileIcon, PinButton } from './FileViewer.jsx';

// Panel phải: tab Duyệt / Tiến độ / Việc / File; gập thành cột hẹp. panel = { tab, collapsed } giữ ở ProjectView.
export default function ActivityPanel({ ctx, conv, panel, setPanel }) {
  const { p } = ctx;
  const nApprovals = (p.approvals ?? []).length;
  const nTasks = (p.tasks ?? []).filter((t) => t.status !== 'done').length;
  const tabs = [['approvals', 'Duyệt', nApprovals], ['progress', 'Tiến độ', 0], ['tasks', 'Việc', nTasks], ['files', 'File', (p.locks ?? []).length]];
  if (panel.collapsed) {
    return (
      <aside className="activity collapsed">
        <button className="ghost" title="Mở panel" aria-label="Mở panel" onClick={() => setPanel({ ...panel, collapsed: false })}>«</button>
        {tabs.map(([k, label, n]) => <button key={k} className="ghost vtab" onClick={() => setPanel({ tab: k, collapsed: false })}>{label}{n > 0 && <span className="badge">{n}</span>}</button>)}
      </aside>
    );
  }
  return (
    <aside className="activity">
      <div className="tabs">
        {tabs.map(([k, label, n]) => <button key={k} className={panel.tab === k ? 'on' : ''} onClick={() => setPanel({ ...panel, tab: k })}>{label}{n > 0 && <span className="badge">{n}</span>}</button>)}
        <button className="ghost collapse" title="Thu gọn panel" aria-label="Thu gọn panel" onClick={() => setPanel({ ...panel, collapsed: true })}>»</button>
      </div>
      <div className="scroll">
        {panel.tab === 'approvals' && <Approvals ctx={ctx} />}
        {panel.tab === 'progress' && <Progress ctx={ctx} conv={conv} />}
        {panel.tab === 'tasks' && <TaskPanel ctx={ctx} conv={conv} />}
        {panel.tab === 'files' && <FilesPanel key={conv?.id} ctx={ctx} conv={conv} />}
      </div>
    </aside>
  );
}

function Approvals({ ctx }) {
  const { p, project, agentMap } = ctx;
  const approvals = p.approvals ?? [];
  return (
    <>
      {approvals.length === 0 && <div className="muted small pad">Không có yêu cầu nào.</div>}
      {approvals.map((a) => (
        <div key={a.id} className="approval">
          <div><Avatar agent={agentMap[a.agentId]} id={a.agentId} size={18} /> <b>{a.agentId}</b> muốn:</div>
          <div className="mono">{a.summary}</div>
          <details><summary className="small">Chi tiết</summary><pre className="body">{a.input}</pre></details>
          <div className="row-btns">
            <button className="primary" onClick={() => call('approval.decide', { project, id: a.id, decision: 'allow' })}>Cho phép</button>
            <button onClick={() => call('approval.decide', { project, id: a.id, decision: 'always' })} title={`Luôn cho phép ${a.tool} trong phiên này`}>Luôn</button>
            <button className="danger" onClick={() => call('approval.decide', { project, id: a.id, decision: 'deny' })}>Từ chối</button>
          </div>
        </div>
      ))}
    </>
  );
}

function Progress({ ctx, conv }) {
  const { s, p, project, agentMap } = ctx;
  return (
    <>
      <div className="panel-title">{conv ? conv.title : 'Tiến độ'}</div>
      {!conv && <div className="muted small pad">Mở một cuộc trò chuyện để xem tiến độ từng agent.</div>}
      {conv?.agents.map((id) => {
        const k = `${conv.id}:${id}`;
        const st = s.statuses[k]?.status ?? 'idle';
        const acts = s.activity[k] ?? [];
        const prog = s.progress[k];
        const dels = s.delegations[k] ?? [];
        const sessKey = `${conv.id}:${id}:${conv.mode}`;
        const saved = p.sessions?.find((x) => x.key === sessKey);
        const u = s.usage[sessKey];
        const context = u?.context ?? saved?.context;
        const totals = u?.totals ?? saved?.totals;
        const lastActive = u?.ts ?? saved?.lastActive;
        const cold = lastActive && Date.now() - lastActive > 3600e3;
        const activeDels = dels.filter((d, i) => d.phase === 'start' && !dels.slice(i + 1).some((x) => x.id === d.id && x.phase === 'stop'));
        return (
          <div key={id} className="agent-card">
            <div className="ac-head">
              <Avatar agent={agentMap[id]} id={id} size={26} />
              <b>{nameOf(agentMap[id]) ?? id}</b>
              <span className={'status ' + st}>{STATUS_VI[st] ?? st}</span>
              {cold && <span className="chip tiny warn" title="Cache đã hết hạn (>1 giờ): lượt tới nạp lại ngữ cảnh">nguội</span>}
              {(u || saved?.sessionId) && (
                <button className="small ghost" disabled={['thinking', 'working', 'waiting'].includes(st)} title="Làm mới phiên: lượt sau mở phiên mới với cấu hình/chỉ dẫn mới nhất, chỉ mang theo 12 tin gần nhất"
                  onClick={() => confirm(`Làm mới phiên của @${id}? Lượt sau sẽ khởi động lại (tốn token khởi động).`) && call('session.reset', { project, key: sessKey }).catch((e) => alert(e.message))}>↻</button>
              )}
            </div>
            {s.statuses[k]?.activity && st !== 'idle' && <div className="small mono">{s.statuses[k].activity}</div>}
            {prog && <div className="prog"><div className="bar"><div style={{ width: (prog.step / prog.total) * 100 + '%' }} /></div><span className="small">Bước {prog.step}/{prog.total}: {prog.label}</span></div>}
            {activeDels.length > 0 && <div className="small">↳ đang giao cho {activeDels.map((d) => '@' + d.agent).join(', ')}</div>}
            {dels.length > 0 && <details><summary className="small">Giao việc ({dels.filter((d) => d.phase === 'start').length})</summary>{dels.map((d, i) => <div key={i} className="small mono">{d.phase === 'start' ? '→' : '✓'} @{d.agent}</div>)}</details>}
            {acts.length > 0 && (
              <details><summary className="small">Hoạt động ({acts.filter((x) => x.phase === 'start' || x.phase === 'sub').length})</summary>
                <div className="acts">{acts.slice(-40).map((x, i) => (
                  <div key={i} className="small mono">
                    {x.phase === 'start' && <>▸ {x.sub ? `[@${x.subAgent ?? 'sub'}] ` : ''}{x.text}</>}
                    {x.phase === 'sub' && <>  ↳ {x.text}</>}
                    {x.phase === 'done' && <span className="muted">  ✓ {x.tool}{x.via === 'rule' ? ' · tự cho phép theo quy tắc' : x.via === 'user' ? ' · bạn đã duyệt' : ''}</span>}
                    {x.phase === 'failed' && <span className="red">  ✗ {x.tool}</span>}
                  </div>
                ))}</div>
              </details>
            )}
            <div className="small muted">
              context {context?.pct != null ? context.pct + '%' : '—'} ({fmtTok(context?.total)}) · token ra {fmtTok(totals?.output)} · cache {fmtTok((totals?.cacheRead ?? 0) + (totals?.cacheWrite ?? 0))}{totals?.cost != null ? ` · ≈$${totals.cost.toFixed(2)}` : ''}
            </div>
          </div>
        );
      })}
    </>
  );
}

// Việc: đang ở cuộc trò chuyện của một task → chi tiết task (yêu cầu, bối cảnh, việc trước/sau); nơi khác → việc đang chạy, chờ lượt, cần bạn xem
function TaskPanel({ ctx, conv }) {
  const { p, project, agentMap, setSel } = ctx;
  const tasks = p.tasks ?? [];
  const Row = ({ x }) => (
    <div className="row" onClick={() => setSel({ type: 'conv', id: x.convId })}>
      <Avatar agent={agentMap[x.owner]} id={x.owner} size={22} />
      <div className="row-text"><div className="row-title">{x.title}</div><div className="row-sub">{TASK_VI[x.status]} · @{x.owner}{x.cost ? ` · $${x.cost.toFixed(3)}` : ''}</div></div>
      {x.status === 'running' && <span className="dot live" />}
    </div>
  );
  const t = conv?.taskId && tasks.find((x) => x.id === conv.taskId);
  if (t) {
    const parent = t.parent && tasks.find((x) => x.id === t.parent);
    const kids = tasks.filter((x) => x.parent === t.id);
    return (
      <div className="task-detail">
        <div><span className={'status task-' + t.status}>{TASK_VI[t.status]}</span> <b>{t.title}</b></div>
        {t.brief && t.brief !== t.title && <div className="small"><span className="muted">Yêu cầu:</span> {t.brief}</div>}
        {t.acceptance && <div className="small"><span className="muted">Xong khi:</span> {t.acceptance}</div>}
        <div className="small muted">@{t.owner}{t.cost ? ` · ≈$${t.cost.toFixed(3)}` : ''}{t.depth ? ` · bước tự giao ${t.depth}` : ''}</div>
        {t.context && <details><summary className="small">Bối cảnh gửi kèm</summary><pre className="body">{t.context}</pre></details>}
        <div className="row-btns">
          {['todo', 'review'].includes(t.status) && <button className="small" onClick={() => call('task.run', { project, id: t.id })}>▶ Chạy lại từ brief</button>}
          {t.status !== 'done' && <button className="small" onClick={() => call('task.update', { project, id: t.id, patch: { status: 'done' } })}>✓ Xong</button>}
        </div>
        {parent && <><div className="mh">Việc trước</div><Row x={parent} /></>}
        {kids.length > 0 && <><div className="mh">Giao tiếp</div>{kids.map((x) => <Row key={x.id} x={x} />)}</>}
      </div>
    );
  }
  const order = ['running', 'queued', 'review'];
  const active = tasks.filter((x) => order.includes(x.status)).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return (
    <>
      {!active.length && <div className="muted small pad">Không có việc đang chạy, chờ lượt hay chờ bạn xem. Giao việc ở tab Việc bên trái.</div>}
      {active.map((x) => <Row key={x.id} x={x} />)}
    </>
  );
}

// Tab File: Đã lưu (kho file của project, chèn bằng @f:) · Cuộc này · Tất cả (file agent tạo/sửa ở chế độ Làm việc). Bấm để xem.
function FilesPanel({ ctx, conv }) {
  const { p, project, setModal } = ctx;
  const refs = p.fileRefs ?? [];
  const all = [...(p.files ?? [])].sort((a, b) => b.at - a.at);
  const here = conv ? all.filter((f) => f.convIds.includes(conv.id)) : [];
  const [scope, setScope] = useState(here.length ? 'conv' : refs.length ? 'saved' : 'all');
  const addFromProject = async () => {
    const picked = await studio.pickFiles(project);
    if (picked?.length) call('fileref.add', { project, paths: picked }).catch((e) => alert(e.message));
  };
  const locks = p.locks ?? [];
  const lockOf = Object.fromEntries(locks.map((l) => [l.path, l]));
  const wtOf = Object.fromEntries(all.filter((f) => f.wt).map((f) => [f.path, f.wt]));
  const row = (path, sub) => {
    const name = path.split('/').pop(); const dir = path.slice(0, -name.length - 1);
    const lock = lockOf[path]; const wt = wtOf[path];
    return (
      <div key={path} className="row file-row" title={path} onClick={() => setModal({ type: 'file', path, wt })}>
        <span className="file-ic">{fileIcon(path)}</span>
        <div className="row-text"><div className="row-title">{name}{lock && <span className="lock-tag" title={`@${lock.agentId} đang sửa trong "${lock.title}"`}>✎ @{lock.agentId}</span>}{wt && <span className="wt-tag" title="Chỉ có trong bản sao riêng của một cuộc Làm việc, chưa gộp về project">bản sao</span>}</div><div className="row-sub">{dir || '.'} · {sub}</div></div>
        <PinButton ctx={ctx} path={path} />
      </div>
    );
  };
  const list = scope === 'conv' ? here : all;
  return (
    <>
      {locks.length > 0 && (
        <div className="locks">
          <div className="locks-head">✎ Đang sửa ({locks.length}) <span className="muted small">agent khác sẽ không ghi đè các file này tới khi xong lượt</span></div>
          {locks.map((l) => (
            <div key={l.path} className="row file-row" title={l.path} onClick={() => setModal({ type: 'file', path: l.path })}>
              <span className="file-ic">{fileIcon(l.path)}</span>
              <div className="row-text"><div className="row-title">{l.path.split('/').pop()}</div><div className="row-sub">@{l.agentId} · {l.title} · từ {ago(l.at)}</div></div>
            </div>
          ))}
        </div>
      )}
      <div className="seg files-scope">
        <button className={scope === 'saved' ? 'on' : ''} onClick={() => setScope('saved')} title="Kho file của project: gõ @f: trong ô chat để chèn">★ Đã lưu ({refs.length})</button>
        {conv && <button className={scope === 'conv' ? 'on' : ''} onClick={() => setScope('conv')}>Cuộc này ({here.length})</button>}
        <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Agent tạo ({all.length})</button>
      </div>
      {scope === 'saved' ? (
        <>
          <button className="ghost add-ref" onClick={addFromProject}>＋ Thêm file từ project…</button>
          {!refs.length && <div className="muted small pad">Kho file trống. Bấm ☆ trên một file, hoặc thêm từ project. Trong ô chat gõ <b>@f:</b> để chèn file cho agent đọc.</div>}
          {[...refs].reverse().map((r) => row(r.path, `lưu ${ago(r.addedAt)}`))}
        </>
      ) : (
        <>
          {!list.length && <div className="muted small pad">{scope === 'conv' ? 'Cuộc trò chuyện này chưa tạo file nào.' : 'Chưa có file nào.'} File agent tạo hoặc sửa ở chế độ Làm việc sẽ hiện ở đây.</div>}
          {list.map((f) => row(f.path, `@${f.agentId} · ${ago(f.at)}${f.n > 1 ? ` · ${f.n} lần` : ''}`))}
        </>
      )}
    </>
  );
}
