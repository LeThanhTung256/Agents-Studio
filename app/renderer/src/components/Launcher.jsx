import { useEffect, useState } from 'react';
import { call, on, studio } from '../api.js';
import logo from '../assets/logo.png';
import { ago, ask, colorFor, Empty, Modal, ModalHead } from './Common.jsx';
import Icon from './Icon.jsx';

export default function Launcher() {
  const [recent, setRecent] = useState([]);
  const [editing, setEditing] = useState(null); // path đang đổi tên
  const [removing, setRemoving] = useState(null);
  const [err, setErr] = useState(null);
  const run = (method, params) => { setErr(null); return call(method, params).then((x) => { setRecent(x); return true; }).catch((e) => setErr(e.message)); };
  useEffect(() => { run('app.recent'); return on('recent.updated', setRecent); }, []);
  const open = async (p) => {
    if (!p) return;
    try { setErr(null); await call('recent.touch', { path: p }); await studio.openProject(p); } catch (e) { setErr(e.message); }
  };
  return (
    <div className="launcher">
      <div className="winbar" />
      <section className="launcher-hero">
        <img className="brand-mark" src={logo} alt="" />
        <h1>AgentsStudio</h1>
        <p className="muted">Đội agent của bạn, trong một studio. Hỏi nhanh, họp, giao việc và theo dõi tiến độ.</p>
        <button className="primary big" onClick={async () => open(await studio.pickFolder())}><Icon name="folder" size={18} />Mở folder studio…</button>
      </section>
      <section className="launcher-list">
        {err && <div className="issue error" role="alert">{err}</div>}
        <h2>Studio của bạn</h2>
        {recent.length === 0 && <Empty icon="users" title="Chưa có studio nào">Studio là folder có <b>.claude/agents</b>. Mở một folder như vậy để gặp đội của bạn.</Empty>}
        <ul className="recent">
          {recent.map((r) => {
            const title = r.displayName || r.name;
            return (
              <li key={r.path}>
                {editing === r.path
                  ? <input className="title-input" autoFocus defaultValue={title} placeholder={r.name} maxLength={60} aria-label={`Tên hiển thị của ${r.name} (để trống: dùng tên folder)`}
                      onFocus={(e) => e.target.select()}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || !['Enter', 'Escape'].includes(e.key)) return;
                        if (e.key === 'Escape') e.target.value = title;
                        e.target.blur(); // lưu ở một chỗ: onBlur
                      }}
                      onBlur={(e) => { setEditing(null); if (e.target.value !== title) run('recent.update', { path: r.path, patch: { displayName: e.target.value } }); }} />
                  : <button className="recent-open" onClick={() => open(r.path)}>
                      <span className="monogram" style={{ '--c': colorFor(r.path) }} aria-hidden="true">{title[0].toUpperCase()}</span>
                      <span className="recent-text"><b>{title}</b><span className="muted small" title={r.path}>{r.path.replace(/^\/Users\/[^/]+/, '~')}</span></span>
                      <span className="muted small recent-time">{ago(Date.parse(r.openedAt))}</span>
                    </button>}
                <button className={'pin' + (r.favorite ? ' on' : '')} aria-pressed={!!r.favorite} aria-label={`Yêu thích ${title}`} title={r.favorite ? 'Bỏ yêu thích' : 'Yêu thích: luôn ở đầu danh sách'} onClick={() => run('recent.update', { path: r.path, patch: { favorite: !r.favorite } })}><Icon name="star" fill={r.favorite} /></button>
                <button className="pin" aria-label={`Đổi tên hiển thị ${title}`} title="Đổi tên hiển thị (không đổi tên folder)" onClick={() => setEditing(r.path)}><Icon name="edit" /></button>
                <button className="pin" aria-label={`Xoá ${title}`} title="Xoá khỏi danh sách hoặc xoá studio" onClick={() => setRemoving(r)}><Icon name="x" /></button>
              </li>
            );
          })}
        </ul>
      </section>
      {removing && <RemoveStudio r={removing} run={run} onClose={() => setRemoving(null)} />}
    </div>
  );
}

function RemoveStudio({ r, run, onClose }) {
  const title = r.displayName || r.name;
  const [busy, setBusy] = useState(false);
  const wipe = async () => {
    if (!await ask(`Xoá vĩnh viễn toàn bộ dữ liệu của studio "${title}"?\n\nLịch sử chat, việc và bộ nhớ của MỌI project trong studio sẽ mất, không khôi phục được.`, 'Xoá vĩnh viễn')) return;
    setBusy(true); if (await run('studio.delete', { path: r.path })) for (const k of Object.keys(localStorage)) { const p = /^studio\.layouts?:(.*)$/.exec(k)?.[1]; if (p === r.path || p?.startsWith(r.path + '::')) localStorage.removeItem(k); } // bố cục của mọi project trong studio
    onClose();
  };
  return (
    <Modal className="narrow" title="Xoá studio" busy={busy} onClose={onClose}>
        <ModalHead title={`Xoá "${title}"`} onClose={onClose} />
        <div><b>Bỏ khỏi danh sách:</b> chỉ ẩn studio (mất tên hiển thị và dấu sao). Mở lại folder là có lại chat và các project.</div>
        <div><b>Xoá studio:</b> xoá vĩnh viễn chat, việc và bộ nhớ của mọi project trong studio. Agent đang chạy bị dừng.</div>
        <div className="muted small">Cả hai cách đều giữ nguyên folder studio (agent, skill) và các folder code trên máy.</div>
        <div className="row-btns"><button className="danger" disabled={busy} onClick={wipe}>{busy ? 'Đang xoá…' : 'Xoá studio…'}</button><div className="spacer" /><button disabled={busy} onClick={onClose}>Huỷ</button><button className="primary" autoFocus disabled={busy} onClick={() => { run('recent.remove', { path: r.path }); onClose(); }}>Bỏ khỏi danh sách</button></div>
    </Modal>
  );
}
