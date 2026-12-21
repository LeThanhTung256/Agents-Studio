import { useEffect, useState } from 'react';
import { call, on, studio } from '../api.js';
import logo from '../assets/logo.png';

export default function Launcher() {
  const [recent, setRecent] = useState([]);
  const [editing, setEditing] = useState(null); // path đang đổi tên
  const [removing, setRemoving] = useState(null);
  const [err, setErr] = useState(null);
  const run = (method, params) => { setErr(null); return call(method, params).then(setRecent).catch((e) => setErr(e.message)); };
  useEffect(() => { run('app.recent'); return on('recent.updated', setRecent); }, []);
  const open = async (p) => {
    if (!p) return;
    try { setErr(null); await call('recent.touch', { path: p }); await studio.openProject(p); } catch (e) { setErr(e.message); }
  };
  return (
    <div className="launcher">
      <div className="launcher-card">
        <div className="brand"><img className="brand-mark" src={logo} alt="" /><h1>AgentsStudio</h1></div>
        <p className="muted">Các agent trong studio là nhân sự của bạn: hỏi nhanh, họp, giao việc và theo dõi tiến độ.</p>
        <button className="primary big" onClick={async () => open(await studio.pickFolder())}>📂 Mở folder studio…</button>
        {err && <div className="issue error" role="alert">{err}</div>}
        <h3>Studio của bạn</h3>
        {recent.length === 0 && <div className="muted">Chưa có studio nào.</div>}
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
                      <span className="recent-icon">📁</span>
                      <span className="recent-text"><b>{title}</b><span className="muted small">{r.path}</span></span>
                      <span className="muted small">{new Date(r.openedAt).toLocaleDateString('vi-VN')}</span>
                    </button>}
                <button className={'pin' + (r.favorite ? ' on' : '')} aria-pressed={!!r.favorite} aria-label={`Yêu thích ${title}`} title={r.favorite ? 'Bỏ yêu thích' : 'Yêu thích: luôn ở đầu danh sách'} onClick={() => run('recent.update', { path: r.path, patch: { favorite: !r.favorite } })}>{r.favorite ? '★' : '☆'}</button>
                <button className="pin" aria-label={`Đổi tên hiển thị ${title}`} title="Đổi tên hiển thị (không đổi tên folder)" onClick={() => setEditing(r.path)}>✎</button>
                <button className="pin" aria-label={`Xoá ${title}`} title="Xoá khỏi danh sách hoặc xoá studio" onClick={() => setRemoving(r)}>✕</button>
              </li>
            );
          })}
        </ul>
      </div>
      {removing && <RemoveStudio r={removing} run={run} onClose={() => setRemoving(null)} />}
    </div>
  );
}

function RemoveStudio({ r, run, onClose }) {
  const title = r.displayName || r.name;
  const [busy, setBusy] = useState(false);
  const wipe = async () => {
    if (!confirm(`Xoá vĩnh viễn toàn bộ dữ liệu của studio "${title}"?\n\nLịch sử chat, việc và bộ nhớ của MỌI project trong studio sẽ mất, không khôi phục được.`)) return;
    setBusy(true); await run('studio.delete', { path: r.path }); onClose();
  };
  return (
    <div className="modal-bg" onClick={busy ? undefined : onClose}>
      <div className="modal narrow" role="dialog" aria-modal="true" aria-label="Xoá studio" onClick={(e) => e.stopPropagation()}>
        <h3>Xoá "{title}"</h3>
        <div><b>Bỏ khỏi danh sách:</b> chỉ ẩn studio (mất tên hiển thị và dấu sao). Mở lại folder là có lại chat và các project.</div>
        <div><b>Xoá studio:</b> xoá vĩnh viễn chat, việc và bộ nhớ của mọi project trong studio. Agent đang chạy bị dừng.</div>
        <div className="muted small">Cả hai cách đều giữ nguyên folder studio (agent, skill) và các folder code trên máy.</div>
        <div className="row-btns"><button className="danger" disabled={busy} onClick={wipe}>{busy ? 'Đang xoá…' : 'Xoá studio…'}</button><div className="spacer" /><button disabled={busy} onClick={onClose}>Huỷ</button><button className="primary" autoFocus disabled={busy} onClick={() => { run('recent.remove', { path: r.path }); onClose(); }}>Bỏ khỏi danh sách</button></div>
      </div>
    </div>
  );
}
